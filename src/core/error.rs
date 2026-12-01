use crate::i18n::t;
use serde::Serialize;
use std::io;

/// 跨 IPC 的错误码；前端只按 code 分流提示，message 只用于展示。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorCode {
    NotFound,
    PermissionDenied,
    NotADirectory,
    DiskFull,
    Busy,
    InvalidPath,
    Cancelled,
    TooLarge,
    NotText,
    Conflict,
    Io,
}

#[derive(Debug, Clone, Serialize, thiserror::Error)]
#[error("{message}")]
pub struct FsError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

impl FsError {
    pub fn new(code: ErrorCode, message: impl Into<String>, path: Option<&str>) -> Self {
        Self {
            code,
            message: message.into(),
            path: path.map(str::to_string),
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidPath, message, None)
    }

    pub fn cancelled() -> Self {
        Self::new(ErrorCode::Cancelled, t("操作已取消", &[]), None)
    }

    pub fn from_io(err: &io::Error, path: Option<&str>) -> Self {
        let code = match err.raw_os_error() {
            Some(libc::ENOENT) => ErrorCode::NotFound,
            Some(libc::EACCES) | Some(libc::EPERM) => ErrorCode::PermissionDenied,
            Some(libc::ENOTDIR) => ErrorCode::NotADirectory,
            // 对目录读/写：前端只有 notADirectory 这一个「这是目录不是文件」的码。
            Some(libc::EISDIR) => ErrorCode::NotADirectory,
            Some(libc::ENOSPC) => ErrorCode::DiskFull,
            Some(libc::EBUSY) => ErrorCode::Busy,
            Some(libc::EINVAL) => ErrorCode::InvalidPath,
            _ => match err.kind() {
                io::ErrorKind::NotFound => ErrorCode::NotFound,
                io::ErrorKind::PermissionDenied => ErrorCode::PermissionDenied,
                io::ErrorKind::AlreadyExists => ErrorCode::Busy,
                _ => ErrorCode::Io,
            },
        };
        Self::new(code, err.to_string(), path)
    }
}
