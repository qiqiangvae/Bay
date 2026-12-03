# 编辑器手感：对齐 SoloMD 的实时与源码编辑

状态：进行中（2026-12-03 起）

## 边界

- 只动编辑器模块：`ui/src/editor.ts`、`mddeco.ts`、`mdtables.ts`、`mdfront.ts`、`mdcjk.ts`、`edhold.ts`、`edkeys.ts` 一类编辑器文件，加上 `style.css` 的编辑页段落。
- 不碰核心操作逻辑：三态（编辑 / 预览 / 实时）、显式存盘与冲突条、面板与标签结构、键位归属、Rust 侧命令。
- 视觉与交互打磨走 unslop 流程，涉及布局或配色的一律先出原型再改代码。

## SoloMD 对照（=`ui/src/lib` 下的证据）

| SoloMD | 行数 | 解决什么 | Bay 现状 | 结论 |
| --- | --- | --- | --- | --- |
| `cm-cjk-emphasis.ts` | 148 | 全角标点收尾、右边紧跟汉字时 `**…**` 收不起来 | 同样坏（lezer 无 CJK 扩展），且文档面板正则照样加粗，两处不一致 | **已借鉴**：`mdcjk.ts` |
| `cm-ime-guard.ts` | 172 | 组字中重建装饰会把没上屏的拼音弄丢 | 每次 `docChanged` 无条件重建 | **已借鉴**：`edhold.ts` 的组字位 |
| `cm-drag-aware.ts` | 127 | 拖选时重挂 DOM、断掉指针捕获 | 每个 selection 变化都重算可见区 | **已借鉴**：`edhold.ts` 的拖选位 |
| `cm-live-blocks.ts` | 4395 | 表格渲染态原地改格、公式、Mermaid、HTML 块 | 有表格 / 图片 / front matter；进表就露源码；无公式与图表 | 表格那段待排；图表是功能不是手感 |
| `cm-line-boundary.ts` | 123 | 实时态行内 padding 让 Home/End 与落点跑到下一行 | 标题行确有 `padding-top`，待真机确认 | 待验证 |
| `cm-fence-completion.ts` | ~? | ``` + Enter 自动收尾围栏 | 无（`insertNewlineContinueMarkup` 不补围栏） | 待排 |
| `cm-cjk-dblclick.ts` | 131 | 双击选中一整段中文 | 走 CM 默认口径（中文里偏碎） | 待排 |
| `cm-preserve-focus.ts` / `cm-session-restore.ts` | 32 / 119 | 换形态、重建面板后焦点与滚动回位 | 已有自己的机制 | 对齐即可 |

## 本轮已落地

1. **中文强调**：`ui/src/mdcjk.ts`。同名 `parseInline` 覆盖内置 Emphasis，只改它算出来的开合标记；口径按 CommonMark CJK 修正（全角标点不算标点、汉字算字母）。验证过的例子：
   - `**限制：**硬链接`、`**重要：**続きを書く`、`**Important:**后面`、`**注意,**下文`：加粗（改前都不加粗）；
   - `**bold:**text`（ASCII 标点收尾、右边是字母）：照旧不加粗（修正不覆盖这一段）；
   - `snake_case_name`、`a*b*c`：照旧不加粗。
2. **重建冻结**：`ui/src/edhold.ts`，两个 bit 记「组字中」「指针按着」。`decorationPlugin` 在冻结期只把旧装饰按事务映射，上屏 / 松手后补一次重建；指针松开监听挂在 window 上，编辑器外面松手也结算。

## 待做（按收益 / 成本排）

1. **选区露标记的粒度**：现在选区覆盖到的标记全露，拖选跨三段就整页跳。建议只在「光标所在行」露（预览态不变）。改 `mddeco.ts` 的 `markOpen` 一处，但属交互口径变化，需要确认。
2. **表格渲染态原地改格**：现在是「光标进表 → 撤掉渲染露源码」。要让表一直渲染、点哪格改哪格，得把 `mdtables.ts` 的 widget 改成可编辑单元，工作量最大。
3. **行边界夹住**：实时态标题行有 `padding-top`，Home/End 与点击落点可能落到相邻行。先在真机确认再接。
4. **围栏补全**：``` + Enter 自动补收尾行。
5. **CJK 双击选词**：双击中文按整段选，而不是一个字。

## 视觉与交互打磨（unslop，待确认方向）

方向（五行）：

- 产品：macOS 文件管理器里顺手改 Markdown 的地方，给天天开终端的人用。
- 性格：安静、准确、手上不飘。
- 世界：纸张与墨，和 Finder 的毛玻璃叠在一起。
- 亮点：正文本身就是亮点——标题的层级差与表格的整块渲染；周围不抢色。
- 签名：模式切换三段（编辑 / 预览 / 实时）里选中那段的一道细底线。

审计要改的（都不动布局）：

- 三段切换的选中态现在只有底色差，缺一道区分「当前态」的细节；
- 右下角悬浮「?」与状态区处在两个视觉层级，状态区数字缺 `tabular-nums`；
- 聚焦环只在键盘走到时出现，编辑器内部没有对应的可见反馈；
- 模式切换与标记露出已有 180ms 过渡，需按 tokens 统一成一条曲线、两档时长。

改动前先出原型 `docs/prototype/bay-editor-feel-prototype.html`，用户点头再落到 `style.css` 编辑页段落。

## 验收

- `pnpm test`（48 文件 642 项）、`tsc --noEmit`、`vite build` 全通过。
- 真机：中文输入法组字不掉字；`**限制：**硬链接` 在实时与预览里加粗；拖选长文不抖。
