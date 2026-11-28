use crate::core::error::FsError;
use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSString, NSURL};

fn file_url(path: &str) -> Result<objc2::rc::Retained<NSURL>, FsError> {
    let ns_path = NSString::from_str(path);
    let url = NSURL::fileURLWithPath(&ns_path);
    if url.path().is_none() {
        return Err(FsError::invalid(format!("无法解析路径：{path}")));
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
        Err(FsError::invalid(format!("没有应用可以打开：{path}")))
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

/// 用系统 Terminal 打开这个目录（`open -a Terminal`，交给系统解析应用与参数）。
pub fn open_in_terminal(path: &str) -> Result<(), FsError> {
    let output = std::process::Command::new("open")
        .arg("-a")
        .arg("Terminal")
        .arg(path)
        .output()
        .map_err(|err| FsError::from_io(&err, Some(path)))?;
    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(FsError::invalid(if stderr.is_empty() {
            format!("Terminal 打不开这个目录：{path}")
        } else {
            stderr
        }))
    }
}
