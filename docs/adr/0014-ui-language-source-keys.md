# 界面语言：源文案为键，前后端各一张英文表

> 状态：已接受　·　2026-12-01
>
> 相关：`.scratch/i18n/spec.md`、原型 `docs/prototype/bay-i18n-prototype.html`。

界面全部是写死的中文：前端约 1000 条、Rust 约 140 条、原生菜单 38 条。要让它支持简体中文与英文两套界面语言，跟随系统、可在设置里锁定、切了即时生效。这件事的难点不在「怎么翻译」，而在「怎么在不重写整个界面的前提下把文案抽出来」——所以先把键的选择与前后端分工定下来。

## 决策

- **源文案就是键**（gettext 口径）：源码里写 `t('复制路径')`，英文表是一张 `'复制路径' → 'Copy Path'` 的映射，简体中文没有字典（`t()` 原样返回源文案）。不发明 `settings.appearance.accents.title` 这类语义键。
- **只有英文一份译文表，前端 `ui/src/i18n.en.ts`、Rust `src/i18n/en.rs` 各一张。** 两张表都按「源文案 → 英文」排；加第三语言是再添一张表，机制不动。
- **占位符 `{name}` 在渲染时替换**，`t('将 {n} 项移到废纸篓', { n })`。原来 `${}` 的模板串各改写一次；单复数的分支保留调用点的判断。英文分单复数的句子在表里写成 `[单数, 复数]` 两项，按 `vars.n` 选——中文一条源文案对应英文两条，但键仍是源文案，机制不多一层。
- **语言偏好三档** `system` / `zh-Hans` / `en`，默认 `system`，存 `state.json`。`system` 由 Rust 的 `system_language()`（`NSLocale::preferredLanguages`）探测，不以 `navigator.language` 为准。
- **Rust 侧同样以源文案为键**，`src/i18n.rs` 的 `t(source, &[("k", v)])` + 一张英文表；当前语言存 `AtomicU8`，由前端的 `set_ui_language` 设置。错误消息在产生时翻好，字符串契约不变。
- **原生菜单在 Rust 侧重建**：`build_menu(app, lang)`，项 id 不变；预置项（服务 / 隐藏 / 退出 / 最小化…）显式给文案，不吃系统默认的英文。切换后前端清掉 `menuFlagsSent` 缓存让 `sync_menu` 重推勾选。
- **切换即全量重绘**：`setLocale()` → `set_ui_language` → `renderAll()`，不重启、不重载页面；编辑页正文、Agent 会话、面板布局、选中项与焦点不动。
- **不翻数据与「给 Agent 看的」文案**：文件名、卷名、Agent 输出、更新日志正文、MCP 工具描述、系统提示词、TCC 授权文案。

## 考虑过的选项

- **语义键（`settings.appearance.theme`）**：英文表可读性最好，`tsc` 还能靠键的联合类型挡住拼错。代价是纯数据表（`THEME_LABEL`、`LANG_LABEL`、`SKIN_LABEL`…）全要改成键，调用点再解一层，约 1000 个调用点各多一次映射；而且旧测试断言的全是中文结果，得跟着重写。源文案为键时这些表原样留中文、用的时候 `t()` 一包就行，测试也不用动。不采用。
- **后端返回结构化错误（code + 参数），由前端统一渲染文案**：长期看最干净，但 `FsError` 的 `message` 是跨 IPC 契约，122 个后端用例与前端几十处 `toError(...).message` 都要跟着改，而且 OS 级错误原文（`err.to_string()`）本来就没法结构化。不采用。
- **渲染后做 DOM 文本替换**：零改动，但会把用户的中文文件名一起「翻译」掉，动态文案（`将 3 项移到废纸篓`）也匹配不上。直接否掉。
- **`navigator.language` 探测系统语言**：不用碰 Rust。但 WKWebView 报的是应用 bundle 的本地化结果，不是用户系统语言——没做本地化的包会一律报英文，中文系统上首启就是英文。改用 `NSLocale::preferredLanguages`（`objc2-foundation` 已有，加一个 feature）。
- **引入 i18next / `tauri-plugin-os`**：一个运行时 i18n 框架对纯字符串替换是多余的；探测语言也只是一次 `NSLocale` 调用。都不加。
- **监听系统语言变化并即时跟随**：`system` 档在系统设置改语言后要重启才生效。做监听要订阅 `NSLocale.currentLocaleDidChangeNotification` 并接到重绘，收益小、多一条常驻链路。不做，写进 spec 的已知边界。

## 后果

- `ui/src/i18n.ts`（`t` / `setLocale` / `resolveLocale`）+ `ui/src/i18n.en.ts`；`src/i18n.rs` + `src/i18n/en.rs` + `set_ui_language` 命令 + `system_language` 命令。
- 每个文案调用点从字面量变成 `t()`，约 1000 处前端 + 140 处 Rust；纯数据标签表不动。
- `tsc` 不校验 `t()` 的键（键是任意字符串），用两个扫描测试兜底：`ui/test/i18n.test.ts` 扫 `ui/src` 里 `t('…')` 的字面量、`src/i18n.rs` 的测试扫 `src` 里 `t("…"` 的字面量，缺译即失败。
- 英文表是新增的第二份「文案源」：改中文文案时必须同步改英文表的键，否则回退成中文并让扫描测试失败——这是有意的提醒机制，不是负担。
