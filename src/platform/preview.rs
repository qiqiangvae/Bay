use crate::app::state::AppState;
use crate::core::error::FsError;
use std::process::{Command, Stdio};
use tauri::{AppHandle, Emitter};

/// Quick Look 面板：`qlmanage -p` 是系统自带的预览入口（`open` 会交给默认应用，不是预览）。
/// 系统面板脱离 Bay 的窗口层级，所以同一时刻只留一个：再按一次空格或换了文件就把上一个关掉。
/// 返回 qlmanage 的 pid，前端据它判断「现在开着的还是不是那一扇」。
pub fn show(state: &AppState, app: &AppHandle, path: &str) -> Result<u32, FsError> {
    close(state);
    let mut child = Command::new("/usr/bin/qlmanage")
        .arg("-p")
        .arg(path)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| FsError::from_io(&err, Some(path)))?;
    let pid = child.id();
    *state.preview.lock().unwrap() = Some(pid);
    // qlmanage 的生命周期就是面板的生命周期（Esc 关面板它自己也退）：
    // 等它退出再清 pid、发事件，前端据此知道面板已经关上了。
    let preview = state.preview.clone();
    let app = app.clone();
    std::thread::spawn(move || {
        let _ = child.wait();
        let mut current = preview.lock().unwrap();
        if *current == Some(pid) {
            *current = None;
            let _ = app.emit("preview:closed", pid);
        }
    });
    Ok(pid)
}

/// 关掉预览面板；重复调用、面板已经自己关了都只是没进程可关，忽略即可。
/// 子进程由 `show` 起的等待线程收尸，这里只按 pid 发信号。
pub fn close(state: &AppState) {
    if let Some(pid) = state.preview.lock().unwrap().take() {
        unsafe { libc::kill(pid as i32, libc::SIGKILL) };
    }
}