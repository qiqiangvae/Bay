#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod core;
mod platform;

use app::agent::{
    agent_cancel, agent_config, agent_config_set, agent_prompt, agent_start, agent_status,
    agent_stop, AgentState,
};
use app::commands::{
    app_info, cancel, choose_app, drag_out, external_apps, font_families, fs_op, home_dir, is_dir,
    list_dir, load_state, measure_sizes, op_cancel, op_resolve, open_apps, open_path,
    open_with_app, places, preview_close, preview_file, reset_state, reveal_in_finder, save_state,
    search, set_app_icon, set_editing_focus, unwatch, volumes, watch,
};
use app::state::AppState;
use std::sync::atomic::Ordering;
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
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

    // 撤销 / 剪切 / 复制 / 粘贴对「文本」和「文件」是两回事：这四项只当按键入口，
    // 由 dispatch_edit 按焦点决定——输入框里沿响应链执行原生编辑动作，否则发给前端处理文件。
    let undo = MenuItemBuilder::with_id("edit:undo", "撤销")
        .accelerator("CmdOrCtrl+Z")
        .build(app)?;
    let cut = MenuItemBuilder::with_id("edit:cut", "剪切")
        .accelerator("CmdOrCtrl+X")
        .build(app)?;
    let copy = MenuItemBuilder::with_id("edit:copy", "复制")
        .accelerator("CmdOrCtrl+C")
        .build(app)?;
    let paste = MenuItemBuilder::with_id("edit:paste", "粘贴")
        .accelerator("CmdOrCtrl+V")
        .build(app)?;
    // 重做还是系统的：文件侧没有重做，文本侧照旧。
    let redo = PredefinedMenuItem::redo(app, None)?;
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

/// 编辑菜单的唯一入口：焦点在输入框里就交回系统（原生 copy:/cut:/paste:/undo:），
/// 否则把动作发给前端，由它决定是搬运文件还是撤销文件操作。
fn dispatch_edit(app: &AppHandle, id: &str) {
    let selector = match id {
        "edit:undo" => objc2::sel!(undo:),
        "edit:cut" => objc2::sel!(cut:),
        "edit:copy" => objc2::sel!(copy:),
        "edit:paste" => objc2::sel!(paste:),
        _ => return,
    };
    if !app.state::<AppState>().editing.load(Ordering::Relaxed) {
        let _ = app.emit("menu:edit", id);
        return;
    }
    let _ = app.run_on_main_thread(move || {
        use objc2::MainThreadMarker;
        use objc2_app_kit::NSApplication;
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let ns_app = NSApplication::sharedApplication(mtm);
        // target 传 nil：沿响应链交给真正的第一响应者（WKWebView 里的文本框）。
        unsafe { ns_app.sendAction_to_from(selector, None, None) };
    });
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
            app.manage(AgentState::default());
            build_menu(app.handle())?;
            Ok(())
        })
        .on_menu_event(|app, event| dispatch_edit(app, event.id().as_ref()))
        .invoke_handler(tauri::generate_handler![
            home_dir,
            volumes,
            font_families,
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
            set_editing_focus,
            drag_out,
            measure_sizes,
            open_path,
            open_with_app,
            open_apps,
            external_apps,
            choose_app,
            preview_file,
            preview_close,
            reveal_in_finder,
            save_state,
            load_state,
            app_info,
            reset_state,
            set_app_icon,
            agent_status,
            agent_start,
            agent_stop,
            agent_prompt,
            agent_cancel,
            agent_config,
            agent_config_set
        ])
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if busy(window.app_handle()) {
                    api.prevent_close();
                    block_close(window.app_handle());
                }
            }
            WindowEvent::Destroyed => app::agent::shutdown(window.app_handle()),
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("Bay 启动失败")
        .run(|app, event| match event {
            // ⌘Q 走的是退出请求，不经过窗口关闭，要在这儿再拦一次。
            RunEvent::ExitRequested { api, .. } => {
                if busy(app) {
                    api.prevent_exit();
                    block_close(app);
                }
            }
            RunEvent::Exit => app::agent::shutdown(app),
            _ => {}
        });
}
