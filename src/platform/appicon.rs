//! 运行时切换 Dock 图标：形状 × 配色两张表，前端在设置页选，启动时按保存的选择再应用一次。
//!
//! 只作用于运行中的 Dock 与 ⌘-Tab。Finder / 启动台里显示的是安装包自带的 `icon.icns`，
//! 运行期改不了——那要动 .app 包，代价是重签与重新公证。

use objc2::{AnyThread, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSImage};
use objc2_foundation::NSData;

/// 4 个形状 × 5 档配色 = 20 张 512px PNG，由 `scripts/build-appicons.mjs` 从
/// `ui/src/assets/appicons/*.svg` 生成，两边文件名一一对应。
const ICONS: &[(&str, &str, &[u8])] = &[
    (
        "bay",
        "graphite",
        include_bytes!("../assets/appicons/bay-graphite-512.png"),
    ),
    (
        "bay",
        "paper",
        include_bytes!("../assets/appicons/bay-paper-512.png"),
    ),
    (
        "bay",
        "peach",
        include_bytes!("../assets/appicons/bay-peach-512.png"),
    ),
    (
        "bay",
        "mint",
        include_bytes!("../assets/appicons/bay-mint-512.png"),
    ),
    (
        "bay",
        "teal",
        include_bytes!("../assets/appicons/bay-teal-512.png"),
    ),
    (
        "blinds",
        "graphite",
        include_bytes!("../assets/appicons/blinds-graphite-512.png"),
    ),
    (
        "blinds",
        "paper",
        include_bytes!("../assets/appicons/blinds-paper-512.png"),
    ),
    (
        "blinds",
        "peach",
        include_bytes!("../assets/appicons/blinds-peach-512.png"),
    ),
    (
        "blinds",
        "mint",
        include_bytes!("../assets/appicons/blinds-mint-512.png"),
    ),
    (
        "blinds",
        "teal",
        include_bytes!("../assets/appicons/blinds-teal-512.png"),
    ),
    (
        "leaf",
        "graphite",
        include_bytes!("../assets/appicons/leaf-graphite-512.png"),
    ),
    (
        "leaf",
        "paper",
        include_bytes!("../assets/appicons/leaf-paper-512.png"),
    ),
    (
        "leaf",
        "peach",
        include_bytes!("../assets/appicons/leaf-peach-512.png"),
    ),
    (
        "leaf",
        "mint",
        include_bytes!("../assets/appicons/leaf-mint-512.png"),
    ),
    (
        "leaf",
        "teal",
        include_bytes!("../assets/appicons/leaf-teal-512.png"),
    ),
    (
        "cove",
        "graphite",
        include_bytes!("../assets/appicons/cove-graphite-512.png"),
    ),
    (
        "cove",
        "paper",
        include_bytes!("../assets/appicons/cove-paper-512.png"),
    ),
    (
        "cove",
        "peach",
        include_bytes!("../assets/appicons/cove-peach-512.png"),
    ),
    (
        "cove",
        "mint",
        include_bytes!("../assets/appicons/cove-mint-512.png"),
    ),
    (
        "cove",
        "teal",
        include_bytes!("../assets/appicons/cove-teal-512.png"),
    ),
];

/// 未知组合一律回默认：窗外海 · 纸白。不在边界上多做一层校验。
const DEFAULT: &[u8] = include_bytes!("../assets/appicons/bay-paper-512.png");

fn png(shape: &str, palette: &str) -> &'static [u8] {
    ICONS
        .iter()
        .find(|(s, p, _)| *s == shape && *p == palette)
        .map_or(DEFAULT, |(_, _, bytes)| *bytes)
}

/// 必须在主线程调用（命令侧用 `run_on_main_thread` 兜）。
pub fn set_icon(shape: &str, palette: &str) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let data = NSData::with_bytes(png(shape, palette));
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

    /// 与前端 `AppIconStyle` / `AppIconPalette` 一一对应。
    const SHAPES: [&str; 4] = ["bay", "blinds", "leaf", "cove"];
    const PALETTES: [&str; 5] = ["graphite", "paper", "peach", "mint", "teal"];

    #[test]
    fn every_combination_maps_to_its_own_png() {
        assert_eq!(ICONS.len(), SHAPES.len() * PALETTES.len(), "表里少了组合");
        // 二十张互不相同：哪一格落到兜底（bay-paper）都会在这里变成重复。
        let mut seen: Vec<&[u8]> = Vec::new();
        for shape in SHAPES {
            for palette in PALETTES {
                let bytes = png(shape, palette);
                assert_eq!(
                    &bytes[..8],
                    b"\x89PNG\r\n\x1a\n",
                    "{shape}-{palette} 不是 PNG"
                );
                assert!(
                    !seen.contains(&bytes),
                    "{shape}-{palette} 与其他组合共用了同一张图"
                );
                seen.push(bytes);
            }
        }
    }

    #[test]
    fn unknown_shape_or_palette_falls_back_to_default() {
        assert_eq!(png("nope", "paper"), DEFAULT);
        assert_eq!(png("blinds", "nope"), DEFAULT);
    }
}
