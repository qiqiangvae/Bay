use crate::core::error::{ErrorCode, FsError};

/// 移到系统废纸篓：跨卷、同名、.DS_Store 都交给 NSFileManager。
pub fn trash_one(path: &str) -> Result<(), FsError> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};

    let fm = NSFileManager::defaultManager();
    let ns_path = NSString::from_str(path);
    let url = NSURL::fileURLWithPath(&ns_path);
    match fm.trashItemAtURL_resultingItemURL_error(&url, None) {
        Ok(_) => Ok(()),
        Err(err) => {
            // NSFileNoSuchFileError = 4，NSFileWriteNoPermissionError = 513 等。
            let code = match err.code() {
                4 => ErrorCode::NotFound,
                257 | 513 => ErrorCode::PermissionDenied,
                _ => ErrorCode::Io,
            };
            Err(FsError::new(
                code,
                err.localizedDescription().to_string(),
                Some(path),
            ))
        }
    }
}
