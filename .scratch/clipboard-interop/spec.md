# 剪贴板互通（系统 NSPasteboard）

## 目标

`⌘C` / `⌘X` / `⌘V` 与系统剪贴板互通：在本应用复制文件，切到 Finder 或别的应用能粘贴；在 Finder 复制文件，回到本应用能粘贴。现状是本应用自己维护一份内存剪贴板，出去进不来。

## 语义（决定全部行为）

- **一个「有效剪贴板」**：内部剪贴板（`{ mode, paths }`，内存，带剪切意图）优先，但只在系统剪贴板仍是本应用写进去的那一份时才有效。判据是写入时记下的 `changeCount` 与系统当前值相等；不相等说明别人改过，内部作废，改用系统剪贴板里的文件。
- **外部来的文件一律按复制处理**：系统剪贴板不携带「剪切」意图，落点是焦点面板的当前目录，走现有 `Copy` 操作——因此照旧有进度、冲突策略、可撤销。
- **本应用剪切后到外部粘贴 = 复制**：写进系统剪贴板的是文件 URL（复制语义），不实现 file promise。
- **清空规则**：复制粘贴后保留剪贴板（与现状一致）；剪切粘贴成功后清空内部剪贴板，并且只在本应用仍是系统剪贴板所有者时清空系统剪贴板——否则再按一次 `⌘V` 会把这批文件又复制一遍。
- **文字选中时不变**：`⌘C` 仍走原生编辑菜单复制文字，不写文件 URL。

## 形态

- 后台每 500ms 读一次 `changeCount`，变了才读文件 URL，用事件 `clipboard:changed { changeCount, paths }` 推给前端；前端 `store.systemClip` 只活在内存里，不进 `state.json`。
- 「粘贴」的可用性与文案（`粘贴 N 项`）按有效剪贴板的长度算；行菜单、面板空白菜单、`⌘V` 三条入口同源。
- 内部剪贴板失效时（别人改过系统剪贴板），剪切态的淡出跟着消失，不弹提示。

## 契约

新增两条命令、一个事件：

| 命令 | 入参 | 返回 | 说明 |
| --- | --- | --- | --- |
| `clipboard_write` | `{ paths }` | `{ changeCount }` | 主线程；`clearContents` 后写 `NSPasteboardTypeFileURL` 的 NSURL 数组，返回新 `changeCount` |
| `clipboard_read` | `{}` | `{ changeCount, paths }` | 主线程；`readObjectsForClasses:options:` 读回后按 `isFileURL` 过滤，没有文件时 `paths` 为空 |

事件 `clipboard:changed: { changeCount, paths }`。

落地时命令 38 → 40、事件 16 → 17，架构文档 §8 的表与计数一并改。

## 实现要点

- `src/platform/clipboard.rs`：`objc2-app-kit` 的 feature 加 `NSPasteboard`；读写在主线程（`run_on_main_thread`），轮询线程只负责发现变化、不带业务判断。
- 外部来源的路径在 `fs_op` 入口照旧过一遍校验（绝对路径、源存在、目标不在源子树），不新增校验层。
- 前端 `ui/src/clip.ts` 两个纯函数，单测目标：
  - `effectiveClip(store)` → `{ mode: 'copy' | 'cut', paths } | { mode: 'copy', paths, external: true } | null`；
  - `pastePlan(clip, destDir)` → 复制 / 移动 / 拦下（剪切到原目录）。
- 写入时前端先乐观更新 `store.systemClip`（用命令返回的 `changeCount` 与 paths），轮询事件到货只做纠正，避免 500ms 内的可用性抖动。
- 「粘贴」的可用性与文案只有一个来源：`ctxFor` / `menuContext` 里的 `clip` 改成有效剪贴板的长度，工具栏置灰、菜单隐项与 `⌘V` 的判断都从这里来；键盘入口 `pasteInto` 再读一次 `effectiveClip`，不吃过期缓存。

## 边界

- 不做 file promise：本应用剪切后去外部粘贴是复制。
- 不处理系统剪贴板里的非文件类型（文本、位图、RTF），也不做「文件 + 文字」混合语义。
- 剪贴板不持久化，重启即空（现状）。
- 外部拖入不经过剪贴板，保持不变。

## 验收

- 单测：`effectiveClip` 三态（内部 / 外部 / 空）与 `changeCount` 失配即失效；`pastePlan` 的复制、移动、同目录拦截；文案计数。
- 手测（用 demo 文件，禁止真实文件）：复制 → Finder 粘贴；Finder 复制 → 本应用粘贴（跨盘、同名走「保留两者」）；剪切 → 粘贴后内部与系统剪贴板都清掉；在别处改剪贴板后内部复制态失效、剪切淡出消失；剪贴板为空时「粘贴」不出现、`⌘V` 提示空。

## 落地时同步改的文档

- `docs/architecture.md` §8（IPC 表与计数）、§9.4（清空与所有者规则）、§10（菜单可用性）。
- `README.md`「还没有」里删掉「与 Finder 的剪贴板互通」。
