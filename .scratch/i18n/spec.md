# 界面语言：简体中文与 English

## 1. 背景

界面文案现在全部写死中文：前端 `ui/src` 约 1000 条（含 `index.html` 里几条静态文案）、Rust 侧约 140 条（错误消息、操作状态、Agent 状态、更新检查）、原生菜单栏 38 条。非中文用户装上之后只能看中文。

要做的是**界面语言**这件事本身：跟随系统语言，可在设置里锁定成简体中文或 English，切了立刻生效，不重启。它与「能力 · 翻译」（把文件内容交给 Agent 翻译）没有关系。

## 2. 目标与非目标

### 目标

- 两套界面语言：简体中文（`zh-Hans`）、英语（`en`）。偏好三档：跟随系统（默认）/ 简体中文 / English。
- 全部界面文案双语：侧栏、工具栏、列表 / 图标 / 分栏视图、面板头与面板区、右键菜单、macOS 菜单栏、设置页全部模块、搜索浮层、编辑页、Agent 页与会话页、结果页、欢迎页、文档页、简介抽屉、各类对话框 / toast / 悬浮提示 / 空态 / 状态区。
- Rust 侧的面向用户文案跟着界面语言走：文件操作错误、进度与取消、更新检查、Agent 连接状态、卷与应用探测结果。
- 帮助文档（`docs/help.md`）出英文版，文档页按当前语言取一份。
- 语言偏好写进 `state.json`；旧文件缺字段按「跟随系统」。切换语言不重启、不丢编辑中的内容与 Agent 会话。
- 加德语法语之类第三种语言时不用重写机制（加密文一份译文表即可）。

### 非目标

- **不翻数据**：文件名、目录名、卷名、应用显示名、Agent 输出、译文内容、更新日志正文（远端 Release 的 `body`）。
- **不翻给 Agent 看的**：`src/app/mcp.rs` 的工具描述与 `ui/src/prompt.ts` 的系统提示词口径（那是模型输入，不是界面）。
- **不翻开发期日志**：`eprintln!` / `console.warn` 里的话。
- **不做系统本地化**：TCC 授权弹窗（`Info.plist` 的 `NS*UsageDescription`）、`NSOpenPanel` / `NSSavePanel` 的按钮与标题 —— 它们由 macOS 按系统语言决定，不受应用内语言影响。
- 不做第三语言、不翻 README / 官网、不做内容翻译。

## 3. 术语

- **界面语言**：应用自己画出来的文字用哪种自然语言。当前取值 `zh-Hans` / `en`。
- **语言偏好**：用户的选择，`system` / `zh-Hans` / `en`，存 `state.json`。`system` 表示「按系统语言算」，不是一种语言。
- **源文案**：写在源码里的中文文案，同时充当译文表的键。
- **译文表**：`源文案 → 英文` 的一张表，只有英文一份。
- **占位符**：源文案里 `{name}` 形态的洞，渲染时换成调用方给的参数。

## 4. 语言模型

### 4.1 偏好

`Store.locale: LocalePref`，`LocalePref = 'system' | 'zh-Hans' | 'en'`，默认 `'system'`，进 `PREF_DEFAULTS`，写进 `state.json` 顶层 `locale`。读回时不在三档里就按 `'system'`。

设置页「外观」模块新增分组「语言」，一行「界面语言」：

| 档位 | 中文界面下的标签 | 英文界面下的标签 |
| --- | --- | --- |
| `system` | 跟随系统 | System |
| `zh-Hans` | 简体中文 | 简体中文 |
| `en` | English | English |

语言名的标签是自称（简体中文 / English），不随界面语言改；只有 `system` 那档的「跟随系统 / System」跟着翻。

### 4.2 系统语言探测

Rust 命令 `system_language() -> String`，取 `NSLocale::preferredLanguages()` 第一项（如 `zh-Hans-CN`、`en-US`）。取不到返回空串。解析规则：以 `zh` 开头 → `zh-Hans`；其余非空 → `en`；空串（探测失败）→ 保持 `zh-Hans`——探不到时按应用的原语言，而不是把中文用户甩到英文。

探测只在 `locale === 'system'` 时发生：启动一次；切换档位时按需再取一次。

### 4.3 生效时机

- **启动**：`boot()` 里 `loadState` / `restoreState` 之后、第一次 `renderAll()` 之前，解析出界面语言并 `setLocale()`；同时调 `set_ui_language` 让 Rust 与原生菜单对齐。
- **切换**：设置里选中即生效，见 §6。
- **跟随系统**：只在启动与切回该档时读一次系统语言。运行期间用户在系统设置里改语言，重启 Bay 后生效（不监听系统语言变化）。

## 5. 文案机制

### 5.1 前端

新增 `ui/src/i18n.ts`：

```ts
export type UiLang = 'zh-Hans' | 'en';
export const LOCALE_PREFS = ['system', 'zh-Hans', 'en'] as const;
export const LOCALE_LABEL: Record<LocalePref, string>;   // 自称，不翻
export function setLocale(lang: UiLang): void;
export function uiLang(): UiLang;
export function resolveLocale(pref: LocalePref, system: string): UiLang;
export function t(source: string, vars?: Record<string, string | number>): string;
```

- **源文案为键**（gettext 口径）。`zh-Hans` 没有字典：`t()` 只做占位符替换，原样返回源文案。`en` 查 `ui/src/i18n.en.ts`，它把 `ui/src/i18n/` 下七个分片（`common` / `shell` / `widgets` / `settings` / `main` / `agent` / `editor`）合并成一张 `Record<string, string>`；查不到就回退源文案，并在开发期 `console.warn` 一次。分片只是编辑上的分区，同一句话只在一个分片里定义。
- **占位符**：`{name}`，参数值 string / number；没给到的占位符原样留在结果里（拼错的洞看得见，比静默吞掉好）。
- **单复数**：英文译文可以写成 `[单数, 复数]` 两项，按 `vars.n` 选（没有 `n` 当复数）；中文不分单复数，永远是源文案。动作表里本来就有「一项 / N 项」两条源文案的地方（`plural()`）继续各走各的键。
- **渲染时求值**：`t()` 只在渲染 / 拼文案的时候调，不在模块顶层把数据表翻掉。`THEME_LABEL` 这类纯数据表继续放中文，用的时候 `t(THEME_LABEL[mode])`。
- **语言名**：界面语言那一行的选项是自称（简体中文 / English），只有 `system` 那档跟着翻；「目标语言」与「常用语言」是功能选项，展示点包 `t()`，英文界面下列表显示 English / Japanese / French…
- **模板串改占位符**：`` `将 ${n} 项移到废纸篓` `` → `t('将 {n} 项移到废纸篓', { n })`。条件文案（单数 / 复数、有无名字）保留原有的分支，分支里各自 `t()`。
- **静态 HTML**：`ui/index.html` 里的固定文案（侧栏收起按钮的 `data-tip` / `aria-label`、搜索按钮、简介标题、重置弹窗）在 `boot()` 末尾用 `t()` 写一遍；`<html lang>` 跟着界面语言换（`zh-Hans` / `en`）。语言切换时同一步重跑。

### 5.2 Rust

新增 `src/i18n.rs`，与前端同口径（源文案为键、中文零字典、英文一张表）：

```rust
pub enum Lang { Zh, En }
pub fn lang() -> Lang;              // 全局当前语言
pub fn set_lang(lang: Lang);
pub fn t(source: &str, vars: &[(&str, &str)]) -> String;   // 占位符替换 + 英文查表
```

- 全局语言存在 `AtomicU8`，`set_ui_language(lang: String)` 命令设置它，并顺带重建原生菜单（§5.3）。默认 `Zh`，所以 `cargo test` 里断言中文的用例不用改。
- 所有面向用户的 Rust 文案改走 `t()`：`core/*` 的 `FsError` 消息、`app/commands.rs`、`app/update.rs`、`app/history.rs`、`app/agent.rs`、`platform/*`。`format!("「{name}」已存在")` 改写成 `t("「{name}」已存在", &[("name", &name)])`。
- 英文表在 `src/i18n/en.rs`（`const` 数组，一行一条），只收源文案与英文两个字段。

### 5.3 原生菜单

- `build_menu` 从 `src/app/menu_text.rs` 取标题：那里只有 `ZH` / `EN` 两份 `Texts` 结构体，按当前语言选一份。菜单项 id 与结构不变，所以前端的勾选、事件、`dispatch_edit` 都不用动。
- 预置项（关于 / 服务 / 隐藏 / 隐藏其他 / 全部显示 / 退出 / 撤销 / 重做 / 剪切 / 复制 / 粘贴 / 全选 / 最小化 / 缩放 / 关闭窗口）显式传文案，不再拿系统默认的英文。菜单项 id 不变。
- `set_ui_language` 重建菜单后，前端的勾选缓存（`menuFlagsSent`）要清掉，`renderStatusBar()` → `syncNativeMenu()` 重推一次勾选。

### 5.4 帮助文档

`ui/src/docs/help.md` 旁边出一份 `ui/src/docs/help.en.md`，`?raw` 两份都打进包；文档页渲染时按当前界面语言选一份（目录从同一份正文出）。改语言时已打开的文档页由 `renderAll()` 重画。

## 6. 切换行为

设置 › 外观 › 语言 › 界面语言 选中某档后：

1. 写 `store.locale`；`system` 档按 §4.2 探测解析成 `zh-Hans` / `en`。
2. `setLocale(lang)`：换字典、换 `<html lang>`、重写 `index.html` 里的静态文案。
3. `ipc.setUiLanguage(lang)`：Rust 设全局语言并重建原生菜单；清 `menuFlagsSent`。
4. `renderAll()`：侧栏、面板、状态区、工具栏全部重画；设置页正文、已打开的文档页跟着重画；打开着的菜单 / 提示浮层直接收起。
5. `scheduleSave()`。

不打断的东西：焦点所在的输入框与光标位置、编辑页未保存的正文、Agent 会话与正在进行的轮次、面板布局与选中项、文件列表滚动位置。切语言只换文字，不动状态。

## 7. 覆盖清单

### 前端

| 区域 | 文件 |
| --- | --- |
| 侧栏、标签、状态区 | `sidebar.ts`、`workspace.ts`、`main.ts` |
| 工具栏、面板头、列表 / 图标 / 分栏 | `actions.ts`、`menu.ts`、`panehead.ts`、`panes.ts`、`list.ts`、`columns.ts`、`layout.ts` |
| 右键菜单、菜单浮层 | `menu.ts`、`menus.ts` |
| 设置页九个模块 | `settings.ts`、`appearance.ts`、`accent.ts`、`agentpresets.ts`、`textfile.ts`、`fontpick.ts` |
| 搜索浮层 | `palette.ts`、`palettecore.ts`、`edsearch.ts` |
| 编辑页 | `editor.ts`、`md*.ts`、`textfile.ts`、`result.ts` |
| Agent / 会话 / 结果页 | `agent.ts`、`sessions.ts`、`result.ts`、`translate.ts`、`prompt.ts`（只翻面板外壳与错误，不翻提示词） |
| 简介抽屉 | `inspector.ts`、`size.ts` |
| 欢迎页、文档页、更新 | `welcome.ts`、`doc.ts`、`update.ts` |
| 对话框、toast、提示气泡、拖放文案 | `dialogs.ts`、`tip.ts`、`drag.ts`、`undo.ts` |
| 静态 HTML | `ui/index.html` |
| 帮助文档 | `docs/help.md` / `docs/help.en.md` |

### Rust

`core/error.rs`、`core/browse.rs`、`core/ops.rs`、`core/archive.rs`、`core/text.rs`、`core/image.rs`、`core/measure.rs`、`core/pathutil.rs`、`core/watch.rs`、`app/commands.rs`、`app/update.rs`、`app/history.rs`、`app/agent.rs`、`platform/volumes.rs`、`platform/apps.rs`、`platform/finder.rs`、`platform/reveal.rs`、`platform/fonts.rs`、`platform/appicon.rs`、`main.rs`（菜单）。

`src/app/mcp.rs` 的 54 条工具描述不翻。

## 8. 边界与异常

- **缺译**：回退中文源文案；开发期 `console.warn` 一次（同一个键只报一次）。
- **译文表键必须与源文案逐字一致**：`ui/test/i18n.test.ts` 扫 `ui/src` 里 `t('…')` / `t(\`…\`)` 的字面量参数，键不在英文表里即失败；Rust 侧 `src/i18n.rs` 的同名测试扫 `src` 里 `t("…"` 的字面量参数，键不在英文表里即失败。这是「全量」的兜底。
- **动态源文案**：`t(某个变量)` 不进扫描；只在「本来就取自数据表」的地方出现，数据表的值本身出现在别处的 `t()` 里，由扫描覆盖。
- **用户可见的名字不翻**：工作区名、面板区名、标签名、自定义固定名、文件名、卷名。新建工作区时默认名按当前语言生成（`工作区 1` / `Workspace 1`），存下来之后不再变。
- **数字与单位**：沿用现有格式化（`114 项` / `114 items`、`11.4 MB` 不变）；单位词在源文案里占位。
- **文件面板里的键盘提示**：`⌘`、`⇧`、`F5` 这类键位符号不翻，只有它们前后的词换。

## 9. 英文用词

同一概念在英文界面里只用一个词。优先沿用代码里的既有命名：

| 中文 | 英文 |
| --- | --- |
| 工作区 | Workspace |
| 面板区 | Pane Group |
| 面板 | Pane |
| 标签 | Tab |
| 固定标签 | Pinned Tab |
| 侧栏 | Sidebar |
| 简介 | Inspector |
| 结果页 | Result |
| 翻译 / 译文 | Translation |
| 废纸篓 | Trash |
| 分栏 | Split |
| 图标视图 | Icon View |
| 列表视图 | List View |
| 分栏视图 | Column View |
| 面包屑 | Breadcrumb |
| 检查更新 | Check for Updates |
| 更新日志 | Release Notes |
| 帮助与快捷键 | Help & Shortcuts |
| 数据与关于 | Data & About |
| 应用与操作 | Apps & Actions |
| 搜索 | Search |
| 过滤 | Filter |

## 10. 落地顺序

| 票 | 内容 |
| --- | --- |
| 01 | 基座：`i18n.ts` + `i18n.en.ts` 骨架、`locale` 偏好（Store / 默认值 / 读写 `state.json`）、`system_language` 命令、启动解析、`setLocale`、切换流程（重绘 + 清勾选缓存）、设置页语言行、`index.html` 静态文案、`<html lang>` |
| 02 | Rust：`src/i18n.rs` + 英文表 + `set_ui_language` + 原生菜单双语（`build_menu` / 预置项） |
| 03 | Rust 文案双语：`core/*`、`app/*`、`platform/*` 的错误与状态文案 |
| 04 | 前端 A：外壳与列表 —— `sidebar` / `workspace` / `actions` / `menu` / `menus` / `panes` / `panehead` / `list` / `columns` / `layout` / `inspector` / `size` / `dialogs` / `tip` / `drag` / `undo` / `format` / `state` / `welcome` |
| 05 | 前端 B：设置页全部模块与它们引用的数据表（`settings` / `appearance` / `accent` / `agentpresets` / `textfile` / `fontpick`） |
| 06 | 前端 C：`main.ts` 的编排文案（toast、菜单动作、状态区、搜索回显、翻译流程） |
| 07 | 前端 D：`agent` / `sessions` / `result` / `translate` / `update` / `doc` / `palette` / `edsearch` / `editor` / `md*` / `prompt`（只翻外壳） |
| 08 | 英文帮助文档、原型同步、文档（architecture / README / ADR / GLOSSARY）、全量测试 |

## 11. 验证

- `pnpm test`（含新增：`i18n` 单元测试、译文覆盖校验）与 `cargo test`（含 `i18n::t` 与英文表覆盖校验）。
- 手动：三档逐一切换（在中英文界面下各切一次）、重启后保持、跟随系统（系统语言改成英文后重启）、原生菜单栏与勾选、英文下触发文件错误（无权限目录 / 重名）看提示、帮助文档双语、编辑页有未保存内容时切语言不丢。

## 12. 修订记录

- 2026-12-01：首版；同日补上七分片结构与「探测不到系统语言时保持中文」的口径。
