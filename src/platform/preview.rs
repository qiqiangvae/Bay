//! 空格预览：挂系统共享的 Quick Look 面板（`QLPreviewPanel`）。
//!
//! 面板由本进程托管，不再是 `qlmanage` 那个外部 App（macOS 27 起它被打包成 App，
//! 一跑就进 Dock）。面板从响应链上找「谁来控制我」，所以这里把一个接受控制的对象
//! 插进 WebView 这条响应链。开关状态不在这里记：面板自己的 `isVisible` 就是准的，
//! 面板被空格 / Esc 关掉时前端靠窗口重新拿到焦点来收尾。

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool};
use objc2::{define_class, msg_send, ClassType, MainThreadMarker};
use objc2_app_kit::{NSResponder, NSWindow};
use objc2_foundation::{NSString, NSURL};
use std::cell::RefCell;
use std::ptr;
use std::sync::atomic::{AtomicPtr, Ordering};
use std::sync::{Mutex, Once};
use tauri::{AppHandle, Manager};

use crate::core::error::FsError;

/// 面板在 Quartz 的 QuickLookUI 子框架里；本进程没链接它，第一次用到时再载入。
const QUICKLOOKUI: &std::ffi::CStr =
    c"/System/Library/Frameworks/Quartz.framework/Versions/A/Frameworks/QuickLookUI.framework/QuickLookUI";

/// Bay 的主窗口（面板关掉后要把键盘焦点还回去，否则下一次按键会落到别的应用上）。
static WINDOW: AtomicPtr<AnyObject> = AtomicPtr::new(ptr::null_mut());

/// 面板正在预览的路径：数据源，也是「再按一次空格」判断是不是同一条的依据。
static PATH: Mutex<Option<String>> = Mutex::new(None);

thread_local! {
    /// 面板的控制者：插在 WebView 的响应链上，面板靠它找到数据源。主线程上只有一个。
    static CONTROLLER: RefCell<Option<Retained<Controller>>> = RefCell::new(None);
    /// 打开面板那一刻的键盘焦点（WebView）：面板关掉后还给它，否则下一次按键落不到页面里。
    static FOCUS: RefCell<Option<Retained<NSResponder>>> = RefCell::new(None);
}

define_class!(
    // SAFETY: NSResponder 没有子类化要求；这个类没有 ivars，也不实现 Drop。
    #[unsafe(super(NSResponder))]
    struct Controller;

    impl Controller {
        #[unsafe(method(acceptsPreviewPanelControl:))]
        fn accepts(&self, _panel: *mut AnyObject) -> bool {
            true
        }

        #[unsafe(method(beginPreviewPanelControl:))]
        fn begin(&self, panel: *mut AnyObject) {
            let this: *mut AnyObject = self as *const Self as *mut AnyObject;
            unsafe {
                let _: () = msg_send![panel, setDataSource: this];
                let _: () = msg_send![panel, setDelegate: this];
            }
        }

        #[unsafe(method(endPreviewPanelControl:))]
        fn end(&self, panel: *mut AnyObject) {
            unsafe {
                let _: () = msg_send![panel, setDataSource: ptr::null::<AnyObject>()];
                let _: () = msg_send![panel, setDelegate: ptr::null::<AnyObject>()];
            }
            restore_focus();
        }

        /// 面板自己拿到按键时只认空格 / Esc：都当作「收起预览」，键盘交回 WebView。
        #[unsafe(method(previewPanel:handleEvent:))]
        fn handle_event(&self, _panel: *mut AnyObject, event: *mut AnyObject) -> Bool {
            let code: u16 = unsafe { msg_send![event, keyCode] };
            // 只认按下：开面板那一下的 keyUp 也会落到这里，按 keyUp 收摊等于刚开就关。
            let kind: usize = unsafe { msg_send![event, type] };
            eprintln!("[preview] handle_event code={code} type={kind}");
            const KEY_DOWN: usize = 10;
            if kind != KEY_DOWN || (code != 49 && code != 53) {
                return Bool::NO;
            }
            if let Some(panel) = panel() {
                panel.hide();
            }
            restore_focus();
            Bool::YES
        }

        #[unsafe(method(numberOfPreviewItemsInPreviewPanel:))]
        fn count(&self, _panel: *mut AnyObject) -> isize {
            isize::from(path().is_some())
        }

        #[unsafe(method_id(previewPanel:previewItemAtIndex:))]
        fn item(&self, _panel: *mut AnyObject, _index: isize) -> Option<Retained<NSURL>> {
            // 这里不能用 `?`：宏把返回值包了一层，`?` 只认原始签名。
            path().map(|path| NSURL::fileURLWithPath(&NSString::from_str(&path)))
        }
    }
);

/// 面板收摊了：主窗口重新拿回 key、WebView 重新拿回键盘焦点。
/// 不还的话，下一次空格要么落到别的应用上，要么落进窗口而不是 WebView 里。
fn restore_focus() {
    let raw = WINDOW.load(Ordering::Relaxed);
    if raw.is_null() {
        return;
    }
    let window: &NSWindow = unsafe { &*(raw.cast()) };
    window.makeKeyAndOrderFront(None);
    FOCUS.with(|focus| {
        if let Some(responder) = focus.borrow().as_deref() {
            window.makeFirstResponder(Some(responder));
        }
    });
}

fn path() -> Option<String> {
    PATH.lock().ok().and_then(|path| path.clone())
}

/// 载入 QuickLookUI，让运行时能查到 `QLPreviewPanel` 这个类。
fn load() -> bool {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| unsafe {
        if AnyClass::get(c"QLPreviewPanel").is_none() {
            libc::dlopen(QUICKLOOKUI.as_ptr(), libc::RTLD_NOW | libc::RTLD_GLOBAL);
        }
    });
    AnyClass::get(c"QLPreviewPanel").is_some()
}

/// 应用级共享面板；拿不到（系统不给、类没载入）就是 None。
fn panel() -> Option<Panel> {
    if !load() {
        return None;
    }
    let class = AnyClass::get(c"QLPreviewPanel")?;
    unsafe {
        let panel: *mut AnyObject = msg_send![class, sharedPreviewPanel];
        (!panel.is_null()).then_some(Panel { raw: panel })
    }
}

/// 面板的几处零碎调用（都在主线程上）。
struct Panel {
    raw: *mut AnyObject,
}

impl Panel {
    fn is_visible(&self) -> bool {
        unsafe { msg_send![self.raw, isVisible] }
    }

    /// 换条目：数据源是外面那份路径，重载一次就够（刷新当前项它不重新取）。
    fn reload(&self) {
        unsafe {
            let _: () = msg_send![self.raw, reloadData];
        }
    }

    /// 先让它按响应链认领控制者（否则第一帧是「没有选中」），再拿出来。
    /// 只 orderFront、不抢 key：键盘留在 WebView 里，空格 / Esc / 方向键都还是前端说了算。
    fn open(&self) {
        unsafe {
            let _: () = msg_send![self.raw, updateController];
            let _: () = msg_send![self.raw, makeKeyAndOrderFront: ptr::null::<AnyObject>()];
        }
    }

    fn hide(&self) {
        unsafe {
            let _: () = msg_send![self.raw, orderOut: ptr::null::<AnyObject>()];
        }
    }
}

/// 把控制器插进 WebView 这条响应链：面板只在主窗口 / 关键窗口的响应链上找控制者，
/// 插在 contentView 之后（也就是从 WebView 往上走的那一段）才找得到。插一次就够。
fn attach_controller(app: &AppHandle) -> bool {
    if CONTROLLER.with(|slot| slot.borrow().is_some()) {
        return true;
    }
    let Some(window) = app.get_webview_window("main") else {
        return false;
    };
    let Ok(handle) = window.ns_window() else {
        return false;
    };
    if handle.is_null() {
        return false;
    }
    let window: &NSWindow = unsafe { &*handle.cast() };
    let Some(content) = window.contentView() else {
        return false;
    };
    WINDOW.store(handle.cast(), Ordering::Relaxed);
    let controller: Retained<Controller> = unsafe { msg_send![Controller::class(), new] };
    unsafe {
        controller.setNextResponder(content.nextResponder().as_deref());
        let as_responder: &NSResponder = &controller;
        content.setNextResponder(Some(as_responder));
    }
    CONTROLLER.with(|slot| *slot.borrow_mut() = Some(controller));
    true
}

/// 打开预览面板；同一条已经开着时是关掉（空格是个开关）。走主线程：AppKit 只认主线程。
pub fn toggle(app: &AppHandle, path: &str) -> Result<(), FsError> {
    let handle = app.clone();
    let target = path.to_string();
    app.run_on_main_thread(move || {
        if MainThreadMarker::new().is_none() || !attach_controller(&handle) {
            return;
        }
        let Some(panel) = panel() else {
            return;
        };
        let visible = panel.is_visible();
        let same = target_path_is(&target);
        eprintln!("[preview] toggle {target} stored={:?} visible={visible} same={same}", stored_path());
        unsafe {
            let key: bool = msg_send![panel.raw, isKeyWindow];
            let win = WINDOW.load(Ordering::Relaxed);
            let win_key: bool = if win.is_null() { false } else { msg_send![win, isKeyWindow] };
            eprintln!("[preview] panelKey={key} windowKey={win_key}");
        }
        if visible && same {
            panel.hide();
            return;
        }
        if let Ok(mut slot) = PATH.lock() {
            *slot = Some(target);
        }
        if visible {
            panel.reload();
        } else {
            let raw = WINDOW.load(Ordering::Relaxed);
            if !raw.is_null() {
                let window: &NSWindow = unsafe { &*(raw.cast()) };
                if let Some(first) = window.firstResponder() {
                    FOCUS.with(|focus| *focus.borrow_mut() = Some(first));
                }
            }
            panel.open();
            // 面板只负责显示：开完立刻把 key 还给主窗口，空格 / Esc / 方向键继续归前端。
            restore_focus();
        }
    })
    .map_err(|err| FsError::invalid(format!("打开预览失败：{err}")))
}

fn stored_path() -> Option<String> {
    path()
}

fn target_path_is(target: &str) -> bool {
    PATH.lock()
        .map(|path| path.as_deref() == Some(target))
        .unwrap_or(false)
}

/// 关掉预览面板；本来就没开时什么都不做。
pub fn close(app: &AppHandle) {
    eprintln!("[preview] close ipc");
    let _ = app.run_on_main_thread(move || {
        if MainThreadMarker::new().is_none() {
            return;
        }
        if let Some(panel) = panel() {
            panel.hide();
        }
    });
}
