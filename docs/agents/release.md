# 发版手册：提交 → 打包 → tag → Release → Homebrew

一次发版要走完的五段。**照这个顺序做，别临时发明步骤**：每一段都有踩过的坑，顺序错了会留下对不上的 tag 或 sha256。

只涉及两个仓库：

| 仓库 | 放什么 |
| --- | --- |
| 源码仓库（当前目录） | 源码、`site/` 官网、Release 里的 dmg |
| `homebrew-<名字>` tap 仓库 | 只放 `Casks/<cask>.rb` |

## 变量：都在命令里现算，不写死

下面所有命令都在**仓库根目录**执行，两个变量先取一次：

```bash
REPO_URL=git@github.com:qiqiangvae/Bay.git                                        # SSH 形式，send-pack 用
TAP=$(brew tap-info --json qiqiangvae/bay | jq -r '.[0].path')                    # tap 本地目录，现问 brew
```

仓库与域名的实体（改了就整体替换）：

| 东西 | 值 |
| --- | --- |
| 源码仓库 | `qiqiangvae/Bay` |
| tap 仓库 | `qiqiangvae/homebrew-bay`（tap 名 `qiqiangvae/bay`，cask 名 `bay`） |
| 官网 | `https://bay.qiqiang.online`（`site/CNAME` 里也是它） |

`send-pack` 只吃完整 URL、不吃 `origin` 别名，也不支持 https，所以必须写 `REPO_URL` 那种形式。

---

## 0. 开工前的三件检查

```bash
git status --short          # 必须为空：有未提交改动先归到本次分支里
git log --oneline -1
grep -h '^version' Cargo.toml; grep -h '"version"' tauri.conf.json package.json
```

**① 敏感内容门禁**（任何 `git commit` / `git push` 之前必跑，仓库是公开的）：

```bash
bash ~/.agents/skills/coding-publish-skill/scripts/scan-sensitive.sh
```

退出码 0 才算过；它自己会 `git add -A` 再扫索引，所以先让它扫、再提交。硬门禁报 `.gitignore` 未覆盖时，补 `.env` / `*.pem` / `*.key` 即可放行。

**② 版本号**：按语义化版本取号，小优化进 patch 位（`0.1.5 → 0.1.6`）。**同一个版本号只发一次**；要重发同版本的包，走第 3 节的「版本不变重打」。

**③ 脱敏**：这仓库对外，截图、mock、文案里不许出现本机用户名、真实路径、真实文件时间与体积。写法参考 `docs/prototype/bay-winmock.template.html`（家目录写 `主目录`，路径写 `~/Projects/<项目名>`，时间与体积用虚构值）。

---

## 1. 提交：改动先进 release/next，main 只在发版时动

main 不接直接提交，也不接日常合并。平时的改动一律先在临时分支上提交，再合进下一次发版的分支 `release/next`：

```bash
git switch -c <topic>              # 例：fix/tab-restore、site/brew-install
git add -A
git commit -m "<type>: <一句话>"
git switch release/next            # 没有就先建：git switch -c release/next main
git merge --no-ff <topic> -m "merge: <一句话>合并到 release/next"
git branch -d <topic>
```

**合并前问一句用户**（仓库规矩），除非用户当次已明确说「合并 / 推上去」。

到发版才把 `release/next` 合进 main，打包、tag 都跟着这次提交走：

```bash
git switch main
git merge --no-ff release/next -m "merge: <version> 发版"
```

`release/next` 只在本机，不推送；main 等到第 4 节才 `send-pack` 上去。

---

## 2. 打包：通用二进制

打包前 main 上必须已经有第 1 节那次 `release/next` 的发版合并——tag 与 dmg 都要对得上它。

**先确认签名证书在钥匙串里**（没有就别打，见文末「签名证书」）：

```bash
security find-identity -v -p codesigning     # 必须有 "Bay Self-Signed"
```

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
APP=target/universal-apple-darwin/release/bundle/macos/Bay.app
DMG=target/universal-apple-darwin/release/bundle/dmg/Bay_<version>_universal.dmg
shasum -a 256 "$DMG"
lipo -info target/universal-apple-darwin/release/Bay      # 应含 x86_64 与 arm64
plutil -p "$APP/Contents/Info.plist" | grep -E 'CFBundleShortVersionString|NS.*UsageDescription'
codesign --verify --deep --strict --verbose=2 "$APP"
codesign -d -r- "$APP"                                    # 必须是 identifier + certificate root，出现 cdhash 就是没签上
```

---

## 3. tag：跟着「被打包的那次提交」走

```bash
git tag -a v<version> -m "v<version>: <这版一句话>"
```

**版本不变重打时**（已发过同版本号，又用同一版本号重新出包）：把 tag 挪到新提交，否则 tag 指向的源码和 dmg 不是同一份。

```bash
git tag -f -a v<version> -m "v<version>: <一句话>" <新提交>
```

---

## 4. 推送：这台机器不用 `git push`

**已知环境问题**：这台机器上 `git push`（含 `--dry-run`、含不存在的远端）会被系统直接 SIGKILL（exit 137）。`git ls-remote`、`git fetch`、`git send-pack` 都正常。所以一律用 `send-pack`：

```bash
SENDPACK="git send-pack --verbose $REPO_URL"

# main（第一次推可以带 -u 的替代：推完手动设上游）
$SENDPACK refs/heads/main:refs/heads/main
git fetch origin && git branch -u origin/main

# 新 tag
$SENDPACK refs/tags/v<version>:refs/tags/v<version>

# 移动过 tag：refspec 前面加 + 才允许覆盖
$SENDPACK +refs/tags/v<version>:refs/tags/v<version>

# main 与 tag 一起
$SENDPACK refs/heads/main:refs/heads/main refs/tags/v<version>:refs/tags/v<version>
```

两点注意：`send-pack` **不更新 remote-tracking**，推完 `git fetch` 一下 `git status` 才不显示 ahead；它也不吃 `-u`，上游要手设。

---

## 5. Release：先写 notes 文件，再上传

### 基准是上一个已发布 tag，不是提交日志

notes 只回答「用户从上一版升上来能感知到什么」。开写前先确认上一个已发布 tag 是哪一版（`git tag --sort=-v:refname | head -2`、`gh release list -L 2`），逐条过 `git log <上一个 tag>..HEAD`，一条一条判：

- **这条差异在上一版真的发出去过吗**：发出去过、这一版修好了，才算「修复」。同一开发周期里做出来又修掉的 bug，那版有问题的代码从没给用户装过，**不列修复**。
- 同周期返工直接并进对应新特性的描述。例：0.1.15 把「前往路径 `⌘K`」换成 `⇧⇧`，路径补全在旧入口上修好的隐藏目录问题只写进 `⇧⇧` 那一条，不占一条修复。
- 判据是 tag 里有没有那段代码，别凭印象：`git show <上一个 tag>:<文件> | grep <特征>`，查得到说明上一版就带着这个问题。
- **变动**（改键位、去入口、改默认值）单独一节，老用户只有这里能看到破坏性提醒。
- 对照的基准只能是已发布 tag；未发布的 main、上个提交、别人的分支都不算。

**基准只是写的时候怎么判，不进正文。** notes 是给用户看的，应用内「设置 › 数据与关于 › 更新日志」页会把这段 markdown 原样渲染出来，所以：

- 不写编辑口径的句子——「与上一个发布版相比，用户能感知到的差异如下」这类，用户读到只会觉得莫名其妙；正文第一行就是内容。
- 不写实现原因——「字号被等宽样式钉死」「分支被 ⇧ 判定卡死」是提交信息的话，正文只写用户看得到的现象与结果（「编辑态几乎没变化，`⌘+` 也按不出来；现在都能调」）。
- 不写内部文件名、模块名、字段名（`help.md`、`state.json`、`mddeco`），也不写提交条数、测试条数、代码行数。
- 一句话一条，主语是用户能碰到的那个东西（编辑页、演示模式、菜单栏），不是改动本身。

notes 写进 `/tmp/`，不落在仓库里：

```bash
cat > /tmp/release-notes-v<version>.md <<'EOF'
## Bay <version>

### 新增 / 变动 / 修复 / 安装
- 一句话一条，写用户能感知的变化
EOF
```

**凡是签名身份变了的版本**（第一次签名、换证书），notes 里必须写一次性迁移说明，否则老用户会以为「还是打不开」：

> 本次为 Bay 加上了稳定的代码签名。之前版本每次更新会让 macOS 忘记你给过的文件夹授权。请**最后再做一次**：退出 Bay → 终端运行 `tccutil reset All com.bay.filemanager` → 重新打开 Bay 并允许桌面/文稿/下载访问。此后升级不再要求重新授权。

**新版本**：

```bash
gh release create v<version> "$DMG" \
  --title "v<version>" --notes-file /tmp/release-notes-v<version>.md
```

（在仓库目录里执行，`gh` 自己认仓库；跨目录才需要 `--repo <owner>/<repo>`。）

**同版本重发**（资产覆盖 + 说明可改）：

```bash
gh release upload v<version> "$DMG" --clobber
gh release edit   v<version> --notes-file /tmp/release-notes-v<version>.md
```

上传后不再下载回读：`gh release create` 退出码 0 就表示资产已落，GitHub 会自己算一份 `digest`（应用内更新靠它校验，见第 7 节），要瞄一眼就 `gh release view v<version> --json assets`，不下载、秒回。

---

## 6. Homebrew：改 cask 两行，推 tap

cask 在 tap 仓库里，目录用上面的 `$TAP`：`$TAP/Casks/bay.rb`。

`url` 用 `#{version}` 拼，**只有两行要改**：`version` 与 `sha256`（取第 2 节打出来的那个 dmg）。

```bash
cd "$TAP"
brew audit --cask qiqiangvae/bay/bay       # 必须无输出、退出码 0；有废弃告警先修
git add Casks/bay.rb && git commit -m "bay <version>"
git send-pack git@github.com:qiqiangvae/homebrew-bay.git refs/heads/main:refs/heads/main
```

**不装一遍验证**：装那一下会替换本机的 `/Applications/Bay.app`，费时且打乱本机装的版本。cask 那两行对不对得上，`brew audit` 干净 + Release 资产的 `digest` 与本地 dmg 的 sha256 一致（`gh release view … --json assets` 里的 `digest`）就够了。

几个已知点：

- **brew 7 的 tap 信任**：第三方 tap 可能要先 `brew trust qiqiangvae/bay`；正常 `brew install` 会自己 tap。
- **cask 写法**：`url` 里别写 `verified:`（已废弃），`depends_on macos:` 用符号形式 `:monterey`，不要 `">= :monterey"`。
- **卸载保留设置**，`--zap` 才删 `~/Library/Application Support/<App>`（cask 里已声明）。
- 用户侧：`brew install --cask qiqiangvae/bay/bay`、`brew upgrade --cask bay`。

---

## 7. 更新通道：用户侧怎么拿到新版

应用里有「设置 › 数据与关于 › 关于 › 版本 › 检查更新」，**版本真相只有 GitHub Release 的 `releases/latest`**——cask 的 `url` 也指它，所以不要再维护第二个版本文件。

| 环节 | 依赖的 GitHub 事实 | 发版时要保证 |
| --- | --- | --- |
| 检查 | `tag_name` 去掉 `v` 后按三段比较 | tag 必须是 `vX.Y.Z` |
| 下载 | `assets[]` 里有个名字以 `.dmg` 结尾、带 `digest: sha256:…` 的资产 | 资产别改名成非 dmg；Release 资产必须带 digest（没有就拒绝下载） |
| 说明页 | `html_url` | — |
| 手动升级 | cask 的 `version` / `sha256` | 第 6 节那两行 |

应用内「更新日志」读的是**最近 5 版**：一次 `GET /releases?per_page=5`（与只查最新同为 1 次请求），跳过草稿与预发布，一版一段（版本当 h2，notes 里的「新增 / 修复 / 安装」是 h3），更早的引去 Releases 页。它只读、不参与「要不要更新」的判断——那个判断只看第一条。所以每次发版的 Release 正文就是用户会在应用里读到的那一版 changelog（口径见第 5 节）。

应用内的两条路：

- **下载**：系统 `curl` 下到 `~/Downloads/<资产名>`，用 API 给的 `digest` 核 sha256，对不上就删包报错。同名文件已存在且校验通过时直接复用，不重复下。
- **安装**：挂载 dmg → `ditto` 到 `/Applications/.Bay.app.new` → 换位成 `/Applications/Bay.app` → 卸载 → 由一个脱离本进程的 `sh` 等本进程 pid 消失再 `open` 新版 → 本进程退出。这一步**不能让还活着的自己去 `open`**：它占着同一个 bundle id，LaunchServices 只做激活，即使磁盘上的包已经换过也返回 0 而不启新实例。只认**装在「应用程序」里**的那份；dev 跑出来的裸二进制或别处的副本会提示手动安装。

**什么时候查**：启动时静默查一次（开关「静默下载更新」开着、没有待安装包、距上次检查满一天；检查失败的也占掉这一天，GitHub 不可达时不会每次启动都打），此外只有菜单 / 设置里点「检查更新」和打开更新日志那两处，**没有轮询**——未登录的 GitHub API 是每小时 60 次/IP，shared NAT 很容易打满。查到新版本就按开关接着下，下完那一刻给一条带「安装」的提示，侧栏设置齿轮与设置索引「数据与关于」各带一枚小点。待安装包（版本 / 资产名 / URL / sha256 / 大小 / 落点）写进 `state.json` 的 `updateReady`：退出再进来不用重查重下，dmg 被删或版本已不新时读回就清掉。安装仍要人点一下。

两件容易踩的事：

- **发布后第一次有人启动才会被下走**：发完版别指望用户立刻看到提示；一个装过旧版的用户在隔天的第一次启动里才会拿到 `update.check → update.download` 这一串。想让他马上装，就在 Release 正文里写一句。
- **brew 用户点了应用内安装**：Homebrew 记的版本会旧一拍，下次 `brew upgrade --cask bay` 会补装一次，不损坏。更新是自管的话就别再劝他 brew。

改了这一块的代码，冒烟一次就够：重启一次应用，`logs/bay.log` 里应该有一条 `update.check`（字段含 installed / latest / has_update / silent）；本地版本等于线上时设置为「已是最新」，真查到新版本则应当自动开始下载并弹「已下好」。

## 8. 官网：改了 UI 或版本号才需要动

`site/` 是发布目录，Pages 只在 `site/**` 或工作流文件变化时触发。

**改了 app 的 UI**（`ui/src/style.css`、图标）：首屏那张窗口是 app 的真界面，要重新生成——

```bash
node docs/prototype/build-winmock.mjs
```

一次产出两份：`docs/prototype/bay-winmock.html`（链 `ui/src/style.css`，原型里看）+ `site/bay-winmock.html`（内联样式，站点用）。

**改了版本号**：`site/index.html` 里有四处写死——导航「下载 vX.Y.Z」、首屏眉标 `vX.Y.Z`、安装节的 dmg 文件名、dmg 体积。「04 底座」那段还有四个数字跟着包体与代码变：整包体积、可执行文件体积、直接依赖个数、单元测试条数，一起核一遍。

提交后等部署并核对：

```bash
gh run list --limit 1                        # 应为 success
gh run watch <run-id> --exit-status
curl -sS -o /dev/null -w "%{http_code}\n" "https://bay.qiqiang.online/"
curl -sS -o /dev/null -w "%{http_code}\n" "https://bay.qiqiang.online/bay-winmock.html"
```

`qiqiangvae.github.io/Bay` 会 301 到账号级 user pages 的自定义域，别拿它当验收地址。

---

## 附：签名证书

包必须每次都用同一张证书签。TCC 按签名身份记「哪些文件夹已授权」；证书换了就是另一个 app，用户之前的授权全部清零。

```bash
security find-identity -v -p codesigning     # 应有 "Bay Self-Signed"
```

证书与私钥在发版机 `~/.bay-signing/`（`bay.key` / `bay.crt` / `bay.p12`），10 年有效（2036 年前不用换）。**换机器或重装系统时导入备份的 p12，不要重新生成**：

```bash
security import ~/.bay-signing/bay.p12 -k ~/Library/Keychains/login.keychain-db \
  -P "<p12 密码>" -T /usr/bin/codesign
security add-trusted-cert -p codeSign -r trustRoot \
  -k ~/Library/Keychains/login.keychain-db ~/.bay-signing/bay.crt
security find-identity -v -p codesigning
```

两个已踩过的坑：

- openssl 4 直接 `-export` 出来的 p12 在 `security import` 会报 `MAC verification failed`——加 `-legacy` 重新导出（旧 RC2/3DES 编码）即可；或者分别导入 PEM 证书 + `openssl rsa -traditional` 转出的 PKCS#1 私钥。
- `security import` 不认 PKCS#8 PEM 私钥，PKCS#1 才认。

签名后 `codesign -d -r- Bay.app` 的 designated requirement 应是 `identifier "com.bay.filemanager" and certificate root = H"…"`。自签不解决 Gatekeeper，首次打开仍需右键「打开」；私钥跟 p12 密码一起放密码管理器，绝不进仓库。

---

## 发版清单

- [ ] 敏感内容门禁退出码 0
- [ ] 三处版本号一致，`site/index.html` 四处已跟（若本次发版）
- [ ] 证书在钥匙串（"Bay Self-Signed"），`security find-identity -v -p codesigning` 有它
- [ ] 本次改动都已合进 `release/next`（临时分支已合入并删掉），发版时 `release/next` 已合进 main
- [ ] 通用包已打，`lipo` 双架构，sha256 已记
- [ ] 包已签名：`codesign --verify --deep --strict` 通过，`codesign -d -r-` 是证书身份（不是 cdhash、不是 not signed）
- [ ] 签名身份有变化时，Release notes 里写了「最后一次重新授权」的迁移说明
- [ ] notes 以上一个已发布 tag 为基准，同周期返工不单列「修复」；正文是对客文案（无基准句、无实现原因、无内部文件名）
- [ ] annotated tag 指向本次提交（重发同版本时已 `-f` 移动）
- [ ] main + tag 已 `send-pack`，`git fetch` 后无 ahead
- [ ] Release 有资产，资产带 `digest`
- [ ] cask 的 version / sha256 已改，`brew audit` 干净，tap 已推
- [ ] 官网部署 success（若本次改了 `site/`）
- [ ] 若改了更新相关代码：设置里点「检查更新」显示「已是最新」
