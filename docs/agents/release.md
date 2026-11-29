# 发版手册：提交 → 打包 → tag → Release → Homebrew

一次发版要走完的五段。**照这个顺序做，别临时发明步骤**：每一段都有踩过的坑，顺序错了会留下对不上的 tag 或 sha256。

涉及的仓库只有两个：

| 仓库 | 放什么 |
| --- | --- |
| `qiqiangvae/Bay` | 源码、`site/` 官网、Release 里的 dmg |
| `qiqiangvae/homebrew-bay` | 只放 `Casks/bay.rb` |

---

## 0. 开工前的三件检查

```bash
cd /Users/qiqiang/Code/rust/Bay
git status --short          # 必须为空：有未提交改动先归到本次分支里
git log --oneline -1
grep -h '^version' Cargo.toml; grep -h '"version"' tauri.conf.json package.json
```

**① 敏感内容门禁**（任何 `git commit` / `git push` 之前必跑，仓库是公开的）：

```bash
bash /Users/qiqiang/.agents/skills/coding-publish-skill/scripts/scan-sensitive.sh
```

退出码 0 才算过；它自己会 `git add -A` 再扫索引，所以先让它扫，再提交。硬门禁报 `.gitignore` 未覆盖时，补 `.env` / `*.pem` / `*.key` 即可放行。

**② 版本号**：按语义化版本取号，小优化进 patch 位（`0.1.5 → 0.1.6`）。**同一个版本号只发一次**；要重发同版本的包，走第 3 节的「版本不变重打」。

**③ 脱敏**：这仓库对外，截图、mock、文案里不许出现本机用户名、真实路径、真实文件时间与体积。参考 `docs/prototype/bay-winmock.template.html` 里的写法（`主目录` / `~/Projects/bay` / 虚构时间）。

---

## 1. 提交：main 不收直接提交

main 只接受合并。改动一律先在临时分支上提交：

```bash
git switch -c <topic>            # 例：release/0.1.6、site/brew-install
git add -A
git commit -m "<type>: <一句话>"
git switch main
git merge --no-ff <topic> -m "merge: <一句话>合并到 main"
git branch -d <topic>
```

**合并前问一句用户**（仓库规矩），除非用户当次已经明确说「合并/推上去」。

---

## 2. 打包：通用二进制

```bash
rustup target add x86_64-apple-darwin    # 只需要一次
pnpm tauri build --target universal-apple-darwin
```

产物：

```
target/universal-apple-darwin/release/bundle/dmg/Bay_<version>_universal.dmg
```

打之前确认 `Cargo.toml` / `tauri.conf.json` / `package.json` 三处版本号已改（dmg 文件名取的是 `tauri.conf.json` 的版本）。`Cargo.lock` 由构建自己更新，不用手改。

打完核一遍：

```bash
shasum -a 256 target/universal-apple-darwin/release/bundle/dmg/Bay_<version>_universal.dmg
lipo -info target/universal-apple-darwin/release/Bay          # 应含 x86_64 与 arm64
plutil -p .../macos/Bay.app/Contents/Info.plist | grep CFBundleShortVersionString
```

---

## 3. tag：跟着「被打包的那次提交」走

```bash
git tag -a v<version> -m "v<version>: <这版一句话>"
```

**版本不变重打时**（已发过 `v0.1.6`，又用同一版本号重新出包）：把 tag 挪到新提交，否则 tag 指向的源码和 dmg 不是同一份。

```bash
git tag -f -a v<version> -m "v<version>: <一句话>" <新提交>
```

---

## 4. 推送：这台机器不用 `git push`

**已知环境问题**：这台机器上 `git push`（含 `--dry-run`、含不存在的远端）会被系统直接 SIGKILL（exit 137）。`git ls-remote`、`git fetch`、`git send-pack` 都正常。所以一律用 `send-pack`：

```bash
# main
GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=10' \
  git send-pack git@github.com:qiqiangvae/Bay.git refs/heads/main:refs/heads/main

# tag（首次推送）
git send-pack git@github.com:qiqiangvae/Bay.git refs/tags/v<version>:refs/tags/v<version>

# tag（版本不变，移动后强推——refspec 前面加 +）
git send-pack git@github.com:qiqiangvae/Bay.git +refs/tags/v<version>:refs/tags/v<version>

# main 与 tag 一起
git send-pack git@github.com:qiqiangvae/Bay.git \
  refs/heads/main:refs/heads/main refs/tags/v<version>:refs/tags/v<version>
```

注意三点：`send-pack` **不认 `origin` 别名**，必须写完整 URL；它**不更新 remote-tracking**，推完 `git fetch origin` 一下，`git status` 才不会显示 ahead；同样不吃 `-u`，上游用 `git branch -u origin/main` 手动设。

---

## 5. Release：先写 notes 文件，再上传

notes 写到 `/tmp/`，不落在仓库里：

```bash
cat > /tmp/release-notes-v<version>.md <<'EOF'
## Bay <version>

### 新增 / 修复 / 安装
- 一句话一条，写用户能感知的变化
EOF
```

**新版本**：

```bash
gh release create v<version> \
  target/universal-apple-darwin/release/bundle/dmg/Bay_<version>_universal.dmg \
  --repo qiqiangvae/Bay --title "v<version>" --notes-file /tmp/release-notes-v<version>.md
```

**同版本重发**（资产覆盖 + 说明可改）：

```bash
gh release upload v<version> <dmg路径> --repo qiqiangvae/Bay --clobber
gh release edit   v<version> --repo qiqiangvae/Bay --notes-file /tmp/release-notes-v<version>.md
```

上传后**回读校验**，别信「传完了」：

```bash
curl -sSL -o /tmp/rel.dmg "https://github.com/qiqiangvae/Bay/releases/download/v<version>/Bay_<version>_universal.dmg"
shasum -a 256 /tmp/rel.dmg                      # 必须等于本地构建产物的 sha256
gh release view v<version> --repo qiqiangvae/Bay --json assets,targetCommitish \
  --jq '{targetCommitish, assets:[.assets[]|{name,size,updatedAt}]}'
git ls-remote origin 'refs/tags/v<version>^{}'   # 必须等于本次提交
```

---

## 6. Homebrew：改 cask 两行，推 tap

cask 在 tap 仓库里，本地路径：

```
/opt/homebrew/Library/Taps/qiqiangvae/homebrew-bay/Casks/bay.rb
```

`url` 用 `#{version}` 拼，**只有两行要改**：`version` 与 `sha256`（取第 2 节打出来的那个 dmg）。

```bash
cd /opt/homebrew/Library/Taps/qiqiangvae/homebrew-bay
brew audit --cask qiqiangvae/bay/bay          # 必须无输出/退出码 0；有废弃告警先修
git add Casks/bay.rb && git commit -m "bay <version>"
git send-pack git@github.com:qiqiangvae/homebrew-bay.git refs/heads/main:refs/heads/main
```

装一遍验证（会真的替换 `/Applications/Bay.app`）：

```bash
brew update --quiet
brew reinstall --cask bay                     # 会校验 sha256
brew list --cask | grep -x bay
plutil -p /Applications/Bay.app/Contents/Info.plist | grep CFBundleShortVersionString
```

几个已知点：

- **brew 7 的 tap 信任**：第三方 tap 可能要先 `brew trust qiqiangvae/bay`；正常 `brew install` 会自己 tap。
- **cask 写法**：`url` 里不要再写 `verified:`（已废弃），`depends_on macos:` 用符号形式 `:monterey`，不要写 `">= :monterey"`。
- **卸载保留设置**，`--zap` 才删 `~/Library/Application Support/Bay`（cask 里已声明）。
- 用户侧：`brew install --cask qiqiangvae/bay/bay`、`brew upgrade --cask bay`。

---

## 7. 官网：改了 UI 或版本号才需要动

`site/` 是发布目录，Pages 只在 `site/**` 或工作流文件变化时触发。

**改了 app 的 UI**（`ui/src/style.css`、图标）：首屏那张窗口是 app 的真界面，要重新生成——

```bash
node docs/prototype/build-winmock.mjs
```

一次产出两份：`docs/prototype/bay-winmock.html`（链 `ui/src/style.css`，原型里看）+ `site/bay-winmock.html`（内联样式，站点用）。

**改了版本号**：`site/index.html` 里有四处写死——导航「下载 vX.Y.Z」、首屏眉标 `vX.Y.Z`、安装节的 dmg 文件名、dmg 体积。

提交后等部署并核对：

```bash
gh run list --repo qiqiangvae/Bay --limit 1          # 应为 success
gh run watch <run-id> --repo qiqiangvae/Bay --exit-status
curl -sS -o /dev/null -w "%{http_code}\n" https://bay.qiqiang.online/
curl -sS -o /dev/null -w "%{http_code}\n" https://bay.qiqiang.online/bay-winmock.html
```

`https://qiqiangvae.github.io/Bay/` 会 301 到 `hello.qiqiang.online/Bay/`（账号级 user pages 自定义域的继承行为），别拿它当验收地址。

---

## 发版清单

- [ ] 敏感内容门禁退出码 0
- [ ] 三处版本号一致，`site/index.html` 四处已跟
- [ ] 临时分支提交、合并到 main
- [ ] 通用包已打，`lipo` 双架构，sha256 已记
- [ ] annotated tag 指向本次提交（重发同版本时已 `-f` 移动）
- [ ] main + tag 已 `send-pack`，`git fetch` 后无 ahead
- [ ] Release 有资产，回读 sha256 与本地一致
- [ ] cask 的 version / sha256 已改，`brew audit` 干净，`brew reinstall` 通过
- [ ] 官网部署 success（若本次改了 `site/`）
