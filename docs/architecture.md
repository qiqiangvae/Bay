# Bay（开间）技术架构

> 形态：Arc 式工作区与侧边栏 + 终端式方向分栏。左侧栏自上而下是导航区、固定区（含默认固定标签）、一条分割线、临时区；右侧自上而下是窗口工具栏（窗口级统一快捷操作）、面板区（一组面板卡片）、状态区，每块面板卡片顶部还有一条自己的面板工具区。
>
> 状态：M0–M2、设置页、面板区模型、一轮 UI 打磨、目录搜索与简介抽屉已实现（骨架、浏览、文件操作、设置、多面板区、分栏缝拖拽、空格预览、选择与键位按 Finder 习惯收敛、面板内递归搜索、右侧简介抽屉）。M3 剩余（Finder 标签、包内容）与 M4 剩余（图标缩略图、多窗口）只有设计，未实现。

## 1. 背景与定位

Finder 没有「标签页 + 分栏」的组合，跨目录搬运要反复开关窗口。Arc 给出的组织方式是：一个网页就是一个侧栏标签，空间（Space）打包整套上下文，主区域只呈现内容。终端（iTerm2 / VS Code）给出的操作方式是：`⌘D` 竖着切一刀、`⌘⇧D` 横着切一刀，分栏是一棵可以长出来的树。

Bay 把两者合起来：侧边栏里的每个条目都是一个**页面**，页面有两种——浏览目录的**目录页**，与承载全局配置的**设置页**；一个页面就是一个**标签**，一个标签就是一个**面板**（1:1）。几个标签可以组成一个**标签组 = 一个面板区**，由一棵面板树排布；一个工作区可以有多个面板区，同一时刻只渲染当前面板区。一个工作区 = 打开着的页面 + 它们组成的面板区列表 + 配色。

交互原型（数据全部虚构，只验证交互形态，不是产品代码）：
- `docs/prototype/bay-ui-prototype.html`：工作区、侧栏、面板区、标签、列表的形态。
- `docs/prototype/bay-settings-page-prototype.html`：设置页。交互原型里侧栏底部的 `⋯` 设置菜单已被设置页取代，以设置页原型为准。
- `docs/prototype/bay-list-appearance-prototype.html`：文件列表外观（行间距 / 文字大小 / 字体下拉 + 行间区分对照）。
- `docs/prototype/bay-tab-affordance-prototype.html`：侧栏标签行的三个收敛——固定区不再画 📌、行右侧的同路径序号去掉、× 只在悬浮或选中时出现（不占位）；含选中强调条六档对照。选中的着重标识后来定为左缘满高组色边、整行底色升一档，对照见 `docs/prototype/bay-tab-focus-edge-prototype.html`。
- `docs/prototype/bay-place-tabs-prototype.html`：把「位置」并入固定区——快捷位置 / 挂载卷 / 废纸篓变成默认固定标签，设置里换成五个开关；原型可切「改造前 / 改造后」对照。
- `docs/prototype/bay-resize-prototype.html`：三处拖动改尺寸——窗口顶栏拖动区、侧栏右缘拖宽、列表表头三条列宽缝（14px 热区骑在列边界上、指针进表头就显形；含「显示拖动热区」开关）。
- `docs/prototype/bay-file-clipboard-prototype.html`：文件剪贴板与撤销——剪切态、跨面板粘贴、同目录粘贴、toast 上的「撤销」、菜单位置与边界。
- `docs/prototype/bay-drag-drop-prototype.html`：拖放——幽灵、可落点高亮、`⌥` 复制、废纸篓、同目录无操作、从 Finder 拖入。
- `docs/prototype/bay-drag-out-prototype.html`：拖出到 Finder——窗口内页内拖动、越出窗口换成系统拖影、拖回窗口即取消、`⌥` 复制的时机。
- `docs/prototype/bay-accent-color-prototype.html`：强调色自定义——设置 → 外观 → 强调色这一行（预设色点 + 原生取色器 + 当前 hex），可切亮暗与三种控件方案（预设＋取色器 / 只有预设 / 只有取色器），点色点整窗跟着变。

## 2. 目标与非目标

**目标（v1）**

- 目录页：任何打开的目录都是侧栏里的一个条目，带 `pinned` 标记，保留自己的历史、选中、排序、视图模式。
- 标签与面板 1:1：一个标签就是一块面板；同一面板区里的标签按面板树先序相邻排布，多个面板区之间按区顺序切换。
- 方向分栏：`⌘D` 右侧分栏、`⌘⇧D` 下方分栏，只在**当前面板区**内部复制当前目录并接走焦点；面板数不设上限，同一面板区内按叶子数均分，切完之后可以拖动两块之间的缝改比例，比例随布局写进 `state.json`。
- 侧边栏两区：导航区（应用名、工作区、前往输入）、固定区（固定标签 + 默认固定标签：iCloud 云盘 / 主目录 / 网络 / 挂载卷 / 废纸篓）、临时区（临时标签）；「＋ 新建面板区」是临时区末尾的一行（和标签同高，右侧挂 `⌘T`），永远排在临时列表最后；固定区与临时区不写分区名，只靠一条分割线分隔。
- 右侧：一条窗口工具栏（窗口级统一快捷操作，作用于焦点面板与其选中项；五组：文件 → 搬运 → 分栏 → 打开 → 显示，尾部是外观、简介与 ⋯，⋯ 只剩过滤）+ 每面板一条面板工具区（返回/前进/面包屑/过滤/面板菜单）+ 窗口底部一条 22px 状态区。
- 工作区：`⌘1`–`⌘9` 或底部色点切换，各自保留页面集合、面板区列表与配色。
- 设置页：作为标签打开（`⌘,` 或侧栏底部齿轮），承载主题（原生 / 液态玻璃 / Islands，玻璃主题多一行 Regular / Clear 档）、明暗、强调色（预设色点 + 原生取色器）、应用图标、文件图标（含 Catppuccin 风味）、默认终端与默认编辑器、文件列表行间距 / 文字大小 / 字体、默认固定标签开关、隐藏文件、新目录页默认视图与排序、启动收起侧栏、冲突默认策略、数据位置与版本、重置、快捷键说明；每个工作区至多一个。
- 文件操作（复制、移动、重命名、新建、删除到废纸篓）可取消、有进度、冲突可决策；跨目录搬运有四条入口：`F5`/`F6`、文件剪贴板（`⌘C` / `⌘X` / `⌘V`）、右键菜单、**拖放**（页内拖 + 从 Finder 拖入 + 拖出到 Finder），上一步操作可以 `⌘Z` 撤销。
- 简介：`⌘I` 或工具栏尾部「ⓘ」召出右侧抽屉，跟着焦点面板的选中走——单文件 / 单文件夹（大小点「计算」才遍历，可停）/ 多选合计 / 空选中看当前目录；浮层不占布局，`Esc` 收起。
- 目录搜索：在焦点面板里按名字递归找子目录，过滤框 `⌘↵` 发起；搜索占据面板、`Esc` 退出；默认跳过依赖与构建目录，结果底部说清跳了哪些并可一键「显示这些目录」；被搜索目录里的 `.bayignore` 追加规则。
- 目录变化实时反映；macOS 观感（毛玻璃、系统强调色、暗色模式）。

**非目标（v1）**

- 不做 Arc 的自动归档、标签推荐、工作区智能排序。
- 不做多窗口、工作区级 profile、云同步。
- 不做全盘内容索引（v2 接 Spotlight）。

**MVP 切片**：M0 骨架 + M1 浏览 + M2 文件操作。M3 剩余（Finder 标签、包内容）与 M4 剩余（图标缩略图、多窗口）按 §17 保留为后续里程碑，代码里没有占位实现。预览与分栏缝拖拽按「调用系统能力、不自己造」的方式先落地。

## 3. 产品结构

```
工作区（Workspace）
├── pages[]      页面：kind=dir 的目录页（pinned + 目录 + 历史 + 排序 + 视图）或 kind=settings 的设置页
├── groups[]     面板区：每个是一棵面板树 pane(页面) | split(方向, 比例, 左/上, 右/下)
├── activeGroup  当前渲染的面板区（groups 下标）
├── focused      当前接收键盘与侧栏操作的面板（page id，必须在当前面板区里）
├── prevFocus    上一个焦点面板（F5/F6 的默认目标，同样在当前面板区里）
└── color        工作区配色
```

**概念映射**

| Arc / 终端 | Bay |
| --- | --- |
| 网页标签 | 页面：目录页（一个打开着的目录）或设置页 |
| 标签组 | 面板区：一组标签组成的一棵面板树 |
| 设置 / 偏好设置 | 设置页（`kind=settings`，侧栏里的一个标签） |
| Space | 工作区 |
| Pinned tabs | 固定标签（固定区，`pinned=true` + 固定路径 / 固定名称） |
| 未固定的标签 | 临时标签（临时区） |
| `⌘D` / `⌘⇧D` 分屏 | 当前面板区内的右侧 / 下方分栏（复制当前页） |
| Split View 的一块 | 面板 |

**左侧栏结构（自上而下）**

```
┌ 左侧栏 ──────────────────┐
│ 导航区                    │
│   ● ● ●  Bay       «     │  系统交通灯 + 应用名 + 收起侧栏
│   ● Aurora          ⌄     │  工作区（色点；点开切换/重命名/配色）
│   ⌕ 前往路径…       ⌘K    │
│                           │
│   桌面                     │  固定区：不再画固定标记（整区都是固定标签）；底色是所属面板区的浅色
│   工作 ｜ ~/…/ui/src        │  漂移后：固定名称 ｜ 缩写后的当前路径
│   下载               ×     │  选中或悬浮这一行时才出现 ×；关掉的固定标签没有 ×，点它重开
│   ☁ iCloud 云盘           │  默认固定标签：关着的标签，点它独占一个面板区
│   ⌂ qiqiang               │
│   🌐 网络                  │
│   💽 Macintosh HD         │  卷：每个已挂载的卷一枚标签
│   🗑 废纸篓                │
│ ───────────────────────── │  固定区与临时区之间只有这条分割线
│     Pictures      ×       │  临时区：临时标签，可关闭（× 同样悬浮/选中才出现）
│   ⚙ 设置              ×   │  设置页（齿轮图标）
│   ＋ 新建面板区            │  新建一个面板区（复制当前目录的临时标签）
│                           │
│ ● ● ● +           ⚙      │  工作区切换点 + 新建 + 设置
└───────────────────────────┘
```

**右侧结构**：窗口工具栏（窗口级，内容区顶部）→ 当前面板区的面板（每块是圆角卡片，卡片顶部是它自己的面板工具区）→ 状态区（窗口底部 22px）。

**术语**

- **页面**：侧栏里的一条标签，是面板树唯一能引用的东西；分目录页与设置页两种。
- **标签**：页面的侧栏形态，一个标签就是一个面板（1:1）。
- **目录页**：一个打开着的目录，带路径、前进后退历史、排序与视图模式。
- **设置页**：全局设置的视图，没有路径与历史，不参与文件操作；图标是齿轮，名称固定「设置」。
- **面板**：展示一个页面的内容区，同一面板区内多面板地位完全对等，没有「主面板」。多面板时是圆角卡片，焦点那张用强调色边框、其余降一档亮度。
- **面板区**：由一棵面板树排布的一组标签；同一时刻只渲染当前面板区，切换面板区就是整块换内容。每个面板区有自己的颜色，区内标签在侧栏共用这层浅色底，选中的那个底色升一档、左缘一条组色边。
- **固定路径 / 固定名称**：固定标签被固定时的目录（标签身份，导航不改）与它在侧栏上的名字（默认取固定路径末段，可重命名）。
- **窗口工具栏**：内容区顶部的一条，承载窗口级快捷操作。按对象分五组：文件（新建文件夹、重命名、删除、复制路径 `⌘⇧C`）→ 搬运（一个带目标菜单的复制控件：主键复制到默认目标 `F5`，下拉列「复制到 / 移动到 → 各面板」）→ 分栏（右侧 / 下方）→ 打开（终端 / 编辑器：终端打开当前目录，编辑器优先打开选中的单个条目）→ 显示（列表·图标两段控件、排序菜单、显示隐藏文件开关）；栏尾是外观（主键切明暗，下拉是「主题」「明暗」两个子菜单）、简介与 ⋯（只剩过滤 `/`）。位置固定，作用对象是**焦点面板及其选中项**（终端只认当前目录，编辑器优先选中的单个条目）；焦点是设置页时只留显示隐藏文件、外观与 ⋯。内容区 ≤ 700px 时进紧凑档（按钮 28px、间距 2px、分段控件 24px），不隐藏控件。
- **面板工具区**：每块面板卡片顶部的一条，只管这一格看什么：返回、前进、面包屑、过滤、面板菜单；设置面板的这个位置换成极简头部。
- **面板菜单**：面板工具区末尾的 ⋯，与面板空白处右键是同一个场景：新建（文件夹 / 面板区）、切分（右侧 / 下方 / 单栏）、显示（显示方式 ▸、排序方式 ▸、过滤、显示隐藏文件）、定位（固定到侧边栏、在 Finder 中显示、在终端中打开）、关闭标签；设置面板只有单栏、关闭标签、快捷键与说明。
- **默认固定标签**：iCloud 云盘 / 主目录 / 网络 / 各挂载卷 / 废纸篓，是固定区里带来源（`origin`）的固定标签，和用户自己固定的标签一样可以被拖动排序。开着关着都和普通固定标签一样（点它独占一个面板区），区别只在增删：设置里五个开关，关掉＝从所有工作区整页移除（打开着的面板一起关），打开＝补一枚关着的标签；卷标签随卷插拔增删。卷标签不提供「取消固定」，其余默认标签的「取消固定」就是关掉对应开关。
- **状态区**：窗口底部约 22px，只读展示焦点面板路径、项数与选中数、进行中的操作、工作区、面板区数与面板数、可用容量。

**规则**

- 所有面板地位相同：任意一个面板都能点中、切分、关闭，切分以焦点面板为基准，且只作用于当前面板区。
- **默认单面板区单面板**。`⌘D` 右切、`⌘⇧D` 下切，都**复制当前页**：同路径、同历史位置、同样的视图与排序，但副本是**临时标签**（关标签时一起消失，侧栏不会每切一次就多一条固定标签）。原页与其它面板区完全不动；新面板接走焦点；面板数不设上限，同一面板区按叶子数均分（切完可以拖缝改比例）。
- **临时区末尾的「＋ 新建面板区」行**（和标签同高同圆角，带快捷键 `⌘T`，永远排在临时列表最后）新建一个面板区：里面只有一块面板，复制当前目录的临时标签，插在当前面板区之后并切过去。它不在当前面板区里加分栏。新建 / 复制 / 删除工作区在工作区名菜单里。
- **固定标签**（`pinned=true`）在固定区：整区都是固定的，行里不画固定标记；行名是固定名称（默认标签缺省取位置 / 卷的系统显示名，其余取固定路径末段），不跟着导航漂。关标签只把它从面板区移出，并把页面复位到固定路径（历史清成一项、目录缓存清掉）；行保持正常亮度、不上色、没有 ×（没有面板就没得关），点它重开（新建一个只有它的面板区）。要它彻底消失只能「取消固定」，已关闭的固定标签取消固定后直接从侧栏移除。侧栏第二块只在「在面板区里且当前路径 ≠ 固定路径」时出现，显示缩写后的当前路径。
- **临时标签**在临时区：关标签时连页面一起关闭（面板是它的唯一入口）。
- **点击侧栏标签**：在某个面板区里 → 切到那个面板区并聚焦它那块面板（不搬内容、不新建）；已关闭的固定标签 → 新建一个只有它的面板区。
- **侧栏顺序**：固定区与临时区各自拖动排序，顺序随 `state.json` 保持。固定区每条固定标签单独拖，能在任意两行之间落下（关着的固定标签也能拖）；临时区按面板区成组，拖组里任意一行就是拖整组，落点只在组与组之间，组内行序仍按面板树先序。两区之间不互拖——固定 / 临时身份走右键菜单，拖动只改顺序；拖动不切面板区，松手后紧跟的那次点击也不再当点击。默认固定标签同样参与排序：同步只补缺、删多余，新补的那枚接在最后一个默认标签之后（还没有默认标签时排到固定区末尾），不按规范顺序重排。每个面板区有自己的颜色，同区标签共用一层浅色底，选中的标签底色升一档同组色、左缘一条满高并随圆角弯的组色边（2.5px，行内图标也跟着组色）；标签行右侧不显示任何计数，× 只在悬浮该行或该行是选中标签时出现，平时不画也不占位；切换面板区只换渲染内容与选中行，标签先后顺序不变。
- 复制/移动需要两个面板：单面板时 `F5`/`F6` 提示先分栏；键盘按当前面板区里的 `prevFocus` 走，右键菜单列出所有能接收的面板（同目录排除、同路径只留一条），只有一个目标时折成「复制到「目录名」」一步。
- **设置页**：`⌘,` 或侧栏底部齿轮打开。已经打开（任一面板区）就切到它并聚焦；否则在**当前面板区**新增一块面板装它（等价分栏），不替换现有面板。每个工作区至多一个，`⌘D`/`⌘⇧D` 拒绝复制它。焦点在设置页时目录类操作与快捷键全部失效，状态区显示 `⚙ 设置` 而不是路径与容量。
- 「单栏」在面板菜单里（目录面板与设置面板都有），只收敛当前面板区，窗口工具栏不放这一项。
- **剪贴板与撤销**：`⌘C` / `⌘X` 收焦点面板的选中项，`⌘V` 粘到焦点面板的当前目录；`⌘Z` 撤销上一步文件操作。剪贴板与撤销栈都不持久化，窗口工具栏不参与（保持五组结构），入口在行菜单、面板空白菜单与快捷键。
- **简介**：`⌘I` 召出右侧抽屉卡片（工具栏尾部「ⓘ」、面板菜单、行右键同源），跟着焦点面板的选中走；浮在面板区之上、不挤占宽度，`Esc` / × / 再按一次 `⌘I` 收起，开合不进 `state.json`。
- **拖放**：按住行 / 瓦片移动超过 4px 开始拖，默认移动、按住 `⌥` 复制；落点是另一块面板的空白、任何面板里的目录行、打开着的侧栏标签、面包屑某一段、废纸篓标签（固定按「移到废纸篓」处理）。同目录、自身子树、源面板的空白都不是落点。一次拖动是一个 `fs_op` 批次，所以同样有进度、可取消、可 `⌘Z`。从 Finder 拖入走系统事件，永远是复制；反过来把条目拖出窗口，这一拖就交给系统拖放会话，之后由 Finder 决定落地方式。

## 4. 技术决策

| 决策点 | 结论 | 理由 |
| --- | --- | --- |
| 桌面框架 | Tauri 2（Rust 主进程 + WKWebView），`macosPrivateApi` 打开透明窗口与窗口效果 | 要 macOS 原生质感（毛玻璃、系统控件）又要 Rust 的逻辑。egui/iced 复刻系统材质的成本高于收益；纯 AppKit（objc2）迭代太慢。 |
| 窗口观感 | `titleBarStyle: Overlay` + `hiddenTitle` + `transparent` + `windowEffects: sidebar`；侧栏在导航区顶部留 74px 灯位给系统交通灯，正文不透明 | Overlay 让 webview 铺满整窗，交通灯落在导航区内部（与原型一致）；侧栏下面是 `NSVisualEffectView`，滚动正文仍是普通绘制，避免整套界面跟着背景噪点抖动。 |
| 前端 | Vite + TypeScript，无框架，手写渲染 + 固定行高虚拟滚动（列表视图） | 界面是侧栏 + 1–N 个列表 + 对话框；行高按设置取 24 / 28 / 34px 之一（默认 28px），只渲染可见窗口内的几十行，比框架 diff 更可控。 |
| 导航模型 | 侧边栏承载全部导航；右侧固定为「窗口工具栏 → 面板区 → 状态区」 | Arc 的直接映射；面板不重复放标签栏，标签只在侧栏。 |
| 快捷操作归属 | 窗口级动作放一条窗口工具栏（只占内容区，交通灯仍在侧栏），面板级只留浏览控制 | 统一入口，位置不随面板数和布局漂移；单个面板的快捷动作本来就少，复制到每一格只是噪声。参照 QSpace 的两层结构，但不引入它的窗口级标签栏（标签在侧栏）。 |
| 工具栏分组 | 按操作对象分五组：文件 → 搬运 → 分栏 → 打开 → 显示，栏尾是外观、简介与 ⋯；搬运是一个带目标菜单的控件，显示方式是两段控件，隐藏文件是开关，外观是主键切明暗 + 主题/明暗子菜单，⋯ 只剩过滤 | 从「对文件做什么」到「在哪打开」再到「怎么看」有一条稳定顺序；跨栏搬运是本应用的核心动作，不该藏在 ⋯ 里；状态型动作需要可见状态（ADR-0003、ADR-0005）。 |
| 外部应用 | 终端/编辑器的选择放设置页「外部应用」；候选按 bundle id 用 LaunchServices 探测，末尾「选择其他应用…」走 `NSOpenPanel` 挑任意 `.app`；打开统一 `open -b <bundle id> <目录>` | 选择是低频偏好，放工具栏要多两个下拉、860 最小窗宽会裁按钮；只记 bundle id 就能覆盖冷门应用，也不用维护应用路径（ADR-0005）。 |
| 动作与菜单 | `actions.ts` 一张动作表定义 id / 两套文案（工具栏写清对象，菜单更短并可带数量）/ 快捷键 / 图标 / 勾选 / 可用性 / 工具栏分组；`menu.ts` 是场景表（行、面板空白、标签、工作区名），只列动作顺序与子菜单；`menus.ts` 只管渲染、键盘与定位（子菜单可以现取：`lazy` 先给一行加载态，拿到后原地替换，不闪整块菜单） | 一个动作只写一次，不可用的动作在场景阶段就消失（菜单里没有灰项，工具栏因为位置固定才保留禁用态）。场景表不碰 DOM，可以单测。执行集中在 `main.ts` 的 `runMenu` / `runAction`：动作实现要摸状态与 IPC，塞进表里只会引入循环依赖。 |
| 分栏模型 | 二叉树布局，节点是「面板」或「横向/纵向切分」；工作区持有多个面板区（`groups[]`），同一时刻只渲染当前面板区 | 与终端一致：右切、下切可以继续嵌套，才能表达「主目录 + 右侧对照 + 下方目标」这类真实搬文件布局。把「一次可见的一组分栏」抽成面板区，切换面板区就是整块换内容，标签与面板保持 1:1。面板数不设上限，切分与关面板时按叶子数均分；比例可以拖缝改，写回 `state.json`。 |
| 页面模型 | 页面拥有全部浏览状态与 `pinned` 标记，面板区只引用页面 id | 分栏只是改树；固定是标签属性，和「书签表」不是一个概念。 |
| 设置页形态 | `Page` 加 `kind: 'dir' \| 'settings'`，设置页复用侧栏、面板树、焦点、`⌘W`、持久化 | 与「设置也是独立标签」一致；另立概念会让面板树叶子出现两种类型（ADR-0002）。代价是遍历页面的代码要按 kind 分岔。 |
| 窗口拖动 | 顶栏两条（侧栏灯位条、内容区工具栏）挂 `data-tauri-drag-region="deep"`，capability 补 `core:window:allow-start-dragging` | Overlay 标题栏下 webview 铺满整窗，Tauri 注入的 drag 脚本已经处理拖动与双击缩放；`core:window:default` 不含 `start_dragging`，不显式授权就完全拖不动。按钮等可点元素由脚本自己排除，不用另写拖动逻辑。 |
| 拖出来的尺寸 | 侧栏宽度存一个 px 值（`sidebarWidth`），运行时写到 `:root` 的 CSS 变量；列表三列宽不落 `state.json`，按 `pageId` 记在内存里，拖哪块只改那块面板自己的内联变量 | 侧栏是全局布局，存盘合理；列宽是「这块面板现在怎么看」的临时视点——全局一份会让同一份界面互相打架，存盘还会让下次启动沿用上次的临时选择。名称列不存宽度，永远吃剩余，窄面板下不会被三列挤没。 |
| 列表外观 | 行间距、文字大小各三档，字体是一个系统字体族名；三者都写到 `:root` 的 CSS 变量（`--row-h` / `--list-fs` / `--list-ff`）。行间区分固定为交替底色（偶数行浅底，`--row-alt`），不设开关 | 行高变化要重算虚拟滚动的 `top` 与容器高度，字号与字体只是 CSS；字体名进 CSS 时拼成 `"名字", 系统栈`，名字没装或写错自动落到默认栈。字体族从 `NSFontManager` 取（启动时主线程一次）；下拉顶部有搜索框、字段本身只读，检测不到的名字走列表末尾的「使用…」手动输入。行是绝对定位的虚滚动切片，交替底色按真实索引在 `rowHTML` / `searchRowHTML` 里加 `zebra` 类——`nth-child` 只会命中当前切片，对不上真实行号；底色写在 `:hover` / `.sel` 之前，悬停与选中自然覆盖。 |
| 明暗 | 默认跟随系统（`prefers-color-scheme`），显式选择时用 `html[data-theme]` 覆盖同一套 CSS 变量，同时用 `setTheme` 把窗口外观钉到同一档（跟随系统时传 null） | 不引入第二套配色、切换只改一个属性；媒体查询兜底保证首帧就是系统外观。窗口材质、原生面板与 `color-scheme` 都按 AppKit 外观取亮/暗变体，不跟 `data-theme` 走——不同步的话「系统亮 + 应用暗」会把玻璃主题的缝画成一块白色材质板（ADR-0004）。 |
| 强调色 | 只存一个 `#rrggbb`（空串＝内置海青），启动与切色写 `:root` 的 `--accent`；选中底色 `--accent-sel` 与淡底 `--accent-soft` 从它派生：同色相饱和度、亮度压到 ≤28%（白字压在选中行上 ≥5.5:1）/ 同色 13%（亮）或 20%（暗）透明 | 选中行压白字，亮度必须钉住而不是照搬原色；一根轴省掉「亮暗各挑一个」那一行，也免得切明暗再挑一次。六个预设按两套底色筛过（对底 ≥3:1），取色器取的色由用户自己负责。 |
| 主题 | 三套预设 `native` / `glass` / `islands` 打在 `html[data-skin]` 上，样式表最后一段按主题覆盖结构与表面；主题是「结构 + 材质」打包的一个值，明暗仍是另一根轴。玻璃主题的窗口材质由 `setWindowEffect` 换成原生液态玻璃，同时声明侧栏材质做 macOS 15 及以下的自带回退；面板再叠一层 CSS 玻璃（Regular 68% / Clear 60%），面板缝铺 `--glass-chrome` 而不是留透明 | 结构与材质一起换才是一套设计语言；拆成两根轴会出现「玻璃 × Islands」——缝里透桌面、13px 文件名压不住（ADR-0004）。代价是面板那层模糊和玻璃档位带来的对比度余量，实测 Regular 约 10:1、Clear 约 8.4:1。缝里留透明就会露出窗口那层材质板，亮壁纸下是一条灰白带，铺 chrome 介质后缝与侧栏/工具栏同色。 |
| 应用图标 | 四个样式 `bay` / `blinds` / `leaf` / `cove`，默认 `bay`；运行期改 `NSApplication.applicationIconImage`，只作用于 Dock 与 ⌘-Tab | Finder 与启动台显示的是安装包里的 `icon.icns`，运行期改它要动 .app 包、破坏签名与公证，不值；四张 512px PNG 用 `include_bytes!` 编进二进制，省掉资源目录与路径解析。启动时按 `state.json` 再应用一次（图标不落进安装包，退出即回默认）。 |
| 设置项归属 | 全部全局一份，存在 `state.json` 顶层；工作区只保留自己的名称与配色 | 没有任何需求指向「按工作区配置」；少一层存储与界面标注。 |
| 文件图标主题 | 三套来源（`bay` / `material` / `catppuccin`）共用一个解析器：先文件名、再最长扩展名后缀、最后默认图标；图标 SVG 在构建时按清单子集化内联，Catppuccin 只嵌一套 unflavored 图标、颜色走 `var(--vscode-ctp-*)`，风味由 `html[data-ctp]` 上的色值切换 | 两套主题都是 MIT、数据形态一样；子集化把 1256 / 656 个图标压到约 150 个。Catppuccin 四风味若各嵌一套要 4 倍体积，而它上游把颜色抽成了 CSS 变量，直接复用就让四风味共享一套 SVG（`ui/src/ctp.css` 由脚本生成）。代价是切换图标来源要重绘面板（行里存的是 SVG 本身）。 |
| 状态归属 | 前端状态，Rust 不感知 | 切工作区、切面板区、分栏、切标签都是内存操作，没有系统调用。 |
| 持久化 | `~/Library/Application Support/Bay/state.json`，整份原子写（临时文件 + rename） | 一份 JSON 存全部工作区（页面与 pinned、页面的默认标签来源、面板区列表与当前面板区）与全局设置（明暗、强调色、主题与玻璃档位、应用图标、文件图标与 Catppuccin 风味、行间距 / 字号 / 字体、默认固定标签的五个开关、隐藏文件、默认视图与排序、启动收起侧栏、冲突策略）；读回时逐字段校验，坏一处只降级那一处。旧格式（只有一棵 `layout`）包成单面板区读入。 |
| 目录读取 | `std::fs::read_dir` + `symlink_metadata`，每 256 条一批推送 | 单目录不需并行扫描；分批让大目录第一批尽快上屏。 |
| 排序/过滤 | 前端 | 排序要全量条目，前端已有；Rust 不维护视图状态。 |
| 监听 | `fsevents` crate（FSEvents 原生绑定），200ms 去抖 + `IgnoreSelf` | 省 CPU，能拿到精确的受影响目录；本进程自己的操作由 `op:done` 触发刷新，不重复刷。只监听当前面板区的面板目录，切面板区时差量 watch/unwatch。 |
| 文件操作 | 独立线程执行 + 手写分块复制，同卷 `clonefile` 零拷贝，操作全局串行 | `std::fs::copy` 无进度回调；`clonefile` 同卷瞬间完成且保留 xattr/时间戳。串行是为了不让两个操作同时写同一个目标目录（冲突弹窗期间后续操作在队列里等着）。 |
| 删除 | `NSFileManager.trashItemAtURL` | 系统负责跨卷废纸篓、同名处理、`.DS_Store`。 |
| 打开/定位 | `NSWorkspace.openURL` / `selectFile:inFileViewerRootedAtPath:` | 不经 shell，交给系统默认应用。 |
| 搜索 | 过滤（当前目录已加载项，前端即时）与递归搜索（`ignore` crate 遍历，流式分批）分离；搜索按设置里的全局过滤规则剪枝，被剪路径单独记下来让它们自身仍可命中 | 遍历、符号链接环、权限错误交给 `ignore`（fd 与 ripgrep 的引擎），不自己写递归。全局规则是一份存在 `state.json` 的 gitignore 语法文本（默认值就是原来那 7 个目录名），由 `GitignoreBuilder::add_line` 在内存解析、不落临时文件，**不**读 `.gitignore`——那等于把「项目作者想藏什么」带进文件管理器；用户自己的局部规则仍走 `.bayignore`（`add_custom_ignore_filename`，不要求 git 仓库）。剪枝只决定递归方向，不改任何列表的显示。 |
| 预览 v1 | 空格调系统 Quick Look（`qlmanage -p`），同一时刻只留一个面板，再按一次或换目录就关 | `QLPreviewPanel` 要挂 NSWindow 响应链、得单独验证；先用系统面板拿到「按空格就能看」的行为，代价是面板不属于本窗口、也不跟着选中项走。 |
| 图标 | 前端按类型内置 SVG，另可切两套开源主题（Material Icon Theme / Catppuccin Icons），数据由 `scripts/build-fileicons.mjs` 生成；系统缩略图排 M4 | 每个文件调 `NSWorkspace.icon(forFile:)` 成本高且缓存难管；主题包本身就是「名字 → 图标」的映射表，正好替换内置的分派，代价是一次构建期子集化。 |
| 分发 | 非沙盒 + Developer ID 签名 + 公证（M4 之前只本地构建） | 沙盒拿不到 `~/Library`、外接卷；文件管理器必须全盘可读写。 |
| 窗口 | v1 单窗口 | 工作区 + 面板区已覆盖多窗口的主要用途。 |
| 构建配置 | `[profile.dev] incremental = false`、`debug = "line-tables-only"`，依赖 `debug = false` | Tauri 依赖图有 444 个 crate，dev 默认给每个依赖带全量 DWARF：一套 debug 产物 1.7G。关增量后 `rcgu.o` 从 0.36G 降到 0.05G、整套 1.3G，只改本 crate 的重建时间不变（增量本来就只作用于本 crate）。代价是调试只剩行号级信息，需要看变量时临时 `CARGO_PROFILE_DEV_DEBUG=2`。 |

## 5. 总体架构

```
┌────────────────────────────── WKWebView（前端） ──────────────────────────────┐
│ 左侧栏                              │ 右侧                                    │
│  导航区 / 固定区 / 临时区           │  窗口工具栏 + 面板区（面板卡片）+ 状态区 │
│                                                                                │
│  前端状态仓库：workspaces[] → pages[]（kind=dir|settings）+ groups[]/activeGroup │
│  运行期视图：各页 entries / 选中 / 过滤词 / 滚动 + 剪贴板与撤销栈（不持久化）  │
└────────────────────────────────────┬───────────────────────────────────────────┘
                        IPC：命令（请求/响应）+ 事件（流式）
┌────────────────────────────────────┴───────────────────────────────────────────┐
│ Rust 主进程                                                                    │
│  app/  commands.rs（命令薄壳）· events.rs（事件载荷）· state.rs（操作表/监听/锁）│
│  core/ browse.rs（列目录）· ops.rs（复制/移动/重命名/新建/废纸篓 + 进度/冲突）  │
│        watch.rs（FSEvents）· pathutil.rs（NFC/父子/命名规则）· error.rs         │
│  platform/ trash.rs · reveal.rs · volumes.rs（objc2）                          │
└────────────────────────────────────┬───────────────────────────────────────────┘
                      macOS：文件系统 / FSEvents / LaunchServices / TCC
```

**职责边界**：前端持有全部视图状态（工作区、页面、面板区、焦点、选中、排序），Rust 只接受绝对路径、返回条目、执行操作。页面与分栏的增删改不产生任何 IPC。

## 6. 代码结构

单 crate + 前端独立构建：

```
Bay/
├── Cargo.toml / build.rs / tauri.conf.json / tsconfig.json / vite.config.ts
├── capabilities/default.json   # Tauri 2 权限：core:default（事件监听等）
├── icons/                      # 应用图标（tauri icon 生成）
├── src/
│   ├── main.rs                 # 启动、菜单、命令注册
│   ├── app/{commands,events,state}.rs
│   ├── core/{browse,ops,watch,measure,pathutil,error}.rs
│   └── platform/{trash,reveal,preview,volumes,dragout,appicon,apps}.rs
├── ui/
│   ├── index.html
│   └── src/
│       ├── types.ts             # 前后端共享的数据形状
│       ├── ipc.ts               # 命令/事件封装
│       ├── state.ts             # 仓库：工作区/页面/视图缓存、持久化、拖出来的尺寸、列目录数据流
│       ├── layout.ts            # 纯函数：切分、摘除、等分、校验面板区（单测目标）
│       ├── workspace.ts         # 纯函数：页面/标签/面板区/工作区迁移（单测目标）
│       ├── accent.ts            # 强调色：预设色板、校验与派生（选中底色 / 淡底；单测目标）
│       ├── settings.ts          # 设置页：分组行、控件与副作用（主题/明暗/强调色/重置）
│       ├── fontpick.ts          # 字体选择器：输入框 + 自动探测的字体下拉（族名来自 Rust）
│       ├── sidebar.ts           # 导航区、固定区（含默认标签）、临时区、状态区
│       ├── appearance.ts        # 主题 × 明暗的选项与文案（设置页与工具栏下拉共用）
│       ├── apps.ts              # 外部应用：候选清单缓存、按 bundle id 回退（单测目标）
│       ├── actions.ts           # 动作表：id/两套文案/快捷键/勾选/可用性（单测目标）
│       ├── menu.ts              # 场景表：各场景的菜单顺序与子菜单（单测目标）
│       ├── menus.ts             # 菜单引擎：子菜单、勾选、键盘、边缘翻转、滚动、aria
│       ├── undo.ts              # 撤销栈：由一次成功的操作反推反向指令（单测目标）
│       ├── size.ts              # 简介的大小合计与缓存键：纯函数（单测目标）
│       ├── inspector.ts         # 简介抽屉：渲染、目录大小的排队与缓存
│       ├── drag.ts              # 拖放落点解析：页内拖动、Finder 拖入、越界交给系统（单测目标）
│       ├── panes.ts             # 当前面板区渲染、窗口工具栏与面板工具区、虚拟滚动入口、面板列宽
│       ├── list.ts              # 排序、过滤、行/瓦片 HTML、表头列宽手柄
│       ├── dialogs.ts
│       ├── icons.ts             # 界面操作图标（描边、吃 currentColor）
│       ├── fileicons.ts         # 文件类型图标：三套来源的解析器与切换
│       ├── fileicons.data.ts    # 生成：两套主题的图标 SVG 与「名字 → 图标」表
│       ├── ctp.css              # 生成：Catppuccin 四个风味调色板
│       ├── format.ts
│       ├── style.css
│       └── main.ts              # 动作编排、事件绑定、快捷键
├── scripts/build-fileicons.mjs  # 生成图标数据（`pnpm fileicons`）
├── ui/test/{layout,workspace,actions,menu,settings,sidebar,state,panes,fileicons,undo,list,drag,size,accent,apps}.test.ts
├── GLOSSARY.md                  # 领域术语（标签/面板区/动作表/区域）
├── docs/architecture.md
├── docs/adr/{0001-window-toolbar,0002-settings-page-as-a-page-kind,0003-toolbar-command-groups,0004-ui-skins,0005-toolbar-quick-actions}.md
└── docs/prototype/{bay-ui-prototype,bay-settings-page-prototype,bay-sidebar-locations-prototype,bay-context-menu-prototype,bay-toolbar-prototype,bay-toolbar-quick-actions-prototype,bay-resize-prototype,bay-file-icons-prototype,bay-file-clipboard-prototype,bay-drag-drop-prototype,bay-drag-out-prototype,bay-list-appearance-prototype,bay-inspector-prototype}.html
```

依赖：`tauri 2`（`macos-private-api`）、`serde`/`serde_json`、`fsevents 0.1`、`objc2 0.6` + `objc2-foundation 0.3` + `objc2-app-kit 0.3`、`libc`、`unicode-normalization`、`thiserror`、`tokio`（runtime）、`drag 2`（拖出到 Finder：合成 `NSEvent` 并调 `NSView.beginDraggingSessionWithItems`）；前端 devDependency 只有 `vite`、`typescript`、`vitest`、`@tauri-apps/api`、`@tauri-apps/cli`。

## 7. 数据模型

### 7.1 Rust

```rust
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,          // 原始名字（NFD 原样）
    pub path: String,          // 绝对路径
    pub kind: EntryKind,       // dir | file | symlink
    pub size: u64,             // 目录与符号链接为 0
    pub mtime_ms: i64,
    /// 创建时间（birthtime）；文件系统不给时为 0。
    pub born_ms: i64,
    pub ext: Option<String>,   // 小写无点；点开头的文件为 None
    pub is_hidden: bool,       // 点开头或 st_flags & UF_HIDDEN
    pub is_bundle: bool,       // .app/.bundle/.framework 等，按单条目展示
    pub symlink_target: Option<String>,
    pub target_is_dir: bool,   // 符号链接指向目录时，双击按「进入目录」处理
    pub readonly: bool,
}

pub enum EntryKind { Dir, File, Symlink }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsError { pub code: ErrorCode, pub message: String, pub path: Option<String> }

pub enum ErrorCode {
    NotFound, PermissionDenied, NotADirectory, DiskFull,
    Busy, InvalidPath, Cancelled, Io,
}
```

### 7.2 前端（TypeScript）

```ts
type Workspace = {
  id: string;
  name: string;
  color: SpaceColor;     // blue | purple | orange | green | pink
  pages: Page[];         // 固定与临时共用一个数组，靠 pinned 分类
  groups: GroupLayout[]; // 面板区列表，每个是「面板树 + 区颜色」
  activeGroup: number;   // 当前渲染的面板区下标
  focused: string;       // page id，必须在当前面板区里
  prevFocus: string;     // 上一个焦点页，F5/F6 的默认目标
};

type GroupLayout = { color: SpaceColor; node: LayoutNode };  // 颜色只在侧栏用，不参与布局

type LayoutNode =
  | { type: 'pane'; page: string }
  | { type: 'split'; dir: 'row' | 'col'; ratio: number; a: LayoutNode; b: LayoutNode };

type Page = {
  id: string;
  kind: 'dir' | 'settings';  // settings 没有路径与历史，path 为空串
  path: string;
  pinned: boolean;      // true → 固定区；false → 临时区
  pinPath: string;      // 固定路径；未固定时为空串
  pinName?: string;     // 固定名称；缺省显示位置 / 卷的显示名，其次 pinPath 的末段
  origin?: 'place' | 'volume';  // 默认固定标签的来源；用户自己固定的标签没有
  hist: string[];  idx: number;
  mode: 'list' | 'icons';
  sort: { key: 'name' | 'mtime' | 'size' | 'kind'; dir: 1 | -1 };
};

// 运行期状态，不持久化、不进 Workspace
type Clipboard = { mode: 'copy' | 'cut'; paths: string[] };  // 文件剪贴板，null 表示空
type UndoEntry = { label: string; inverse: OpRequest };      // 撤销栈，最多 20 条，不做重做

// 搜索态：占据一个目录页的面板，退出后回到原来的目录列表
type SearchState = {
  query: string;
  running: boolean;
  expanded: boolean;        // 这一次不剪枝（结果底部「显示这些目录」）
  results: Entry[];
  skipped: string[];        // 被剪掉的目录名（去重），只用于提示
  skippedCount: number;
  error?: FsError;
  req: string;
};

// 运行期视图状态，不持久化、不进 Workspace
type PageView = {
  entries: Entry[]; filtered: Entry[];
  loading: boolean; loaded: boolean; error?: FsError; total: number;
  sel: Set<string>; anchor?: string; query: string; scroll: number;
  pendingReq: number;
  search?: SearchState;     // 有它就是搜索态，此时行的身份是 path 而不是 name
};
```

`store` 另有两份运行期状态：`clipboard` 与撤销栈（`UndoEntry[]`）。两者都不写进 `state.json`，重启即失效——旧路径在重启后多半已经没有意义。

不变量（`layout.ts` / `workspace.ts` 保证，vitest 覆盖）：

- 每个工作区至少一个面板区，每个面板区至少一块面板；`groups[activeGroup]` 就是当前渲染的面板区。
- 一个页面最多出现在一个面板里（跨所有面板区）；分栏是**复制页面**，不是把同一页面放两处。
- `focused` 与 `prevFocus` 必须是当前面板区里的页面。
- 面板数不设上限；切分与关面板时按两侧叶子数均分（`ratio = leaves(a) / (leaves(a) + leaves(b))`）。拖动缝改出来的比例夹在 `0.15`–`0.85`，`normalizeGroups` 读回时保留它，只有结构变化（切分、关面板、折叠单叶子）才重新均分。
- 固定标签（`pinned=true`）关标签只从面板区移出，并把页面复位到固定路径（历史清成一项）；彻底消失只能「取消固定」，已关闭的固定标签取消固定后从侧栏移除。
- 固定的目录页必须有 `pinPath`（旧数据回退成当前 `path`）；取消固定清掉 `pinPath` / `pinName`，新建面板区取调色板里第一个没被其它区占用的颜色，颜色随区保存、区消失后其余区不重排。
- 临时标签（`pinned=false`）关标签时连页面一起删除。
- 默认固定标签是真实页面：开关关掉＝从所有工作区删页（打开着的面板一起摘），打开＝补一枚关着的固定标签；卷标签随卷插拔增删，卷拔掉后它那枚页也删掉。用户自己固定的同路径标签（如主目录）会被认领成默认标签，不重复。
- 页面只属于所在工作区；工作区复制后两组面板区、两组页面互不共享。
- 设置页每个工作区至多一个：它不监听目录、不做 `F5`/`F6` 的复制目标、不能被 `⌘D`/`⌘⇧D` 复制；关标签按临时标签的规则处理。

### 7.3 `state.json`

```json
{
  "version": 1,
  "activeWorkspaceId": "ws_1",
  "showHidden": false,
  "skipSearchNoise": true,
  "searchIgnore": "node_modules/\n.git/\ntarget/\ndist/\nbuild/\n.next/\n.venv/",
  "theme": "system",
  "icon": "bay",
  "fileIcons": "bay",
  "catFlavor": "auto",
  "defaultMode": "list",
  "defaultSort": "name",
  "railStart": false,
  "sidebarWidth": 246,
  "listDensity": "normal",
  "listTextSize": "normal",
  "fontFamily": "",
  "conflict": "ask",
  "workspaces": [
    {
      "id": "ws_1",
      "name": "Aurora",
      "color": "blue",
      "focused": "p_3",
      "prevFocus": "p_1",
      "activeGroup": 0,
      "groups": [
        {
          "type": "split", "dir": "row", "ratio": 0.5,
          "a": { "type": "pane", "page": "p_1" },
          "b": {
            "type": "split", "dir": "col", "ratio": 0.5,
            "a": { "type": "pane", "page": "p_2" },
            "b": { "type": "pane", "page": "p_3" }
          }
        },
        { "type": "pane", "page": "p_4" }
      ],
      "pages": [
        { "id": "p_1", "kind": "dir", "path": "~/Desktop", "pinned": true, "hist": ["~/Desktop"],
          "idx": 0, "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_2", "kind": "dir", "path": "~/Projects/Aurora", "pinned": true, "hist": ["~/Projects/Aurora"],
          "idx": 0, "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_5", "kind": "dir", "path": "~", "pinned": true, "pinPath": "~", "origin": "place", "hist": ["~"],
          "idx": 0, "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_3", "kind": "dir", "path": "~/Downloads", "pinned": false, "hist": ["~/Downloads"],
          "idx": 0, "mode": "icons", "sort": { "key": "mtime", "dir": -1 } },
        { "id": "p_4", "kind": "settings", "pinned": false }
      ]
    }
  ]
}
```

路径以 `~` 前缀存储，启动时展开；设置页只存 `id` / `kind` / `pinned`。面板树里的 `ratio` 会持久化：拖出来的比例重启后还在，读回时夹在 `0.15`–`0.85`。`fileIcons` 读回限 `bay` / `material` / `catppuccin`（缺省 `bay`），`catFlavor` 限 `auto` / 四个风味（缺省 `auto`，只在 `fileIcons` 是 `catppuccin` 时生效）。外部应用存 `terminalApp` / `editorApp`（bundle id，缺省空串=自动取第一个可用项；非字符串按空串读入，卸载后由前端回退）。拖出来的尺寸只有 `sidebarWidth` 持久化：侧栏展开宽度（读回夹在 `200`–`420`，缺省 `246`）。列表三列宽不在这里：它只属于拖过的那块面板、只活在内存里（缺省 `118` / `76` / `96`，名称列不吃宽度、永远吃剩余），重启回默认。列表外观三件套同样持久化：`listDensity` 限 `compact` / `normal` / `comfy`（缺省 `normal`，行高 24 / 28 / 34px），`listTextSize` 限 `small` / `normal` / `large`（缺省 `normal`，正文 12 / 12.5 / 14px，表头比正文小 1px），`fontFamily` 是系统字体族名（缺省空串=系统栈；读回时去掉引号、反斜杠与控制字符并限长 80）。`accent` 只认 `#rrggbb`（大小写不敏感，读回统一小写），其余一律当没设（缺省空串＝内置海青）。选中的条目、过滤词、滚动位置、窗口尺寸都不持久化。`skipSearchNoise` 缺省为 `true`（缺字段按开处理）：它只决定下一次搜索要不要应用规则。`searchIgnore` 是全局过滤规则文本（gitignore 语法，一行一条）：缺字段时开关开着用默认那 7 条、开关关着迁移成空串；读回统一 `\r\n` → `\n`，空串＝不过滤。读回时 `groups` 缺省而只有旧字段 `layout` 时，把它包成 `groups: [layout]`、`activeGroup: 0`。

## 8. IPC 契约

| 命令 | 入参 | 返回 | 说明 |
| --- | --- | --- | --- |
| `home_dir` | `{}` | `String` | 展开 `~` 与展示家目录用 |
| `volumes` | `{}` | `VolumeInfo[]` | 启动卷 + `/Volumes` 下的卷，按设备号去重，带可用容量 |
| `font_families` | `{}` | `String[]` | 启动时用 `NSFontManager` 探测到的系统字体族（去私有名、排序去重），设置页字体下拉用 |
| `places` | `{}` | `PlaceInfo[]` | 默认固定标签用的快捷位置（云盘 / 主目录 / 网络 / 废纸篓），只返回磁盘上确实存在的那个；不是卷，没有容量 |
| `is_dir` | `{ path }` | `bool` | 前往输入框的即时校验 |
| `list_dir` | `{ path, showHidden, requestId }` | `{}` | 结果走 `dir:chunk` / `dir:end` |
| `cancel` | `{ requestId }` | `{}` | 丢弃后续批次（目录列取与搜索共用） |
| `search` | `{ path, query, showHidden, rules, requestId }` | `{}` | 递归搜索，`rules` 是全局过滤规则文本（空串＝不过滤）；结果走 `search:chunk` / `search:end`，命令本身立刻返回 |
| `watch` / `unwatch` | `{ path }` | `{}` | 幂等，按路径去重 |
| `fs_op` | `{ op: OpRequest }` | `{ opId }` | 异步，结果走 `op:*` |
| `op_cancel` | `{ opId }` | `{}` | 块边界停止，同时唤醒冲突等待 |
| `op_resolve` | `{ opId, decision, applyToAll }` | `bool` | skip / replace / rename |
| `open_path` / `reveal_in_finder` | `{ path }` | `{}` | NSWorkspace |
| `external_apps` | `{ terminal, editor }` | `{ terminals, editors }` | 已安装的终端 / 编辑器候选；设置里选过的 bundle id 即使不在候选表里也带进列表（用 LaunchServices 解析名字），自定义应用重启后仍显示 |
| `open_with_app` | `{ bundle, path }` | `{}` | `open -b <bundle id> <目录>`；失败时把 stderr 当提示 |
| `choose_app` | `{}` | `{ id, name } \| null` | 系统应用选择面板（`NSOpenPanel`），取消返回 null；命令可能已在主线程，直接开面板，否则投到主线程再等结果 |
| `open_apps` | `{ path }` | `[OpenTarget]` | 能打开这个条目的应用（LaunchServices），默认应用在前；`icon` 是 `data:image/png;base64,` 的 32px 图标，空串表示没取到 |
| `preview_file` | `{ path }` | `{}` | 系统 Quick Look 面板（`qlmanage -p`），先关掉上一个 |
| `preview_close` | `{}` | `{}` | 关掉预览面板（Esc / 再按空格 / 换目录） |
| `save_state` / `load_state` | `{ state }` / `{}` | `{}` / `Value \| null` | 整份写回 / 读回；损坏时备份为 `state.json.bak` |
| `app_info` | `{}` | `{ version, statePath }` | 设置页的「数据与关于」 |
| `set_app_icon` | `{ style }` | `{}` | 切运行中的 Dock 图标；未知样式回 `bay`，命令自身走 `run_on_main_thread` |
| `reset_state` | `{}` | `{}` | 删除 `state.json` 与 `.bak`；前端随后停止写回，重启生效 |
| `set_editing_focus` | `{ editing }` | `{}` | 焦点是否在文本输入框里：编辑菜单的 `⌘Z`/`⌘X`/`⌘C`/`⌘V` 据此决定交给系统还是前端 |
| `drag_out` | `{ paths, copy }` | `{}` | 越出窗口后把这一拖交给系统拖放会话；`copy` 是 `⌥`，进主线程执行，起不来就立刻发 `drag:end` |
| `measure_sizes` | `{ paths, requestId }` | `{}` | 简介抽屉的目录大小；进度走 `measure:progress`、结束走 `measure:end`（`cancelled` 也带累计值），取消复用 `cancel` |

```rust
pub enum OpRequest {
    Copy   { sources: Vec<String>, dest_dir: String, policy: ConflictPolicy },
    Move   { sources: Vec<String>, dest_dir: String, policy: ConflictPolicy },
    Rename { path: String, new_name: String },
    Mkdir  { dir: String, name: String },
    Trash  { paths: Vec<String> },
}
```

事件：`dir:chunk`、`dir:end`、`search:chunk`、`search:end`、`fs:changed`、`op:progress`、`op:conflict`、`op:done`，载荷均带 `requestId` / `opId`；`search:end` 另带被跳过的目录名与目录数；`measure:progress` / `measure:end` 带 `requestId` 与累计的字节 / 文件 / 目录数（`measure:end` 另有 `cancelled`）；`app:close-blocked` 没有载荷，只在关窗或 `⌘Q` 被进行中的操作拦下时发一次，前端据此提示；`menu:edit` 的载荷是 `edit:copy` / `edit:cut` / `edit:paste` / `edit:undo` 之一，表示这次加速键落在文件侧；`drag:end` 没有载荷，系统拖放会话结束（放下或取消）时发一次。

**没有任何命令与工作区、页面、面板区、选中项相关**：这些状态永远只活在前端。

Tauri 2 的权限由 `capabilities/default.json` 给出（`core:default`，事件监听需要它）；自定义命令不受 capability 限制。

## 9. 关键流程

### 9.1 列目录

1. 目录页导航 → 新 `requestId` → 清空该页列表并显示加载态，旧请求标记过期。
2. Rust `read_dir`，每 256 条组装 `Entry` 发一批；隐藏过滤（点开头 / `UF_HIDDEN`）在 Rust 做；取消标志每批检查一次。
3. 前端只接收当前 `pendingReq` 的批次，按当前排序重排并重画可见窗口；`dir:end` 后更新计数与状态栏。

### 9.2 监听与刷新

- 监听集合 = **当前面板区**各叶子的目录（非当前面板区的面板不监听），外加常驻的 `/Volumes`。切标签、分栏、关标签、切面板区、切工作区时差量 `unwatch` / `watch`。`/Volumes` 只为发现插拔卷与挂载的磁盘映像：它的 `fs:changed` 命中时重取卷与快捷位置：默认固定标签跟着增删（有改动整窗重画），否则只重绘侧栏与状态区（容量跟着更新）。
- 订阅集合变化时重建一条 FSEvents 流（200ms 去抖，`IgnoreSelf`）；回调把事件路径映射为受影响目录，发 `fs:changed`。
- 前端只刷新路径匹配且正在当前面板区显示的页面，保留选中（按文件名保留存在项）与滚动位置；同一目录 120ms 内合并刷新。
- 切面板区（或切工作区）时对新露出来的面板目录重新列一次：不在当前面板区的时候没有监听，缓存可能已经过期。

### 9.3 复制 / 移动

1. 两条入口：`F5`/`F6` 搬到**另一个面板**（目标 = 当前面板区里的 `prevFocus`，右键「复制到 ▸ / 移动到 ▸」可以显式挑目标，只有一个目标时直接写「复制到「目录名」」）；剪贴板 `⌘V` 搬到**焦点面板的当前目录**（见 §9.4）。单面板时 `F5`/`F6` 提示先分栏。
2. 前端拒绝「源 = 目标」与「目标是源的子目录」；Rust 入口再校验一次（绝对路径、源存在、目标不落在源子树内）。
3. 预扫描总量（`op:progress.phase = scan`）。`policy` 取自设置页的「冲突处理」（默认每次询问）：`ask` 发 `op:conflict` 挂起该 op 等 `op_resolve`；`replace` 覆盖；`skip` 跳过。
4. 目录与目录同名时**递归合并**，冲突留到具体文件再问。
5. 单文件同卷走 `clonefile`，失败后小文件用 `fs::copy`（内部即 `copyfile`，元数据完整），大文件 1MiB 分块并每 100ms 或每 8MiB 报进度，结束时补权限、时间戳与扩展属性（Finder 标签）。
6. 移动 = 同卷 `rename`；跨卷（`EXDEV`）走复制 + 删除源。
7. `op:done` 后刷新源/目标目录并选中新条目；取消不回滚已写入部分。所有文件操作在 Rust 侧串行执行（全局一把锁），保证不会有两个操作同时写同一个目标目录。
8. **同目录粘贴**：复制到自己原来所在的目录时，Rust 在冲突解析**之前**先判 `src == dst` 并强制改名（`报告.html` → `报告 2.html`）——否则冲突策略是「替换」时会先删掉源再复制，等于删文件。剪切到原目录由前端拦下（提示「已经在当前目录」），Rust 侧同路径 `move` 是无操作。

### 9.4 文件剪贴板与撤销

- **剪贴板**：`store.clipboard = { mode, paths }`，只活在内存里。`⌘C` / `⌘X` 收下焦点面板的选中项；`⌘V` 把它复制 / 移动进焦点面板的当前目录，策略照设置页的「冲突处理」，目标面板刷新并选中新条目（沿用 `pendingSelect`）。剪切成功后清空剪贴板，复制保留。
- **剪切态**：意图是「剪切」时，这些路径在每块面板里都淡一档（`.row.cut` / `.tile.cut`，按路径判定，与它出现在哪块面板无关）；选中底色不参与变淡。
- **撤销**：`ui/src/undo.ts` 的 `buildUndo` 由一次成功的操作反推一条反向指令，`⌘Z` 或操作完成 toast 上的「撤销」把它当普通 `fs_op` 再跑一遍——复制 → 把目标目录下新建的顶层条目移进废纸篓；移动 → 搬回原目录；重命名 → 改回原名；新建文件夹 → 移进废纸篓；移到废纸篓 → 用 `op:done.created` 里的落点搬回原目录。栈深 20，撤销本身不入栈，不做重做；反向搬运固定用 `ask`，不跟随设置里的冲突策略（纠错时冲突必须让用户看见）。
- **编辑菜单的加速键**：`⌘Z`/`⌘X`/`⌘C`/`⌘V` 先到系统菜单，这四项因此不是系统预置项，而是 `main.rs` 里的自定义项：`dispatch_edit` 按 `AppState.editing` 分派——焦点在文本输入框里就沿响应链执行原生 `undo:` / `cut:` / `copy:` / `paste:`，否则发 `menu:edit` 给前端处理文件。`editing` 由前端在 `focusin` / `focusout` 时用 `set_editing_focus` 上报。

### 9.5 重命名

校验非空、不含 `/`、不含 `:`、≤255 字节；同名目标已存在时报错。只改大小写（NFC + 小写折叠后相同）时走「临时名 → 目标名」两步，适配大小写不敏感卷。

### 9.6 废纸篓

`NSFileManager.trashItemAtURL`，成功后刷新列表；失败按 NSError 映射 `NotFound` / `PermissionDenied` / `Io`。它同时回报条目落在废纸篓里的实际路径（系统可能改名成 `name 2`），`core::ops::trash` 按入参顺序放进 `created`，撤销靠它把条目搬回原目录。

### 9.7 面板区、分栏与关标签

- **标签与面板 1:1**：每条标签就是一块面板，页面只出现在一个面板里。
- **右侧分栏（`⌘D`）**：复制焦点页（同路径、同历史、同视图与排序）为临时标签，把当前面板区的焦点叶子替换成 `split(dir=row)`，`focused = 副本`。别的面板区完全不动。
- **下方分栏（`⌘⇧D`）**：同上，`dir=col`。可以一直嵌套，面板数不设上限；每次改树后按叶子数重算比例，面板等宽。
- **新建面板区（临时区末尾的「＋ 新建面板区」行 / `⌘T`）**：复制焦点页为临时标签，`groups.splice(activeGroup + 1, 0, pane(副本))` 插在当前面板区之后，`activeGroup += 1`，焦点落在副本上。
- **点侧栏标签**：在当前面板区 → 只切焦点；在别的面板区 → `activeGroup` 切过去并聚焦那块面板；已关闭的固定标签 → 新建一个只有它的面板区。
- **关标签（`⌘W` / 侧栏 × / 面板菜单）**：从它所在面板区摘掉那块面板；临时标签连页面一起删除；固定标签只从面板区移出，页面复位到固定路径（历史清成一项、目录缓存/选择/过滤清掉），行保持正常亮度、不上色。焦点先落同一面板区的相邻面板（先序下一个，没有就上一个）；当前面板区的面板全关掉 → 整个面板区消失、焦点顺延到下一个面板区第一块（没有下一个就上一个）；一个面板区都不剩 → 顺延侧栏里下一个还没显示的固定标签（给它新建面板区）；一个标签都不剩 → 打开 home（复用已有的 home 页面，没有才新建）。允许关掉最后一块面板。
- **固定 / 取消固定**：固定时记 `pinPath = 当前路径`、`pinName` 清空；取消固定清掉两者。`pinned=true` 时移到固定区；`pinned=false` 时落到临时区；已关闭的固定标签取消固定后没有面板可待，直接从侧栏移除。固定区不设新增入口：目录行右键「固定到侧边栏」按固定路径去重（已有同固定路径的固定标签就复用，「路过」不算），其次复用已打开的临时标签，最后才新建一条未显示的固定标签；面板与标签菜单里同一个「固定到侧边栏」固定光标所在的那个页面，已固定时换成「取消固定」。右键固定标签 →「重命名」就地输入，清空回默认名。默认固定标签的「取消固定」等价于关掉设置里对应开关；卷标签不给「取消固定」，卷插着就有标签、拔掉就消失。
- **单栏**：只把当前面板区收敛成一块面板（`groups[activeGroup].node = pane(focused)`），同区其它临时标签连页面一起关掉，被收掉的固定标签同样复位到固定路径；别的面板区不动。
- **侧栏顺序**：顺序由拖动改，没有额外的顺序字段——固定区顺序就是 `pages` 里固定标签的先后，临时区顺序就是 `groups` 的顺序。`movePinnedTo(ws, id, index)` 只重写 `pages` 里固定标签占的那几格，临时标签的位置不动；`moveGroupTo(ws, from, index)` 重排 `groups`，`activeGroup` 跟着原来那块走（拖动不切区）。落点按指针在源所在区里落在哪个块的中线之上 / 之下算，跨区一律不落；手势在 `main.ts` 的 `wireTabDrag`：4px 阈值、跟着指针的幽灵、落点线、拖到侧栏上下边缘自动滚、拖完吞掉一次 click，松手才 `scheduleSave()`。默认固定标签的同步只补删、不重排（新补的接在最后一个默认标签之后）。切换面板区只换渲染内容。
- **面板区颜色**：每个面板区带蓝/紫/橙/绿/粉之一的浅色，建区取未用色；侧栏标签的底色与选中着重段（左缘 6×25 胶囊）都取自它。
- **复制目标**：`prevFocus` 每次焦点变化时更新，且总在当前面板区里；`F5`/`F6` 用它，右键菜单可以显式指定目标面板。
- **切工作区**：整套 `pages`（含 pinned）/ `groups` / `activeGroup` / `focused` / `prevFocus` 随工作区切换；只重建当前工作区的监听集合。
- **状态区**：焦点、路径、选中、工作区、面板区数与面板数、进行中的操作变化时重绘，只读；多于一个面板区时显示 `N 面板区 · M 面板`。
- 以上都是纯内存状态迁移，`layout.ts` / `workspace.ts` 里实现为纯函数，`vitest` 覆盖不变量。

### 9.8 设置页

- **打开**：`⌘,` 或侧栏底部齿轮。工作区里没有设置页就新建一条临时标签；已经打开（任一面板区）就切到那个面板区并聚焦；否则在**当前面板区**新增一块面板装它（等价分栏），不替换现有面板。每工作区至多一个。
- **关闭**：标签 `×`、设置面板头部 `×`、`⌘W`。按临时标签的规则处理：面板区里还有别的面板就只摘掉这块并删页面，否则按关标签的顺延链走。
- **分栏**：`⌘D`/`⌘⇧D` 对设置页拒绝并提示；要并排就用 `⌘,` 新增的那块面板。
- **守卫**：焦点在设置页时，`⌘[`/`⌘]`/`⌘↑`/`⌘⌫`/`⌘⇧N`/`↵`（重命名）/`⌘↓`（打开）/`空格`/`⌘A`/`↑`/`↓`/`/`/`⌘F` 静默失效；`⌘K` 提交时提示「设置页没有目录」，`F5`/`F6` 提示没有文件可搬。状态区换成 `⚙ 设置` + 工作区 + 面板区数与面板数，不显示路径、项数与容量。
- **落库**：改动立即生效并写入 `state.json`（400ms 合并）。主题只切 `html[data-theme]`；应用图标立刻改 Dock（沿用上一次的选择：退出后回到安装包图标，下次启动再应用一次）；隐藏文件开关重列当前面板区的目录面板；行间距 / 字号 / 字体只改 `:root` 的 CSS 变量，行间距多一步重画行（绝对定位的 `top` 与 `.rows` 高度按旧行高算过）；字体行是只读值 + 箭头：点开的下拉顶部有搜索框（打开即聚焦），回车与点选生效；检测不到的名字在列表末尾给一条「使用…」，提交后输入框下面提示会退回默认。默认视图与排序只影响之后新开的目录页。
- **重置**：确认浮层 → Rust 删 `state.json` 与 `state.json.bak` → 前端冻结保存（清掉已排队的写回）→ 提示重启生效。

### 9.9 拖放

- **手势**：`pointerdown` 记下按在哪个条目上，`pointermove` 超过 4px 才算拖动（所以点击、双击、行内重命名都不受影响）；拖动开始的一刻若该条目不在选中集里，先把它单选。`pointerup` 落在落点上就发 op，`Esc`、窗口失焦、`pointercancel` 都取消。拖动结束后紧跟的那次 click 被吞掉，免得把多选打回单选。
- **落点**：DOM 上凡是能接的地方都带 `data-drop`，以及 `data-drop-dir` / `data-drop-pane` / `data-drop-trash` 之一。面板空白的 `data-drop-dir` 在 `paintPathbar` 里跟着当前路径更新——原地导航（前往、面包屑、后退前进、侧栏）不重建面板 DOM，属性不能只在渲染时写一次。指针位置用 `elementFromPoint` 加 `closest('[data-drop]')` 命中。`ui/src/drag.ts` 的 `resolveDrop` 决定「是不是落点、移动还是复制」：同目录、自身子树、源面板的空白一律返回 null（不高亮、不报错）；废纸篓固定 `trash`，忽略 `⌥`。
- **提交**：移动 / 复制 = 一个 `Copy` / `Move`（`destDir` 是落点目录），策略取设置里的「冲突处理」；废纸篓 = `Trash`。所以进度、取消、冲突弹窗、撤销都直接复用。
- **选择**：拖动开始时给 `<html>` 加 `drag-lock`（`html.drag-lock * { user-select: none !important }`）并清掉已经起头的选区，松手或取消时摘掉。否则从行上按下再往外拖，WebKit 会沿路径把其它行的文字一起框进选区。行与瓦片本身也带 `user-select: none`（输入框除外）。
- **视觉**：幽灵是 `body` 下一个固定定位的胶囊（`pointer-events: none`，不挡命中判定），文案 `移动 N 项` / `复制 N 项` / `移到废纸篓`；源条目 45% 透明；落点加 `.drop-hot`（面板是内描边 + 浅底，废纸篓转危险色）；列表指针距上下边缘 24px 内自动滚 10px。
- **从 Finder 拖入**：`getCurrentWebview().onDragDropEvent` 的 `enter` / `over` / `drop` / `leave` 给物理坐标与绝对路径，除以 `devicePixelRatio` 得到 CSS 坐标后走同一套命中与高亮；`drop` 固定按复制提交。另在窗口上拦掉 `dragover` / `drop` 的默认行为，防止 WebKit 把拖进来的文件当导航。**不用 HTML5 拖放**：Tauri 开着原生拖放处理时 WKWebView 的 drag 事件不可靠，而页内与 OS 两条路各自有一条干净通道。
- **越界交给系统**：指针越出窗口内容区（`ui/src/drag.ts` 的 `outsideWindow`：`x <= 0 || y <= 0 || x >= 宽 || y >= 高`，压在边界上也算）或 `documentElement` 收到 `mouseleave`——两条信号谁先到谁生效——就把这一拖交出去：撤掉幽灵与落点高亮、摘掉 `drag-lock`、状态区写「交给系统 · 移动/复制 N 项」，再 `drag_out(paths, ⌥)`。交接只做一次，之后指针归系统：本应用不再画幽灵、不再找落点，松手也不发 `fs_op`。
- **源侧只声明一个操作**：`drag::start_drag` 的 `DragMode` 是 `Copy` 或 `Move` 二选一，落到 `NSDragOperation` 的一个掩码上，在越界那一刻按 `⌥` 定死——越界之后再按 `⌥` 只会被 Finder 忽略。拖影用 `NSWorkspace.iconForFile` 取系统图标（48pt）转 TIFF，交给 `drag` 的 `Image::Raw`；多个条目共用同一个拖动框，所以多选看起来只有一个图标，没有数量角标。
- **交出去之后没有结果可拿**：系统只回报放没放下（`DragResult`），不回报放到了哪、是搬还是拷。所以这条路径不搬文件、不弹提示、不进撤销栈：`drag:end` 到达时收摊并用 `reloadMatching(源目录)` 立刻重列，实际变化由 fsevents 与重列体现。
- **自投防重**：会话活着时窗口收到的外来文件拖入就是自己这一拖（WebView 同时是 OS 的 drop 目标），一律忽略；否则「拖出去又拖回来」会被当成从 Finder 复制进来，凭空多一份。
- **起不来就收尾**：主线程上拿不到窗口或画不出图标时立刻发 `drag:end`，前端不会停在「交给系统」。

### 9.10 简介

- **形态**：右侧抽屉卡片（宽 336，右上角内缩 12，高度跟内容走、超高才自己滚），浮在面板区之上、不参与布局预算。`.main` 是它的定位父级，`z-index` 在面板之上、菜单与浮层之下。
- **入口**：`⌘I`、工具栏尾部「ⓘ」（`aria-pressed` 跟开关走）、面板菜单、行右键；`Esc`、× 与再按一次 `⌘I` 收起。**点抽屉外不关**——开着的时候换选中只换内容，否则来回挑条目就没法比。开合状态不进 `state.json`。
- **跟谁**：焦点面板的选中项。没有选中就显示这个目录本身（路径 / 项数 / 可用空间）；焦点切到设置页时抽屉直接收起（设置页没有目录可讲）。切面板、切面板区照旧跟焦点。
- **字段**：名称与种类（`kindLabel`，与列表「种类」列同源）、大小、修改时间、创建时间（`Entry.born_ms`）、位置、符号链接指向、权限（`readonly`）。多选是「N 项 + 数量角标」+ 种类摘要 + 合计大小；底部动作按选中项给：复制路径恒有，「在 Finder 中显示」只在 0/1 选中时给（多选揭示哪一条都不对），「在终端中打开」只给目录。
- **目录大小**：`measure_sizes(paths, requestId)` 流式算，**点「计算」才发请求**——打开抽屉与切换选中都不自己起遍历（走完整棵树是几十秒级的活，不能因为顺手点了两下就开扫），换选中时把在跑的那个 `cancel` 掉。前端**一次只发一个目录**，结果按 `路径|目录自身 mtime` 缓存（会话内，目录变了 mtime 就变、自动重算），缓存命中的不再给按钮。进度条是**不定长**的——遍历前不可能知道总量，所以不画百分比。停止保留已经算到的数字（`cancelled` 也带累计值），「重新计算」把停下的那批丢掉重来。
- **搜索态**：照常显示选中那一条（行身份是完整路径，「位置」取父目录），底部不给动作——文件动作在搜索态一律不可用。
- **拖放**：拖动一开始抽屉加 `.peek`（`pointer-events: none` + 淡出），松手恢复，免得它盖住的那块面板落不下去。
- **遍历口径**：`measure` 不剪枝、不过滤隐藏（用户问的是「占多少字节」，少算一块就是给错数），符号链接按链接本身算 0 字节（与列表一致），包（`.app`）照常进去数。进度每 ~150ms 报一次，取消在条目之间检查。

### 9.11 搜索

1. 过滤框里按 `⌘↵` → 以当前目录为根、当前输入为词，新 `requestId` 进入搜索态；上一次没跑完的搜索先 `cancel` 并标记过期。
2. Rust 用 `ignore::WalkBuilder` 遍历：`standard_filters(false)` 关掉 `.gitignore` 与隐藏过滤（语义与列表一致）、`hidden(false)`、`follow_links(false)`、`sort_by_file_name`（顺序稳定）、`add_custom_ignore_filename(".bayignore")`。`rules` 参数（前端的全局规则文本，空串＝不过滤）由 `GitignoreBuilder` 解析成内存里的 `Gitignore`（`case_insensitive(true)`、写错的一条只作废它自己）。`filter_entry` 只做三件事：取消检查、包（`.app` 等）不进入、命中规则的目录不进入并把路径记下来；命中的文件在遍历循环里跳过，不进结果。
3. 每个命中项仍走 `build_entry`，所以 `UF_HIDDEN`、包折叠、符号链接语义与列表完全一致；每 256 条发一批 `search:chunk`。
4. 遍历结束后对被剪掉的目录补一次命中判断（仍走 `search:chunk`），再发 `search:end`，带被跳过目录名（去重）与目录数。
5. 前端把结果边到达边追加；状态区显示「搜索中… / 已找到 N 项 · 已跳过 M 个目录」。点「显示这些目录」= 这一次不带规则（`rules` 传空串）重搜，只影响这一次。
6. `Esc` 或 × 退出：撤销在跑的请求，面板回到原来的目录列表（目录内容一直在，不重列）。

### 9.12 启动恢复

读 `state.json` → 逐段校验：版本必须是 1；工作区、页面、面板区任何一段不合法就只降级那一段（未知页面、重复页面、空面板区、没有面板的临时页被丢弃，单叶子切分折叠，比例保留存下来的值）；只有旧字段 `layout` 时包成单面板区、`activeGroup: 0`；`activeGroup` 越界时收敛到合法范围；`focused` / `prevFocus` 不在当前面板区时退回当前面板区第一块面板。页面缺 `kind` 时按目录页读入，设置页的 `path`/`hist` 由 `kind` 补齐；固定标签缺 `pinPath` 时回退成当前 `path`（旧文件的唯一无损解释），非固定页丢弃 `pinPath`/`pinName`/`origin`。面板区旧格式是裸面板树、新格式是 `{ color, node }`，颜色缺失或撞色时按顺序补未用色。全局设置逐项校验，非法值各回默认：主题 `system`、图标 `bay`、视图 `list`、排序 `name`、启动不收起侧栏、侧栏宽度 `246`、行间距 `normal`（24 / 28 / 34）、字号 `normal`（12 / 12.5 / 14）、字体空串（系统栈；其余字符串先清洗再存）、固定标签路径缩写 `fold`、冲突「每次询问」、默认固定标签开关全开（字段缺失按开处理；旧版「位置」总开关写 `false` 时迁移成五个开关全关）。旧文件里的 `colWidths` 直接忽略（列宽不再持久化）。启动后按 `theme` 写 `html[data-theme]`、按 `railStart` 定侧栏初始形态、把 `sidebarWidth` / 行间距 / 字号 / 字体栈写到 `:root` 的 CSS 变量（`--sb-w` / `--row-h` / `--list-fs` / `--list-ff`），强调色自定义时再写 `--accent` / `--accent-sel` / `--accent-soft`（没设就摘掉内联值，回到样式表里那对海青）；表头三列宽不写 `:root`，由 `panes.ts` 按 `pageId` 写到拖过的那块面板上，没拖过的面板读 `:root` 的 `--c-date` / `--c-size` / `--c-kind` 缺省值。整份不可用时回到「单工作区 + 家目录固定标签 + 单面板」。版本不识别或 JSON 损坏时把原文件备份为 `state.json.bak` 再写默认状态。

## 10. 交互与快捷键

| 区域 | 交互 |
| --- | --- |
| 导航区 · 工作区 | 点开菜单：重命名、复制工作区、新建工作区、配色、删除；双击直接改名 |
| 导航区 · 前往 | `⌘K` 聚焦；支持 `~`、绝对路径、相对当前目录；`↵` 在焦点面板打开并归还焦点，`Esc` 清空 |
| 固定区 | 不画固定标记（整区都是固定标签），底色是所属面板区的浅色，选中时整行加一层同组色、左缘一枚组色胶囊；漂移时显示「固定名称 ｜ 缩写后的当前路径」；打开着的行在悬浮或选中时才出现 ×；点击切到它所在的面板区（已关闭的重开一个新面板区）；右键「切换到这个标签 / 在新面板区打开 / 重命名 / 取消固定 / 关闭标签 / 在 Finder 中显示 / 在终端中打开」；不设新增入口（固定走标签右键或面板 ⋯「固定到侧边栏」）。默认固定标签同理，只是「取消固定」变成关掉设置里对应开关，卷标签没有「取消固定」 |
| 临时区 | 标签带 ×；点击切到它所在的面板区；右键「切换到这个标签 / 在新面板区打开 / 固定到侧边栏 / 关闭标签 / 在 Finder 中显示 / 在终端中打开」；设置页也在这一区（齿轮图标，名称固定「设置」）。临时区不放任何说明文字，空着就是空着 |
| 窗口工具栏 | 五组：文件（新建 / 重命名 / 删除 / 复制路径）→ 搬运（主键复制到默认目标，下拉选目标并区分复制/移动）→ 分栏（右侧 / 下方）→ 打开（终端 / 编辑器；终端打开当前目录，编辑器优先打开选中的单个条目）→ 显示（列表·图标分段、排序菜单、显示隐藏文件开关）；栏尾是外观（主键切明暗，下拉是主题/明暗子菜单）、简介开关（ⓘ）与 ⋯（只剩过滤）。没有选中项时重命名、删除、搬运灰掉；没有第二个目录面板时搬运灰掉；没装编辑器时编辑器按钮灰掉；焦点是设置页时只留显示隐藏文件、外观与 ⋯。内容区 ≤ 700px 时收紧按钮与间距，不隐藏控件。工具栏与侧栏顶部的空白处都是窗口拖动区：按住拖动窗口、双击缩放，按钮与输入框照常点 |
| 列表表头 | 三条竖缝拖「修改日期 / 大小 / 种类」的宽度：缝是骑在列边界上的 14px 热区（左右各 7px、满表头高），拖的是右边那一列（向右拖变窄、向左拖变宽），名称列让位并守住 170px；指针一进表头三条缝先显形，压到哪条哪条变强调色。宽度只属于指针所在的那块面板：换面板回来还在，重启回默认，不写盘。点表头其余位置仍是切排序 |
| 面板工具区 | 每块面板自己的：返回 / 前进 / 面包屑 / 过滤 / 面板菜单（⋯ 与面板空白右键同一个场景：新建文件夹 / 新建面板区 / 右侧·下方分栏 / 单栏 / 显示方式 ▸ / 排序方式 ▸ / 过滤 / 显示隐藏文件 / 固定·取消固定 / 在 Finder 中显示 / 在终端中打开 / 关闭标签）。过滤框宽度跟着面板收（72–132px），面板再窄也不会整块消失。搜索态下路径条换成搜索条（词 + 「在哪个目录下」+ ×），表头是名称 / 位置 / 修改日期 / 大小 |
| 设置面板 | 面板工具区的位置换成极简头部（齿轮 + 设置 + 关闭标签），下面是分组设置行：外观（主题、明暗、强调色（预设色点 + 取色器）、应用图标、文件图标；选 Catppuccin 时多一行风味）、外部应用（默认终端、默认编辑器：行右侧点开菜单，列出探测到的应用并勾选当前，末尾「选择其他应用…」走系统面板）、默认固定标签（云盘 / 主目录 / 网络 / 硬盘与卷 / 废纸篓五个开关）、浏览（隐藏文件、默认视图、默认排序、启动收起侧栏、固定标签的路径缩写）、文件操作（冲突处理）、数据与关于（数据位置、版本、重置）、帮助（快捷键与说明）；面板宽小于 440px 时说明文字收起、控件换行 |
| 侧栏底部 | 工作区色点 + 齿轮（打开设置页 `⌘,`）；新建 / 复制 / 删除工作区在工作区名菜单里，新建面板区在临时区末尾那一行 |
| 状态区 | 只读：焦点面板路径、项数与选中数、操作进度（带取消）、工作区、面板区数与面板数、可用容量；焦点是设置页时显示 `⚙ 设置` 与工作区、面板区数与面板数 |
| 侧栏宽度 | 拖侧栏右缘 7px 手柄改展开宽度（200–420px），松手写回 `state.json`；窄轨下没有手柄 |
| 收起侧栏 | `⌘\` 在展开宽度（默认 246px）与 92px 之间切换；92px 是能兜住系统交通灯的最小宽度 |

快捷键按 Finder 的习惯排：`⌘,` 打开设置页、`⌘1`–`⌘9` 切工作区、`⌘T` 新建面板区（与临时区末尾那一行同一动作）、`⌘D` 当前面板区右侧分栏、`⌘⇧D` 当前面板区下方分栏、`⌘W` 关闭当前标签、`⌘[`/`⌘]` 后退/前进、`⌘↑` 上级、`⌘K` 前往、`⌘I` 简介、`⌘\` 收起侧栏、`⌘⇧N` 新建文件夹、`⌘⇧C` 复制路径、`F5`/`F6` 复制/移动到 `prevFocus` 面板、`⌘C`/`⌘X` 复制·剪切、`⌘V` 粘贴到焦点面板、`⌘Z` 撤销上一步文件操作、`⌘⌫` 废纸篓、`⌘⇧.` 显示隐藏。

列表里的选择与打开：`↑`/`↓` 移动、`⇧↑`/`⇧↓` 从锚点扩选、`Home`/`End` 跳首尾（按住 `⇧` 连选）、`⌘A` 全选、`↵` 重命名（`F2` 同义）、`⌘↓`/`⌘O` 打开、`空格` 预览、`/` 或 `⌘F` 聚焦这一格的过滤框、直接键入字母跳到以它开头的那一条（600ms 内连打是同一个词）。

拖放：在列表或图标视图里按住条目移动 4px 开始拖，拖到另一块面板的空白 / 目录行 / 侧栏标签 / 面包屑 / 废纸篓标签上松手；按住 `⌥` 复制，`Esc` 取消，靠近列表上下边缘自动滚动。从 Finder 直接把文件拖进窗口是复制进来；反过来把条目拖出窗口，这一拖交给系统：之后由 Finder / 目标应用决定落地方式，本应用不再参与、也不给撤销。

搜索态沿用移动与打开，但有两条不同：`↵` 是打开（不是改名）；文件类动作（新建 / 改名 / 删除 / 复制·剪切·粘贴 / 搬运 / 复制路径 / 在 Finder 中显示 / 在终端或编辑器中打开）与拖放一律不可用，工具栏按「未选中」置灰，键盘入口兜底到同一条判断——搜索结果的行身份是完整路径，而这些动作按「面板目录 + 名字」拼路径，会指错对象。右键也不弹行菜单，同样的原因。过滤框里的 `⌘↵` 发起搜索；过滤没命中时空态里给同一条入口（原型 §1 的那条按钮），搜索态里 `Esc` 退出。

`⌘A` 由前端处理：原生「编辑 › 全选」菜单项会先截走这个加速键，所以 `main.rs` 不注册它；输入框里的全选仍由 WKWebView 自己处理。`⌘Z`/`⌘X`/`⌘C`/`⌘V` 正好相反——它们挂在自定义菜单项上，由 `dispatch_edit` 按焦点分派给系统或前端（见 §9.4），前端不再监听这四个键。

右键菜单：窗口内任何位置都接管（输入框保留系统的复制/粘贴菜单），没有专属菜单的区域只吞掉系统菜单。

- **行**（多选时动作对象是整批）：打开 `⌘↓` / 打开方式 ▸（能用它打开这个条目的应用，默认那个排最前并标「默认」，末尾「其他…」走系统面板挑任意 `.app`；多选时同一应用打开整批）/ 在新面板区中打开 / 在右侧分栏中打开 / 在下方分栏中打开（这两项没有快捷键：`⌘D`/`⌘⇧D` 复制的是当前目录，不是选中项）；复制 `⌘C` / 剪切 `⌘X`；复制到 ▸ / 移动到 ▸（单目标折叠成「复制到「目录名」」）；重命名 `↵`（多选时省略）/ 复制名称 / 复制路径 `⌘⇧C`；固定到侧边栏（目录）/ 在 Finder 中显示 / 在终端中打开（目录）；移到废纸篓 `⌘⌫`（多选文案为「将 N 项移到废纸篓」）。
- **面板空白**：粘贴 `⌘V`（剪贴板空时整项不出现）/ 新建文件夹 `⌘⇧N` / 新建面板区；右侧分栏 `⌘D` / 下方分栏 `⌘⇧D` / 单栏；显示方式 ▸ / 排序方式 ▸（键与升 / 降序两个单选组）/ 过滤 `/` / 显示隐藏文件 `⌘⇧.`（勾选）；固定到侧边栏 · 取消固定 / 在 Finder 中显示 / 在终端中打开；关闭标签 `⌘W`。设置面板只剩单栏、关闭标签、快捷键与说明。
- **标签**：切换到这个标签（已关闭时是「在新面板区打开」）/ 重命名（仅固定标签）/ 固定到侧边栏 · 取消固定 / 关闭标签；目录页另有在 Finder 中显示、在终端中打开。
- **工作区名**：重命名 / 复制 / 新建；配色 ▸（五色单选）；删除（只剩一个工作区时整项消失）。右键与点工作区名都出这份菜单。

规则：动作文案、快捷键、勾选与可用性全部来自 `actions.ts`，场景顺序与子菜单来自 `menu.ts`；不可用的动作不出现，因此菜单里没有灰项，也不会出现灰项旁边的假快捷键。键盘 `↑` `↓` 移动、`↵` 执行、`→` 进子菜单、`←` 退回、`Esc` 关闭、首字母跳转；贴边时向反方向翻转，超高时滚动；滚动页面、窗口失焦或缩放都会关闭菜单；空白处右键先清空选中。

## 11. macOS 平台细节

| 问题 | 处理 |
| --- | --- |
| 大小写不敏感、HFS+ 返回 NFD | 路径比较先 NFC 归一化再小写折叠；展示用原始名字；Rust 侧重命名判定同一规则。 |
| 隐藏文件 | 点开头或 `st_flags & UF_HIDDEN`；`⌘⇧.` 切换后重新列目录。 |
| 包（.app 等） | 按单条目展示（`isBundle`），双击交给系统打开。 |
| 符号链接 | `symlink_metadata` 取本身信息，列表带链接图标与目标提示；指向目录时双击进入。 |
| 只读条目 | 条目带 `readonly`，提示里标注；重命名/删除仍由系统错误兜底。 |
| 在终端 / 编辑器中打开 | `open -b <bundle id> <路径>`（`std::process::Command`，不拉自己的 Rust 依赖）；终端传当前目录，编辑器只选中一个时传那一条（文件或文件夹）；终端/编辑器候选用 `NSWorkspace.URLForApplicationWithBundleIdentifier` 探测，「选择其他应用…」用 `NSOpenPanel` 挑 `.app`。失败时把 stderr 当提示，不静默。行菜单的终端入口只给目录。 |
| 外部应用的持久化 | `state.json` 只存 `terminalApp` / `editorApp` 两个 bundle id；启动时把它们一起传给 `external_apps`，由 LaunchServices 解析显示名。选中的应用被卸载时回退到候选表里第一个可用项，菜单与 tooltip 不会出现空名字。 |
| 打开方式 | 条目问 LaunchServices：`URLsForApplicationsToOpenURL` 给全部候选，`URLForApplicationToOpenURL` 标出默认那一个；名字走 `NSFileManager.displayNameAtPath`（`wpsoffice.app` 显示成「WPS Office」）；图标画到 32×32 离屏位图再编码 PNG——比让 `NSImage` 自己出 TIFF 快一个数量级（后者按原始 512/1024 光栅化），按 bundle id 缓存在进程里。打开复用 `open -b`；没有 bundle id 的应用不进列表（`open -b` 用不上）。 |
| TCC 权限 | 被拒时映射 `EPERM`/`EACCES` 为 `PermissionDenied`，状态栏提示具体路径。 |
| 卷 | `/Volumes` 目录枚举 + `statfs` 容量，按设备号去重（启动卷也在 `/Volumes` 下出现一次）。 |
| 主题 | 默认只靠 `prefers-color-scheme`；用户显式选亮/暗时写 `html[data-theme]` 覆盖同一套 CSS 变量，系统外观变化监听会跟随刷新（选「跟随系统」时）。 |
| 扩展属性（Finder 标签） | 分块复制后 `listxattr`/`getxattr`/`setxattr` 尽力复制；`clonefile` 与 `fs::copy` 路径自带。 |
| 非 UTF-8 文件名 | macOS 保证有效 UTF-8；解码失败跳过该条。 |
| iCloud 占位文件、Finder 标签展示、系统缩略图 | M3/M4，未实现。 |

## 12. 并发、取消与一致性

- 文件操作在独立线程执行，全局串行；每个 op 有取消标志，块边界与每个条目之间检查。
- op 只要还在 `AppState.ops` 里（含排队等锁的），关窗与 `⌘Q` 都被拦下并发 `app:close-blocked`，前端提示「等它完成或取消后再退出」：中途退出会留下半截文件。
- 冲突等待用 100ms 超时轮询，既能被 `op_resolve` 唤醒，也能被 `op_cancel` 立即打断。
- 目录监听与操作完成都会触发刷新：同一页面 120ms 内合并一次；本进程自己的写入由 `IgnoreSelf` 屏蔽，避免刚打出的内联重命名被重绘冲掉。
- 前端请求带单调递增 `requestId`，晚到批次丢弃；页面导航/替换时该页旧请求全部作废。
- 搜索复用同一套取消：`requestId` 记在 `AppState.listings` 里，`cancel` 同时管目录列取与搜索；`filter_entry` 与批次循环两处检查取消标志。
- 面板树是不可变结构：切分/摘除都返回新节点，避免两块面板读到半更新状态；面板区列表同样整份替换。
- `fs_op` 的回包可能晚于 `op:done`：前端把早到的 `done` 暂存，拿到 `opId → 元信息` 后再收尾（刷新、选中、内联重命名）。

## 13. 安全边界

- 命令入口统一校验：绝对路径、不含 NUL、源存在；目标不得位于源子树内。
- 不跟随符号链接写入（目标是链接时替换链接本身）。
- `open_path` / `reveal_in_finder` 只接受已存在路径，不经 shell。
- 非沙盒，因此 WebView 只加载本地打包资源（`frontendDist`），`security.csp` 保持关闭但无外部导航。

## 14. 性能预算

| 场景 | 目标 | 现状 |
| --- | --- | --- |
| 1 万条目目录首屏（首批 256 条） | < 150 ms | 流式分批 + 虚拟滚动 |
| 列表滚动 | 60 fps（固定行高 28px） | 只重画可见窗口，滚动用 rAF 合并 |
| 切换面板区 / 多面板布局整体渲染 | < 30 ms | 只渲染当前面板区，结构变化才重建 DOM |
| 侧边栏 50 个目录页 | 滚动不掉帧 | 侧栏条目量级小，未做虚拟滚动 |
| 目录外部变化 → 可见列表更新 | < 300 ms | FSEvents 200ms 去抖 + 120ms 合并 |
| 切换工作区 | < 50 ms | 纯内存迁移 |
| 复制 1 GB 单文件 | UI 不卡；进度 100 ms 粒度 | 分块复制 + 进度事件 |
| 搜索（默认剪枝） | 小目录首屏 < 200 ms；大库不被依赖目录拖住 | 命中边搜边出，剪枝在下降前发生；跳过计数只数目录、不数文件（数文件就得进去，等于没剪） |
| 冷启动到可交互 | < 800 ms | 读取 state 后立即渲染，列表异步填充 |

图标视图当前一次性渲染全部条目（不做虚拟滚动），超大目录切到图标视图会变慢；列表视图不受影响。主题图标按行内联渲染，列表只画可见窗口，但图标视图每个条目都带一份 SVG，行数极多时比内置那套更吃内存。

## 15. 打包与分发

`tauri build` 出 `.app` / `.dmg`；`bundle.macOS.minimumSystemVersion = 12.0`；release 用默认 profile（无调试信息），`.app` 约 11MB、dmg 约 2.9MB；`Info.plist` 需补 `NSDesktopFolderUsageDescription`、`NSDocumentsFolderUsageDescription`、`NSDownloadsFolderUsageDescription`、`NSRemovableVolumesUsageDescription`（TCC 提示文案）。Developer ID 签名 + `notarytool` 公证、universal binary、自动更新都不在 MVP 内。

## 16. 测试策略

- Rust 单测（42 个）：`pathutil`（NFC/大小写比较、父子判断、命名校验、冲突命名）、`browse`（隐藏过滤、包与扩展名、错误码映射；搜索的剪枝与跳过计数、被剪目录自身仍命中、根目录不剪、空规则时进入依赖目录、规则隐藏文件、`!` 例外把文件放回来、规则不区分大小写、写错的一条只作废自己、`.bayignore` 不要求 git 仓库）、`ops`（目录树复制、移动、跳过/覆盖策略、进子树拒绝、重命名与大小写重命名、mkdir、取消）、`volumes`（启动卷与设备号去重、快捷位置都指向存在的目录）、`watch`（受影响目录映射）、`ops` 的同目录复制（强制「保留两者」，替换策略下源不会被删）与同路径移动（无操作）、`fonts`（去掉 `.` 开头的私有族名与空项、按不区分大小写排序并去重）、`apps`（候选表 bundle id 唯一、`open -b` 的参数顺序、base64 补齐、默认应用置顶且其余按名排、真的问一次 LaunchServices 拿到的候选带名字与 PNG 图标）、`measure`（目录合计、文件取 metadata、隐藏项照样算、取消保留部分、路径不存在报错）。
- 前端纯函数、动作表与场景表（173 个）：面板树切分/摘除/等分/校验（叶子数比例、跨面板区去重、旧单树兼容）；工作区与标签不变量（面板区增删、切区、关标签的顺延链：同区相邻 → 下一个面板区 → 固定标签 → home、固定标签关标签后复位、临时标签连页面删除、侧栏顺序不随切区重排、面板区取未用色）；固定路径（固定沿用当前路径、取消固定清字段、按固定路径去重、单栏复位）；侧栏固定标签两段文案与路径缩写三档；`state.json` 固定字段与旧文件回退；动作表可用性（选中/目标面板/隐藏文件标签/设置页上目录类动作与分栏全禁用）与工具栏五组渲染（搬运目标名、打开组用当前应用名并在没装编辑器时置灰、外观主键跟着明暗换图标、视图分段、排序标题、隐藏开关、设置页只留隐藏/外观/⋯）；外部应用的回退（选中的还在就用、卸载后回第一项、一个都没装为 null）、交给外部应用的路径（编辑器单选中打开那一条、无选中或多选回目录、终端始终目录）与外观菜单（主题/明暗两个子菜单、勾选当前档）；搬运下拉（目标逐个列出、复制/移动分组、无选中为空）；场景表（行/面板/标签/工作区各场景的条目与顺序、不可用时整项消失、多选数量文案、单目标折叠与多目标子菜单、排序键与方向两个单选组、打开方式紧跟打开且多选仍在而设置页不出现）；设置页（单例、在当前面板区新增面板、已在别区时切过去、拒绝分栏、复制工作区保留 kind 与面板区、默认视图与排序）与 `applySetting` 的副作用；强调色（只认 `#rrggbb`、选中底色压到亮度 ≤28%、淡底按明暗换透明档、色板与取色器的选中态、空串回内置时摘掉内联变量）；默认固定标签同步（补齐缺的标签接在最后一个默认标签之后、已有主目录被认领不重复、关掉的标签整页删除且摘掉面板、拖动过的顺序不被重排、重复跑无改动、按开关同步到每个工作区）；侧栏拖动排序（固定区只重写固定标签那几格、临时区整块换位且 `activeGroup` 跟着走、跨区不落）；侧栏固定区（默认标签按序排成标签行、废纸篓标签关着也是落点）；`state.json` 读回（旧 `layout` 包成单面板区、坏 `activeGroup` 收敛、写回只有 `groups` + `activeGroup`；`sidebarWidth` 缺失回默认、越界夹到边界并原样写回，`colWidths` 不再读写；`skipSearchNoise` 缺字段按开处理；`searchIgnore` 缺字段时按开关迁移（开→默认 7 条、关→空串）、换行归一后原样写回；`terminalApp` / `editorApp` 是 bundle id、坏值回空串）；面板列宽（每块面板各一份、拖一块不动别的）；文件图标（两套主题的 id 各归各的、按文件名/最长扩展名/默认三级解析、文件夹按名字回落、包与替身回落、切换时只在解析结果真变时报告变化、Catppuccin 跟随亮暗并在换成别的来源时摘掉 `data-ctp`）；撤销（五种操作各自的反向指令、目录成树时只取顶层条目、落点缺失不给撤销、栈深 20 且不就地改写）；剪贴板动作可用性（无选中 / 剪贴板空 / 设置页）与菜单位置（行菜单的复制·剪切紧跟打开、面板菜单的粘贴排最前且空时消失）；剪切态只给命中的条目加 `cut` 类；拖放落点（另一面板空白、目录行、同目录、自身子树、同面板空白、废纸篓、`⌥` 决定移动还是复制、Finder 拖入固定复制）与幽灵文案；越界判定只在越出内容区时成立（贴内边缘不算，负坐标与边界上算）；目录行/瓦片带 `data-drop` 而文件行不带；列表外观（行间距 / 字号 / 字体的默认值与读回、非法档位回默认、字体名清洗与 `"名字", 系统栈` 拼法、字体行与两档分段的渲染；交替底色按真实索引加类，搜索行与选中态同样正确）；简介的合计（文件直接相加、目录取缓存、算到一半也算进合计但仍标未完成）与缓存键（目录 mtime 变则换键）、种类摘要。
- 交互层手测清单：单面板区单面板 → 右切 → 下切（不限数）、拖缝改比例后重启仍保持、临时区末尾「＋ 新建面板区」与 `⌘T` 都新建面板区、点标签切区且侧栏顺序不变、拖固定区标签改顺序（关着的也能拖）、拖临时区一行整组换位（组内行序不动）、跨区拖动不落、拖完重启顺序保持、`⌘W` 关掉最后一块面板后顺延、关掉固定标签后面板消失、侧栏不变暗不上色、点它重开在固定路径、固定标签漂移后第二块显示缩写的当前路径、面板区颜色区分与选中胶囊着重段、标签行右侧无计数、× 悬浮/选中才出现且不占位、右键固定标签重命名、设置里三档缩写即时生效、默认固定标签开关即时生效（关掉连面板一起关、打开只加回关着的标签）、点默认标签独占一个面板区、窗口工具栏五组与禁用态（无选中 / 无第二个目录面板 / 设置在焦点）、搬运主键复制到 tooltip 写明的目标、下拉选目标与移动、视图分段切换、排序菜单、显示隐藏文件开关、设置页只留隐藏/外观/⋯、`⌘⇧C` 复制路径、终端按钮打开的目录与设置里选的应用一致、编辑器按钮在选中单个文件时打开文件（无选中时打开当前目录）、设置页换默认终端/编辑器后工具栏 tooltip 跟着变、「选择其他应用…」挑一个非候选应用并重启仍生效、外观主键切明暗（含从「跟随系统」切出）与下拉换主题/明暗后设置页同步、860 窄窗工具栏不裁按钮、切工作区后面板区恢复、`F5`/`F6` 目标正确、冲突弹窗（保留两者在左、替换是红描边）、取消操作、外部改动刷新（非当前面板区不监听）、亮/暗色、文件图标三套与 Catppuccin 四风味即时生效（选 Catppuccin 才出现风味行）、`⌘\` 收起侧栏、空目录的空态点「新建文件夹」、空格预览再按一次关掉、`⌘A`/`⇧↑↓`/`Home`/`End`/键入定位、`↵` 改名与 `⌘↓` 打开、过滤框 `⌘↵` 进搜索态（结果边出边显示、底部「已跳过 N 个目录」、点「显示这些目录」重搜、`Esc` 回目录、搜索态 `↵` 打开而不是改名、工具栏文件动作置灰、右键无行菜单、设置页搜索分组的总开关与全局规则文本框即时生效（改完下一次搜索才变、`.log` 文件被规则隐藏、空规则＝不过滤、恢复默认写回那 7 条））；设置页用 `⌘,` 与齿轮打开后已在别区则切过去、否则当前区新增面板、再点只聚焦、`⌘W` 关闭后顺延、在设置页上按目录快捷键无反应、主题三档即时生效、重置后重启回到默认。
## 17. 里程碑

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| M0 骨架 | Tauri 窗口 + 侧边栏 + 单面板 + IPC | 已完成 |
| M1 浏览 | 工作区（切换/新建/持久化）、固定区与临时区、右切/下切/关标签、窗口工具栏、排序、过滤、视图切换、监听、快捷键 | 已完成 |
| M2 操作 | 复制/移动/重命名/新建/废纸篓、进度、冲突、取消 | 已完成 |
| 拖放 | 页内拖动（面板 / 目录行 / 侧栏标签 / 面包屑 / 废纸篓标签，`⌥` 复制）、自动滚动、从 Finder 拖入、拖出到 Finder（越界交给系统拖放会话） | 已完成 |
| 设置页 | 页面 `kind=settings`：`⌘,`/齿轮打开、主题、强调色、文件图标与风味、文件列表行间距 / 字号 / 字体、默认固定标签开关、隐藏文件、默认视图与排序、启动收起侧栏、冲突策略、数据位置与版本、重置、快捷键说明 | 已完成（0.1.2 起） |
| 面板区 | 标签与面板 1:1、工作区持多个面板区并只渲染当前区、`+` 新建面板区、关标签顺延链、侧栏顺序可拖动排序、只监听当前区 | 已完成（0.1.3） |
| 默认固定标签 | 「位置」并入固定区：快捷位置 / 挂载卷 / 废纸篓成为可开关的固定标签，卷随插拔增删 | 已完成 |
| 剪贴板与撤销 | 文件剪贴板 `⌘C`/`⌘X`/`⌘V`、剪切态、撤销栈（含废纸篓放回）、同目录粘贴保护、编辑菜单按焦点分派 | 已完成 |
| M3 检索与预览 | 目录递归搜索、简介抽屉（含目录大小遍历）已完成；Finder 标签、包处理（Quick Look 已用系统面板落地）待做 | 进行中 |
| M4 打磨 | 图标缩略图、多窗口、签名公证、性能（分栏缝拖拽已实现，空格预览与键位收敛同批落地） | 进行中 |

## 18. 风险与未决

- **窄面板信息密度**：同一面板区里多面板时单个面板只有约 1/2 宽度的一半，面板工具区会挤。对策：过滤框按容器宽度收窄到 72px 起、另外在面板菜单里留「过滤」入口，面包屑靠 max-width 截断；多面板下的可读性仍要实测（许多面板时列头会压掉「大小/种类」）。
- **`⌘D`/`⌘⇧D` 与系统快捷键冲突**：macOS 全局没有冲突，但其它应用的肌肉记忆可能误导；窗口工具栏的分栏按钮一直可见，作为兜底入口。
- **F5/F6 的目标不直观**：同一面板区里「另一个面板」不唯一，键盘仍按 `prevFocus` 走；右键菜单已提供「复制到 ▸ / 移动到 ▸」显式选目标，观察键盘是否也需要目标选择。
- **键盘功能键**：部分用户把 F1–F12 设成媒体键，`F5`/`F6` 会被系统吃掉；重命名主键位已回到 `↵`、打开是 `⌘↓`，`F2` 只作别名；右键菜单与窗口工具栏都提供同样的入口。
- **面板区持久化**：多个面板区的树结构写进 `state.json` 后，升级若改了节点字段需要迁移；启动校验失败时降级为单面板区，不做复杂迁移。
- **图标视图**：一次性渲染全部条目，超大目录会慢；需要时再补虚拟滚动。
- **拖出之后不再可控**：交给系统的那一拖只有「放没放下」可拿，落地位置与搬运方式（Finder 同卷移动、跨卷复制、目标应用只读）全在对方手里，因此不进撤销栈、也不核对结果；要可撤销只能在本应用内搬（页内拖动 / 剪贴板）。
- **越界信号的来源**：交接靠 WebKit 把越界坐标报上来、或 `documentElement` 的 `mouseleave`，两条都挂但都依赖 WebView 在按住鼠标时持续派发事件。拿不到就没交接，拖动退化成页内拖动（不报错、不丢文件），代价是拖出功能在那个环境下静默不可用。
- **`⌥` 只在越界前有效**：`NSDragOperation` 只有一个掩码，会话一开始就定死；越界后再按 `⌥` 不会改成本次会话的复制。原型与文档都按「先在窗口里按住 `⌥`」写。
- **多选拖影没有数量**：`DragItem::Files` 给每个条目同一套拖动框与图标，系统画出来是一摞完全重叠的图标，看起来只有一个；要角标得自己合成 PNG 底图。
- **简介盖住右侧面板**：抽屉是浮层，开着时它会盖住焦点面板右边那一条（含「大小」「种类」两列）。这是「不占布局」的代价：要长期看就收起，要对比条目就换选中而不是关抽屉。
- **目录大小可能很慢**：大目录（家目录、卷根）要遍历几十万条，抽屉里只有一条不定长进度条与「停止」；切选中会取消上一个任务，所以乱点不会堆任务，但连续点大目录仍会反复扫盘；缓存键是目录自身 mtime，只改内容不改目录时命中旧值。
- **拖动与实时刷新**：拖动中若 `fs:changed` 让列表重绘，源行的 45% 透明会丢（源路径在拖动开始时已固定，搬运本身不受影响）。要补就按路径在重绘后再加一遍 class，代价是每次刷新都扫一次拖动集合。
- **Quick Look 面板**：走 `qlmanage -p`，面板不属于本窗口、不跟着选中项走，也不能内嵌；再按空格或换目录会关掉它。要真正内嵌得换 `QLPreviewPanel` 并挂进响应链（见 §17 M3 剩余）。
- **重置后的会话**：重置只删文件并冻结保存，本次会话里的改动不会落盘；提示文案已写「重启生效」，但不能阻止用户继续操作。
- **编辑菜单按焦点分派**：`editing` 标记只由前端的 `focusin` / `focusout` 维护。新增输入控件若不走这条路径（比如直接用 `contenteditable` 之外的怪控件），输入框里的 `⌘V` 会变成「粘贴文件」。判断口径是 `activeElement` 的标签名与 `isContentEditable`，没有例外清单。
- **主题覆盖**：`html[data-theme]` 与 `prefers-color-scheme` 两套来源必须保持同一份变量清单，新增颜色变量时要三处齐改。
- **搜索态只读**：搜索结果的行身份是完整路径，而文件操作、文件剪贴板与拖放仍按「面板目录 + 名字」拼路径。v1 在搜索态把它们全部挡住（工具栏置灰 + 键盘与菜单入口同一条判断），要操作先 `Esc` 退出。真要支持，得让动作层接受条目自己的路径，而不是从面板目录拼。
- **搜索的剪枝边界**：全局规则是用户可改的文本（默认那 7 条只是默认值），总开关管它；`.bayignore` 独立生效且优先级低于全局规则（`Override` 之外的 `filter_entry` 先剪），所以 `.bayignore` 里写 `!node_modules` 救不回来——想搜依赖就关总开关、清空规则或点「显示这些目录」。规则按 gitignore 语义走「最后一条命中的赢」，目录规则不区分大小写；命中目录＝不进去（自身仍可命中），命中文件＝该文件不进结果。

## 修订记录

- 2026-11-28：简介落地——右侧抽屉卡片（`⌘I`，跟焦点面板的选中）、`measure_sizes` 流式目录大小与「路径 + 目录 mtime」缓存、`Entry.born_ms`。
- 2026-11-28：拖出到 Finder 落地——指针越出窗口即把这一拖交给系统拖放会话（`drag_out` + `drag::start_drag`），交出去之后不搬、不提示、不撤销，只按 `drag:end` 收摊重列。

- 2026-11-27：首版架构；同日改为 Arc 式工作区 + 侧边栏；再改为终端式方向分栏（右切 `⌘D` / 下切 `⌘⇧D`，布局树最多 4 个面板，侧栏无左右栏概念）。
- 2026-11-27：取消主面板概念（所有面板等同、以焦点面板切分）；面板上限改为可配置。
- 2026-11-27：关面板行为按标签类型区分 —— 固定标签只关面板保留标签，临时标签连标签一起关闭。
- 2026-11-27：对齐区域术语（导航区/固定区/临时区、工具区/面板/状态区），固定改为标签属性 `pinned`。
- 2026-11-28：位置区按 Finder 重排（快捷位置 + 卷 + 废纸篓）并加总开关与逐项开关，补 `places` 命令。
- 2026-11-27：M0–M2 落地：补 capabilities、去掉窗口尺寸持久化、分栏副本改为临时标签、文件操作全局串行、监听加 `IgnoreSelf`、IPC 与 state 结构按实现校准，M3/M4 标为未开始。
- 2026-11-28：标题栏改为 Overlay，交通灯落回导航区内；侧栏收起宽度改为 92px 以兜住灯位（0.1.1）。
- 2026-11-28：dev profile 关增量、只保留行号调试信息、依赖不带调试信息，一套 debug 产物从 1.7G 降到 1.3G。
- 2026-11-28：右侧改为两层 —— 窗口工具栏（统一快捷操作，作用于焦点面板）+ 面板工具区；面板改圆角卡片、焦点用强调色边框；动作表落 `ui/src/actions.ts`，复制路径 `⌘⇧C`（0.1.2）。
- 2026-11-28：新增独立设置页（页面 `kind=dir|settings`），`⌘,`/齿轮打开，`⋯` 设置菜单移除、单栏进面板菜单（0.1.2）。
- 2026-11-28：UI 打磨（P0/P1）：工具栏收敛成 5 个图标 + ⋯、分栏缝可拖且比例写进 `state.json`、空格预览、`↵` 改名与 `⌘↓` 打开、`⌘A`/`⇧↑↓`/`Home`-`End`/键入定位/`⌘F`、空目录空态、危险动作去强调色。
- 2026-11-28：新建面板区回到临时区末尾（标签样式的长按钮 + `⌘T`），底部条只留工作区色点与设置齿轮。
- 2026-11-28：目录搜索落地：过滤框 `⌘↵` 发起、面板内搜索态（名称 / 位置 / 修改日期 / 大小 + 底部「已跳过 N 个目录」）、`ignore` 遍历 + 目录名剪枝 + `.bayignore`、设置页搜索分组与 `skipSearchNoise`。
- 2026-11-28：搜索的剪枝改成设置页可编辑的全局过滤规则（gitignore 语法存 `state.json` 的 `searchIgnore`，内置 7 项成为默认值）；规则命中目录＝不进去、命中文件＝不进结果。设置页搜索分组随之改版（总开关 + 规则文本框 + 恢复默认）。
- 2026-11-28：侧栏两个标签区改用一条分割线分隔、去掉「固定 N / 临时 N」标题；固定区新增入口移除；引入面板区：标签与面板 1:1、工作区持 `groups` + `activeGroup`、末尾「新建面板区」新建面板区、关标签顺延链、侧栏顺序固定、只监听当前区；删掉 `⌘T`、面板上限、拖动合并（0.1.3）。
- 2026-11-28：窗口工具栏重做：文件 / 搬运 / 分栏 / 显示四组，搬运合并为带目标菜单的控件，显示方式改分段控件、隐藏文件改开关，设置页只留窗口级动作；复制路径与过滤留在 ⋯。
- 2026-11-28：右键菜单重做：动作表补菜单动作与两套文案，新增场景表 `ui/src/menu.ts` 与菜单引擎（子菜单/勾选/键盘/边缘翻转/滚动/aria）；不可用动作不再出现；新增「在新面板区中打开」「复制名称」「在终端中打开」与「复制到 ▸ 选面板」。
- 2026-11-28：文件图标可选开源主题：内置 / Material Icon Theme / Catppuccin Icons 三选一，Catppuccin 带四风味（跟随亮暗）；图标数据由脚本子集化生成，Catppuccin 复用 unflavored SVG + `data-ctp` 调色板。
- 2026-11-28：三处拖动改尺寸：补 `core:window:allow-start-dragging` 并把侧栏灯位条与窗口工具栏设为拖动区；侧栏右缘拖宽（200–420px）与列表三列拖宽（名称列吃剩余、最少 170px）写进 `state.json` 的 `sidebarWidth` / `colWidths`。
- 2026-11-28：设置里的「冲突处理」真正接进复制/移动；关窗与 `⌘Q` 在有文件操作时被拦下；卷与快捷位置随 `/Volumes` 变化重取。
- 2026-11-28：文件剪贴板（`⌘C`/`⌘X`/`⌘V`、剪切态）+ 撤销（`⌘Z`、废纸篓放回、栈深 20）；编辑菜单四项改为按焦点分派；同目录复制强制「保留两者」。
- 2026-11-28：拖放落地——页内拖动（面板 / 目录行 / 侧栏标签 / 面包屑 / 位置区 / 废纸篓，`⌥` 复制）+ 从 Finder 拖入（系统事件、固定复制）；落点解析是纯函数 `ui/src/drag.ts`。
- 2026-11-28：拖动时锁住整页文字选择；面板空白作为落点的目录在导航后跟着更新（原地导航不重建 DOM）。
- 2026-11-28：文件列表外观可调——行间距 24 / 28 / 34、字号 12 / 12.5 / 14、字体（启动时 `NSFontManager` 探测，可手输，没装回退系统栈），三个值写进 `state.json` 并落到 `:root` 的 `--row-h` / `--list-fs` / `--list-ff`；行间区分固定为偶数行交替底色。
- 2026-11-28：简介的目录大小改成点「计算」才算——打开抽屉与切换选中不再自动遍历，只撤掉在跑的任务。
- 2026-11-28：「位置」并入固定区——快捷位置 / 挂载卷 / 废纸篓变成默认固定标签（`origin` 记来源），设置里换成五个开关、删掉总开关，同步逻辑集中在一个纯函数里。
- 2026-11-28：设置页新增「强调色」：六个预设色点 + 原生取色器，一个色派生出选中底色与淡底（`--accent` / `--accent-sel` / `--accent-soft`），值存 `state.json` 的 `accent`。
- 2026-11-28：表头列宽改成面板自己的临时状态——不再写 `state.json` 的 `colWidths`，按 `pageId` 记在内存里、拖哪块只改那块；缝加宽到 14px 骑在列边界上并占满表头高，指针进表头三条缝先显形。
- 2026-11-28：窗口工具栏加复制路径（搬上栏）、「打开」组（终端 / 编辑器）与栏尾外观（主键切明暗 + 主题/明暗子菜单）；设置页新增「外部应用」，候选按 bundle id 探测、支持任意 `.app`；打开目录改走 `open -b`，右键菜单的终端入口跟随同一个默认应用；窄窗进紧凑档（ADR-0005）。
- 2026-11-28：侧栏标签支持拖动排序——固定区单条、临时区按面板区整组，跨区不拖；默认固定标签同步不再按规范顺序重排。
- 2026-11-28：行菜单加「打开方式 ▸」——候选来自 LaunchServices（默认应用置顶标「默认」，`displayNameAtPath` 取本地化名，32×32 离屏绘制后编码 PNG 并按 bundle id 缓存），子菜单现取（先显示加载态再原地替换），末尾「其他…」复用 `NSOpenPanel`；多选用同一应用打开整批。
