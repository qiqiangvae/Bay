//! 拖出到 Finder：页内拖动越出窗口后，把这一拖交给系统拖放会话。
//!
//! 交出去之后本应用就不再知道结果（系统只回报放没放下，不回报放到了哪、是搬还是拷），
//! 所以这里不搬文件、不弹提示、不进撤销栈——源目录交给目录监听（fsevents）刷新。

use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSSize, NSString};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

/// 拖影图标的边长（pt）：Finder 自己的拖影差不多这个尺寸。
const PREVIEW: f64 = 48.0;

/// 系统给这个路径画的图标，转成 TIFF 字节。
/// `drag` 的预览只吃图片本身（`Image::Raw`），给它一个「文件」是画不出东西的。
fn preview(path: &Path) -> Option<Vec<u8>> {
    let name = NSString::from_str(&path.to_string_lossy());
    let icon = NSWorkspace::sharedWorkspace().iconForFile(&name);
    icon.setSize(NSSize::new(PREVIEW, PREVIEW));
    icon.TIFFRepresentation().map(|data| data.to_vec())
}

/// 起一次系统拖放会话。`copy` 是 ⌥：源侧声明的操作在越出窗口那一刻定死，之后改不了。
///
/// 只能在主线程调（`beginDraggingSession` 的硬要求），命令侧走 `run_on_main_thread`。
pub fn start(app: &AppHandle, paths: Vec<String>, copy: bool) {
    let files: Vec<PathBuf> = paths.iter().map(PathBuf::from).collect();
    let Some(first) = files.first().cloned() else {
        return;
    };
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if start_session(&handle, files, &first, copy).is_err() {
            crate::core::log::warn("dragout.start", "系统拖放会话没起来", &[]);
            // 会话没起来（拿不到窗口 / 画不出图标）：立刻收尾，别让前端一直停在「系统接管」。
            let _ = handle.emit("drag:end", ());
        }
    });
}

fn start_session(
    handle: &AppHandle,
    files: Vec<PathBuf>,
    first: &Path,
    copy: bool,
) -> Result<(), drag::Error> {
    let window = handle
        .get_webview_window("main")
        .ok_or(drag::Error::UnsupportedWindowHandle)?;
    let image = drag::Image::Raw(preview(first).ok_or(drag::Error::ImageNotFound)?);
    let mode = if copy {
        drag::DragMode::Copy
    } else {
        drag::DragMode::Move
    };
    let on_end = {
        let handle = handle.clone();
        move |_: drag::DragResult, _: drag::CursorPosition| {
            // 放下与取消对本应用是一回事：收摊，实际发生了什么由目录监听说。
            let _ = handle.emit("drag:end", ());
        }
    };
    drag::start_drag(
        &window,
        drag::DragItem::Files(files),
        image,
        on_end,
        drag::Options {
            mode,
            ..Default::default()
        },
    )
}
