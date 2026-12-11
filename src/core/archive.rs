//! 压缩与解压。
//!
//! 创建：单选走系统 `ditto`（Finder 的「压缩」同源，保留 xattr / 资源叉 / 符号链接）；
//! `ditto` 不接受多个源（会报 `Can't archive multiple sources`），多选改走 `bsdtar --format zip`。
//! 解压：`bsdtar` 一个入口覆盖 zip / tar / gz / bz2 / xz，`-v` 把每写一条打到 stderr，正好当进度。
//!
//! 两个工具都随 macOS 提供，不引第三方压缩库；参数一律走 argv（不经 shell），
//! 名字以 `-` 开头时补 `./` 前缀，免得被当成选项。

use crate::core::error::{ErrorCode, FsError};
use crate::core::ops::{remove_path, OpCtx, OpEvent, OpProgress, ProgressPhase};
use crate::core::pathutil::{cmp_key, file_name_of, is_within, path_eq, unique_name_in};
use crate::i18n::t;
use std::collections::HashSet;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const DITTO: &str = "/usr/bin/ditto";
const BSDTAR: &str = "/usr/bin/bsdtar";

/// 认得的压缩包后缀，长的在前（`.tar.gz` 先于 `.gz`）。
const EXTS: [&str; 11] = [
    ".tar.gz", ".tar.bz2", ".tar.xz", ".tgz", ".tbz2", ".txz", ".zip", ".tar", ".gz", ".bz2", ".xz",
];

/// 前端菜单与后端校验共用同一份后缀口径（`ui/src/format.ts` 里那份要跟着改）。
pub fn is_supported(name: &str) -> bool {
    ext_of(name).is_some()
}

fn ext_of(name: &str) -> Option<&'static str> {
    let lower = name.to_lowercase();
    EXTS.iter().copied().find(|ext| lower.ends_with(ext))
}

/// 去掉最后一个普通后缀（单成员包按成员名起目录时用）：`日志.log` → `日志`。
fn plain_stem(name: &str) -> String {
    match name.rfind('.') {
        Some(i) if i > 0 => name[..i].to_string(),
        _ => name.to_string(),
    }
}

/// 去掉压缩包后缀：`设计稿.tar.gz` → `设计稿`。
pub fn stem_of(name: &str) -> String {
    match ext_of(name) {
        Some(ext) => name[..name.len() - ext.len()].to_string(),
        None => name.to_string(),
    }
}

pub fn compress(sources: &[String], dest_dir: &str, ctx: &OpCtx) -> Result<Vec<String>, FsError> {
    if sources.is_empty() {
        return Err(FsError::invalid(t("没有选中要压缩的项目", &[])));
    }
    let dest = Path::new(dest_dir);
    if !dest.is_dir() {
        return Err(FsError::new(
            ErrorCode::NotADirectory,
            t("目标不是目录：{dest_dir}", &[("dest_dir", dest_dir)]),
            Some(dest_dir),
        ));
    }
    let mut dirs = Vec::with_capacity(sources.len());
    for src in sources {
        let meta = fs::symlink_metadata(src).map_err(|e| FsError::from_io(&e, Some(src)))?;
        // 压缩包落点在被压的目录里面，ditto 会把正在写的 zip 也扫进去。
        if is_within(dest_dir, src) || path_eq(dest_dir, src) {
            return Err(FsError::invalid(t("不能把压缩包放进被压缩的文件夹里", &[])));
        }
        dirs.push(meta.is_dir());
    }
    let base = if sources.len() == 1 {
        let name = file_name_of(Path::new(&sources[0])).ok_or_else(|| FsError::invalid(t("路径缺少文件名", &[])))?;
        format!("{name}.zip")
    } else {
        t("归档.zip", &[])
    };
    let zip = dest.join(unique_name_in(&taken_keys(dest), &base));
    let zip_path = zip.to_string_lossy().to_string();

    // 压缩没有总数：ditto / bsdtar 都不吐逐文件进度。先报落点（前端好给那一行打标识），
    // 之后由 `run_tool` 按输出文件涨到多少字节续报。
    ctx.emit(progress(ctx, ProgressPhase::Run, 0, 0, Some(&zip_path)));
    match run_compress(sources, &dirs, &zip, ctx) {
        Ok(()) => {
            let size = fs::metadata(&zip).map(|m| m.len()).unwrap_or(0);
            ctx.emit(progress(ctx, ProgressPhase::Run, size, 0, Some(&zip_path)));
            Ok(vec![zip_path])
        }
        Err(error) => {
            // 取消 / 失败留下的半截 zip 是我们刚建的，删掉比留一个坏包好。
            let _ = fs::remove_file(&zip);
            // 工具还会在同一个目录里留下资源叉的兄弟文件（`._<名字>`）：也是这次新建的，
            // 一起清掉，否则用户会看到一个自己没建过的隐藏文件。
            let _ = fs::remove_file(rsrc_path(&zip));
            Err(error)
        }
    }
}

/// `ditto` / Finder 造 zip 时配套写的 AppleDouble 文件：同目录下的 `._<文件名>`。
fn rsrc_path(zip: &Path) -> PathBuf {
    let parent = zip.parent().unwrap_or(Path::new("/"));
    let name = zip
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_default();
    parent.join(format!("._{name}"))
}

/// 压缩用哪个工具。`ditto` 保留 xattr / 资源叉，但它会把符号链接**解引用**成一条普通文件——
/// 压一个带链接的目录，链接指向的真实内容就跟着包走了。所以树里有链接时改走 `bsdtar`（保留链接本身）。
fn compress_tool(sources: &[String]) -> &'static str {
    if sources.len() == 1 && !has_symlink(Path::new(&sources[0])) {
        DITTO
    } else {
        BSDTAR
    }
}

/// 只逐层看元数据，不读内容：目录里只要有一层是符号链接就算。
fn has_symlink(path: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    if meta.file_type().is_symlink() {
        return true;
    }
    if !meta.is_dir() {
        return false;
    }
    match fs::read_dir(path) {
        Ok(entries) => entries.flatten().any(|entry| has_symlink(&entry.path())),
        Err(_) => false,
    }
}

fn run_compress(sources: &[String], dirs: &[bool], zip: &Path, ctx: &OpCtx) -> Result<(), FsError> {
    let tool = compress_tool(sources);
    let mut cmd = if tool == DITTO {
        let src = Path::new(&sources[0]);
        let parent = src.parent().unwrap_or(Path::new("/"));
        let name = file_name_of(src).ok_or_else(|| FsError::invalid(t("路径缺少文件名", &[])))?;
        let mut cmd = Command::new(DITTO);
        cmd.current_dir(parent).args(["-c", "-k", "--sequesterRsrc"]);
        // --keepParent 对目录是「把这层目录一起装进去」；对单个文件反而是把它的父目录装进去，
        // 所以只有目录才加。
        if dirs[0] {
            cmd.arg("--keepParent");
        }
        cmd.arg(dash_safe(&name)).arg(zip);
        cmd
    } else {
        // -C 与源名交错传，包里就只留各自的名字，不带父目录。
        let mut cmd = Command::new(BSDTAR);
        cmd.args(["--format", "zip", "-cf"]).arg(zip);
        for src in sources {
            let path = Path::new(src);
            let parent = path.parent().unwrap_or(Path::new("/"));
            let name = file_name_of(path).ok_or_else(|| FsError::invalid(t("路径缺少文件名", &[])))?;
            cmd.arg("-C").arg(parent).arg(dash_safe(&name));
        }
        cmd
    };
    let end = run_tool(&mut cmd, ctx, Watch::Written(zip))?;
    if end.ok {
        crate::core::log::info(
            "archive.compress",
            "完成",
            &[
                ("tool", if tool == DITTO { "ditto" } else { "bsdtar" }),
                ("sources", &sources.len().to_string()),
            ],
        );
        Ok(())
    } else {
        crate::core::log::warn(
            "archive.compress",
            "失败",
            &[("stderr", &stderr_tail(&end.stderr))],
        );
        Err(tool_error(&t("压缩失败", &[]), zip, &end.stderr))
    }
}

pub fn extract(archive: &str, ctx: &OpCtx) -> Result<Vec<String>, FsError> {
    let path = Path::new(archive);
    let meta = fs::symlink_metadata(path).map_err(|e| FsError::from_io(&e, Some(archive)))?;
    if meta.is_dir() {
        return Err(FsError::invalid(t("这是一个文件夹，不是压缩包", &[])));
    }
    let name = file_name_of(path).ok_or_else(|| FsError::invalid(t("路径缺少文件名", &[])))?;
    if !is_supported(&name) {
        return Err(FsError::invalid(t("不支持的压缩格式", &[])));
    }

    ctx.emit(progress(ctx, ProgressPhase::Scan, 0, 0, None));
    let scan = list_members(archive, ctx)?;

    let parent = path.parent().unwrap_or(Path::new("/"));
    // 单成员包（foo.log.gz、只装一个文件的 tar）落成「按成员取名」的目录：
    // 用包名会得到 foo.log/foo.log 这种同名套一层。
    let base = match scan.single.as_deref() {
        Some(member) if !member.contains('/') && !member.contains('\u{FFFD}') => plain_stem(member),
        _ => stem_of(&name),
    };
    let base = if base.is_empty() { t("解压", &[]) } else { base };
    let dest = parent.join(unique_name_in(&taken_keys(parent), &base));
    fs::create_dir(&dest).map_err(|e| FsError::from_io(&e, dest.to_str()))?;
    let dest_path = dest.to_string_lossy().to_string();

    let result = run_extract(archive, &dest, scan.strip, scan.total, ctx, &dest_path);
    match result {
        Ok(()) => {
            let total = scan.total.max(1);
            ctx.emit(progress(ctx, ProgressPhase::Run, total, total, Some(&dest_path)));
            Ok(vec![dest_path])
        }
        Err(error) => {
            // 解压目录是我们刚建的，失败或取消时清掉：不留半截，也不用撤销收拾。
            let _ = remove_path(&dest);
            Err(error)
        }
    }
}

fn run_extract(archive: &str, dest: &Path, strip: bool, total: u64, ctx: &OpCtx, target: &str) -> Result<(), FsError> {
    let mut cmd = Command::new(BSDTAR);
    cmd.env("LC_ALL", "en_US.UTF-8");
    cmd.arg("-xf").arg(archive).arg("-C").arg(dest).arg("-v");
    if strip {
        cmd.args(["--strip-components", "1"]);
    }
    let end = run_tool(&mut cmd, ctx, Watch::Members { total: total.max(1), target })?;
    if end.ok {
        crate::core::log::info(
            "archive.extract",
            "完成",
            &[("members", &total.to_string()), ("strip", if strip { "1" } else { "0" })],
        );
        Ok(())
    } else {
        crate::core::log::warn("archive.extract", "失败", &[("stderr", &stderr_tail(&end.stderr))]);
        Err(tool_error(&t("解压失败", &[]), Path::new(archive), &end.stderr))
    }
}

/// 子进程 stderr 的日志尾巴：最后一行、200 字以内。
fn stderr_tail(stderr: &str) -> String {
    stderr
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("")
        .trim()
        .chars()
        .take(200)
        .collect()
}

/// `bsdtar -tf` 的结果：成员总数、是否需要剥掉唯一的顶层目录、单成员包的那个成员名。
struct MemberScan {
    total: u64,
    strip: bool,
    single: Option<String>,
}

#[derive(Default)]
struct ScanState {
    total: u64,
    top: Option<String>,
    first: Option<String>,
    /// 有顶层散文件（或两个不同的顶层），就不能剥目录。
    mixed: bool,
}

impl ScanState {
    fn feed(&mut self, name: &str) -> Result<(), FsError> {
        let name = name.trim_end_matches('\r');
        // 只去一层 `./`：`./a` 是 a，`././a` 不是。
        let name = name.strip_prefix("./").unwrap_or(name);
        if name.is_empty() || name == "." {
            return Ok(());
        }
        if name.starts_with('/') || name.split('/').any(|part| part == "..") || name.contains('\0') {
            let short: String = name.chars().take(120).collect();
            return Err(FsError::invalid(t("压缩包里有越界路径：{short}", &[("short", &short)])));
        }
        // ditto / Finder 造的 zip 带一层 __MACOSX（资源叉）：不算成员，也不参与「唯一顶层目录」的判断。
        if name.starts_with("__MACOSX/") || name == "__MACOSX" {
            return Ok(());
        }
        self.total += 1;
        if self.first.is_none() {
            self.first = Some(name.to_string());
        }
        let top = name.split('/').next().unwrap_or(name);
        if !name.contains('/') {
            self.mixed = true;
        }
        match &self.top {
            None => self.top = Some(top.to_string()),
            Some(seen) if seen != top => self.mixed = true,
            _ => {}
        }
        Ok(())
    }

    fn finish(self) -> MemberScan {
        let single = if self.total == 1 { self.first } else { None };
        MemberScan {
            total: self.total,
            // 只有一个顶层目录、且其余成员都在它下面时才剥；单独一条 `dir/` 剥完就什么都不剩。
            strip: !self.mixed && self.top.is_some() && self.total > 1,
            single,
        }
    }
}

fn list_members(archive: &str, ctx: &OpCtx) -> Result<MemberScan, FsError> {
    let mut cmd = Command::new(BSDTAR);
    // 名字要在本地解码：C 区域下 bsdtar 会把非 ASCII 全转成 \346\227\245 这种八进制转义。
    cmd.env("LC_ALL", "en_US.UTF-8");
    cmd.args(["-tf", archive]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| FsError::from_io(&e, Some(archive)))?;
    let errs = Arc::new(Mutex::new(String::new()));
    let sink = Arc::clone(&errs);
    let stderr = child.stderr.take().ok_or_else(|| FsError::invalid(t("解压工具没有输出", &[])))?;
    let err_thread = std::thread::spawn(move || {
        // 只留一个片段当失败文案；坏包可能在 stderr 上刷几十万行，别整份收进内存。
        let mut text = String::new();
        let mut limited = stderr.take(4096);
        let _ = limited.read_to_string(&mut text);
        *sink.lock().unwrap_or_else(|p| p.into_inner()) = text;
    });

    let mut scan = ScanState::default();
    if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        loop {
            if ctx.cancel.load(Ordering::Acquire) {
                let _ = child.kill();
                let _ = child.wait();
                let _ = err_thread.join();
                return Err(FsError::cancelled());
            }
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            let line = String::from_utf8_lossy(&buf).trim_end_matches('\n').to_string();
            if let Err(error) = scan.feed(&line) {
                let _ = child.kill();
                let _ = child.wait();
                let _ = err_thread.join();
                return Err(error);
            }
        }
    }
    let status = child.wait().map_err(|e| FsError::from_io(&e, Some(archive)))?;
    let _ = err_thread.join();
    if !status.success() {
        let text = std::mem::take(&mut *errs.lock().unwrap_or_else(|p| p.into_inner()));
        return Err(tool_error(&t("读不了这个压缩包", &[]), Path::new(archive), &text));
    }
    Ok(scan.finish())
}

struct ToolEnd {
    ok: bool,
    stderr: String,
}

/// 进度从哪来。两个工具能给的信息不一样，这里分开写，免得调用方传一堆互斥的参数。
enum Watch<'a> {
    /// 解压：`-v` 每解一条吐一行 `x …`，除以 `-tf` 数出来的成员总数就是真百分比。
    Members { total: u64, target: &'a str },
    /// 压缩：工具什么都不报，只能量输出文件已经写到多大（`total` 给 0，前端当作不定式）。
    Written(&'a Path),
}

/// 跑一个系统工具：stdin 关掉（否则加密包会在 stderr 上反复问密码），
/// stderr 由独立线程逐行读走（写完管道不读会把子进程卡死）。
fn run_tool(cmd: &mut Command, ctx: &OpCtx, watch: Watch<'_>) -> Result<ToolEnd, FsError> {
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| FsError::from_io(&e, None))?;
    let stderr = child.stderr.take().ok_or_else(|| FsError::invalid(t("工具没有 stderr", &[])))?;
    let done = Arc::new(AtomicU64::new(0));
    let errs = Arc::new(Mutex::new(String::new()));
    let (count, sink) = (Arc::clone(&done), Arc::clone(&errs));
    let reader = std::thread::spawn(move || {
        let mut reader = BufReader::new(stderr);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            let raw = String::from_utf8_lossy(&buf);
            let line = raw.trim_end_matches(['\n', '\r']);
            if line.starts_with("x ") {
                count.fetch_add(1, Ordering::Relaxed);
                continue;
            }
            let mut text = sink.lock().unwrap_or_else(|p| p.into_inner());
            if text.len() < 4096 {
                text.push_str(line);
                text.push('\n');
            }
        }
    });

    let mut last = Instant::now();
    let status = loop {
        if ctx.cancel.load(Ordering::Acquire) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = reader.join();
            return Err(FsError::cancelled());
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(FsError::from_io(&e, None));
            }
        }
        if last.elapsed() >= Duration::from_millis(100) {
            last = Instant::now();
            match &watch {
                Watch::Members { total, target } => {
                    let now = done.load(Ordering::Relaxed).min(*total);
                    ctx.emit(progress(ctx, ProgressPhase::Run, now, *total, Some(target)));
                }
                Watch::Written(path) => {
                    // 文件还没建出来 / 已被删掉时按 0 报，别让进度倒退。
                    let written = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
                    let target = path.to_string_lossy();
                    ctx.emit(progress(ctx, ProgressPhase::Run, written, 0, Some(&target)));
                }
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let _ = reader.join();
    let stderr = std::mem::take(&mut *errs.lock().unwrap_or_else(|p| p.into_inner()));
    Ok(ToolEnd {
        ok: status.success(),
        stderr,
    })
}

fn progress(ctx: &OpCtx, phase: ProgressPhase, done: u64, total: u64, target: Option<&str>) -> OpEvent {
    OpEvent::Progress(OpProgress {
        op_id: ctx.op_id.clone(),
        phase,
        done,
        total,
        current: None,
        target: target.map(str::to_string),
    })
}

fn tool_error(prefix: &str, path: &Path, stderr: &str) -> FsError {
    let text = stderr.trim();
    if text.contains("passphrase") || text.to_lowercase().contains("password") {
        return FsError::new(
            ErrorCode::InvalidPath,
            t("需要密码的压缩包暂不支持（第一版）", &[]),
            path.to_str(),
        );
    }
    let fallback = t("系统解压工具出错了", &[]);
    let first = text
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or(&fallback);
    FsError::new(
        ErrorCode::Io,
        t("{prefix}：{first}", &[("prefix", prefix), ("first", first)]),
        path.to_str(),
    )
}

/// 目标目录里已占用的名字比较键，`unique_name_in` 的入参。
fn taken_keys(dir: &Path) -> HashSet<String> {
    fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter_map(|entry| entry.file_name().to_str().map(cmp_key))
                .collect()
        })
        .unwrap_or_default()
}

/// `-` 开头的文件名前面补 `./`，工具才不会把它当选项。
fn dash_safe(name: &str) -> String {
    if name.starts_with('-') {
        format!("./{name}")
    } else {
        name.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::ops::ConflictGate;
    use std::sync::atomic::AtomicBool;

    fn ctx() -> OpCtx {
        OpCtx {
            op_id: "test".to_string(),
            cancel: Arc::new(AtomicBool::new(false)),
            gate: ConflictGate::new(),
            sink: Arc::new(|_| {}),
        }
    }

    /// 把进度事件收进一个 Vec，好断言前端会看到什么。
    fn collecting_ctx() -> (OpCtx, Arc<Mutex<Vec<OpEvent>>>) {
        let events = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&events);
        let ctx = OpCtx {
            op_id: "test".to_string(),
            cancel: Arc::new(AtomicBool::new(false)),
            gate: ConflictGate::new(),
            sink: Arc::new(move |event| sink.lock().unwrap_or_else(|p| p.into_inner()).push(event)),
        };
        (ctx, events)
    }

    fn progress_of(events: &Arc<Mutex<Vec<OpEvent>>>) -> Vec<OpProgress> {
        let events = events.lock().unwrap_or_else(|p| p.into_inner());
        events
            .iter()
            .filter_map(|event| match event {
                OpEvent::Progress(p) => Some(p.clone()),
                _ => None,
            })
            .collect()
    }

    fn scan(lines: &[&str]) -> Result<MemberScan, FsError> {
        let mut state = ScanState::default();
        for line in lines {
            state.feed(line)?;
        }
        Ok(state.finish())
    }

    #[test]
    fn symlinks_switch_compression_to_bsdtar() {
        let tmp = tempfile::tempdir().unwrap();
        let plain = tmp.path().join("plain");
        let linked = tmp.path().join("linked");
        fs::create_dir(&plain).unwrap();
        fs::create_dir(&linked).unwrap();
        fs::write(plain.join("a.txt"), b"a").unwrap();
        fs::write(linked.join("a.txt"), b"a").unwrap();
        std::os::unix::fs::symlink("/etc/hosts", linked.join("out")).unwrap();

        assert_eq!(compress_tool(&[plain.to_string_lossy().to_string()]), DITTO);
        // 链接在子目录里也算：ditto 会把它解引用成真实文件内容。
        fs::create_dir(linked.join("deep")).unwrap();
        std::os::unix::fs::symlink("../a.txt", linked.join("deep").join("in")).unwrap();
        assert_eq!(compress_tool(&[linked.to_string_lossy().to_string()]), BSDTAR);
        // 多选本来就走 bsdtar。
        assert_eq!(
            compress_tool(&[
                plain.to_string_lossy().to_string(),
                linked.to_string_lossy().to_string()
            ]),
            BSDTAR
        );
    }

    #[test]
    fn resource_fork_sibling_is_named_after_the_zip() {
        assert_eq!(
            rsrc_path(Path::new("/tmp/设计稿.zip")),
            PathBuf::from("/tmp/._设计稿.zip")
        );
    }

    #[test]
    fn single_file_compression_stays_on_ditto() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("a.txt");
        fs::write(&file, b"a").unwrap();
        assert_eq!(compress_tool(&[file.to_string_lossy().to_string()]), DITTO);
    }

    #[test]
    fn recognizes_archive_suffixes_longest_first() {
        assert!(is_supported("设计稿.ZIP"));
        assert!(is_supported("备份.tar.gz"));
        assert!(!is_supported("a.txt"));
        assert!(!is_supported("7z-not-yet"));
        assert_eq!(stem_of("设计稿.tar.gz"), "设计稿");
        assert_eq!(stem_of("a.ZIP"), "a");
        assert_eq!(stem_of("noext"), "noext");
    }

    #[test]
    fn member_scan_rejects_traversal_and_absolute_paths() {
        assert!(scan(&["ok/a.txt"]).is_ok());
        assert!(scan(&["../e.txt"]).is_err());
        assert!(scan(&["dir/../../e.txt"]).is_err());
        assert!(scan(&["/abs.txt"]).is_err());
        assert!(scan(&["a/../b"]).is_err());
        // 中间带点的普通名字不算越界
        assert!(scan(&["a..b/c"]).is_ok());
    }

    #[test]
    fn strip_only_for_a_single_top_level_directory() {
        assert!(scan(&["dir/", "dir/a.txt", "dir/b.txt"]).unwrap().strip);
        // 顶层散文件：不剥
        assert!(!scan(&["a.txt", "b.txt"]).unwrap().strip);
        // 两个顶层目录：不剥
        assert!(!scan(&["d1/a", "d2/b"]).unwrap().strip);
        // 只有一条目录条目：剥了什么都不剩
        assert!(!scan(&["dir/"]).unwrap().strip);
        // `./` 前缀先归一化
        assert!(scan(&["./dir/a.txt", "./dir/b.txt"]).unwrap().strip);
    }

    #[test]
    fn macosx_entries_are_not_members() {
        let result = scan(&["__MACOSX/", "__MACOSX/._a.txt", "a.txt"]).unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.single.as_deref(), Some("a.txt"));
        assert!(!result.strip);
    }

    #[test]
    fn single_member_archive_lands_in_a_folder_named_after_the_member() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("日志.log");
        fs::write(&file, b"lines").unwrap();

        let dest = root.path().to_str().unwrap();
        let created = compress(&[file.to_string_lossy().to_string()], dest, &ctx()).unwrap();
        let out = extract(&created[0], &ctx()).unwrap();
        assert!(Path::new(&out[0]).ends_with("日志"), "{}", out[0]);
        assert_eq!(fs::read_to_string(Path::new(&out[0]).join("日志.log")).unwrap(), "lines");
    }

    #[test]
    fn compress_single_dir_then_extract_round_trips() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("demo");
        fs::create_dir_all(src.join("子目录")).unwrap();
        fs::write(src.join("a.txt"), b"hello").unwrap();
        fs::write(src.join("子目录/b.txt"), "中文".as_bytes()).unwrap();

        let dest = root.path().to_str().unwrap();
        let created = compress(&[src.to_string_lossy().to_string()], dest, &ctx()).unwrap();
        assert!(Path::new(&created[0]).exists());
        assert!(created[0].ends_with("demo.zip"));

        let out = extract(&created[0], &ctx()).unwrap();
        // 源目录还占着 demo，落点自动变成「demo 2」；剥掉唯一顶层目录后内容直接在这一层。
        assert!(Path::new(&out[0]).is_dir());
        assert_eq!(fs::read_to_string(Path::new(&out[0]).join("a.txt")).unwrap(), "hello");
        assert_eq!(
            fs::read_to_string(Path::new(&out[0]).join("子目录/b.txt")).unwrap(),
            "中文"
        );
    }

    #[test]
    fn compress_multiple_sources_keeps_basenames() {
        let root = tempfile::tempdir().unwrap();
        let a = root.path().join("甲");
        let b = root.path().join("乙.txt");
        fs::create_dir(&a).unwrap();
        fs::write(a.join("x.txt"), b"x").unwrap();
        fs::write(&b, b"y").unwrap();

        let dest = root.path().to_str().unwrap();
        let sources = [a.to_string_lossy().to_string(), b.to_string_lossy().to_string()];
        let created = compress(&sources, dest, &ctx()).unwrap();
        assert!(created[0].ends_with("归档.zip"));

        let out = extract(&created[0], &ctx()).unwrap();
        assert!(Path::new(&out[0]).join("甲/x.txt").exists());
        assert!(Path::new(&out[0]).join("乙.txt").exists());
    }

    #[test]
    fn progress_carries_the_item_being_created() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("big");
        fs::create_dir(&src).unwrap();
        fs::write(src.join("data.bin"), vec![7u8; 2 * 1024 * 1024]).unwrap();
        let dest = root.path().to_str().unwrap();

        let (ctx, events) = collecting_ctx();
        let created = compress(&[src.to_string_lossy().to_string()], dest, &ctx).unwrap();
        let seen = progress_of(&events);
        // 前端靠 target 找到「正在写的那一行」，所以每条进度都要带着它。
        assert!(seen.iter().all(|p| p.target.as_deref() == Some(created[0].as_str())));
        // 压缩没有总数：末条是最终字节数、total 为 0（前端当作不定式）。
        let last = seen.last().unwrap();
        assert_eq!(last.total, 0);
        assert_eq!(last.done, fs::metadata(&created[0]).unwrap().len());
        assert!(last.done > 0);

        let (ctx, events) = collecting_ctx();
        let out = extract(&created[0], &ctx).unwrap();
        let seen = progress_of(&events);
        // 扫描阶段还不知道落点，之后每一条都指着新建的那个目录。
        assert!(seen.first().unwrap().target.is_none());
        let last = seen.last().unwrap();
        assert_eq!(last.target.as_deref(), Some(out[0].as_str()));
        assert_eq!(last.done, last.total);
        assert!(last.total > 0);
    }

    #[test]
    fn refuses_to_put_archive_inside_its_source() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("outer");
        let inner = src.join("inner");
        fs::create_dir_all(&inner).unwrap();
        let error = compress(&[src.to_string_lossy().to_string()], inner.to_str().unwrap(), &ctx()).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidPath);
    }
}
