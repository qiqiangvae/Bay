use crate::app::state::AppState;
use crate::core::error::FsError;
use std::process::{Command, Stdio};

/// Quick Look 面板：`qlmanage -p` 是系统自带的预览入口（`open` 会交给默认应用，不是预览）。
/// 系统面板脱离 Bay 的窗口层级，所以同一时刻只留一个：再按一次空格或换了文件就把上一个关掉。
pub fn show(state: &AppState, path: &str) -> Result<(), FsError> {
    close(state);
    let child = Command::new("/usr/bin/qlmanage")
        .arg("-p")
        .arg(path)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| FsError::from_io(&err, Some(path)))?;
    *state.preview.lock().unwrap() = Some(child);
    Ok(())
}

/// 关掉预览面板；面板已经自己关了（Esc）时这次 kill 只会失败，忽略即可。
/// `wait` 丢到后台：这条命令跑在 IPC 主线程上，收尸不该让界面顿一下。
pub fn close(state: &AppState) {
    if let Some(mut child) = state.preview.lock().unwrap().take() {
        let _ = child.kill();
        std::thread::spawn(move || {
            let _ = child.wait();
        });
    }
}
