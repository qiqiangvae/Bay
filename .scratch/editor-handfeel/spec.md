# 编辑器手感：对齐 SoloMD 的实时与源码编辑

状态：进行中（2026-12-03 起）

## 边界

- 只动编辑器模块：`ui/src/editor/index.ts`、`ui/src/editor/md/` 下的 `mddeco.ts`、`mdtables.ts`、`mdfront.ts`、`mdcjk.ts`，以及 `edhold.ts`、`edgesture.ts`、`edkeys.ts` 一类编辑器文件，加上 `style.css` 的编辑页段落。
- 不碰核心操作逻辑：三态（编辑 / 预览 / 实时）、显式存盘与冲突条、面板与标签结构、键位归属、Rust 侧命令。
- 唯一的跨模块口子：右键菜单（`menus.ts`）长出一个「带个数框的项」，以及底栏那枚状态点需要的 `editorTone` 钩子（`state.ts` / `main.ts` / `sidebar.ts` 各一处）。
- 视觉与交互打磨走 unslop 流程，涉及布局或配色的一律先出原型再改代码。

## SoloMD 对照（=`ui/src/lib` 下的证据）

| SoloMD | 行数 | 解决什么 | Bay 现状 | 结论 |
| --- | --- | --- | --- | --- |
| `cm-cjk-emphasis.ts` | 148 | 全角标点收尾、右边紧跟汉字时 `**…**` 收不起来 | 同样坏（lezer 无 CJK 扩展），且文档面板正则照样加粗，两处不一致 | **已借鉴**：`mdcjk.ts` |
| `cm-ime-guard.ts` | 172 | 组字中重建装饰会把没上屏的拼音弄丢 | 每次 `docChanged` 无条件重建 | **已借鉴**：`edhold.ts` 的组字位 |
| `cm-drag-aware.ts` | 127 | 拖选时重挂 DOM、断掉指针捕获 | 每个 selection 变化都重算可见区 | **已借鉴**：`edhold.ts` 的拖选位 |
| `cm-line-boundary.ts` | 123 | 实时态行内 padding 让 Home/End 与落点跑到下一行 | 标题行确有 `padding-top` | **已借鉴**：`edgesture.ts` |
| `cm-cjk-dblclick.ts` | 131 | 双击选中一整段中文 | 走 CM 默认口径（中文里偏碎） | **已借鉴**：`edgesture.ts` |
| `cm-live-blocks.ts` | 4395 | 表格渲染态原地改格、公式、Mermaid、HTML 块 | 表格已有原地改格（`mdtables.ts`），无公式与图表 | 表格段**已对齐**；图表是功能不是手感 |
| `cm-fence-completion.ts` | — | ``` + Enter 自动收尾围栏 | 无（`insertNewlineContinueMarkup` 不补围栏） | **已借鉴**：`mdedit.ts` 的 `continueFence` |
| `cm-preserve-focus.ts` / `cm-session-restore.ts` | 32 / 119 | 换形态、重建面板后焦点与滚动回位 | 已有自己的机制 | 对齐即可 |

## 本轮已落地

1. **中文强调**（`mdcjk.ts`）：同名 `parseInline` 覆盖内置 Emphasis，只改它算出来的开合标记；口径按 CommonMark CJK 修正（全角标点不算标点、汉字算字母）。
   - `**限制：**硬链接`、`**重要：**続きを書く`、`**Important:**后面`、`**注意,**下文` 加粗；
   - `**bold:**text`（ASCII 标点收尾、右边是字母）不加粗，`snake_case_name`、`a*b*c` 照旧。
2. **重建冻结**（`edhold.ts`）：两个 bit 记「组字中」「指针按着」，`decorationPlugin` 在冻结期只把旧装饰按事务映射，上屏 / 松手后补一次重建；指针松开监听挂在 window 上，编辑器外面松手也结算。
3. **选区露标记的粒度**（`mddeco.ts`）：只在「光标所在行」露标记——空光标只露它压住的那一个，带选区只露光标那一行（多光标各算各的行）；预览态不变。
4. **行边界夹住**（`edgesture.ts`）：Home / End 与 `⇧` 扩选夹在本逻辑行内，实时态被 `padding-top` 撑高的标题行不会把人带到邻行；不便定位时退回硬边界。
5. **围栏补全**（`mdedit.ts`）：光标在行尾、刚敲完开头围栏（``` 或 ~~~，含缩进）时，回车补一个空行和收尾行；后面已有收尾行就不再补。
6. **CJK 双击选词**（`edgesture.ts`）：用原生 `Intl.Segmenter` 切词，双击按词选、三击整行不含行尾换行；只挂在编辑与实时两态。
7. **表格**（`markdown.ts` / `mdtables.ts` / `style.css`）：
   - 渲染表补竖线成网格：只加单元格之间的 0.5px `--line`，最后一列不加（否则与外框叠成 1px），横线与外框不动；
   - 右键菜单按方位补齐：本列对齐 → 上方插入行 / 下方插入行 / 删除本行 → 左侧插入列 / 右侧插入列 / 删除本列；表头与分隔行没有「上方插入行」；
   - 四个插入项带个数框（默认 1）：移到那一行就直接敲数字、回车确认，插 1 个仍是一次点击；
   - `⌘↵` 在表里补一行：源码态光标在表内，或正在改实时态某一格时都算；表头补在第一行表体之前。
8. **视觉收口（unslop）**：三段切换的当前态贴底一道 1.5px 强调色细线；底栏编辑页那截换成等宽数字 + 5px 状态点（绿 / 强调 / 红）；右下角「?」收到 24px 且悬停走强调色；正文内边距 16/24；去掉标记露出的 `font-size` 过渡（布局属性，打字会抖）。

## 待做

- 公式、Mermaid、Callout、高亮、脚注、HTML 块、列表回车、围栏 / 斜杠 / 文件链接补全、选区浮条、富文本粘贴、稳定点击、专注 / 打字机模式已按 `docs/prototype/bay-editor-experience-prototype.html` 落地（`ui/src/editor/md/`；两个模式在设置 › 编辑器里开关）。
- 面板里那种只读渲染表（`.a-table`）没有跟着加网格线：编辑页与面板口径不一致是已知取舍，要统一是同一处 CSS 的两行。

## 视觉与交互打磨（unslop）方向

- 产品：macOS 文件管理器里顺手改 Markdown 的地方，给天天开终端的人用。
- 性格：安静、准确、手上不飘。
- 世界：纸张与墨，和 Finder 的毛玻璃叠在一起。
- 亮点：正文本身就是亮点——标题的层级差与表格的整块渲染；周围不抢色。
- 签名：模式切换三段（编辑 / 预览 / 实时）里选中那段的一道细底线。

原型：`docs/prototype/bay-editor-feel-prototype.html`（周边打磨）、`docs/prototype/bay-table-grid-prototype.html`（表格网格线与插入行列）。

## 验收

- `pnpm test`、`tsc --noEmit`、`vite build` 全通过。
- 真机：中文输入法组字不掉字；`**限制：**硬链接` 在实时与预览里加粗；拖选长文不抖；表格有竖线且右键能按方位加删行列、个数框能一次插多行；`⌘Z` 后表结构一步还原。
