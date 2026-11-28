#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod core;
mod platform;

use app::commands::{
    app_info, cancel, fs_op, home_dir, is_dir, list_dir, load_state, op_cancel, op_resolve,
    open_path, open_terminal, places, preview_close, preview_file, reset_state, reveal_in_finder,
    save_state, search, set_app_icon, unwatch, volumes, watch,
};
use app::state::AppState;
use tauri::menu::{MenuBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};

/// 只保留必要的系统菜单：编辑菜单让输入框的复制粘贴可用；
/// 不注册 ⌘W 等关闭类加速键，快捷键统一由前端处理。
fn build_menu(app: &AppHandle) -> tauri::Result<()> {
    let about = PredefinedMenuItem::about(app, Some("关于 Bay"), None)?;
    let services = PredefinedMenuItem::services(app, None)?;
    let hide = PredefinedMenuItem::hide(app, None)?;
    let hide_others = PredefinedMenuItem::hide_others(app, None)?;
    let show_all = PredefinedMenuItem::show_all(app, None)?;
    let quit = PredefinedMenuItem::quit(app, None)?;
    let app_menu = SubmenuBuilder::new(app, "Bay")
        .item(&about)
        .separator()
        .item(&services)
        .separator()
        .item(&hide)
        .item(&hide_others)
        .item(&show_all)
        .separator()
        .item(&quit)
        .build()?;

    let undo = PredefinedMenuItem::undo(app, None)?;
    let redo = PredefinedMenuItem::redo(app, None)?;
    let cut = PredefinedMenuItem::cut(app, None)?;
    let copy = PredefinedMenuItem::copy(app, None)?;
    let paste = PredefinedMenuItem::paste(app, None)?;
    // 「全选」是文件列表里的动作（⌘A 选中当前面板的全部条目），由前端处理；
    // 菜单项会先截走这个加速键，所以这里不注册，输入框里的全选仍由 WKWebView 自己处理。
    let edit_menu = SubmenuBuilder::new(app, "编辑")
        .item(&undo)
        .item(&redo)
        .separator()
        .item(&cut)
        .item(&copy)
        .item(&paste)
        .build()?;

    let minimize = PredefinedMenuItem::minimize(app, None)?;
    let maximize = PredefinedMenuItem::maximize(app, None)?;
    let window_menu = SubmenuBuilder::new(app, "窗口")
        .item(&minimize)
        .item(&maximize)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_menu, &edit_menu, &window_menu])
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

/// 还有文件操作在跑（含排队等锁的）：这时候关窗或退出会留下半截文件。
fn busy(app: &AppHandle) -> bool {
    !app.state::<AppState>().ops.lock().unwrap().is_empty()
}

fn block_close(app: &AppHandle) {
    let _ = app.emit("app:close-blocked", ());
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            app.manage(AppState::new(app.handle().clone()));
            build_menu(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            home_dir,
            volumes,
            places,
            is_dir,
            list_dir,
            cancel,
            search,
            watch,
            unwatch,
            fs_op,
            op_cancel,
            op_resolve,
            open_path,
            open_terminal,
            preview_file,
            preview_close,
            reveal_in_finder,
            save_state,
            load_state,
            app_info,
            reset_state,
            set_app_icon
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if busy(window.app_handle()) {
                    api.prevent_close();
                    block_close(window.app_handle());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Bay 启动失败")
        .run(|app, event| {
            // ⌘Q 走的是退出请求，不经过窗口关闭，要在这儿再拦一次。
            if let RunEvent::ExitRequested { api, .. } = event {
                if busy(app) {
                    api.prevent_exit();
                    block_close(app);
                }
            }
        });
}
