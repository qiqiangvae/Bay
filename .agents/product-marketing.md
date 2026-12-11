# Product Marketing Context

**Document version:** v2
**Last updated:** 2026-12-11

## Product Overview
**One-liner:** Bay 是一个 macOS 文件管理器：借 Arc 的工作区与侧栏、终端的无限分栏、能剪枝的搜索，把查找、搬运、修改、处理、交给 Agent 全部收在同一个窗口里。

**What it does:** 打开就是一组按上下文建好的「工作区」——项目、资料、翻译各一个，整组切换，不靠开新窗口。工作区里方向分栏可以无限往下切，目录和 Agent 并排。侧栏用浏览器的方式组织：固定区记常用位置，临时区的标签跟着面板走，关掉不丢。搜索用 fd / ripgrep 的 skip 规则剪枝，直接打进大目录。文本在面板里三态编辑，译文、结果落在隔壁面板。

**Product category:** macOS 文件管理器（Finder 替代品）。用户搜索时用的词是「Mac 文件管理器」「Finder 替代」「双栏文件管理器」。

**Product type:** 本地桌面应用，开源（MIT），Homebrew cask + dmg 分发。免费，无账号、无订阅。

**Business model:** 免费开源。目标不是收入，是有人装、有人用、有人给反馈。

## Target Audience
**Target companies:** 不适用（个人用户）。主要是 macOS 上的开发者、写作者、研究 / 资料整理者。

**Decision-makers:** 自己装自己的工具。

**Primary use case:** 在几个目录 / 项目之间来回看、搬、改，Finder 的组织只有「窗口 + 标签」，开多了自己先乱掉。

**Jobs to be done:**
- 把一组常用目录存成「一个上下文」，切换时整组回来 —— Arc 工作区的思路
- 大目录里快速找到文件，不被 node_modules、缓存目录淹掉
- 读 / 改手边文本时结果就在旁边，不切编辑器
- 一批文件交给 Agent，结果落回看得见的面板

**Use cases:**
- 项目 / 资料 / 翻译各一个工作区，`⌘1`–`⌘3` 整组切
- 对一个几十万文件的目录搜一个文件名
- 写 Markdown，左边写、右边看
- 翻译一批文档，原文、译文、Agent 三块面板并排

## Problems & Pain Points
**Core problem:** Finder 的组织模型只有「窗口 + 标签」。想一屏看几个目录，只能开窗口；想整组切换上下文，只能一个个关；想在大目录里搜，Finder 搜的是索引，不是文件内容。

**Why alternatives fall short:**
- Finder 没有「工作区 / 会话」这一层，窗口数量就是上下文数量
- 双栏老牌工具（Forklift / Path Finder）有分栏，但界面停在几年前，没有整组切换，也没有 Agent
- 搜索工具（Find Anywhere / Alfred / Spotlight）解决了找，找到之后搬、改、处理还得回 Finder
- nnn / yazi 这类终端文件管理器更快，但学习门槛挡住了只想整理文件的普通用户

**What it costs them:** 开窗口、关窗口、找「刚才那个目录」；被依赖目录刷屏；找到文件再切 app 去改。

**Emotional tension:** 桌面越积越乱，知道迟早要找不着，又不想花一个下午重整；换工具怕又学一套。

## Competitive Landscape
**Direct:** Finder — 没有工作区 / 会话层，没有无限分栏，没有内建编辑，没有 Agent；搜索靠索引，大目录和内容搜索弱。
**Direct:** Forklift / Path Finder / Commander One — 双栏老手，文件操作齐全，但没有「整组上下文切换」，界面与系统质感脱节，没有 Agent。
**Secondary:** Find Anywhere — 搜索很快、规则可定制，是 Bay 搜索这块的直接对标；但它只负责找，找到之后的一切仍在 Finder。
**Secondary:** 终端 + nvim / VS Code — 高效但不适合鼠标为主的整理。
**Secondary:** nnn / yazi — 分栏与预览很强，学习成本高，没有图形化编辑与 Agent。
**Indirect:** 把文件都塞进 Notion / 云盘 — 丢掉了本地文件系统的结构。

**差异的主线：** 别人把「找 / 看 / 搬 / 改」拆给不同 app，每个 app 只擅长一段。Bay 每一段都有对标：组织取 Arc，分栏取终端，搜索取 Find Anywhere 的剪枝规则，编辑取 Typora 的所见即所得，搬运取总双栏的老经验——然后放进同一个窗口、同一套工作区里。单独的任意一段都不新鲜，连起来才是 Bay。

## Differentiation
**Key differentiators（按「别人没有」排序）:**
1. **工作区 = 一整套上下文**：工作区 × 面板区 × 标签三层。切工作区整组换回来（目录、布局、Agent 对话都在），Finder 与其它文件管理器都没有「会话」这一层。借的是 Arc 的工作区。
2. **侧栏按浏览器组织**：固定区（常用目录 / 常用文件，固定文件就是固定它的编辑面板）＋ 临时区（标签跟着面板走，关掉即复位），加上方向不限的分栏。这是 Arc 侧栏标签搬到文件系统上。
3. **剪枝搜索**：用 fd / ripgrep 的 skip 规则默认跳过 7 个依赖目录，规则可改，`.bayignore` 叠一层。在几十万文件的目录里搜的是「你关心的那部分」。借的是 Find Anywhere 的剪枝思路，嵌进文件管理器本体。
4. **暂存区**：跨目录攒一批文件，只记路径不动文件，最后整批丢到任一面板或「复制 / 移动全部」。Finder 的剪贴板只有「一份拷贝」，这是文件版的「多标签收藏夹」。
5. **固定标签 = 固定一个编辑器**：侧栏固定一个 `.md`，点开就是这份文档的编辑面板，关掉再点回来还是它。
6. **Agent 与 UI 同源**：Agent 碰不到你的文件，译文、开面板都走 Bay 自己的 MCP 工具；看的和你看的是同一批文件。
7. **文本处理在面板里**：Markdown 编辑 / 预览 / 实时三态、演示模式、JSON 格式化、便签；不另开编辑器。
8. **顺手管系统文本**：Hosts 分组（开关即保存、自动备份、一次授权）与 Shell 启动文件（语法检查、健康探针、失败回滚、50 份历史）。
9. **工具栏可编辑**：按页存差量，拖图标换序，窄窗按项优先级自动让位。
10. **体面之外的底子**：11.5 MB、不打包 Chromium；废纸篓还原走 Finder 同一份记录（系统没记位置就明说）。

**How we do it differently:** 按「上下文」分组，不按「窗口」分组。Arc 的经验证明了「一个窗口里的工作区 + 侧栏标签」能替代标签页；Bay 把同一套搬到文件系统，再把分栏、搜索、编辑、Agent 塞进同一个工作区。

**Why that's better:** 上下文不丢，结果就在眼前；找得到、搬得动、改得完，全程没有第二个 app。

**Why customers choose us:** 一次装完，日常文件相关的活儿都在这一个窗口里做完。

## Objections
| Objection | Response |
|-----------|----------|
| 和 Finder 比，值不值得换 | 从文件管理器出发，不是替代而是加了一层组织；可以 `open -a Bay`、可以设成默认打开方式、可以和 Finder 互拖 |
| 又是 Electron 吧 | Rust 本体，界面用系统自带 WebView，安装包 11.5 MB |
| 未签名，会不会有风险 | 自签证书，首次需要右键放行；数据只在本机、无账号无联网统计 |
| 面对 Agent 的担心：会不会乱改我的文件 | Agent 只能把结果交回面板，落地由你按 |
| 学习成本 | 交互都借自已证明好用的软件（Arc 的侧栏与工作区、终端分栏、命令面板、Quick Look），没有自己发明概念 |
| 这些别的工具也有 | 分栏有、搜索有、编辑有；工作区 + 侧栏 + 剪枝搜索 + 同窗处理连成一套，和 Find Anywhere、Typora、Forklift 各自的单点比，是省掉切换 |

**Anti-persona:** 只用 Windows / Linux 的人；需要团队协作、云盘同步的人；只用搜索从不打开目录的人。

## Switching Dynamics
**Push:** Finder 窗口越开越多，找不到东西；想改个文本得开另一个 app；大目录搜索被依赖目录刷屏。
**Pull:** 工作区整组切换（Arc 经验）、能剪枝的搜索、同一窗口里编辑与 Agent、11.5 MB 免费开源。
**Habit:** Finder 是系统默认，肌肉记忆强；已经有 Alfred / Raycast 搜文件。
**Anxiety:** 数据安全、不熟悉新工具、怕再装一个用不上的 app。

## Customer Language
**How they describe the problem:**
- 待真实用户反馈后补
**How they describe us:**
- 待真实用户反馈后补
**Words to use:** 窗口、工作区、面板、分栏、一屏、对照、剪枝、搬、改、顺手、本机
**Words to avoid:** 效率神器、革命性、终极、一站式（自用空洞）、AI 驱动
**Glossary:**
| Term | Meaning |
|------|---------|
| 工作区 | 一整套上下文（面板区、侧栏标签）的集合，整组切换 |
| 面板区 | 含若干标签的一块区域，可以继续往右、往下分栏 |
| 标签 | 一个目录 / 文件，一个标签就是一块面板；固定标签关掉再点回来还是它 |
| 暂存区 | 跨目录攒文件的一行，只记路径不动文件 |
| 便签 | 全局共用的一张临时文本纸 |
| 工具箱 | 便签、Hosts、Shell 三个入口 |
| 剪枝搜索 | 用 ignore 规则与 `.bayignore` 把依赖目录从搜索结果里去掉 |

## Brand Values
**1. 原生优先**
*Costs us:* 不用跨平台 UI 框架换取一致观感，只为 macOS 做。

**2. 文件不替你动**
*Costs us:* 危险动作（替换、清空）都停在确认框里，Agent 也只能「交回结果」；牺牲了自动化程度。

**3. 说清楚边界**
*Costs us:* 官网和帮助里主动写清「还没做」的项，不藏着。

**Where each one is enforced:** (code, a published document, or a refused feature)
1. 原生优先 — `docs/adr/0012-window-material-per-skin.md`、不打包 Chromium
2. 文件不替你动 — 冲突策略默认「保留两者」；Agent 只能经 MCP 工具交回结果（`docs/mcp.md`）
3. 说清楚边界 — 官网「现在还没做」一节

## Brand Voice
| Attribute | Means | Doesn't mean | Example line |
|-----------|-------|--------------|--------------|
| 具体 | 讲「哪个窗口里能做什么」，数字与行为都真 | 技术参数堆砌 | 「一块面板区能一直往右切」 |
| 克制 | 一句话说一件事，不加感叹号 | 冷淡、机器腔 | 「改得动文件，不用切到第二个 app」 |
| 诚实 | 没做的不写成做了 | 自黑 | 「签名用的是自签证书」 |

**Tone by context:**
- Support: 直接说清边界和方法
- Launch: 说清这一版新增了什么、改变了什么
- Errors: 说清发生在哪一步、可以怎么做
- Sales: 不适用（免费）
- Social: 短，具体到一条场景
**Terms we own:** 工作区、面板、一屏、剪枝
**Never use (and why):** 「神器」「终极」「颠覆」——空洞；「AI 驱动」——Agent 是可选能力，不是产品定义

## Proof Points
**Metrics:** 安装包 11.5 MB；14 个直接依赖；MIT 开源；后端 175 / 前端 825 项测试
**Customers:** 暂无公开用户数据
**Testimonials:** 暂无
**Value themes:**
| Theme | Proof |
|-------|-------|
| 上下文不丢 | 工作区 × 面板区 × 标签，切工作区整组回来 |
| 找得准 | fd / ripgrep skip 规则 + `.bayignore`，默认跳过 7 个依赖目录 |
| 同窗完成 | 浏览 / 搬运 / 编辑 / 翻译 / Hosts / Agent 同一窗口 |
| 轻 | 11.5 MB，Rust + 系统 WebView |
| 安全 | 数据只在本机，无账号无统计；Agent 交回结果由你落地 |

## Goals
**Business goal:** 让 macOS 用户装上并留下
**Conversion action:** 点安装区的一条 brew 命令或下载 dmg
**Current metrics:** 未见公开数据

## Learnings
| Date | Learning | Evidence | Applies to | Status |
|------|----------|----------|------------|--------|
| 2026-12-11 | 对外只讲差异化亮点（Arc 式工作区与侧栏、剪枝搜索、同窗处理），不讲「大多产品都有」的通用能力 | 用户决定 | 官网、所有对外文案 | active |
| 2026-12-11 | 官网定位为「多功能文件管理器，衍生文件管理 / 文件操作 / 文件处理方向」，不再以 Agent 为第一身份 | 用户决定 | 官网、所有对外文案 | active |

## Changelog
- v2 (2026-12-11) — 补对竞品的逐家分析（Finder / Forklift / Find Anywhere / Typora / nnn 等），差异化改为按「别人没有」排序的亮点清单，明确「组织取 Arc、搜索取 Find Anywhere」的主线；学习记录加入「不讲通用功能」的决定。
- v1 (2026-12-11) — Initial context，由代码库与现有官网自动起草。