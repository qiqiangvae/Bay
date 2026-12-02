## 通用行为准则

1. 任何涉及到 UI 的变动，都需要在 `docs/prototype/` 中先给出原型，同意后再进行代码修改；合并代码遇到冲突时，也要修改原型；改完之后告诉用户是原型是哪个文件，并询问意见。
2. 任何情况下 mian 分支都不允许提交代码，如果有代码改动，则必须新建一个临时分支，提交代码后合并到 main 分支，每次合并代码之前必须询问用户；永远不能推动推送远程main分支。
3. readme.md 文件不需要说明技术方案和产品进化过程中的细节，只需要关注当前是什么、有什么，简单说明即可；
4. 开发测试过程中，严禁使用真实文件。如果需要操作，自己生成 demo 文件。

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
