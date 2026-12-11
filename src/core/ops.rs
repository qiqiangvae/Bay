use crate::core::error::{ErrorCode, FsError};
use crate::i18n::t;
use serde::{Deserialize, Serialize};
use std::fs;
use std::os::macos::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ConflictPolicy {
    Ask,
    Replace,
    Skip,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ConflictDecision {
    Skip,
    Replace,
    Rename,
}

impl ConflictDecision {
    fn to_code(self) -> u8 {
        match self {
            Self::Skip => 1,
            Self::Replace => 2,
            Self::Rename => 3,
        }
    }
    fn from_code(code: u8) -> Option<Self> {
        match code {
            1 => Some(Self::Skip),
            2 => Some(Self::Replace),
            3 => Some(Self::Rename),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum OpRequest {
    #[serde(rename_all = "camelCase")]
    Copy {
        sources: Vec<String>,
        dest_dir: String,
        policy: ConflictPolicy,
    },
    #[serde(rename_all = "camelCase")]
    Move {
        sources: Vec<String>,
        dest_dir: String,
        policy: ConflictPolicy,
    },
    #[serde(rename_all = "camelCase")]
    Rename { path: String, new_name: String },
    #[serde(rename_all = "camelCase")]
    Mkdir { dir: String, name: String },
    #[serde(rename_all = "camelCase")]
    MakeFile { dir: String, name: String },
    #[serde(rename_all = "camelCase")]
    Trash { paths: Vec<String> },
    #[serde(rename_all = "camelCase")]
    Compress { sources: Vec<String>, dest_dir: String },
    #[serde(rename_all = "camelCase")]
    Extract { archive: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ProgressPhase {
    Scan,
    Run,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpProgress {
    pub op_id: String,
    pub phase: ProgressPhase,
    pub done: u64,
    pub total: u64,
    pub current: Option<String>,
    /// 本次操作正在创建的那一个落点（压缩包 / 解压目录）。前端据此在列表里给那一行打「进行中」：
    /// 落点是后端起的名字（唯一名、剥目录之后的名字），前端猜不出来。复制移动不填。
    pub target: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpConflict {
    pub op_id: String,
    pub source: String,
    pub dest: String,
    pub is_dir: bool,
}

#[derive(Debug, Clone)]
pub enum OpEvent {
    Progress(OpProgress),
    Conflict(OpConflict),
}

/// 冲突决策通道：op 线程阻塞等 UI 回话，取消时立即唤醒。
enum GateReply {
    Decision(ConflictDecision),
    Cancelled,
}

pub struct ConflictGate {
    tx: Sender<GateReply>,
    rx: Mutex<Receiver<GateReply>>,
    waiting: AtomicBool,
    apply_all: AtomicU8,
}

impl ConflictGate {
    pub fn new() -> Arc<Self> {
        let (tx, rx) = std::sync::mpsc::channel();
        Arc::new(Self {
            tx,
            rx: Mutex::new(rx),
            waiting: AtomicBool::new(false),
            apply_all: AtomicU8::new(0),
        })
    }

    pub fn apply_all(&self) -> Option<ConflictDecision> {
        ConflictDecision::from_code(self.apply_all.load(Ordering::Acquire))
    }

    /// 来自 UI 的回答；没有在等答案时返回 false。
    pub fn resolve(&self, decision: ConflictDecision, apply_to_all: bool) -> bool {
        if apply_to_all {
            self.apply_all.store(decision.to_code(), Ordering::Release);
        }
        if !self.waiting.load(Ordering::Acquire) {
            return false;
        }
        self.tx.send(GateReply::Decision(decision)).is_ok()
    }

    pub fn cancel(&self) {
        if self.waiting.load(Ordering::Acquire) {
            let _ = self.tx.send(GateReply::Cancelled);
        }
    }

    fn wait(&self, cancel: &AtomicBool) -> Result<ConflictDecision, FsError> {
        self.waiting.store(true, Ordering::Release);
        let result = loop {
            if cancel.load(Ordering::Acquire) {
                break Err(FsError::cancelled());
            }
            match self
                .rx
                .lock()
                .unwrap()
                .recv_timeout(Duration::from_millis(100))
            {
                Ok(GateReply::Decision(d)) => break Ok(d),
                Ok(GateReply::Cancelled) => break Err(FsError::cancelled()),
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => break Err(FsError::cancelled()),
            }
        };
        self.waiting.store(false, Ordering::Release);
        result
    }
}

pub struct OpCtx {
    pub op_id: String,
    pub cancel: Arc<AtomicBool>,
    pub gate: Arc<ConflictGate>,
    pub sink: Arc<dyn Fn(OpEvent) + Send + Sync>,
}

impl OpCtx {
    pub(crate) fn emit(&self, event: OpEvent) {
        (self.sink)(event);
    }
}

struct Runner<'a> {
    ctx: &'a OpCtx,
    policy: ConflictPolicy,
    total: u64,
    done: u64,
    last_emit: Instant,
    current: Option<String>,
    created: Vec<String>,
    /// 每个落点目录已占用的名字（`cmp_key` 过的比较键），一次操作里只读一遍目录。
    /// 只缓存问过的目录；之后的落盘跟着 `remember` 登记，同一批里重名的源才不会撞到同一处。
    taken: std::collections::HashMap<PathBuf, std::collections::HashSet<String>>,
}

impl<'a> Runner<'a> {
    fn new(ctx: &'a OpCtx, policy: ConflictPolicy) -> Self {
        Self {
            ctx,
            policy,
            total: 0,
            done: 0,
            last_emit: Instant::now(),
            current: None,
            created: Vec::new(),
            taken: std::collections::HashMap::new(),
        }
    }

    fn cancelled(&self) -> bool {
        self.ctx.cancel.load(Ordering::Acquire)
    }

    fn check_cancel(&self) -> Result<(), FsError> {
        if self.cancelled() {
            Err(FsError::cancelled())
        } else {
            Ok(())
        }
    }

    fn progress(&mut self, phase: ProgressPhase) {
        if phase == ProgressPhase::Run
            && self.last_emit.elapsed() < Duration::from_millis(100)
            && self.done < self.total
        {
            return;
        }
        self.last_emit = Instant::now();
        self.ctx.emit(OpEvent::Progress(OpProgress {
            op_id: self.ctx.op_id.clone(),
            phase,
            done: self.done,
            total: self.total,
            current: self.current.clone(),
            target: None,
        }));
    }

    fn short_name(path: &Path) -> String {
        path.file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| path.to_string_lossy().to_string())
    }

    fn resolve_conflict(
        &mut self,
        src: &Path,
        dst: &Path,
        is_dir: bool,
    ) -> Result<ConflictDecision, FsError> {
        if let Some(decision) = self.ctx.gate.apply_all() {
            return Ok(decision);
        }
        match self.policy {
            ConflictPolicy::Replace => return Ok(ConflictDecision::Replace),
            ConflictPolicy::Skip => return Ok(ConflictDecision::Skip),
            ConflictPolicy::Ask => {}
        }
        self.ctx.emit(OpEvent::Conflict(OpConflict {
            op_id: self.ctx.op_id.clone(),
            source: src.to_string_lossy().to_string(),
            dest: dst.to_string_lossy().to_string(),
            is_dir,
        }));
        self.ctx.gate.wait(&self.ctx.cancel)
    }

    /// 目标已被占用且用户选择「自动命名」时，生成同名 2/3… 的新路径。
    fn unique_target(&mut self, dst: &Path) -> PathBuf {
        let parent = dst.parent().unwrap_or(Path::new("/")).to_path_buf();
        let name = dst
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let taken = self.taken_names(&parent);
        let chosen = crate::core::pathutil::unique_name_in(taken, &name);
        taken.insert(crate::core::pathutil::cmp_key(&chosen));
        parent.join(chosen)
    }

    /// 这个落点目录里已占用的比较键；第一次问的时候读一遍目录，之后整次操作共用这一份。
    fn taken_names(&mut self, parent: &Path) -> &mut std::collections::HashSet<String> {
        self.taken.entry(parent.to_path_buf()).or_insert_with(|| {
            fs::read_dir(parent)
                .map(|rd| {
                    rd.flatten()
                        .filter_map(|entry| entry.file_name().to_str().map(crate::core::pathutil::cmp_key))
                        .collect()
                })
                .unwrap_or_default()
        })
    }

    /// 记下刚落到 `path` 的条目。只登记问过的目录：没问过的目录没有缓存可言，
    /// 真冲突时那一次 `read_dir` 看到的就是此刻磁盘上的真相。
    fn remember(&mut self, path: &Path) {
        let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
            return;
        };
        if let Some(taken) = self.taken.get_mut(parent) {
            taken.insert(crate::core::pathutil::cmp_key(&name.to_string_lossy()));
        }
    }

    fn scan(&mut self, path: &Path) -> Result<(), FsError> {
        self.check_cancel()?;
        // 整棵树扫一遍只为算出总字节数：大目录树这里可能几十万次 stat，进度条别停在 0。
        // 每棵树一条事件会把 IPC 灌满，这里自己按 100ms 节流（收尾那条由 `transfer` 补）。
        if self.last_emit.elapsed() >= Duration::from_millis(100) {
            self.progress(ProgressPhase::Scan);
        }
        let meta = fs::symlink_metadata(path).map_err(|e| FsError::from_io(&e, path.to_str()))?;
        if meta.is_dir() {
            self.total += 1;
            for entry in fs::read_dir(path).map_err(|e| FsError::from_io(&e, path.to_str()))? {
                let Ok(entry) = entry else { continue };
                self.scan(&entry.path())?;
            }
        } else {
            self.total += meta.len().max(1);
        }
        Ok(())
    }

    fn copy_file(&mut self, src: &Path, dst: &Path, meta: &fs::Metadata) -> Result<(), FsError> {
        self.check_cancel()?;
        self.current = Some(Self::short_name(src));
        let c_src = std::ffi::CString::new(src.to_string_lossy().as_bytes())
            .map_err(|_| FsError::invalid(t("路径包含非法字符", &[])))?;
        let c_dst = std::ffi::CString::new(dst.to_string_lossy().as_bytes())
            .map_err(|_| FsError::invalid(t("路径包含非法字符", &[])))?;
        // 同卷 APFS 走 clonefile：零拷贝，xattr/权限/时间戳全部保留。
        let cloned = unsafe { libc::clonefile(c_src.as_ptr(), c_dst.as_ptr(), 0) } == 0;
        if cloned {
            self.done += meta.len();
            self.progress(ProgressPhase::Run);
            return Ok(());
        }
        // 小文件直接交给 fs::copy（内部走 copyfile，元数据完整），大文件分块以便报进度。
        if meta.len() <= 32 * 1024 * 1024 {
            fs::copy(src, dst).map_err(|e| FsError::from_io(&e, src.to_str()))?;
            self.done += meta.len();
            self.progress(ProgressPhase::Run);
            return Ok(());
        }
        // 取消标志先取出来：分块循环里要自己看，不能只靠进来之前那一次检查。
        let cancel = Arc::clone(&self.ctx.cancel);
        copy_chunked(src, dst, meta, &cancel, &mut |bytes| {
            self.done += bytes;
            self.progress(ProgressPhase::Run);
        })
    }

    fn copy_tree(&mut self, src: &Path, dst: &Path) -> Result<(), FsError> {
        self.check_cancel()?;
        let meta = fs::symlink_metadata(src).map_err(|e| FsError::from_io(&e, src.to_str()))?;
        let is_dir = meta.is_dir();
        let mut target = dst.to_path_buf();

        // target 的 stat 只打一次：下面既要知道「在不在」也要知道「是不是目录」。
        if let Ok(target_meta) = fs::symlink_metadata(&target) {
            if same_path(src, &target) {
                // 在同目录里粘贴同一个条目：只能「保留两者」。「替换」会先删掉源再复制，等于删文件。
                target = self.unique_target(&target);
            } else if is_dir && target_meta.is_dir() && !target_meta.file_type().is_symlink() {
                // 目录与目录：递归合并，冲突留到具体文件再问。目标是符号链接时不算目录，
                // 否则复制会写进链接指向的地方（见 `move_tree` 同一处判断）。
            } else {
                match self.resolve_conflict(src, &target, is_dir)? {
                    ConflictDecision::Skip => return Ok(()),
                    ConflictDecision::Replace => {
                        remove_path(&target)?;
                    }
                    ConflictDecision::Rename => {
                        target = self.unique_target(&target);
                    }
                }
            }
        }
        self.remember(&target);

        if meta.file_type().is_symlink() {
            let link = fs::read_link(src).map_err(|e| FsError::from_io(&e, src.to_str()))?;
            std::os::unix::fs::symlink(&link, &target)
                .map_err(|e| FsError::from_io(&e, target.to_str()))?;
            self.created.push(target.to_string_lossy().to_string());
            self.done += 1;
            self.progress(ProgressPhase::Run);
            return Ok(());
        }

        if is_dir {
            if !target.exists() {
                fs::create_dir(&target).map_err(|e| FsError::from_io(&e, target.to_str()))?;
                let _ = fs::set_permissions(&target, meta.permissions());
                self.created.push(target.to_string_lossy().to_string());
            }
            let entries = fs::read_dir(src).map_err(|e| FsError::from_io(&e, src.to_str()))?;
            for entry in entries {
                self.check_cancel()?;
                let Ok(entry) = entry else { continue };
                let child_src = entry.path();
                let Some(child_name) = child_src.file_name() else {
                    continue;
                };
                let child_dst = target.join(child_name);
                self.copy_tree(&child_src, &child_dst)?;
            }
            self.done += 1;
            self.progress(ProgressPhase::Run);
            return Ok(());
        }

        self.copy_file(src, &target, &meta)?;
        let _ = fs::set_permissions(&target, meta.permissions());
        copy_times(&target, &meta);
        self.created.push(target.to_string_lossy().to_string());
        Ok(())
    }

    fn move_tree(&mut self, src: &Path, dst: &Path) -> Result<(), FsError> {
        self.check_cancel()?;
        let meta = fs::symlink_metadata(src).map_err(|e| FsError::from_io(&e, src.to_str()))?;
        let is_dir = meta.is_dir();
        let mut target = dst.to_path_buf();

        // 目标是不是一个先不动、留到最后由 rename 覆盖的条目（「替换」。源不是目录时才可能发生）。
        let mut replaced = false;
        if let Ok(target_meta) = fs::symlink_metadata(&target) {
            if same_path(src, &target) {
                // 搬到原地：什么都不用做（前端已拦同名目录的剪切粘贴）。
                return Ok(());
            }
            // 目录与目录：逐项合并（与 Finder 一致）。目标是个符号链接时不能合并——
            // 那会把源里的文件写进链接指向的地方，既不问用户也不进撤销——所以只认真正的目录。
            if is_dir && target_meta.is_dir() && !target_meta.file_type().is_symlink() {
                return self.merge_move(src, &target);
            }
            match self.resolve_conflict(src, &target, is_dir)? {
                ConflictDecision::Skip => return Ok(()),
                // 先不动它：跨卷时这一条可能删在复制之前，复制一失败两边都没了。
                // 直接交给 rename 覆盖（文件对文件是一步原子换位）；删的是目录时
                // rename 会报「目录不为空」，这里补一次删除。跨卷那条路由 copy_tree 换位前先删。
                ConflictDecision::Replace => replaced = true,
                ConflictDecision::Rename => target = self.unique_target(&target),
            }
        }
        self.remember(&target);

        match fs::rename(src, &target) {
            Ok(()) => {
                self.done += meta.len().max(1);
                self.created.push(target.to_string_lossy().to_string());
                self.progress(ProgressPhase::Run);
                Ok(())
            }
            // 替换一个非空目录 / 换成目录不是 rename 能做的：只有「替换」那一档会出现。
            Err(e) if replaced && e.raw_os_error() == Some(libc::ENOTEMPTY) => {
                remove_path(&target)?;
                fs::rename(src, &target)
                    .map_err(|e| FsError::from_io(&e, src.to_str()))?;
                self.done += meta.len().max(1);
                self.created.push(target.to_string_lossy().to_string());
                self.progress(ProgressPhase::Run);
                Ok(())
            }
            Err(e) if e.raw_os_error() == Some(libc::EXDEV) => {
                // 跨卷没有 rename 可用，只能「先复制、再删源」。复制这一步失败时源和目标都必须还在，
                // 所以落点先写进 staging，摘掉源的路径之后再换位，最后才删被替换掉的旧目标。
                let saved_total = self.total;
                let staging = self.staging_path(&target);
                let _ = remove_path(&staging);
                let copied = self.copy_tree(src, &staging);
                if let Err(error) = copied {
                    // copy_tree 已经把这个半成品登记进 created 了：撤销会把它删掉，我们这里的清理是兜底。
                    let _ = remove_path(&staging);
                    return Err(error);
                }
                if let Err(error) = fs::rename(&staging, &target) {
                    let _ = remove_path(&staging);
                    return Err(FsError::from_io(&error, target.to_str()));
                }
                remove_path(src)?;
                self.total = saved_total;
                Ok(())
            }
            Err(e) => Err(FsError::from_io(&e, src.to_str())),
        }
    }

    /// 跨卷移动的中间落点：和目标同一个目录，换位才是同卷原子 rename。
    fn staging_path(&self, target: &Path) -> PathBuf {
        let parent = target.parent().unwrap_or(Path::new("/"));
        let name = target
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default();
        parent.join(format!(".{name}.bay-moving-{}", self.ctx.op_id))
    }

    /// 目标目录已存在时的合并移动：把源里的每一条搬进目标，最后删掉空了的源目录。
    /// 被「跳过」的子项会留在源里，源目录删不掉——保持原样，别报错。
    fn merge_move(&mut self, src: &Path, target: &Path) -> Result<(), FsError> {
        let entries = fs::read_dir(src).map_err(|e| FsError::from_io(&e, src.to_str()))?;
        for entry in entries {
            self.check_cancel()?;
            let Ok(entry) = entry else { continue };
            let child_src = entry.path();
            let Some(name) = child_src.file_name() else {
                continue;
            };
            self.move_tree(&child_src, &target.join(name))?;
        }
        if fs::remove_dir(src).is_ok() {
            self.done += 1;
            self.progress(ProgressPhase::Run);
        }
        Ok(())
    }
}

/// 失败也要带出已经落盘的部分：取消与监听是 `IgnoreSelf`，不刷新就永远看不见这些半成品。
pub struct OpFailure {
    pub error: FsError,
    pub created: Vec<String>,
}

pub fn execute(request: OpRequest, ctx: &OpCtx) -> Result<Vec<String>, OpFailure> {
    let no_partial = |result: Result<Vec<String>, FsError>| {
        result.map_err(|error| OpFailure {
            error,
            created: Vec::new(),
        })
    };
    match request {
        OpRequest::Copy {
            sources,
            dest_dir,
            policy,
        } => transfer(sources, dest_dir, policy, ctx, false),
        OpRequest::Move {
            sources,
            dest_dir,
            policy,
        } => transfer(sources, dest_dir, policy, ctx, true),
        OpRequest::Rename { path, new_name } => no_partial(rename(&path, &new_name)),
        OpRequest::Mkdir { dir, name } => no_partial(mkdir(&dir, &name)),
        OpRequest::MakeFile { dir, name } => no_partial(make_file(&dir, &name)),
        OpRequest::Trash { paths } => trash(&paths, ctx),
        OpRequest::Compress { sources, dest_dir } => {
            no_partial(crate::core::archive::compress(&sources, &dest_dir, ctx))
        }
        OpRequest::Extract { archive } => no_partial(crate::core::archive::extract(&archive, ctx)),
    }
}

/// 同一条目：NFC + 大小写折叠之后路径相等。
fn same_path(a: &Path, b: &Path) -> bool {
    crate::core::pathutil::path_eq(&a.to_string_lossy(), &b.to_string_lossy())
}

/// 同一个文件：大小写不敏感卷上 `a.txt` 与 `A.txt` 指向同一 inode。
fn same_file(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (fs::symlink_metadata(a), fs::symlink_metadata(b)) {
        (Ok(ma), Ok(mb)) => ma.dev() == mb.dev() && ma.ino() == mb.ino(),
        _ => false,
    }
}

fn validate_sources(sources: &[String], dest_dir: &str) -> Result<(), FsError> {
    if sources.is_empty() {
        return Err(FsError::invalid(t("没有选中项目", &[])));
    }
    let dest_path = Path::new(dest_dir);
    if !dest_path.is_dir() {
        return Err(FsError::new(
            ErrorCode::NotADirectory,
            t("目标不是目录：{dest_dir}", &[("dest_dir", dest_dir)]),
            Some(dest_dir),
        ));
    }
    for src in sources {
        if !Path::new(src).exists() && fs::symlink_metadata(src).is_err() {
            return Err(FsError::new(
                ErrorCode::NotFound,
                t("源不存在：{src}", &[("src", src)]),
                Some(src),
            ));
        }
        let is_folder_ancestor = crate::core::pathutil::is_within(dest_dir, src)
            || crate::core::pathutil::path_eq(dest_dir, src);
        if is_folder_ancestor {
            return Err(FsError::invalid(t("不能把项目移动到它自己内部", &[])));
        }
    }
    Ok(())
}

fn transfer(
    sources: Vec<String>,
    dest_dir: String,
    policy: ConflictPolicy,
    ctx: &OpCtx,
    moving: bool,
) -> Result<Vec<String>, OpFailure> {
    let fail = |error: FsError, created: Vec<String>| OpFailure { error, created };
    validate_sources(&sources, &dest_dir).map_err(|error| fail(error, Vec::new()))?;
    let mut runner = Runner::new(ctx, policy);
    for src in &sources {
        runner
            .scan(Path::new(src))
            .map_err(|error| fail(error, Vec::new()))?;
    }
    runner.progress(ProgressPhase::Scan);
    crate::core::log::info(
        "op.phase",
        "扫描完成，开始执行",
        &[("total", &runner.total.to_string()), ("op", if moving { "move" } else { "copy" })],
    );

    let dest_root = Path::new(&dest_dir);
    for src in &sources {
        let src_path = Path::new(src);
        let Some(name) = src_path.file_name() else {
            continue;
        };
        let dst = dest_root.join(name);
        let step = if moving {
            runner.move_tree(src_path, &dst)
        } else {
            runner.copy_tree(src_path, &dst)
        };
        if let Err(error) = step {
            return Err(OpFailure {
                error,
                created: runner.created,
            });
        }
    }
    runner.progress(ProgressPhase::Run);
    Ok(runner.created)
}

fn rename(path: &str, new_name: &str) -> Result<Vec<String>, FsError> {
    crate::core::pathutil::validate_name(new_name)?;
    let src = Path::new(path);
    let old_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| FsError::invalid(t("路径缺少文件名", &[])))?;
    if old_name == new_name {
        return Ok(Vec::new());
    }
    let parent = src.parent().unwrap_or(Path::new("/"));
    let target = parent.join(new_name);
    let case_only =
        crate::core::pathutil::cmp_key(old_name) == crate::core::pathutil::cmp_key(new_name);

    if case_only {
        // 大小写不敏感卷上，目标名指向的就是它自己；大小写敏感卷上可能是另一个文件，别覆盖它。
        if fs::symlink_metadata(&target).is_ok() && !same_file(src, &target) {
            return Err(FsError::new(
                ErrorCode::Busy,
                t("「{name}」已存在", &[("name", new_name)]),
                target.to_str(),
            ));
        }
        // 大小写不敏感卷：先挪到临时名再改回目标名。
        let tmp = parent.join(format!(".bay-rename-{}", std::process::id()));
        fs::rename(src, &tmp).map_err(|e| FsError::from_io(&e, Some(path)))?;
        if let Err(e) = fs::rename(&tmp, &target) {
            let _ = fs::rename(&tmp, src);
            return Err(FsError::from_io(&e, target.to_str()));
        }
    } else {
        if fs::symlink_metadata(&target).is_ok() {
            return Err(FsError::new(
                ErrorCode::Busy,
                t("「{name}」已存在", &[("name", new_name)]),
                target.to_str(),
            ));
        }
        fs::rename(src, &target).map_err(|e| FsError::from_io(&e, Some(path)))?;
    }
    Ok(vec![target.to_string_lossy().to_string()])
}

fn mkdir(dir: &str, name: &str) -> Result<Vec<String>, FsError> {
    crate::core::pathutil::validate_name(name)?;
    let target = Path::new(dir).join(name);
    if fs::symlink_metadata(&target).is_ok() {
        return Err(FsError::new(
            ErrorCode::Busy,
            t("「{name}」已存在", &[("name", name)]),
            target.to_str(),
        ));
    }
    fs::create_dir(&target).map_err(|e| FsError::from_io(&e, target.to_str()))?;
    Ok(vec![target.to_string_lossy().to_string()])
}

/// 新建空文件：`create_new` 保证不覆盖已有条目、也不跟着符号链接写出去，撞名字就报 Busy。
fn make_file(dir: &str, name: &str) -> Result<Vec<String>, FsError> {
    crate::core::pathutil::validate_name(name)?;
    let target = Path::new(dir).join(name);
    if fs::symlink_metadata(&target).is_ok() {
        return Err(FsError::new(
            ErrorCode::Busy,
            t("「{name}」已存在", &[("name", name)]),
            target.to_str(),
        ));
    }
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
        .map_err(|e| FsError::from_io(&e, target.to_str()))?;
    Ok(vec![target.to_string_lossy().to_string()])
}

fn trash(paths: &[String], ctx: &OpCtx) -> Result<Vec<String>, OpFailure> {
    let total = paths.len() as u64;
    let mut runner = Runner::new(ctx, ConflictPolicy::Ask);
    runner.total = total;
    runner.progress(ProgressPhase::Run);
    // created 按入参顺序给出「废纸篓里的路径」，撤销删除要靠它搬回原目录。
    let mut created = Vec::with_capacity(paths.len());
    for path in paths {
        if let Err(error) = runner.check_cancel() {
            return Err(OpFailure { error, created });
        }
        match crate::platform::trash::trash_one(path) {
            Ok(location) => created.push(location),
            Err(error) => return Err(OpFailure { error, created }),
        }
        runner.done += 1;
        runner.progress(ProgressPhase::Run);
    }
    Ok(created)
}

/// 当前时刻的毫秒数；废纸篓按天判新旧要用它，系统钟拨早了就按 0 算。
pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|since| since.as_millis() as i64)
        .unwrap_or(0)
}

pub fn remove_path(path: &Path) -> Result<(), FsError> {
    let meta = fs::symlink_metadata(path).map_err(|e| FsError::from_io(&e, path.to_str()))?;
    if meta.is_dir() && !meta.file_type().is_symlink() {
        fs::remove_dir_all(path).map_err(|e| FsError::from_io(&e, path.to_str()))
    } else {
        fs::remove_file(path).map_err(|e| FsError::from_io(&e, path.to_str()))
    }
}

fn copy_chunked(
    src: &Path,
    dst: &Path,
    meta: &fs::Metadata,
    cancel: &AtomicBool,
    on_bytes: &mut dyn FnMut(u64),
) -> Result<(), FsError> {
    let result = copy_chunked_inner(src, dst, meta, cancel, on_bytes);
    // 取消或失败时把写了一半的目标删掉：它还没进 `created`，留在盘上就是个名字正常、
    // 内容残缺的文件，用户看不出它是坏的。
    if result.is_err() {
        let _ = fs::remove_file(dst);
    }
    result
}

fn copy_chunked_inner(
    src: &Path,
    dst: &Path,
    meta: &fs::Metadata,
    cancel: &AtomicBool,
    on_bytes: &mut dyn FnMut(u64),
) -> Result<(), FsError> {
    use std::io::{Read, Write};
    let mut reader = fs::File::open(src).map_err(|e| FsError::from_io(&e, src.to_str()))?;
    if cancel.load(Ordering::Acquire) {
        return Err(FsError::cancelled());
    }
    let mut writer = fs::File::create(dst).map_err(|e| FsError::from_io(&e, dst.to_str()))?;
    let mut buf = vec![0u8; 1024 * 1024];
    loop {
        // 几十 GB 的文件不能等整份写完才响应取消：每块之前看一次。
        if cancel.load(Ordering::Acquire) {
            return Err(FsError::cancelled());
        }
        let read = reader
            .read(&mut buf)
            .map_err(|e| FsError::from_io(&e, src.to_str()))?;
        if read == 0 {
            break;
        }
        writer
            .write_all(&buf[..read])
            .map_err(|e| FsError::from_io(&e, dst.to_str()))?;
        on_bytes(read as u64);
    }
    writer
        .flush()
        .map_err(|e| FsError::from_io(&e, dst.to_str()))?;
    let _ = fs::set_permissions(dst, meta.permissions());
    copy_times(dst, meta);
    copy_xattrs(src, dst);
    Ok(())
}

fn timespec(secs: i64, nsecs: i64) -> libc::timespec {
    libc::timespec {
        tv_sec: secs as libc::time_t,
        tv_nsec: nsecs as libc::c_long,
    }
}

fn copy_times(dst: &Path, meta: &fs::Metadata) {
    let Some(c_dst) = std::ffi::CString::new(dst.to_string_lossy().as_bytes()).ok() else {
        return;
    };
    let times = [
        timespec(meta.st_atime(), meta.st_atime_nsec()),
        timespec(meta.st_mtime(), meta.st_mtime_nsec()),
    ];
    unsafe {
        libc::utimensat(libc::AT_FDCWD, c_dst.as_ptr(), times.as_ptr(), 0);
    }
}

/// 尽力复制扩展属性（Finder 标签等）。失败不阻断复制。
fn copy_xattrs(src: &Path, dst: &Path) {
    let (Ok(c_src), Ok(c_dst)) = (
        std::ffi::CString::new(src.to_string_lossy().as_bytes()),
        std::ffi::CString::new(dst.to_string_lossy().as_bytes()),
    ) else {
        return;
    };
    let mut names = vec![0u8; 64 * 1024];
    let len = unsafe { libc::listxattr(c_src.as_ptr(), names.as_mut_ptr().cast(), names.len(), 0) };
    if len <= 0 {
        return;
    }
    names.truncate(len as usize);
    for name in names.split(|b| *b == 0).filter(|n| !n.is_empty()) {
        let Ok(c_name) = std::ffi::CString::new(name) else {
            continue;
        };
        let size = unsafe {
            libc::getxattr(
                c_src.as_ptr(),
                c_name.as_ptr(),
                std::ptr::null_mut(),
                0,
                0,
                0,
            )
        };
        if size <= 0 {
            continue;
        }
        let mut value = vec![0u8; size as usize];
        let got = unsafe {
            libc::getxattr(
                c_src.as_ptr(),
                c_name.as_ptr(),
                value.as_mut_ptr().cast(),
                value.len(),
                0,
                0,
            )
        };
        if got < 0 {
            continue;
        }
        unsafe {
            libc::setxattr(
                c_dst.as_ptr(),
                c_name.as_ptr(),
                value.as_ptr().cast(),
                got as usize,
                0,
                0,
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::io::Write;

    struct Harness {
        ctx: OpCtx,
    }

    impl Harness {
        fn new() -> Self {
            Self {
                ctx: OpCtx {
                    op_id: "op-test".into(),
                    cancel: Arc::new(AtomicBool::new(false)),
                    gate: ConflictGate::new(),
                    sink: Arc::new(|_| {}),
                },
            }
        }
        fn run(&self, req: OpRequest) -> Result<Vec<String>, FsError> {
            execute(req, &self.ctx).map_err(|failure| failure.error)
        }
        /// 要看「已经落盘的部分」时用这个：成功的操作直接 panic，测试只关心失败路径。
        fn run_failure(&self, req: OpRequest) -> OpFailure {
            match execute(req, &self.ctx) {
                Ok(created) => panic!("期望这次操作失败，却成功了：{created:?}"),
                Err(failure) => failure,
            }
        }
    }

    fn write_file(path: &Path, body: &[u8]) {
        let mut f = File::create(path).unwrap();
        f.write_all(body).unwrap();
    }

    #[test]
    fn copy_file_and_directory_tree() {
        let tmp = tempfile::tempdir().unwrap();
        let src_dir = tmp.path().join("src");
        let dst_dir = tmp.path().join("dst");
        fs::create_dir(&src_dir).unwrap();
        fs::create_dir(&dst_dir).unwrap();
        fs::create_dir(src_dir.join("nested")).unwrap();
        write_file(&src_dir.join("a.txt"), b"hello");
        write_file(&src_dir.join("nested").join("b.txt"), b"world");

        let h = Harness::new();
        let created = h
            .run(OpRequest::Copy {
                sources: vec![src_dir.to_string_lossy().to_string()],
                dest_dir: dst_dir.to_string_lossy().to_string(),
                policy: ConflictPolicy::Ask,
            })
            .unwrap();

        assert!(dst_dir.join("src").join("a.txt").exists());
        assert!(dst_dir.join("src").join("nested").join("b.txt").exists());
        assert!(created.iter().any(|p| p.ends_with("a.txt")));
        assert_eq!(
            fs::read(dst_dir.join("src").join("a.txt")).unwrap(),
            b"hello"
        );
    }

    #[test]
    fn move_removes_source() {
        let tmp = tempfile::tempdir().unwrap();
        let src_dir = tmp.path().join("src");
        let dst_dir = tmp.path().join("dst");
        fs::create_dir(&src_dir).unwrap();
        fs::create_dir(&dst_dir).unwrap();
        write_file(&src_dir.join("a.txt"), b"x");

        let h = Harness::new();
        h.run(OpRequest::Move {
            sources: vec![src_dir.join("a.txt").to_string_lossy().to_string()],
            dest_dir: dst_dir.to_string_lossy().to_string(),
            policy: ConflictPolicy::Ask,
        })
        .unwrap();

        assert!(!src_dir.join("a.txt").exists());
        assert!(dst_dir.join("a.txt").exists());
    }

    #[test]
    fn copy_skips_existing_when_policy_skip() {
        let tmp = tempfile::tempdir().unwrap();
        let src_dir = tmp.path().join("src");
        let dst_dir = tmp.path().join("dst");
        fs::create_dir(&src_dir).unwrap();
        fs::create_dir(&dst_dir).unwrap();
        write_file(&src_dir.join("a.txt"), b"new");
        write_file(&dst_dir.join("a.txt"), b"old");

        let h = Harness::new();
        h.run(OpRequest::Copy {
            sources: vec![src_dir.join("a.txt").to_string_lossy().to_string()],
            dest_dir: dst_dir.to_string_lossy().to_string(),
            policy: ConflictPolicy::Skip,
        })
        .unwrap();
        assert_eq!(fs::read(dst_dir.join("a.txt")).unwrap(), b"old");
    }

    #[test]
    fn copy_replace_policy_overwrites() {
        let tmp = tempfile::tempdir().unwrap();
        let src_dir = tmp.path().join("src");
        let dst_dir = tmp.path().join("dst");
        fs::create_dir(&src_dir).unwrap();
        fs::create_dir(&dst_dir).unwrap();
        write_file(&src_dir.join("a.txt"), b"new");
        write_file(&dst_dir.join("a.txt"), b"old");

        let h = Harness::new();
        h.run(OpRequest::Copy {
            sources: vec![src_dir.join("a.txt").to_string_lossy().to_string()],
            dest_dir: dst_dir.to_string_lossy().to_string(),
            policy: ConflictPolicy::Replace,
        })
        .unwrap();
        assert_eq!(fs::read(dst_dir.join("a.txt")).unwrap(), b"new");
    }

    #[test]
    fn copy_into_same_directory_keeps_both() {
        let tmp = tempfile::tempdir().unwrap();
        write_file(&tmp.path().join("a.txt"), b"hello");

        let h = Harness::new();
        // 即便策略是「替换」，同目录粘贴也只能产生副本，绝不能把源删掉。
        let created = h
            .run(OpRequest::Copy {
                sources: vec![tmp.path().join("a.txt").to_string_lossy().to_string()],
                dest_dir: tmp.path().to_string_lossy().to_string(),
                policy: ConflictPolicy::Replace,
            })
            .unwrap();

        assert_eq!(fs::read(tmp.path().join("a.txt")).unwrap(), b"hello");
        assert_eq!(fs::read(tmp.path().join("a 2.txt")).unwrap(), b"hello");
        assert!(created.iter().any(|p| p.ends_with("a 2.txt")));
    }

    /// 同一批里两个同名源、用户选了「保留两者」：第二个必须换名，绝不能覆盖第一个。
    /// （`unique_target` 现在按目录缓存已占用的名字，这条守住缓存与落盘的一致性。）
    #[test]
    fn batch_of_duplicate_names_never_overwrites() {
        let tmp = tempfile::tempdir().unwrap();
        let one = tmp.path().join("one");
        let two = tmp.path().join("two");
        let dst = tmp.path().join("dst");
        for dir in [&one, &two, &dst] {
            fs::create_dir(dir).unwrap();
        }
        write_file(&one.join("same.txt"), b"one");
        write_file(&two.join("same.txt"), b"two");

        let h = Harness::new();
        // 用户在一次冲突里选了「保留两者」并勾了「全部应用」，之后不再逐条问。
        h.ctx.gate.resolve(ConflictDecision::Rename, true);
        h.run(OpRequest::Copy {
            sources: vec![
                one.join("same.txt").to_string_lossy().to_string(),
                two.join("same.txt").to_string_lossy().to_string(),
            ],
            dest_dir: dst.to_string_lossy().to_string(),
            policy: ConflictPolicy::Ask,
        })
        .unwrap();

        assert_eq!(fs::read(dst.join("same.txt")).unwrap(), b"one");
        assert_eq!(fs::read(dst.join("same 2.txt")).unwrap(), b"two");
    }

    #[test]
    fn move_to_same_path_is_noop() {
        let tmp = tempfile::tempdir().unwrap();
        write_file(&tmp.path().join("a.txt"), b"hello");

        let h = Harness::new();
        h.run(OpRequest::Move {
            sources: vec![tmp.path().join("a.txt").to_string_lossy().to_string()],
            dest_dir: tmp.path().to_string_lossy().to_string(),
            policy: ConflictPolicy::Ask,
        })
        .unwrap();
        assert_eq!(fs::read(tmp.path().join("a.txt")).unwrap(), b"hello");
    }

    #[test]
    fn copy_into_own_subtree_is_rejected() {
        let tmp = tempfile::tempdir().unwrap();
        let src_dir = tmp.path().join("src");
        fs::create_dir(&src_dir).unwrap();
        fs::create_dir(src_dir.join("inner")).unwrap();

        let h = Harness::new();
        let err = h
            .run(OpRequest::Copy {
                sources: vec![src_dir.to_string_lossy().to_string()],
                dest_dir: src_dir.join("inner").to_string_lossy().to_string(),
                policy: ConflictPolicy::Ask,
            })
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidPath);
    }

    #[test]
    fn rename_and_case_only_rename() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("name.txt");
        write_file(&src, b"x");
        let h = Harness::new();

        let created = h
            .run(OpRequest::Rename {
                path: src.to_string_lossy().to_string(),
                new_name: "renamed.txt".into(),
            })
            .unwrap();
        assert!(tmp.path().join("renamed.txt").exists());
        assert_eq!(created.len(), 1);

        let lower = tmp.path().join("renamed.txt");
        h.run(OpRequest::Rename {
            path: lower.to_string_lossy().to_string(),
            new_name: "Renamed.txt".into(),
        })
        .unwrap();
        assert!(tmp.path().join("Renamed.txt").exists());
    }

    #[test]
    fn rename_rejects_duplicate_and_bad_names() {
        let tmp = tempfile::tempdir().unwrap();
        write_file(&tmp.path().join("a.txt"), b"a");
        write_file(&tmp.path().join("b.txt"), b"b");
        let h = Harness::new();

        let err = h
            .run(OpRequest::Rename {
                path: tmp.path().join("a.txt").to_string_lossy().to_string(),
                new_name: "b.txt".into(),
            })
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::Busy);

        let err = h
            .run(OpRequest::Rename {
                path: tmp.path().join("a.txt").to_string_lossy().to_string(),
                new_name: "x/y".into(),
            })
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidPath);
    }

    #[test]
    fn mkdir_creates_and_rejects_duplicates() {
        let tmp = tempfile::tempdir().unwrap();
        let h = Harness::new();
        h.run(OpRequest::Mkdir {
            dir: tmp.path().to_string_lossy().to_string(),
            name: "新建文件夹".into(),
        })
        .unwrap();
        assert!(tmp.path().join("新建文件夹").is_dir());

        let err = h
            .run(OpRequest::Mkdir {
                dir: tmp.path().to_string_lossy().to_string(),
                name: "新建文件夹".into(),
            })
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::Busy);
    }

    #[test]
    fn make_file_creates_empty_and_rejects_duplicates() {
        let tmp = tempfile::tempdir().unwrap();
        let h = Harness::new();
        let created = h
            .run(OpRequest::MakeFile {
                dir: tmp.path().to_string_lossy().to_string(),
                name: "未命名.txt".into(),
            })
            .unwrap();
        let path = tmp.path().join("未命名.txt");
        assert_eq!(created, vec![path.to_string_lossy().to_string()]);
        assert_eq!(fs::read(&path).unwrap(), b"");
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        fs::write(&path, b"keep").unwrap();

        let err = h
            .run(OpRequest::MakeFile {
                dir: tmp.path().to_string_lossy().to_string(),
                name: "未命名.txt".into(),
            })
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::Busy);
        // 撞名字不能把已有内容截断。
        assert_eq!(fs::read_to_string(&path).unwrap(), "keep");
    }

    #[test]
    fn cancel_flag_stops_transfer() {
        let tmp = tempfile::tempdir().unwrap();
        let src_dir = tmp.path().join("src");
        let dst_dir = tmp.path().join("dst");
        fs::create_dir(&src_dir).unwrap();
        fs::create_dir(&dst_dir).unwrap();
        write_file(&src_dir.join("a.txt"), b"x");

        let harness = Harness::new();
        harness.ctx.cancel.store(true, Ordering::Release);
        let err = harness
            .run(OpRequest::Copy {
                sources: vec![src_dir.join("a.txt").to_string_lossy().to_string()],
                dest_dir: dst_dir.to_string_lossy().to_string(),
                policy: ConflictPolicy::Ask,
            })
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::Cancelled);
    }

    #[test]
    fn move_merges_into_existing_directory() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("report");
        let dst = tmp.path().join("dest");
        fs::create_dir(&src).unwrap();
        fs::create_dir_all(dst.join("report")).unwrap();
        write_file(&src.join("new.txt"), b"new");
        write_file(&dst.join("report/kept.txt"), b"kept");

        let h = Harness::new();
        let created = h
            .run(OpRequest::Move {
                sources: vec![src.to_string_lossy().to_string()],
                dest_dir: dst.to_string_lossy().to_string(),
                policy: ConflictPolicy::Replace,
            })
            .unwrap();

        // 合并（Finder 语义）：目标里原有的文件必须还在，源目录要消失。
        assert!(!src.exists(), "合并后源目录应被移走");
        assert_eq!(
            fs::read_to_string(dst.join("report/kept.txt")).unwrap(),
            "kept"
        );
        assert_eq!(
            fs::read_to_string(dst.join("report/new.txt")).unwrap(),
            "new"
        );
        // created 只报新建的那一条：目标目录本来就在，撤销时不能把它算成新建。
        assert_eq!(created.len(), 1);
        assert!(created[0].ends_with("new.txt"));
    }

    #[test]
    fn move_merge_keeps_skipped_items_in_the_source() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("report");
        let dst = tmp.path().join("dest");
        fs::create_dir(&src).unwrap();
        fs::create_dir_all(dst.join("report")).unwrap();
        write_file(&src.join("a.txt"), b"src");
        write_file(&dst.join("report/a.txt"), b"dst");

        let h = Harness::new();
        h.run(OpRequest::Move {
            sources: vec![src.to_string_lossy().to_string()],
            dest_dir: dst.to_string_lossy().to_string(),
            policy: ConflictPolicy::Skip,
        })
        .unwrap();

        assert_eq!(fs::read_to_string(dst.join("report/a.txt")).unwrap(), "dst");
        // 被跳过的那条留在源里，源目录因此删不掉——保持原样，不报错。
        assert_eq!(fs::read_to_string(src.join("a.txt")).unwrap(), "src");
    }

    #[test]
    fn chunked_copy_stops_before_writing_when_already_cancelled() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("big.bin");
        let dst = tmp.path().join("out.bin");
        write_file(&src, &vec![b'x'; 2 * 1024 * 1024]);
        let meta = fs::metadata(&src).unwrap();

        let cancel = AtomicBool::new(true);
        let err = copy_chunked(&src, &dst, &meta, &cancel, &mut |_| {}).unwrap_err();
        assert_eq!(err.code, ErrorCode::Cancelled);
        assert!(!dst.exists(), "已经在取消时就不该建目标文件");
    }

    #[test]
    fn chunked_copy_stops_between_chunks() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("big.bin");
        let dst = tmp.path().join("out.bin");
        write_file(&src, &vec![b'x'; 2 * 1024 * 1024]);
        let meta = fs::metadata(&src).unwrap();

        // 第一块写完就取消：下一块不该再读，写出去的那半截也要删掉——
        // 这个路径还没进 `created`，留着就是个名字正常、内容残缺的文件。
        let cancel = AtomicBool::new(false);
        let err = copy_chunked(&src, &dst, &meta, &cancel, &mut |_| {
            cancel.store(true, Ordering::Release);
        })
        .unwrap_err();
        assert_eq!(err.code, ErrorCode::Cancelled);
        assert!(!dst.exists(), "取消之后不能留下半截文件");
    }

    #[test]
    fn failed_copy_reports_what_it_already_wrote() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("src");
        let dst = tmp.path().join("dst");
        fs::create_dir(&src).unwrap();
        fs::create_dir(&dst).unwrap();
        write_file(&src.join("good.txt"), b"good");
        write_file(&src.join("locked.bin"), b"locked");
        // 第二个源读不了：预扫描只看元数据，所以能过；复制到它时失败，第一条已经落盘。
        fs::set_permissions(src.join("locked.bin"), fs::Permissions::from_mode(0o000)).unwrap();

        let h = Harness::new();
        let failure = h.run_failure(OpRequest::Copy {
            sources: vec![
                src.join("good.txt").to_string_lossy().to_string(),
                src.join("locked.bin").to_string_lossy().to_string(),
            ],
            dest_dir: dst.to_string_lossy().to_string(),
            policy: ConflictPolicy::Ask,
        });

        assert_eq!(failure.error.code, ErrorCode::PermissionDenied);
        assert_eq!(failure.created.len(), 1, "已经复制成功的那条要报出来");
        assert!(failure.created[0].ends_with("good.txt"));
        assert!(dst.join("good.txt").exists());
    }

    #[test]
    fn move_replace_keeps_both_sides_until_the_copy_lands() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("src");
        let dst = tmp.path().join("dst");
        fs::create_dir(&src).unwrap();
        fs::create_dir(&dst).unwrap();
        write_file(&src.join("a.txt"), b"moved");
        write_file(&dst.join("a.txt"), b"older");

        let h = Harness::new();
        h.run(OpRequest::Move {
            sources: vec![src.join("a.txt").to_string_lossy().to_string()],
            dest_dir: dst.to_string_lossy().to_string(),
            policy: ConflictPolicy::Replace,
        })
        .unwrap();

        assert!(!src.join("a.txt").exists());
        assert_eq!(fs::read(dst.join("a.txt")).unwrap(), b"moved");
    }

    /// 目标位置是个符号链接时不能合并进去：否则写进的是链接指向的地方，撤销也找不到。
    #[test]
    fn move_never_merges_through_a_symlink_target() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("src");
        let dst = tmp.path().join("dst");
        let outside = tmp.path().join("outside");
        for dir in [&src, &dst, &outside] {
            fs::create_dir(dir).unwrap();
        }
        fs::create_dir(src.join("proj")).unwrap();
        write_file(&src.join("proj").join("secret.txt"), b"secret");
        write_file(&outside.join("keep.txt"), b"keep");
        std::os::unix::fs::symlink(&outside, dst.join("proj")).unwrap();

        let h = Harness::new();
        // 「跳过」：源原样不动；关键是外面那个目录不能被写进去。
        h.run(OpRequest::Move {
            sources: vec![src.join("proj").to_string_lossy().to_string()],
            dest_dir: dst.to_string_lossy().to_string(),
            policy: ConflictPolicy::Skip,
        })
        .unwrap();

        assert!(!outside.join("secret.txt").exists(), "不能穿过链接写文件");
        assert!(src.join("proj/secret.txt").exists(), "跳过时源要留着");
        assert!(fs::symlink_metadata(dst.join("proj")).unwrap().file_type().is_symlink());
    }

    #[test]
    fn compress_and_extract_payloads_match_the_frontend_shape() {
        let compress: OpRequest =
            serde_json::from_str(r#"{"kind":"compress","sources":["/a/b"],"destDir":"/a"}"#).unwrap();
        assert!(matches!(compress, OpRequest::Compress { .. }));
        let extract: OpRequest =
            serde_json::from_str(r#"{"kind":"extract","archive":"/a/b.zip"}"#).unwrap();
        assert!(matches!(extract, OpRequest::Extract { .. }));
    }

    #[test]
    fn same_file_tells_hardlinks_apart() {
        let tmp = tempfile::tempdir().unwrap();
        let a = tmp.path().join("a.txt");
        let link = tmp.path().join("b.txt");
        let other = tmp.path().join("c.txt");
        write_file(&a, b"x");
        write_file(&other, b"y");
        fs::hard_link(&a, &link).unwrap();

        assert!(same_file(&a, &link));
        assert!(!same_file(&a, &other));
        assert!(!same_file(&a, &tmp.path().join("missing.txt")));
    }
}
