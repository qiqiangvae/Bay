//! 系统首选语言：`locale` 是 system 时，界面语言按它解析。

use objc2_foundation::NSLocale;

/// macOS 的首选语言第一项（如 `zh-Hans-CN`、`en-US`）；取不到返回空串。
pub fn preferred_language() -> String {
    NSLocale::preferredLanguages()
        .iter()
        .next()
        .map(|lang| lang.to_string())
        .unwrap_or_default()
}
