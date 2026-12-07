//! 运行时切换 Dock 图标：一款「窗外海」× 三档渐变配色，前端在设置页选，启动时按保存的选择再应用一次。
//!
//! 只作用于运行中的 Dock 与 ⌘-Tab。Finder / 启动台里显示的是安装包自带的 `icon.icns`，
//! 运行期改不了——那要动 .app 包，代价是重签与重新公证。

use objc2::{AnyThread, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSImage};
use objc2_foundation::NSData;

/// 三档渐变各一张 512px PNG，由 `scripts/build-appicons.mjs` 从
/// `ui/src/assets/appicons/*.svg` 生成，两边文件名一一对应。
const ICONS: &[(&str, &[u8])] = &[
    ("new", include_bytes!("../assets/appicons/new-512.png")),
    (
        "graphite",
        include_bytes!("../assets/appicons/graphite-512.png"),
    ),
    ("paper", include_bytes!("../assets/appicons/paper-512.png")),
];

/// 未知配色一律回默认：窗外海 · 新的。不在边界上多做一层校验。
const DEFAULT: &[u8] = include_bytes!("../assets/appicons/new-512.png");

fn png(palette: &str) -> &'static [u8] {
    ICONS
        .iter()
        .find(|(p, _)| *p == palette)
        .map_or(DEFAULT, |(_, bytes)| *bytes)
}

/// 必须在主线程调用（命令侧用 `run_on_main_thread` 兜）。
pub fn set_icon(palette: &str) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let data = NSData::with_bytes(png(palette));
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

    /// 与前端 `AppIconPalette` 一一对应。
    const PALETTES: [&str; 3] = ["new", "graphite", "paper"];

    #[test]
    fn every_palette_maps_to_its_own_png() {
        assert_eq!(ICONS.len(), PALETTES.len(), "表里少了配色");
        // 三张互不相同：哪一格落到兜底（new）都会在这里变成重复。
        let mut seen: Vec<&[u8]> = Vec::new();
        for palette in PALETTES {
            let bytes = png(palette);
            assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n", "{palette} 不是 PNG");
            assert!(!seen.contains(&bytes), "{palette} 与其他配色共用了同一张图");
            seen.push(bytes);
        }
    }

    #[test]
    fn unknown_palette_falls_back_to_default() {
        assert_eq!(png("nope"), DEFAULT);
    }
}
