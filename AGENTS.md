## 通用行为准则

1. 任何涉及到 UI 的变动，都需要在 `docs/prototype/` 中先给出原型，同意后再进行代码修改；合并代码遇到冲突时，也要修改原型；改完之后告诉用户是原型是哪个文件，并询问意见。
2. main 分支只接收发版时的合并，任何情况下都不在 main 上提交代码。有代码改动就新建临时分支，提交后合并到下一次发版的 `release/next`（不存在就从 main 建），每次合并之前必须询问用户；到发版时才把 `release/next` 合进 main；永远不能 push 远程 main。
3. readme.md 文件不需要说明技术方案和产品进化过程中的细节，只需要关注当前是什么、有什么，简单说明即可；
4. 验收一律在固定沙箱里做：`~/Bay-验收沙箱`，用 `scripts/verify-sandbox.sh` 重建。启动应用时把沙箱路径当参数传给它：`target/debug/Bay ~/Bay-验收沙箱`。拖放、粘贴、解压这些会动真实文件的验收全部在这里跑，需要新场景就往生成脚本里加一个区，不去碰用户自己的目录。每个区测什么、按什么顺序验收，见沙箱自带的 `README-验收说明.md`。
5. 启动开发版要在用户自己的终端里，不在沙箱化的执行环境里拉起：子进程会继承写入限制，拖放与粘贴会假报 `operation not permitted`，看起来像应用坏了。

## 打包发布行为

1. 每次打包必须同时打上 tag；
2. 如果是小优化，则用小版本号，如 0.1.1 -> 0.1.2；
3. 发版（提交 → 打包 → tag → GitHub Release → Homebrew tap → 官网）按 [docs/agents/release.md](docs/agents/release.md) 这个操作手册走：顺序、命令、校验清单都在里面，别临时发明步骤。其中两件事最容易漏——推送要用 `git send-pack`（这台机器 `git push` 会被杀），Release 传完必须回读 sha256。

## Agent skills

### Issue tracker

Issues and specs live as markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
