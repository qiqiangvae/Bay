use crate::app::events::{
    ClipboardSnapshot, DirChunk, DirEnd, MeasureEnd, MeasureProgress, OpDone, SearchChunk,
    SearchEnd, SpotlightEnd,
};
use crate::app::state::{AppState, OpHandle};
use crate::core::error::{ErrorCode, FsError};
use crate::core::log;
use crate::core::ops::{
    self, ConflictDecision, ConflictGate, OpCtx, OpEvent, OpFailure, OpRequest,
};
use crate::core::pathutil;
use crate::core::{base64, browse, draft, hosts, image, measure, scratch, shell, spotlight, text};
use crate::i18n::t;
use crate::platform::{accessibility, appicon, apps, clipboard, dragout, preview, reveal, trash, volumes};
use std::path::Path;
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

/// 失败只记错误码与脱敏路径：`FsError.message` 里可能带完整路径，文件名不进日志。
fn log_err(tag: &str, err: &FsError) {
    log::error(
        tag,
        "失败",
        &[
            ("code", &format!("{:?}", err.code)),
            (
                "path",
                &err.path.as_deref().map(log::redact_path).unwrap_or_default(),
            ),
        ],
    );
}

/// 前端写一条诊断日志：只转写，不做别的。参数与 `core::log` 三个级别一一对应。
#[tauri::command]
pub fn app_log(level: String, tag: String, msg: String, fields: Option<Vec<(String, String)>>) {
    let pairs: Vec<(&str, &str)> = fields
        .as_deref()
        .unwrap_or_default()
        .iter()
        .map(|(key, value)| (key.as_str(), value.as_str()))
        .collect();
    match level.as_str() {
        "wrn" => log::warn(&tag, &msg, &pairs),
        "err" => log::error(&tag, &msg, &pairs),
        _ => log::info(&tag, &msg, &pairs),
    }
}

/// 拖出到 Finder：页内拖动越出窗口后由系统接管。
/// 交出去之后没有回调可给——会话结束与源目录的实际变化各走 `drag:end` 与目录监听。
#[tauri::command]
pub fn drag_out(app: AppHandle, paths: Vec<String>, copy: bool) -> Result<(), FsError> {
    for path in &paths {
        if let Err(err) = require_existing(path) {
            log_err("dragout.start", &err);
            return Err(err);
        }
    }
    log::info(
        "dragout.start",
        "交给系统",
        &[
            ("count", &paths.len().to_string()),
            ("mode", if copy { "copy" } else { "move" }),
        ],
    );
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

/// 系统设置里的「减少透明度」：玻璃主题据此退回不透明实色。
#[tauri::command]
pub fn reduce_transparency() -> bool {
    accessibility::reduce_transparency()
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
    always_show: String,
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
        let result = browse::read_entries(&path, show_hidden, &always_show, &cancel, |entries| {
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
            Err(err) => {
                log_err("dir.read", &err);
                DirEnd {
                    request_id: request_id.clone(),
                    total: 0,
                    error: Some(err),
                }
            }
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
    always_show: String,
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
        let root = log::redact_path(&path);
        let started = std::time::Instant::now();
        let result =
            browse::search_entries(&path, &query, show_hidden, &always_show, &rules, cancel, |entries| {
                let _ = emitter.emit(
                    "search:chunk",
                    SearchChunk {
                        request_id: chunk_id.clone(),
                        entries,
                    },
                );
            });
        let end = match result {
            Ok(report) => {
                log::info(
                    "search.run",
                    "完成",
                    &[
                        ("root", &root),
                        ("len", &query.chars().count().to_string()),
                        ("total", &report.total.to_string()),
                        ("skipped", &report.skipped_count.to_string()),
                        ("ms", &started.elapsed().as_millis().to_string()),
                    ],
                );
                SearchEnd {
                    request_id: request_id.clone(),
                    total: report.total,
                    skipped: report.skipped,
                    skipped_count: report.skipped_count,
                    error: None,
                }
            }
            Err(err) => {
                log_err("search.run", &err);
                SearchEnd {
                    request_id: request_id.clone(),
                    total: 0,
                    skipped: Vec::new(),
                    skipped_count: 0,
                    error: Some(err),
                }
            }
        };
        let _ = app.emit("search:end", end);
        listings.lock().unwrap().remove(&request_id);
    });
    Ok(())
}

/// 快捷搜索的全盘结果：一次查询一份，走 `spotlight:end`，命令本身立刻返回。
/// `current_dir` 只影响排序（当前目录子树优先），为空时按名字与路径深浅排。
#[tauri::command]
pub fn spotlight_search(
    app: AppHandle,
    state: State<'_, AppState>,
    query: String,
    current_dir: Option<String>,
    show_hidden: bool,
    always_show: String,
    rules: String,
    request_id: String,
) -> Result<(), FsError> {
    let cancel = Arc::new(AtomicBool::new(false));
    state
        .listings
        .lock()
        .unwrap()
        .insert(request_id.clone(), Arc::clone(&cancel));
    let listings = Arc::clone(&state.listings);
    std::thread::spawn(move || {
        let started = std::time::Instant::now();
        let len = query.chars().count();
        // 搜索词本身不进日志：只记长度与范围。
        let dir = current_dir
            .as_deref()
            .map(log::redact_path)
            .unwrap_or_default();
        let result = spotlight::search(
            &query,
            current_dir.as_deref(),
            show_hidden,
            &always_show,
            &rules,
            cancel,
        );
        let elapsed_ms = started.elapsed().as_millis() as u64;
        let end = match result {
            Ok((entries, report)) => {
                log::info(
                    "spotlight.run",
                    "完成",
                    &[
                        ("len", &len.to_string()),
                        ("dir", &dir),
                        ("total", &report.total.to_string()),
                        ("returned", &entries.len().to_string()),
                        ("truncated", if report.truncated { "1" } else { "0" }),
                        ("ms", &elapsed_ms.to_string()),
                    ],
                );
                SpotlightEnd {
                    request_id: request_id.clone(),
                    entries,
                    total: report.total,
                    truncated: report.truncated,
                    elapsed_ms,
                    error: None,
                }
            }
            Err(err) => {
                if err.code != ErrorCode::Cancelled {
                    log_err("spotlight.run", &err);
                }
                SpotlightEnd {
                    request_id: request_id.clone(),
                    entries: Vec::new(),
                    total: 0,
                    truncated: false,
                    elapsed_ms,
                    error: Some(err),
                }
            }
        };
        let _ = app.emit("spotlight:end", end);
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
        let started = std::time::Instant::now();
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
            Ok(report) => {
                log::info(
                    "measure.run",
                    "完成",
                    &[
                        ("bytes", &report.bytes.to_string()),
                        ("files", &report.files.to_string()),
                        ("dirs", &report.dirs.to_string()),
                        ("cancelled", if report.cancelled { "1" } else { "0" }),
                        ("ms", &started.elapsed().as_millis().to_string()),
                    ],
                );
                MeasureEnd {
                    request_id: request_id.clone(),
                    bytes: report.bytes,
                    files: report.files,
                    dirs: report.dirs,
                    cancelled: report.cancelled,
                }
            }
            Err(err) => {
                log_err("measure.run", &err);
                MeasureEnd {
                    request_id: request_id.clone(),
                    bytes: 0,
                    files: 0,
                    dirs: 0,
                    cancelled: true,
                }
            }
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
    log::info(
        "watch.sub",
        "订阅",
        &[
            ("path", &log::redact_path(&path)),
            ("count", &state.watcher.count().to_string()),
        ],
    );
    Ok(())
}

#[tauri::command]
pub fn unwatch(state: State<'_, AppState>, path: String) {
    state.watcher.unwatch(&path);
    log::info(
        "watch.unsub",
        "退订",
        &[
            ("path", &log::redact_path(&path)),
            ("count", &state.watcher.count().to_string()),
        ],
    );
}

fn emit_op_event(app: &AppHandle, event: OpEvent) {
    match event {
        OpEvent::Progress(progress) => {
            let _ = app.emit("op:progress", progress);
        }
        OpEvent::Conflict(conflict) => {
            log::info("op.conflict", "等用户选冲突处理", &[]);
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
    let kind = op_kind(&op);
    let target = op_target(&op);
    log::info(
        "op.start",
        "开始",
        &[("op", kind), ("target", &log::redact_path(&target))],
    );
    std::thread::spawn(move || {
        let ctx = OpCtx {
            op_id: task_id.clone(),
            cancel,
            gate,
            sink: Arc::new(move |event| emit_op_event(&sink_app, event)),
        };
        let started = std::time::Instant::now();
        let done = run_serial(&op_lock, &task_id, || ops::execute(op, &ctx));
        match &done.error {
            None => log::info(
                "op.done",
                "完成",
                &[
                    ("op", kind),
                    ("created", &done.created.len().to_string()),
                    ("ms", &started.elapsed().as_millis().to_string()),
                ],
            ),
            Some(err) if err.code == ErrorCode::Cancelled => log::warn(
                "op.cancel",
                "已取消",
                &[("op", kind), ("ms", &started.elapsed().as_millis().to_string())],
            ),
            Some(err) => log::error(
                "op.fail",
                "失败",
                &[
                    ("op", kind),
                    ("code", &format!("{:?}", err.code)),
                    ("created", &done.created.len().to_string()),
                ],
            ),
        }
        let _ = app.emit("op:done", done);
        ops_map
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&task_id);
    });

    Ok(serde_json::json!({ "opId": op_id }))
}

/// 操作类型与落点：日志里只要这两个，不带具体文件名。
fn op_kind(op: &OpRequest) -> &'static str {
    match op {
        OpRequest::Copy { .. } => "copy",
        OpRequest::Move { .. } => "move",
        OpRequest::Rename { .. } => "rename",
        OpRequest::Mkdir { .. } => "mkdir",
        OpRequest::MakeFile { .. } => "make_file",
        OpRequest::Trash { .. } => "trash",
        OpRequest::Compress { .. } => "compress",
        OpRequest::Extract { .. } => "extract",
    }
}

fn op_target(op: &OpRequest) -> String {
    match op {
        OpRequest::Copy { dest_dir, .. }
        | OpRequest::Move { dest_dir, .. }
        | OpRequest::Compress { dest_dir, .. } => dest_dir.clone(),
        OpRequest::Rename { path, .. } => path.clone(),
        OpRequest::Mkdir { dir, .. } | OpRequest::MakeFile { dir, .. } => dir.clone(),
        OpRequest::Trash { paths } => paths.first().cloned().unwrap_or_default(),
        OpRequest::Extract { archive } => archive.clone(),
    }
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
        log::warn("op.cancel", "用户取消", &[("opId", &op_id)]);
    } else {
        log::warn("op.cancel", "没有这个在跑的操作", &[("opId", &op_id)]);
    }
}

#[tauri::command]
pub fn op_resolve(
    state: State<'_, AppState>,
    op_id: String,
    decision: ConflictDecision,
    apply_to_all: bool,
) -> bool {
    log::info(
        "op.resolve",
        "冲突决策",
        &[
            ("decision", &format!("{decision:?}")),
            ("all", if apply_to_all { "1" } else { "0" }),
        ],
    );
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
    let ext = Path::new(&path)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    log::info(
        "open.path.call",
        "请求",
        &[("path", &log::redact_path(&path)), ("ext", ext)],
    );
    if let Err(err) = require_existing(&path) {
        log_err("open.path.fail", &err);
        return Err(err);
    }
    let result = reveal::open_path(&path);
    match &result {
        Ok(()) => log::info("open.path.ok", "已交给系统", &[("ext", ext)]),
        Err(err) => log_err("open.path.fail", err),
    }
    result
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), FsError> {
    log::info("open.url", "请求", &[("url", &log::redact_url(&url))]);
    let result = reveal::open_url(&url);
    if let Err(err) = &result {
        log_err("open.url", err);
    }
    result
}

#[tauri::command]
pub fn reveal_in_finder(path: String) -> Result<(), FsError> {
    if let Err(err) = require_existing(&path) {
        log_err("reveal.finder", &err);
        return Err(err);
    }
    let result = reveal::reveal_in_finder(&path);
    match &result {
        Ok(()) => log::info("reveal.finder", "已在 Finder 中显示", &[("path", &log::redact_path(&path))]),
        Err(err) => log_err("reveal.finder", err),
    }
    result
}

/// 打开「完全磁盘访问权限」设置页：废纸篓没有 TCC 授权时，页面上的入口走这里。
#[tauri::command]
pub fn open_full_disk_access() -> Result<(), FsError> {
    let result = reveal::open_full_disk_access();
    match &result {
        Ok(()) => log::info("reveal.full_disk_access", "已打开设置页", &[]),
        Err(err) => log_err("reveal.full_disk_access", err),
    }
    result
}

/// 已安装的候选应用；设置里换过「其他应用」时把那个 bundle id 也带进列表。
#[tauri::command]
pub fn external_apps(terminal: Option<String>, editor: Option<String>) -> apps::ExternalAppList {
    // 设置页每次打开候选表都重问一次 LaunchServices：刚装的应用要能出现在这里。
    apps::forget_open_targets();
    let list = apps::list(terminal.as_deref(), editor.as_deref());
    log::info(
        "apps.external_list",
        "候选清单",
        &[
            ("terminals", &list.terminals.len().to_string()),
            ("editors", &list.editors.len().to_string()),
        ],
    );
    list
}

/// 用指定 bundle id 的应用打开目录。
#[tauri::command]
pub fn open_with_app(bundle: String, path: String) -> Result<(), FsError> {
    if let Err(err) = require_existing(&path) {
        log_err("open.with_app", &err);
        return Err(err);
    }
    let result = apps::open(&bundle, &path);
    match &result {
        Ok(()) => log::info(
            "open.with_app",
            "已交给应用",
            &[("bundle", &bundle), ("path", &log::redact_path(&path))],
        ),
        Err(err) => log_err("open.with_app", err),
    }
    result
}

/// 「打开方式」的候选：能打开这个条目的应用，默认应用在前，图标是 32px PNG 的 data URL。
/// 每个候选应用都要离屏光栅化一次 32px 图标：同样挪出主线程。
#[tauri::command]
pub async fn open_apps(path: String) -> Vec<apps::OpenTarget> {
    tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        let targets = apps::for_path(&path);
        let default = targets
            .iter()
            .find(|target| target.default)
            .map(|target| target.bundle.as_str())
            .unwrap_or("");
        log::info(
            "apps.for_path",
            "候选",
            &[
                ("path", &log::redact_path(&path)),
                ("count", &targets.len().to_string()),
                ("default", default),
                ("ms", &started.elapsed().as_millis().to_string()),
            ],
        );
        targets
    })
    .await
    .unwrap_or_default()
}

/// 列表里的包（`.app` 等）要的系统图标：一次一批，全部离屏光栅化所以挪出主线程。
/// 取不到的条目 `icon` 是空串，前端退回主题图标。
#[tauri::command]
pub async fn bundle_icons(paths: Vec<String>, px: u32) -> Vec<apps::BundleIcon> {
    let px = px.clamp(16, 128);
    tauri::async_runtime::spawn_blocking(move || {
        let count = paths.len();
        let icons: Vec<apps::BundleIcon> = paths
            .into_iter()
            .take(apps::BUNDLE_ICON_BATCH)
            .map(|path| apps::BundleIcon {
                icon: apps::bundle_icon(&path, px),
                path,
            })
            .collect();
        let hit = icons.iter().filter(|icon| !icon.icon.is_empty()).count();
        log::info(
            "apps.bundle_icon",
            "批量取图标",
            &[
                ("count", &count.to_string()),
                ("hit", &hit.to_string()),
                ("px", &px.to_string()),
            ],
        );
        icons
    })
    .await
    .unwrap_or_default()
}

/// 系统应用选择面板：取消时返回 null。
#[tauri::command]
pub fn choose_app(app: AppHandle) -> Result<Option<apps::ExternalApp>, FsError> {
    let result = apps::choose(&app);
    match &result {
        Ok(Some(chosen)) => log::info("apps.choose", "已选", &[("bundle", &chosen.id)]),
        Ok(None) => log::info("apps.choose", "用户取消", &[]),
        Err(err) => log_err("apps.choose", err),
    }
    result
}

/// 编辑页插图：系统文件面板挑一个文件，取消时返回 null。
#[tauri::command]
pub fn pick_image(app: AppHandle) -> Result<Option<String>, FsError> {
    let result = apps::choose_image(&app);
    match &result {
        Ok(Some(path)) => log::info("image.pick", "已选", &[("path", &log::redact_path(path))]),
        Ok(None) => log::info("image.pick", "用户取消", &[]),
        Err(err) => log_err("image.pick", err),
    }
    result
}

/// 便签「存为文件」：系统目录面板挑一个文件夹，取消时返回 null。
#[tauri::command]
pub fn pick_directory(app: AppHandle, start: Option<String>) -> Result<Option<String>, FsError> {
    let result = apps::choose_directory(&app, start);
    match &result {
        Ok(Some(path)) => log::info("dir.pick", "已选", &[("path", &log::redact_path(path))]),
        Ok(None) => log::info("dir.pick", "用户取消", &[]),
        Err(err) => log_err("dir.pick", err),
    }
    result
}

/// 空格预览：调系统 Quick Look 面板，同一时刻只留一个，返回 qlmanage 的 pid。
#[tauri::command]
pub fn preview_file(
    app: State<'_, AppState>,
    handle: AppHandle,
    path: String,
) -> Result<u32, FsError> {
    if let Err(err) = require_existing(&path) {
        log_err("preview.show", &err);
        return Err(err);
    }
    let result = preview::show(&app, &handle, &path);
    match &result {
        Ok(_) => log::info("preview.show", "已打开", &[("path", &log::redact_path(&path))]),
        Err(err) => log_err("preview.show", err),
    }
    result
}

/// 当前预览面板的 qlmanage pid：面板已经关掉（Esc、退出）时返回 null。
#[tauri::command]
pub fn preview_pid(app: State<'_, AppState>) -> Option<u32> {
    *app.preview.lock().unwrap()
}

#[tauri::command]
pub fn preview_close(app: State<'_, AppState>) -> Result<(), FsError> {
    preview::close(&app);
    log::info("preview.close", "已关闭", &[]);
    Ok(())
}

/// 切运行时的 Dock 图标（三档渐变配色）。Finder 里显示的是安装包自带的 icns，这里改不到。
#[tauri::command]
pub fn set_app_icon(app: AppHandle, palette: String) -> Result<(), FsError> {
    let palette_name = palette.clone();
    app.run_on_main_thread(move || {
        appicon::set_icon(&palette_name);
        log::info("appicon.set", "切换图标", &[("palette", &palette_name)]);
    })
    .map_err(|err| FsError::invalid(t("设置应用图标失败：{err}", &[("err", &err.to_string())])))
}

/// 前端把没存的正文补存完了，正式退出（第二次退出请求在 `main.rs` 里直接放行）。
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    log::info("app.exit", "前端补存完，退出", &[]);
    app.exit(0);
}

/// 原子写一份 JSON：走 `fsio::write_atomic`（同目录临时文件 + rename），半途崩了也不会留下半个文件。
fn write_json(file: &Path, value: &serde_json::Value) -> Result<(), FsError> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| FsError::from_io(&e, dir.to_str()))?;
    }
    let json = serde_json::to_vec_pretty(value)
        .map_err(|e| FsError::new(ErrorCode::Io, e.to_string(), file.to_str()))?;
    crate::core::fsio::write_atomic(file, &json)
}

/// 读回一份 JSON：首次启动或解析失败都返回 None；解析失败的原文件备份成 `.json.bak`。
fn read_json(file: &Path) -> Option<serde_json::Value> {
    let raw = std::fs::read(file).ok()?;
    match serde_json::from_slice::<serde_json::Value>(&raw) {
        Ok(value) => Some(value),
        Err(err) => {
            log::warn(
                "state.load",
                "解析失败，已备份为 .json.bak",
                &[("file", &log::redact_path(&file.to_string_lossy())), ("err", &err.to_string())],
            );
            let _ = std::fs::rename(file, file.with_extension("json.bak"));
            None
        }
    }
}

/// 写一份状态文件并记日志；失败只记错误码。
fn save_doc(tag: &str, file: &Path, value: &serde_json::Value) -> Result<(), FsError> {
    let result = write_json(file, value);
    match &result {
        Ok(()) => log::info(tag, "已写回", &[]),
        Err(err) => log_err(tag, err),
    }
    result
}

#[tauri::command]
pub fn save_state(app: State<'_, AppState>, state: serde_json::Value) -> Result<(), FsError> {
    save_doc("state.save", &app.state_file(), &state)
}

#[tauri::command]
pub fn load_state(app: State<'_, AppState>) -> Option<serde_json::Value> {
    read_json(&app.state_file())
}

/// 布局单独一份：设置是用户改的，布局是操作留下的，重置设置不该把它一起清掉。
#[tauri::command]
pub fn save_workspaces(app: State<'_, AppState>, data: serde_json::Value) -> Result<(), FsError> {
    save_doc("workspaces.save", &app.workspaces_file(), &data)
}

#[tauri::command]
pub fn load_workspaces(app: State<'_, AppState>) -> Option<serde_json::Value> {
    read_json(&app.workspaces_file())
}

/// 记忆目录单独一份：它自动累积、也可随时丢弃，不该跟设置绑在一起。
#[tauri::command]
pub fn save_visited(app: State<'_, AppState>, data: serde_json::Value) -> Result<(), FsError> {
    save_doc("visited.save", &app.visited_file(), &data)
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
    let result = backup_file(&file);
    match &result {
        Ok(()) => log::info("state.backup", "已备份", &[("target", &target)]),
        Err(err) => log_err("state.backup", err),
    }
    result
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
    let bytes = contents.len();
    let result = crate::core::fsio::write_atomic(target, contents.as_bytes());
    match &result {
        Ok(()) => log::info("text.write", "已导出", &[("bytes", &bytes.to_string())]),
        Err(err) => log_err("text.write", err),
    }
    result
}

/// 编辑面板：读入文本，同时带回换行与 BOM 的形状，写回时据此还原。
#[tauri::command]
pub fn read_text(path: String) -> Result<text::TextFile, FsError> {
    pathutil::validate_path(&path)?;
    let result = text::read(Path::new(&path));
    match &result {
        Ok(file) => log::info(
            "text.read",
            "读入",
            &[("bytes", &file.size.to_string()), ("eol", &file.eol)],
        ),
        Err(err) => log_err("text.read", err),
    }
    result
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
    let result = text::save(Path::new(&path), &text, &eol, bom, expect_mtime_ms);
    match &result {
        Ok(_) => log::info(
            "text.save",
            "已写回",
            &[("chars", &text.chars().count().to_string()), ("eol", &eol)],
        ),
        Err(err) => log_err("text.save", err),
    }
    result
}

/// 编辑页的崩溃草稿：正文改动时（前端已防抖）落到数据目录的 `drafts/` 下。
/// 写失败只可能是数据目录不可写，草稿丢了不影响正常保存，所以错误直接回给前端由它忽略。
#[tauri::command]
pub fn draft_write(app: State<'_, AppState>, path: String, text: String) -> Result<(), FsError> {
    pathutil::validate_path(&path)?;
    let result = draft::write(&app.drafts_dir(), &path, &text);
    match &result {
        Ok(()) => log::info(
            "draft.write",
            "草稿已落盘",
            &[("chars", &text.chars().count().to_string())],
        ),
        Err(err) => log_err("draft.write", err),
    }
    result
}

/// 打开文件时问一次：`None` 就是没有草稿，不该打断打开流程。
#[tauri::command]
pub fn draft_read(app: State<'_, AppState>, path: String) -> Result<Option<draft::Draft>, FsError> {
    pathutil::validate_path(&path)?;
    let draft = draft::read(&app.drafts_dir(), &path);
    if draft.is_some() {
        log::info("draft.read", "有草稿", &[]);
    }
    Ok(draft)
}

#[tauri::command]
pub fn draft_clear(app: State<'_, AppState>, path: String) -> Result<(), FsError> {
    pathutil::validate_path(&path)?;
    log::info("draft.clear", "清草稿", &[]);
    draft::clear(&app.drafts_dir(), &path)
}

/// 便签：读回上次那张纸。没有 / 读坏都当空纸（null），不打断打开。
/// 启动与每次打开便签都会走这里，成功不出声；只有「到这一步却读不出来」值得记一笔。
#[tauri::command]
pub fn scratch_read(app: State<'_, AppState>) -> Result<Option<scratch::Scratch>, FsError> {
    let file = app.scratch_file();
    let paper = scratch::read(&file);
    if paper.is_none() && file.exists() {
        log::warn("scratch.read", "便签存档读不出来，按空纸打开", &[]);
    }
    Ok(paper)
}

/// 便签：自动保存正文与类型。超过上限返回 tooLarge，由前端在状态区说清楚。
///
/// 只记失败：这张纸每 800ms 就写一次，成功那一路写日志会把诊断日志刷成便签流水。
#[tauri::command]
pub fn scratch_write(app: State<'_, AppState>, text: String, kind: String) -> Result<(), FsError> {
    let result = scratch::write(&app.scratch_file(), &text, &kind);
    if let Err(err) = &result {
        log_err("scratch.write", err);
    }
    result
}

/// Hosts 工具箱：读回分组存档。没有 / 读坏都回 null，前端装一份默认分组；
/// 读坏的那份先挪成 `.json.bak`，不让接着的默认写回把用户分组整个盖掉。
#[tauri::command]
pub fn hosts_read(app: State<'_, AppState>) -> Result<Option<hosts::HostsStore>, FsError> {
    let file = app.hosts_file();
    let store = hosts::read_store(&file);
    if store.is_none() && file.exists() {
        let backup = file.with_extension("json.bak");
        let _ = std::fs::rename(&file, &backup);
        log::warn("hosts.read", "Hosts 分组存档读不出来，已备份为 .bak", &[]);
    }
    Ok(store)
}

/// Hosts 工具箱：保存分组定义与上一次应用的块。写失败只记日志，前端会 toast。
#[tauri::command]
pub fn hosts_write(app: State<'_, AppState>, store: hosts::HostsStore) -> Result<(), FsError> {
    let result = hosts::write_store(&app.hosts_file(), &store);
    if let Err(err) = &result {
        log_err("hosts.write", err);
    }
    result
}

/// 读 `/etc/hosts`：管理块内部、块外内容与 mtime。只读，不需要授权。
#[tauri::command]
pub fn hosts_status() -> Result<hosts::HostsStatus, FsError> {
    let result = hosts::status(Path::new(hosts::HOSTS_PATH));
    if let Err(err) = &result {
        log_err("hosts.status", err);
    }
    result
}

/// 把启用分组写进 `/etc/hosts` 的 Bay 管理块；一次系统授权，块外原样保留。
///
/// 这段会在 `osascript` 里等管理员密码，慢且不可预知，所以放到阻塞线程上跑：
/// 同步命令会占住主线程，授权框弹出来的时候整个窗口都不刷新。
#[tauri::command]
pub async fn hosts_apply(
    app: State<'_, AppState>,
    groups: Vec<hosts::ApplyGroup>,
    flush_dns: bool,
) -> Result<hosts::ApplyResult, FsError> {
    let backup_dir = app.hosts_backup_dir();
    let temp_dir = app.data_dir();
    let result = tauri::async_runtime::spawn_blocking(move || {
        hosts::apply(Path::new(hosts::HOSTS_PATH), &groups, flush_dns, &backup_dir, &temp_dir)
    })
    .await
    .unwrap_or_else(|err| {
        Err(FsError::new(
            ErrorCode::Io,
            t("写入 /etc/hosts 失败：{detail}", &[("detail", &err.to_string())]),
            Some(hosts::HOSTS_PATH),
        ))
    });
    match &result {
        Ok(applied) => log::info(
            "hosts.apply",
            "已写入 /etc/hosts",
            &[("bytes", &applied.block.len().to_string())],
        ),
        Err(err) => log_err("hosts.apply", err),
    }
    result
}

/// Shell 工具箱：扫描三个 shell 的启动文件。只读，不执行任何配置。
#[tauri::command]
pub fn shell_scan(app: State<'_, AppState>) -> Result<shell::ShellScan, FsError> {
    let result = Ok(shell::scan(Path::new(&app.home), &shell::default_shell()));
    if let Ok(scan) = &result {
        log::info(
            "shell.scan",
            "已读取 Shell 配置",
            &[("shells", &scan.shells.len().to_string())],
        );
    }
    result
}

/// Shell 工具箱：保存一份文件的整份文本。快照、语法检查、原子写、健康探针都在 Rust 里完成。
#[tauri::command]
pub fn shell_apply(
    app: State<'_, AppState>,
    shell: String,
    file: String,
    expected_hash: String,
    text: String,
) -> Result<shell::ApplyOutcome, FsError> {
    let request = shell::ApplyRequest { shell, file, expected_hash, text };
    let result = shell::apply(
        Path::new(&app.home),
        &app.shell_history_dir(),
        &request,
        &shell::default_shell(),
    );
    match &result {
        Ok(outcome) => log::info(
            "shell.apply",
            "已保存 Shell 文件",
            &[("probe_ms", &outcome.probe_ms.to_string())],
        ),
        Err(err) => log_err("shell.apply", err),
    }
    result
}

/// Shell 工具箱：诊断。会真的起一次用户 shell，只在用户点开诊断时调用。
#[tauri::command]
pub fn shell_diag(app: State<'_, AppState>, shell: String) -> Result<shell::ShellDiag, FsError> {
    let result = shell::diagnose(Path::new(&app.home), &shell);
    if let Err(err) = &result {
        log_err("shell.diag", err);
    }
    result
}

/// Shell 工具箱：某个 shell 的历史版本。
#[tauri::command]
pub fn shell_history(app: State<'_, AppState>, shell: String) -> Vec<shell::Revision> {
    shell::history_list(&app.shell_history_dir(), &shell)
}

/// Shell 工具箱：把某个历史版本标为基线 / 取消基线。
#[tauri::command]
pub fn shell_history_pin(app: State<'_, AppState>, id: String, pinned: bool) -> Result<(), FsError> {
    let result = shell::history_pin(&app.shell_history_dir(), &id, pinned);
    if let Err(err) = &result {
        log_err("shell.history.pin", err);
    }
    result
}

/// Shell 工具箱：恢复历史版本，恢复单位是整份文件。
#[tauri::command]
pub fn shell_restore(
    app: State<'_, AppState>,
    shell: String,
    revision_id: String,
    expected_hash: String,
) -> Result<shell::ApplyOutcome, FsError> {
    let result = shell::restore(
        Path::new(&app.home),
        &app.shell_history_dir(),
        &shell,
        &revision_id,
        &expected_hash,
        &shell::default_shell(),
    );
    match &result {
        Ok(outcome) => log::info(
            "shell.restore",
            "已恢复 Shell 历史版本",
            &[("probe_ms", &outcome.probe_ms.to_string())],
        ),
        Err(err) => log_err("shell.restore", err),
    }
    result
}

/// 编辑页里的图片：本地图片文件 → data URL。只读、只认图片扩展名、单张 8 MiB 上限。
#[tauri::command]
pub fn image_data(path: String) -> Result<image::ImageData, FsError> {
    pathutil::validate_path(&path)?;
    let result = image::read_data_url(Path::new(&path));
    match &result {
        Ok(data) => log::info("image.read", "读入", &[("bytes", &data.bytes.to_string())]),
        Err(err) => log_err("image.read", err),
    }
    result
}

/// 编辑页贴图：把剪贴板里的图片写进 `<md 所在目录>/.<文件名>/`，返回相对 md 的路径。
/// 字节只在这一条路上从 WebView 过来（base64），目录名与文件名都由这里定，前端拼不了任意路径。
#[tauri::command]
pub fn save_pasted_image(path: String, data: String, ext: String) -> Result<String, FsError> {
    pathutil::validate_path(&path)?;
    let bytes = base64::decode(&data)
        .ok_or_else(|| FsError::invalid(t("剪贴板图片的数据不是合法的 base64", &[])))?;
    let result = image::save_pasted(Path::new(&path), &ext, &bytes);
    match &result {
        Ok(relative) => log::info(
            "image.paste_save",
            "已写入",
            &[("bytes", &bytes.len().to_string()), ("ext", &ext), ("as", &log::redact_path(relative))],
        ),
        Err(err) => log_err("image.paste_save", err),
    }
    result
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
    let mut removed = 0;
    for target in [file.clone(), file.with_extension("json.bak")] {
        match std::fs::remove_file(&target) {
            Ok(()) => removed += 1,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => {
                let error = FsError::from_io(&err, target.to_str());
                log_err("state.reset", &error);
                return Err(error);
            }
        }
    }
    log::info("state.reset", "已重置设置", &[("removed", &removed.to_string())]);
    Ok(())
}

/* ---------- 废纸篓 ---------- */

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteReport {
    pub deleted: Vec<String>,
    /// 不在废纸篓里、因此被拒的那些（界面永远不该传进来）。
    pub rejected: Vec<String>,
}

/// 永久删除：只认废纸篓里的路径，`remove_path` 直接删，不进系统废纸篓、不可撤销。
#[tauri::command]
pub fn fs_delete(state: State<'_, AppState>, paths: Vec<String>) -> DeleteReport {
    let mut report = DeleteReport {
        deleted: Vec::new(),
        rejected: Vec::new(),
    };
    for path in paths {
        if let Err(err) = pathutil::validate_path(&path).and_then(|()| trash::ensure_in_trash(&state.home, &path)) {
            log_err("trash.delete.reject", &err);
            report.rejected.push(path);
            continue;
        }
        match ops::remove_path(Path::new(&path)) {
            Ok(()) => report.deleted.push(path),
            Err(err) => {
                log_err("trash.delete", &err);
                report.rejected.push(path);
            }
        }
    }
    log::info(
        "trash.delete",
        "已永久删除",
        &[("count", &report.deleted.len().to_string()), ("rejected", &report.rejected.len().to_string())],
    );
    report
}

/// 还原：把选中的条目搬回 `.DS_Store` 记下的原目录。
/// 同名冲突时 `onConflict` 是前端问过用户的结果；没有时那一条按「跳过」处理并报回来。
#[tauri::command]
pub fn fs_restore(
    state: State<'_, AppState>,
    paths: Vec<String>,
    on_conflict: Option<ConflictDecision>,
) -> trash::RestoreReport {
    let mode = match on_conflict {
        Some(ConflictDecision::Skip) => Some(trash::ConflictPolicy::Skip),
        Some(ConflictDecision::Replace) => Some(trash::ConflictPolicy::Replace),
        Some(ConflictDecision::Rename) => Some(trash::ConflictPolicy::Rename),
        None => None,
    };
    let mut report = trash::RestoreReport {
        restored: Vec::new(),
        skipped: Vec::new(),
    };
    for path in paths {
        if let Err(err) = pathutil::validate_path(&path).and_then(|()| trash::ensure_in_trash(&state.home, &path)) {
            log_err("trash.restore.reject", &err);
            report.skipped.push(path);
            continue;
        }
        match trash::restore_one(&path, mode) {
            Ok(done) => {
                report.restored.extend(done.restored);
                report.skipped.extend(done.skipped);
            }
            Err(err) => {
                // 原位置没记下、原卷不在这些是「这一条还原不了」，不打断其余几条。
                log_err("trash.restore", &err);
                report.skipped.push(path);
            }
        }
    }
    log::info(
        "trash.restore",
        "已还原",
        &[("count", &report.restored.len().to_string()), ("skipped", &report.skipped.len().to_string())],
    );
    report
}

/// 废纸篓页的清单：条目 + 各自的原路径。
#[tauri::command]
pub async fn trash_list(state: State<'_, AppState>) -> Result<Vec<trash::TrashItem>, FsError> {
    let home = state.home.clone();
    tauri::async_runtime::spawn_blocking(move || trash::list(&home))
        .await
        .unwrap_or_else(|err| {
            Err(FsError::new(
                ErrorCode::Io,
                t("读取废纸篓失败：{err}", &[("err", &err.to_string())]),
                None,
            ))
        })
}

/// 自动清理的两项偏好：前端改了设置就写进 `state.json`，并让清理线程立刻按新值跑一次。
#[tauri::command]
pub fn save_trash_pref(
    app: AppHandle,
    state: State<'_, AppState>,
    auto_clean: bool,
    keep_days: u32,
) -> Result<(), FsError> {
    let file = state.state_file();
    let mut doc = match read_json(&file) {
        Some(serde_json::Value::Object(map)) => map,
        _ => serde_json::Map::new(),
    };
    doc.insert("autoCleanTrash".into(), serde_json::Value::Bool(auto_clean));
    doc.insert("trashKeepDays".into(), serde_json::Value::from(keep_days.clamp(1, 365)));
    save_doc("trash.pref", &file, &serde_json::Value::Object(doc))?;
    crate::app::sweep::nudge(&app);
    Ok(())
}

/// 前往输入框的即时校验。
#[tauri::command]
pub fn is_dir(path: String) -> bool {
    pathutil::validate_path(&path).is_ok() && Path::new(&path).is_dir()
}

/// 路径上有没有东西（不论文件还是目录）：便签「存为文件」预填名字时查一次撞名。
#[tauri::command]
pub fn path_exists(path: String) -> bool {
    pathutil::validate_path(&path).is_ok() && Path::new(&path).exists()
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

/// 系统现在用哪个应用处理「文件夹」与「在访达中显示」。设置页据此说「已生效 / 待重启」。
#[tauri::command]
pub fn folder_handler(app: AppHandle) -> FolderHandler {
    let bundle = crate::platform::finder::folder_default().unwrap_or_default();
    let viewer = crate::platform::finder::file_viewer().unwrap_or_default();
    let id = app.config().identifier.clone();
    let is_bay = bundle == id && viewer == id;
    FolderHandler { bundle, is_bay }
}

/// 把「文件夹」的默认应用与「在访达中显示」的接收应用切成 Bay（`replace`）或访达。
#[tauri::command]
pub fn set_folder_handler(app: AppHandle, replace: bool) -> Result<(), FsError> {
    let bundle = if replace {
        app.config().identifier.clone()
    } else {
        crate::platform::finder::FINDER.to_string()
    };
    let result = crate::platform::finder::set_folder_default(&bundle)
        .and_then(|()| crate::platform::finder::set_file_viewer(&bundle));
    match &result {
        Ok(()) => log::info("folder_handler.set", "已写入", &[("bundle", &bundle), ("replace", if replace { "1" } else { "0" })]),
        Err(err) => log_err("folder_handler.set", err),
    }
    result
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
    log::info(
        "clipboard.write",
        "已写",
        &[
            ("count", &snapshot_paths.len().to_string()),
            ("change", &change_count.to_string()),
        ],
    );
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
    if !paths.is_empty() {
        log::info(
            "clipboard.read",
            "有文件",
            &[
                ("count", &paths.len().to_string()),
                ("change", &change_count.to_string()),
            ],
        );
    }
    Ok(ClipboardSnapshot {
        change_count,
        paths,
    })
}
