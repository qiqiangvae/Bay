#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod core;
mod i18n;
mod platform;

use app::agent::{
    agent_cancel, agent_commands, agent_config, agent_config_set, agent_history_forget,
    agent_history_load, agent_history_save, agent_new_session, agent_permission, agent_probe,
    agent_prompt, agent_start, agent_status, agent_stop, agent_tool_reply, AgentState,
};
use app::commands::{
    app_info, app_log, backup_state, bundle_icons, cancel, choose_app, clipboard_read,
    clipboard_write, draft_clear, draft_read, draft_write, drag_out, external_apps, folder_handler,
    font_families, fs_delete, fs_op, fs_restore, home_dir, hosts_apply, hosts_read, hosts_status,
    hosts_write, image_data, is_dir, list_dir, load_state,
    load_visited, load_workspaces, measure_sizes, op_cancel, op_resolve, open_apps,
    open_full_disk_access, open_path, open_url, open_with_app, path_exists, pick_directory,
    pick_image, places, preview_close,
    preview_file, preview_pid, quit_app, read_text,
    reduce_transparency, reset_state, reveal_in_finder, save_pasted_image, save_state, save_text,
    scratch_read, scratch_write,
    shell_apply, shell_diag, shell_history, shell_history_pin, shell_restore, shell_scan,
    save_trash_pref, save_visited,
    save_workspaces, search, set_app_icon, set_editing_focus, set_folder_handler,
    set_text_selection, spotlight_search, take_open_paths, trash_list, unwatch, volumes, watch,
    write_text,
};
use app::menu_text;
use app::state::AppState;
use app::update::{update_download, update_install};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::menu::{
    CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItem, MenuItemBuilder, MenuItemKind,
    PredefinedMenuItem, SubmenuBuilder,
};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent, Wry};

/// 普通菜单项：`app:` 前缀的 id 由 on_menu_event 原样转给前端执行。
fn plain(app: &AppHandle, id: &str, text: &str) -> tauri::Result<MenuItem<Wry>> {
    MenuItemBuilder::with_id(id, text).build(app)
}

/// 带勾选的菜单项：勾选态不在这里定死，由前端的 `sync_menu` 推回来。
fn checkable(app: &AppHandle, id: &str, text: &str, on: bool) -> tauri::Result<CheckMenuItem<Wry>> {
    CheckMenuItemBuilder::with_id(id, text).checked(on).build(app)
}

/// 文件 / 显示 / 帮助三个菜单只搬前端已有的动作入口，全部走 `app:` 前缀；
/// 菜单项不注册加速键——⌘R、⌘⇧N 这类在编辑页里要留给正文，快捷键统一由前端处理。
fn build_menu(app: &AppHandle) -> tauri::Result<()> {
    let tx = menu_text::texts();
    let about = PredefinedMenuItem::about(app, Some(tx.about), None)?;
    let services = PredefinedMenuItem::services(app, Some(tx.services))?;
    let hide = PredefinedMenuItem::hide(app, Some(tx.hide))?;
    let hide_others = PredefinedMenuItem::hide_others(app, Some(tx.hide_others))?;
    let show_all = PredefinedMenuItem::show_all(app, Some(tx.show_all))?;
    let quit = PredefinedMenuItem::quit(app, Some(tx.quit))?;
    let app_menu = SubmenuBuilder::new(app, "Bay")
        .item(&about)
        .separator()
        .item(&plain(app, "app:check-update", tx.check_update)?)
        .item(&plain(app, "app:changelog", tx.changelog)?)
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
    let undo = MenuItemBuilder::with_id("edit:undo", tx.undo)
        .accelerator("CmdOrCtrl+Z")
        .build(app)?;
    let cut = MenuItemBuilder::with_id("edit:cut", tx.cut)
        .accelerator("CmdOrCtrl+X")
        .build(app)?;
    let copy = MenuItemBuilder::with_id("edit:copy", tx.copy)
        .accelerator("CmdOrCtrl+C")
        .build(app)?;
    let paste = MenuItemBuilder::with_id("edit:paste", tx.paste)
        .accelerator("CmdOrCtrl+V")
        .build(app)?;
    // 重做还是系统的：文件侧没有重做，文本侧照旧。
    let redo = PredefinedMenuItem::redo(app, Some(tx.redo))?;
    // WKWebView 的文本编辑加速键全靠菜单项的 key equivalent，缺一项就等于这个键不存在，
    // 所以「全选」必须注册；文件侧（选中当前面板全部条目）照旧由前端处理。
    let select_all = MenuItemBuilder::with_id("edit:select-all", tx.select_all)
        .accelerator("CmdOrCtrl+A")
        .build(app)?;
    let edit_menu = SubmenuBuilder::new(app, tx.edit)
        .item(&undo)
        .item(&redo)
        .separator()
        .item(&cut)
        .item(&copy)
        .item(&paste)
        .item(&select_all)
        .build()?;

    let file_menu = SubmenuBuilder::new(app, tx.file)
        .item(&plain(app, "app:new-folder", tx.new_folder)?)
        .item(&plain(app, "app:new-file", tx.new_file)?)
        .item(&plain(app, "app:new-group", tx.new_group)?)
        .separator()
        .item(&plain(app, "app:open", tx.open)?)
        .separator()
        .item(&plain(app, "app:open-terminal", tx.open_terminal)?)
        .item(&plain(app, "app:open-editor", tx.open_editor)?)
        .separator()
        .item(&plain(app, "app:trash", tx.trash)?)
        .separator()
        .item(&plain(app, "app:close-tab", tx.close_tab)?)
        .build()?;

    // 勾选项的当前值只是首帧的占位：界面起来后前端会把真实状态推过来。
    let sort_menu = SubmenuBuilder::new(app, tx.sort)
        .item(&checkable(app, "app:sort-name", tx.sort_name, true)?)
        .item(&checkable(app, "app:sort-mtime", tx.sort_mtime, false)?)
        .item(&checkable(app, "app:sort-size", tx.sort_size, false)?)
        .item(&checkable(app, "app:sort-kind", tx.sort_kind, false)?)
        .separator()
        .item(&checkable(app, "app:sort-asc", tx.ascending, true)?)
        .item(&checkable(app, "app:sort-desc", tx.descending, false)?)
        .build()?;
    let view_menu = SubmenuBuilder::new(app, tx.view)
        .item(&checkable(app, "app:view-list", tx.view_list, true)?)
        .item(&checkable(app, "app:view-icons", tx.view_icons, false)?)
        .item(&checkable(app, "app:view-columns", tx.view_columns, false)?)
        .separator()
        .item(&sort_menu)
        .separator()
        .item(&plain(app, "app:refresh", tx.refresh)?)
        .item(&checkable(app, "app:hidden", tx.hidden, false)?)
        .item(&plain(app, "app:inspector", tx.inspector)?)
        .separator()
        .item(&plain(app, "app:split-row", tx.split_row)?)
        .item(&plain(app, "app:split-col", tx.split_col)?)
        .item(&plain(app, "app:single", tx.single)?)
        .separator()
        .item(&checkable(app, "app:dark", tx.dark, false)?)
        .build()?;

    let help_menu = SubmenuBuilder::new(app, tx.help)
        .item(&plain(app, "app:help", tx.help_item)?)
        .build()?;

    let minimize = PredefinedMenuItem::minimize(app, Some(tx.minimize))?;
    let maximize = PredefinedMenuItem::maximize(app, Some(tx.maximize))?;
    let window_menu = SubmenuBuilder::new(app, tx.window)
        .item(&minimize)
        .item(&maximize)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[
            &app_menu,
            &file_menu,
            &edit_menu,
            &view_menu,
            &window_menu,
            &help_menu,
        ])
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

/// 前端把界面状态推回来：视图、排序键与方向、隐藏文件、暗色这五组勾选跟着走。
#[derive(serde::Deserialize)]
struct MenuFlags {
    view: String,
    sort: String,
    dir: String,
    hidden: bool,
    dark: bool,
}

/// 菜单树里找 `app:` 开头的勾选项并落值：`Menu::get` 只看顶层，子菜单得自己递归。
fn apply_checks(items: &[MenuItemKind<Wry>], marks: &[(&str, bool)]) {
    for item in items {
        match item {
            MenuItemKind::Check(check) => {
                if let Some((_, on)) = marks.iter().find(|(id, _)| check.id().as_ref() == *id) {
                    let _ = check.set_checked(*on);
                }
            }
            MenuItemKind::Submenu(submenu) => {
                if let Ok(children) = submenu.items() {
                    apply_checks(&children, marks);
                }
            }
            _ => {}
        }
    }
}

/// 界面状态 → 菜单项期望的勾选态：视图 / 排序键 / 排序方向各是一组单选，另外两个是开关。
fn menu_marks(flags: &MenuFlags) -> [(&'static str, bool); 11] {
    [
        ("app:view-list", flags.view == "list"),
        ("app:view-icons", flags.view == "icons"),
        ("app:view-columns", flags.view == "columns"),
        ("app:sort-name", flags.sort == "name"),
        ("app:sort-mtime", flags.sort == "mtime"),
        ("app:sort-size", flags.sort == "size"),
        ("app:sort-kind", flags.sort == "kind"),
        ("app:sort-asc", flags.dir == "asc"),
        ("app:sort-desc", flags.dir == "desc"),
        ("app:hidden", flags.hidden),
        ("app:dark", flags.dark),
    ]
}

#[tauri::command]
fn sync_menu(app: AppHandle, flags: MenuFlags) {
    let Some(menu) = app.menu() else { return };
    let Ok(items) = menu.items() else { return };
    apply_checks(&items, &menu_marks(&flags));
}

/// 系统首选语言（如 `zh-Hans-CN`）：`locale` 是 system 时，界面语言按它解析。
#[tauri::command]
fn system_language() -> String {
    platform::locale::preferred_language()
}

/// 界面语言：后端文案与原生菜单都跟着换。菜单项 id 不变，勾选由前端的 `sync_menu` 重推。
#[tauri::command]
fn set_ui_language(app: AppHandle, lang: String) -> tauri::Result<()> {
    i18n::set_lang(i18n::parse(&lang));
    build_menu(&app)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flags(view: &str, sort: &str, dir: &str, hidden: bool, dark: bool) -> MenuFlags {
        MenuFlags {
            view: view.into(),
            sort: sort.into(),
            dir: dir.into(),
            hidden,
            dark,
        }
    }

    fn checked(flags: &MenuFlags) -> Vec<&'static str> {
        menu_marks(flags)
            .iter()
            .filter(|(_, on)| *on)
            .map(|(id, _)| *id)
            .collect()
    }

    #[test]
    fn menu_marks_pick_one_per_group() {
        assert_eq!(
            checked(&flags("icons", "size", "desc", true, false)),
            ["app:view-icons", "app:sort-size", "app:sort-desc", "app:hidden"]
        );
        assert_eq!(
            checked(&flags("columns", "kind", "asc", false, true)),
            ["app:view-columns", "app:sort-kind", "app:sort-asc", "app:dark"]
        );
    }

    #[test]
    fn menu_marks_never_check_two_views() {
        for view in ["list", "icons", "columns"] {
            let on = checked(&flags(view, "name", "asc", false, false));
            assert!(
                on.iter().filter(|id| id.starts_with("app:view-")).count() == 1,
                "{view} 这一档应有且只有一个视图项打勾"
            );
        }
    }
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
    crate::core::log::warn("app.close_blocked", "有操作在跑，关窗 / 退出被拦", &[]);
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
            let state = AppState::new(app.handle().clone());
            // 旧版本的平铺数据搬进 data/ 子目录；要在任何读写之前做。
            let moved = app::state::migrate_legacy(&state.home);
            let root_dir = state.root_dir();
            crate::core::log::init(&root_dir);
            let os = crate::core::log::os_version();
            let lang = platform::locale::preferred_language();
            let data = crate::core::log::redact_path(&state.data_dir().to_string_lossy());
            crate::core::log::info(
                "app.boot",
                "启动",
                &[
                    ("version", env!("CARGO_PKG_VERSION")),
                    ("os", &os),
                    ("arch", std::env::consts::ARCH),
                    ("lang", &lang),
                    ("data", &data),
                ],
            );
            if moved > 0 {
                crate::core::log::info("app.boot.migrate", "旧数据已迁入 data/", &[("moved", &moved.to_string())]);
            }
            app.manage(state);
            // 崩溃草稿只在最近一周内有恢复价值，启动时顺手清一次；清不掉也不影响启动。
            let drafts = app.state::<AppState>().drafts_dir();
            let pruned = crate::core::draft::prune(&drafts, Duration::from_secs(7 * 24 * 3600));
            crate::core::log::info("app.boot.data", "清理过期草稿", &[("removed", &pruned.to_string())]);
            // 废纸篓的自动清理：开关在 state.json 里，关着时这条线程什么都不做。
            app::sweep::start(app.handle().clone());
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
            build_menu(app.handle()).inspect_err(|err| {
                crate::core::log::error("app.boot.menu", "菜单构建失败", &[("err", &err.to_string())]);
            })?;
            crate::core::log::info("app.boot.subsys", "子系统已启动", &[]);
            Ok(())
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            // 文件 / 显示 / 帮助 / 更新这几项只是发现入口：动作在界面里，状态也在界面里，转过去执行。
            if id.starts_with("app:") {
                let _ = app.emit("menu:app", id);
            } else {
                dispatch_edit(app, id);
            }
        })
        .invoke_handler(tauri::generate_handler![
            home_dir,
            volumes,
            font_families,
            reduce_transparency,
            places,
            is_dir,
            path_exists,
            list_dir,
            cancel,
            search,
            spotlight_search,
            take_open_paths,
            folder_handler,
            set_folder_handler,
            watch,
            unwatch,
            fs_op,
            op_cancel,
            op_resolve,
            trash_list,
            fs_restore,
            fs_delete,
            save_trash_pref,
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
            pick_image,
            pick_directory,
            preview_file,
            preview_pid,
            preview_close,
            reveal_in_finder,
            open_full_disk_access,
            write_text,
            read_text,
            save_text,
            draft_write,
            draft_read,
            draft_clear,
            scratch_read,
            scratch_write,
            hosts_read,
            hosts_write,
            hosts_status,
            hosts_apply,
            shell_scan,
            shell_apply,
            shell_diag,
            shell_history,
            shell_history_pin,
            shell_restore,
            image_data,
            save_pasted_image,
            save_state,
            load_state,
            save_workspaces,
            load_workspaces,
            save_visited,
            load_visited,
            backup_state,
            app_info,
            app_log,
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
            agent_commands,
            agent_config,
            agent_config_set,
            agent_permission,
            agent_tool_reply,
            update_download,
            update_install,
            sync_menu,
            system_language,
            set_ui_language,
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
            RunEvent::Exit => {
                // Quick Look 面板是另一个进程，退出前得亲手收掉，不然它留在桌面上。
                crate::platform::preview::close(&app.state::<AppState>());
                crate::core::log::info("app.exit", "退出", &[]);
                app::agent::shutdown(app);
            }
            // Finder「打开方式」/ 拖到 Dock 图标 / `open -a Bay <路径>`：交给前端按路径落位。
            RunEvent::Opened { urls } => {
                app::open_request::stash(app, app::open_request::paths_from_urls(&urls))
            }
            _ => {}
        });
}
