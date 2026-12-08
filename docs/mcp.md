# Bay 的 MCP 工具

Bay 开一个 MCP 服务器给 agent 用，只干一件事：**把该让用户看见的东西交到界面上**。译文进译文面板，文件在列表里被圈出来、目录被打开，长任务在状态栏里报进度。它不是文件操作 API——不写文件、不改选中、不读布局、不关面板。

四个工具，按**能力**分：

| 工具 | 干什么 | 用在哪 |
| --- | --- | --- |
| `bay_translation` | 把一批译文写进译文面板（可以边译边写） | 翻译这条链路的呈现面 |
| `bay_point` | 在文件列表里圈出几个文件给用户看（描边，不改选中） | 与能力无关，任何「你看一眼这个」 |
| `bay_open` | 把一块面板开到眼前：某个目录页，或某份译文 | 与能力无关，定位用 |
| `bay_progress` | 在状态栏登记 / 更新 / 结束一条任务进度 | 长任务让用户在别的页面也看得见 |

## 怎么接进来的

会话建立时 Bay 在 `session/new` 的 `mcp_servers` 里带一个 stdio 服务器：命令就是**当前这个可执行文件**加 `--mcp-server`，环境变量 `BAY_SESSION` 是本次会话的令牌。

```
Bay --mcp-server        # 只跑 stdio JSON-RPC，不开窗口、不读设置、不落盘
```

服务器不自己处理业务：每次 `tools/call` 都把 `{session, tool, args}` 写成一行 JSON，通过本机 unix socket 转给 GUI，再把 GUI 的一行 JSON 变成 MCP 的 tool result 回给 agent。

```
~/Library/Application Support/Bay/mcp.sock     # 目录 0700，socket 0600
```

令牌不是安全边界（socket 只在本机、只有本用户能连），它只回答「这条调用属于现存的哪一次会话」：会话重建、连接断开、一轮结束之后旧令牌即失效。

客户端把工具**延迟加载**，模型通常先调 `ToolSearch` 再调用，所以 prompt 里要点名工具（Bay 自己的翻译 prompt 就这么写）：

> 结果用工具 `bay_translation` 提交给 Bay……如果 `bay_translation` 不在直连工具里，先用 ToolSearch 找到它再调用。

## 协议面

标准 stdio JSON-RPC，一行一条：

| 方法 | 行为 |
| --- | --- |
| `initialize` | 回 `protocolVersion`（按对方报的回落，缺省 `2025-06-18`）、`capabilities.tools`、`serverInfo{name:"bay", version}` |
| `ping` | 回空对象 |
| `tools/list` | 四个工具的工具表 |
| `tools/call` | 转发给 GUI；成功/失败都落成 `content[0].text`，失败带 `isError: true` |
| 其它（含 `server/discover`） | `-32601 method not found`——新版客户端开场会问这一下，不认就回落到 `initialize` |
| 通知（没有 `id`） | 不回话 |

`tools/call` 的文本回执：

- `bay_translation`：`已写进面板：累计 12 段 · 提交 sub_1`——句柄（提交 id）和进度都在这一句里
- `bay_point`：`hit 2`；一个都没圈到时是 `hit 0：那个目录这会儿没开着，先用 bay_open 打开它再指`
- `bay_open`：`已打开（placed: here，新开一块）`，或 `已经开着（placed: here）`
- `bay_progress`：`已更新状态栏进度`
- 参数错、会话失效、这一轮已经结束、界面没回应：都是 `isError: true` 加一句原因

回执里的句柄是**唯一**能到模型眼前的信息（工具结果只有这段文字），所以 id、`hit`、`placed`、`created` 都原样写在里面，不能被压成一句「已交给 Bay」。

## bay_translation

写进**这一轮**的译文面板。同一轮里的多次调用合成同一份：第一次铸造提交 id `sub_N`，后续复用，段数累加。可以一次交完，也可以边译边交——面板边出，卡片头的读数是派生的 `第 N/M`。

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `blocks` | 是 | `[{dst, src?}]`，按段落顺序；`dst` 是译文，`src` 是对应的原文（缺了就没有原文/对照两个视图） |
| `total` | 否 | 这一轮总段数，第一批给一次；给了才读得出 `第 N/M` |
| `title` | 否 | 面板标签与导出名的主体；给了 `path` 就从文件名推 |
| `path` | 否 | 源文件的绝对路径；**只有这一轮没有文件上下文时才需要给**（对话里贴一段文本让它翻，就不给） |
| `lang` | 否 | 目标语言标签，有它导出名才带语言后缀 |

**段是追加单位，不是排版单位**：一次调用交一批、同一轮累加成一份，版面按空行拼回去渲染；`src` 只是给这一段配原文，配对关系只存在这里（导出对照直接读它，不从正文重切）。切得粗一点粗到整篇一段也不算错，只是没了逐段对照。

回执：`{ ok, id, steps }`——`id` 是这份译文的提交 id，`steps` 是这一轮累计写了多少段。落在哪块面板、什么时候出现，由界面按「这一轮有成品」的规则决定（见 [内容与 Agent 方案](../.scratch/content-agent/spec.md)），工具不负责开面板。

校验上限（越界直接拒，坏数据不进面板）：

| 项 | 上限 | 报错 |
| --- | --- | --- |
| 段数 | 2000 | `段落太多了（N，上限 2000）` |
| 单段 `dst` / `src` | 32KB | `有一段太长了（单段上限 32KB）` |
| 一次调用的正文总量 | 4MB | `整份太大了（上限 4MB），分批交` |
| `blocks` 空 | — | `blocks 是空的` |
| `total` | 必须 > 0 | `total 要大于 0` |
| `path` 与这一轮的文件不一致 | — | `path 不是这一轮要翻的文件：<给的>` |

## bay_point

在文件列表里把指定的文件圈出来：1.5px 描边 + 左侧一道竖条，2 秒后自己消失。**不是选中**——用户按 `⌘⌫` 删的仍然是原来那个选中项。

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `paths` | 是 | 绝对路径，1–50 条；每一项都必须是磁盘上真实存在的文件或目录 |
| `note` | 否 | 一句话理由，跟圈一起出现、一起消失（≤ 40 字） |

回给 agent 的是 `hit N`——界面上真圈到的条数（JSON 回执是 `{ ok, hit }`，它不再单独往模型那边走）。

- `hit: 0` 不报错，它是有意义的信息：那个目录没开着面板。想让用户看到就先 `bay_open` 打开那个目录，再指一次。
- 路径不存在直接拒：`这个路径不存在：<path>`（这就是提示 agent 先去确认路径）。超过 50 条：`路径太多了（N，上限 50）`。

## bay_open

把一块面板开到用户眼前。已经开着就什么都不做，也不抢键盘焦点。

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `target` | 是 | 目录绝对路径，或提交 id（`sub_...`） |
| `place` | 否 | `here`（当前面板区）\| `beside`（旁边新开一组），缺省 `here`；布局没有标签层，所以没有 `tab` |

回给 agent 的是 `已打开（placed: here，新开一块）` 或 `已经开着（placed: here）`——`created` 就是「新开」和「已经在」的区别（JSON 回执 `{ ok, placed, created }`）。`sub_...` 找不到（例如重启过 Bay，那份只在内存里）：`{ ok: false, error: "找不到这份译文（可能已经重启过 Bay）" }`。

打开目录时会**等目录条目读完再回执**（最多约 1 秒），否则紧跟着的 `bay_point` 会误判成 `hit: 0`。

`place` 只认 `here` / `beside`，其它值：`place 只认 here / beside：<给的值>`。

## bay_progress

在窗口底部的状态栏登记一条任务进度。**粒度由 Agent 自己决定**：同一个 `id` 连着报就是一条，不给 `id` 就是这一轮一条；报一条 `state: "done"` 或这一轮结束，它就从槽位里消失。状态栏只显示最近开始的那条，两条以上时尾部出现展开按钮，浮层列出全部运行中的任务。

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 是 | 任务名，一句话（≤ 80 字） |
| `id` | 否 | 任务标识；同一任务后续调用复用它。缺省用这一轮的 request id |
| `detail` | 否 | 副文案：当前步骤、路径或计数（≤ 200 字） |
| `done` | 否 | 已完成量；不给按 0 |
| `total` | 否 | 总量；不给或 0 就画不定式条。`done > total` 时截到 `total` |
| `state` | 否 | `running`（缺省）\| `done`；`done` 把这条从状态栏移除 |

回执只有 `{ ok: true }`，界面不回报渲染结果——进度是给人看的，不是给 Agent 纠错用的。

- 负数的 `done` / `total` 直接拒：`done 不能是负数` / `total 不能是负数`。
- `state` 只认 `running` / `done`：`state 只有 running / done：<给的值>`。
- 同一轮里 Agent 一旦用过这个工具，这一轮的被动工具行就不再兜底成任务（避免一条任务被画两遍）。

## 回执与自我纠错

agent 不读界面布局（没有这种工具），它靠每次调用的回执知道发生了什么：

- 圈中了几个（`hit`）、放在哪（`placed`）、是不是新开的（`created`）——都是界面给的，工具不猜。
- 定位类调用**要等界面回话**：事件发出去后等 5 秒，超时回 `界面没有回应（可能正在忙别的）`。界面不回话就等于开环，所以宁可报超时，也不假装成功。
- 会话层面的三种拒绝：`这个会话已经失效`（令牌不在表里）、`这一轮已经结束了`（迟到的调用）、`连不上 Bay（应用还在跑吗）`（socket 连不上）。

## 权限

四个工具都标了 `readOnlyHint: true`，正常不会触发权限请求。真发了（客户端按工具标题问）Bay 也认得出来：标题里带 `bay_translation` / `bay_point` / `bay_open` / `bay_progress` 就替用户放行，优先 `allow_always`，其次 `allow_once`，不弹卡——它们只往用户正在等的面板里投递数据。别家的工具照旧问用户。

## 明确不做

- **不让东西消失**：没有关闭、移动、重排面板的工具，也不调整尺寸。
- **不改选中**：`bay_point` 只是描边，`bay_open` 不改变选择；文件操作走 agent 自己的工具。
- **不写文件**：保存是 agent 自己的事（它有脚本执行能力），Bay 只负责把眼睛带过去。
- **不读布局**：没有「当前长什么样」的查询工具，只有回执。
- **进度只报不管**：`bay_progress` 只写状态栏，不读写文件、不改变任何任务的执行；Agent 不报时界面按工具行兜底成「这一轮在跑」。段数仍由 `bay_translation` 的累加派生。
- **没有面板代号**：`sub_...` 是 Bay 铸造的内部身份，只用来在一条会话里指名一份译文，不构成对布局的认知。

## 手工调试

服务器是纯 stdio，可以先单独跑一遍握手（`BAY_SESSION` 得是活着的会话令牌，所以只有 `initialize` / `tools/list` / `ping` 能这么验）：

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | ./target/debug/Bay --mcp-server
```

确认 socket 在：

```bash
ls -l "$HOME/Library/Application Support/Bay/mcp.sock"
```

`tools/call` 的完整链路只能实机验：起 Bay → 在 Agent 面板让它翻译一份文件 → 对话里出现 `bay: bay_translation` 那一行、译文面板边写边出。

## 测试

- `src/app/mcp.rs` 的单测覆盖工具表（四个、都只读）、参数规范化与上限、`place` 词汇表、一轮一次提交 id、进度参数截断与状态校验、定位回执按 call id 匹配、stdio 的 `initialize` / `tools/list` / 通知不回话。
- `src/app/agent.rs` 的单测覆盖自家工具的权限放行（别的工具不掺和）。
- 交互层（面板怎么出现、什么时候出现）在 `ui/test/` 与原型里：见 [docs/prototype/bay-agent-panel-prototype.html](prototype/bay-agent-panel-prototype.html)。
