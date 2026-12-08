# Shell 工具箱

## 背景

zsh / bash / fish 的启动文件散在 home 下，加载顺序、PATH 叠加、别名被框架覆盖都靠猜；改坏 rc 会让终端起不来，而用户手里通常只有「保存前 cp 一份」这种兜底。Bay 已经有工具箱与 Hosts 页这套「分组 + Bay 管理块 + 块外只读」的模型，Shell 配置几乎是同一类问题。

## 目标

- 工具箱第三枚 Shell，全应用一张，没有路径 / 历史 / 选中，不可固定，打开落在当前面板区。
- 三个 shell 分页：zsh / bash / fish，默认取 `$SHELL`。
- 左栏：诊断、启动顺序、历史三个只读视图 + 四类管理人块分组（别名 / 缩写、环境变量、PATH、函数）。
- 只重写 Bay 管理块，块外内容原样保留；保存前快照、语法检查、原子写、健康探针，失败自动回滚。
- 历史：整文件快照，每文件最近 50 份 + 基线；恢复可以只换一组，也可以整份回到某版。

## 数据与文件

- 块标记：`# >>> bay:<group> >>>` / `# <<< bay:<group> <<<`；group 固定为 `alias` / `env` / `path` / `func`。
- 落点：
  - zsh：别名 / 变量 / 函数 → `~/.zshrc`；PATH → `~/.zprofile`
  - bash：别名 / 变量 / 函数 → `~/.bashrc`；PATH → `~/.bash_profile`
  - fish：全部 → `~/.config/fish/conf.d/bay.fish`（首次保存创建）
- 历史：`data/shell/history/index.json` + `snapshots/<id>.txt`；正文按快照文件存，按文件清理。
- 没有额外的分组 JSON：分组内容以文件里的管理块为准；停用等于整块移除，历史仍可找回。

## 交互

- 左栏点击只读视图 / 分组切换右栏；页头 shell 页签切换三套文件与分组。
- 分组编辑：名称 → 命令（别名），名称 = 值（变量），按顺序前插的路径（PATH）。增删行、拨开关都只标未保存；`⌘S` 或组头保存键才写盘。
- 保存确认卡显示将写入的块；成功后 toast 带「撤销」（恢复上一个版本）。
- 历史时间线：保存 / 外部修改 / 基线 / 恢复 / 自动回滚；版本详情有 diff，可「只恢复 bay:<group>」或「恢复整份文件」；基线可固定 / 取消固定。
- 诊断显式触发：起 3 次 `-i -l -c exit` 取中位数、读 PATH、逐文件 `-n`、扫明文密钥；不后台自动跑。
- 启动顺序静态列出各 shell 的 login / interactive / 所有 shell 文件；源码视图只读、高亮管理块。
- 窄于 620px 时左栏收成页头 `select`。

## 契约与安全

- 保存：比对扫描时返回的 `expectedHash`（外部改过回 `conflict`）→ 拍快照 → 组块 → 语法检查 → 临时文件 + rename（符号链接解析到真实文件，保留权限）→ 健康探针（5 秒超时）→ 成功记录版本 / 失败恢复上一版并记失败版本。
- 语法失败不落盘，保留编辑内容；探针失败自动回滚。
- 只接管 Bay 管理块；块外内容只读。多个块、缺结束标记直接报错，不猜着覆盖。
- 未保存改动只在内存；退出前有改动弹一次确认。
- 诊断 / 探针会执行用户配置，只在用户保存或点「开始检查」时发生。

## 实现落点

| 位置 | 内容 |
| --- | --- |
| `src/core/shell.rs` | 扫描、块解析 / 生成、序列化、事务保存、历史、诊断、探针 |
| `src/app/state.rs` | `shell_history_dir()`（`data/shell/history`） |
| `src/app/commands.rs` / `src/main.rs` | `shell_scan` / `shell_apply` / `shell_diag` / `shell_history` / `shell_history_pin` / `shell_restore` |
| `ui/src/shell.ts` | 页面渲染、编辑、保存 / 恢复确认、历史与诊断视图 |
| `ui/src/types.ts` / `workspace.ts` / `state.ts` | `kind=shell`、单例页、读回 |
| `ui/src/panes.ts` / `sidebar.ts` / `actions.ts` / `toolbarlayout.ts` / `main.ts` | 面板、侧栏、身份、工具栏、工具箱与 ⌘S |
| `ui/src/style.css` | `.shell-*` 样式 |
| `ui/src/i18n/shelltool.ts` | 英文译文 |

## 边界

- 不接管框架（oh-my-zsh / starship / nvm 等），只诊断。
- 不自动修复、不改块外正文、不合并外部修改；外部版本先拍快照。
- 不把 dotfiles 提交到 git，不写 `.bak` 到 home。
- 停用的分组不另存正文；需要找回时走历史。

## 验收

- `cargo test` 覆盖块解析 / 生成、块外内容保留、CRLF / BOM、注入标记、历史保留与当前标记、diff。
- `pnpm test` 覆盖 i18n 覆盖与查重、工具栏 scope、面板渲染；`tsc --noEmit` 与 `vite build` 通过。
- 原型：`docs/prototype/bay-toolbox-shell-prototype.html`。
