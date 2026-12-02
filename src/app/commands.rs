use crate::app::events::{
    ClipboardSnapshot, DirChunk, DirEnd, MeasureEnd, MeasureProgress, OpDone, SearchChunk,
    SearchEnd,
};
use crate::app::state::{AppState, OpHandle};
use crate::core::error::{ErrorCode, FsError};
use crate::core::ops::{
    self, ConflictDecision, ConflictGate, OpCtx, OpEvent, OpFailure, OpRequest,
};
use crate::core::pathutil;
use crate::core::{base64, browse, draft, image, measure, text};
use crate::i18n::t;
use crate::platform::{appicon, apps, clipboard, dragout, preview, reveal, volumes};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

fn require_existing(path: &str) -> Result<(), FsError> {
    pathutil::validate_path(path)?;
    if !Path::new(path).exists() {
        return Err(FsError::new(
            ErrorCode::NotFound,
            t("路径不存在：{path}", &[("path", path)]),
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

/// `statfs` 挂在掉线的网络卷上会卡到 VFS 超时：这类调用不能留在 IPC 主线程上。
#[tauri::command]
pub async fn volumes() -> Vec<volumes::VolumeInfo> {
    tauri::async_runtime::spawn_blocking(volumes::mounted_volumes)
        .await
        .unwrap_or_default()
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
        let result =
            browse::search_entries(&path, &query, show_hidden, &rules, cancel, |entries| {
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
        let ctx = OpCtx {
            op_id: task_id.clone(),
            cancel,
            gate,
            sink: Arc::new(move |event| emit_op_event(&sink_app, event)),
        };
        let done = run_serial(&op_lock, &task_id, || ops::execute(op, &ctx));
        let _ = app.emit("op:done", done);
        ops_map
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&task_id);
    });

    Ok(serde_json::json!({ "opId": op_id }))
}

/// 串行执行一次文件操作，panic 收在这里：不管哪种结局都要回一条 `OpDone` 并把锁还回去。
/// 锁被毒化时取 `into_inner`——上一次 panic 不该让之后每个操作都卡死。
fn run_serial(
    op_lock: &Mutex<()>,
    request_id: &str,
    work: impl FnOnce() -> Result<Vec<String>, OpFailure>,
) -> OpDone {
    // 一次只跑一个文件操作；冲突弹窗期间挂起的是整个队列。
    let _serial = match op_lock.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    let done = |created: Vec<String>, error: Option<FsError>| OpDone {
        op_id: request_id.to_string(),
        ok: error.is_none(),
        cancelled: error
            .as_ref()
            .is_some_and(|err| err.code == ErrorCode::Cancelled),
        created,
        error,
    };
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)) {
        Ok(Ok(created)) => done(created, None),
        Ok(Err(failure)) => done(failure.created, Some(failure.error)),
        // 这一条 op 的结果已经不可信，但必须回一条：否则前端一直转，`ops` 表项也留着让窗口关不掉。
        Err(_) => done(
            Vec::new(),
            Some(FsError::new(ErrorCode::Io, t("操作内部出错，已中止", &[]), None)),
        ),
    }
}

fn validate_op(op: &OpRequest) -> Result<(), FsError> {
    match op {
        OpRequest::Copy {
            sources, dest_dir, ..
        }
        | OpRequest::Move {
            sources, dest_dir, ..
        } => {
            pathutil::validate_path(dest_dir)?;
            for src in sources {
                pathutil::validate_path(src)?;
            }
        }
        OpRequest::Rename { path, .. } => pathutil::validate_path(path)?,
        OpRequest::Mkdir { dir, .. } | OpRequest::MakeFile { dir, .. } => pathutil::validate_path(dir)?,
        OpRequest::Trash { paths } => {
            for path in paths {
                pathutil::validate_path(path)?;
            }
        }
        OpRequest::Compress { sources, dest_dir } => {
            pathutil::validate_path(dest_dir)?;
            for src in sources {
                pathutil::validate_path(src)?;
            }
        }
        OpRequest::Extract { archive } => pathutil::validate_path(archive)?,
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
pub fn open_url(url: String) -> Result<(), FsError> {
    reveal::open_url(&url)
}

#[tauri::command]
pub fn reveal_in_finder(path: String) -> Result<(), FsError> {
    require_existing(&path)?;
    reveal::reveal_in_finder(&path)
}

/// 打开「完全磁盘访问权限」设置页：废纸篓没有 TCC 授权时，页面上的入口走这里。
#[tauri::command]
pub fn open_full_disk_access() -> Result<(), FsError> {
    reveal::open_full_disk_access()
}

/// 已安装的候选应用；设置里换过「其他应用」时把那个 bundle id 也带进列表。
#[tauri::command]
pub fn external_apps(terminal: Option<String>, editor: Option<String>) -> apps::ExternalAppList {
    apps::list(terminal.as_deref(), editor.as_deref())
}

/// 用指定 bundle id 的应用打开目录。
#[tauri::command]
pub fn open_with_app(bundle: String, path: String) -> Result<(), FsError> {
    require_existing(&path)?;
    apps::open(&bundle, &path)
}

/// 「打开方式」的候选：能打开这个条目的应用，默认应用在前，图标是 32px PNG 的 data URL。
/// 每个候选应用都要离屏光栅化一次 32px 图标：同样挪出主线程。
#[tauri::command]
pub async fn open_apps(path: String) -> Vec<apps::OpenTarget> {
    tauri::async_runtime::spawn_blocking(move || apps::for_path(&path))
        .await
        .unwrap_or_default()
}

/// 列表里的包（`.app` 等）要的系统图标：一次一批，全部离屏光栅化所以挪出主线程。
/// 取不到的条目 `icon` 是空串，前端退回主题图标。
#[tauri::command]
pub async fn bundle_icons(paths: Vec<String>, px: u32) -> Vec<apps::BundleIcon> {
    let px = px.clamp(16, 128);
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .take(apps::BUNDLE_ICON_BATCH)
            .map(|path| apps::BundleIcon {
                icon: apps::bundle_icon(&path, px),
                path,
            })
            .collect()
    })
    .await
    .unwrap_or_default()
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

/// 切运行时的 Dock 图标（形状 × 配色）。Finder 里显示的是安装包自带的 icns，这里改不到。
#[tauri::command]
pub fn set_app_icon(app: AppHandle, shape: String, palette: String) -> Result<(), FsError> {
    app.run_on_main_thread(move || appicon::set_icon(&shape, &palette))
        .map_err(|err| FsError::invalid(t("设置应用图标失败：{err}", &[("err", &err.to_string())])))
}

/// 前端把没存的正文补存完了，正式退出（第二次退出请求在 `main.rs` 里直接放行）。
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// 原子写一份 JSON：先写 `.json.tmp` 再 rename，半途崩了也不会留下半个文件。
fn write_json(file: &Path, value: &serde_json::Value) -> Result<(), FsError> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| FsError::from_io(&e, dir.to_str()))?;
    }
    let json = serde_json::to_vec_pretty(value)
        .map_err(|e| FsError::new(ErrorCode::Io, e.to_string(), file.to_str()))?;
    let tmp = file.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
    std::fs::rename(&tmp, file).map_err(|e| FsError::from_io(&e, file.to_str()))?;
    Ok(())
}

/// 读回一份 JSON：首次启动或解析失败都返回 None；解析失败的原文件备份成 `.json.bak`。
fn read_json(file: &Path) -> Option<serde_json::Value> {
    let raw = std::fs::read(file).ok()?;
    match serde_json::from_slice::<serde_json::Value>(&raw) {
        Ok(value) => Some(value),
        Err(err) => {
            eprintln!("bay: {} 解析失败（{err}），已备份为 .json.bak", file.display());
            let _ = std::fs::rename(file, file.with_extension("json.bak"));
            None
        }
    }
}

#[tauri::command]
pub fn save_state(app: State<'_, AppState>, state: serde_json::Value) -> Result<(), FsError> {
    write_json(&app.state_file(), &state)
}

#[tauri::command]
pub fn load_state(app: State<'_, AppState>) -> Option<serde_json::Value> {
    read_json(&app.state_file())
}

/// 布局单独一份：设置是用户改的，布局是操作留下的，重置设置不该把它一起清掉。
#[tauri::command]
pub fn save_workspaces(app: State<'_, AppState>, data: serde_json::Value) -> Result<(), FsError> {
    write_json(&app.workspaces_file(), &data)
}

#[tauri::command]
pub fn load_workspaces(app: State<'_, AppState>) -> Option<serde_json::Value> {
    read_json(&app.workspaces_file())
}

/// 记忆目录单独一份：它自动累积、也可随时丢弃，不该跟设置绑在一起。
#[tauri::command]
pub fn save_visited(app: State<'_, AppState>, data: serde_json::Value) -> Result<(), FsError> {
    write_json(&app.visited_file(), &data)
}

#[tauri::command]
pub fn load_visited(app: State<'_, AppState>) -> Option<serde_json::Value> {
    read_json(&app.visited_file())
}

/// 读回失败（版本不认识、结构全坏）时把原文件留一份：接着会用默认状态启动，
/// 不备份就会在下一次写回时把原来的内容整个盖掉。`target` 走白名单，不接受任意路径。
#[tauri::command]
pub fn backup_state(app: State<'_, AppState>, target: String) -> Result<(), FsError> {
    let file = match target.as_str() {
        "workspaces" => app.workspaces_file(),
        "visited" => app.visited_file(),
        _ => app.state_file(),
    };
    backup_file(&file)
}

fn backup_file(file: &Path) -> Result<(), FsError> {
    match std::fs::rename(file, file.with_extension("json.bak")) {
        Ok(()) => Ok(()),
        // 没有原文件就没有可备份的东西（首次启动）。
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(FsError::from_io(&err, file.to_str())),
    }
}

/// 导出 agent 的结果：把一段文本写成文件。目标已存在时拒绝——前端先顺延名字，绝不让导出覆盖别人的文件。
#[tauri::command]
pub fn write_text(path: String, contents: String) -> Result<(), FsError> {
    pathutil::validate_path(&path)?;
    let target = Path::new(&path);
    if let Some(dir) = target.parent() {
        if !dir.is_dir() {
            return Err(FsError::new(
                ErrorCode::NotADirectory,
                t("目标目录不存在：{dir}", &[("dir", &dir.display().to_string())]),
                dir.to_str(),
            ));
        }
    }
    if target.exists() {
        return Err(FsError::new(
            ErrorCode::Busy,
            t("同名文件已存在：{path}", &[("path", &target.display().to_string())]),
            target.to_str(),
        ));
    }
    std::fs::write(target, contents).map_err(|e| FsError::from_io(&e, target.to_str()))
}

/// 编辑面板：读入文本，同时带回换行与 BOM 的形状，写回时据此还原。
#[tauri::command]
pub fn read_text(path: String) -> Result<text::TextFile, FsError> {
    pathutil::validate_path(&path)?;
    text::read(Path::new(&path))
}

/// 编辑面板：写回文本，返回新的 mtime。`expect_mtime_ms` 与磁盘当前 mtime 不符时拒绝，
/// 避免把外部改动静默覆盖掉。
#[tauri::command]
pub fn save_text(
    path: String,
    text: String,
    eol: String,
    bom: bool,
    expect_mtime_ms: Option<i64>,
) -> Result<i64, FsError> {
    pathutil::validate_path(&path)?;
    text::save(Path::new(&path), &text, &eol, bom, expect_mtime_ms)
}

/// 编辑页的崩溃草稿：正文改动时（前端已防抖）落到数据目录的 `drafts/` 下。
/// 写失败只可能是数据目录不可写，草稿丢了不影响正常保存，所以错误直接回给前端由它忽略。
#[tauri::command]
pub fn draft_write(app: State<'_, AppState>, path: String, text: String) -> Result<(), FsError> {
    pathutil::validate_path(&path)?;
    draft::write(&drafts_dir(&app), &path, &text)
}

/// 打开文件时问一次：`None` 就是没有草稿，不该打断打开流程。
#[tauri::command]
pub fn draft_read(app: State<'_, AppState>, path: String) -> Result<Option<draft::Draft>, FsError> {
    pathutil::validate_path(&path)?;
    Ok(draft::read(&drafts_dir(&app), &path))
}

#[tauri::command]
pub fn draft_clear(app: State<'_, AppState>, path: String) -> Result<(), FsError> {
    pathutil::validate_path(&path)?;
    draft::clear(&drafts_dir(&app), &path)
}

fn drafts_dir(app: &AppState) -> PathBuf {
    app.data_dir().join("drafts")
}

/// 编辑页里的图片：本地图片文件 → data URL。只读、只认图片扩展名、单张 8 MiB 上限。
#[tauri::command]
pub fn image_data(path: String) -> Result<image::ImageData, FsError> {
    pathutil::validate_path(&path)?;
    image::read_data_url(Path::new(&path))
}

/// 编辑页贴图：把剪贴板里的图片写进 `<md 所在目录>/.<文件名>/`，返回相对 md 的路径。
/// 字节只在这一条路上从 WebView 过来（base64），目录名与文件名都由这里定，前端拼不了任意路径。
#[tauri::command]
pub fn save_pasted_image(path: String, data: String, ext: String) -> Result<String, FsError> {
    pathutil::validate_path(&path)?;
    let bytes = base64::decode(&data)
        .ok_or_else(|| FsError::invalid(t("剪贴板图片的数据不是合法的 base64", &[])))?;
    image::save_pasted(Path::new(&path), &ext, &bytes)
}

/// 设置页的「数据与关于」：版本号与数据目录。
#[tauri::command]
pub fn app_info(app: State<'_, AppState>) -> serde_json::Value {
    let data_path = app.data_dir().to_string_lossy().to_string();
    serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "dataPath": data_path })
}

/// 重置设置：只删偏好那份（state.json 与损坏备份），下次启动回到默认状态。
/// 布局与访问记录留在原处——「重置设置」不该清掉工作区和浏览痕迹。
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

/// 取走排着的外部打开请求（Finder「打开方式」/ 拖到图标 / 命令行）：一次取完，取完即空。
#[tauri::command]
pub fn take_open_paths() -> Vec<String> {
    crate::app::open_request::take()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderHandler {
    /// 系统现在给「文件夹」用的默认应用；拿不到时是空串。
    pub bundle: String,
    /// 默认应用就是本应用（重启生效之后才会是 true）。
    pub is_bay: bool,
}

/// 系统现在用哪个应用处理「文件夹」。设置页据此说「已生效 / 待重启」。
#[tauri::command]
pub fn folder_handler(app: AppHandle) -> FolderHandler {
    let bundle = crate::platform::finder::folder_default().unwrap_or_default();
    let is_bay = bundle == app.config().identifier;
    FolderHandler { bundle, is_bay }
}

/// 把「文件夹」的默认应用切成 Bay（`replace`）或访达；重启系统后生效。
#[tauri::command]
pub fn set_folder_handler(app: AppHandle, replace: bool) -> Result<(), FsError> {
    let bundle = if replace {
        app.config().identifier.clone()
    } else {
        crate::platform::finder::FINDER.to_string()
    };
    crate::platform::finder::set_folder_default(&bundle)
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

    #[test]
    fn json_round_trip_and_corruption_backs_up() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("workspaces.json");
        let value = serde_json::json!({ "version": 1, "workspaces": [] });
        write_json(&file, &value).unwrap();
        assert_eq!(read_json(&file), Some(value));
        // 半截文件：读不回来，但原文件要留一份，别让下一次写回把它盖掉。
        std::fs::write(&file, b"{").unwrap();
        assert_eq!(read_json(&file), None);
        assert_eq!(std::fs::read(tmp.path().join("workspaces.json.bak")).unwrap(), b"{");
    }

    #[test]
    fn run_serial_reports_a_panic_instead_of_hanging() {
        let lock = Mutex::new(());
        let done = run_serial(&lock, "op_panic", || panic!("boom"));
        assert!(!done.ok);
        assert_eq!(done.error.map(|err| err.code), Some(ErrorCode::Io));
        assert!(done.created.is_empty());
        assert!(lock.lock().is_ok(), "panic 不该把串行锁毒化");
    }

    #[test]
    fn run_serial_recovers_from_a_poisoned_lock() {
        let lock = Arc::new(Mutex::new(()));
        let held = Arc::clone(&lock);
        let _ = std::thread::spawn(move || {
            let _guard = held.lock().unwrap();
            panic!("上一次操作炸了");
        })
        .join();
        assert!(lock.lock().is_err(), "先确认锁真的被毒化");

        let done = run_serial(&lock, "op_after", || Ok(Vec::new()));
        assert!(done.ok, "毒化之后仍要能把操作跑完");
    }

    #[test]
    fn validate_op_checks_archive_paths() {
        assert!(validate_op(&OpRequest::Extract {
            archive: "/tmp/相对之外.zip".into(),
        })
        .is_ok());
        assert!(validate_op(&OpRequest::Extract {
            archive: "relative.zip".into(),
        })
        .is_err());
        assert!(validate_op(&OpRequest::Compress {
            sources: vec!["/tmp/a".into()],
            dest_dir: "/tmp".into(),
        })
        .is_ok());
        assert!(validate_op(&OpRequest::Compress {
            sources: vec!["/tmp/a".into()],
            dest_dir: "relative".into(),
        })
        .is_err());
    }
}

/// 把文件 URL 写进系统剪贴板（复制语义）；空列表＝只清空，剪贴板清空后不再认旧内容。
#[tauri::command]
pub async fn clipboard_write(
    app: AppHandle,
    paths: Vec<String>,
) -> Result<ClipboardSnapshot, FsError> {
    let snapshot_paths = paths.clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(clipboard::write_files(&paths));
    })
    .map_err(|err| FsError::new(ErrorCode::Io, t("主线程不在：{err}", &[("err", &err.to_string())]), None))?;
    let change_count = rx
        .await
        .map_err(|_| FsError::new(ErrorCode::Io, t("写剪贴板没有返回", &[]), None))??;
    Ok(ClipboardSnapshot {
        change_count,
        paths: snapshot_paths,
    })
}

/// 读系统剪贴板里现在有哪些文件；没有文件时 `paths` 为空。
#[tauri::command]
pub async fn clipboard_read(app: AppHandle) -> Result<ClipboardSnapshot, FsError> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(clipboard::read_files());
    })
    .map_err(|err| FsError::new(ErrorCode::Io, t("主线程不在：{err}", &[("err", &err.to_string())]), None))?;
    let (change_count, paths) = rx
        .await
        .map_err(|_| FsError::new(ErrorCode::Io, t("读剪贴板没有返回", &[]), None))?;
    Ok(ClipboardSnapshot {
        change_count,
        paths,
    })
}
