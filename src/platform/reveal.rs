use crate::core::error::FsError;
use crate::i18n::t;
use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSString, NSURL};

fn file_url(path: &str) -> Result<objc2::rc::Retained<NSURL>, FsError> {
    let ns_path = NSString::from_str(path);
    let url = NSURL::fileURLWithPath(&ns_path);
    if url.path().is_none() {
        return Err(FsError::invalid(t("无法解析路径：{path}", &[("path", path)])));
    }
    Ok(url)
}

/// 交给系统默认应用打开（目录会进 Finder）。
pub fn open_path(path: &str) -> Result<(), FsError> {
    let url = file_url(path)?;
    let workspace = NSWorkspace::sharedWorkspace();
    let opened = workspace.openURL(&url);
    if opened {
        Ok(())
    } else {
        Err(FsError::invalid(t("没有应用可以打开：{path}", &[("path", path)])))
    }
}

/// 打开「系统设置 › 隐私与安全性 › 完全磁盘访问权限」。
/// 废纸篓（`~/.Trash`）的内容也归这一项管：没授权时 readdir 是 EPERM，废纸篓页据此给入口。
pub fn open_full_disk_access() -> Result<(), FsError> {
    let output = std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_AllFiles")
        .output()
        .map_err(|err| FsError::from_io(&err, None))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    Err(FsError::invalid(if stderr.is_empty() {
        t("没能打开「完全磁盘访问权限」设置", &[])
    } else {
        stderr
    }))
}

/// 交给系统打开一个 https 网址（更新说明、版本页）。不是文件，所以不走 `open_path` 的路径校验。
pub fn open_url(url: &str) -> Result<(), FsError> {
    if !url.starts_with("https://") {
        return Err(FsError::invalid(t("只打开 https 链接：{url}", &[("url", url)])));
    }
    let status = std::process::Command::new("open")
        .arg(url)
        .status()
        .map_err(|err| FsError::from_io(&err, None))?;
    if status.success() {
        Ok(())
    } else {
        Err(FsError::invalid(t("没能打开：{url}", &[("url", url)])))
    }
}

/// 在 Finder 中选中该路径。
pub fn reveal_in_finder(path: &str) -> Result<(), FsError> {
    let ns_path = NSString::from_str(path);
    let root = NSString::from_str("");
    let workspace = NSWorkspace::sharedWorkspace();
    workspace.selectFile_inFileViewerRootedAtPath(Some(&ns_path), &root);
    Ok(())
}
