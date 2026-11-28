use crate::app::events::{DirChunk, DirEnd, MeasureEnd, MeasureProgress, OpDone, SearchChunk, SearchEnd};
use crate::app::state::{AppState, OpHandle};
use crate::core::{browse, measure};
use crate::core::error::{ErrorCode, FsError};
use crate::core::ops::{self, ConflictDecision, ConflictGate, OpCtx, OpEvent, OpRequest};
use crate::core::pathutil;
use crate::platform::{appicon, apps, dragout, preview, reveal, volumes};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

fn require_existing(path: &str) -> Result<(), FsError> {
    pathutil::validate_path(path)?;
    if !Path::new(path).exists() {
        return Err(FsError::new(
            ErrorCode::NotFound,
            format!("路径不存在：{path}"),
            Some(path),
        ));
    }
    Ok(())
}

/// 拖出到 Finder：页内拖动越出窗口后由系统接管。
/// 交出去之后没有回调可给——会话结束与源目录的实际变化各走 `drag:end` 与目录监听。
#[tauri::command]
pub fn drag_out(app: AppHandle, paths: Vec<String>, copy: bool) -> Result<(), FsError> {
    for path in &paths {
        require_existing(path)?;
    }
    dragout::start(&app, paths, copy);
    Ok(())
}

#[tauri::command]
pub fn home_dir(app: State<'_, AppState>) -> String {
    app.home.clone()
}

#[tauri::command]
pub fn volumes() -> Vec<volumes::VolumeInfo> {
    volumes::mounted_volumes()
}

/// 启动时探测到的系统字体族；设置页的字体下拉用。
#[tauri::command]
pub fn font_families(app: State<'_, AppState>) -> Vec<String> {
    app.fonts.clone()
}

/// 「位置」区的快捷位置：只返回磁盘上确实存在的路径。
#[tauri::command]
pub fn places(app: State<'_, AppState>) -> Vec<volumes::PlaceInfo> {
    volumes::places(&app.home)
}

/// 结果走 `dir:chunk` / `dir:end`，命令本身立刻返回。
#[tauri::command]
pub fn list_dir(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    show_hidden: bool,
    request_id: String,
) -> Result<(), FsError> {
    pathutil::validate_path(&path)?;
    let cancel = Arc::new(AtomicBool::new(false));
    state
        .listings
        .lock()
        .unwrap()
        .insert(request_id.clone(), Arc::clone(&cancel));
    let listings = Arc::clone(&state.listings);
    std::thread::spawn(move || {
        let emitter = app.clone();
        let chunk_id = request_id.clone();
        let result = browse::read_entries(&path, show_hidden, &cancel, |entries| {
            let _ = emitter.emit(
                "dir:chunk",
                DirChunk {
                    request_id: chunk_id.clone(),
                    entries,
                },
            );
        });
        let end = match result {
            Ok(total) => DirEnd {
                request_id: request_id.clone(),
                total,
                error: None,
            },
            Err(err) => DirEnd {
                request_id: request_id.clone(),
                total: 0,
                error: Some(err),
            },
        };
        let _ = app.emit("dir:end", end);
        listings.lock().unwrap().remove(&request_id);
    });
    Ok(())
}

#[tauri::command]
pub fn cancel(state: State<'_, AppState>, request_id: String) {
    if let Some(flag) = state.listings.lock().unwrap().get(&request_id) {
        flag.store(true, Ordering::Release);
    }
}

/// 结果走 `search:chunk` / `search:end`，命令本身立刻返回。
#[tauri::command]
pub fn search(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    query: String,
    show_hidden: bool,
    rules: String,
    request_id: String,
) -> Result<(), FsError> {
    pathutil::validate_path(&path)?;
    let cancel = Arc::new(AtomicBool::new(false));
    state
        .listings
        .lock()
        .unwrap()
        .insert(request_id.clone(), Arc::clone(&cancel));
    let listings = Arc::clone(&state.listings);
    std::thread::spawn(move || {
        let emitter = app.clone();
        let chunk_id = request_id.clone();
        let result = browse::search_entries(&path, &query, show_hidden, &rules, cancel, |entries| {
            let _ = emitter.emit(
                "search:chunk",
                SearchChunk {
                    request_id: chunk_id.clone(),
                    entries,
                },
            );
        });
        let end = match result {
            Ok(report) => SearchEnd {
                request_id: request_id.clone(),
                total: report.total,
                skipped: report.skipped,
                skipped_count: report.skipped_count,
                error: None,
            },
            Err(err) => SearchEnd {
                request_id: request_id.clone(),
                total: 0,
                skipped: Vec::new(),
                skipped_count: 0,
                error: Some(err),
            },
        };
        let _ = app.emit("search:end", end);
        listings.lock().unwrap().remove(&request_id);
    });
    Ok(())
}

/// 简介抽屉要的目录大小：流式进度 + `measure:end`，命令本身立刻返回。
/// `request_id` 与列目录、搜索共用 `cancel`，所以换选中/收起抽屉就是一次 `cancel`。
#[tauri::command]
pub fn measure_sizes(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
    request_id: String,
) -> Result<(), FsError> {
    measure::validate(&paths)?;
    let cancel = Arc::new(AtomicBool::new(false));
    state
        .listings
        .lock()
        .unwrap()
        .insert(request_id.clone(), Arc::clone(&cancel));
    let listings = Arc::clone(&state.listings);
    std::thread::spawn(move || {
        let emitter = app.clone();
        let progress_id = request_id.clone();
        let result = measure::measure(&paths, cancel, |report| {
            let _ = emitter.emit(
                "measure:progress",
                MeasureProgress {
                    request_id: progress_id.clone(),
                    bytes: report.bytes,
                    files: report.files,
                    dirs: report.dirs,
                },
            );
        });
        let end = match result {
            Ok(report) => MeasureEnd {
                request_id: request_id.clone(),
                bytes: report.bytes,
                files: report.files,
                dirs: report.dirs,
                cancelled: report.cancelled,
            },
            Err(_) => MeasureEnd {
                request_id: request_id.clone(),
                bytes: 0,
                files: 0,
                dirs: 0,
                cancelled: true,
            },
        };
        let _ = app.emit("measure:end", end);
        listings.lock().unwrap().remove(&request_id);
    });
    Ok(())
}

#[tauri::command]
pub fn watch(state: State<'_, AppState>, path: String) -> Result<(), FsError> {
    pathutil::validate_path(&path)?;
    state.watcher.watch(&path);
    Ok(())
}

#[tauri::command]
pub fn unwatch(state: State<'_, AppState>, path: String) {
    state.watcher.unwatch(&path);
}

fn emit_op_event(app: &AppHandle, event: OpEvent) {
    match event {
        OpEvent::Progress(progress) => {
            let _ = app.emit("op:progress", progress);
        }
        OpEvent::Conflict(conflict) => {
            let _ = app.emit("op:conflict", conflict);
        }
    }
}

#[tauri::command]
pub fn fs_op(
    app: AppHandle,
    state: State<'_, AppState>,
    op: OpRequest,
) -> Result<serde_json::Value, FsError> {
    validate_op(&op)?;
    let op_id = state.next_id("op");
    let cancel = Arc::new(AtomicBool::new(false));
    let gate = ConflictGate::new();
    state.ops.lock().unwrap().insert(
        op_id.clone(),
        OpHandle {
            cancel: Arc::clone(&cancel),
            gate: Arc::clone(&gate),
        },
    );

    let ops_map = Arc::clone(&state.ops);
    let op_lock = Arc::clone(&state.op_lock);
    let task_id = op_id.clone();
    let sink_app = app.clone();
    std::thread::spawn(move || {
        // 一次只跑一个文件操作；冲突弹窗期间挂起的是整个队列。
        let _serial = op_lock.lock().unwrap();
        let ctx = OpCtx {
            op_id: task_id.clone(),
            cancel,
            gate,
            sink: Arc::new(move |event| emit_op_event(&sink_app, event)),
        };
        let done = match ops::execute(op, &ctx) {
            Ok(created) => OpDone {
                op_id: task_id.clone(),
                ok: true,
                cancelled: false,
                created,
                error: None,
            },
            Err(failure) => OpDone {
                op_id: task_id.clone(),
                ok: false,
                cancelled: failure.error.code == ErrorCode::Cancelled,
                // 半途失败或取消时已经落盘的条目也要带出去：前端靠它刷新目录。
                created: failure.created,
                error: Some(failure.error),
            },
        };
        let _ = app.emit("op:done", done);
        ops_map.lock().unwrap().remove(&task_id);
    });

    Ok(serde_json::json!({ "opId": op_id }))
}

fn validate_op(op: &OpRequest) -> Result<(), FsError> {
    match op {
        OpRequest::Copy { sources, dest_dir, .. } | OpRequest::Move { sources, dest_dir, .. } => {
            pathutil::validate_path(dest_dir)?;
            for src in sources {
                pathutil::validate_path(src)?;
            }
        }
        OpRequest::Rename { path, .. } => pathutil::validate_path(path)?,
        OpRequest::Mkdir { dir, .. } => pathutil::validate_path(dir)?,
        OpRequest::Trash { paths } => {
            for path in paths {
                pathutil::validate_path(path)?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn op_cancel(state: State<'_, AppState>, op_id: String) {
    if let Some(handle) = state.ops.lock().unwrap().get(&op_id) {
        handle.cancel.store(true, Ordering::Release);
        handle.gate.cancel();
    }
}

#[tauri::command]
pub fn op_resolve(
    state: State<'_, AppState>,
    op_id: String,
    decision: ConflictDecision,
    apply_to_all: bool,
) -> bool {
    match state.ops.lock().unwrap().get(&op_id) {
        Some(handle) => handle.gate.resolve(decision, apply_to_all),
        None => false,
    }
}

/// 前端上报「焦点在文本输入框里」；编辑菜单的加速键据此决定交给系统还是前端。
#[tauri::command]
pub fn set_editing_focus(state: State<'_, AppState>, editing: bool) {
    state.editing.store(editing, Ordering::Relaxed);
}

/// 前端上报「页面上有选中的词」；只有 ⌘C 认这个状态（复制文字而不是文件）。
#[tauri::command]
pub fn set_text_selection(state: State<'_, AppState>, selected: bool) {
    state.text_selection.store(selected, Ordering::Relaxed);
}

#[tauri::command]
pub fn open_path(path: String) -> Result<(), FsError> {
    require_existing(&path)?;
    reveal::open_path(&path)
}

#[tauri::command]
pub fn reveal_in_finder(path: String) -> Result<(), FsError> {
    require_existing(&path)?;
    reveal::reveal_in_finder(&path)
}

/// 已安装的候选应用；设置里换过「其他应用」时把那个 bundle id 也带进列表。
#[tauri::command]
pub fn external_apps(
    terminal: Option<String>,
    editor: Option<String>,
) -> apps::ExternalAppList {
    apps::list(terminal.as_deref(), editor.as_deref())
}

/// 用指定 bundle id 的应用打开目录。
#[tauri::command]
pub fn open_with_app(bundle: String, path: String) -> Result<(), FsError> {
    require_existing(&path)?;
    apps::open(&bundle, &path)
}

/// 「打开方式」的候选：能打开这个条目的应用，默认应用在前，图标是 32px PNG 的 data URL。
#[tauri::command]
pub fn open_apps(path: String) -> Vec<apps::OpenTarget> {
    apps::for_path(&path)
}

/// 系统应用选择面板：取消时返回 null。
#[tauri::command]
pub fn choose_app(app: AppHandle) -> Result<Option<apps::ExternalApp>, FsError> {
    apps::choose(&app)
}

/// 空格预览：调系统 Quick Look 面板，同一时刻只留一个。
#[tauri::command]
pub fn preview_file(app: State<'_, AppState>, path: String) -> Result<(), FsError> {
    require_existing(&path)?;
    preview::show(&app, &path)
}

#[tauri::command]
pub fn preview_close(app: State<'_, AppState>) -> Result<(), FsError> {
    preview::close(&app);
    Ok(())
}

/// 切运行时的 Dock 图标。Finder 里显示的是安装包自带的 icns，这里改不到。
#[tauri::command]
pub fn set_app_icon(app: AppHandle, style: String) -> Result<(), FsError> {
    app.run_on_main_thread(move || appicon::set_icon(&style))
        .map_err(|err| FsError::invalid(format!("设置应用图标失败：{err}")))
}

#[tauri::command]
pub fn save_state(app: State<'_, AppState>, state: serde_json::Value) -> Result<(), FsError> {
    let file = app.state_file();
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| FsError::from_io(&e, dir.to_str()))?;
    }
    let json = serde_json::to_vec_pretty(&state)
        .map_err(|e| FsError::new(ErrorCode::Io, e.to_string(), file.to_str()))?;
    let tmp = file.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
    std::fs::rename(&tmp, &file).map_err(|e| FsError::from_io(&e, file.to_str()))?;
    Ok(())
}

/// 首次启动或文件损坏时返回 None；损坏的原文件备份为 `state.json.bak`。
#[tauri::command]
pub fn load_state(app: State<'_, AppState>) -> Option<serde_json::Value> {
    let file = app.state_file();
    let raw = std::fs::read(&file).ok()?;
    match serde_json::from_slice::<serde_json::Value>(&raw) {
        Ok(value) => Some(value),
        Err(err) => {
            eprintln!("bay: state.json 解析失败（{err}），已备份为 state.json.bak");
            let _ = std::fs::rename(&file, file.with_extension("json.bak"));
            None
        }
    }
}

/// 读回失败（版本不认识、结构全坏）时把原文件留一份：接着会用默认状态启动，
/// 不备份就会在下一次写回时把用户原来的布局整个盖掉。
#[tauri::command]
pub fn backup_state(app: State<'_, AppState>) -> Result<(), FsError> {
    backup_file(&app.state_file())
}

fn backup_file(file: &Path) -> Result<(), FsError> {
    match std::fs::rename(file, file.with_extension("json.bak")) {
        Ok(()) => Ok(()),
        // 没有原文件就没有可备份的东西（首次启动）。
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(FsError::from_io(&err, file.to_str())),
    }
}

/// 设置页的「数据与关于」：版本号与 state.json 位置。
#[tauri::command]
pub fn app_info(app: State<'_, AppState>) -> serde_json::Value {
    let state_path = app.state_file().to_string_lossy().to_string();
    serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "statePath": state_path })
}

/// 重置设置：删掉 state.json 与损坏备份，下次启动回到默认状态。
#[tauri::command]
pub fn reset_state(app: State<'_, AppState>) -> Result<(), FsError> {
    let file = app.state_file();
    for target in [file.clone(), file.with_extension("json.bak")] {
        match std::fs::remove_file(&target) {
            Ok(()) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(FsError::from_io(&err, target.to_str())),
        }
    }
    Ok(())
}

/// 前往输入框的即时校验。
#[tauri::command]
pub fn is_dir(path: String) -> bool {
    pathutil::validate_path(&path).is_ok() && Path::new(&path).is_dir()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_moves_state_aside_and_keeps_the_body() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("state.json");
        std::fs::write(&file, b"{\"version\":2}").unwrap();

        backup_file(&file).unwrap();

        assert!(!file.exists(), "原文件应被挪走");
        assert_eq!(
            std::fs::read(tmp.path().join("state.json.bak")).unwrap(),
            b"{\"version\":2}"
        );
    }

    #[test]
    fn backup_without_a_state_file_is_a_no_op() {
        let tmp = tempfile::tempdir().unwrap();
        backup_file(&tmp.path().join("state.json")).unwrap();
    }
}
