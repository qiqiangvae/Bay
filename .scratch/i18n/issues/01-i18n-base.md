# 基座：前端 i18n、语言偏好与切换

Status: resolved
Type: task

- 新增 `ui/src/i18n.ts`（`LOCALE_PREFS` / `LOCALE_LABEL` / `resolveLocale` / `setLocale` / `uiLang` / `t`），`ui/src/i18n.en.ts` 先放空表。
- `Store.locale` + `PREF_DEFAULTS.locale = 'system'` + `save_state` / `restoreState` 读写（旧文件缺字段按 `system`）。
- Rust `system_language()` 命令（`NSLocale::preferredLanguages`，取不到返回空串）；`Cargo.toml` 的 `objc2-foundation` 加 `NSLocale` feature。
- `boot()`：`restoreState` 之后、首帧 `renderAll()` 之前解析语言并 `setLocale`。
- 设置页「外观」加「语言」分组 + 「界面语言」三档分段控件；`applySetting('locale', …)` 走 §6 的切换流程（含清 `menuFlagsSent`、重绘设置页与文档页、收起浮层）。
- `ui/index.html` 静态文案（`data-tip` / `aria-label` / 重置弹窗）在 `boot()` 末尾写一遍；`<html lang>` 跟着换；切换时重跑。
- 验收：三档可切、切换即时生效且不丢编辑内容、重启后保持；`locale` 出现在 `state.json`。
