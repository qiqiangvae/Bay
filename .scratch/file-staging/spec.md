# 文件暂存区（Staging Area）

## 背景

搬运文件现在有两条路：选中 → `F5` / `F6` 复制·移到另一块面板；或者 `⌘C` / `⌘X` → `⌘V` 的剪贴板。两条都要求「一次只装一份」：剪贴板再复制就被替换、剪切粘贴后清空。跨三四个目录攒一批再一起搬走，没有落点。

## 目标

- 侧栏标签列表与底栏之间一行入口；点开是一张从入口往上浮起的卡片，只盖标签列表、不压面板。
- 跨工作区共享一份，只活本次运行（不写 `state.json`）。
- 存入只记路径引用，攒的时候不动任何文件；出栈时才走真正的复制 / 移动。
- 入口只有两个：拖进来、右键行菜单「存储到暂存区」。不做快捷键。

## 语义

- **数据**：`store.staged: StagedRef[]`，`StagedRef = { path, dir }`；`dir` 只用来挑图标，不参与任何文件操作。`store.stageOpen` 是卡片展开态。
- **去重**：同路径只留第一次加入的那条；顺序按添加先后。
- **存入**：从面板或 Finder 拖到这一块（`DropHit.stage`），或右键「存储到暂存区」存整批选中项。拖进**侧栏下方那条引导带**（入口行往上约四成侧栏高、最多 240px）也算：卡片自动弹出来当落点，不必瞄准入口那一行；标签行仍优先（它们自己的落点是搬进那个目录）。指针离开暂存区后自动收卡，底下的标签行重新能当落点。重复时提示「已经在暂存区了」；第一次存进来把卡片弹开。
- **取走**：从卡片拖到任一面板＝页内拖动同一套（默认移动、按住 `⌥` 复制）；卡片头部两枚键把全部复制 / 移动到焦点面板目录；拖出窗口交给系统（落在 Finder 是移动 / `⌥` 复制）。
- **清账**：移动与移入废纸篓在 `op:done` 成功后才从暂存区拿掉；复制保留。失败按现有语义整批中止并 toast。
- **与剪贴板无关**：不写系统剪贴板、不读 `pbCount`；`⌘C` / `⌘X` / `⌘V` 完全不碰它。剪贴板带剪切意图且一次一份，暂存区没有意图、可累积多批，出栈时才选复制还是移动。
- **引导带**：拖进来时不用瞄准入口那一行——指针进到侧栏下方那一带，卡片自己弹起来当落点（页内拖动与 Finder 拖入同一套，`inStageGuide` 算几何）。它只是「这一拖临时弹开」的状态：指针离开暂存区就收回，标签行重新露出来当落点。
- **拖到侧栏别处不固定**：暂存条目是临时的，固定是另一件事。

## 形态

- 入口行 `.sb-stage`：`暂存区 · N`（空态是「暂存区 · 拖文件到这里」），右侧 ⌃ 随展开转 180°；窄轨（`⌘S` 收起）时整块不出现。
- 卡片 `.stage-shelf`：绝对定位在侧栏里，`left/right: 7px`、`bottom: 84px`（踩在入口上沿）、`max-height: 56%`，面是 `--float`、边是 `--rim`、影是 `--sh-sheet`；由入口 `aria-expanded` 控制显隐，因此 `renderStage` 只写 `innerHTML`。
- 条目：图标 + 名字 + 父目录两行，悬浮出 ×（单删，不删文件）。
- 卡片头部：复制全部 / 移动全部到当前面板、清空、收起；焦点面板不是目录页时点前两枚提示「这块面板没有目录」。
- 拖入高亮：`#stage` 的 `data-drop-stage` 命中后，`.drop-hot` 落在指针底下的入口行或卡片上。

## 契约

- **不新增 IPC**：`is_dir` 只在新条目进来时问一次，用来把文件夹图标挑对。
- **动作**：`actions.ts` 增 `stageFiles`（`onDir && sel > 0`），只在行菜单出现，不进工具栏与命令面板。
- **拖放**（`drag.ts`）：`DropHit.stage`、`DropPlan.action = 'stage'`、`DropSource.staging`。`resolveDrop` / `resolveOsDrop` 里 stage 优先于 pin；`source.staging` 时拖到侧栏别处不固定、拖回自己不算落点；「整批都已在目标目录」的移动同样拦下（与剪贴板同口径），`⌥` 复制仍可。
- **无新增事件、无持久化字段**。

## 实现落点

| 文件 | 内容 |
| --- | --- |
| `ui/src/state.ts` | `StagedRef`、`store.staged` / `store.stageOpen`、`stageAdd` / `stageRemove` |
| `ui/src/sidebar.ts` | `renderStage`（入口 + 卡片），`renderSidebar` 末尾调用 |
| `ui/src/style.css` | `.sb-stage` / `.stage-entry` / `.stage-shelf` / 条目与按钮 / `drop-hot` |
| `ui/index.html` | 侧栏里 `.sb-stage` 宿主（`data-drop-stage`） |
| `ui/src/drag.ts` | stage 落点、`staging` 源、幽灵文案、引导带几何 `inStageGuide` |
| `ui/src/actions.ts` / `menu.ts` | `stageFiles` 动作与行菜单那一项 |
| `ui/src/main.ts` | `stagePaths` / `stageSelection` / `stageOut` / `unstagePaths` / `toggleStage`、卡片行拖出 `startStageDrag`、点击接线、`op:done` 清账 |
| `ui/src/i18n/shell.ts` | 英文译文（入口、卡片、菜单、toast、幽灵文案） |

## 边界

- 只记路径、不 stat、不监听：文件在别处被改名 / 删除后，出栈时按现有 `fs_op` 语义整批中止并 toast，从卡片里移除即可。
- 不做多组 / 命名、不做暂存区内多选、不做快捷键：拖出一条就是那一条，批量走头部按钮。
- 拖出窗口交给系统之后，本应用不追踪结果（与页内拖出同一口径：不知道落没落地，也不撤销）。
- 重启即空；窄轨里入口不出现。

## 验收

- **单测**：`state.test.ts` 的 `stageAdd` / `stageRemove`（去重、保序、空清单原样返回）；`drag.test.ts`（stage 落点、暂存源不固定、同目录拦截、幽灵文案）；`menu.test.ts`（整批文案、非目录页不给）；`sidebar.test.ts`（`renderStage` 空态与展开态）。
- **手测**（用自己造的 demo 文件）：拖面板条目进入口 / 卡片；右键整批存；重复存；从卡片拖到面板（默认移动、`⌥` 复制）；拖出窗口到 Finder；头部复制 / 移动 / 清空；单删；空态与收起；窄轨；切语言；明暗与玻璃皮肤；重启后为空。
- **文档同步**：README 亮点与测试计数、GLOSSARY 术语、architecture §7.2 / §9.21 / §10 / §16。
