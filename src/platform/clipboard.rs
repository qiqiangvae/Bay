//! 系统剪贴板里的文件 URL：本应用与 Finder / 其它应用互通的那一层。
//!
//! 只做三件事：写（复制语义）、读、看 changeCount 有没有变。有效剪贴板怎么算、
//! 剪切与复制怎么分流，全在前端 `ui/src/clip.ts`——这里不带业务判断。
//!
//! 所有 NSPasteboard 访问都在主线程：命令与轮询各自 `run_on_main_thread` 兜一次。

use crate::app::events::ClipboardSnapshot;
use crate::core::error::{ErrorCode, FsError};
use crate::i18n::t;
use objc2::runtime::ProtocolObject;
use objc2::ClassType;
use objc2_app_kit::NSPasteboard;
use objc2_foundation::{NSArray, NSString, NSURL};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// 写文件 URL。空列表就只清空剪贴板（剪切粘贴成功后用）。
/// 返回写之后的 changeCount：前端靠它认出「系统剪贴板还是我们写的那一份」。
pub fn write_files(paths: &[String]) -> Result<i64, FsError> {
    let pasteboard = NSPasteboard::generalPasteboard();
    pasteboard.clearContents();
    if !paths.is_empty() {
        let objects: Vec<_> = paths
            .iter()
            .map(|path| {
                ProtocolObject::from_retained(NSURL::fileURLWithPath(&NSString::from_str(path)))
            })
            .collect();
        if !pasteboard.writeObjects(&NSArray::from_retained_slice(&objects)) {
            return Err(FsError::new(
                ErrorCode::Io,
                t("写入系统剪贴板失败", &[]),
                None,
            ));
        }
    }
    Ok(pasteboard.changeCount() as i64)
}

/// 读剪贴板里的文件 URL。只认 file URL：文本、位图、RTF 一律不算。
pub fn read_files() -> (i64, Vec<String>) {
    let pasteboard = NSPasteboard::generalPasteboard();
    let count = pasteboard.changeCount() as i64;
    let mut paths = Vec::new();
    let classes = NSArray::from_slice(&[NSURL::class()]);
    if let Some(objects) = unsafe { pasteboard.readObjectsForClasses_options(&classes, None) } {
        for index in 0..objects.count() {
            let object = objects.objectAtIndex(index);
            let Some(url) = object.downcast_ref::<NSURL>() else {
                continue;
            };
            if !url.isFileURL() {
                continue;
            }
            // filePathURL 解析 file 引用（file:///.file/id=…）；解析不出来就当没有。
            if let Some(path) = url.filePathURL().and_then(|url| url.path()) {
                paths.push(path.to_string());
            }
        }
    }
    (count, paths)
}

pub fn change_count() -> i64 {
    NSPasteboard::generalPasteboard().changeCount() as i64
}

/// 500ms 看一次 changeCount，变了才读文件 URL，推 `clipboard:changed`。
/// 只传「系统现在是什么」；内部剪贴板过没过期由前端按 changeCount 判断。
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let Some((mut last, _)) = on_main(&app, read_files) else {
            return;
        };
        loop {
            std::thread::sleep(Duration::from_millis(500));
            let Some(current) = on_main(&app, change_count) else {
                continue;
            };
            if current == last {
                continue;
            }
            last = current;
            let Some((count, paths)) = on_main(&app, read_files) else {
                continue;
            };
            let _ = app.emit(
                "clipboard:changed",
                ClipboardSnapshot {
                    change_count: count,
                    paths,
                },
            );
        }
    });
}

/// 在主线程跑一段拿返回值的活；主线程不在（正在退出）时给 None。
fn on_main<T: Send + 'static>(
    app: &AppHandle,
    work: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(work());
    })
    .ok()?;
    rx.recv_timeout(Duration::from_secs(2)).ok()
}
