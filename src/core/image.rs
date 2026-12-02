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

/// 能落盘的粘贴类型：正好是 `mime_of` 里那几种浏览器贴得出来的。TIFF 之类不在此列——
/// 存下来渲染不出来的文件，比当场说一句「这个格式收不了」更糟。
pub const PASTED_EXTS: &[&str] = &["png", "jpg", "gif", "webp"];

/// 粘贴进 markdown 的图落在哪里：`<md 所在目录>/.<md 名去掉扩展名>/image-<本地时间>.<ext>`。
/// 返回相对 md 所在目录的路径（`.周报/image-20261120-093012.png`），正文的 `![](...)` 直接用它。
///
/// 目录名跟着文件名走：`abc.md` → `.abc/`，`周报.v2.md` → `.周报.v2/`。已存在就直接用。
pub fn save_pasted(md_path: &Path, ext: &str, bytes: &[u8]) -> Result<String, FsError> {
    let shown = md_path.to_str();
    let ext = ext.to_ascii_lowercase();
    if !PASTED_EXTS.contains(&ext.as_str()) {
        return Err(FsError::new(
            ErrorCode::NotText,
            t("剪贴板里的图片格式收不了（只认 png / jpg / gif / webp）", &[]),
            shown,
        ));
    }
    if bytes.is_empty() {
        return Err(FsError::new(ErrorCode::NotText, t("剪贴板里的图片是空的", &[]), shown));
    }
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t(
                "图片 {size} 字节，超过 {limit} MiB 的粘贴上限",
                &[
                    ("size", &bytes.len().to_string()),
                    ("limit", &(MAX_IMAGE_BYTES / 1024 / 1024).to_string()),
                ],
            ),
            shown,
        ));
    }
    if !md_path.is_file() {
        return Err(FsError::new(
            ErrorCode::NotFound,
            t("要贴图的那个文件现在不在了", &[]),
            shown,
        ));
    }
    let parent = md_path
        .parent()
        .ok_or_else(|| FsError::new(ErrorCode::NotFound, t("路径缺少文件名", &[]), shown))?;
    // 开头的点去掉：`.notes.md` 的目录该是 `.notes`，不是 `..notes`。
    let stem = md_path
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .trim_start_matches('.')
        .to_string();
    let dir_name = format!(".{stem}");
    if stem.is_empty() {
        return Err(FsError::new(
            ErrorCode::InvalidPath,
            t("文件名里没有可用于建图片目录的部分", &[]),
            shown,
        ));
    }
    let dir = parent.join(&dir_name);
    if dir.exists() && !dir.is_dir() {
        return Err(FsError::new(
            ErrorCode::NotADirectory,
            t("「{name}」被同名文件占着，图片目录建不了", &[("name", &dir_name)]),
            dir.to_str(),
        ));
    }
    fs::create_dir_all(&dir).map_err(|e| FsError::from_io(&e, dir.to_str()))?;

    // 同一秒里贴第二张：顺延 `-2`、`-3`。名字里不留空格——markdown 的地址遇到空格就断了。
    let stamp = stamp();
    let mut name = format!("image-{stamp}.{ext}");
    for n in 2..u32::MAX {
        if !dir.join(&name).exists() {
            break;
        }
        name = format!("image-{stamp}-{n}.{ext}");
    }
    let target = dir.join(&name);
    fs::write(&target, bytes).map_err(|e| FsError::from_io(&e, target.to_str()))?;
    Ok(format!("{dir_name}/{name}"))
}

/// 本地时间的 `YYYYMMDD-HHMMSS`：不引时间库，直接用 libc 把 epoch 秒摊成年月日。
fn stamp() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0) as libc::time_t;
    let mut tm = std::mem::MaybeUninit::<libc::tm>::uninit();
    // SAFETY: `localtime_r` 只往我们给的 `tm` 里写，指针与 `time_t` 都是本进程内的合法值。
    if unsafe { libc::localtime_r(&secs, tm.as_mut_ptr()) }.is_null() {
        return secs.to_string();
    }
    let tm = unsafe { tm.assume_init() };
    format!(
        "{:04}{:02}{:02}-{:02}{:02}{:02}",
        tm.tm_year + 1900,
        tm.tm_mon + 1,
        tm.tm_mday,
        tm.tm_hour,
        tm.tm_min,
        tm.tm_sec
    )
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
    fn pasted_image_lands_in_a_hidden_folder_beside_the_doc() {
        let dir = tempfile::tempdir().unwrap();
        let md = dir.path().join("周报.md");
        fs::write(&md, "# 本周").unwrap();

        let rel = save_pasted(&md, "PNG", b"\x89PNG-ish").unwrap();

        assert!(rel.starts_with(".周报/image-"), "{rel}");
        assert!(rel.ends_with(".png"), "{rel}");
        assert_eq!(fs::read(dir.path().join(&rel)).unwrap(), b"\x89PNG-ish");
        assert!(dir.path().join(".周报").is_dir());
    }

    #[test]
    fn a_second_paste_in_the_same_second_gets_its_own_name() {
        let dir = tempfile::tempdir().unwrap();
        let md = dir.path().join("abc.md");
        fs::write(&md, "").unwrap();

        let first = save_pasted(&md, "png", b"one").unwrap();
        let second = save_pasted(&md, "png", b"two").unwrap();

        assert_ne!(first, second);
        assert_eq!(fs::read(dir.path().join(&first)).unwrap(), b"one");
        assert_eq!(fs::read(dir.path().join(&second)).unwrap(), b"two");
    }

    #[test]
    fn pasted_refuses_unknown_types_and_empty_data() {
        let dir = tempfile::tempdir().unwrap();
        let md = dir.path().join("abc.md");
        fs::write(&md, "").unwrap();

        assert_eq!(save_pasted(&md, "tiff", b"x").unwrap_err().code, ErrorCode::NotText);
        assert_eq!(save_pasted(&md, "png", b"").unwrap_err().code, ErrorCode::NotText);
        assert_eq!(
            save_pasted(&md, "png", &vec![0u8; MAX_IMAGE_BYTES as usize + 1])
                .unwrap_err()
                .code,
            ErrorCode::TooLarge
        );
        assert_eq!(
            save_pasted(&dir.path().join("nope.md"), "png", b"x").unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn a_file_named_like_the_folder_is_reported() {
        let dir = tempfile::tempdir().unwrap();
        let md = dir.path().join("abc.md");
        fs::write(&md, "").unwrap();
        fs::write(dir.path().join(".abc"), "占位").unwrap();

        let err = save_pasted(&md, "png", b"x").unwrap_err();
        assert_eq!(err.code, ErrorCode::NotADirectory);
        // 占位的那个文件不能被当目录建出来、也不能被写坏。
        assert_eq!(fs::read(dir.path().join(".abc")).unwrap(), "占位".as_bytes());
    }

    #[test]
    fn missing_file_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let err = read_data_url(&dir.path().join("nope.png")).unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
    }
}
