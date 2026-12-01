#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod core;
mod platform;

use app::agent::{
    agent_cancel, agent_config, agent_config_set, agent_history_forget, agent_history_load,
    agent_history_save, agent_new_session, agent_permission, agent_probe, agent_prompt,
    agent_start, agent_status, agent_stop, agent_tool_reply, AgentState,
};
use app::commands::{
    app_info, backup_state, bundle_icons, cancel, choose_app, clipboard_read, clipboard_write,
    drag_out, external_apps, folder_handler, font_families, fs_op, home_dir, image_data, is_dir,
    list_dir,
    load_state, measure_sizes, op_cancel, op_resolve, open_apps, open_full_disk_access, open_path,
    open_url, open_with_app, places, preview_close, preview_file, quit_app, read_text, reset_state,
    reveal_in_finder, save_state, save_text, search, set_app_icon, set_editing_focus,
    set_folder_handler, set_text_selection, take_open_paths, unwatch, volumes, watch, write_text,
};
use app::state::AppState;
use app::update::{update_download, update_install};
use std::sync::atomic::{AtomicBool, Ordering};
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

    // 撤销 / 剪切 / 复制 / 粘贴 / 全选对「文本」和「文件」是两回事：这几项只当按键入口，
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
    // WKWebView 的文本编辑加速键全靠菜单项的 key equivalent，缺一项就等于这个键不存在，
    // 所以「全选」必须注册；文件侧（选中当前面板全部条目）照旧由前端处理。
    let select_all = MenuItemBuilder::with_id("edit:select-all", "全选")
        .accelerator("CmdOrCtrl+A")
        .build(app)?;
    let edit_menu = SubmenuBuilder::new(app, "编辑")
        .item(&undo)
        .item(&redo)
        .separator()
        .item(&cut)
        .item(&copy)
        .item(&paste)
        .item(&select_all)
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

/// 编辑菜单的唯一入口：这段文字该交给系统（原生 copy:/cut:/paste:/undo:/selectAll:）就交回去，
/// 否则把动作发给前端，由它决定是搬运文件还是撤销文件操作。
fn dispatch_edit(app: &AppHandle, id: &str) {
    let selector = match id {
        "edit:undo" => objc2::sel!(undo:),
        "edit:cut" => objc2::sel!(cut:),
        "edit:copy" => objc2::sel!(copy:),
        "edit:paste" => objc2::sel!(paste:),
        "edit:select-all" => objc2::sel!(selectAll:),
        _ => return,
    };
    let state = app.state::<AppState>();
    // 输入框里的编辑动作都归系统；只读文字选中了也算「复制文字」，但复制之外的动作不认它
    // （页面上没有可粘可剪的地方，⌘V 仍然是粘文件）。
    let text = state.editing.load(Ordering::Relaxed)
        || (id == "edit:copy" && state.text_selection.load(Ordering::Relaxed));
    if !text {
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
    // 锁被毒化也照读：这里问的是「有没有操作在跑」，不该因为一次 panic 把窗口永远扣住。
    app.state::<AppState>()
        .ops
        .lock()
        .map(|ops| !ops.is_empty())
        .unwrap_or(false)
}

fn block_close(app: &AppHandle) {
    let _ = app.emit("app:close-blocked", ());
}

/// 退出前先让前端补存一次：只在第一次拦，第二次直接放行——前端没回应时窗口不能被扣死。
#[derive(Default)]
struct QuitAsked(AtomicBool);

fn ask_flush(app: &AppHandle) -> bool {
    !app.state::<QuitAsked>().0.swap(true, Ordering::SeqCst)
}

fn main() {
    // 带 --mcp-server 时这个二进制是 agent 拉起的 MCP 服务器：只跑 stdio 循环，不开窗口。
    if std::env::args().any(|arg| arg == app::mcp::SERVER_ARG) {
        app::mcp::serve_stdio();
    }
    tauri::Builder::default()
        .setup(|app| {
            app.manage(AppState::new(app.handle().clone()));
            app.manage(QuitAsked::default());
            app.manage(AgentState::default());
            app.manage(app::mcp::McpState::default());
            app::mcp::listen(app.handle().clone());
            platform::clipboard::watch(app.handle().clone());
            // 命令行里带目录（`Bay ~/某处`）也算一次外部打开，和 Finder 送来的同一批处理。
            app::open_request::stash(
                app.handle(),
                app::open_request::cli_paths(std::env::args().skip(1)),
            );
            // 「在访达中显示」：Bay 被设成文件夹默认应用后，系统把 reveal 事件送到这里。
            let reveal_handle = app.handle().clone();
            platform::finder::watch_reveals(move |paths| {
                if !paths.is_empty() {
                    app::open_request::stash(&reveal_handle, paths);
                }
            });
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
            take_open_paths,
            folder_handler,
            set_folder_handler,
            watch,
            unwatch,
            fs_op,
            op_cancel,
            op_resolve,
            set_editing_focus,
            set_text_selection,
            clipboard_write,
            clipboard_read,
            drag_out,
            measure_sizes,
            open_path,
            open_url,
            open_with_app,
            open_apps,
            external_apps,
            bundle_icons,
            choose_app,
            preview_file,
            preview_close,
            reveal_in_finder,
            open_full_disk_access,
            write_text,
            read_text,
            save_text,
            image_data,
            save_state,
            load_state,
            backup_state,
            app_info,
            reset_state,
            set_app_icon,
            agent_status,
            agent_probe,
            agent_start,
            agent_stop,
            agent_prompt,
            agent_cancel,
            agent_new_session,
            agent_history_load,
            agent_history_save,
            agent_history_forget,
            agent_config,
            agent_config_set,
            agent_permission,
            agent_tool_reply,
            update_download,
            update_install,
            quit_app
        ])
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if busy(window.app_handle()) {
                    api.prevent_close();
                    block_close(window.app_handle());
                } else if ask_flush(window.app_handle()) {
                    // 关窗也走同一个出口：前端补存完调 quit_app 退出。
                    api.prevent_close();
                    let _ = window.app_handle().emit("app:exit-requested", ());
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
                } else if ask_flush(app) {
                    api.prevent_exit();
                    let _ = app.emit("app:exit-requested", ());
                }
            }
            RunEvent::Exit => app::agent::shutdown(app),
            // Finder「打开方式」/ 拖到 Dock 图标 / `open -a Bay <目录>`：交给前端各开一块新面板区。
            RunEvent::Opened { urls } => {
                app::open_request::stash(app, app::open_request::paths_from_urls(&urls))
            }
            _ => {}
        });
}
