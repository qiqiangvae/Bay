# Bay（开间）技术架构

> 形态：Arc 式工作区与侧边栏 + 终端式方向分栏。左侧栏自上而下是导航区、一列标签（固定标签按固定先后占位、每枚后面跟着它所在面板区的其余标签，再往后是没有固定标签的面板区，末尾是「＋ 新建面板区」）、状态底栏；右侧自上而下是窗口工具栏（窗口级统一快捷操作）、面板区（一组面板卡片）、状态区，每块面板卡片顶部还有一条自己的面板工具区。
>
> 状态：M0–M2、设置页、面板区模型、UI 打磨、目录搜索、简介抽屉、文件剪贴板与撤销（含系统剪贴板互通）、拖放（页内 / 拖入 / 拖出）、Agent 面板与翻译、帮助 / 更新日志文档页、Finder「打开方式」已实现。M3 剩余（Finder 标签、包内容）与 M4 剩余（图标缩略图、多窗口）只有设计，未实现。
>
> 读法：§3 看结构与术语归属 → §4 看取舍与理由 → §8 是前后端契约 → §9 是逐条行为 → §12–§14 是并发、安全与性能口径。

## 1. 背景与定位

Finder 没有「标签页 + 分栏」的组合，跨目录搬运要反复开关窗口。Arc 给出的组织方式是：一个网页就是一个侧栏标签，空间（Space）打包整套上下文，主区域只呈现内容。终端（iTerm2 / VS Code）给出的操作方式是：`⌘D` 竖着切一刀、`⌘⇧D` 横着切一刀，分栏是一棵可以长出来的树。

Bay 把两者合起来：侧边栏里的每个条目都是一个**页面**，页面有八种——浏览目录的**目录页**、承载全局配置的**设置页**、把全部 Agent 会话摊开管理的**会话页**、和外部 Agent 对话的**Agent 页**、展示 Agent 产出的**结果页**、编辑文本文件的**编辑页**、渲染帮助与更新日志的**文档页**、拿不到目录时落地的**欢迎页**；一个页面就是一个**标签**，一个标签就是一个**面板**（1:1）。几个标签可以组成一个**标签组 = 一个面板区**，由一棵面板树排布；一个工作区可以有多个面板区，同一时刻只渲染当前面板区。一个工作区 = 打开着的页面 + 它们组成的面板区列表 + 配色。

交互原型（数据全部虚构，只验证交互形态，不是产品代码）：
- `docs/prototype/bay-ui-prototype.html`：工作区、侧栏、面板区、标签、列表的形态。
- `docs/prototype/bay-settings-page-prototype.html`：设置页的第一版。当前形态见 `docs/prototype/bay-settings-redesign-prototype.html`（四组索引、搜索结果页、页头改动标记与恢复本页、窄面板搜索回页头）；`docs/prototype/bay-settings-nav-prototype.html` 保留 ADR-0007 的七模块版本。
- `docs/prototype/bay-list-appearance-prototype.html`：文件列表外观（行间距 / 文字大小 / 字体下拉 + 行间区分对照）。
- `docs/prototype/bay-list-density-ultra-prototype.html`：行间距加第四档「极致紧凑」——20 / 24px 同一份数据并排对照，设置行四档分段控件。
- `docs/prototype/bay-tab-affordance-prototype.html`：侧栏标签行的三个收敛——固定区不再整区画 📌（现行做法：只有有组色的固定行画图钉，见 `bay-tabs-single-list-prototype.html`）、行右侧的同路径序号去掉、× 只在悬浮或选中时出现（不占位）；含选中强调条六档对照。选中的着重标识后来定为左缘满高组色边、整行底色升一档，对照见 `docs/prototype/bay-tab-focus-edge-prototype.html`。
- `docs/prototype/bay-place-tabs-prototype.html`：把「位置」并入固定标签——快捷位置 / 挂载卷 / 废纸篓变成默认固定标签，设置里换成分项开关（后来加了一枚「应用程序」）；原型可切「改造前 / 改造后」对照。
- `docs/prototype/bay-resize-prototype.html`：三处拖动改尺寸——窗口顶栏拖动区、侧栏右缘拖宽、列表表头三条列宽缝（14px 热区骑在列边界上、指针进表头就显形；含「显示拖动热区」开关）。
- `docs/prototype/bay-file-clipboard-prototype.html`：文件剪贴板与撤销——剪切态、跨面板粘贴、同目录粘贴、toast 上的「撤销」、菜单位置与边界。
- `docs/prototype/bay-drag-drop-prototype.html`：拖放——幽灵、可落点高亮、`⌥` 复制、废纸篓、同目录无操作、从 Finder 拖入。
- `docs/prototype/bay-drag-out-prototype.html`：拖出到 Finder——窗口内页内拖动、越出窗口换成系统拖影、拖回窗口即取消、`⌥` 复制的时机。
- `docs/prototype/bay-drag-motion-prototype.html`：拖动动效——侧栏标签（拿起、落点线滑格、松手 FLIP、取消飞回）、文件拖放（单选是 40px 真图标 + `⌥` 复制角标、废纸篓危险描边；多选才是文案胶囊）、拖出窗口的收尾、拖缝隙；可切动效 / 慢放 ×2.8 / 无动效对照与明暗。
- `docs/prototype/bay-marquee-select-prototype.html`：空白处框选——列表 / 磁贴两种视图里拉框，`⌘` 追加、`⇧` 从锚点扩展、边缘自动滚动、`Esc` 放弃；框是 accent 描边走一圈白微光，压在深青色选中行上也读得出来。
- `docs/prototype/bay-accent-color-prototype.html`：强调色自定义——设置 → 外观 → 强调色这一行（预设色点 + 原生取色器 + 当前 hex），可切亮暗与三种控件方案（预设＋取色器 / 只有预设 / 只有取色器），点色点整窗跟着变。
- `docs/prototype/bay-sidebar-rail-prototype.html`：侧栏收起之后的形态——现状 / 图标轨 / 图标轨 + 悬停预览三种对照，明暗两套，同一份虚构数据。
- `docs/prototype/bay-sidebar-toggle-prototype.html`：收起按钮的位置 / 图标 / 快捷键——现状（顶栏）与工作区行右侧对照，图标新旧两版，收起态贴右缘与图标列中线对照，明暗两套。
- `docs/prototype/bay-workspace-switch-prototype.html`：工作区优化——`Ctrl+1–9` 切工作区 / `⌘1–9` 切面板区、工作区配色子菜单带色点，底栏四枚窗口控件（主题 / ▾ / 收放 / 设置）之下的色点位置：靠左 / 中轴居中对照，可切 4 / 6 / 8 个工作区、侧栏 246 / 200、展开 / 收起、亮暗，并实时报「色点右缘到控件群左缘」的实测间距。
- `docs/prototype/bay-workspace-dots-marquee-prototype.html`：工作区色点上移——少（≤4）时并进工作区行、不占独立行，多时独占一行跑马灯，当前点强调、两侧按距离淡化；可切 3 / 6 / 16 个工作区、阈值 ≤3 / ≤4 / ≤6、侧栏 246 / 200、展开 / 收起与亮暗。
- `docs/prototype/bay-appearance-auto-icon-prototype.html`：工具栏外观主键的「跟随系统」态——图标三候选（对半圆 / 日+月 / 月牙+光线）在亮暗两种工具栏底色下的 16px 与放大对照；定为对半圆。
- `docs/prototype/bay-chrome-tune-prototype.html`：工具栏与状态栏的四处收口——悬停气泡 120ms（替掉系统 title）、撤掉栏尾 ⋯、主题快捷切换搬进侧栏右下角、工具栏与状态栏一起收起（侧栏按钮 + 设置开关）；含改前 / 改后对照与可点的收起态。
- `docs/prototype/bay-group-shortcut-hint-prototype.html`：每块面板区在侧栏里标出它的 `⌘N`（原型当时按两区各标一次；现行口径见 `bay-tabs-single-list-prototype.html`），样式同「新建面板区 ⌘T」；编号先按固定标签的先后排，固定标签没有的组再按面板区顺序顺延。「并列常显 / 悬浮让位」两种摆法、明暗两套；只有一块面板区与第 10 块以后不显示。
- `docs/prototype/bay-tabs-single-list-prototype.html`：侧栏标签并成一列——固定标签行留在原位不动，它所在面板区的其余标签贴到它下面；没有分割线、没有组块容器，组号每组只标一次，固定行带图钉标记。左窗是改造前的两区形态，右窗可点：开 / 关固定标签、切固定标记三档，明暗两套。
- `docs/prototype/bay-trash-permission-prototype.html`：废纸篓在 TCC「完全磁盘访问权限」未授权时的错误态——系统原文 / 只改文案 / 专属权限卡（重试 + 打开系统设置）三种对照，明暗两套；卡片的识别条件是废纸篓页的 `permissionDenied`。
- `docs/prototype/bay-icon-button-centering-prototype.html`：方块图标按钮（底栏四枚窗口控件、侧栏收起键、卡片菜单、面板返回 / 前进、面板菜单）里图标与悬停底色的对中——改前 / 改后（`padding: 0`）对照，明暗两套，实时报每枚按钮「图标中心 − 按钮中心」的实测偏移。
- `docs/prototype/bay-editor-syntax-prototype.html`：编辑页语法上色——JSON / YAML / TOML / ini·conf / properties 五类文件的 token 配色（三套皮肤 × 明暗，可切「上色 / 原样」并排对照），附 token → CSS 变量的对照表与三处口径差异（TOML 表头与布尔同色、ini 的值靠 tokenTable 补、`.jsonc` 不上色）。
- `docs/prototype/bay-refresh-prototype.html`：文件列表手动刷新——工具栏显示组、面板空白菜单与 `⌘R` 三个入口，目录页 / 搜索态 / Agent 标签 / 设置页四种场景，明暗两套；可右键出菜单、点回环按钮或按 `⌘R` 看刷新。
- `docs/prototype/bay-new-group-mode-prototype.html`：新建面板区装什么——五选一（从当前路径 / 主目录 / Agent / 欢迎页 / 自定义路径）、拿不到目录时落欢迎页、欢迎页的大路径输入框 + 快捷键 + 小贴士与「不与别的面板共存」；可切五种模式、明暗与窄面板。
- `docs/prototype/bay-app-icons-prototype.html`：包（`.app` 等）用系统真图标——列表 / 图标视图 / 搜索结果 / 简介四处、取不到时退回主题图标、两档尺寸与缓存口径；可切列表 / 图标视图、暗色与「取不到图标」对照。
- `docs/prototype/bay-card-acts-icon-prototype.html`：Agent 卡片底部动作条只留图标——四个 26×26 方块（主按钮保留强调色实底 / 四个等重两种），文案进 120ms 悬浮气泡（`data-tip`，`⌥ 点开新面板区` 放第二行），完成 / 失败 / 已停止 / 对话四种状态一致，每个按钮补 `aria-label`。
- `docs/prototype/bay-agent-sessions-prototype.html`：Agent 会话总览——按工作区分组，一行一条会话（状态、标题、agent 名、所在面板区第几块），点一行跳过去、行尾行内二次确认删除；含删除确认、空态、最小窗口与「需要登录」五种场景，明暗两套。
- `docs/prototype/bay-multi-agent-prototype.html`：一条 agent 命令一个进程——两块面板各绑一个 agent（一块在回复、一块空闲）、面板头换绑只影响这一块、同命令两块面板共用进程并排队、会话页那列跟着绑定走、登录只挡缺登录的那块；五个场景 + 明暗两套（配 ADR-0011）。
- `docs/prototype/bay-agent-tab-notice-prototype.html`：Agent 回完之后在它那枚侧栏标签上留提醒——点的位置三档（行尾 / 图标角标 / 名字后）× 颜色两档（强调色 / 组色）对照，五组色下未读 / 悬浮（× 与点并存）/ 当前三种状态，窄轨里压在图标块右上角、与「固定标签漂走了」那枚角标分占两个角；可点任一行看切回时清点，明暗两套。
- `docs/prototype/bay-doc-panel-prototype.html`：帮助与更新日志面板——两块共用一套静态 markdown 渲染与一个 `doc` 页（左索引 + 正文），同一段 HTML 在文档档（h2 15px）与卡片档（12.5px）并排对照；窄面板下索引自动收起，明暗两套。
- `docs/prototype/bay-editor-image-link-prototype.html`：编辑页里漏写 `!` 的图片链接——同一段源码改前（只剩一行蓝字）与改后（真图）对照、什么算图什么仍是链接的判据表、光标压住退源码与文件读不到的两种退路，明暗两套。
- `docs/prototype/bay-editor-polish-prototype.html`：编辑页补基础体验——预览 / 实时里的图片与任务清单、外部改动横幅（本地有无改动两种）、状态区的 `行:列` 与存盘态、设置里新增的正文字号与软折行、回车续列表与 Tab 缩进的前后对照；可切亮暗、字号与折行。
- `docs/prototype/bay-editor-save-prototype.html`：编辑页的保存方式——去掉 800ms 自动存盘，`⌘S`（焦点面板是编辑页时）与面板头那枚保存按钮存盘，按钮三种摆法（图标 / 文字 / 图标＋有改动才亮）与已保存·有改动·保存中·冲突·失败五态，附快捷键归属与「不按也存」的四处兜底；面板里可打字试。
- `docs/prototype/bay-rail-footer-prototype.html`：侧栏底栏收口——删掉外观下拉（主题只留点一下切明暗的主键；主题 / 明暗 / 文件图标改在设置 › 外观里选）、加一枚常驻帮助入口（会话与设置之间）、图标 14px → 17px 与窗口工具栏同尺寸；同屏复现「帮助面板右侧不铺满」（面板类名 `.doc` 撞上正文容器的 `max-width: 640`），改前 / 改后对照，明暗两套。
- `docs/prototype/bay-menubar-prototype.html`：系统菜单栏——`Bay` / `文件` / `编辑` / `显示` / `窗口` / `帮助` 六个菜单的下拉与勾选态、`Bay` 菜单里「检查更新…」「更新日志」两项的落点、文件与显示里依赖目录页的动作在别的页面上只提示一句；可点菜单栏展开、切明暗、点勾选项看状态回写。

## 2. 目标与非目标

**目标（v1）**

- 目录页：任何打开的目录都是侧栏里的一个条目，带 `pinned` 标记，保留自己的历史、选中、排序、视图模式。视图模式三档：**列表**（固定行高虚拟滚动）、**图标**（网格）、**分栏**（同一面板里横排路径的每一级，最右一栏是当前目录）。
- 标签与面板 1:1：一个标签就是一块面板；同一面板区里的标签按面板树先序相邻排布，多个面板区之间按区顺序切换。
- 方向分栏：`⌘D` 右侧分栏、`⌘⇧D` 下方分栏，只在**当前面板区**内部复制当前目录并接走焦点；面板数不设上限，同一面板区内按叶子数均分，切完之后可以拖动两块之间的缝改比例，比例随布局写进 `state.json`。
- 侧边栏一列：导航区（应用名、工作区、搜索按钮）、标签列表（固定标签按固定先后占住自己的位置，每枚后面跟着它所在面板区的其余标签；再往后是没有固定标签的面板区，按区顺序成段）、末尾「＋ 新建面板区」一行（和标签同高，右侧挂 `⌘T`）；它按设置里的模式装内容（从当前路径 / 主目录 / Agent / 欢迎页 / 自定义路径），任何页面上都能新建，拿不到目录时落欢迎页。列表不写分区名、不画分割线。
- 右侧：一条窗口工具栏（窗口级统一快捷操作，作用于焦点面板与其选中项；五组：文件 → 搬运 → 分栏 → 打开 → 显示，显示组末尾是简介 ⓘ；窗口级控件不占这条栏）+ 每面板一条面板工具区（返回/前进/面包屑/过滤/撑满/关闭/面板菜单）+ 窗口底部一条 22px 状态区。工具栏与状态区可以一起收起来（侧栏右下角那枚按钮 / 设置页「外观」里的开关），收起后只剩侧栏与面板区。
- 工作区：`Ctrl+1`–`Ctrl+9` 或顶部的色点切换，各自保留页面集合、面板区列表与配色；色点少（≤4 个）时并进工作区行、不占行，多于 4 个才在工作区行下面独占一行跑马灯（当前点强调、两侧淡化、溢出横向滚）。`⌘1`–`⌘9` 按侧栏从上往下的组号切换当前工作区的面板区。
- macOS 菜单栏：`Bay` / `文件` / `编辑` / `显示` / `窗口` / `帮助`。`编辑` 那几项是 WKWebView 文本编辑必需的键位，按焦点在系统动作与文件动作之间分流；`文件` 与 `显示` 只把界面里已有的动作搬成第二个入口，不注册加速键（⌘R、⌘⇧N 这类在编辑页里要留给正文，快捷键仍由界面统一处理），`显示` 的列表·图标·分栏、排序键与方向、显示隐藏文件、暗色共五处勾选由界面状态推回原生菜单，焦点不在目录页时点了只提示一句。`Bay` 菜单补「检查更新…」（开设置 › 数据与关于并查一次）与「更新日志」（应用内开文档页，没查过 Release 说明时先查一次再渲染），`帮助` 菜单里是「帮助与快捷键」。
- 设置页：作为标签打开（`⌘,` 或侧栏底部齿轮）并独占一块面板区。索引分四组九项：显示（外观 / 文件列表）、行为（侧栏与标签 / 搜索 / 编辑器）、能力（Agent / 翻译与结果）、系统（应用与操作 / 数据与关于）；右侧只放当前模块。外观（窗口开关 / 主题、玻璃档位、明暗、强调色、图标配色 × 应用图标、文件图标与 Catppuccin 风味）、文件列表（行间距 / 文字大小 / 字体 / 隐藏文件 / 新目录页默认视图与排序）、侧栏与标签（启动收起侧栏 / 固定标签路径 / 新建面板区模式与自定义路径 / 默认固定标签开关）、搜索（过滤规则与 `.bayignore`）、Agent（本机探测、四个内置项 + 自定义、环境说明折叠）、翻译与结果（总开关 / 目标语言菜单 / 常用语言 / 翻译规则 / 每轮消息样例 / 结果面板 / 缓存）、编辑器（Markdown 默认形态 / 双击直接编辑类型族与通配 / 扩展名折叠）、应用与操作（默认终端 / 编辑器 / 访达 / 冲突处理）、数据与关于（数据位置 / 版本 / 重置 / 帮助与快捷键）。搜索框在索引顶部，窄面板回页头，输入后换成跨模块结果页；页头显示改动数并可恢复本页。每个工作区至多一个。
- 文件操作（复制、移动、重命名、新建、删除到废纸篓）可取消、有进度、冲突可决策；跨目录搬运有四条入口：`F5`/`F6`、文件剪贴板（`⌘C` / `⌘X` / `⌘V`）、右键菜单、**拖放**（页内拖 + 从 Finder 拖入 + 拖出到 Finder），上一步操作可以 `⌘Z` 撤销。
- 剪贴板与系统互通：`⌘C` / `⌘X` 同时把文件 URL 写进系统剪贴板（Finder 与其它应用能粘贴），外部复制的文件也能 `⌘V` 进来（一律按复制）；内部那份额外带剪切语义。
- 简介：`⌘I` 或工具栏显示组的「ⓘ」召出右侧抽屉，跟着焦点面板的选中走——单文件 / 单文件夹（大小点「计算」才遍历，可停）/ 多选合计 / 空选中看当前目录；浮层不占布局，`Esc` 收起。
- 目录搜索：在焦点面板里按名字递归找子目录，过滤框 `⌘↵` 发起；搜索占据面板、`Esc` 退出；默认跳过依赖与构建目录，结果底部说清跳了哪些并可一键「显示这些目录」；被搜索目录里的 `.bayignore` 追加规则。
- 目录变化实时反映；macOS 观感（毛玻璃、系统强调色、暗色模式）。
- **Agent 与翻译**：Agent 页连一个外部 ACP 客户端（每块面板绑自己的启动命令，`sh -c` 起起来），一轮一问一答、流式回包；**同一条命令的面板共用一个进程**，不同命令各起各的，所以两块面板可以各用一个 agent 同时干活。模型与推理强度这类会话配置项由 Agent 在 `session/new` 里报上来，改值走 `session/set_config_option`，按进程各记一份。翻译是它的第一个用例：把选中的文件交给 Agent 生成译文，译文落在**结果页**，可以是单栏译文，也可以是「原文 / 译文」逐段对照。设置里可以关掉翻译入口、改目标语言与快捷语言、选对照面板开在哪。对话卡里的工具调用一行一条，两条以上先收进**工具筐**（`N 次工具调用` + 种类分布，点开才是那些行），免得一长串调用把正文挤没。

**非目标（v1）**

- 不做 Arc 的自动归档、标签推荐、工作区智能排序。
- 不做多窗口、工作区级 profile、云同步。
- 不做全盘内容索引（v2 接 Spotlight）。
- 不做同一条命令上的并行轮次：一条命令一个进程、一个进程一次一轮（第二块面板排队）；不同命令天然并行。也不把 Agent 的输出落盘。

**MVP 切片**：M0 骨架 + M1 浏览 + M2 文件操作。M3 剩余（Finder 标签、包内容）与 M4 剩余（图标缩略图、多窗口）按 §17 保留为后续里程碑，代码里没有占位实现。预览与分栏缝拖拽按「调用系统能力、不自己造」的方式先落地。

## 3. 产品结构

```
工作区（Workspace）
├── pages[]      页面：kind = dir（目录页）| settings（设置页）| sessions（会话页）| agent（Agent 页）| result（结果页）| editor（编辑页）| doc（文档页）
├── groups[]     面板区：每个是一棵面板树 pane(页面) | split(方向, 比例, 左/上, 右/下)
├── activeGroup  当前渲染的面板区（groups 下标）
├── focused      当前接收键盘与侧栏操作的面板（page id，必须在当前面板区里）
├── prevFocus    上一个焦点面板（F5/F6 的默认目标，同样在当前面板区里）
└── color        工作区配色
```

**概念映射**

| Arc / 终端 | Bay |
| --- | --- |
| 网页标签 | 页面：目录页（打开着的目录）、设置页、会话页（所有 Agent 会话的总览）、Agent 页（对话）、结果页（Agent 产出）、编辑页（一个文本文件）、文档页（帮助 / 更新日志） |
| 标签组 | 面板区：一组标签组成的一棵面板树 |
| 设置 / 偏好设置 | 设置页（`kind=settings`，侧栏里的一个标签） |
| 会话总览 | 会话页（`kind=sessions`，把每一块 Agent 面板列成一行，并独占一块面板区） |
| Space | 工作区 |
| Pinned tabs | 固定标签（`pinned=true` + 固定路径 / 固定名称，按固定先后占位） |
| 未固定的标签 | 临时标签（贴在所在面板区的锚行下面，或整段排在固定标签之后） |
| `⌘D` / `⌘⇧D` 分屏 | 当前面板区内的右侧 / 下方分栏（复制当前页） |
| Split View 的一块 | 面板 |
| 内嵌 AI 助手 | Agent 页（一个外部 ACP 客户端进程，一次一轮） |
| Typora / Obsidian 的单面板编辑 | 编辑页：Markdown 三态（编辑 / 预览 / 实时），底层始终是纯文本 |

**左侧栏结构（自上而下）**

```
┌ 左侧栏 ──────────────────┐
│ 导航区                    │
│   ● ● ●  Bay             │  系统交通灯 + 应用名
│ ● ● Aurora        ⌄ ☰    │  工作区行：少工作区时色点并在这里（名字左侧，点击切换）；工作区名菜单（重命名 / 复制 / 新建 / 配色 / 删除）+ 收起侧栏 ⌘S
│ ● ● ● ● ●                │  多于 4 个工作区：色点另起一行跑马灯（当前点强调、两侧淡化，溢出横向滚）
│   ⌕ 搜索            ⇧⇧    │
│                           │
│   ☁ iCloud 云盘           │  固定标签按固定先后占住自己的位置；关着的行不上色、没有 ×
│   ⌂ 主目录      📌   × ⌘1 │  开着的固定行原地加组色，行尾标它所在组的 ⌘N；× 只在悬浮 / 选中时出现
│     ui              ×     │  它那个面板区的其它标签贴在锚行下面（不带组号、不带固定标记）
│   ▦ 应用程序              │  默认固定标签（/Applications）；关着的标签点它原地重开一个面板区
│   🌐 网络                 │
│   💽 Macintosh HD         │  卷：每个已挂载的卷一枚标签
│   🗑 废纸篓               │
│   Pictures        × ⌘2    │  没有固定标签的面板区，按区顺序成段排在固定标签之后
│   ⚙ 设置             ×    │  设置页（齿轮图标）
│   ＋ 新建面板区           │  按设置装一块面板：当前路径 / 主目录 / Agent / 欢迎页 / 自定义路径
│                           │
│                ◐ ▤ ◻ ? ⚙  │  窗口控件：外观主键 / 收放上下栏 / 会话 / 帮助 / 设置
└───────────────────────────┘
```

**左侧栏收起（窄轨）**：宽度 80px——三枚交通灯右缘到 72px，仍收得进窗内；收起不是把侧栏留成空条：

- 固定标签一枚一枚 36px 方形图标；锚行带着同组标签时套一块组色底（一块只有一个图标就不额外套壳）。没有固定标签的面板区排在其后、同样按区成块，轨尾一枚 `＋` 新建面板区；与展开态同一份顺序，没有分割线。
- 收起 / 展开是同一枚按钮：挂在「工作区」那一行右侧，收起后这一行只剩它、站到图标列的中线上，图标水平镜像（折角从朝左翻成朝右），位置不跟着跳；`title` / `aria-label` 跟着写「收起侧栏 ⌘S」/「展开侧栏 ⌘S」。
- 在面板区里的标签带组色底；选中那一枚整块吃满组色、图标反白——展开态那点淡底在只有图标的尺度上看不出来。
- 悬浮 180ms 出右侧文字气泡：名字 + 路径；固定的标签漂走了写成「固定路径 → 现在」，图标右下再点一粒组色点。图标是 `<button>`，`aria-label` 与气泡同文案。
- 工作区色点：≤4 个时并进工作区行、名字左侧（放不下时这一排横向滚），>4 个时才在工作区行下面独占一行跑马灯——当前点是「小球 + 1px 同色细环」，两侧按距离淡化（差 1 个 42%、2 个 26%、3 个以上 16%），溢出横向滚动、切换后当前点滚到中间，两端 10px 渐隐；只剩一个工作区时不画。窄轨里不画色点（用 `Ctrl+1–9` 切）。
- 悬停预览：指针停在图标区 320ms，侧栏以浮层展成保存的宽度盖住内容，移开 / 点击 / `Esc` 收回；浮层里不放收起 / 展开按钮，常驻展开仍是工作区行那枚按钮 / `⌘S`。只认图标区——指到交通灯与那枚按钮上不展开；拖着标签排序时不展开。**浮层不重排右侧**：侧栏不退出文档流，宽度加到 `--sb-w` 的同时 `margin-right` 反向缩掉同样多，流里始终占 `--rail-w`（80px），两个值一起过渡，所以浮层开合时面板区的 x / 宽度一帧都不变，只是被盖住。
- 收起态里的标签能点开、能右键（标签菜单同展开态）；拖动排序仍在展开态与悬浮预览里做——轨上没有 `.tabzone`，拖动不启动。收起态下「重命名」会先把侧栏展开，行内输入才看得见。

**右侧结构**：窗口工具栏（窗口级，内容区顶部）→ 当前面板区的面板（每块是圆角卡片，卡片顶部是它自己的面板工具区）→ 状态区（窗口底部 22px）。

**术语**：见 `GLOSSARY.md`——页面 / 标签 / 目录页 / 设置页 / 会话页 / Agent 页 / 结果页 / 编辑页 / 文档页 / 欢迎页 / 新建面板区 / 翻译 / 面板 / 面板区 / 固定标签 / 固定路径 / 固定名称 / 默认固定标签 / 窗口工具栏 / 面板工具区 / 面板菜单 / 动作表 / 场景表 / 状态区。本文只用这些词，不再重复定义；词义有分歧时以 `GLOSSARY.md` 为准。

**规则**

- 所有面板地位相同：任意一个面板都能点中、切分、关闭，切分以焦点面板为基准，且只作用于当前面板区。
- **默认单面板区单面板**。`⌘D` 右切、`⌘⇧D` 下切，都**复制当前页**：同路径、同历史位置、同样的视图与排序，但副本是**临时标签**（关标签时一起消失，侧栏不会每切一次就多一条固定标签）。原页与其它面板区完全不动；新面板接走焦点；面板数不设上限，同一面板区按叶子数均分（切完可以拖缝改比例）。
- **侧栏末尾的「＋ 新建面板区」行**（和标签同高同圆角，带快捷键 `⌘T`，永远排在列表最后）新建一个面板区：里面只有一块面板，插在当前面板区之后并切过去，不在当前面板区里加分栏。装什么由设置里的模式决定——从当前路径（复制焦点页的临时标签）/ 主目录 / Agent / 欢迎页 / 自定义路径；焦点不在目录页、自定义路径为空或不可用时落**欢迎页**，所以任何页面上都能新建，不再有「先在目录标签里」的校验。新建 / 复制 / 删除工作区在工作区名菜单里。
- **固定标签**（`pinned=true`）按固定先后占住自己的行，不因为开 / 关而挪位：关着时整行不上色、没有 ×，点它原地加组色并重开一个只有它的面板区；开着时底色是所属面板区的浅色，行尾标它所在组的 `⌘N`。行名是固定名称（默认标签缺省取位置 / 卷的系统显示名，其余取固定路径末段），不跟着导航漂。它所在面板区的其余标签贴在它下面（这一行是锚行），所以一个组只出现在一段里；行里混着同组临时标签时，锚行靠那枚图钉标记区分——关掉时它回原位、临时行直接删。关标签只把它从面板区移出，并把页面复位到固定路径（历史清成一项、目录缓存清掉），行留在原位。要它彻底消失只能「取消固定」；已关闭的固定标签取消固定后直接从侧栏移除。侧栏第二块只在「在面板区里且当前路径 ≠ 固定路径」时出现，显示缩写后的当前路径。
- **临时标签**跟着它所在的面板区显示：组里有固定标签就贴在锚行下面，没有就整段排在固定标签之后。关标签时连页面一起关闭（面板是它的唯一入口）。
- **面板区组号**：`groupOrder()` 按侧栏从上往下的阅读顺序给组编号——先扫固定标签的先后，每枚固定标签所在的组第一次出现时依次拿 `⌘1`、`⌘2`…；固定标签里没有的组再按 `groups` 顺序接着顺延。每组只在它第一次出现的那一行标一次（有固定标签的组标在锚行，没有的标在组首行；`kbd` 样式同「新建面板区 ⌘T」，× 出现时排在它左边），不再两处各标一次。`⌘1`–`⌘9` 快捷键按同一顺序切面板区，按出来的号和侧栏读到的号一致。只在面板区多于一块、且组号顺序在 1–9 时显示。
- **点击侧栏标签**：在某个面板区里 → 切到那个面板区并聚焦它那块面板（不搬内容、不新建）；已关闭的固定标签 → 新建一个只有它的面板区。
- **侧栏顺序**：一列里两种拖动单位——固定标签段拖任意一行都是拖整枚固定标签（`pages` 里固定标签的先后，锚行连同它下面那串同组标签一起走；关着的固定标签也能拖）；没有固定标签的面板区拖任意一行就是拖整组（`groups` 的顺序，落点只在组与组之间，组内行序仍按面板树先序）。两段之间不互拖——固定 / 临时身份走右键菜单，拖动只改顺序；拖动不切面板区，松手后紧跟的那次点击也不再当点击。默认固定标签同样参与排序：同步只补缺、删多余，新补的那枚接在最后一个默认标签之后（还没有默认标签时排到固定标签末尾），不按规范顺序重排。每个面板区有自己的颜色，同区标签共用一层浅色底，选中的标签底色升一档同组色、左缘一条满高并随圆角弯的组色边（2.5px，行内图标也跟着组色）；标签行右侧不画同路径序号 / 条数这类计数（组首行的 `⌘N` 组号除外），× 只在悬浮该行或该行是选中标签时出现，平时不画也不占位；切换面板区只换渲染内容与选中行，标签先后顺序不变。
- 复制/移动需要两个面板：单面板时 `F5`/`F6` 提示先分栏；键盘按当前面板区里的 `prevFocus` 走，右键菜单列出所有能接收的面板（同目录排除、同路径只留一条），只有一个目标时折成「复制到「目录名」」一步。
- **设置页**：`⌘,` 或侧栏底部齿轮打开。已经打开（任一面板区）就切到它并聚焦；否则新建一个只装它的**面板区**、插在当前面板区之后并切过去——它永远独占一块面板区，不和目录并排。每个工作区至多一个，`⌘D`/`⌘⇧D` 拒绝复制它。焦点在设置页时目录类操作与快捷键全部失效，状态区显示 `⚙ 设置` 而不是路径与容量。页内左侧是四组索引，换模块只换内容，既不新建页面也不改面板区；搜索框在索引顶部，窄面板回页头，输入后内容区换成跨模块结果页（结果按组带路径、控件就地可改，`Esc` 回模块）。页头的「N 项已改动 · 恢复本页」只重置本模块的偏好；写系统状态的访达默认应用不在恢复范围。索引窄于 680px 收成 52px 图标轨，内容列窄于 440px 行改上下排（ADR-0010）。
- **会话页**（`kind=sessions`）：`⌘⇧A`、侧栏底部「会话」按钮或 Agent 面板菜单打开；和设置页同一条路——每个工作区至多一个、永远独占一块面板区、`⌘D`/`⌘⇧D` 拒绝复制。按工作区分组，一行就是一块 Agent 面板：状态点与状态词（回复中 / 连接中 / 空闲 / 休眠）、标题（第一条用户消息的前 16 字，没写过就是「新会话」）、位置（面板区 N · 第几块，色点取那块面板区的组色），焦点那块标「当前」。**点一行**＝切到它所在的工作区与面板区、焦点直接落在那块 Agent 面板上；**行尾垃圾桶**＝就地二次确认后关掉那块面板，对话存档一起删、不能撤销，正在跑的那一轮先停掉。每行状态左边一列是 agent 名：读**这块面板绑定的启动命令**（`Page.agent`，没绑定就用设置里那条默认值），也就是接下来会跑这条会话的那个；换过 agent 之后旧会话在那边接不回来、重建成新会话，这一列跟着变。存档索引里另有一份 `agent`（这条会话当初是谁建的），只用于判断重启后能不能 `session/load`，不上列表。行状态（回复中 / 连接中 / 空闲 / 休眠）也按这一行那条命令取：同一命令的面板共享一个进程，不同命令各报各的；「需要登录」落在缺登录的那一行上，不再整窗挂一枚。页头给会话条数，「新会话」新开一块 Agent 面板并跟过去。它不新增任何会话数据：列表每一行都是 `pages` 里的一个 `agent` 页，状态与标题从运行期读。这一页露出来时会把所有 Agent 面板的对话存档都读一次（平时只读眼前那几块的）。
- **编辑页**（`kind=editor`）：行右键「用 Bay 编辑」或 `⌘↵` 打开，只认单选且属于文本类（扩展名白名单，真正的编码判定在 Rust 侧）。当前面板区里已经有一块编辑页就换它里面的文件，没有才在右侧分一块——一个面板区最多一块，否则开几个文件就铺满一屏。它没有历史与选中，不参与任何文件操作；只有 Markdown 有三态（编辑 / 预览 / 实时），打开时落在哪一态由设置页「编辑器」的默认值决定，面板里切换只影响那块面板。正文显式存盘：面板头的「保存」或 `⌘S`（焦点面板是编辑页时）写一次，换形态 / 切标签 / 关面板再各兜底补一次。写盘冲突停在面板顶部那条提示上，不弹窗、不替你选一边。
- **欢迎页**（`kind=welcome`）：没有路径、历史与文件操作，是「新建面板区拿不到目录」时的落地页。一块面板里从上到下是 Bay 标记、标题、一个大的路径输入框（`~` 可展开，`↵` 提交，错误只写输入框下面那一行、不重建面板）、八条高频快捷键（「全部 ›」打开帮助面板）与三条小贴士。路径合法且是目录时 `replacePage` 把这块面板换成该目录的目录页（布局原位不动）；输入框常驻焦点，所以额外放行 `⌘T` / `⌘W`（不放行的话页面上的说明就是摆设）。它只是页面内容（能粘贴一整条路径），不是窗口入口——找路径 / 文件 / 设置 / 命令一律走 `⇧⇧` 那个浮层。它不与别的面板共存（见 §9.7「欢迎页独居」），可关标签、可复制工作区，读回是一个空壳页。
- **文档页**（`kind=doc`）：帮助与更新日志，`Page.doc` 区分是哪一份。它和设置页同一条路——每份至多一块、永远独占一块面板区、`⌘D`/`⌘⇧D` 拒绝复制；入口是面板菜单与 `⇧⇧` 命令里的「帮助与快捷键」「更新日志」，设置页「数据与关于」那行、欢迎页「全部 ›」与 macOS 菜单栏（`帮助 › 帮助与快捷键`、`Bay › 更新日志`）也开它。正文走 `md.ts` 的静态渲染（卡片与结果面板用的是同一份），面板骨架复用设置页的头 / 索引 / 正文三段，只有排版另给一档（`.doc`：h2 15px，卡片档压到 12.5px）。索引由渲染出来的 h2 生成，窄于 520px 时整块收掉。帮助的正文是构建期 `?raw` 引进来的 `ui/src/docs/help.md`——离线可用、跟着版本走，快捷键也只剩这一份；更新日志的正文是 GitHub Release 的 `body`（本来就在查更新的响应里），从菜单栏点进来时若手头还没有说明就先查一次，查到就重画那一块；查不到时给「检查更新」与浏览器两个出口，不在本地留一份会过期的副本。
- 「单栏」在面板菜单里（目录面板与设置面板都有），只收敛当前面板区，窗口工具栏不放这一项。
- 「单栏」在面板菜单里（目录面板与设置面板都有），只收敛当前面板区，窗口工具栏不放这一项。它和「撑满」不是一回事：单栏会真的收掉其它面板，撑满只是暂时不画；所以撑满着的时候这一项不列。
- **剪贴板与撤销**：`⌘C` / `⌘X` 收焦点面板的选中项，`⌘V` 粘到焦点面板的当前目录；`⌘C` / `⌘X` 同时写进系统剪贴板，外部复制的文件也能 `⌘V` 进来（按复制处理）；`⌘Z` 撤销上一步文件操作。剪贴板与撤销栈都不持久化，窗口工具栏不参与（保持五组结构），入口在行菜单、面板空白菜单与快捷键。
- **简介**：`⌘I` 召出右侧抽屉卡片（工具栏显示组的「ⓘ」、面板菜单、行右键同源），跟着焦点面板的选中走；浮在面板区之上、不挤占宽度，`Esc` / × / 再按一次 `⌘I` 收起，开合不进 `state.json`。
- **拖放**：按住行 / 瓦片移动超过 4px 开始拖，默认移动、按住 `⌥` 复制；落点是另一块面板的空白、任何面板里的目录行、打开着的侧栏标签、面包屑某一段、废纸篓标签（固定按「移到废纸篓」处理）。同目录、自身子树、源面板的空白都不是落点。一次拖动是一个 `fs_op` 批次，所以同样有进度、可取消、可 `⌘Z`。从 Finder 拖入走系统事件，永远是复制；反过来把条目拖出窗口，这一拖就交给系统拖放会话，之后由 Finder 决定落地方式。
- **框选**：在列表 / 图标的空白处按下拖动，划过的条目即选中；`⌘` 起框并进已选中的，`⇧` 从锚点按顺序扩到框到的最远一条，拖到上下缘自动滚动，`Esc` 还原成按下前的样子。按在条目上仍是拖文件，按在表头上仍是排序，分栏视图不参与；目录填满一屏时没有空白可起框，这时用 `⇧` 点 / `⌘A`（同 Finder）。

## 4. 技术决策

| 决策点 | 结论 | 理由 |
| --- | --- | --- |
| 桌面框架 | Tauri 2（Rust 主进程 + WKWebView），`macosPrivateApi` 打开透明窗口与窗口效果 | 要 macOS 原生质感（毛玻璃、系统控件）又要 Rust 的逻辑。egui/iced 复刻系统材质的成本高于收益；纯 AppKit（objc2）迭代太慢。 |
| 窗口观感 | `titleBarStyle: Overlay` + `hiddenTitle` + `transparent`；窗口材质只给液态玻璃（`setWindowEffect` 下发布液态玻璃 + 侧栏回退），原生与 Islands 调 `clearEffects` 清空；侧栏在导航区顶部留 74px 灯位给系统交通灯，三套主题的窗口内容都完全不透明 | Overlay 让 webview 铺满整窗，交通灯落在导航区内部（与原型一致）。材质是给「透出的桌面」用的：透明窗口上任何带 alpha 的区域都要系统另开离屏合成，而原生与 Islands 的内容本就不透桌面，那层模糊一点都看不见，却实打实占着 GPU 表面（ADR-0012）。滚动正文只是普通绘制，不跟着背景噪点抖。 |
| 前端 | Vite + TypeScript，无框架，手写渲染 + 固定行高虚拟滚动（列表视图） | 界面是侧栏 + 1–N 个列表 + 对话框；行高按设置取 20 / 24 / 28 / 34px 之一（默认 28px），只渲染可见窗口内的几十行，比框架 diff 更可控。 |
| 导航模型 | 侧边栏承载全部导航；右侧固定为「窗口工具栏 → 面板区 → 状态区」 | Arc 的直接映射；面板不重复放标签栏，标签只在侧栏。 |
| 快捷操作归属 | 窗口级动作放一条窗口工具栏（只占内容区，交通灯仍在侧栏），面板级只留浏览控制 | 统一入口，位置不随面板数和布局漂移；单个面板的快捷动作本来就少，复制到每一格只是噪声。参照 QSpace 的两层结构，但不引入它的窗口级标签栏（标签在侧栏）。 |
| 工具栏分组 | 按操作对象分五组：文件 → 搬运 → 分栏 → 打开 → 显示。搬运是一个带目标菜单的控件，显示组是刷新按钮 + 列表·图标·分栏三段控件 + 排序菜单 + 显示隐藏文件与简介两个开关。分组只按「作用于什么」：文件列表类动作（刷新、视图、排序、隐藏文件、简介）只在目录页出现，非目录页只留上下文标签。窗口级控件（主题快捷、收放上下栏、会话、帮助、设置）不在这条栏上，统一在侧栏右下角 | 从「对文件做什么」到「在哪打开」再到「怎么看」有一条稳定顺序；跨栏搬运是本应用的核心动作，不该藏在菜单里；状态型动作需要可见状态（ADR-0003、ADR-0005、ADR-0008）。 |
| 外部应用 | 终端/编辑器的选择放设置页「外部应用」；候选按 bundle id 用 LaunchServices 探测，末尾「选择其他应用…」走 `NSOpenPanel` 挑任意 `.app`；打开统一 `open -b <bundle id> <目录>` | 选择是低频偏好，放工具栏要多两个下拉、860 最小窗宽会裁按钮；只记 bundle id 就能覆盖冷门应用，也不用维护应用路径（ADR-0005）。 |
| 从 Finder 打开 | `Info.plist` 声明 `public.folder` / `public.directory`，`rank: Alternate`（只进「打开方式」、不抢默认）；系统送的路径走 `RunEvent::Opened`，命令行走 argv；冷启动时 `openURLs` 比 `setup` 还早到、前端更没起来，先排进进程内队列等它取；一个路径一块新面板区 | 这是 macOS 唯一给的入口：Finder 里双击文件夹由 Finder 自己处理，第三方只能改「打开方式」这一层。Alternate 让 Bay 出现在菜单里而不改变默认打开者；复用目录行右键「在新面板区中打开」的落点，不新增界面概念。 |
| 侧栏收起形态 | 80px 图标轨：组色方块 + 120ms 悬浮气泡 + 320ms 悬停浮层预览；轨上没有行文字，收起 / 展开按钮只有工作区行那一枚 | 收起是为了让出宽度，但光秃的窄轨既不能切标签、也看不出当前在哪；图标轨把「在哪、哪个面板区」留在原位。悬停预览顶掉「为了点一下标签来回开关侧栏」的两步——浮层不重排内容（连宽度都不让给面板区）所以不闪，320ms 慢于气泡的 120ms：先认名字，再决定要不要展开。按钮不单独在轨上再开一个位置，是为了收起时它还在原来那一行：手不用重新找。 |
| 动作与菜单 | `actions.ts` 一张动作表定义 id / 两套文案（工具栏写清对象，菜单更短并可带数量）/ 快捷键 / 图标 / 勾选 / 可用性 / 工具栏分组；`menu.ts` 是场景表（行、面板空白、标签、工作区名），只列动作顺序与子菜单；`menus.ts` 只管渲染、键盘与定位（子菜单可以现取：`lazy` 先给一行加载态，拿到后原地替换，不闪整块菜单） | 一个动作只写一次，不可用的动作在场景阶段就消失（菜单里没有灰项，工具栏因为位置固定才保留禁用态）。场景表不碰 DOM，可以单测。执行集中在 `main.ts` 的 `runMenu` / `runAction`：动作实现要摸状态与 IPC，塞进表里只会引入循环依赖。 |
| 分栏模型 | 二叉树布局，节点是「面板」或「横向/纵向切分」；工作区持有多个面板区（`groups[]`），同一时刻只渲染当前面板区 | 与终端一致：右切、下切可以继续嵌套，才能表达「主目录 + 右侧对照 + 下方目标」这类真实搬文件布局。把「一次可见的一组分栏」抽成面板区，切换面板区就是整块换内容，标签与面板保持 1:1。面板数不设上限，切分与关面板时按叶子数均分；比例可以拖缝改，写回 `state.json`。 |
| 页面模型 | 页面拥有全部浏览状态与 `pinned` 标记，面板区只引用页面 id | 分栏只是改树；固定是标签属性，和「书签表」不是一个概念。 |
| 页面形态 | `Page.kind` 有七种：`dir` / `settings` / `sessions` / `agent` / `translation` / `editor` / `welcome`，非目录页复用侧栏、面板树、焦点、`⌘W`、持久化；设置页与会话页额外有「独占一个面板区」这条 | 与「设置、Agent 也是独立标签」一致；另立概念会让面板树叶子出现多种类型（ADR-0002）。代价是遍历页面的代码要按 kind 分岔，收敛在 `isDirPage` 一处谓词上；欢迎页只是空白入口，与别的面板共存反而没有意义（见 §9「欢迎页」）。 |
| 窗口拖动 | 顶栏两条（侧栏灯位条、内容区工具栏）挂 `data-tauri-drag-region="deep"`，capability 补 `core:window:allow-start-dragging` | Overlay 标题栏下 webview 铺满整窗，Tauri 注入的 drag 脚本已经处理拖动与双击缩放；`core:window:default` 不含 `start_dragging`，不显式授权就完全拖不动。按钮等可点元素由脚本自己排除，不用另写拖动逻辑。 |
| 拖出来的尺寸 | 侧栏宽度存一个 px 值（`sidebarWidth`），运行时写到 `:root` 的 CSS 变量；列表三列宽不落 `state.json`，按 `pageId` 记在内存里，拖哪块只改那块面板自己的内联变量 | 侧栏是全局布局，存盘合理；列宽是「这块面板现在怎么看」的临时视点——全局一份会让同一份界面互相打架，存盘还会让下次启动沿用上次的临时选择。名称列不存宽度，永远吃剩余，窄面板下不会被三列挤没。 |
| 列表外观 | 行间距四档（20 / 24 / 28 / 34px）、文字大小三档，字体是一个系统字体族名；三者都写到 `:root` 的 CSS 变量（`--row-h` / `--list-fs` / `--list-ff`）。行间区分固定为交替底色（偶数行浅底，`--row-alt`），不设开关 | 行高变化要重算虚拟滚动的 `top` 与容器高度，字号与字体只是 CSS；字体名进 CSS 时拼成 `"名字", 系统栈`，名字没装或写错自动落到默认栈。字体族从 `NSFontManager` 取（启动时主线程一次）；下拉顶部有搜索框、字段本身只读，检测不到的名字走列表末尾的「使用…」手动输入。行是绝对定位的虚滚动切片，交替底色按真实索引在 `rowHTML` / `searchRowHTML` 里加 `zebra` 类——`nth-child` 只会命中当前切片，对不上真实行号；底色写在 `:hover` / `.sel` 之前，悬停与选中自然覆盖。 |
| 明暗 | 默认跟随系统（`prefers-color-scheme`），显式选择时用 `html[data-theme]` 覆盖同一套 CSS 变量，同时用 `setTheme` 把窗口外观钉到同一档（跟随系统时传 null） | 不引入第二套配色、切换只改一个属性；媒体查询兜底保证首帧就是系统外观。窗口材质、原生面板与 `color-scheme` 都按 AppKit 外观取亮/暗变体，不跟 `data-theme` 走——不同步的话「系统亮 + 应用暗」会把玻璃主题的缝画成一块白色材质板（ADR-0004）。 |
| 强调色 | 只存一个 `#rrggbb`（空串＝内置海青），启动与切色写 `:root` 的 `--accent`；选中底色 `--accent-sel` 与淡底 `--accent-soft` 从它派生：同色相饱和度、亮度压到 ≤28%（白字压在选中行上 ≥5.5:1）/ 同色 13%（亮）或 20%（暗）透明 | 选中行压白字，亮度必须钉住而不是照搬原色；一根轴省掉「亮暗各挑一个」那一行，也免得切明暗再挑一次。六个预设按两套底色筛过（对底 ≥3:1），取色器取的色由用户自己负责。 |
| 主题 | 三套预设 `native` / `glass` / `islands` 打在 `html[data-skin]` 上，样式表最后一段按主题覆盖结构与表面；主题是「结构 + 材质」打包的一个值，明暗仍是另一根轴。只有玻璃主题要窗口材质：`setWindowEffect` 下发原生液态玻璃，同时声明侧栏材质做 macOS 15 及以下的自带回退，其它主题传 `null` 走 `clearEffects`；面板再叠一层 CSS 玻璃（Regular 68% / Clear 60%），面板缝铺 `--glass-chrome` 而不是留透明 | 结构与材质一起换才是一套设计语言；拆成两根轴会出现「玻璃 × Islands」——缝里透桌面、13px 文件名压不住（ADR-0004）。代价是面板那层模糊和玻璃档位带来的对比度余量，实测 Regular 约 10:1、Clear 约 8.4:1。缝里留透明就会露出窗口那层材质板，亮壁纸下是一条灰白带，铺 chrome 介质后缝与侧栏/工具栏同色。 |
| 应用图标 | 两根轴：形状 `bay`（窗外海）/ `blinds` / `leaf` / `cove`，配色 `graphite` / `paper`（默认）/ `peach` / `mint` / `teal`，4 × 5 = 20 张图；运行期改 `NSApplication.applicationIconImage`，只作用于 Dock 与 ⌘-Tab | Finder 与启动台显示的是安装包里的 `icon.icns`，运行期改它要动 .app 包、破坏签名与公证，不值；20 张 512px PNG 用 `include_bytes!` 编进一张 `(shape, palette, bytes)` 表，查不到的组合回 `bay` + `paper`，省掉资源目录与路径解析。配色只换底色，墨与海玻璃不动，所以加一档配色只是多 4 个文件、表里多 4 行。启动时按 `state.json` 再应用一次（图标不落进安装包，退出即回默认）。 |
| 设置项归属 | 全部全局一份，存在 `state.json` 顶层；工作区只保留自己的名称与配色 | 没有任何需求指向「按工作区配置」；少一层存储与界面标注。 |
| 文件图标主题 | 三套来源（`bay` / `material` / `catppuccin`）共用一个解析器：先文件名、再最长扩展名后缀、最后默认图标；图标 SVG 在构建时按清单子集化内联，Catppuccin 只嵌一套 unflavored 图标、颜色走 `var(--vscode-ctp-*)`，风味由 `html[data-ctp]` 上的色值切换 | 两套主题都是 MIT、数据形态一样；子集化把 1256 / 656 个图标压到约 150 个。Catppuccin 四风味若各嵌一套要 4 倍体积，而它上游把颜色抽成了 CSS 变量，直接复用就让四风味共享一套 SVG（`ui/src/ctp.css` 由脚本生成）。代价是切换图标来源要重绘面板（行里存的是 SVG 本身）。 |
| 状态归属 | 前端状态，Rust 不感知 | 切工作区、切面板区、分栏、切标签都是内存操作，没有系统调用。 |
| 持久化 | `~/Library/Application Support/Bay/state.json`，整份原子写（临时文件 + rename） | 一份 JSON 存全部工作区（页面与 pinned、页面的默认标签来源、面板区列表与当前面板区）与全局设置（明暗、强调色、主题与玻璃档位、应用图标的形状与配色、文件图标与 Catppuccin 风味、行间距 / 字号 / 字体、新建面板区的模式与自定义路径、默认固定标签的六个开关、隐藏文件、默认视图与排序、启动收起侧栏、冲突策略）；读回时逐字段校验，坏一处只降级那一处。旧格式（只有一棵 `layout`）包成单面板区读入。 |
| 目录读取 | `std::fs::read_dir` + `symlink_metadata`，每 256 条一批推送 | 单目录不需并行扫描；分批让大目录第一批尽快上屏。 |
| 排序/过滤 | 前端 | 排序要全量条目，前端已有；Rust 不维护视图状态。 |
| 监听 | `fsevents` crate（FSEvents 原生绑定），200ms 去抖 + `IgnoreSelf` | 省 CPU，能拿到精确的受影响目录；本进程自己的操作由 `op:done` 触发刷新，不重复刷。只监听当前面板区的面板目录，切面板区时差量 watch/unwatch。 |
| 文件操作 | 独立线程执行 + 手写分块复制，同卷 `clonefile` 零拷贝，操作全局串行 | `std::fs::copy` 无进度回调；`clonefile` 同卷瞬间完成且保留 xattr/时间戳。串行是为了不让两个操作同时写同一个目标目录（冲突弹窗期间后续操作在队列里等着）。 |
| 压缩与解压 | 右键两项，走现有 op 管线（进度 / 取消 / 撤销 / 串行；压缩按「已写入字节 + 不定式条」、解压按成员百分比，正在写的那一条在列表里带「压缩中 / 解压中」标识）；创建单选 `ditto`（Finder 同源，保留 xattr 与资源叉）、多选 `bsdtar --format zip`（ditto 不接受多个源）；解压 `bsdtar`（zip / tar / gz / bz2 / xz 一个入口，先 `-tf` 列成员校验越界，唯一顶层目录用 `--strip-components` 剥掉）；落点固定为「面板目录 / 包旁新建同名目录」，重名自动 `名字 2`，不覆盖、不弹冲突 | 压缩 / 解压只是「读一批条目、写一个条目」，复用已有 op 线程、进度、取消与撤销栈，不另开一套进程体系；不引第三方压缩库——macOS 永远有这两个工具，越界路径、编码、元数据都不必自己写；不覆盖加独立目录，让撤销永远是「移废纸篓」这一种反向指令 |
| 剪贴板互通 | 写系统剪贴板用 NSURL 文件 URL，读回用 `readObjectsForClasses:options:` 再按 `isFileURL` 过滤；用 `changeCount` 认所有权，500ms 轮询发现外部变化，`⌘V` 当场再读一次 | 写文件 URL 是 Finder 与其它应用都能直接接的最低口径；不做 file promise（要自己接系统粘贴协议，成本远高于收益），因此剪切出去是复制。轮询换不来通知，但粘贴那一刻重读把「最后一刻」补上 |
| 删除 | `NSFileManager.trashItemAtURL` | 系统负责跨卷废纸篓、同名处理、`.DS_Store`。 |
| 打开/定位 | `NSWorkspace.openURL` / `selectFile:inFileViewerRootedAtPath:` | 不经 shell，交给系统默认应用。 |
| 搜索 | 过滤（当前目录已加载项，前端即时）与递归搜索（`ignore` crate 遍历，流式分批）分离；搜索按设置里的全局过滤规则剪枝，被剪路径单独记下来让它们自身仍可命中 | 遍历、符号链接环、权限错误交给 `ignore`（fd 与 ripgrep 的引擎），不自己写递归。全局规则是一份存在 `state.json` 的 gitignore 语法文本（默认值就是原来那 7 个目录名），由 `GitignoreBuilder::add_line` 在内存解析、不落临时文件，**不**读 `.gitignore`——那等于把「项目作者想藏什么」带进文件管理器；用户自己的局部规则仍走 `.bayignore`（`add_custom_ignore_filename`，不要求 git 仓库）。剪枝只决定递归方向，不改任何列表的显示。 |
| 预览 v1 | 空格调系统 Quick Look（`qlmanage -p`），同一时刻只留一个面板，再按一次或换目录就关 | `QLPreviewPanel` 要挂 NSWindow 响应链、得单独验证；先用系统面板拿到「按空格就能看」的行为，代价是面板不属于本窗口、也不跟着选中项走。 |
| 图标 | 前端按类型内置 SVG，另可切两套开源主题（Material Icon Theme / Catppuccin Icons），数据由 `scripts/build-fileicons.mjs` 生成；**包（`.app` 等）例外**：走 `bundle_icons` 取系统真图标（按路径＋修改时间＋尺寸缓存，进程内上限 1024 枚），取不到退回主题的通用应用图标；图片 / PDF 内容缩略图仍排 M4 | 每个文件调 `NSWorkspace.icon(forFile:)` 成本高且缓存难管，所以只对包付这笔钱——目录里包是少数，用户却最能认出自己的应用图标；主题包本身就是「名字 → 图标」的映射表，正好替换内置的分派，代价是一次构建期子集化。 |
| 分发 | 非沙盒 + 自签代码签名证书整体签名（`Bay Self-Signed`）；Developer ID 签名 + 公证未做 | 沙盒拿不到 `~/Library`、外接卷；文件管理器必须全盘可读写。TCC 按代码签名身份记文件夹授权：不签名时身份退化成每次构建都变的 cdhash，一次升级就把桌面/文稿/下载/外置卷的授权全部清零，所以必须整体签名、证书固定。 |
| 窗口 | v1 单窗口 | 工作区 + 面板区已覆盖多窗口的主要用途。 |
| Agent 接入 | 外部 ACP 客户端作为独立子进程，`sh -c <命令>` 起起来，走 ACP 握手；**一条启动命令一个进程**（同命令的面板共用连接、会话、配置与授权），每块面板一条会话，一个进程一次一轮 | 不在主进程里跑模型逻辑，也不绑死某一家 CLI：ACP 是开放协议，换 Agent 只改一条命令。按命令分进程是用户要的「同类 agent 一个进程」：换 agent 不打断别人的轮次，又不会为同一 agent 的每块面板各起一份 npx。一次一轮是为了让取消、授权与队列语义保持单值（见 ADR-0011）。 |
| 命令线程模型 | 同步命令只做轻活；`statfs`、图标光栅化改 `async fn` + `spawn_blocking`；文件操作一律独立线程 + 全局串行 | Tauri 的同步命令在 IPC 回调线程上内联执行，掉线网络卷与批量图标会把窗口冻住；文件操作串行是为了不让两个操作写同一个目标目录。 |
| 读回失败 | 先备份（`backup_state`）再回默认；设置先读回，工作区坏了只降级工作区 | 紧接着的第一次写回会覆盖原文件，不备份等于静默丢掉全部布局；偏好与布局是两件事，不该一起回默认。 |
| 构建配置 | `[profile.dev] incremental = false`、`debug = "line-tables-only"`，依赖 `debug = false` | Tauri 依赖图有 444 个 crate，dev 默认给每个依赖带全量 DWARF：一套 debug 产物 1.7G。关增量后 `rcgu.o` 从 0.36G 降到 0.05G、整套 1.3G，只改本 crate 的重建时间不变（增量本来就只作用于本 crate）。代价是调试只剩行号级信息，需要看变量时临时 `CARGO_PROFILE_DEV_DEBUG=2`。 |

## 5. 总体架构

```
┌────────────────────────────── WKWebView（前端） ──────────────────────────────┐
│ 左侧栏                              │ 右侧                                    │
│  导航区 / 标签列表                 │  窗口工具栏 + 面板区（面板卡片）+ 状态区 │
│                                                                                │
│  状态仓库：workspaces[] → pages[]（dir|settings|agent|result）+ groups[]/activeGroup │
│  运行期视图：各页 entries / 选中 / 过滤词 / 滚动、Agent 会话与卡片、结果文档、    │
│            剪贴板与撤销栈 —— 全都不持久化                                        │
└────────────────────────────────────┬───────────────────────────────────────────┘
                   IPC：46 条命令（请求/响应）+ 22 个事件（流式）
┌────────────────────────────────────┴───────────────────────────────────────────┐
│ Rust 主进程                                                                    │
│  app/  commands.rs（命令薄壳 + 线程编排 + run_serial）· events.rs（事件载荷）    │
│        state.rs（操作表/串行锁/监听/列取表）· agent.rs（ACP 子进程与会话）       │
│  core/ browse.rs（列目录 / 递归搜索）· ops.rs（复制/移动/重命名/新建/废纸篓）    │
│        archive.rs（压缩 / 解压：ditto + bsdtar）· measure.rs（目录大小）          │
│        watch.rs（FSEvents）· pathutil.rs · error.rs                              │
│  platform/ trash · reveal · volumes · preview · dragout · clipboard · appicon · fonts · apps（objc2）│
└────────────────────────────────────┬───────────────────────────────────────────┘
     macOS：文件系统 / FSEvents / LaunchServices / TCC / 外部 ACP Agent 子进程
```

**职责边界**：前端持有全部视图状态（工作区、页面、面板区、焦点、选中、排序），Rust 只接受绝对路径、返回条目、执行操作。页面与分栏的增删改不产生任何 IPC。唯一的例外是 Agent：连接、会话、在跑的那一轮与配置项是**进程状态**，只能待在 Rust（一条启动命令一个进程），前端按命令读回来摆出来；面板绑哪条命令是布局的一部分，留在前端。

## 6. 代码结构

单 crate + 前端独立构建：

```
Bay/
├── Cargo.toml / build.rs / tauri.conf.json / tsconfig.json / vite.config.ts
├── capabilities/default.json   # Tauri 2 权限：core:default（事件监听）+ 窗口拖动
├── icons/                      # 安装包图标（`pnpm tauri icon` 生成）
├── src/assets/appicons/        # 生成：形状 × 配色的 20 张 512px PNG（Rust 打成 Dock 图标）
├── src/
│   ├── main.rs                 # 启动、系统菜单、命令注册、关窗/退出拦截
│   ├── app/
│   │   ├── commands.rs         # 命令薄壳、校验、线程编排、run_serial
│   │   ├── events.rs           # 事件载荷（camelCase）
│   │   ├── open_request.rs     # 外部打开：argv / openURLs → 排队 → 前端各开一块面板区
│   │   ├── state.rs            # AppState：操作表、串行锁、监听、列取表、预览子进程
│   │   └── agent.rs            # ACP 客户端：子进程、会话、配置项、流式转发
│   ├── core/
│   │   ├── browse.rs           # 列目录 + 递归搜索（批 256）
│   │   ├── ops.rs              # 复制/移动/重命名/新建/废纸篓 + 进度/冲突/取消
│   │   ├── archive.rs          # 压缩 / 解压：ditto + bsdtar、成员校验、进度与取消
│   │   ├── measure.rs          # 简介用的目录大小遍历
│   │   ├── watch.rs            # FSEvents 订阅与去抖
│   │   ├── pathutil.rs         # NFC / 大小写 / 父子判断 / 命名规则
│   │   └── error.rs            # FsError 与错误码映射
│   └── platform/               # 全部 objc2 / libc 落在这里
│       ├── trash.rs  reveal.rs  volumes.rs  preview.rs  clipboard.rs
│       ├── dragout.rs          # 拖出到 Finder（合成 NSEvent）
│       ├── appicon.rs  fonts.rs  apps.rs
├── ui/
│   ├── index.html
│   └── src/
│       ├── types.ts             # 前后端共享的数据形状
│       ├── ipc.ts               # 命令/事件封装（46 条命令、22 个事件）
│       ├── state.ts             # 仓库：工作区/页面/视图缓存、持久化、列目录数据流
│       ├── layout.ts            # 纯函数：切分、摘除、等分、校验面板区（单测目标）
│       ├── workspace.ts         # 纯函数：页面/标签/面板区/工作区迁移（单测目标）
│       ├── sidebar.ts           # 导航区、标签列表（固定标签与面板区）、状态区
│       ├── panes.ts             # 当前面板区渲染、窗口工具栏与面板工具区、虚拟滚动入口、面板列宽
│       ├── list.ts              # 排序、过滤、行/瓦片 HTML、表头列宽手柄
│       ├── actions.ts           # 动作表：id/两套文案/快捷键/勾选/可用性（单测目标）
│       ├── menu.ts              # 场景表：各场景的菜单顺序与子菜单（单测目标）
│       ├── menus.ts             # 菜单引擎：子菜单、勾选、键盘、边缘翻转、滚动、aria
│       ├── settings.ts          # 设置页：模块表、导航、行与控件、副作用；另给浮层一份可搜索引
│       ├── palette.ts           # 快捷搜索浮层（⇧⇧）：四档候选、补全、递归行、键盘
│       ├── palettecore.ts       # 浮层的纯逻辑：输入归一化、z 式打分、换档、⇧⇧ 判定（单测目标）
│       ├── appearance.ts        # 主题 × 明暗的选项与文案
│       ├── accent.ts            # 强调色：色板、校验与派生（单测目标）
│       ├── fontpick.ts          # 字体选择器（族名来自 Rust）
│       ├── apps.ts              # 外部应用：候选缓存与回退（单测目标）
│       ├── drag.ts              # 拖放落点解析（单测目标）
│       ├── clip.ts              # 有效剪贴板：内部 / 系统三态与粘贴计划（单测目标）
│       ├── undo.ts              # 撤销栈：反推反向指令（单测目标）
│       ├── inspector.ts         # 简介抽屉：渲染、目录大小的排队与缓存
│       ├── size.ts              # 简介的合计与缓存键：纯函数（单测目标）
│       ├── agent.ts             # Agent 页：会话、卡片、草稿与引用、流式更新落卡片
│       ├── agentpresets.ts      # 内置 Agent 预设（命令 → 显示名）
│       ├── translate.ts         # 翻译：语言、批量、prompt 与 <src>/<dst> 段对解析（单测目标）
│       ├── result.ts            # 结果页：文档、视图档位、逐段选中
│       ├── dialogs.ts  icons.ts  format.ts
│       ├── fileicons.ts         # 文件类型图标：三套来源的解析器与切换
│       ├── fileicons.data.ts    # 生成：两套主题的图标 SVG 与「名字 → 图标」表
│       ├── ctp.css              # 生成：Catppuccin 四个风味调色板
│       ├── style.css
│       └── main.ts              # 动作编排、事件绑定、快捷键、拖拽手势机
├── scripts/build-fileicons.mjs  # 生成图标数据（`pnpm fileicons`）
├── scripts/build-appicons.mjs   # 生成应用图标 PNG（`node scripts/build-appicons.mjs`）
├── ui/test/                     # 前端单测：22 个文件（清单见 §16）
├── GLOSSARY.md                  # 领域术语与区域
├── docs/architecture.md
├── docs/adr/                    # 0001–0007
└── docs/prototype/              # 交互原型（README 里有索引）
```

文件图标数据是生成的：改了 `scripts/build-fileicons.mjs` 里的扩展名 / 文件名 / 文件夹名清单后跑 `pnpm fileicons`，它会重写 `ui/src/fileicons.data.ts` 与 `ui/src/ctp.css`——这两个文件不手改。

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
  // dir 才有历史与选中；settings / sessions / agent / translation / welcome 的 path 为空串、hist 为空数组；editor 有 path 但没有历史
  kind: 'dir' | 'settings' | 'sessions' | 'agent' | 'translation' | 'editor' | 'welcome';
  agent?: string;       // agent 页：这块面板绑哪条启动命令；缺省用设置里的默认值
  path: string;
  pinned: boolean;      // true → 固定标签（按固定先后占位）；false → 临时标签
  pinPath: string;      // 固定路径；未固定时为空串
  pinName?: string;     // 固定名称；缺省显示位置 / 卷的显示名，其次 pinPath 的末段
  origin?: 'place' | 'volume';  // 默认固定标签的来源；用户自己固定的标签没有
  hist: string[];  idx: number;
  mode: 'list' | 'icons';
  sort: { key: 'name' | 'mtime' | 'size' | 'kind'; dir: 1 | -1 };
  editorMode?: 'edit' | 'preview' | 'live';  // 只有 kind=editor：Markdown 的三态
};

// 运行期状态，不持久化、不进 Workspace
type Clipboard = { mode: 'copy' | 'cut'; paths: string[]; pbCount: number };  // 文件剪贴板，null 表示空
// 系统剪贴板里现在有哪些文件；由 Rust 轮询后推来，不持久化
type SystemClip = { changeCount: number; paths: string[] } | null;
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

// Agent 页：一个会话 + 每轮一张卡片，都只活在内存里（关页面即丢，见 §9.13）
type Card = {
  requestId: string; kind: 'translate' | 'chat';
  title: string; sub: string;            // 卡片头：`翻译 · 报告.pdf` / 目标语言
  state: 'pending' | 'streaming' | 'done' | 'stopped' | 'failed' | 'cached';
  raw: string; text: string;             // agent 原话（翻译带 <src>/<dst>）与给人看的那份
  tool: string; error: string; stopReason: string; truncated: boolean;
  sourcePath: string;
};
type Conversation = {
  lines: { role: 'user' | 'agent'; text: string }[];
  cards: Card[];
  autoOpened: boolean;   // 本会话是否已经自动开过结果面板
  userClosed: boolean;   // 用户手动关过结果面板之后不再自动开
};

// 结果页：文档 + 视图档位 + 逐段选中
type ResultDoc = {
  title: string; text: string;
  paragraphs: { o: string; t: string }[] | null;  // 段对；agent 没守格式时是 null
  langLabel: string; sourcePath: string;
};
type ResultView = 'translate' | 'compare';

// 编辑页：一个文件的解码形状与存盘状态，只活在内存里（见 §9.16）
type EditorDoc = {
  path: string; text: string;
  eol: 'lf' | 'crlf'; bom: boolean; mtime: number;   // 写回时按读到的形状还原
  mode: 'edit' | 'preview' | 'live';
  save: 'idle' | 'saving' | 'saved' | 'failed';      // failed 且 error 为空＝停在外部改动上
  block?: { kind: 'notText' | 'tooLarge' | 'missing'; message: string };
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

`serializeState()` 写出的全部顶层字段（52 个，全部在前端 `state.ts` 里校验；Rust 只做原子写与备份）：

```json
{
  "version": 1,
  "activeWorkspaceId": "ws_1",
  "showHidden": false,
  "skipSearchNoise": true,
  "searchIgnore": "node_modules/\n.git/\ntarget/\ndist/\nbuild/\n.next/\n.venv/",
  "theme": "system",
  "accent": "",
  "skin": "native",
  "glass": "regular",
  "icon": "bay",
  "iconPalette": "paper",
  "fileIcons": "bay",
  "catFlavor": "auto",
  "terminalApp": "",
  "editorApp": "",
  "defaultMode": "list",
  "defaultSort": "name",
  "editorMode": "edit",
  "newGroupMode": "current",
  "newGroupPath": "",
  "doubleClickEdit": [],
  "doubleClickPatterns": "",
  "railStart": false,
  "hideChrome": false,
  "sidebarWidth": 246,
  "listDensity": "normal",
  "listTextSize": "normal",
  "fontFamily": "",
  "pinPathStyle": "fold",
  "conflict": "ask",
  "agentCommand": "",
  "translateLang": "zh-Hans",
  "translateQuickLangs": ["en", "ja", "zh-Hant"],
  "translateRules": "",
  "translateEnabled": true,
  "compareOpenPlace": "group",
  "resultView": "trans",
  "compareSyncScroll": true,
  "cacheEnabled": true,
  "updateAutoDownload": true,
  "exportView": "trans",
  "replaceFinder": false,
  "locCloud": true,
  "locHome": true,
  "locApps": true,
  "locNetwork": true,
  "locVolumes": true,
  "locTrash": true,
  "visited": [
    { "path": "/Users/q/Code/Bay", "hits": 128, "at": 1764555960000 },
    { "path": "/Users/q/Downloads", "hits": 41, "at": 1764552000000 }
  ],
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
          "color": "blue",
          "node": {
            "type": "split", "dir": "row", "ratio": 0.5,
            "a": { "type": "pane", "page": "p_1" },
            "b": {
              "type": "split", "dir": "col", "ratio": 0.5,
              "a": { "type": "pane", "page": "p_2" },
              "b": { "type": "pane", "page": "p_3" }
            }
          }
        },
        { "color": "purple", "node": { "type": "pane", "page": "p_4" } }
      ],
      "pages": [
        { "id": "p_1", "kind": "dir", "path": "~/Desktop", "pinned": true, "pinPath": "~/Desktop",
          "hist": ["~/Desktop"], "idx": 0, "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_5", "kind": "dir", "path": "~", "pinned": true, "pinPath": "~", "origin": "place",
          "hist": ["~"], "idx": 0, "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_3", "kind": "dir", "path": "~/Downloads", "pinned": false,
          "hist": ["~/Downloads"], "idx": 0, "mode": "icons", "sort": { "key": "mtime", "dir": -1 } },
        { "id": "p_4", "kind": "settings", "pinned": false },
        { "id": "p_6", "kind": "agent", "pinned": false },
        { "id": "p_7", "kind": "translation", "pinned": false },
        { "id": "p_8", "kind": "editor", "path": "~/Desktop/README.md", "editorMode": "live" },
        { "id": "p_9", "kind": "welcome", "pinned": false }
      ]
    }
  ]
}
```

路径以 `~` 前缀存储，启动时展开。非目录页（`settings` / `agent` / `translation` / `welcome`）只存 `id` / `kind` / `pinned`——**页面的内容不落盘**：Agent 会话、卡片与结果文档、剪贴板、撤销栈都在内存里，重启即失效。Agent 页多存一个 `agent`（这块面板绑哪条启动命令，空＝用 `agentCommand` 那条默认值），它属于布局而不是会话内容，所以跟着 `state.json` 走。编辑页多存两个字段：`path`（改的是哪个文件）与 `editorMode`（现在什么形态）；正文不存，重启按路径重新读盘，文件没了就落在「读不到」那张卡上。

**校验口径**：逐字段校验、坏一处只降级那一处，全部在 `ui/src/state.ts` 的 `restoreState` 里。

| 字段组 | 取值与回退 |
| --- | --- |
| `theme` / `skin` / `glass` | `system`\|`light`\|`dark`；`native`\|`glass`\|`islands`；`regular`\|`clear` |
| `accent` | 只认 `#rrggbb`（读回统一小写），其余当没设；空串＝内置海青 |
| `icon` / `iconPalette` | 四种应用图标形状、五档配色，各自独立回落（`bay` / `paper`，即默认的窗外海 · 纸白） |
| `fileIcons` / `catFlavor` | 三套文件图标；`auto` + 四个风味（只在 `catppuccin` 下生效） |
| `defaultMode` / `defaultSort` / `pinPathStyle` | 只影响之后新开的目录页；固定标签路径缩写 `fold`\|`initial`\|`ellipsis` |
| `editorMode` | 新开的 Markdown 编辑页落在哪一态：`edit`（默认）\|`preview`\|`live`；只认这三个值，面板里切换过的态不回写 |
| `editorFontSize` / `editorWrap` | 编辑页正文 12 / 13 / 15 / 17px（缺省 13，等宽部分跟着小 1px）；长行是否自动折行（缺省开，关掉按原样横向滚）。全库各一份，不按面板拆 |
| `doubleClickEdit` / `doubleClickPatterns` | 双击 / `⌘↓` / `⌘O` 默认用 Bay 编辑谁：类型族（`md` / `text` / `data` / `config` / `code`，非法值丢弃、缺省空数组＝全交给系统）、一行一条的文件名通配（`*` / `?`，不区分大小写，CRLF 统一成 LF） |
| `newGroupMode` / `newGroupPath` | 新建面板区装什么：`current`（默认）\|`home`\|`agent`\|`welcome`\|`path`，非法值回 `current`；自定义路径只存绝对路径（写盘按 `~` 缩写、读回展开），空串或不是绝对路径按空串 |
| `listDensity` / `listTextSize` / `fontFamily` | 行高 20 / 24 / 28 / 34px（`ultra` 极致紧凑 / `compact` 紧凑 / `normal` 标准 / `comfy` 宽松），正文 12 / 12.5 / 14px；字体族名（去引号、反斜杠与控制字符，限长 80；空串＝系统栈） |
| `sidebarWidth` | 夹在 `200`–`420`，缺省 `246` |
| `terminalApp` / `editorApp` | bundle id，非字符串按空串读入；卸载后由前端回退到第一个可用项 |
| `agentCommand` | 新 Agent 面板的默认启动命令；空串＝未配置（按预设判断显示名）。已有的面板用自己页面上的 `agent`，改这里只影响之后新建的面板 |
| `translateLang` / `translateQuickLangs` | 目标语言；快捷语言最多 3 个、必须来自内置语言表 |
| `translateRules` | 翻译这条能力的规则（整段文本，空串＝内置那份）；随系统提示词在**建会话时**交给 agent |
| `translateEnabled` / `compareOpenPlace` | 翻译总开关默认开（缺字段按开）；结果面板开在当前面板区右侧 `group` 或独立面板区 `ownGroup` |
| `conflict` | `ask`（默认）\|`replace`\|`skip` |
| `skipSearchNoise` / `searchIgnore` | 总开关缺省为开；规则是 gitignore 语法文本，缺字段时按开关迁移（开→默认 7 条、关→空串），读回统一 `\r\n` → `\n`，空串＝不过滤 |
| `locCloud` / `locHome` / `locApps` / `locNetwork` / `locVolumes` / `locTrash` | 默认固定标签的六个开关，缺字段按开；旧版总开关 `showLocations=false` 迁移成全关 |
| `workspaces` | 面板区、页面、`activeGroup`、`focused` / `prevFocus` 逐段校验：未知页面、重复页面、空面板区、没有面板的临时页丢弃，单叶子切分折叠，越界的 `activeGroup` / 焦点收敛到合法值；只有旧字段 `layout` 时包成 `groups: [layout]`、`activeGroup: 0` |

**读不回来时**：`load_state` 只在 JSON 解析失败时把原文件挪成 `state.json.bak`；版本不认识或结构全坏时由前端发现（`restoreState` 返回 false）并调 `backup_state` 先备份，再用默认状态启动。备份是必须的：接着的第一次写回会把原文件整个盖掉。

## 8. IPC 契约

49 条命令（`src/main.rs` 的 `invoke_handler` 与 `ui/src/ipc.ts` 一一对应）、22 个命名事件。命令名与事件名两侧必须同改，`tsc` 能兜住类型但兜不住名字。

| 命令 | 入参 | 返回 | 说明 |
| --- | --- | --- | --- |
| `home_dir` | `{}` | `String` | 展开 `~` 与展示家目录用 |
| `volumes` | `{}` | `VolumeInfo[]` | 启动卷 + `/Volumes` 下的卷，按设备号去重，带可用容量；**async**，`statfs` 在阻塞池里跑 |
| `font_families` | `{}` | `String[]` | 启动时用 `NSFontManager` 探测到的字体族（去私有名、排序去重） |
| `places` | `{}` | `PlaceInfo[]` | 默认固定标签用的快捷位置（云盘 / 主目录 / 应用程序 / 网络 / 废纸篓），只返回确实存在的；不是卷，没有容量 |
| `is_dir` | `{ path }` | `bool` | 欢迎页路径输入框的即时校验 |
| `take_open_paths` | `{}` | `String[]` | 取走排着的外部打开请求（Finder「打开方式」/ 拖到图标 / 命令行），取完即空 |
| `list_dir` | `{ path, showHidden, requestId }` | `{}` | 结果走 `dir:chunk` / `dir:end` |
| `cancel` | `{ requestId }` | `{}` | 丢弃后续批次：目录列取、搜索、简介测大小共用同一个 `requestId` 空间 |
| `search` | `{ path, query, showHidden, rules, requestId }` | `{}` | 递归搜索，`rules` 是全局过滤规则文本（空串＝不过滤）；结果走 `search:chunk` / `search:end` |
| `watch` / `unwatch` | `{ path }` | `{}` | 幂等，按路径去重 |
| `fs_op` | `{ op: OpRequest }` | `{ opId }` | 异步，结果走 `op:*`；串行执行，见 §12 |
| `op_cancel` | `{ opId }` | `{}` | 块边界停止，同时唤醒冲突等待 |
| `op_resolve` | `{ opId, decision, applyToAll }` | `bool` | skip / replace / rename |
| `set_editing_focus` | `{ editing }` | `{}` | 焦点是否在文本输入框里：编辑菜单的 `⌘Z`/`⌘X`/`⌘C`/`⌘V` 据此分派 |
| `set_text_selection` | `{ selected }` | `{}` | 页面上有没有选中的词：只有 `⌘C` 认它（复制文字而不是文件） |
| `clipboard_write` | `{ paths }` | `ClipboardSnapshot` | **async**：主线程把文件 URL 写进系统剪贴板（复制语义），空列表＝只清空；返回写之后的 `changeCount` |
| `clipboard_read` | `{}` | `ClipboardSnapshot` | **async**：主线程读系统剪贴板里的文件 URL，非文件类型返回空 |
| `drag_out` | `{ paths, copy }` | `{}` | 越出窗口后把这一拖交给系统拖放会话；`copy` 是 `⌥`，进主线程执行，起不来就立刻发 `drag:end` |
| `measure_sizes` | `{ paths, requestId }` | `{}` | 简介的目录大小；进度走 `measure:progress`、结束走 `measure:end`，取消复用 `cancel` |
| `open_path` / `reveal_in_finder` | `{ path }` | `{}` | NSWorkspace，不做 shell |
| `open_full_disk_access` | `{}` | `{}` | 打开「系统设置 › 隐私与安全性 › 完全磁盘访问权限」（`open x-apple.systempreferences:…`）；废纸篓没有 TCC 授权时的入口 |
| `external_apps` | `{ terminal, editor }` | `{ terminals, editors }` | 已安装的终端 / 编辑器候选；设置里选过的 bundle id 即使不在候选表里也带进列表 |
| `open_with_app` | `{ bundle, path }` | `{}` | `open -b <bundle id> <目录>`；失败时把 stderr 当提示 |
| `open_apps` | `{ path }` | `[OpenTarget]` | 能打开这个条目的应用（LaunchServices），默认应用在前，`icon` 是 32px PNG data URL；**async** |
| `bundle_icons` | `{ paths, px }` | `[BundleIcon]` | 列表里的包（`.app` 等）要的系统图标：一批最多 256 条，`px` 夹在 16–128，取不到的 `icon` 是空串；**async**，离屏光栅化在阻塞池里跑 |
| `choose_app` | `{}` | `{ id, name } \| null` | 系统应用选择面板（`NSOpenPanel`），取消返回 null |
| `preview_file` / `preview_close` | `{ path }` / `{}` | `{}` | 系统 Quick Look 面板（`qlmanage -p`），同一时刻只留一个；收尸在后台线程 |
| `write_text` | `{ path, contents }` | `{}` | 导出：把一段文本写成文件（目标已存在时拒绝，不覆盖） |
| `read_text` | `{ path }` | `TextFile` | 编辑页读入：超过 2 MiB 回 `tooLarge`，前 8 KiB 有 NUL 或整体不是 UTF-8 回 `notText`；一起带回 `eol`（`lf`/`crlf`）、`bom`、`mtimeMs`、`size`，正文已去掉 BOM、行尾统一成 `\n` |
| `save_text` | `{ path, text, eol, bom, expectMtimeMs }` | `i64` | 编辑页写回：按 `eol`/`bom` 还原形状，返回落盘后的新 mtime。`expectMtimeMs` 与磁盘当前 mtime 不符回 `conflict`（`null` ＝用户选了「保留我的」），这是防静默覆盖的唯一保证；目标不存在回 `notFound` |
| `image_data` | `{ path }` | `{ dataUrl, bytes }` | 编辑页里的图片：本地图片文件（png / jpg / gif / webp / avif / bmp / ico / svg，只按扩展名认）读成 `data:image/…;base64,…`；单张 8 MiB，不是文件或类型不认回 `notText`、超限回 `tooLarge`。不开 `asset://` 协议，WebView 能读什么仍然只由这条命令决定 |
| `save_state` | `{ state }` | `{}` | 整份原子写（临时文件 + rename） |
| `load_state` | `{}` | `Value \| null` | 读回；JSON 解析失败时把原文件挪成 `state.json.bak` 并返回 null |
| `backup_state` | `{}` | `{}` | 前端判定读不回来（版本不认识 / 结构全坏）时先备份，缺文件是空操作 |
| `app_info` | `{}` | `{ version, statePath }` | 设置页的「数据与关于」 |
| `reset_state` | `{}` | `{}` | 删除 `state.json` 与 `.bak`；前端随后停止写回，重启生效 |
| `set_app_icon` | `{ shape, palette }` | `{}` | 切运行中的 Dock 图标；未知形状或配色回 `bay` + `paper`，走 `run_on_main_thread` |
| `quit_app` | `{}` | `{}` | 前端把没存的正文补存完之后调它，正式退出（`app.exit(0)`）；退出请求的第一次拦截与放行见 `app:exit-requested` |
| `agent_status` | `{}` | `{ configured, connected, name, command }` | 启动页与重载后补一份当前状态 |
| `agent_start` | `{ command, environment, rules }` | `{}` | **async**：起子进程、走 ACP 握手，握手完成才返回；`environment` / `rules` 是系统提示词的两段（环境说明固定、能力规则可改），能不能进系统提示词由 Rust 判断 |
| `agent_stop` | `{}` | `{}` | 杀进程组并清状态 |
| `agent_prompt` | `{ requestId, text, path, environment, rules }` | `{}` | 起一轮；`path` 是这一轮要翻的文件，MCP 提交时用它挡掉写进别的文件的面板；结果走 `agent:update` |
| `agent_cancel` | `{ requestId }` | `{}` | 只对正在跑的那一轮生效，发 `session/cancel` 通知 |
| `agent_new_session` | `{}` | `{}` | 丢掉当前会话：下一条 prompt 自己建新的，上下文才真断 |
| `agent_config` | `{}` | `[ConfigOption]` | 当前会话的配置项（模型 / 推理强度 / 模式） |
| `agent_config_set` | `{ configId, value }` | `{}` | **async**：改一项，走 `session/set_config_option` |
| `agent_permission` | `{ permissionId, optionId }` | `{}` | 回一句授权；`optionId` 为空＝取消（agent 那边收到 cancelled） |
| `agent_tool_reply` | `{ callId, reply }` | `{}` | 定位类调用的回话：`hit` / `placed` 由界面算出来 |

```rust
pub enum OpRequest {
    Copy   { sources: Vec<String>, dest_dir: String, policy: ConflictPolicy },
    Move   { sources: Vec<String>, dest_dir: String, policy: ConflictPolicy },
    Rename { path: String, new_name: String },
    Mkdir  { dir: String, name: String },
    Trash  { paths: Vec<String> },
    Compress { sources: Vec<String>, dest_dir: String },
    Extract  { archive: String },
}
```

**事件（22 个）**

| 事件 | 载荷 | 触发 |
| --- | --- | --- |
| `dir:chunk` / `dir:end` | `{ requestId, entries }` / `{ requestId, total, error? }` | 列目录，每 256 条一批 |
| `search:chunk` / `search:end` | `{ requestId, entries }` / `{ requestId, total, skipped, skippedCount, error? }` | 递归搜索 |
| `fs:changed` | `{ dirs }` | FSEvents 聚合后的受影响目录 |
| `op:progress` | `{ opId, phase, done, total, current, target }` | scan / run 两个阶段，100ms 节流；`target` 是这次正在创建的那一个落点（压缩包 / 解压目录），前端据此给列表里那一行打「进行中」，复制移动不填；`total` 为 0 的 run 表示「没有总数」，界面给不定式条配 `done` 字节 |
| `op:conflict` | `{ opId, source, dest, isDir }` | 挂起等 `op_resolve` |
| `op:done` | `{ opId, ok, cancelled, created, error? }` | 无论成功、失败还是取消都发一次；`created` 在失败时也带已落盘的部分 |
| `measure:progress` / `measure:end` | `{ requestId, bytes, files, dirs }` / 同前 + `cancelled` | 简介的目录大小 |
| `clipboard:changed` | `{ changeCount, paths }` | 系统剪贴板的 `changeCount` 变了（500ms 轮询发现）；`paths` 是其中的文件 URL，谁写的、算不算数由前端判断 |
| `agent:status` | `{ connected, name, message }` | 连接 / 断开 / 启动失败 |
| `agent:update` | `{ requestId, kind, text, stopReason }` | `kind` = `chunk` / `thought` / `tool` / `done` / `error` |
| `agent:config` | `[ConfigOption]` | 会话建立或配置项变化 |
| `agent:permission` | `{ requestId, permissionId, title, detail, options }` | agent 要授权；`options` 是能点的答案，回 `agent_permission` |
| `agent:translation` | `{ requestId, id, steps, title?, path?, lang?, total?, blocks }` | MCP 工具交上来的一批译文（同一轮多次调用合成一份） |
| `agent:point` | `{ callId, paths, note? }` | 让用户看那几个文件；回话之前 agent 一直等着（`agent_tool_reply`） |
| `agent:open` | `{ callId, target, place }` | 把某块面板开到眼前（`place` = `here` / `beside`） |
| `app:close-blocked` | 无 | 关窗或 `⌘Q` 被进行中的文件操作拦下 |
| `app:exit-requested` | 无 | 关窗或 `⌘Q` 先被拦下一次：前端把编辑页没存的正文补存完再 `quit_app`；第二次请求直接放行，前端没回应也不会把窗口扣死 |
| `app:open-paths` | 无 | 有外部打开请求排队：前端取走 `take_open_paths` 后各开一块新面板区 |
| `menu:edit` | `edit:copy` / `edit:cut` / `edit:paste` / `edit:undo` / `edit:select-all` | 加速键落在文件侧 |
| `drag:end` | 无 | 系统拖放会话结束（放下或取消） |

另有一条非事件通道：`getCurrentWebview().onDragDropEvent` 给 OS 拖入的路径与坐标（Tauri 内建，不走上面的 `listen`）。

`ConfigOption` 的形状：`{ id, name, category, kind: 'select' | 'boolean', current, options: [{ value, name, group }] }`——分类（`model` / `thought_level` / `mode`）只决定前端摆在哪儿，值域完全由 Agent 报上来的那份决定，前端不猜。

**没有任何命令与工作区、页面、面板区、选中项相关**：这些状态永远只活在前端。剪贴板分两半：内部那份（带剪切语义）与「有效剪贴板」的判定在前端，系统那份由 Rust 按 `changeCount` 轮询后推给前端；两者都不进 `state.json`。Agent 的连接、会话、在跑的那一轮与配置项在 Rust（它们是进程状态，不是视图状态），前端只读回来摆出来。

Tauri 2 的权限由 `capabilities/default.json` 给出（`core:default` + `core:window:allow-start-dragging`，事件监听与拖动窗口需要它们）；自定义命令不受 capability 限制。

## 9. 关键流程

### 9.1 列目录

1. 目录页导航 → 新 `requestId` → 清空该页列表并显示加载态，旧请求标记过期。
2. Rust `read_dir`，每 256 条组装 `Entry` 发一批；隐藏过滤（点开头 / `UF_HIDDEN`）在 Rust 做；取消标志每批检查一次。
3. 前端只接收当前 `pendingReq` 的批次，按当前排序重排并重画可见窗口；`dir:end` 后更新计数与状态栏。
4. 分栏视图的栏链 = 祖先链（最上层已知祖先 → 当前目录）+ 选中目录的那一栏：祖先目录按需再发一次 `list_dir`（`col-N` 的 requestId，走同一路 `dir:chunk` / `dir:end`，前端按自己那份映射分流），按路径缓存在 `state.ts` 的 `columnListings` 里（上限 64 栏，按使用时间淘汰）。导航离开某一级时，手上的列表直接 `seedColumnListing` 塞进缓存，父栏不会先闪一下「正在读取」；`⌘R`、切隐藏文件档位、`fs:changed` 命中那一级时丢缓存重列。当前栏选中一个目录时，它右侧那一栏就是这个目录的内容（同一份缓存），选中态仍留在那个目录上。非当前栏不监听、不虚拟滚动。每栏的纵向滚动长在它自己的 `.colrows` 上，重画（选中变化、别的栏到货）前后按栏名保留位置，点下面某一项不会跳回顶部。
5. 渲染时碰到还没取图标的包，把路径排进 `appicons.ts` 的队列：一拍之后合并成一次 `bundle_icons`（列表 32px、图标视图 96px），回包填进缓存后只重画目录页的行与简介抽屉（`paintPane` 按可见窗口渲染，滚动位置不动；正在就地重命名的那块跳过，下次重绘自然带上图标）——图标到之前行里是主题的通用应用图标，不占位、不跳行。

### 9.2 监听与刷新

- 监听集合 = **当前面板区**各叶子的目录（非当前面板区的面板不监听），外加常驻的 `/Volumes`。切标签、分栏、关标签、切面板区、切工作区时差量 `unwatch` / `watch`。`/Volumes` 只为发现插拔卷与挂载的磁盘映像：它的 `fs:changed` 命中时重取卷与快捷位置：默认固定标签跟着增删（有改动整窗重画），否则只重绘侧栏与状态区（容量跟着更新）。
- 订阅集合变化时重建一条 FSEvents 流（200ms 去抖，`IgnoreSelf`）；回调把事件路径映射为受影响目录，发 `fs:changed`。
- 前端只刷新路径匹配且正在当前面板区显示的页面，保留选中（按文件名保留存在项）与滚动位置；同一目录 120ms 内合并刷新。
- 切面板区（或切工作区）时对新露出来的面板目录重新列一次：不在当前面板区的时候没有监听，缓存可能已经过期。

### 9.3 复制 / 移动

1. 两条入口：`F5`/`F6` 搬到**另一个面板**（目标 = 当前面板区里的 `prevFocus`，右键「复制到 ▸ / 移动到 ▸」可以显式挑目标，只有一个目标时直接写「复制到「目录名」」）；剪贴板 `⌘V` 搬到**焦点面板的当前目录**（见 §9.4）。单面板时 `F5`/`F6` 提示先分栏。
2. 前端拒绝「源 = 目标」与「目标是源的子目录」；Rust 入口再校验一次（绝对路径、源存在、目标不落在源子树内）。
3. 预扫描总量（`op:progress.phase = scan`）。`policy` 取自设置页的「冲突处理」（默认每次询问）：`ask` 发 `op:conflict` 挂起该 op 等 `op_resolve`；`replace` 覆盖；`skip` 跳过。
4. 目录与目录同名时**递归合并**（复制与移动都是，与 Finder 一致）：把源里的每一条搬进目标，冲突留到具体子项再问；移动时被「跳过」的子项留在源里，源目录因此删不掉也不报错。只有「文件 ↔ 目录」或「文件 ↔ 文件」才走冲突解析，「替换」不会整棵删掉目标目录。
5. 单文件同卷走 `clonefile`，失败后小文件用 `fs::copy`（内部即 `copyfile`，元数据完整），大文件 1MiB 分块并每 100ms 或每 8MiB 报进度，结束时补权限、时间戳与扩展属性（Finder 标签）。分块循环**每块之前查一次取消**：几十 GB 的文件点取消立刻停，已经写出去的那块保留。
6. 移动 = 同卷 `rename`；跨卷（`EXDEV`）走复制 + 删除源。
7. `op:done` 后刷新源/目标目录并选中新条目；取消不回滚已写入部分。失败与取消也会把 `created` 里**已经落盘的部分**带回前端——监听是 `IgnoreSelf`，不刷新就永远看不见这些半成品。所有文件操作在 Rust 侧串行执行（全局一把锁），保证不会有两个操作同时写同一个目标目录。
8. **同目录粘贴**：复制到自己原来所在的目录时，Rust 在冲突解析**之前**先判 `src == dst` 并强制改名（`报告.html` → `报告 2.html`）——否则冲突策略是「替换」时会先删掉源再复制，等于删文件。剪切到原目录由前端拦下（提示「已经在当前目录」），Rust 侧同路径 `move` 是无操作。

### 9.4 文件剪贴板、系统互通与撤销

- **两半**：内部剪贴板 `store.clipboard = { mode, paths, pbCount }` 只活在内存里，`pbCount` 是写进系统剪贴板那一刻的 `changeCount`；系统那份 `store.systemClip = { changeCount, paths }` 由 Rust 每 500ms 看一次 `changeCount`，变了才读文件 URL 并推 `clipboard:changed`。启动时先 `clipboard_read` 一次，第一次 ⌘V 就能用。
- **有效剪贴板**（`ui/src/clip.ts`）：内部优先——只有系统剪贴板仍是本应用写进去的那一份（`pbCount === systemClip.changeCount`）才算数；对不上说明别人动过，内部作废（剪切态跟着消失），改看系统里的文件，且系统来源一律按**复制**处理。
- **复制 / 剪切**：`⌘C` / `⌘X` 收下焦点面板的选中项，同时把绝对路径写进系统剪贴板（`clipboard_write`，复制语义），`pbCount` 与 `systemClip` 用返回值对齐；连续复制时只让最后一次写入的结果落进状态，写入还在路上收到的事件不判过期。
- **粘贴**：`⌘V` 把有效剪贴板搬进焦点面板的当前目录。粘贴这一刻再 `clipboard_read` 一次，不吃轮询的旧快照；剪切＝移动、复制与外部来源＝复制，策略照设置页的「冲突处理」，目标面板刷新并选中新条目（沿用 `pendingSelect`）。剪切到原目录拦下，复制到原目录交给 Rust 变「保留两者」。
- **清空**：复制粘贴后保留；剪切粘贴成功后清空内部剪贴板，并且在仍是系统剪贴板所有者（`pbCount` 仍等于当前 `changeCount`）时一并清空系统剪贴板——否则再按一次 `⌘V` 会把这批文件又复制一遍。
- **剪切态**：意图是「剪切」时，这些路径在每块面板里都淡一档（`.row.cut` / `.tile.cut`，按路径判定，与它出现在哪块面板无关）；选中底色不参与变淡。
- **撤销**：`ui/src/undo.ts` 的 `buildUndo` 由一次**成功**的操作反推一条反向指令，`⌘Z` 或操作完成 toast 上的「撤销」把它当普通 `fs_op` 再跑一遍——复制 → 把目标目录下新建的顶层条目移进废纸篓；移动 → 搬回原目录；重命名 → 改回原名；新建文件夹 → 移进废纸篓；移到废纸篓 → 用 `op:done.created` 里的落点搬回原目录。栈深 20，撤销本身不入栈，不做重做；反向搬运固定用 `ask`，不跟随设置里的冲突策略（纠错时冲突必须让用户看见）。失败的 op 不进栈，但前端照样按 `created` 刷新目录；`trash` 部分失败时 `created` 是「已经进废纸篓的那几项」，撤销据此能搬回来。
- **编辑菜单的加速键**：`⌘Z`/`⌘X`/`⌘C`/`⌘V` 先到系统菜单，这四项因此不是系统预置项，而是 `main.rs` 里的自定义项：`dispatch_edit` 按 `AppState.editing` 分派——焦点在文本输入框里就沿响应链执行原生 `undo:` / `cut:` / `copy:` / `paste:`，否则发 `menu:edit` 给前端处理文件。`editing` 由前端在 `focusin` / `focusout` 时用 `set_editing_focus` 上报。

### 9.5 重命名

校验非空、不含 `/`、不含 `:`、≤255 字节；同名目标已存在时报错。只改大小写（NFC + 小写折叠后相同）时走「临时名 → 目标名」两步，适配大小写不敏感卷。

### 9.6 废纸篓

`NSFileManager.trashItemAtURL`，成功后刷新列表；失败按 NSError 映射 `NotFound` / `PermissionDenied` / `Io`。它同时回报条目落在废纸篓里的实际路径（系统可能改名成 `name 2`），`core::ops::trash` 按入参顺序放进 `created`，撤销靠它把条目搬回原目录。

### 9.7 面板区、分栏与关标签

- **标签与面板 1:1**：每条标签就是一块面板，页面只出现在一个面板里。
- **右侧分栏（`⌘D`）**：复制焦点页（同路径、同历史、同视图与排序）为临时标签，把当前面板区的焦点叶子替换成 `split(dir=row)`，`focused = 副本`。别的面板区完全不动。
- **下方分栏（`⌘⇧D`）**：同上，`dir=col`。可以一直嵌套，面板数不设上限；每次改树后按叶子数重算比例，面板等宽。
- **新建面板区（侧栏末尾的「＋ 新建面板区」行 / `⌘T` / 非目录页面板菜单）**：按设置里的模式造页面，`groups.splice(activeGroup + 1, 0, pane(页))` 插在当前面板区之后，`activeGroup += 1`，焦点落在新页上。模式五种：`current`（`clonePage` 焦点页，默认）/ `home`（主目录）/ `agent`（`makeAgentPage`，来源页记回 `prevFocus` 供 `launchDirOf`）/ `welcome`（`makeWelcomePage`）/ `path`（`newGroupPath`，用时查一次 `ipc.isDir`）。焦点不是目录页、自定义路径为空或不可用 → 落欢迎页（`isDir` 失败时 toast 说明）；任何页面上都能新建，没有「先切到目录标签」的校验。
- **欢迎页独居**：它只出现在新建面板区那一下（独占一个面板区）。之后同一面板区里再进面板——`openAgent` / `openEditorPage` / `openResultPage` / `openDirPage` 的非目录页分支统一走 `splitIntoGroup`，`splitToPath`（「在分栏中打开」）也先过同一道 `welcomeGivesWay`：焦点是欢迎页时删掉欢迎页、这块面板原地换成新页（焦点跟过去），不是分栏；所以欢迎页不会和别的面板并排。
- **点侧栏标签**：在当前面板区 → 只切焦点；在别的面板区 → `activeGroup` 切过去并聚焦那块面板；已关闭的固定标签 → 新建一个只有它的面板区。
- **最近两块面板区对跳（`⌘E`）**：每次渲染在 `main.ts` 里记下当前面板区（按引用记，最多两块；重排、拖动都跟着走）；按键时 `recentGroupIndex` 跳过当前那块，取另一块还在 `groups` 里的下标再 `activateGroup`。只有一块、另一半已被关掉、或刚换过工作区（另一半不在当前 `groups` 里）就不动作。
- **关标签（`⌘W` / 侧栏 × / 面板菜单）**：从它所在面板区摘掉那块面板；临时标签连页面一起删除；固定标签只从面板区移出，页面复位到固定路径（历史清成一项、目录缓存/选择/过滤清掉），行保持正常亮度、不上色。焦点先落同一面板区的相邻面板（先序下一个，没有就上一个）；当前面板区的面板全关掉 → 整个面板区消失、焦点顺延到下一个面板区第一块（没有下一个就上一个）；一个面板区都不剩 → 顺延侧栏里下一个还没显示的固定标签（给它新建面板区）；一个标签都不剩 → 打开 home（复用已有的 home 页面，没有才新建）。允许关掉最后一块面板。
- **固定 / 取消固定**：固定时记 `pinPath = 当前路径`、`pinName` 清空；取消固定清掉两者。`pinned=true` 时这枚行按固定先后占位；`pinned=false` 时若还有面板就留在面板区里当临时标签，已关闭的固定标签取消固定后没有面板可待、直接从侧栏移除。固定标签不设新增入口：目录行右键「固定到侧边栏」按固定路径去重（已有同固定路径的固定标签就复用，「路过」不算），其次复用已打开的临时标签，最后才新建一条未显示的固定标签；面板与标签菜单里同一个「固定到侧边栏」固定光标所在的那个页面，已固定时换成「取消固定」。右键固定标签 →「重命名」就地输入，清空回默认名。默认固定标签的「取消固定」等价于关掉设置里对应开关；卷标签不给「取消固定」，卷插着就有标签、拔掉就消失。
- **单栏**：只把当前面板区收敛成一块面板（`groups[activeGroup].node = pane(focused)`），同区其它临时标签连页面一起关掉，被收掉的固定标签同样复位到固定路径；别的面板区不动。
- **撑满（面板头 ⤢ / ⤡）**：只是**不画**同区其它面板——布局树、比例、各面板的滚动与选中都不动，所以恢复是免费的。它只作用当前面板区，且只活在这趟运行里（不写 `state.json`，重启回分栏）；撑满着的时候 `data-count` 按 1 算，不画焦点框。同区还有面板被藏着，指引就长在那块面板自己的工具区里（`panehead.ts` 的 `paneChromeHTML` 吐出「指引 chip + ⤢/⤡ + ×」）：chip 写「已隐藏 N 块」，整块可点、点一下都放回来，被藏的名字进 tooltip——不另起横条，撑满本来就是为了多看内容。工具区窄于 470px 时 chip 先收掉「显示全部」四个字，只留「已隐藏 N 块」（`@container ph`）；宽不够时该被截的是面包屑。撑满状态记的是「面板区 + 那一块 + 当时整块面板清单」：面板区里多一块、少一块（分栏、开 Agent、开结果面板、关标签）就自动结束，新面板不会一出生就被藏起来；切到别的面板区不算结束，切回来还是撑满的样子。焦点挪到同区另一块（点侧栏里那枚藏着的标签）时撑满跟着换过去；撑满期间「单栏」不列，搬运目标按 0 个算，`F5`/`F6` 先恢复分栏再搬——不往看不见的面板里放文件。只有一块面板的面板区没有可撑满的东西，那枚按钮不渲染。
- **侧栏顺序**：顺序由拖动改，没有额外的顺序字段——固定标签的顺序就是 `pages` 里固定标签的先后（锚行连同它下面那串同组标签算一个单位），面板区段顺序就是 `groups` 的顺序（只有没有固定标签的组在这一段）。`movePinnedTo(ws, id, index)` 只重写 `pages` 里固定标签占的那几格，其余页面的位置不动；`moveGroupTo(ws, from, index)` 重排 `groups`，`activeGroup` 跟着原来那块走（拖动不切区）。落点按指针在源所在段里落在哪个块的中线之上 / 之下算，跨段一律不落；手势在 `main.ts` 的 `wireTabDrag`：4px 阈值、跟着指针的幽灵、落点线（位置用 `transform` 写，换格时滑过去）、拖到侧栏上下边缘自动滚、拖完吞掉一次 click，松手才 `scheduleSave()`；重排后用 FLIP 让每块从旧位置滑到新位置（重画前后按锚行 / 组首行认人，`data-group` 是下标不能当身份），取消时幽灵飞回原位。默认固定标签的同步只补删、不重排（新补的接在最后一个默认标签之后）。切换面板区只换渲染内容。
- **面板区颜色**：每个面板区带蓝/紫/橙/绿/粉之一的浅色，建区取未用色；侧栏标签的底色与选中的着重（左缘满高 2.5px 边）都取自它。
- **复制目标**：`prevFocus` 每次焦点变化时更新，且总在当前面板区里；`F5`/`F6` 用它，右键菜单可以显式指定目标面板。
- **切工作区**：整套 `pages`（含 pinned）/ `groups` / `activeGroup` / `focused` / `prevFocus` 随工作区切换；只重建当前工作区的监听集合。
- **状态区**：焦点、路径、选中、工作区、面板区数与面板数、进行中的操作变化时重绘，只读；多于一个面板区时显示 `N 面板区 · M 面板`。
- 以上都是纯内存状态迁移，`layout.ts` / `workspace.ts` 里实现为纯函数，`vitest` 覆盖不变量。

### 9.8 设置页

- **打开**：`⌘,` 或侧栏底部齿轮。工作区里没有设置页就新建一条临时标签，并为它新建一个**只装它的面板区**（插在当前面板区之后、切过去）；已经打开（任一面板区）就切到那个面板区并聚焦。设置页永远独占一块面板区，不与目录并排。每工作区至多一个。
- **关闭**：面板头的 `×`（所有面板都有，设置页同样）、标签 `×`、`⌘W`。按临时标签的规则处理：它那块面板区随之消失，焦点回到打开前站的地方；没有面板区可回时按关标签的顺延链走。
- **分栏**：`⌘D`/`⌘⇧D` 对设置页拒绝并提示；要并排就只能再开一个目录面板，设置页不参与分栏。
- **守卫**：焦点在设置页时，`⌘[`/`⌘]`/`⌘↑`/`⌘⌫`/`⌘⇧N`/`↵`（重命名）/`⌘↓`（打开）/`空格`/`⌘A`/`↑`/`↓`/`/`/`⌘F` 静默失效；`⌘D`/`⌘⇧D` 与浮层里的「隔壁分栏」都拒绝（它独占一块面板区），`F5`/`F6` 提示没有文件可搬；`⇧⇧` 浮层本身可用，「路径与文件」组只出记忆目录，选中哪条就把这一页换成那个目录页。状态区换成 `⚙ 设置` + 工作区 + 面板区数与面板数，不显示路径、项数与容量。
- **落库**：改动立即生效并写入 `state.json`（400ms 合并）。主题只切 `html[data-theme]`；应用图标立刻改 Dock（沿用上一次的选择：退出后回到安装包图标，下次启动再应用一次）；隐藏文件开关重列当前面板区的目录面板；行间距 / 字号 / 字体只改 `:root` 的 CSS 变量，行间距多一步重画行（绝对定位的 `top` 与 `.rows` 高度按旧行高算过）；字体行是只读值 + 箭头：点开的下拉顶部有搜索框（打开即聚焦），回车与点选生效；检测不到的名字在列表末尾给一条「使用…」，提交后输入框下面提示会退回默认。默认视图与排序只影响之后新开的目录页。
- **重置**：确认浮层 → Rust 删 `state.json` 与 `state.json.bak` → 前端冻结保存（清掉已排队的写回）→ 提示重启生效。

### 9.9 拖放

- **手势**：`pointerdown` 记下按在哪个条目上，`pointermove` 超过 4px 才算拖动（所以点击、双击、行内重命名都不受影响）；拖动开始的一刻若该条目不在选中集里，先把它单选。`pointerup` 落在落点上就发 op，`Esc`、窗口失焦、`pointercancel` 都取消。拖动结束后紧跟的那次 click 被吞掉，免得把多选打回单选。
- **落点**：DOM 上凡是能接的地方都带 `data-drop`，以及 `data-drop-dir` / `data-drop-pane` / `data-drop-trash` 之一。面板空白的 `data-drop-dir` 在 `paintPathbar` 里跟着当前路径更新——原地导航（浮层选中的目录、面包屑、后退前进、侧栏）不重建面板 DOM，属性不能只在渲染时写一次。指针位置用 `elementFromPoint` 加 `closest('[data-drop]')` 命中。`ui/src/drag.ts` 的 `resolveDrop` 决定「是不是落点、移动还是复制」：同目录、自身子树、源面板的空白一律返回 null（不高亮、不报错）；废纸篓固定 `trash`，忽略 `⌥`。
- **提交**：移动 / 复制 = 一个 `Copy` / `Move`（`destDir` 是落点目录），策略取设置里的「冲突处理」；废纸篓 = `Trash`。所以进度、取消、冲突弹窗、撤销都直接复用。
- **选择**：拖动开始时给 `<html>` 加 `drag-lock`（`html.drag-lock * { user-select: none !important }`）并清掉已经起头的选区，松手或取消时摘掉。否则从行上按下再往外拖，WebKit 会沿路径把其它行的文字一起框进选区。行与瓦片本身也带 `user-select: none`（输入框除外）。
- **视觉**：拖影是 `body` 下一个固定定位的块（`pointer-events: none`，不挡命中判定）。**拖单个条目时是它自己的图标**：把源行里的 `.ficon`（`.app` 是系统图标 `<img>`）克隆进一块 40px 的小卡，`⌥` 在右下角出一枚 `+` 角标，落在废纸篓只把卡片描边转危险色、图标本色不动；**多选才是深色胶囊**，文案 `移动 N 项` / `复制 N 项` / `移到废纸篓`，换字时交叉淡入。源条目 45% 透明；落点加 `.drop-hot`（面板是内描边 + 浅底，废纸篓转危险色），颜色过渡只在拖动期间挂上（`html.drag-lock` 作用域），平时不拖慢列表悬停；列表指针距上下边缘 24px 内自动滚 10px。
- **动效**：拖动相关只用一条缓动与三档时长（`--ease` 与 `--d1/d2`，110 / 160ms）：拿起淡入、落点与落位收尾；搬 / 拷成功的 `created` 行由 `markFreshRows` 打标、`list.ts` 消费，第一次画出来时带 `.enter` 做 2px 上浮淡入。`prefers-reduced-motion: reduce` 下三档归零，FLIP 与幽灵回位直接跳过。
- **从 Finder 拖入**：`getCurrentWebview().onDragDropEvent` 的 `enter` / `over` / `drop` / `leave` 给物理坐标与绝对路径，除以 `devicePixelRatio` 得到 CSS 坐标后走同一套命中与高亮；`drop` 固定按复制提交。另在窗口上拦掉 `dragover` / `drop` 的默认行为，防止 WebKit 把拖进来的文件当导航。**不用 HTML5 拖放**：Tauri 开着原生拖放处理时 WKWebView 的 drag 事件不可靠，而页内与 OS 两条路各自有一条干净通道。
- **越界交给系统**：指针越出窗口内容区（`ui/src/drag.ts` 的 `outsideWindow`：`x <= 0 || y <= 0 || x >= 宽 || y >= 高`，压在边界上也算）或 `documentElement` 收到 `mouseleave`——两条信号谁先到谁生效——就把这一拖交出去：撤掉幽灵与落点高亮、摘掉 `drag-lock`、状态区写「交给系统 · 移动/复制 N 项」，再 `drag_out(paths, ⌥)`。交接只做一次，之后指针归系统：本应用不再画幽灵、不再找落点，松手也不发 `fs_op`。
- **源侧只声明一个操作**：`drag::start_drag` 的 `DragMode` 是 `Copy` 或 `Move` 二选一，落到 `NSDragOperation` 的一个掩码上，在越界那一刻按 `⌥` 定死——越界之后再按 `⌥` 只会被 Finder 忽略。拖影用 `NSWorkspace.iconForFile` 取系统图标（48pt）转 TIFF，交给 `drag` 的 `Image::Raw`；多个条目共用同一个拖动框，所以多选看起来只有一个图标，没有数量角标。
- **交出去之后没有结果可拿**：系统只回报放没放下（`DragResult`），不回报放到了哪、是搬还是拷。所以这条路径不搬文件、不弹提示、不进撤销栈：`drag:end` 到达时收摊并用 `reloadMatching(源目录)` 立刻重列，实际变化由 fsevents 与重列体现。
- **自投防重**：会话活着时窗口收到的外来文件拖入就是自己这一拖（WebView 同时是 OS 的 drop 目标），一律忽略；否则「拖出去又拖回来」会被当成从 Finder 复制进来，凭空多一份。
- **起不来就收尾**：主线程上拿不到窗口或画不出图标时立刻发 `drag:end`，前端不会停在「交给系统」。

### 9.10 简介

- **形态**：右侧抽屉卡片（宽 336，右上角内缩 12，高度跟内容走、超高才自己滚），浮在面板区之上、不参与布局预算。`.main` 是它的定位父级，`z-index` 在面板之上、菜单与浮层之下。
- **入口**：`⌘I`、工具栏显示组的「ⓘ」（`aria-pressed` 跟开关走）、面板菜单、行右键；`Esc`、× 与再按一次 `⌘I` 收起。**点抽屉外不关**——开着的时候换选中只换内容，否则来回挑条目就没法比。开合状态不进 `state.json`。
- **跟谁**：焦点面板的选中项。没有选中就显示这个目录本身（路径 / 项数 / 可用空间）；焦点切到设置页时抽屉直接收起（设置页没有目录可讲）。切面板、切面板区照旧跟焦点。
- **字段**：名称与种类（`kindLabel`，与列表「种类」列同源）、大小、修改时间、创建时间（`Entry.born_ms`）、位置、符号链接指向、权限（`readonly`）。多选是「N 项 + 数量角标」+ 种类摘要 + 合计大小；底部动作按选中项给：复制路径恒有，「在 Finder 中显示」只在 0/1 选中时给（多选揭示哪一条都不对），「在终端中打开」只给目录。
- **目录大小**：`measure_sizes(paths, requestId)` 流式算，**点「计算」才发请求**——打开抽屉与切换选中都不自己起遍历（走完整棵树是几十秒级的活，不能因为顺手点了两下就开扫），换选中时把在跑的那个 `cancel` 掉。前端**一次只发一个目录**，结果按 `路径|目录自身 mtime` 缓存（会话内，目录变了 mtime 就变、自动重算），缓存命中的不再给按钮。进度条是**不定长**的——遍历前不可能知道总量，所以不画百分比。停止保留已经算到的数字（`cancelled` 也带累计值），「重新计算」把停下的那批丢掉重来。
- **搜索态**：照常显示选中那一条（行身份是完整路径，「位置」取父目录），底部动作照给（复制路径 / 在 Finder 中显示 / 目录再加在终端中打开）。
- **拖放**：拖动一开始抽屉加 `.peek`（`pointer-events: none` + 淡出），松手恢复，免得它盖住的那块面板落不下去。
- **遍历口径**：`measure` 不剪枝、不过滤隐藏（用户问的是「占多少字节」，少算一块就是给错数），符号链接按链接本身算 0 字节（与列表一致），包（`.app`）照常进去数。进度每 ~150ms 报一次，取消在条目之间检查。

### 9.11 搜索

这条链路有两个入口，走同一套规则与同一个 IPC：目录页过滤框里的 `⌘↵`（进入搜索态，结果铺在面板里），以及 `⇧⇧` 浮层末尾那行「在子目录中搜索」（结果流进浮层，不换面板内容，见 §9.18）。

1. 过滤框里按 `⌘↵` → 以当前目录为根、当前输入为词，新 `requestId` 进入搜索态；上一次没跑完的搜索先 `cancel` 并标记过期。
2. Rust 用 `ignore::WalkBuilder` 遍历：`standard_filters(false)` 关掉 `.gitignore` 与隐藏过滤（语义与列表一致）、`hidden(false)`、`follow_links(false)`、`sort_by_file_name`（顺序稳定）、`add_custom_ignore_filename(".bayignore")`。`rules` 参数（前端的全局规则文本，空串＝不过滤）由 `GitignoreBuilder` 解析成内存里的 `Gitignore`（`case_insensitive(true)`、写错的一条只作废它自己）。`filter_entry` 只做三件事：取消检查、包（`.app` 等）不进入、命中规则的目录不进入并把路径记下来；命中的文件在遍历循环里跳过，不进结果。
3. 每个命中项仍走 `build_entry`，所以 `UF_HIDDEN`、包折叠、符号链接语义与列表完全一致；每 256 条发一批 `search:chunk`。
4. 遍历结束后对被剪掉的目录补一次命中判断（仍走 `search:chunk`），再发 `search:end`，带被跳过目录名（去重）与目录数。
5. 前端把结果边到达边追加；状态区显示「搜索中… / 已找到 N 项 · 已跳过 M 个目录」。点「显示这些目录」= 这一次不带规则（`rules` 传空串）重搜，只影响这一次。
6. `Esc` 或 × 退出：撤销在跑的请求，面板回到原来的目录列表（目录内容一直在，不重列）。
7. 结果行的身份就是完整路径，所以针对条目的动作直接拿 `Entry.path`：改名成功只改写那一行的名字、路径与扩展名（选中集跟着换），**不重跑搜索**——改名可能让它不再匹配搜索词，按 Finder 的习惯先留着；失效路径（结果出来之后被别人删了 / 改名了）不在前端预判，由 Rust 的 `NotFound` 兜底。

### 9.12 启动恢复

读 `state.json` → 逐段校验：版本必须是 1；工作区、页面、面板区任何一段不合法就只降级那一段（未知页面、重复页面、空面板区、没有面板的临时页被丢弃，单叶子切分折叠，比例保留存下来的值）；只有旧字段 `layout` 时包成单面板区、`activeGroup: 0`；`activeGroup` 越界时收敛到合法范围；`focused` / `prevFocus` 不在当前面板区时退回当前面板区第一块面板。页面缺 `kind` 时按目录页读入，设置页的 `path`/`hist` 由 `kind` 补齐；固定标签缺 `pinPath` 时回退成当前 `path`（旧文件的唯一无损解释），非固定页丢弃 `pinPath`/`pinName`/`origin`。面板区旧格式是裸面板树、新格式是 `{ color, node }`，颜色缺失或撞色时按顺序补未用色。全局设置逐项校验，非法值各回默认：主题 `system`、图标 `bay`、视图 `list`、排序 `name`、启动不收起侧栏、侧栏宽度 `246`、行间距 `normal`（20 / 24 / 28 / 34）、字号 `normal`（12 / 12.5 / 14）、字体空串（系统栈；其余字符串先清洗再存）、固定标签路径缩写 `fold`、冲突「每次询问」、默认固定标签开关全开（字段缺失按开处理；旧版「位置」总开关写 `false` 时迁移成六个开关全关）。旧文件里的 `colWidths` 直接忽略（列宽不再持久化）。启动后按 `theme` 写 `html[data-theme]`、按 `railStart` 定侧栏初始形态、把 `sidebarWidth` / 行间距 / 字号 / 字体栈写到 `:root` 的 CSS 变量（`--sb-w` / `--row-h` / `--list-fs` / `--list-ff`），强调色自定义时再写 `--accent` / `--accent-sel` / `--accent-soft`（没设就摘掉内联值，回到样式表里那对海青）；表头三列宽不写 `:root`，由 `panes.ts` 按 `pageId` 写到拖过的那块面板上，没拖过的面板读 `:root` 的 `--c-date` / `--c-size` / `--c-kind` 缺省值。设置先读回、再判工作区：一个合法工作区都没有时只降级工作区，主题 / 侧栏宽度这些偏好保留（早退只发生在设置读回之后），随后装默认工作区回到「单工作区 + 家目录固定标签 + 单面板」。**读不回来就先备份**：JSON 解析失败由 Rust 的 `load_state` 挪成 `state.json.bak`；版本不认识或结构全坏由前端 `restoreState` 返回 false 后调 `backup_state`——接着的第一次写回会把原文件整个盖掉，不备份就是静默丢掉全部布局。Agent 页与结果页的内容不在 `state.json` 里，恢复时只剩空面板骨架。

### 9.13 Agent 与翻译

- **系统提示词**：两段拼成一份，`session/new` 的 `systemPrompt`（`mode: append`，叠在 agent 自己的指令之上，不顶掉它的工具与安全约束）。前一段是**环境说明**（Bay 是什么、手上有 `bay_translation` / `bay_point` / `bay_open` 三个工具、边界在哪），写死在 `ui/src/prompt.ts`，设置页只读展示；后一段是**能力规则**（翻译怎么交付：字段口径、段落对应、`<src>/<dst>` 兜底），默认在 `TRANSLATE_RULES`，设置里可整段改（`translateRules`，空＝内置）。只有 agent 在 `initialize` 里宣告了 `sessionCapabilities.systemPrompt` 才发；没宣告就把同一段话前置到这一轮消息前面（聊天轮只带环境说明）。规则在**建会话时**落位，所以改完从下一场会话生效（面板头的刷新对话或重启）。
- **连接**：设置页「Agent」里给一条启动命令（内置预设只提供默认值，命令可以是任何 ACP 客户端）。`agent_start` 用 `sh -c` 起子进程，PATH 用一次性探测的 login + interactive shell 结果（3s 超时，从 DMG / 访达启动时才有 homebrew、fnm 这些目录），然后走 ACP 握手：`initialize` → 取 `agentInfo`（有 `title` 用 `title`，否则用包名）与 `authMethods`（人读的登录方式）→ `session/new` 带回配置项。握手完成才返回；失败把原因与子进程 stderr 的最后几行一起交给界面。**换命令会先杀掉旧进程**，上一代的收尾事件不许影响新一代的状态（`generation` 守卫）。
- **接入引导（装没装 / 能不能连，一行一个词）**：四个内置项在设置页与 Agent 面板空态都是同一张表——名称 ｜ 证据 ｜ 状态 ｜ 开关，一套词、一段渲染（`agentRowHTML`），两处不再各说一套。
  - **开关就是「用它」**：同一时刻只有一个亮。打开＝选中并连一次，关掉＝断开并清掉启动命令。「能不能连」只在开关亮着时回答：连接中… / 可用 / 需登录 / 连不上——所以握手不会在你只是打开设置页时乱跑，npx 首次的下载也只发生在你打开开关那一刻。
  - **探测（装了没）**：`agent_probe` 把每条命令的首个 token（跳过 `HTTPS_PROXY=…` 这类赋值前缀）在探测到的 PATH 上一次 `command -v` 查完，npx 系再取 `node -v`；几十毫秒、不联网、不起进程，结果缓存在前端内存里（不进 `state.json`）。进 Agent 这一页必然重探一次并丢掉 PATH 缓存，所以装完 agent 回头就有结论、不用重启 Bay；探测本身失败时那几行换成一行「没拿到结果 + 重试」，绝不停在「正在探测」。
  - **六个状态词**：本机没找到（缺 Node 也归这里，证据列写「缺 Node」）/ 首次使用会下载 / 已装 / 连接中… / 可用 / 需登录·连不上。点与词一一对应：实心绿＝能跑完，空心 accent＝要你去做一步，实心灰＝有但没连，空心灰＝本机没有，实心红＝坏了。
  - **证据列**：放剩下那一点事实——本机 CLI 的绝对路径、npx 型的 Node 版本、要你跑的登录命令、或 agent 自己报的 stderr 首行（命中「连不上」时标红，完整几行在 `title` 里）。旁边只在需要你做一步时出现一颗按钮：安装命令 / 登录命令 / 重试。
  - **`npx` 与「本机 CLI」不是一回事**：Codex、Claude Code 的包由 npx 首次运行自己下到 npm 缓存，界面只说「首次使用会下载」；DeepSeek Harness、OpenCode 必须用户自己装，未安装时给一条可复制的安装命令（预设的 `install` 字段）。**Bay 不做安装器**，也不代跑安装。
  - **需登录**：握手通了但 `session/new` 失败时把原因留在 `sessionError`，随 `agent:status` 一起下发；预设知道登录命令的（Claude Code 的 `claude /login`）就把命令摆进证据列，判不出来就只给 agent 报的 `authMethods` 与失败原文。`session/new` 失败仍然不算连接失败，第一轮 prompt 照常重试。
  - **三个入口同一份引导**：设置页的 Agent 表、Agent 面板的空态、翻译入口的兜底。空态直接列出四个预设、用同一个开关选中（选中＝写命令 + 立刻连一次），不跳设置页。
- **一轮**：`agent_prompt` 只允许一轮在跑（Rust 侧记 `turn`，重复调用直接报「上一轮还没结束」）。流式通知按内容转成 `agent:update`：`chunk`（正文增量）/ `thought`（不进卡片）/ `tool`（一行工具名）；收尾一条 `done`（带 `stopReason`，`cancelled` 落成「已停止」）或 `error`。`agent_cancel` 只对正在跑的那轮生效，发 `session/cancel`。`turn` 有四种收法：这一轮自己拿到收尾、连接结束、换 agent（`agent_start` 先 kill）、`agent_new_session`（会话都丢了，那一轮再没有收尾可言）。**没有第五种**——所以任何「前端也记着这一轮」的路径都必须与它对齐，见 §12「Agent 一轮一个」。
- **回完的提醒点**：一轮收尾（`done` 且不是 `cancelled`，或 `error`）时，若那块 Agent 面板不是当前焦点面板（在别的面板区、别的工区、被撑满藏起来都算），它那枚侧栏标签的行尾压一枚强调色圆点、`title` 追加「有新回复」；收起侧栏的窄轨里压在图标块右上角（右下角归「固定标签漂走了」那枚）。切回那枚标签即清：清点在 `renderSidebar` 一处，点标签、切面板区、切工作区、会话页跳转都覆盖到。只是前端内存里的一枚「没看过」，不落 `state.json`、不做计数。
- **断连**：子进程退出或传输错误时 Rust 清状态并只发 `agent:status{connected:false}`；前端据此把在跑的那一轮补成失败卡片再重泵队列——不补的话那张卡片永远停在「翻译中」，队列也永远堵着（`agentTurn` 不落定就不发下一条）。
- **队列与卡片**：一次 prompt 一张卡片（`待发 → 流式 → 完成 / 已停止 / 失败`），固定入口的翻译与手打对话共用。批量翻译按顺序喂、一次只发一条（ACP 一次只能跑一个 turn）。卡片按 `requestId` 挂在页面上，`agent:update` 找不到卡片就丢弃（页面重载后的迟到通知）。
- **入口**：工具栏「打开」组的 `Agent` 按钮、行菜单的「翻译」/「翻译到 ▸」、以及把文件拖到 Agent 面板上（落在正文区＝翻译，落在输入框＝引用路径）。翻译受 `translateEnabled` 总开关管，关掉后整项不出现。
- **翻译**：选中项按扩展名过滤出可翻译的，最多 20 个一批；每个文件发出去的就是一行「翻成 <语言>：<路径>」——规则不在消息里。这一轮**有成品**就把它露出来——与请求从哪个入口发起无关（右键翻译、拖到面板、对话里打一句走同一条路）；正文兜底只认打了 `<dst>` 的译文，普通回答不当成品、也不进结果历史。开的位置按 `compareOpenPlace`，开在当前面板区右侧或单独开一个面板区；用户手动关掉过一次之后，这一场对话不再自动弹。
- **结果页**：宽度 ≥640 双栏、≥420 堆叠、更窄折叠原文（三档跟着面板走，observer 在面板 DOM 重画后重新绑定）；`↑` / `↓` 逐段、`Esc` 回译文；正文只读，动作只有复制某段原文 / 译文。
- **配置项**：Agent 在 `session/new` 里报上来的东西就是全部真值（`kind` 只有 `select` / `boolean`，`category` 决定摆哪儿）；Agent 没报就不显示这些控件，前端不猜默认模型。
- **关页面**：`prunePages()` 在每次结构性改动（关标签、关面板区、单栏、删工作区）之后跑一次，按 `alivePageIds()` 把不在场的目录缓存、会话、卡片与结果文档一起丢掉。**最后一个 Agent 面板没了就同时断开 agent 进程**：与设置页关掉开关是同一套动作（`agent_stop` + 清空排队的轮次与运行态）。连接与 ACP 会话跟着进程走、不跟页面走，留一个已经没有地方显示对话的常驻进程只是白占内存。固定标签关掉后页面仍在 `ws.pages` 里，所以固定着的 Agent 面板不受这条影响——对话与进程都留着。

### 9.14 从 Finder / 命令行打开

- **入口与声明**：`tauri.conf.json` 的 `bundle.fileAssociations` 生成 `CFBundleDocumentTypes`，声明 `public.folder` / `public.directory`、`role: Viewer`、`rank: Alternate`。Alternate 让 Bay 只出现在 Finder 右键「打开方式」与「其他…」列表里，不改文件夹的默认打开者；双击文件夹仍然归 Finder。
- **收路径**：`RunEvent::Opened`（Finder「打开方式」、拖到 Dock 图标、`open -a Bay <目录>`）只取 `file://`；argv（`Bay <目录>`）只留确实存在、不以 `-` 开头的参数。两条路都排进 `open_request` 的进程内队列（不用 `AppState`：冷启动时 `openURLs` 可能比 `setup` 先到，那一刻 `AppState` 还没建好）并 drop 掉重复项，然后把窗口 `unminimize` / `show` / `set_focus`（窗口还没建好就跳过），再发 `app:open-paths`。冷启动时前端还没起，事件发不到，队列兜住这一批。
- **落地**：前端在 boot 收尾取一次、之后每收到 `app:open-paths` 再取一次；一个路径一块新面板区，复用目录行右键「在新面板区中打开」的 `openPathInNewGroup`（临时标签、插在当前面板区之后并切过去）。路径本身不是目录时（`Bay <文件>`）落到它所在的目录。

### 9.15 压缩与解压

- **入口**：行菜单一组两项，在「复制到 / 移动到」之后、「重命名」之前。`sel > 0` 有「压缩」（单选写 `压缩「名字」`，多选写 `压缩 N 项`）；只有「单选且后缀认得」才有「解压到此处」。不可用项整项不出现；不进工具栏、不给快捷键。
- **两件工具的分工**：创建单选走 `ditto -c -k --sequesterRsrc`（目录加 `--keepParent`，文件不加——对它来说 keepParent 是「把父目录一起装进去」）；多选 ditto 会直接拒绝（`Can't archive multiple sources`），改走 `bsdtar --format zip -cf`，每个源用 `-C <父目录> <名字>` 交错传，包里只留基名。解压一律 `bsdtar -xf <包> -C <落点> -v`；它是唯一一个 zip / tar / gz / bz2 / xz 通吃、还带逐条输出的工具。
- **落点与命名**：压缩落到面板当前目录（搜索态也一样），单源 `名字.zip`、多源 `归档.zip`；解压落到包所在目录新建 `<去掉后缀的名字>/`，单成员包（`foo.log.gz`、只装一个文件的 tar）按成员名的前半段起目录，免得出现 `foo.log/foo.log` 这种同名套一层。重名一律用 `pathutil::unique_name_in` 变成 `名字 2`，**从不覆盖、也不进冲突弹窗**。
- **不多套一层**：解压前先 `bsdtar -tf` 列成员，若所有成员都在同一个顶层目录下（`__MACOSX/` 是 ditto 塞的资源叉，不参与判断），就加 `--strip-components 1` 把内容直接解进新建目录；否则原样展开进去。
- **进度**：两条路给的原料不一样，界面按 `total` 是否为 0 分开画。压缩**没有总数**——ditto 与 bsdtar 写 zip 时都不报逐文件进度——所以 `run` 阶段 `total` 恒为 0，`done` 是输出 zip 每 100ms 量一次的字节数；状态栏给一根不定式条加「已写入 1.2 GB」，条子只表示「在跑」，一直涨的数字才说明「没卡死」。解压有真百分比：`total` 是 `-tf` 列出来的成员数，`-v` 每写一条打到 stderr 的 `x ` 行记一次。全阶段 100ms 节流。取消 = kill 子进程；两者都由 `ops` 的串行锁与 `op_cancel` 通道管，期间关窗与 `⌘Q` 照旧被拦。
- **列表里的「进行中」标识**：zip 与解压目录都是边写边出现在列表里的（200ms 去抖的目录监听），看起来与做完的文件没有任何区别，所以进度事件带 `target` = 这次正在创建的那一个落点（名字由后端起：唯一名、剥目录之后的目录名，前端猜不出来）。前端把它记成一张 `path → 文案` 的表，行模板查表画：图标换转圈、名字与日期淡一档、大小列换成「压缩中 / 解压中」。`op:done` 时删表项——不管写完还是半截被删掉，那一行都回到正常长相。只改长相，不禁用这一行的双击 / 拖拽 / 右键：拦这些要另造一套「半成品条目」概念，不抵。
- **半成品**：取消 / 失败时，压缩删掉刚建的那个 zip，解压删掉刚建的那个目录——两者都是本次新建、路径已确认不存在，留着只会让人误以为成功。成功时 `created` 就是这一个条目，撤销 = 移进废纸篓。
- **名字编码**：C 区域下 `bsdtar` 会把非 ASCII 名打成 `\346\227\245` 这种八进制转义，所以两个要读名字的子进程都固定 `LC_ALL=en_US.UTF-8`；解码失败（非法 UTF-8）时目录名退回包名，不把替换符写进路径。
- **失败文案**：读不了包 / 越界成员 / 不支持的格式给具体原因；工具失败取 stderr 第一行；stderr 里出现 `passphrase` 或 `password` 一律折成「需要密码的压缩包暂不支持（第一版）」。

### 9.16 编辑页

- **入口**：行右键「用 Bay 编辑」（`editText`，`open` 与 `openWith` 之间，只对单选且文本类出现）与 `⌘↵`；另外设置页「编辑器」里可以放行类型与通配，双击、`⌘↓`、`⌘O` 命中的文件就直接落在编辑页（`openEntry` 这一层分派，不再交给系统默认应用）。文本类判定在 `textfile.ts`：扩展名白名单 + 几个固定文件名（`Makefile` / `.gitignore` / `LICENSE` 之类），只认名字不读内容——每次右键去嗅探 8KB 会让菜单卡一下。真正的编码判定在 `read_text`，判不过就落到只读说明卡。
- **开在哪**：`openEditorPage` 先看当前面板区里有没有编辑页：有就换它里面的文件并聚焦，没有就按 `openResultPage` 的方式在右侧分一块。焦点给新面板，左侧目录页的选中与滚动不动。
- **三态**：同一个 CodeMirror 视图，形态只是 `Compartment` 的一层扩展——`edit` 是行号 + 等宽源码；`live` 把 markdown 标记用装饰藏起来（标题、粗斜体、行内代码、链接、引用、代码块换样式），光标所在行不藏，否则改不了那个标记；`preview` 是同一套装饰的全藏版 + `readOnly`，点击不进编辑。换形态不动撤销栈与光标。行内装饰来自 `syntaxTree` 的可视区遍历（`ViewPlugin`）；块级装饰只能由 `StateField` 出，所以围栏那两行只隐藏文字、不收起整行，跨行的表格走下面那条路。
- **语法上色**：只给「经常改的那几类」上色——`.json`（`@codemirror/lang-json`）、`.yaml` / `.yml`（`@codemirror/lang-yaml`）、`.toml`（CM5 的 toml 流式模式）、`.ini` / `.conf` / `.cfg` / `.properties`（同一个 properties 流式模式；值靠 `tokenTable: { quote: tags.string }` 补 tag——CM6 的 legacy 名映射表里没有 `quote`，不补就整段不着色）。判定在 `textfile.ts` 的 `highlightKind`（只认扩展名，出 `md` / `json` / `yaml` / `toml` / `config`），语言扩展在 `editor.ts` 的 `HIGHLIGHT_EXT` 里各建一份、跟文件走：换文件本来就要重建 `EditorState`，不用 `Compartment`。样式是一份 `HighlightStyle`，只认键 / 值 / 数字·布尔·null·日期 / 注释 / 段名这几类 tag，颜色全走 CSS 变量 `--syn-key` / `--syn-str` / `--syn-num` / `--syn-com`（四个变量块各一套，玻璃与 Islands 皮肤继承），因此落到 Markdown 上基本不命中——行内 code / 强调 / 链接仍归装饰管。其余文本与代码文件保持纯文本：Bay 是快速编辑的地方，不是写代码的 IDE，不值得为几十门语言各装一个 parser（实测这五类共 +24 KB raw）。两处已知口径：TOML 的 `[table]` 在流式模式里是 `atom`，跟布尔 / 日期同色；`.jsonc` 不上色（`//` 注释会让 JSON parser 跑歪）。
- **表格**：GFM 表格是唯一跨行的结构，整段换成一张 HTML 表（`ui/src/mdtables.ts` 的 `tableField` + `TableWidget`）。判定口径跟原型一致（`ui/src/markdown.ts`）：行首是 `|`，第二行是分隔行，之后连续的 `|` 行都是表体；代码围栏（``` / ~~~）里的管道行只是示例，不表格化。表头进 `th`、分隔行丢掉、单元格里的粗体 / 斜体 / 行内代码 / 链接转成 HTML（链接只留文字，不发导航）。实时态光标进表（点表格也把光标放进去）就撤掉这块装饰、露回源码；预览态一律渲染。列不对齐、`:---:` 的对其忽略，单元格里未转义的 `|` 会被切断——都按原型的最小口径。`StateField` 在正文改动时重扫全文，只挪光标时只重算哪几张表要露源码。
- **图片**：`![alt](相对路径)` 在实时态与预览态换成真图（`ImageWidget`），相对路径按文件所在目录展开，读字节走 `image_data`（本地文件 → data URL，一张会话内只读一次）。光标进那一行就撤回源码，`!`、方括号、地址都能改。外链（`http(s)` / `data:`）不替用户去取——一张笔记里的图不该带来网络请求，退成一枚写着 alt 的说明；读到失败、类型不认、路径不在本地，同一条说明。**漏写 `!` 的链接也画成图**：`[a.jpg](路径)` 的目标是本地文件且扩展名在 `image_data` 认得的那张表里（`ui/src/mdimg.ts` 的 `imagePathOf`，跟 `core/image.rs` 的 `mime_of` 同一份口径），就按同一枚 `ImageWidget` 渲染、同一套退回源码与失败说明；远程链接、`data:`、目标不是图片扩展名（如 `[报告](r.pdf)`、`[目录](#锚点)`）仍是链接。卡片与文档面板（`md.ts`）走另一条：不做 IO，图片（含这种链接）一律落成 `<span class="mdimg">alt</span>`。
- **任务清单**：GFM 的 `- [ ]` / `- [x]` 在实时态与预览态渲染成方框（`TaskWidget`，只读），卡片与文档面板出 `<input class="mdtask" disabled>`。改状态还是回源码里改 `[ ]` / `[x]`，不给可点的勾选框——点一下要同时改正文与撤销栈，不属于这一层的取舍。
- **存盘**：不自动写盘——正文与上次落盘不同就是「未保存」，底栏这么说、工具区的「保存」键点亮；按它或 `⌘S` 写一次。写盘带 `expectMtimeMs`：磁盘被外部改过就回 `conflict`，面板顶部出一条「载入磁盘 / 保留我的」，前者重读（撤销栈从头开始），后者带 `null` 再写一次。存盘失败（只读、磁盘满）同一条位置换成错误文案，不弹窗。
- **不许丢字**：切形态、切标签前各兜底补一次（`flushEditor`，不等结果）；会**把这块面板连同正文一起拿掉**的动作则一律等结果——关标签、快捷搜索把焦点编辑页换成目录页、同一块编辑页里换文件、单栏、删工作区、关窗与 `⌘Q`。每一处都走 `flushBeforeClose`（关窗是 `flushBeforeQuit`）：有没写成的就原地不动，顶栏提示那份文件的名字，并留一个「放弃修改」的出口（不给出口的话冲突时那枚标签就关不掉了）。关窗与 `⌘Q` 由 Rust 先拦下（`app:exit-requested`），补存没过就不退。判读只看「写成 / 本来就不用写」算过，冲突与失败都算没过（`edpolicy.ts` 的 `flushFailures`，单测覆盖）。
- **外部改动**：编辑页打开时会 `watch` 那个文件本身（同一路径多块面板按引用计数收放），`fs:changed` 命中的话给面板顶上一条横幅——标题与冲突那条同一句，按钮是「载入磁盘」，本地有改动时才多一个「保留我的」。不自动重读：光标与滚动正在这儿，替用户换正文比留着旧内容更烦人。本进程自己写的不会触发（FSEvents 的 `IgnoreSelf`），所以保存之后不会弹这条横幅。
- **状态区**：类型 · 编码（带不带 BOM） · 换行 · 行数 · `行:列`（有选区时补「选中 N」） · 存盘状态（已保存 / 未保存 / 保存中… / 磁盘上已变 / 停在外部改动上 / 存盘失败）。光标移动也会重画这一行（`updateListener` 同时看 `docChanged` 与 `selectionSet`）。
- **只读兜底**：`notText` / `tooLarge` / 读不到，面板里是一张说明卡（用默认应用打开 / 快速预览），不装编辑器。
- **键盘归属**：焦点在 `.cm-editor` 里时，只有三个窗口级组合键归 Bay——`⌘W` 关标签、`⌘S` 存盘、`⌘\` 收侧栏；其余按键一律还给编辑器：打字、`⌘Z` 撤销、`⌘A` 全选、`⌘F` 在文件里找（编辑器自己开搜索面板）都不该落到文件操作上。`⌘S` 按焦点面板分派：编辑页里是存盘，别的页面仍是收侧栏。编辑器自己另外吃掉三个键（`Prec.high`，压过 `defaultKeymap`）：`Tab` / `⇧Tab` 缩进与反缩进（不吞掉 Tab 就会把焦点跳出面板，列表与代码都没法缩）；Markdown 里回车按上一行续列表项、退格删掉行首标记（`insertNewlineContinueMarkup` / `deleteMarkupBackward`）。预览态一条都不绑——那一态 `readOnly`，按 Tab 该走无障碍焦点。
- **面板工具区**：左面包屑是文件所在目录 + 文件名；右侧按类型出东西——「保存」（没有未存内容时禁用），Markdown 三段（编辑 / 预览 / 实时），`.json` 一个「格式化」（`JSON.parse` 过了才重排成 2 空格 + 末尾换行并落盘，不过只提示、一个字节都不动），其余文本只有一个 ⋯。换文件之后只重画这一小块，不整块重建（会连带 CodeMirror）。
- **重建面板 DOM 时**：`renderPanes` 会整块重画面板树，编辑页的视图是活对象——重建前摘下来、重建后挂回去，撤销栈、光标与滚动都在；摘下来时如果焦点在编辑器里，挂回去之后要还给它。
- **清理**：页面被关掉（`prunePages`）时先补一次存盘再销毁视图——上面的守卫已经把「写不成就别关」拦在前面，这里只是兜底；`state.json` 里的编辑页读回后按路径重新读盘。

### 9.17 框选

- **起手**：只在列表 / 图标的空白处按下才起框——按在条目上是拖文件，按在表头是排序 / 拖列宽，空态卡片与按钮各管各的。挪过 3px 才成框，不到就是「点空白」，照旧清空选择。
- **组合键**：`⌘` 起框并进按下前的选择；`⇧` 从锚点那条按列表顺序扩到框到的最远一条（框缩回去也跟着缩）；两个一起按时按 `⇧` 算，找不到锚点就退回普通框选。合成规则是 `ui/src/marquee.ts` 的 `pickSelection`，纯函数，`ui/test/marquee.test.ts` 覆盖。
- **坐标**：起框时把条目位置量一次、存成列表内容坐标（`getBoundingClientRect` 减列表矩形再加 `scrollTop`），之后每帧只做矩形相交、不再读布局；虚滚动新露出来的行按需补量。框也画在内容坐标里，所以滚动时框和条目一起走、不会跟指针脱节。
- **边缘**：指针进列表上下缘 24px 内按距离加速自动滚动（最贴边一帧 18px），滚到头就停；指针不动也不再重算。
- **收尾**：松手保留选择；`Esc` 与 `pointercancel` 把选择还原成按下前的样子。两种情况松手后紧跟的那次 click 都被吞掉——它不是「点空白」，否则刚框好的会被立刻清空（下一次 `pointerdown` 复位这个标记）。
- **不参与的地方**：分栏视图不做（那一栏的「选中」决定右边开哪一栏，和一次框住好几条打架）；目录填满一屏时没有空白可起框（Finder 同理）。
- **视觉**：框是 `.list` 里一块绝对定位的 `.marq`——1px accent 描边加极淡 accent 填充，外面再垫一圈白微光（`--marq-halo`）。框里那些行会立刻变成深青色的「已选中」，纯 accent 描边压在上面几乎看不见，微光让亮暗两套主题里都读得出来。它跟指针 1:1 走，所以不给过渡。

### 9.18 快捷搜索浮层（⇧⇧）

一个浮层接管四个入口：前往路径、当前目录里的文件、设置项、命令。键盘是**双击 ⇧**（400ms 内两次 `keydown`、忽略长按重复与输入法组合、中间夹了别的键就作废），鼠标是侧栏顶部那颗「搜索 ⇧⇧」按钮。`⇧⇧` 只负责开，关是 `Esc` 或点浮层外面——不做开关切换：`keydown` 一旦被重复派发，切换式逻辑会开一下又自己关掉，症状正是「按了没反应」。原来侧栏那颗常驻的「前往路径 `⌘K`」输入框连同 `⌘K` 一起取消。

- **四档页签**：`全部`（分组混排）/ `路径与文件` / `设置` / `命令`，第一项是「全部」。`⇧Tab` 换一档（首尾相接），`Tab` 让给补全。`↑`/`↓` 跨分组连续走，`↵` 执行，`Esc` 关。
- **两种输入模式**，按第一个字符分：
  - 普通词＝z 式：候选是**记忆目录**（`state.json` 的 `visited`，子序列模糊 + 访问次数 + 30 天衰减的新近）与**当前目录的直接子项**（`viewOf().entries` 已经加载好的那份）。两者都在内存里，敲字不碰磁盘。
  - `~` 或 `/` 开头＝路径补全：问一次所在目录的直接子项（自己发一个 `list_dir` 请求、自己收批次，与面板的请求互不干扰），前缀匹配、目录优先；`Tab` 把选中项补进输入框，目录补到结尾斜杠，接着能继续往下打。同一个目录只问一次。隐藏项一直问得到（后端 `show_hidden` 传 `true`），只在这一段自己以 `.` 开头、或面板开了「显示隐藏文件」时才当候选，`~/` 不会被一串点开头的目录占满。全角 `～` 进框即换半角（等长替换，光标不动）。
- **在哪做由修饰键决定，做什么由条目决定**：目录 `↵` 在当前面板进入、`⌘↵` 隔壁分栏、`⇧↵` 新面板区；文件 `↵` 按默认打开规则（设置放行的类型进编辑页，其余交系统）、`⌘↵`/`⇧↵` 在那个位置打开它所在的目录并选中它（列表到货后补一次选中，靠 `pendingPick`）。当前面板不是目录页（设置 / 会话 / 欢迎 / Agent）时「当前面板打开」把那块面板换成目录页，分栏则按独居页的规则拒绝。
- **递归不自动跑**：列表末尾固定一行「在子目录中搜索「…」」，按下才发 `search`（根＝焦点面板的当前目录、规则＝`searchRules(false)`），结果按 `search:chunk` 流式并进同一组；改一个字立即 `cancel` 并退回零 IO 层，跑过一次的位置换成一行「命中 N」的回执。没有 debounce——判断权在人手里，不在计时器手里。
- **设置组**复用设置页那套模块表（`settingsHits()`，打开浮层时取一次，之后在内存里过滤）。空输入只给标了 `pinned` 的常用行（模块表里就地标注，八条），组头右侧写「共 N 项 · 输入关键词」；一打字就回到全量。执行时切到那一页、清掉页内搜索，把那一行滚到眼前闪两下（内描边加淡底，首尾行跟卡片同圆角，1.4s 后自己消失）。
- **命令组**复用动作表：`commandNodes(menuContext(page), PALETTE_COMMANDS)` 拿到与菜单同一份文案、快捷键与可用性，执行走 `runAction`。

## 10. 交互与快捷键


| 区域 | 交互 |
| --- | --- |
| 导航区 · 工作区 | 点开菜单：重命名、复制工作区、新建工作区、配色、删除；双击直接改名 |
| 导航区 · 搜索 | 一行「搜索 ⇧⇧」按钮，点开快捷搜索浮层（鼠标入口）；键盘是双击 `⇧`，四种类型的候选、补全与递归规则见 §9.18 |
| 固定标签 | 按固定先后占住自己的行，开 / 关不挪位；关着时整行不上色、没有 ×，点它原地加组色并重开一个只有它的面板区；开着时底色是所属面板区的浅色，选中时整行加一层同组色、左缘一条满高组色边，行尾标它所在面板区的 `⌘N`，行里多一枚图钉标记（它下面可能跟着同组的临时行）；漂移时显示「固定名称 ｜ 缩写后的当前路径」；× 在悬浮或选中时才出现；右键「切换到这个标签 / 在新面板区打开 / 重命名 / 取消固定 / 关闭标签 / 在 Finder 中显示 / 在终端中打开」；不设新增入口（固定走标签右键或面板 ⋯「固定到侧边栏」）。默认固定标签同理，只是「取消固定」变成关掉设置里对应开关，卷标签没有「取消固定」 |
| 临时标签 | 贴着所在面板区的锚行显示，或整段排在固定标签之后；标签带 ×；每组第一行（有固定标签的组是锚行）行尾标它的 `⌘N`（多于一块面板区、且组号顺序在 1–9 时才有）；点击切到它所在的面板区；右键「切换到这个标签 / 在新面板区打开 / 固定到侧边栏 / 关闭标签 / 在 Finder 中显示 / 在终端中打开」；设置页也是临时标签（齿轮图标，名称固定「设置」）。列表不放任何说明文字，空着就是空着 |
| 窗口工具栏 | 五组：文件（新建 / 重命名 / 删除 / 复制路径）→ 搬运（主键复制到默认目标，下拉选目标并区分复制/移动）→ 分栏（右侧 / 下方）→ 打开（终端 / 编辑器 / Agent；终端打开当前目录，编辑器优先打开选中的单个条目，Agent 打开或聚焦 Agent 面板）→ 显示（刷新、列表·图标·分栏分段、排序菜单、显示隐藏文件开关、简介开关 ⓘ）。没有选中项时重命名、删除、搬运、翻译灰掉；没有第二个目录面板时搬运灰掉；没装编辑器时编辑器按钮灰掉；焦点是设置页 / Agent 页 / 结果页 / 欢迎页时只留上下文标签（那几页没有列表，隐藏文件与简介都不出现）。内容区 ≤ 700px 时收紧按钮与间距，不隐藏控件。按钮的悬停提示是 `#rtip` 气泡（`data-tip`，120ms 出，贴在控件下方、贴窗口底时翻到上方），不用系统原生 title。工具栏与侧栏顶部的空白处都是窗口拖动区：按住拖动窗口、双击缩放，按钮与输入框照常点；收起上下栏之后拖动区只剩侧栏顶部那条 |
| 分栏视图 | 一个面板里横排路径的每一级：栏链 = 祖先链（由页面自己的路径与历史推出，最上层取历史里第一个还是当前路径祖先的那一项）+ 选中目录的那一栏，`⌘D` 之类的分屏不受影响。**当前目录那一栏**（带目录名表头、`.cur`）行为与列表完全一致（单击选中、双击 / `↵` 打开、右键行菜单、拖放、过滤、排序），并且**选中一个目录时右侧立刻捎出它的内容**（选中仍留在那个目录上，选文件 / 多选不捎）——这一栏是「往下看一眼」，点里面的项才真的进去。当前目录以外的栏（祖先栏、捎出来的那一栏）是只读快照：左键 / 右键一处 = 跳到那条分支，目录就进去（路径换成它），文件就把路径换成它所在的那一栏并选中它。核对方式看颜色：引出下一栏的那一项是浅强调底（你在里面），真正选中的一项是实强调底（你选中了它）。`↑`/`↓`/`Home`/`End`/`⌘A` 只作用于当前栏；`←` 收一栏（`⌘↑` 同义），`→` 进选中的目录。面包屑、后退 / 前进、`⌘↑`、切视图都不改语义：切回列表看到的就是当前目录那一栏。栏不够铺满面板时最右一栏吃掉剩余宽度（不留空白条），栏多到溢出时它回到本来的宽度、由面板横向滚。每栏各自纵向滚，重画（选中变化、别的栏到货）按栏名记下再贴回滚动位置，不会跳回顶部。整栏都是拖放落点，拖动只从当前栏的行起步；搜索态在分栏里仍是占满面板的结果列表 |
| 列表表头 | 三条竖缝拖「修改日期 / 大小 / 种类」的宽度：缝是骑在列边界上的 14px 热区（左右各 7px、满表头高），拖的是右边那一列（向右拖变窄、向左拖变宽），名称列让位并守住 170px；指针一进表头三条缝先显形，压到哪条哪条变强调色。宽度只属于指针所在的那块面板：换面板回来还在，重启回默认，不写盘。点表头其余位置仍是切排序 |
| 面板工具区 | 每块面板自己的：返回 / 前进 / 面包屑 / 过滤 / 撑满 ⤢·恢复 ⤡ / 关闭 × / 面板菜单（⋯ 与面板空白右键同一个场景：新建文件夹 / 新建面板区 / 右侧·下方分栏 / 单栏 / 刷新 / 显示方式 ▸ / 排序方式 ▸ / 过滤 / 显示隐藏文件 / 固定·取消固定 / 在 Finder 中显示 / 在终端中打开 / 关闭标签）。过滤框宽度跟着面板收（72–132px），面板再窄也不会整块消失。撑满与关闭在五处面板表头（目录 / Agent / 结果 / 编辑 / 设置）是同一组按钮，只有一块面板时不画撑满。搜索态下路径条换成搜索条（词 + 「在哪个目录下」+ ×），此时撑满与关闭不画（⌘W 照常），表头是名称 / 位置 / 修改日期 / 大小；工具栏按选中项恢复文件与搬运组（目录结果除外重命名），粘贴与新建的落点不明确所以整项不出现 |
| 设置面板 | 面板工具区的位置换成极简头部（齿轮 + 设置 + 关闭；窄面板时页头再放搜索框），下面左侧是四组九项的索引（显示 / 行为 / 能力 / 系统，搜索在索引顶部），右侧只放当前模块或搜索结果：外观（窗口开关、主题 / 玻璃档位 / 明暗、强调色、图标配色与形状、文件图标与风味）、文件列表（行距、字号、字体、隐藏文件、新目录页视图与排序）、侧栏与标签（启动收起、路径缩写、新建面板区五种模式与自定义路径、默认固定标签六个开关）、搜索（过滤规则开关与规则文本、恢复默认；`.bayignore` 脚注）、Agent（本机探测、四个内置项 + 自定义各一行，名称+说明 / 状态+证据 / 开关；环境说明四行折叠）、翻译与结果（启用翻译、目标语言菜单、常用语言 chip、翻译规则、每轮消息样例、结果面板位置 / 视图 / 同步滚动 / 导出、缓存）、编辑器（Markdown 默认形态、双击直接编辑类型 chip、通配规则、扩展名 details）、应用与操作（默认终端 / 编辑器菜单、访达默认应用与状态横幅、冲突处理）、数据与关于（数据位置、重置、版本、静默下载、快捷键）。搜索输入后换成跨模块结果页；页头显示「N 项已改动 · 恢复本页」；索引 <680px 收 52px 图标轨、搜索回页头，内容列 <440px 行上下排 |
| 编辑面板 | 面板工具区：左面是所在目录 + 文件名，右侧按类型出工具（「保存」、Markdown 三段「编辑 / 预览 / 实时」、`.json` 的「格式化」、其余文本只有 ⋯）。正文是 CodeMirror：编辑态行号 + 等宽源码，实时光标那行露源码、其余按渲染后的样子，预览态只读；图片（含指向本地图片文件的链接）与任务清单在实时 / 预览里是真的图与方框，光标进那一行露回源码。行右键与 `⌘↵` 进来；外部改动、冲突与存盘失败都显示在工具区下面那条提示上。状态区显示「Markdown / JSON / YAML / TOML / 配置 / 纯文本 · UTF-8（BOM） · LF / CRLF · N 行 · 行:列（选中 N） ·」加末段存盘状态——已保存 / 未保存 / 保存中… / 磁盘上已变 / 停在外部改动上 / 存盘失败（类型名跟语法上色同一个判定）
| 欢迎面板 | 没有路径栏与面板头（因此也没有撑满 / 关闭按钮；`⌘W` 与侧栏 × 照常），整块内容居中一列（最大宽 512px，内容超高从顶部滚）：Bay 标记与标题、大路径输入框（占位给示例，右侧 `↵` 只是提示）、错误行（常占一行高度，不跳）、八条快捷键（「全部 ›」打开快捷键浮层）、三条小贴士。面板窄于 430px 时快捷键从两列落成一列。侧栏名「欢迎」、状态区显示罗盘 + 欢迎；工具栏只留上下文标签「欢迎页」 |
| Agent 面板 | 面板工具区换成头部（Agent 名 + 模型胶囊 + 配置项胶囊 + 关闭标签），下面是消息列表与卡片；卡片头是标题、右上角状态（准备中 / 流式 / 完成 / 已停止 / 失败），流式时正文跟着长；底部是卡片式输入框（拖文件进来＝引用路径，`⌘↵` 发送）。没配置时空态直接列出探测到的 agent（点一行＝选中并立刻握手），一个都没探测到才给「先装一个」与可复制的安装命令；没连接时状态那一段就地重连；Agent 报上来的配置项才出现对应胶囊，点开是菜单，改值走 `agent_config_set` |
| 结果面板 | 面板工具区换成头部（标题 + 关闭标签），正文顶部一条「译文 / 对照」分段；宽度 ≥640 双栏、≥420 堆叠、更窄折叠原文；对照里 `↑`/`↓` 逐段、`Esc` 回译文，每段可复制原文或译文。正文只读，不参与文件操作 |
| 侧栏工作区行 | 左侧是工作区色点（≤4 个工作区时并在这里、名字左侧；当前点「小球 + 1px 同色细环」，两侧按距离淡化，放不下时这一排横向滚），右侧是工作区名菜单（重命名 / 复制 / 新建 / 配色 / 删除）与收起侧栏；>4 个工作区时色点移到这一行下面独占一行跑马灯（`Ctrl+1–9` 同义），只剩一个工作区时不画；窄轨里整行藏起来，色点也不画 |
| 侧栏底部 | 主题快捷切换（主键切明暗，「跟随系统」时换成对半圆 auto 图标，与设置页同一份状态；外观下拉不在底栏，主题 / 明暗 / 文件图标在设置 › 外观里选）+ 收放上下栏（工具栏与状态栏一起收起 / 收回，`aria-pressed` 跟着状态走，窄轨下这一撮竖排）+ 会话（`⌘⇧A`）+ 帮助（问号图标，`ⓘ` 归「简介」；打开帮助面板，与菜单 / 命令面板 / 欢迎页开的是同一块）+ 齿轮（打开设置页 `⌘,`，固定收在最右）；这一撮图标 17px、与窗口工具栏同尺寸；新建 / 复制 / 删除工作区在工作区名菜单里，配色子菜单每项带色点，新建面板区在列表末尾那一行 |
| 状态区 | 只读：焦点面板路径、项数与选中数、操作进度（带取消）、工作区、面板区数与面板数、可用容量；焦点是设置页时显示 `⚙ 设置` 与工作区、面板区数与面板数 |
| 侧栏宽度 | 拖侧栏右缘 7px 手柄改展开宽度（200–420px），松手写回 `state.json`；窄轨下没有手柄 |
| 收起侧栏 | `⌘S`（`⌘\` 同义；焦点面板是编辑页时 `⌘S` 归存盘，`⌘\` 照常）在展开宽度（默认 246px）与 80px 之间切换；80px 是能兜住系统交通灯的最小宽度。按钮就在工作区行的右侧，收起后还是它，只是图标镜像 |

快捷键按 Finder 的习惯排：`⌘,` 打开设置页、`Ctrl+1`–`Ctrl+9` 切工作区、`⌘1`–`⌘9` 切面板区（组首行行尾标着它的编号，编号按侧栏从上往下的顺序排）、`⌘E` 在最近两块面板区之间对跳、`⌘T` 新建面板区（与列表末尾那一行同一动作）、`⌘D` 当前面板区右侧分栏、`⌘⇧D` 当前面板区下方分栏、`⌘W` 关闭当前标签、`⌘[`/`⌘]` 后退/前进、`⌘↑` 上级、双击 `⇧` 搜索一切（路径 / 文件 / 设置 / 命令）、`⌘I` 简介、`⌘↵` 用 Bay 编辑（焦点面板里单选的文本文件）、`⌘S` 存盘（焦点面板是编辑页时，否则收侧栏）、`⌘⇧N` 新建文件夹、`⌘⇧C` 复制路径、`⌘R` 刷新当前列表、`F5`/`F6` 复制/移动到 `prevFocus` 面板、`⌘C`/`⌘X` 复制·剪切、`⌘V` 粘贴到焦点面板、`⌘Z` 撤销上一步文件操作、`⌘⌫` 废纸篓、`⌘⇧.` 显示隐藏。

列表里的选择与打开：`↑`/`↓` 移动、`⇧↑`/`⇧↓` 从锚点扩选、`Home`/`End` 跳首尾（按住 `⇧` 连选）、`⌘A` 全选、`↵` 重命名（`F2` 同义）、`⌘↓`/`⌘O` 打开、`空格` 预览、`/` 或 `⌘F` 聚焦这一格的过滤框、直接键入字母跳到以它开头的那一条（600ms 内连打是同一个词）。分栏视图另外吃 `←`（收一栏）/ `→`（进选中目录），其余视图左右不管。搜索态沿用这一整套，只有 `↵` 在目录结果上不生效（不给改目录名）。

拖放：在列表或图标视图里按住条目移动 4px 开始拖，拖到另一块面板的空白 / 目录行 / 侧栏标签 / 面包屑 / 废纸篓标签上松手；按住 `⌥` 复制，`Esc` 取消，靠近列表上下边缘自动滚动。从 Finder 直接把文件拖进窗口是复制进来；反过来把条目拖出窗口，这一拖交给系统：之后由 Finder / 目标应用决定落地方式，本应用不再参与、也不给撤销。

搜索态里结果行就是文件本身：打开 / 打开方式 / 分栏打开（目录结果）/ 复制·剪切 / 复制到·移动到 / 重命名（文件与符号链接）/ 复制名称·路径 / 移入废纸篓 / 简介 / 翻译 / 在 Finder 中显示 / 在终端中打开（目录结果）/ 固定到侧边栏（目录结果）全部可用，右键照常弹行菜单，拖动也照常起步——动作对象一律取条目自己的 `path`，不再和面板目录拼。两条边界：粘贴与新建文件夹以面板目录为落点，在搜索态整项不出现（键盘入口兜底到同一条判断）；目录结果不给重命名，因为改目录名会让它下面所有结果行的路径一起失效。拖到「面板目录本身」不算落点（源目录仍是搜索根），结果行的真实父目录由 Rust 按路径判定。过滤框里的 `⌘↵` 发起搜索；过滤没命中时空态里给同一条入口（原型 §1 的那条按钮），搜索态里 `Esc` 退出。

`⌘A` 由前端处理：原生「编辑 › 全选」菜单项会先截走这个加速键，所以 `main.rs` 不注册它；输入框里的全选仍由 WKWebView 自己处理。`⌘Z`/`⌘X`/`⌘C`/`⌘V` 正好相反——它们挂在自定义菜单项上，由 `dispatch_edit` 按焦点分派给系统或前端（见 §9.4），前端不再监听这四个键。

右键菜单：窗口内任何位置都接管（输入框保留系统的复制/粘贴菜单），没有专属菜单的区域只吞掉系统菜单。

- **行**（多选时动作对象是整批；搜索态同样这一份，只有目录结果去掉重命名）：打开 `⌘↓` / 打开方式 ▸（能用它打开这个条目的应用，默认那个排最前并标「默认」，末尾「其他…」走系统面板挑任意 `.app`；多选时同一应用打开整批）/ 在新面板区中打开 / 在右侧分栏中打开 / 在下方分栏中打开（这两项没有快捷键：`⌘D`/`⌘⇧D` 复制的是当前目录，不是选中项）；复制 `⌘C` / 剪切 `⌘X`；复制到 ▸ / 移动到 ▸（单目标折叠成「复制到「目录名」」）；重命名 `↵`（多选时省略）/ 复制名称 / 复制路径 `⌘⇧C`；固定到侧边栏（目录）/ 在 Finder 中显示 / 在终端中打开（目录）；移到废纸篓 `⌘⌫`（多选文案为「将 N 项移到废纸篓」）。
- **面板空白**：粘贴 `⌘V`（剪贴板空时整项不出现）/ 新建文件夹 `⌘⇧N`（搜索态两项都不出现：落点目录不明确）/ 新建面板区；右侧分栏 `⌘D` / 下方分栏 `⌘⇧D` / 单栏；刷新 `⌘R` / 显示方式 ▸ / 排序方式 ▸（键与升 / 降序两个单选组）/ 过滤 `/` / 显示隐藏文件 `⌘⇧.`（勾选）；固定到侧边栏 · 取消固定 / 在 Finder 中显示 / 在终端中打开；关闭标签 `⌘W`。非目录页（设置 / Agent / 结果 / 欢迎页）只剩新建面板区、单栏、关闭标签、快捷键与说明。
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
| 从 Finder 打开 Bay | `Info.plist` 里 `CFBundleDocumentTypes` 声明 `public.folder` / `public.directory`（`role: Viewer`、`LSHandlerRank: Alternate`），Finder 右键文件夹的「打开方式」、把文件夹拖到 Dock 图标、`open -a Bay <目录>` 都走 `application:openURLs:` → `RunEvent::Opened`；命令行 `Bay <目录>` 走 argv（只认确实存在、不以 `-` 开头的参数）。两条路都先排进 `open_request` 的进程内队列，再发 `app:open-paths`——`openURLs` 在冷启动时比 `setup` 还早到、前端更没起来，直接用 `AppState` 存会撞上它还没建好，直接发事件会丢。声明只让 Bay 进菜单，不改文件夹的默认打开者（Finder 双击文件夹由 Finder 自己处理，改不到）。 |
| TCC 权限 | 被拒时映射 `EPERM`/`EACCES` 为 `PermissionDenied`，状态栏提示具体路径。废纸篓（`~/.Trash`）的内容归「完全磁盘访问权限」：`stat` 不被拦、`readdir` 被拦，所以侧栏有这个入口而列表拿到 `PermissionDenied`——废纸篓页据此换成授权卡（重试 + 打开系统设置），其它目录仍按原文显示（那可能是真的没权限）。 |
| 主线程 | Tauri 的同步命令在 IPC 回调线程上内联执行（等同主线程）：会阻塞的活已挪走——`volumes` / `open_apps` / `bundle_icons` 走 `spawn_blocking`，`preview_close` 的 `wait` 在后台线程。 |
| Agent 的 PATH | 从 DMG / 访达启动时继承的 PATH 里没有 homebrew / fnm / nvm：启动前用 `sh -lc` 探测一次（3s 超时），失败回退到内置候选目录；平时复用，进 Agent 设置页、连接失败、点「重试」时丢掉缓存重探——装完 agent 回头就能认出来。 |
| 卷 | `/Volumes` 目录枚举 + `statfs` 容量，按设备号去重（启动卷也在 `/Volumes` 下出现一次）。 |
| 主题 | 默认只靠 `prefers-color-scheme`；用户显式选亮/暗时写 `html[data-theme]` 覆盖同一套 CSS 变量，系统外观变化监听会跟随刷新（选「跟随系统」时）。 |
| 扩展属性（Finder 标签） | 分块复制后 `listxattr`/`getxattr`/`setxattr` 尽力复制；`clonefile` 与 `fs::copy` 路径自带。 |
| 非 UTF-8 文件名 | macOS 保证有效 UTF-8；解码失败跳过该条。 |
| 系统剪贴板 | 文件 URL 的读写都在主线程：读用 `readObjectsForClasses:options:`（wry 读拖入文件 URL 的同一套，legacy `NSFilenamesPboardType` 也覆盖），再按 `isFileURL` 过滤；写前 `clearContents`，之后用 `changeCount` 认所有权。 |
| iCloud 占位文件、Finder 标签展示、系统缩略图 | M3/M4，未实现。 |

## 12. 并发、取消与一致性

- **谁在主线程**：Tauri 的同步命令在 IPC 回调线程上内联执行（等价于主线程），所以 `volumes`（`statfs` 每个挂载点）、`open_apps`（每个候选应用离屏光栅化 32px 图标）与 `bundle_icons`（一批包的图标）改成 `async fn` + `spawn_blocking`；`preview_close` 把子进程的 `wait` 丢到后台线程。掉线的 SMB/NFS 不会再把整个界面冻住。
- 文件操作在独立线程执行，全局串行；每个 op 有取消标志，块边界、每个条目之间与**大文件分块循环的每一块之前**都检查。
- 压缩 / 解压的子进程同样在这条线程上等：stdin 接 `/dev/null`（不然加密包会在 stderr 上反复问密码），stderr 由独立线程逐行读走（不读会把管道写满、子进程卡死），主循环每 50ms 看一次取消标志，命中就 kill + wait 回收；同一条循环每 100ms 顺手发一次进度——解压数 stderr 上的 `x ` 行，压缩只能 `stat` 一次正在写的 zip（每秒 10 次，代价可忽略，也不去扫源目录）。
- **panic 收口**：串行段收在 `app/commands.rs` 的 `run_serial` 里——`catch_unwind` 包住 `ops::execute`，不管正常返回、报错还是 panic，都必发一条 `op:done` 并从 `AppState.ops` 里摘掉这一条；锁被毒化时取 `into_inner()` 继续跑。`busy()` 遇毒化锁按「没有操作在跑」处理。否则一次 panic 会连锁成「前端永远转圈 + 窗口永远关不掉」。
- op 只要还在 `AppState.ops` 里（含排队等锁的），关窗与 `⌘Q` 都被拦下并发 `app:close-blocked`，前端提示「等它完成或取消后再退出」：中途退出会留下半截文件。
- 冲突等待用 100ms 超时轮询，既能被 `op_resolve` 唤醒，也能被 `op_cancel` 立即打断。
- 目录监听与操作完成都会触发刷新：同一页面 120ms 内合并一次；另有手动入口（`⌘R`、工具栏显示组、面板空白菜单）立刻重读一次，搜索态重跑同一条搜索；刷新期间刷新图标转起来、那块面板顶上滑过一段不定长进度线，列完才收，但不短于 320ms（本地目录十几毫秒就回来，不留这个下限就看不见），8s 兜底；本进程自己的写入由 `IgnoreSelf` 屏蔽，避免刚打出的内联重命名被重绘冲掉。失败与取消的 op 不走监听（`IgnoreSelf` 照样屏蔽），由前端按 `op:done.created` 主动刷新。
- 前端请求带单调递增 `requestId`，晚到批次丢弃；页面导航或换目录时先 `cancel` 上一条再开新的，`dir:end` 的过期分支也会清掉请求映射。
- 搜索复用同一套取消：`requestId` 记在 `AppState.listings` 里，`cancel` 同时管目录列取、搜索与简介测大小；`filter_entry` 与批次循环两处检查取消标志。
- **Agent 一轮一个**：Rust 侧 `turn` 只允许一条 prompt，前端 `agentTurn` 记住在跑的那个 `requestId`，完成后才发下一条；断连时前端给这一轮补失败卡片并重泵队列。连接代号（`generation`）保证上一代的收尾事件不会清掉新一代的状态。**两边的记账每页加载对一次账**：`agent_status` 带回 `turn`，而页面重载后前端队列与卡片都已清空——此时 Rust 若还记着一轮，说明那张卡再也不会有人收尾，前端直接用 `agent_new_session` 把它丢掉（会话一起换新），否则之后每条 prompt 都会撞回「上一轮还没结束」。
- 剪贴板轮询在一条后台线程上：每 500ms 用 `run_on_main_thread` 读一次 `changeCount`，变了才读文件 URL 并发事件；`⌘V` 自己再读一次，保证粘贴用的是这一刻的内容。
- 面板树是不可变结构：切分/摘除都返回新节点，避免两块面板读到半更新状态；面板区列表同样整份替换。
- `fs_op` 的回包可能晚于 `op:done`：前端把早到的 `done` 暂存，拿到 `opId → 元信息` 后再收尾（刷新、选中、内联重命名）。
- 结构性改动（关标签、关面板区、单栏、删工作区）之后统一走 `prunePages()`：按 `alivePageIds()` 丢掉不在场的目录缓存、Agent 会话与结果文档；最后一个 Agent 面板也一起消失时，连带 `agent_stop` 断开常驻进程并清掉排队与运行态。

## 13. 安全边界

- 命令入口统一校验：绝对路径、不含 NUL、源存在；目标不得位于源子树内。
- 例外：`open_apps` 只把路径交给 LaunchServices 问「谁能打开它」，不读也不写，因此不做 `validate_path`；它返回的只是候选应用列表。
- 不跟随符号链接写入（目标是链接时替换链接本身）。
- 解压是信任边界：先 `bsdtar -tf` 列全部成员，绝对路径、任一 `..` 分量、NUL 命中即**整包拒绝**（不能指望解压器逐条报错后还照写一半）；工具参数一律走 argv，不拼 shell，`-` 开头的源名补 `./`。
- 大小写改名先比 `dev + ino`：大小写敏感卷上不覆盖同名不同 case 的文件。
- `open_path` / `reveal_in_finder` / `open_with_app` 只接受已存在路径，不经 shell。
- Agent 的启动命令是**用户自己写在设置里的**，由 `sh -c` 执行——这是配置项不是外部输入，界面不提供任何来自文件的命令拼接。
- 非沙盒，因此 WebView 只加载本地打包资源（`frontendDist`），`security.csp` 保持关闭但无外部导航。

## 14. 性能预算

目标列是设计约束，**没有一条做过实测**（仓库里没有 bench 或 profiling 脚本）；机制列写的是「为什么应该达得到」，不是测量结果。

| 场景 | 目标 | 机制 | 实测 |
| --- | --- | --- | --- |
| 1 万条目目录首屏（首批 256 条） | < 150 ms | 流式分批 + 虚拟滚动 | 未测 |
| 列表滚动 | 60 fps（固定行高 28px） | 只重画可见窗口，滚动用 rAF 合并 | 未测 |
| 切换面板区 / 多面板布局整体渲染 | < 30 ms | 只渲染当前面板区，结构变化才重建 DOM | 未测 |
| 侧边栏 50 个目录页 | 滚动不掉帧 | 侧栏条目量级小，未做虚拟滚动 | 未测 |
| 目录外部变化 → 可见列表更新 | < 300 ms | FSEvents 200ms 去抖 + 120ms 合并 | 未测 |
| 切换工作区 | < 50 ms | 纯内存迁移 | 未测 |
| 复制 1 GB 单文件 | UI 不卡；进度 100 ms 粒度 | 分块复制 + 进度事件（每块前查取消） | 未测 |
| 搜索（默认剪枝） | 小目录首屏 < 200 ms；大库不被依赖目录拖住 | 命中边搜边出，剪枝在下降前发生；跳过计数只数目录 | 未测 |
| 冷启动到可交互 | < 800 ms | 读取 state 后立即渲染，列表异步填充 | 未测 |
| 首次右键「打开方式」 | 不卡界面 | 图标光栅化在阻塞池里跑（原先是主线程，会冻几百 ms） | 未测 |

已知的结构性开销（不是回归，是设计取舍）：图标视图一次性渲染全部条目，超大目录切过去会慢；主题图标按行内联，图标视图每行一份 SVG；分栏视图的祖先栏同样一次性渲染整栏、且每深一级多一次 `list_dir`（缓存 64 栏），十几层的路径切过去会连着发一串列目录请求；Agent 的流式增量**不节流**，长回答会把几百条 `agent:update` 直接推给 webview。

## 15. 打包与分发

`pnpm tauri build --target universal-apple-darwin` 出通用二进制 `.app` / `.dmg`；`bundle.macOS.minimumSystemVersion = 12.0`；release 用默认 profile（无调试信息），0.1.5 实测 `.app` 16.5MB、dmg 5.1MB（引入 ACP 客户端后比 0.1.4 大了约 5MB / 2.2MB）；`bundle.fileAssociations` 声明 `public.folder` / `public.directory`（`rank: Alternate`），生成的 `CFBundleDocumentTypes` 让 Bay 出现在 Finder 的「打开方式」里、不改默认打开者。

打包对 `.app` 整体做代码签名：证书是自签的 `Bay Self-Signed`（`bundle.macOS.signingIdentity`），`Info.plist` 里五条 TCC 用法描述（桌面 / 文稿 / 下载 / 可移除卷 / 网络卷）放在仓库根，由 `bundle.macOS.infoPlist` 合并进包。签名身份是 TCC 记住「哪些文件夹已授权」的唯一依据——签好后的 designated requirement 是 `identifier "com.bay.filemanager" and certificate root = H"…"`，代码随版本变、身份不变，升级后授权保留；不签名（或只剩链接器的 adhoc 占位）时 requirement 退化成每次构建都变的 cdhash，每次升级都要求用户重新授权，所以**不能**去掉 `signingIdentity` 或退回 adhoc。

自签不解决 Gatekeeper：从网上下载的 dmg 首次打开仍需右键「打开」，要彻底过掉得换 Developer ID 签名 + `notarytool` 公证（未做）。证书私钥只存在发版机 `~/.bay-signing/`，换机器、重装系统都必须导入同一张证书，否则身份又变、用户授权再清一次。

## 16. 测试策略

`cargo test` **120 项**、`pnpm test` **505 项**（38 个文件），全部是单测，没有集成测试与端到端。

- **Rust**：`pathutil`（NFC / 大小写 / 父子 / 命名 / 冲突命名）、`browse`（隐藏过滤、包与扩展名、错误码映射；搜索剪枝与跳过计数、`!` 例外、`.bayignore`）、`ops`（目录树复制、移动、跳过 / 覆盖、进子树拒绝、重命名与大小写重命名、mkdir、取消、移动合并目录、跳过留在源、分块复制两处取消、失败时带出已落盘条目、同文件判定）、`volumes`、`watch`、`fonts`、`apps`、`measure`、`archive`（后缀识别、越界成员、剥目录判断、用 ditto / bsdtar 在临时目录里真压真解一遍）、`agent`（流式 kind 映射、stopReason 线名）、`text`（LF / CRLF+BOM 往返、落单 `\r`、二进制与超大拒绝、mtime 冲突与强制覆盖、目录与缺失文件）、`base64`（补齐 quartet）、`image`（扩展名认类型、小图往返成 data URL、非图片与目录拒绝、缺失文件回 `notFound`）、`commands`（state.json 备份、panic 回 `OpDone` 且不毒化锁、毒化锁后仍能跑完操作）、`open_request`（file URL → 路径、argv 只留存在的非开关参数、队列去重与取空）。
- **前端**：纯函数与表（`layout` / `workspace` / `actions` / `menu` / `settings` / `sidebar` / `state` / `panes` / `columns` / `fileicons` / `undo` / `list` / `drag` / `clip` / `size` / `accent` / `apps` / `format` / `inspector` / `agent` / `agentpresets` / `translate` / `result` / `textfile` / `markdown` / `mdtables` / `edpolicy` / `mdimg`（路径展开与「链接当图」判定） / `editor` 的纯逻辑 / `mddeco` 的控件换装 / `md` 的任务清单与图片说明），覆盖面板树不变量、动作可用性与场景顺序、`state.json` 读回与降级、撤销反推、拖放落点、换目录先取消上一条请求、observer 重绑、按在场页面清理会话与结果。
- **没有自动测试的地方**（靠手测或读码）：`main.ts` 的交互编排（`runAction` / `runMenu` / 操作队列 / 撤销接线）、`ipc.ts` 的名字对齐（`tsc` 只兜类型不兜名字）、`platform/*` 的 AppKit 调用、系统剪贴板的读写（会碰真实剪贴板，不放进自动测试）、真实的 ACP 会话与掉线网络卷。改这些地方时按 §9 的流程逐条手测。

## 17. 里程碑

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| M0 骨架 | Tauri 窗口 + 侧边栏 + 单面板 + IPC | 已完成 |
| M1 浏览 | 工作区（切换/新建/持久化）、侧栏标签列表（固定标签与面板区）、右切/下切/关标签、窗口工具栏、排序、过滤、视图切换、监听、快捷键 | 已完成 |
| M2 操作 | 复制/移动/重命名/新建/废纸篓、进度、冲突、取消 | 已完成 |
| 拖放 | 页内拖动（面板 / 目录行 / 侧栏标签 / 面包屑 / 废纸篓标签，`⌥` 复制）、自动滚动、从 Finder 拖入、拖出到 Finder（越界交给系统拖放会话） | 已完成 |
| 设置页 | 页面 `kind=settings`：`⌘,`/齿轮打开、主题、强调色、文件图标与风味、文件列表行间距 / 字号 / 字体、默认固定标签开关、隐藏文件、默认视图与排序、启动收起侧栏、冲突策略、数据位置与版本、重置、快捷键说明 | 已完成（0.1.2 起） |
| 面板区 | 标签与面板 1:1、工作区持多个面板区并只渲染当前区、`+` 新建面板区、关标签顺延链、侧栏顺序可拖动排序、只监听当前区 | 已完成（0.1.3） |
| 分栏视图 | 目录面板的第三档显示方式：栏链由路径与历史推出，左栏只读快照（点它跳分支）、最右栏就是当前目录；祖先栏按路径缓存并懒加载，`←`/`→` 换栏，整栏是落点 | 已完成 |
| 默认固定标签 | 「位置」并入固定标签：快捷位置 / 挂载卷 / 废纸篓成为可开关的固定标签，卷随插拔增删 | 已完成 |
| 新建面板区与欢迎页 | 「＋」/`⌘T` 按设置里的模式装内容（当前路径 / 主目录 / Agent / 欢迎页 / 自定义路径）；拿不到目录落欢迎页；欢迎页独居、大路径输入框 + 快捷键 + 小贴士 | 已完成 |
| 剪贴板与撤销 | 文件剪贴板 `⌘C`/`⌘X`/`⌘V`、剪切态、撤销栈（含废纸篓放回）、同目录粘贴保护、编辑菜单按焦点分派 | 已完成 |
| 系统剪贴板互通 | `⌘C` / `⌘X` 写系统剪贴板（Finder 与其它应用可粘贴）、外部复制的文件 `⌘V` 粘进来（按复制）、`changeCount` 认所有权、剪切粘贴后清空 | 已完成 |
| 从 Finder 打开 | Finder「打开方式」/ 拖到 Dock 图标 / `open -a Bay <目录>` / 命令行 `Bay <目录>`：`public.folder` 声明、`RunEvent::Opened` + argv 收路径、冷启动排队、每个路径一块新面板区 | 已完成 |
| Agent 与翻译 | ACP 客户端（一个进程、一个会话、一轮一问一答）、会话配置项（模型 / 推理强度）、Agent 页与结果页、翻译的段对对照、拖入落点 | 已完成（0.1.4） |
| 压缩与解压 | 右键「压缩」/「解压到此处」、进度与取消、撤销、越界成员整包拒绝 | 已完成 |
| M3 检索与预览 | 目录递归搜索、简介抽屉（含目录大小遍历）已完成；Finder 标签、包处理（Quick Look 已用系统面板落地）待做 | 进行中 |
| M4 打磨 | 图标缩略图、多窗口、签名公证、性能（分栏缝拖拽已实现，空格预览与键位收敛同批落地） | 进行中 |

## 18. 风险与未决

**界面与交互**

- **窄面板信息密度**：同一面板区里多面板时单个面板只有半宽的一半，面板工具区会挤。对策：过滤框按容器宽度收窄到 72px 起、面板菜单里留「过滤」入口、面包屑靠 max-width 截断；多面板下仍要实测（面板很多时列头会压掉「大小 / 种类」）。
- **`⌘D` / `⌘⇧D` 的肌肉记忆**：macOS 全局无冲突，但其它应用的习惯可能误导；窗口工具栏的分栏按钮一直可见作为兜底。
- **F5 / F6 的目标不直观**：同一面板区里「另一个面板」不唯一，键盘仍按 `prevFocus` 走；右键菜单已给「复制到 ▸ / 移动到 ▸」显式选目标。
- **键盘功能键**：部分用户把 F1–F12 设成媒体键，`F5` / `F6` 会被系统吃掉；重命名主键位是 `↵`、打开是 `⌘↓`，`F2` 只作别名，右键与工具栏都提供同样入口。
- **简介盖住右侧面板**：抽屉是浮层，开着时盖住焦点面板右边那一条（含「大小」「种类」两列）。这是「不占布局」的代价。
- **主题覆盖面**：`html[data-theme]` 与 `prefers-color-scheme` 两套来源必须保持同一份变量清单；`style.css` 里深浅各有一份完整 token（显式选择 + 媒体查询），新增颜色变量要四处齐改，漏一处就是「显式暗色下某块还亮着」。
- **图标视图**：一次性渲染全部条目，超大目录会慢；主题图标每行一份 SVG，行数极多时比内置那套更吃内存。需要时再补虚拟滚动。
- **分栏视图与 Finder 的差别**：选中目录时右侧也会展开它的内容（和 Finder 一样），但**单击不会把路径换进去**——那一下只选中，`↵` / 双击才真的进去，这样「选中」始终是文件操作的对象；当前目录以外的栏单击才是「跳分支」。另外非当前栏是快照，不监听那一级目录，外部改动要等下一次导航或 `⌘R` 才更新。

**文件与平台**

- **外部剪贴板不携带剪切意图**：Finder 里 `⌘X` 与 `⌘C` 放到剪贴板上的东西对读取方是同一回事，所以外部进来的文件一律按复制处理；本应用剪切后去 Finder 粘贴也是复制（不做 file promise）。
- **拖出之后不再可控**：交给系统的那一拖只有「放没放下」可拿，落地位置与搬运方式全在对方手里，因此不进撤销栈、不核对结果。
- **越界信号的来源**：交接靠 WebKit 报越界坐标或 `documentElement` 的 `mouseleave`，两条都依赖 WebView 在按住鼠标时持续派发事件；拿不到就没交接，拖动退化成页内拖动（不报错、不丢文件），代价是拖出功能在那个环境下静默不可用。
- **`⌥` 只在越界前有效**：`NSDragOperation` 只有一个掩码，会话一开始就定死；越界后再按 `⌥` 不会改成本次会话的复制。
- **多选拖影没有数量**：`DragItem::Files` 给每个条目同一套拖动框与图标，系统画出来是一摞重叠图标，看起来只有一个；要角标得自己合成 PNG。
- **目录大小可能很慢**：家目录 / 卷根要遍历几十万条，抽屉里只有不定长进度条与「停止」；缓存键是目录自身 mtime，只改内容不改目录时命中旧值。
- **Quick Look 面板**：走 `qlmanage -p`，面板不属于本窗口、不跟选中项走、也不能内嵌；要内嵌得换 `QLPreviewPanel` 并挂进响应链。
- **压缩没有百分比，只有「已写入多少」**：单选走 ditto，一个字都不吐；多选走 bsdtar 写 zip，也没接逐条进度。要百分比就得换创建路径（`bsdtar --format zip -v`），实测代价是丢自定义 xattr 与 Finder 标签，不换。所以状态栏给不定式条 + 已写入字节：能看出在动、看不出还剩多久。
- **多选压缩的元数据与单选不同**：单选 ditto 保留 xattr / 资源叉（包里带 `__MACOSX`），多选 bsdtar 不保留；产物都能被 Finder 与 Windows 打开，但「发给别人」时资源叉只在单选产物里。
- **中文名没有 UTF-8 标记**：ditto 与 Info-ZIP 在 macOS 上都不打这个标记，Windows 侧显示取决于对方解压器——Finder 自己造的包同样如此，先与它对齐。
- **加密包第一版不支持**：bsdtar 在 stdin 被关掉时会反复要密码（stderr 刷一大片后失败），所以把 `passphrase` / `password` 拦成一句「暂不支持」，不弹输入框。
- **解压失败会删掉刚建的目录**：与复制的「留下半成品」不同——目录是本进程刚建的，路径也确认过不存在，删掉比留一堆半截文件干净；代价是解压到一半手工救不回来。
- **7z / rar 未纳入**：libarchive 上游能读，但 Apple 自带这份没有公开承诺，菜单与后端都不认这两个后缀。
- **主线程阻塞的残余**：`volumes` / `open_apps` 已挪到阻塞池，但 `places`（几次 `exists`）、`choose_app`（开系统面板）与 `preview_file`（spawn `qlmanage`）仍是同步命令；这些在掉线网络卷上仍可能顿一下，暂按「代价可接受」保留。
- **panic 之后这一条 op 的 `created` 丢失**：`run_serial` 能保证回一条 `OpDone` 并解锁，但 panic 发生在 `ops::execute` 内部时，runner 里已经落盘的清单随解栈丢失，前端拿不到那半截；这是「宁可少报也不要卡死」的取舍。

**数据与迁移**

- **面板区持久化**：多个面板区的树结构写进 `state.json`，升级若改节点字段需要迁移；启动校验失败时降级为单面板区，不做复杂迁移。
- **重置后的会话**：重置只删文件并冻结保存，本次会话里的改动不会落盘；提示文案写了「重启生效」，但拦不住用户继续操作。
- **编辑菜单按焦点分派**：`editing` 标记只由前端的 `focusin` / `focusout` 维护；新增输入控件若不走这条路径，输入框里的 `⌘V` 会变成「粘贴文件」。判断口径是 `activeElement` 的标签名与 `isContentEditable`，没有例外清单。
- **搜索态不从结果列表里摘掉失效行**：操作只在结果上就地改写（改名），被外部删掉 / 改名的条目要等下一次搜索才消失；点它是给 `NotFound` 提示，不自动重搜。
- **搜索态不提供隐式落点**：粘贴与新建要落进搜索根就得先退出搜索；结果行之间的搬运仍按「条目路径 → 落点目录」直接发 `fs_op`，冲突策略照旧。
- **搜索的剪枝边界**：全局规则是用户可改的文本，总开关管它；`.bayignore` 独立生效且优先级更低，所以 `.bayignore` 里写 `!node_modules` 救不回来。规则按 gitignore 语义「最后一条命中的赢」。

**Agent 与翻译**

- **单进程、单会话、一次一轮**：不做多 Agent 并存，也不排队多会话；批量翻译只能一条一条喂。要做并行得先解决会话隔离与卡片归属。
- **握手没有超时**：`agent_start` 等 ACP 握手完成才返回，命令写成非 ACP 客户端（`sleep`、等登录的 CLI）时面板会一直停在「连接中」，只能靠用户重填命令。加超时要先定「超时算不算配置错误」的呈现。
- **流式不节流**：每个 token 一条 `agent:update`，长回答会把几百条事件推给 webview（文件操作的进度有 100ms 节流，这里没有）。
- **翻译依赖 Agent 守格式**：段对来自 `bay_translation` 的 `blocks`（正文里的 `<src>` / `<dst>` 只是没走工具时的兜底），Agent 不按约定输出时只剩整篇译文、也不给对照；这类偏差只在卡片上提示，不重试。
- **结果页不落盘**：文档、视图档位、逐段选中都只在内存里，关掉标签即丢；重开是空面板。
- **对照配对只认 `blocks`**：一段 `dst` 配它自己的 `src`，导出不从正文按空行重切；某段没 `src` 就那一段只出译文——宁可少配对一组，也不按位置硬凑。段是追加单位（一次调用交一批、同一轮累加成一份），不是排版单位。

## 修订记录

- 2026-12-01：编辑页里指向本地图片文件的链接也按图片渲染（`[a.jpg](路径)` 漏写 `!` 的写法）。

- 2026-12-01：编辑页补基础体验与存盘安全：Tab / 回车续列表、图片与任务清单渲染、外部改动横幅、状态区 `行:列`、字号与软折行设置；关标签 / 换文件 / 单栏 / 删工作区 / 退出一律等补存结果，写不成原地不动。

- 2026-12-01：快捷搜索浮层（`⇧⇧`）接管前往路径 / 文件 / 设置 / 命令四个入口，侧栏常驻 `⌘K` 输入框取消；记忆目录落 `state.json` 的 `visited`。

- 2026-11-27：首版架构：Arc 式工作区 + 侧边栏 + 终端式方向分栏，确定页面 / 标签 / 面板 / 面板区模型。
- 2026-11-27：取消主面板概念（所有面板等同、以焦点切分），关标签按固定 / 临时身份分流，区域术语对齐。
- 2026-11-28：M0–M2 落地：capabilities、文件操作全局串行、监听 `IgnoreSelf`，IPC 与 `state.json` 结构按实现校准。
- 2026-11-28：标题栏 Overlay + 交通灯落回导航区，侧栏收起宽度 92px；窗口工具栏（五组）与面板工具区分成两层，动作表与场景表落 `actions.ts` / `menu.ts`。
- 2026-11-28：独立设置页（`kind=settings`）；UI 打磨：分栏缝可拖、空格预览、`↵` 改名 / `⌘↓` 打开、键位按 Finder 收敛。
- 2026-11-28：目录递归搜索（`ignore` 遍历 + 全局过滤规则 + `.bayignore`）；位置区并入固定区成为可开关的默认固定标签。
- 2026-11-28：面板区模型：标签与面板 1:1、工作区持 `groups` + `activeGroup`、关标签顺延链、侧栏可拖动排序、只监听当前区。
- 2026-11-28：文件图标三套来源；三处拖动改尺寸；文件剪贴板与撤销；拖放（页内 / 从 Finder 拖入 / 拖出交给系统）；简介抽屉。
- 2026-11-28：Agent 面板与翻译：ACP 客户端、会话配置项（模型 / 推理强度）、Agent 页与结果页、段对对照、拖入落点（0.1.4）。
- 2026-11-30：编辑页（第五种页面）：右侧分栏打开、行右键与 `⌘↵` 入口、Markdown 三态（CodeMirror 行内装饰）、自动存盘与 mtime 冲突、JSON 格式化、设置页「编辑器」模块；新增 `read_text` / `save_text` 与三个错误码。
- 2026-11-28：0.1.5 实测产物体积更新（`.app` 16.5MB、dmg 5.1MB）。
- 2026-11-30：新建面板区内容可配置（五种模式，`newGroupMode` / `newGroupPath`）；新增欢迎页（第六种页面，`kind=welcome`），拿不到目录时兜底，且不与别的面板共存；`＋` / `⌘T` 不再要求焦点在目录页。
- 2026-11-28：0.1.5 修复：移动同名目录按 Finder 合并、大文件分块复制可取消、失败与取消上报已落盘条目；`state.json` 读不回来先备份且设置不随布局降级；主线程不再做 `statfs` / 图标光栅化；文件操作 panic 不再卡死关窗。文档按当前实现整体重写。
- 2026-11-28：侧栏收起按钮搬进工作区行、换成三横折角图标，并加 `⌘S` 与 `⌘\` 并存。
- 2026-11-28：悬停浮层不再把侧栏摘出文档流（原 `position: absolute` 会让面板区多出 80px 再跳回去），改成宽度换 margin，右侧布局零重排。
- 2026-11-29：工作区切换改 `Ctrl+1–9`、面板区切换改 `⌘1–9`；底栏色点居中到侧栏中轴；工作区配色子菜单带色点。
- 2026-11-29：当前工作区的激活态改成小球 + 透明空隙 + 1px 同色细环（不再用底色填满空隙、看成大号实心圆）。
- 2026-11-29：搜索态可操作结果条目（动作取条目自己的路径，粘贴 / 新建仍不可用，目录结果不给改名）。
- 2026-11-30：编辑页语法上色：JSON / YAML / TOML / ini·conf·properties 五类文件按扩展名装语言，token 色走 `--syn-*` 变量（三皮肤 × 明暗）；`.properties` 补进文本白名单与「配置」类型族；状态栏类型名跟同一判定。
- 2026-11-29：段定位为追加单位；对照导出的配对改从 `blocks` 取，删掉按空行重切与「段数不一致就两节」的兜底。
- 2026-11-29：外部打开：Finder「打开方式」/ 拖到图标 / 命令行收路径（`public.folder` 声明 + 冷启动排队），每个路径一块新面板区。
- 2026-11-29：工具栏尾部撤掉 ⋯，外观快捷切换搬进侧栏右下角；工具栏按钮改 `data-tip` 气泡（120ms）；工具栏与状态栏可以一起收起（侧栏按钮 + 设置开关，写 `state.json`）。
- 2026-11-29：对话卡加工具筐——两条以上调用收成一行（数量 + 种类分布 + 在跑哪条 / 失败数），点筐头开合，单条不筐。
- 2026-11-29：底栏色点由中轴居中改为贴左（右下角四枚窗口控件会把居中的色点压住），设置齿轮移到这一撮的最右；原型同步。
- 2026-11-29：面板区组号改成固定区优先（固定区没出现的组顺延），`⌘N` 快捷键按同一顺序切。
- 2026-11-29：方块图标按钮清掉浏览器默认的 `padding`——底栏四枚窗口控件、侧栏收起键、卡片菜单、面板返回 / 前进与面板菜单的图标不再偏悬停底色右侧 2–3.5px；原型同步。
- 2026-11-29：文件列表可手动刷新——工具栏显示组、面板空白菜单与 `⌘R` 三个入口，搜索态重跑同一条搜索。
- 2026-11-29：压缩与解压：右键两项，创建 ditto / 多选 bsdtar、解压 bsdtar，越界成员整包拒绝，撤销走废纸篓。
- 2026-11-30：压缩解压可见化：进度事件带 `target`，压缩按已写入字节 + 不定式条报进度，正在写的条目在列表里带「压缩中 / 解压中」标识。
- 2026-11-29：刷新给出可见反馈——刷新图标一直转 + 面板顶上一段不定长进度线，至少留 320ms，8s 兜底。
- 2026-11-30：包（`.app` 等）改用系统真图标（`bundle_icons` 批量取、按路径＋修改时间＋尺寸缓存），列表 32px / 图标视图 96px，取不到退回主题图标；图标主题只管其余条目。
- 2026-11-30：编辑页里的 `⌘S` / `⌘\` 还给侧栏收起（原先被编辑器吞掉），编辑页只放行 `⌘W` 与这两个收起键。
- 2026-11-30：编辑页渲染 GFM 表格：跨行结构走 `StateField` 的块级装饰换成 HTML 表，实时态光标进表露源码，预览态一律渲染。
- 2026-11-30：设置页「编辑器」加「双击直接编辑」：类型族 chip + 通配规则，命中的文件双击 / `⌘↓` / `⌘O` 直接进编辑页（`openEntry` 分派），右键与 `⌘↵` 的可用性同步放宽。
- 2026-11-30：编辑页改成显式存盘——去掉 800ms 自动写盘，面板头加「保存」键、`⌘S` 在编辑页里存盘（别处仍收侧栏），底栏按「未保存 / 保存中 / 已保存 / 存盘失败」报状态。
- 2026-11-30：侧栏标签并成一列——固定标签按固定先后占住原位，所在面板区的其余标签贴到它下面（每组只标一次 `⌘N`，锚行加图钉标记）；去掉固定区 / 临时区之间的分割线，没有固定标签的面板区排在后面。
- 2026-11-30：工作区色点从底栏搬到顶部——≤4 个工作区并进工作区行（不占行）、>4 个才独占一行跑马灯，当前点强调、两侧按距离淡化，溢出横向滚；底栏只留一撮窗口控件，窄轨不画色点；原型同步。
- 2026-11-30：目录面板新增第三档「分栏」视图：栏链按路径与历史推出、祖先栏懒加载并按路径缓存、左栏只读（点它跳分支），工具栏 / 显示方式菜单 / 设置里的默认视图三处同步。
- 2026-11-30：分栏视图选中目录时右侧捎出它的内容（选中仍留在那个目录上，双击才把路径换进去）。
- 2026-11-30：分栏视图栏不够铺满面板时，最右一栏吃掉剩余宽度。
- 2026-11-30：分栏视图每栏各自的纵向滚动位置在重画后保留，点下面某一项不再跳回顶部。
- 2026-11-30：行间距加第四档「极致紧凑」20px（`ultra`），设置分段控件变四档，默认仍是标准 28px。
- 2026-12-01：侧栏底栏去掉外观下拉、加常驻帮助入口，图标由 14px 提到 17px 与窗口工具栏同尺寸；文档面板类名改 `docpage`——`.doc` 撞上正文容器的 `max-width: 640`，整块帮助面板被卡在 640 宽、右侧留白；原型同步。
