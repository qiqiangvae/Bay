//! 运行时切换 Dock 图标：四个样式，前端在设置页选，启动时按保存的选择再应用一次。
//!
//! 只作用于运行中的 Dock 与 ⌘-Tab。Finder / 启动台里显示的是安装包自带的 `icon.icns`，
//! 运行期改不了——那要动 .app 包，代价是重签与重新公证。

use objc2::{AnyThread, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSImage};
use objc2_foundation::NSData;

const BAY: &[u8] = include_bytes!("../assets/appicons/bay-512.png");
const BLINDS: &[u8] = include_bytes!("../assets/appicons/blinds-512.png");
const LEAF: &[u8] = include_bytes!("../assets/appicons/leaf-512.png");
const COVE: &[u8] = include_bytes!("../assets/appicons/cove-512.png");

/// 未知 id 一律回到默认样式，不在边界上多做一层校验。
fn png(style: &str) -> &'static [u8] {
    match style {
        "blinds" => BLINDS,
        "leaf" => LEAF,
        "cove" => COVE,
        _ => BAY,
    }
}

/// 必须在主线程调用（命令侧用 `run_on_main_thread` 兜）。
pub fn set_icon(style: &str) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let data = NSData::with_bytes(png(style));
    let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) else {
        return;
    };
    let app = NSApplication::sharedApplication(mtm);
    // AppKit 的 setter 标了 unsafe：调用方保证在主线程、且图片可解码。
    unsafe { app.setApplicationIconImage(Some(&image)) };
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 与前端 `AppIconStyle` 一一对应。
    const STYLES: [&str; 4] = ["bay", "blinds", "leaf", "cove"];

    #[test]
    fn every_style_maps_to_its_own_png() {
        let mut seen: Vec<&[u8]> = Vec::new();
        for style in STYLES {
            let bytes = png(style);
            assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n", "{style} 不是 PNG");
            assert!(!seen.contains(&bytes), "{style} 与其他样式共用了同一张图");
            seen.push(bytes);
        }
    }

    #[test]
    fn unknown_style_falls_back_to_default() {
        assert_eq!(png("nope"), png("bay"));
    }
}
