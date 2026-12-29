use crate::core::error::FsError;
use crate::i18n::t;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, NSObject};
use objc2::{define_class, msg_send, sel, AnyThread};
use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSAppleEventDescriptor, NSBundle, NSString, NSURL, NSObjectProtocol};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

pub const FINDER: &str = "com.apple.finder";

/// LaunchServices 的偏好域：文件夹「默认应用」记在这里（QSpace 与 Folders 用的是同一条）。
const DOMAIN: &str = "com.apple.LaunchServices/com.apple.launchservices.secure";

/// AppKit 的全局偏好：AppKit 的「在访达中显示」按它把请求交给哪个应用（没写就是访达）。
const VIEWER_KEY: &str = "NSFileViewer";

fn defaults(args: &[&str]) -> Result<std::process::Output, FsError> {
    std::process::Command::new("/usr/bin/defaults")
        .args(args)
        .output()
        .map_err(|err| FsError::from_io(&err, None))
}

fn defaults_error(output: &std::process::Output) -> FsError {
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    FsError::invalid(if stderr.is_empty() {
        t("写入系统默认应用失败", &[])
    } else {
        stderr
    })
}

/// 把 `public.folder` 的默认应用写成 `bundle`：下一次重启、LaunchServices 重读偏好后才生效。
pub fn set_folder_default(bundle: &str) -> Result<(), FsError> {
    let entry = format!("{{LSHandlerContentType=\"public.folder\";LSHandlerRoleAll=\"{bundle}\";}}");
    let output = defaults(&["write", DOMAIN, "LSHandlers", "-array-add", &entry])?;
    if !output.status.success() {
        return Err(defaults_error(&output));
    }
    // 先让 lsd 重读一次；真正生效要重启（与 QSpace 的提示一致）。
    let _ = std::process::Command::new("/usr/bin/killall").arg("lsd").output();
    Ok(())
}

/// 让「在访达中显示」交给 `bundle`；切回访达时删掉这个偏好。
pub fn set_file_viewer(bundle: &str) -> Result<(), FsError> {
    if bundle == FINDER {
        if file_viewer().is_none() {
            return Ok(());
        }
        let output = defaults(&["delete", "-g", VIEWER_KEY])?;
        return if output.status.success() {
            Ok(())
        } else {
            Err(defaults_error(&output))
        };
    }
    let output = defaults(&["write", "-g", VIEWER_KEY, "-string", bundle])?;
    if output.status.success() {
        Ok(())
    } else {
        Err(defaults_error(&output))
    }
}

/// 系统现在给「在访达中显示」选的应用；没设这个偏好时返回 None。
pub fn file_viewer() -> Option<String> {
    let output = defaults(&["read", "-g", VIEWER_KEY]).ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!text.is_empty()).then_some(text)
}

/// 系统现在给「文件夹」用的默认应用（重启生效后这里才会变）；拿不到返回 None。
pub fn folder_default() -> Option<String> {
    let root = NSURL::fileURLWithPath(&NSString::from_str("/"));
    let app = NSWorkspace::sharedWorkspace().URLForApplicationToOpenURL(&root)?;
    let bundle = NSBundle::bundleWithURL(&app)?;
    bundle.bundleIdentifier().map(|id| id.to_string())
}

/* ============================== 收到的「在访达中显示」 ============================== */

const KEY_DIRECT_OBJECT: u32 = 0x2D2D_2D2D; // '----'
const TYPE_FILE_URL: u32 = 0x6675_726C; // 'furl'
const FINDER_SUITE: u32 = 0x666E_6472; // 'fndr'
const REVEAL_SELECTION: u32 = 0x7276_7365; // 'rvse'
const SELECT_OBJECTS: u32 = 0x736C_6374; // 'slct'

static INSTALLED: AtomicBool = AtomicBool::new(false);

/// 收到「在访达中显示」后往哪儿交（主线程回调）。
static CALLBACK: OnceLock<Box<dyn Fn(Vec<String>) + Send + Sync>> = OnceLock::new();

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "BayRevealHandler"]
    #[ivars = ()]
    struct RevealHandler;

    unsafe impl NSObjectProtocol for RevealHandler {}

    impl RevealHandler {
        #[unsafe(method(handleEvent:withReplyEvent:))]
        fn handle(&self, event: &NSAppleEventDescriptor, _reply: &NSAppleEventDescriptor) {
            let paths = reveal_paths(event);
            crate::core::log::info(
                "finder.reveal_watch",
                "收到 reveal 事件",
                &[
                    ("ids", &event_ids(event)),
                    ("count", &paths.len().to_string()),
                    (
                        "first",
                        &paths
                            .first()
                            .map(|path| crate::core::log::redact_path(path))
                            .unwrap_or_default(),
                    ),
                ],
            );
            if let Some(callback) = CALLBACK.get() {
                callback(paths);
            }
        }
    }
);

impl RevealHandler {
    fn new() -> Retained<Self> {
        let this = Self::alloc().set_ivars(());
        unsafe { msg_send![super(this), init] }
    }
}

/// 装上 `fndr`/`rvse`（reveal）与 `fndr`/`slct`（select）两个 Apple Event 的 handler。
/// 不是默认文件夹应用时装了也无害：这两个事件不会送到本进程。
pub fn watch_reveals(callback: impl Fn(Vec<String>) + Send + Sync + 'static) {
    if INSTALLED.swap(true, Ordering::SeqCst) {
        return;
    }
    let Some(class) = AnyClass::get(c"NSAppleEventManager") else {
        crate::core::log::warn("finder.reveal_watch", "找不到 NSAppleEventManager", &[]);
        return;
    };
    let manager: Retained<NSObject> = unsafe { msg_send![class, sharedAppleEventManager] };
    let handler = RevealHandler::new();
    let selector = sel!(handleEvent:withReplyEvent:);
    for event_id in [REVEAL_SELECTION, SELECT_OBJECTS] {
        unsafe {
            let _: () = msg_send![
                &manager,
                setEventHandler: &*handler,
                andSelector: selector,
                forEventClass: FINDER_SUITE,
                andEventID: event_id
            ];
        }
    }
    // NSAppleEventManager 不持有 handler：留一份到进程结束。
    std::mem::forget(handler);
    let _ = CALLBACK.set(Box::new(callback));
    crate::core::log::info(
        "finder.reveal_watch",
        "reveal handler 已装",
        &[("folder_default", &folder_default().unwrap_or_default())],
    );
}

fn reveal_paths(event: &NSAppleEventDescriptor) -> Vec<String> {
    let direct: Option<Retained<NSAppleEventDescriptor>> =
        unsafe { msg_send![event, paramDescriptorForKeyword: KEY_DIRECT_OBJECT] };
    let mut paths = Vec::new();
    if let Some(desc) = direct {
        collect_paths(&desc, &mut paths, 0);
    }
    paths
}

fn collect_paths(desc: &NSAppleEventDescriptor, paths: &mut Vec<String>, depth: usize) {
    if depth > 4 {
        return;
    }
    if let Some(url) = as_file_url(desc) {
        if let Some(path) = url.path() {
            let path = path.to_string();
            if !paths.contains(&path) {
                paths.push(path);
            }
        }
        return;
    }
    let count = desc.numberOfItems();
    if count > 0 {
        for index in 1..=count {
            if let Some(item) = desc.descriptorAtIndex(index) {
                collect_paths(&item, paths, depth + 1);
            }
        }
        return;
    }
    // 有的调用方直接把 POSIX 路径当字符串塞进来。
    if let Some(text) = desc.stringValue() {
        let text = text.to_string();
        if text.starts_with('/') && !paths.contains(&text) {
            paths.push(text);
        }
    }
}

/// 文件 URL 描述符；别名（typeAlias）先 coerce 成 file URL 再取。
fn as_file_url(desc: &NSAppleEventDescriptor) -> Option<Retained<NSURL>> {
    if let Some(url) = desc.fileURLValue() {
        return Some(url);
    }
    let coerced: Option<Retained<NSAppleEventDescriptor>> =
        unsafe { msg_send![desc, coerceToDescriptorType: TYPE_FILE_URL] };
    coerced.and_then(|inner| inner.fileURLValue())
}

fn event_ids(event: &NSAppleEventDescriptor) -> String {
    let class: u32 = unsafe { msg_send![event, eventClass] };
    let id: u32 = unsafe { msg_send![event, eventID] };
    format!("{class:08x}/{id:08x}")
}

