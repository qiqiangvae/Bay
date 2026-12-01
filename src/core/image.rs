//! 编辑页里的图片：把本地图片文件读成 data URL 交给 WebView。
//!
//! 不走 `asset://` 协议——那要在配置里开一个「WebView 能读哪些路径」的授权面。这里沿用
//! 应用图标那条路（Rust 读字节 → base64 → data URL），边界与现有 IPC 一样：一条命令读一个文件。

use crate::core::base64;
use crate::core::error::{ErrorCode, FsError};
use crate::i18n::t;
use serde::Serialize;
use std::fs;
use std::path::Path;

/// 单张 8 MiB：再大只是把面板卡住，看图该走 Quick Look。
pub const MAX_IMAGE_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageData {
    pub data_url: String,
    pub bytes: u64,
}

/// 认得的图片类型：只按扩展名判定——按内容嗅探会让「用户改了后缀」的图悄悄显示成别的东西。
/// SVG 也收：它作为 `<img>` 渲染时不执行脚本。
pub fn mime_of(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

pub fn read_data_url(path: &Path) -> Result<ImageData, FsError> {
    let shown = path.to_str();
    let meta = fs::metadata(path).map_err(|e| FsError::from_io(&e, shown))?;
    if !meta.is_file() {
        return Err(FsError::new(ErrorCode::NotText, t("不是文件，读不了图片", &[]), shown));
    }
    let mime = mime_of(path).ok_or_else(|| {
        FsError::new(
            ErrorCode::NotText,
            t("不是认得的图片类型（png / jpg / gif / webp / avif / bmp / ico / svg）", &[]),
            shown,
        )
    })?;
    if meta.len() > MAX_IMAGE_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t(
                "图片 {size} 字节，超过 {limit} MiB 的显示上限",
                &[
                    ("size", &meta.len().to_string()),
                    ("limit", &(MAX_IMAGE_BYTES / 1024 / 1024).to_string()),
                ],
            ),
            shown,
        ));
    }
    let bytes = fs::read(path).map_err(|e| FsError::from_io(&e, shown))?;
    Ok(ImageData {
        data_url: format!("data:{mime};base64,{}", base64::encode(&bytes)),
        bytes: meta.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mime_follows_the_extension_in_any_case() {
        assert_eq!(mime_of(Path::new("/a/b.png")), Some("image/png"));
        assert_eq!(mime_of(Path::new("/a/b.JPG")), Some("image/jpeg"));
        assert_eq!(mime_of(Path::new("/a/b.webp")), Some("image/webp"));
        assert_eq!(mime_of(Path::new("/a/b.txt")), None);
        assert_eq!(mime_of(Path::new("/a/noext")), None);
    }

    #[test]
    fn small_png_comes_back_as_a_data_url() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("dot.png");
        // 不需要真是合法 PNG：这条命令不做解码，只贴 mime 头。
        fs::write(&file, [0x89, b'P', b'N', b'G']).unwrap();
        let data = read_data_url(&file).unwrap();
        assert_eq!(data.bytes, 4);
        assert_eq!(data.data_url, "data:image/png;base64,iVBORw==");
    }

    #[test]
    fn unknown_type_and_directories_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let text = dir.path().join("note.txt");
        fs::write(&text, b"hi").unwrap();
        assert_eq!(
            read_data_url(&text).unwrap_err().code,
            ErrorCode::NotText
        );
        assert_eq!(
            read_data_url(dir.path()).unwrap_err().code,
            ErrorCode::NotText
        );
    }

    #[test]
    fn missing_file_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let err = read_data_url(&dir.path().join("nope.png")).unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
    }
}
