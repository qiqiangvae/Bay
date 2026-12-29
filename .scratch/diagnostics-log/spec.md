# 诊断日志与埋点

## 背景

Bay 从 Finder / Dock 启动时 stderr 没有去处，现在排查线上问题只能靠用户口述。2026-12 那条「macOS 26.7.3 上双击文件没反应」就是典型：整条链路（双击事件 → IPC → `NSWorkspace.openURL`）哪一段断了，从用户描述里分不出来。需要在关键路径上留够埋点，并把日志存在本机、由用户自己取出贴过来。

## 目标

1. 用户反馈一个问题时，一份 `bay.log` 能回答：功能有没有被调用、走到了哪一步、失败原因是什么。
2. 日志只在本机，不上传、不联网、不含文件内容与凭据；用户可以直接看、直接删。
3. 写入不能拖慢主流程，也不能因为写日志失败影响任何功能。

## 日志文件

- 位置：`~/Library/Application Support/Bay/logs/bay.log`（与数据目录 `data/` 同级，设置页「数据位置」打开的是 `data/`，不包含日志）。
- 轮转：单文件超过 1 MB 时改名为 `bay.log.1`（只保留这一份），再从空文件写。
- 格式：`2026-12-04 12:03:11.234 inf tag key=value key=value`，一行一条，`value` 里没有空格（路径走下面的缩写规则），行内不换行。
- 级别：
  - `inf`：正常事件，用来确认「这一步发生过」；
  - `wrn`：降级、可恢复失败、兜底路径被用到；
  - `err`：用户可感知的失败（前端会弹 toast 的那一类）。
- 写入：每行 `OpenOptions::append(true).create(true)` 打开、写、关闭；单行上限 8 KB，超出的部分截断并标 `…`。任何 io 错误静默丢弃。
- 启动时写一条环境信息作为分隔，日志里能看出「这次是哪个版本、哪个系统」。
- 设置页「数据与关于」的「数据位置」已经能打开这个目录，本轮不加新入口；要一键导出再另做原型。

## 脱敏规则

### 路径

所有路径一律走 `redact_path`：

- 家目录替换成 `~`（同时消掉用户名）；
- 只保留最后 2 层目录，更深的用 `…/` 折掉：`~/…/Documents/2026/***.png`；
- 文件名只留扩展名：`***.<ext>`；没有扩展名写 `***`；
- 外置卷保留卷名（`/Volumes/<卷名>/…/<最后两层>/***.ext`），排查卷相关问题时需要它。

日志里不出现第二种路径写法，禁止直接 `{:?}` 打印 `PathBuf`。

### 永不写入

- 文件内容、文本预览、剪贴板内容；
- Agent 的 prompt / 回复 / 思考、翻译原文与译文、MCP 工具的请求体；
- 完整命令行（可能带 `HTTPS_PROXY`、token、密钥）：只记首个 token 的 basename；
- 环境变量值；PATH 只记「探测成功 / 超时 / 失败」；
- URL 的 query 与 fragment：只记 `scheme://host/path`，更新下载只记文件名；
- MCP / ACP 的令牌与会话 id：只记前 4 位哈希；
- IP、主机名、网络卷地址；
- 用户名原始串（家目录缩写后不出现）。

敏感字段宁可少记，也不能为了排查把上面这些写进去。

## 埋点清单

tag 用 `模块.动作` 命名，方便 `grep '^.* open\.'` 这种按段取。

### 启动与生命周期

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 1 | `app.boot` | `main.rs` setup 开头 | 版本、macOS 版本、架构、界面语言 | inf |
| 2 | `app.boot.data` | `main.rs` setup | 数据目录（redact）、draft prune 清掉几个、失败原因 | inf / wrn |
| 3 | `app.boot.menu` | `main.rs` `build_menu` | 菜单构建成功 / 失败原因 | inf / err |
| 4 | `app.boot.subsys` | `main.rs` setup | MCP listen、剪贴板监听、外部打开监听的启动结果 | inf / wrn |
| 5 | `app.open_request` | `open_request::stash` | 来源（argv / RunEvent::Opened / reveal）、条数、去重后新增几条、窗口是否提到前台 | inf |
| 6 | `app.open_request.drop` | `open_request::paths_from_urls` / `cli_paths` | 被丢掉的 URL 协议名（不记 URL 本体）、不存在的 argv 条数 | wrn |
| 7 | `app.close_blocked` | `main.rs` `block_close` | 有 N 个操作在跑，关窗 / ⌘Q 被拦 | wrn |
| 8 | `app.exit` | `RunEvent::Exit` | 正常退出 | inf |
| 9 | `app.panic` | 全局 panic hook | panic 位置（file:line）、payload 类型、消息前 200 字（过 redact） | err |

### 打开与外部应用

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 10 | `open.path.call` | `commands::open_path` | 路径（redact）、扩展名、是否 bundle | inf |
| 11 | `open.path.ok` / `open.path.fail` | `reveal::open_path` | 耗时、失败原因（`openURL` 返回值 / 拿到的 error description） | inf / err |
| 12 | `open.with_app` | `platform::apps::open` | bundle id、结果、stderr 首行 | inf / err |
| 13 | `open.url` | `reveal::open_url` | scheme + host（不记 query）、结果 | inf / err |
| 14 | `reveal.finder` | `reveal::reveal_in_finder` | 路径（redact）、结果 | inf / err |
| 15 | `reveal.full_disk_access` | `reveal::open_full_disk_access` | 结果 | inf / wrn |
| 16 | `apps.for_path` | `platform::apps::for_path` | 缓存命中与否、候选数、默认 bundle、耗时 | inf |
| 17 | `apps.choose` | `platform::apps::choose` | 用户选了 / 取消、bundle id | inf |
| 18 | `apps.bundle_icon` | `platform::apps::bundle_icon` | 批量条数、成功几条 | wrn |
| 19 | `apps.external_list` | `platform::apps::list` | 每个候选是否安装（只记 bundle id）、自定义应用能否解析 | inf |
| 20 | `preview.show` / `preview.close` | `platform::preview` | `qlmanage` 起没起来、失败原因、是否顶掉了上一个 | inf / err |
| 21 | `dragout.start` | `platform::dragout::start` | 条数、copy/move、会话是否起来、失败原因 | inf / wrn |
| 22 | `clipboard.write` / `clipboard.read` | `platform::clipboard` | 条数、changeCount、失败原因（不记路径） | inf / err |
| 23 | `finder.reveal_watch` | `platform::finder::watch_reveals` | 收到的条数（原来写 `external-open.log`，并进 `bay.log`） | inf |
| 24 | `folder_handler.set` | `commands::set_folder_handler` | 目标 bundle、`LSHandlers` 与 `NSFileViewer` 写入结果（含 `killall lsd`） | inf / err |

### 目录、搜索与监听

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 25 | `dir.read` | `core::browse::read_entries` | 路径（redact）、条目数、耗时、失败码 | inf / err |
| 26 | `dir.read.skip` | `core::browse` | 跳过的条目数（读不了的子项）、原因类别 | wrn |
| 27 | `search.run` | `core::browse::search_entries` | 关键词长度与是否空（不记原文）、根目录（redact）、命中数、跳过目录数、耗时、取消 | inf |
| 28 | `watch.rebuild` | `core::watch` | 订阅目录数、FSEventStream 创建 / start 成败 | inf / wrn |
| 29 | `watch.change` | `core::watch` | 一次回调涉及的目录数（不记目录名） | inf |
| 30 | `measure.run` | `core::measure::measure` | 条数、字节总数、耗时、取消点 | inf |
| 31 | `volumes.mount` | `platform::volumes::mounted_volumes` | 卷数、每个卷的可用/总（现在是静默 `None`，失败要记） | inf / wrn |
| 32 | `places.build` | `platform::volumes::places` | 每个位置能否访问（只记 key） | wrn |

### 文件操作

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 33 | `op.start` | `commands::fs_op` | 类型、源条数、目标目录（redact）、冲突策略 | inf |
| 34 | `op.phase` | `core::ops` | 阶段切换（scan → run）、耗时 | inf |
| 35 | `op.conflict` | `core::ops::Runner::resolve` | 同名、策略、用户选择、是否 apply-to-all | inf |
| 36 | `op.done` | `commands::fs_op` | 耗时、创建条数、是否被取消 | inf |
| 37 | `op.fail` | `commands::fs_op` | 错误码、已创建条数、耗时 | err |
| 38 | `op.cancel` | `commands::op_cancel` | 在哪个阶段取消 | wrn |
| 39 | `op.resolve` | `commands::op_resolve` | 冲突决策 | inf |
| 40 | `archive.compress` / `archive.extract` | `core::archive` | 工具（ditto / bsdtar）、源条数、退出码、stderr 首行（脱敏）、失败阶段 | inf / err |
| 41 | `trash.one` | `platform::trash::trash_one` | NSFileManager 错误码、成功与否 | inf / err |
| 42 | `text.read` | `core::text::read` | 字节数、编码、结果 | inf / wrn |
| 43 | `text.save` | `core::text::save` | 字节数、编码、结果 | inf / err |
| 44 | `draft.write` / `draft.read` / `draft.clear` / `draft.prune` | `core::draft` | 备份条数、清理条数、失败原因 | inf / wrn |
| 45 | `image.read` / `image.paste_save` | `core::image` | 格式、字节数、结果 | inf / err |

### 持久化

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 46 | `state.load` / `state.save` | `commands::load_state` / `save_state` | 文件存在与否、字节数、解析失败→备份、写失败 | inf / wrn |
| 47 | `workspaces.load` / `workspaces.save` | 同上 | 工作区数、面板区数、失败原因 | inf / wrn |
| 48 | `visited.load` / `visited.save` | 同上 | 条目数、失败原因 | inf / wrn |
| 49 | `state.backup` | `commands::backup_state` | target、结果 | inf / wrn |
| 50 | `state.reset` | `commands::reset_state` | 删掉了哪几份 | inf |
| 51 | `state.restore.degrade` | 前端 `restorePrefs` / `restoreWorkspaces` | 哪一段被降级、原因（版本不符 / 字段非法 / 整体损坏） | wrn |

### Agent、MCP 与翻译

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 52 | `agent.probe` | `commands` / `agent::agent_probe` | 每条命令的首 token basename、找没找到、node 版本 | inf |
| 53 | `agent.path` | `agent::resolve_path` | 探测成功 / 超时 / 失败、是否回退默认 PATH | inf / wrn |
| 54 | `agent.start` | `agent::agent_start` | 命令首 token、generation、子进程起没起来 | inf |
| 55 | `agent.handshake` | `agent` 的 `connect_with` | initialize / session-new 成败、错误类别、stderr 尾 3 行（脱敏）、耗时 | inf / err |
| 56 | `agent.session` | restore / new session | 恢复还是新建、失败原因 | inf / wrn |
| 57 | `agent.turn` | `agent_prompt` / `agent_cancel` / 收尾 | 开始/结束、stopReason、耗时、工具调用名（不记参数） | inf / wrn |
| 58 | `agent.permission` | `ask_permission` | 请求类别、用户选择 | inf |
| 59 | `agent.disconnect` | `finish` / `shutdown` | 子进程退出码、是主动停还是自己断 | inf / wrn |
| 60 | `agent.config` | `agent_config_set` | 配置项 id、成功与否（不记值） | inf / wrn |
| 61 | `mcp.listen` | `mcp::listen` | socket 建没建成、权限设置、失败原因 | inf / err |
| 62 | `mcp.bridge` | `mcp::serve_bridge` / `dispatch` | 工具名、ok/err、错误类别、耗时（不记 args 实体） | inf / wrn |
| 63 | `mcp.tool` | `serve_bridge` 解析失败 | JSON 解析失败类别 | wrn |
| 64 | `translate.submit` | `commands` / `agent_prompt` 入口 | 块数、目标语言、requestId 前后缀（不记正文） | inf |
| 65 | `agent.history.load` / `save` / `forget` | `agent_history_*` | 页 id、条目数、失败原因 | inf / wrn |

### 更新

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 66 | `update.check` | 前端 `update` 流程 | 当前版本、最新版本、有无更新、请求失败原因 | inf / wrn |
| 67 | `update.download` | `update::update_download` | 文件名、字节数、sha256 对不对、curl stderr 首行（脱敏） | inf / err |
| 68 | `update.install` | `update::update_install` | hdiutil attach / ditto / detach / 替换 / 重启各阶段结果 | inf / err |
| 69 | `update.cancel` | 下载 / 安装取消 | 在哪个阶段 | wrn |

### 外观与系统

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 70 | `appicon.set` | `platform::appicon::set_icon` | shape / palette、结果（现在静默失败） | inf / wrn |
| 71 | `fonts.probe` | `platform::fonts::families` | 字体数、是否主线程 | inf / wrn |
| 72 | `locale.preferred` | `platform::locale` | 解析出的语言（不记原文列表） | inf |
| 73 | `menu.sync` | `main.rs` `sync_menu` | 成功 / 失败 | inf / wrn |

### 前端

前端通过新增的 `app_log` 命令写同一条日志（level / tag / msg / fields），只在下列位置调用：

| # | tag | 位置 | 记录 | 级别 |
|---|---|---|---|---|
| 74 | `ui.boot` | `main.ts` boot 收尾 | 页面数、面板区数、启动耗时 | inf |
| 75 | `ui.boot.fail` | boot 的 catch | 失败步骤、错误 message（过 redact） | err |
| 76 | `ui.error` | `window.onerror` / `unhandledrejection` | message、文件行、栈前 3 行（过 redact） | err |
| 77 | `ui.open.dblclick` | `openEntry` 里双击分支 | 条目类型（dir / file / symlink）、是否命中编辑器、视图模式 | inf |
| 78 | `ui.open.path.fail` | `ipc.openPath` 的 catch | 错误码（不记 message 里的路径） | err |
| 79 | `ui.op.fail` | `fs_op` 的 catch / `op:fail` | 操作类型、错误码 | err |
| 80 | `ui.ipc.drop` | 任何 `ipc.*.catch` 里未单独处理的错误 | 命令名、错误码 | wrn |

`ui.open.dblclick` 是这次问题里最关键的一条：日志里有它、没有 `open.path.call`，说明 IPC 没到后端；两条都有、没有 `open.path.ok`，说明 `NSWorkspace` 失败；三条齐了却什么都没发生，才轮到系统层。

## 实现结构

- `src/core/log.rs`：`info/warn/error(tag, msg, fields)`、`redact_path`、`redact_url`、`init()`（写启动头 + 装 panic hook）、`byte_size` 轮转。全程无锁（每次追加），失败静默。
- 调用点直接 `log::warn("open.path.fail", "openURL 返回 false", &[("path", &redact_path(path))])`，不引入日志框架、不引入 `log`/`tracing` 依赖。
- `src/app/commands.rs` 新增 `app_log(level, tag, msg, fields)`，只写、不做别的；`main.rs` 注册。
- `src/platform/finder.rs` 现有手写 `log()` 与 `external-open.log` 并进来，文件删掉。
- 前端 `ui/src/ipc.ts` 加 `appLog`，`ui/src/log.ts` 包一层（含 `redact` 的 JS 对应实现：家目录缩写 + 文件名打码），调用点按上表。

## 不做

- 不上报、不联网、不做性能指标聚合；
- 不做按模块分文件、不做多级目录、不做日志搜索界面；
- 不记录用户输入原文（搜索词、路径、对话、译文）；
- 不因为日志失败重试或提示用户。

## 验收

- `cargo test` 里补两条：`redact_path` 的家目录 / 深层 / 扩展名规则；写一条超 1 MB 后轮转成 `.1`。
- 新埋点跑一遍主流程（启动、浏览、双击打开、复制、搜索、翻译一轮、检查更新），`logs/bay.log` 里每条 tag 都有对应记录，且 `grep` 不到路径原文、用户名、URL query。
- 手测 26.7.3 那条：双击后按上面第 77–78 条的顺序对日志，能一眼分出事件层 / IPC 层 / NSWorkspace 层。
- `docs/architecture.md` 补「诊断日志」一节（位置、格式、脱敏口径、埋点纪律）。
