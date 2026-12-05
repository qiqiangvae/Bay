//! 系统「减少透明度」开关：CSS 那边没有可靠的办法探测（Safari 不认 prefers-reduced-transparency），
//! 只能直接问系统。

use objc2_app_kit::NSWorkspace;

/// 系统设置 → 辅助功能 → 显示 →「减少透明度」是否打开。
pub fn reduce_transparency() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceTransparency()
}
