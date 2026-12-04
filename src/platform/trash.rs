use crate::core::error::{ErrorCode, FsError};

/// 移到系统废纸篓：跨卷、同名、.DS_Store 都交给 NSFileManager。
/// 返回它在废纸篓里的实际路径（系统可能改名成 `name 2`）；拿不到时返回空串，撤销据此判为不可用。
pub fn trash_one(path: &str) -> Result<String, FsError> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};

    let fm = NSFileManager::defaultManager();
    let ns_path = NSString::from_str(path);
    let url = NSURL::fileURLWithPath(&ns_path);
    let mut resulting: Option<objc2::rc::Retained<NSURL>> = None;
    match fm.trashItemAtURL_resultingItemURL_error(&url, Some(&mut resulting)) {
        Ok(()) => {
            crate::core::log::info(
                "trash.one",
                "已移入废纸篓",
                &[("path", &crate::core::log::redact_path(path))],
            );
            Ok(resulting
                .and_then(|url| url.path())
                .map(|path| path.to_string())
                .unwrap_or_default())
        }
        Err(err) => {
            // NSFileNoSuchFileError = 4，NSFileWriteNoPermissionError = 513 等。
            let code = match err.code() {
                4 => ErrorCode::NotFound,
                257 | 513 => ErrorCode::PermissionDenied,
                _ => ErrorCode::Io,
            };
            crate::core::log::error(
                "trash.one",
                "移入废纸篓失败",
                &[
                    ("code", &format!("{code:?}")),
                    ("ns", &err.code().to_string()),
                    ("path", &crate::core::log::redact_path(path)),
                ],
            );
            Err(FsError::new(
                code,
                err.localizedDescription().to_string(),
                Some(path),
            ))
        }
    }
}
