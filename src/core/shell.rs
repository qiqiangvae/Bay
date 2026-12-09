//! Shell 工具箱：zsh / bash / fish 启动文件的整文件编辑、事务保存与历史快照。
//!
//! 每次保存把编辑后的整份文本交给 Rust：先比对扫描时的哈希，再语法检查、原子替换，
//! 最后起一个临时 shell 做健康探针，探针失败就恢复上一版。历史按文件留最近 50 份，
//! 手动固定的基线永久保留；恢复只有整份文件一种。

use crate::core::error::{ErrorCode, FsError};
use crate::core::ops::now_ms;
use crate::i18n::t;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

pub const MAX_BYTES: usize = 1024 * 1024;
const KEEP_VERSIONS: usize = 50;
const MAX_DIFF_ROWS: usize = 240;
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);
const SYNTAX_TIMEOUT: Duration = Duration::from_secs(3);
const DIAG_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellFile {
    pub path: String,
    pub display: String,
    pub phase: String,
    pub exists: bool,
    pub mtime_ms: i64,
    /// 扫描时的 FNV 哈希；保存前原样带回，Rust 用它发现外部修改。
    #[serde(default)]
    pub hash: String,
    /// 文件全文。前端编辑的就是这一份，保存时整份写回。
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellInfo {
    pub id: String,
    pub label: String,
    pub default: bool,
    pub binary: String,
    pub files: Vec<ShellFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellScan {
    pub default_shell: String,
    pub shells: Vec<ShellInfo>,
    #[serde(default)]
    pub problems: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffRow {
    /// add / del / ctx
    pub kind: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Revision {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub shell: String,
    /// 展示路径（`~/.zshrc`）；还原时按 shell 重新解析真实路径。
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub ts: i64,
    /// save / external / baseline / restore / failed
    #[serde(default)]
    pub trigger: String,
    #[serde(default)]
    pub add: i64,
    #[serde(default)]
    pub del: i64,
    #[serde(default)]
    pub probe_ms: i64,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default = "yes")]
    pub ok: bool,
    #[serde(default)]
    pub error: String,
    #[serde(default)]
    pub diff: Vec<DiffRow>,
    #[serde(default)]
    pub snapshot: Option<String>,
    #[serde(default)]
    pub hash: String,
    #[serde(default)]
    pub absent: bool,
    /// 由 `history_list` 现算：同一文件最新一条成功版本。
    #[serde(default)]
    pub current: bool,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct HistoryIndex {
    #[serde(default = "history_version")]
    version: u32,
    #[serde(default)]
    revisions: Vec<Revision>,
}

fn history_version() -> u32 {
    1
}

impl Default for HistoryIndex {
    fn default() -> Self {
        Self { version: 1, revisions: Vec::new() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyntaxIssue {
    pub file: String,
    pub ok: bool,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretIssue {
    pub file: String,
    pub line: i64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellDiag {
    pub startup_ms: i64,
    pub startup_ok: bool,
    pub startup_error: String,
    pub path_total: i64,
    pub path_dups: Vec<String>,
    pub syntax: Vec<SyntaxIssue>,
    pub secrets: Vec<SecretIssue>,
}

pub struct ApplyRequest {
    pub shell: String,
    pub file: String,
    pub expected_hash: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyOutcome {
    pub scan: ShellScan,
    pub history: Vec<Revision>,
    pub probe_ms: i64,
}

#[derive(Clone, Copy)]
struct FileDef {
    rel: &'static str,
    phase: &'static str,
}

const ZSH_FILES: &[FileDef] = &[
    FileDef { rel: "~/.zshenv", phase: "all" },
    FileDef { rel: "~/.zprofile", phase: "login" },
    FileDef { rel: "~/.zshrc", phase: "interactive" },
    FileDef { rel: "~/.zlogin", phase: "login" },
];

const BASH_FILES: &[FileDef] = &[
    FileDef { rel: "~/.bash_profile", phase: "login" },
    FileDef { rel: "~/.bashrc", phase: "interactive" },
    FileDef { rel: "~/.profile", phase: "fallback" },
];

const FISH_FILES: &[FileDef] = &[
    FileDef { rel: "~/.config/fish/config.fish", phase: "all" },
    FileDef { rel: "~/.config/fish/conf.d/bay.fish", phase: "snippet" },
];

fn files_for(shell: &str) -> &'static [FileDef] {
    match shell {
        "bash" => BASH_FILES,
        "fish" => FISH_FILES,
        _ => ZSH_FILES,
    }
}

fn find_file(shell: &str, display: &str) -> Option<&'static FileDef> {
    files_for(shell).iter().find(|def| def.rel == display)
}

fn to_path(home: &Path, display: &str) -> PathBuf {
    home.join(display.trim_start_matches("~/"))
}

fn shell_binary(shell: &str) -> &'static str {
    // GUI 应用从 Finder 启动时 PATH 很窄，Homebrew 的 fish 不在里面；
    // 先按常见绝对路径找，找不到再交给 PATH。
    match shell {
        "fish" => {
            for candidate in ["/opt/homebrew/bin/fish", "/usr/local/bin/fish", "/opt/local/bin/fish"] {
                if Path::new(candidate).exists() {
                    return candidate;
                }
            }
            "fish"
        }
        "bash" => {
            if Path::new("/bin/bash").exists() {
                "/bin/bash"
            } else {
                "bash"
            }
        }
        _ => {
            if Path::new("/bin/zsh").exists() {
                "/bin/zsh"
            } else {
                "zsh"
            }
        }
    }
}

fn shell_label(shell: &str) -> &'static str {
    match shell {
        "bash" => "bash",
        "fish" => "fish",
        _ => "zsh",
    }
}

fn hash(text: &str) -> String {
    let mut value: u64 = 0xcbf29ce484222325;
    for byte in text.as_bytes() {
        value ^= u64::from(*byte);
        value = value.wrapping_mul(0x100000001b3);
    }
    format!("{value:016x}")
}

fn read_optional(path: &Path) -> Result<Option<String>, FsError> {
    match fs::read(path) {
        Ok(bytes) => {
            if bytes.len() > MAX_BYTES {
                return Err(FsError::new(
                    ErrorCode::TooLarge,
                    t("文件超过 {limit} KiB，Shell 工具不接管", &[("limit", &(MAX_BYTES / 1024).to_string())]),
                    path.to_str(),
                ));
            }
            String::from_utf8(bytes).map(Some).map_err(|_| {
                FsError::new(ErrorCode::NotText, t("Shell 启动文件不是 UTF-8 文本", &[]), path.to_str())
            })
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(FsError::from_io(&err, path.to_str())),
    }
}

fn mtime_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

pub fn scan(home: &Path, default_shell: &str) -> ShellScan {
    let default_shell = normalize_shell(default_shell);
    let mut problems = Vec::new();
    let mut shells = Vec::new();
    for id in ["zsh", "bash", "fish"] {
        let files = files_for(id)
            .iter()
            .map(|def| {
                let path = to_path(home, def.rel);
                let mut file = ShellFile {
                    exists: path.exists(),
                    mtime_ms: mtime_ms(&path),
                    path: path.to_string_lossy().to_string(),
                    display: def.rel.to_string(),
                    phase: def.phase.to_string(),
                    hash: hash(""),
                    text: String::new(),
                    error: String::new(),
                };
                match read_optional(&path) {
                    Ok(Some(text)) => {
                        file.hash = hash(&text);
                        file.text = text;
                    }
                    Ok(None) => {}
                    Err(err) => {
                        file.error = err.message.clone();
                        problems.push(format!("{}: {}", file.display, err.message));
                    }
                }
                file
            })
            .collect::<Vec<_>>();
        shells.push(ShellInfo {
            id: id.to_string(),
            label: shell_label(id).to_string(),
            default: id == default_shell,
            binary: shell_binary(id).to_string(),
            files,
        });
    }
    ShellScan { default_shell, shells, problems }
}

fn normalize_shell(value: &str) -> String {
    let name = Path::new(value)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(value);
    match name {
        "bash" => "bash".to_string(),
        "fish" => "fish".to_string(),
        "zsh" | "zsh-5.9" | "zsh-5.8" => "zsh".to_string(),
        _ => {
            if name.starts_with("bash") {
                "bash".to_string()
            } else if name.starts_with("fish") {
                "fish".to_string()
            } else {
                "zsh".to_string()
            }
        }
    }
}

pub fn default_shell() -> String {
    normalize_shell(&std::env::var("SHELL").unwrap_or_default())
}

fn history_path(dir: &Path) -> PathBuf {
    dir.join("index.json")
}

fn read_index(dir: &Path) -> HistoryIndex {
    fs::read(history_path(dir))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<HistoryIndex>(&bytes).ok())
        .filter(|index| index.version == 1)
        .unwrap_or_default()
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), FsError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| FsError::from_io(&err, parent.to_str()))?;
    }
    let tmp = path.with_extension(format!("tmp-{}", now_ms()));
    fs::write(&tmp, bytes).map_err(|err| FsError::from_io(&err, tmp.to_str()))?;
    if let Ok(file) = fs::File::open(&tmp) {
        let _ = file.sync_all();
    }
    fs::rename(&tmp, path).map_err(|err| {
        let _ = fs::remove_file(&tmp);
        FsError::from_io(&err, path.to_str())
    })
}

fn write_index(dir: &Path, index: &HistoryIndex) -> Result<(), FsError> {
    let bytes = serde_json::to_vec_pretty(index).map_err(|err| {
        FsError::new(ErrorCode::Io, err.to_string(), dir.to_str())
    })?;
    write_atomic(&history_path(dir), &bytes)
}

fn snapshot_path(dir: &Path, name: &str) -> PathBuf {
    dir.join("snapshots").join(name)
}

fn new_id(index: &HistoryIndex) -> String {
    let base = now_ms();
    let mut id = base.to_string();
    let mut n = 1;
    while index.revisions.iter().any(|rev| rev.id == id) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}

fn write_file_sync(path: &Path, bytes: &[u8]) -> Result<(), FsError> {
    fs::write(path, bytes).map_err(|err| FsError::from_io(&err, path.to_str()))?;
    if let Ok(file) = fs::File::open(path) {
        let _ = file.sync_all();
    }
    Ok(())
}

fn record(dir: &Path, index: &mut HistoryIndex, mut rev: Revision, content: Option<&str>) -> Result<(), FsError> {
    if rev.id.is_empty() {
        rev.id = new_id(index);
    }
    if let Some(content) = content {
        let name = format!("{}.txt", rev.id);
        let file = snapshot_path(dir, &name);
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent).map_err(|err| FsError::from_io(&err, parent.to_str()))?;
        }
        write_file_sync(&file, content.as_bytes())?;
        rev.snapshot = Some(name);
    }
    index.revisions.insert(0, rev);
    prune(dir, index);
    write_index(dir, index)
}

fn prune(dir: &Path, index: &mut HistoryIndex) {
    let mut counts: HashMap<(String, String), usize> = HashMap::new();
    let mut keep: HashSet<String> = HashSet::new();
    for rev in &index.revisions {
        if rev.pinned {
            keep.insert(rev.id.clone());
            continue;
        }
        let count = counts.entry((rev.shell.clone(), rev.file.clone())).or_insert(0);
        if *count < KEEP_VERSIONS {
            keep.insert(rev.id.clone());
            *count += 1;
        }
    }
    for rev in &index.revisions {
        if keep.contains(&rev.id) {
            continue;
        }
        if let Some(name) = &rev.snapshot {
            let _ = fs::remove_file(snapshot_path(dir, name));
        }
    }
    index.revisions.retain(|rev| keep.contains(&rev.id));
}

fn load_snapshot(dir: &Path, rev: &Revision) -> Result<Option<String>, FsError> {
    if rev.absent {
        return Ok(None);
    }
    let Some(name) = &rev.snapshot else {
        return Ok(None);
    };
    let path = snapshot_path(dir, name);
    fs::read_to_string(&path).map(Some).map_err(|err| {
        FsError::new(
            ErrorCode::NotFound,
            t("历史版本的内容读不出来：{err}", &[("err", &err.to_string())]),
            path.to_str(),
        )
    })
}

pub fn history_list(dir: &Path, shell: &str) -> Vec<Revision> {
    let mut revisions = read_index(dir)
        .revisions
        .into_iter()
        .filter(|rev| rev.shell == shell)
        .collect::<Vec<_>>();
    revisions.sort_by(|a, b| b.ts.cmp(&a.ts).then_with(|| b.id.cmp(&a.id)));
    let mut current: HashSet<String> = HashSet::new();
    for rev in &mut revisions {
        rev.current = false;
        if rev.ok && current.insert(rev.file.clone()) {
            rev.current = true;
        }
    }
    revisions
}

pub fn history_pin(dir: &Path, id: &str, pinned: bool) -> Result<(), FsError> {
    let mut index = read_index(dir);
    let rev = index
        .revisions
        .iter_mut()
        .find(|rev| rev.id == id)
        .ok_or_else(|| FsError::new(ErrorCode::NotFound, t("历史版本不存在", &[]), None))?;
    rev.pinned = pinned;
    write_index(dir, &index)
}

fn latest_for<'a>(index: &'a HistoryIndex, shell: &str, file: &str) -> Option<&'a Revision> {
    index
        .revisions
        .iter()
        .filter(|rev| rev.shell == shell && rev.file == file && rev.ok)
        .max_by_key(|rev| rev.ts)
}

fn ensure_snapshots(
    dir: &Path,
    index: &mut HistoryIndex,
    shell: &str,
    file: &str,
    current: Option<&str>,
    current_hash: &str,
) -> Result<(), FsError> {
    let latest = latest_for(index, shell, file).cloned();
    match latest {
        None => {
            let rev = Revision {
                id: String::new(),
                shell: shell.to_string(),
                file: file.to_string(),
                ts: now_ms(),
                trigger: "baseline".to_string(),
                add: 0,
                del: 0,
                probe_ms: 0,
                pinned: true,
                ok: true,
                error: String::new(),
                diff: Vec::new(),
                snapshot: None,
                hash: current_hash.to_string(),
                absent: current.is_none(),
                current: false,
            };
            record(dir, index, rev, current)
        }
        Some(rev) if rev.hash != current_hash || rev.absent != current.is_none() => {
            let next = Revision {
                id: String::new(),
                shell: shell.to_string(),
                file: file.to_string(),
                ts: now_ms(),
                trigger: "external".to_string(),
                add: 0,
                del: 0,
                probe_ms: 0,
                pinned: false,
                ok: true,
                error: String::new(),
                diff: Vec::new(),
                snapshot: None,
                hash: current_hash.to_string(),
                absent: current.is_none(),
                current: false,
            };
            record(dir, index, next, current)
        }
        Some(_) => Ok(()),
    }
}

#[derive(Debug, Clone)]
struct RunResult {
    ok: bool,
    stdout: String,
    stderr: String,
    elapsed_ms: i64,
}

fn run_process(binary: &str, args: &[&str], timeout: Duration) -> Result<RunResult, FsError> {
    let started = Instant::now();
    let mut child = Command::new(binary)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|err| {
            if err.kind() == std::io::ErrorKind::NotFound {
                FsError::new(ErrorCode::NotFound, t("没有安装这个 shell：{shell}", &[("shell", binary)]), None)
            } else {
                FsError::new(ErrorCode::Io, err.to_string(), None)
            }
        })?;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut stdout = String::new();
                let mut stderr = String::new();
                if let Some(mut pipe) = child.stdout.take() {
                    let _ = pipe.read_to_string(&mut stdout);
                }
                if let Some(mut pipe) = child.stderr.take() {
                    let _ = pipe.read_to_string(&mut stderr);
                }
                if stderr.len() > 4096 {
                    stderr.truncate(4096);
                }
                return Ok(RunResult {
                    ok: status.success(),
                    stdout: stdout.trim().to_string(),
                    stderr: stderr.trim().to_string(),
                    elapsed_ms: started.elapsed().as_millis() as i64,
                });
            }
            Ok(None) if started.elapsed() < timeout => std::thread::sleep(Duration::from_millis(20)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(FsError::new(
                    ErrorCode::Io,
                    t("启动 {shell} 超时（{seconds} 秒）", &[("shell", binary), ("seconds", &timeout.as_secs().to_string())]),
                    None,
                ));
            }
            Err(err) => return Err(FsError::new(ErrorCode::Io, err.to_string(), None)),
        }
    }
}

fn syntax_check(shell: &str, text: &str, target: &Path) -> Result<(), FsError> {
    let binary = shell_binary(shell);
    let parent = target.parent().unwrap_or_else(|| Path::new("/tmp"));
    fs::create_dir_all(parent).map_err(|err| FsError::from_io(&err, parent.to_str()))?;
    let mut temp = parent.join(format!(".bay-shell-syntax-{}-{}.tmp", std::process::id(), now_ms()));
    let mut n = 1;
    while temp.exists() {
        temp = parent.join(format!(".bay-shell-syntax-{}-{}-{n}.tmp", std::process::id(), now_ms()));
        n += 1;
    }
    fs::write(&temp, text).map_err(|err| FsError::from_io(&err, temp.to_str()))?;
    let result = run_process(binary, &["-n", temp.to_string_lossy().as_ref()], SYNTAX_TIMEOUT);
    let _ = fs::remove_file(&temp);
    let result = result?;
    if result.ok {
        Ok(())
    } else {
        let detail = if result.stderr.is_empty() { result.stdout } else { result.stderr };
        Err(FsError::new(
            ErrorCode::Io,
            t("语法检查没通过：{detail}", &[("detail", &detail)]),
            target.to_str(),
        ))
    }
}

fn probe(shell: &str, target: &Path, override_binary: Option<&str>) -> Result<i64, FsError> {
    let binary = override_binary.unwrap_or_else(|| shell_binary(shell));
    let name = target
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("");
    let interactive = shell == "fish" || name == ".zshrc" || name == ".bashrc";
    let args: &[&str] = if interactive {
        &["-i", "-c", "exit"]
    } else {
        &["-l", "-c", "exit"]
    };
    let result = run_process(binary, args, PROBE_TIMEOUT)?;
    if result.ok {
        Ok(result.elapsed_ms)
    } else {
        let detail = if result.stderr.is_empty() { result.stdout } else { result.stderr };
        Err(FsError::new(
            ErrorCode::Io,
            t("新开的 {shell} 没能正常启动：{detail}", &[("shell", binary), ("detail", &detail)]),
            target.to_str(),
        ))
    }
}

fn resolve_write_target(path: &Path) -> PathBuf {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()),
        _ => path.to_path_buf(),
    }
}

fn write_target(path: &Path, text: &str) -> Result<(), FsError> {
    let target = resolve_write_target(path);
    let parent = target.parent().ok_or_else(|| {
        FsError::new(ErrorCode::InvalidPath, t("路径缺少父目录", &[]), target.to_str())
    })?;
    fs::create_dir_all(parent).map_err(|err| FsError::from_io(&err, parent.to_str()))?;
    let existing = fs::metadata(&target).ok();
    let temp = target.with_file_name(format!(".bay-shell-{}-{}.tmp", std::process::id(), now_ms()));
    fs::write(&temp, text).map_err(|err| FsError::from_io(&err, temp.to_str()))?;
    if let Some(meta) = existing {
        let _ = fs::set_permissions(&temp, meta.permissions());
    }
    if let Ok(file) = fs::File::open(&temp) {
        let _ = file.sync_all();
    }
    fs::rename(&temp, &target).map_err(|err| {
        let _ = fs::remove_file(&temp);
        FsError::from_io(&err, target.to_str())
    })?;
    if let Ok(dir) = fs::File::open(parent) {
        let _ = dir.sync_all();
    }
    Ok(())
}

fn remove_target(path: &Path) -> Result<(), FsError> {
    let target = resolve_write_target(path);
    match fs::remove_file(&target) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(FsError::from_io(&err, target.to_str())),
    }
}

/// 把文件写回上一版：内容为 None 表示删掉这个文件。
fn restore_text(path: &Path, text: Option<&str>) -> Result<(), FsError> {
    match text {
        Some(text) => write_target(path, text),
        None => remove_target(path),
    }
}

/// 行级 diff。中间段做 LCS；过长时退回整段替换，保证大文件也能很快给出结果。
fn diff_lines(before: &str, after: &str) -> (Vec<DiffRow>, i64, i64) {
    let a: Vec<&str> = before.lines().collect();
    let b: Vec<&str> = after.lines().collect();
    let mut prefix = 0usize;
    while prefix < a.len() && prefix < b.len() && a[prefix] == b[prefix] {
        prefix += 1;
    }
    let mut suffix = 0usize;
    while suffix < a.len().saturating_sub(prefix)
        && suffix < b.len().saturating_sub(prefix)
        && a[a.len() - 1 - suffix] == b[b.len() - 1 - suffix]
    {
        suffix += 1;
    }
    let a_mid = &a[prefix..a.len() - suffix];
    let b_mid = &b[prefix..b.len() - suffix];
    let mut ops: Vec<(char, &str)> = Vec::new();
    if a_mid.len().saturating_mul(b_mid.len()) <= 4_000_000 {
        let n = a_mid.len();
        let m = b_mid.len();
        let mut dp = vec![vec![0u32; m + 1]; n + 1];
        for i in (0..n).rev() {
            for j in (0..m).rev() {
                dp[i][j] = if a_mid[i] == b_mid[j] {
                    dp[i + 1][j + 1] + 1
                } else {
                    dp[i + 1][j].max(dp[i][j + 1])
                };
            }
        }
        let (mut i, mut j) = (0usize, 0usize);
        while i < n && j < m {
            if a_mid[i] == b_mid[j] {
                ops.push((' ', a_mid[i]));
                i += 1;
                j += 1;
            } else if dp[i + 1][j] >= dp[i][j + 1] {
                ops.push(('-', a_mid[i]));
                i += 1;
            } else {
                ops.push(('+', b_mid[j]));
                j += 1;
            }
        }
        while i < n {
            ops.push(('-', a_mid[i]));
            i += 1;
        }
        while j < m {
            ops.push(('+', b_mid[j]));
            j += 1;
        }
    } else {
        for line in a_mid {
            ops.push(('-', line));
        }
        for line in b_mid {
            ops.push(('+', line));
        }
    }

    let mut add = 0i64;
    let mut del = 0i64;
    for (kind, _) in &ops {
        match kind {
            '+' => add += 1,
            '-' => del += 1,
            _ => {}
        }
    }
    if add == 0 && del == 0 {
        return (Vec::new(), 0, 0);
    }

    let mut rows: Vec<DiffRow> = Vec::new();
    let mut truncated = false;
    let mut i = 0usize;
    while i < ops.len() {
        if ops[i].0 == ' ' {
            let mut j = i;
            while j < ops.len() && ops[j].0 == ' ' {
                j += 1;
            }
            let run = j - i;
            if run > 6 && i > 0 && j < ops.len() {
                for index in [i, i + 1] {
                    if rows.len() < MAX_DIFF_ROWS {
                        rows.push(DiffRow { kind: "ctx".to_string(), text: ops[index].1.to_string() });
                    } else {
                        truncated = true;
                    }
                }
                if rows.len() < MAX_DIFF_ROWS {
                    rows.push(DiffRow { kind: "ctx".to_string(), text: "…".to_string() });
                } else {
                    truncated = true;
                }
                for index in [j - 2, j - 1] {
                    if rows.len() < MAX_DIFF_ROWS {
                        rows.push(DiffRow { kind: "ctx".to_string(), text: ops[index].1.to_string() });
                    } else {
                        truncated = true;
                    }
                }
            } else {
                for index in i..j {
                    if rows.len() < MAX_DIFF_ROWS {
                        rows.push(DiffRow { kind: "ctx".to_string(), text: ops[index].1.to_string() });
                    } else {
                        truncated = true;
                    }
                }
            }
            i = j;
        } else {
            if rows.len() < MAX_DIFF_ROWS {
                rows.push(DiffRow {
                    kind: if ops[i].0 == '+' { "add" } else { "del" }.to_string(),
                    text: ops[i].1.to_string(),
                });
            } else {
                truncated = true;
            }
            i += 1;
        }
    }
    if truncated && rows.last().map(|row| row.text.as_str()) != Some("…") {
        if rows.len() >= MAX_DIFF_ROWS {
            rows.pop();
        }
        rows.push(DiffRow { kind: "ctx".to_string(), text: "…".to_string() });
    }
    let mut out: Vec<DiffRow> = Vec::new();
    let before_start = prefix.saturating_sub(2);
    for line in &a[before_start..prefix] {
        out.push(DiffRow { kind: "ctx".to_string(), text: (*line).to_string() });
    }
    out.extend(rows);
    let after_start = a.len() - suffix;
    if out.last().map(|row| row.text.as_str()) != Some("…") {
        let after_end = (after_start + 2).min(a.len());
        for line in &a[after_start..after_end] {
            out.push(DiffRow { kind: "ctx".to_string(), text: (*line).to_string() });
        }
    }
    if out.len() > MAX_DIFF_ROWS {
        out.truncate(MAX_DIFF_ROWS - 1);
        out.push(DiffRow { kind: "ctx".to_string(), text: "…".to_string() });
    }
    (out, add, del)
}

fn build_outcome(home: &Path, history_dir: &Path, shell: &str, default: &str, probe_ms: i64) -> ApplyOutcome {
    ApplyOutcome {
        scan: scan(home, default),
        history: history_list(history_dir, shell),
        probe_ms,
    }
}

/// 保存整份文件：快照 → 语法检查 → 原子写入 → 健康探针（失败回滚）。
pub fn apply(
    home: &Path,
    history_dir: &Path,
    req: &ApplyRequest,
    default: &str,
) -> Result<ApplyOutcome, FsError> {
    apply_inner(home, history_dir, req, default, None)
}

fn failed_revision(shell: &str, display: &str, before_hash: &str, absent: bool, err: &FsError) -> Revision {
    Revision {
        id: String::new(),
        shell: shell.to_string(),
        file: display.to_string(),
        ts: now_ms(),
        trigger: "failed".to_string(),
        add: 0,
        del: 0,
        probe_ms: 0,
        pinned: false,
        ok: false,
        error: err.message.clone(),
        diff: Vec::new(),
        snapshot: None,
        hash: before_hash.to_string(),
        absent,
        current: false,
    }
}

fn apply_inner(
    home: &Path,
    history_dir: &Path,
    req: &ApplyRequest,
    default: &str,
    probe_binary: Option<&str>,
) -> Result<ApplyOutcome, FsError> {
    if find_file(&req.shell, &req.file).is_none() {
        return Err(FsError::new(ErrorCode::InvalidPath, t("不认识这个 Shell 文件", &[]), None));
    }
    let path = to_path(home, &req.file);
    let before = read_optional(&path)?;
    let before_text = before.clone().unwrap_or_default();
    let before_hash = hash(&before_text);
    if req.expected_hash != before_hash {
        return Err(FsError::new(
            ErrorCode::Conflict,
            t("文件已被外部修改，先刷新再保存", &[]),
            path.to_str(),
        ));
    }
    if req.text.len() > MAX_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t("写回后文件超过 {limit} KiB，已取消", &[("limit", &(MAX_BYTES / 1024).to_string())]),
            path.to_str(),
        ));
    }
    let mut index = read_index(history_dir);
    ensure_snapshots(history_dir, &mut index, &req.shell, &req.file, before.as_deref(), &before_hash)?;

    let after = req.text.clone();
    if after == before_text {
        return Ok(build_outcome(home, history_dir, &req.shell, default, 0));
    }
    if let Err(err) = syntax_check(&req.shell, &after, &path) {
        let rev = failed_revision(&req.shell, &req.file, &before_hash, before.is_none(), &err);
        let _ = record(history_dir, &mut index, rev, None);
        return Err(err);
    }

    write_target(&path, &after)?;
    let probe = probe(&req.shell, &path, probe_binary);
    let probe_ms = match probe {
        Ok(ms) => ms,
        Err(err) => {
            let _ = restore_text(&path, before.as_deref());
            let rev = failed_revision(&req.shell, &req.file, &before_hash, before.is_none(), &err);
            let _ = record(history_dir, &mut index, rev, None);
            return Err(FsError::new(
                ErrorCode::Io,
                t("健康检查失败，已恢复上一版：{err}", &[("err", &err.message)]),
                path.to_str(),
            ));
        }
    };

    let (diff, add, del) = diff_lines(&before_text, &after);
    let rev = Revision {
        id: String::new(),
        shell: req.shell.clone(),
        file: req.file.clone(),
        ts: now_ms(),
        trigger: "save".to_string(),
        add,
        del,
        probe_ms,
        pinned: false,
        ok: true,
        error: String::new(),
        diff,
        snapshot: None,
        hash: hash(&after),
        absent: false,
        current: false,
    };
    record(history_dir, &mut index, rev, Some(&after))?;
    Ok(build_outcome(home, history_dir, &req.shell, default, probe_ms))
}

/// 恢复到某个历史版本：整份文件替换；`None` 表示回到文件当时不存在的状态。
pub fn restore(
    home: &Path,
    history_dir: &Path,
    shell: &str,
    revision_id: &str,
    expected_hash: &str,
    default: &str,
) -> Result<ApplyOutcome, FsError> {
    restore_inner(home, history_dir, shell, revision_id, expected_hash, default, None)
}

fn restore_inner(
    home: &Path,
    history_dir: &Path,
    shell: &str,
    revision_id: &str,
    expected_hash: &str,
    default: &str,
    probe_binary: Option<&str>,
) -> Result<ApplyOutcome, FsError> {
    let mut index = read_index(history_dir);
    let rev = index
        .revisions
        .iter()
        .find(|rev| rev.id == revision_id && rev.shell == shell && rev.ok)
        .cloned()
        .ok_or_else(|| FsError::new(ErrorCode::NotFound, t("历史版本不存在", &[]), None))?;
    if find_file(shell, &rev.file).is_none() {
        return Err(FsError::new(
            ErrorCode::InvalidPath,
            t("这个版本不属于当前 Shell", &[]),
            None,
        ));
    }
    let path = to_path(home, &rev.file);
    let before = read_optional(&path)?;
    let before_text = before.clone().unwrap_or_default();
    let before_hash = hash(&before_text);
    if expected_hash != before_hash {
        return Err(FsError::new(
            ErrorCode::Conflict,
            t("文件已被外部修改，先刷新再恢复", &[]),
            path.to_str(),
        ));
    }
    ensure_snapshots(history_dir, &mut index, shell, &rev.file, before.as_deref(), &before_hash)?;

    let after = load_snapshot(history_dir, &rev)?;
    if after.as_ref().map(|text| text.len()).unwrap_or(0) > MAX_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t("恢复后文件超过 {limit} KiB，已取消", &[("limit", &(MAX_BYTES / 1024).to_string())]),
            path.to_str(),
        ));
    }
    if after.as_deref() == before.as_deref() {
        return Ok(build_outcome(home, history_dir, shell, default, 0));
    }
    if let Some(text) = &after {
        syntax_check(shell, text, &path)?;
    }
    restore_text(&path, after.as_deref())?;
    let probe_ms = match probe(shell, &path, probe_binary) {
        Ok(ms) => ms,
        Err(err) => {
            let _ = restore_text(&path, before.as_deref());
            return Err(FsError::new(
                ErrorCode::Io,
                t("健康检查失败，已恢复上一版：{err}", &[("err", &err.message)]),
                path.to_str(),
            ));
        }
    };
    let after_text = after.clone().unwrap_or_default();
    let (diff, add, del) = diff_lines(&before_text, &after_text);
    let new_rev = Revision {
        id: String::new(),
        shell: shell.to_string(),
        file: rev.file.clone(),
        ts: now_ms(),
        trigger: "restore".to_string(),
        add,
        del,
        probe_ms,
        pinned: false,
        ok: true,
        error: String::new(),
        diff,
        snapshot: None,
        hash: hash(&after_text),
        absent: after.is_none(),
        current: false,
    };
    record(history_dir, &mut index, new_rev, after.as_deref())?;
    Ok(build_outcome(home, history_dir, shell, default, probe_ms))
}

/// 诊断：启动耗时、PATH、语法与明文密钥。会真的跑一次用户配置，只在用户点开诊断时调用。
pub fn diagnose(home: &Path, shell: &str) -> Result<ShellDiag, FsError> {
    if !matches!(shell, "zsh" | "bash" | "fish") {
        return Err(FsError::new(ErrorCode::InvalidPath, t("不认识这个 Shell", &[]), None));
    }
    let binary = shell_binary(shell);
    let mut startup_ms = 0i64;
    let mut startup_ok = false;
    let mut startup_error = String::new();
    let mut samples = Vec::new();
    for _ in 0..3 {
        match run_process(binary, &["-i", "-l", "-c", "exit"], DIAG_TIMEOUT) {
            Ok(result) if result.ok => {
                startup_ok = true;
                samples.push(result.elapsed_ms);
            }
            Ok(result) => {
                startup_error = if result.stderr.is_empty() { result.stdout } else { result.stderr };
            }
            Err(err) => startup_error = err.message,
        }
    }
    if !samples.is_empty() {
        samples.sort_unstable();
        startup_ms = samples[samples.len() / 2];
    }

    let path_cmd = if shell == "fish" {
        "string join : $PATH"
    } else {
        "printf %s \"$PATH\""
    };
    let path_result = run_process(binary, &["-i", "-l", "-c", path_cmd], DIAG_TIMEOUT)?;
    let path_line = path_result
        .stdout
        .lines()
        .rev()
        .find(|line| line.contains('/'))
        .unwrap_or("")
        .to_string();
    let entries: Vec<&str> = path_line.split(':').filter(|part| !part.is_empty()).collect();
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for entry in &entries {
        *counts.entry(entry).or_insert(0) += 1;
    }
    let mut path_dups: Vec<String> = Vec::new();
    for entry in &entries {
        let entry = *entry;
        if counts.get(entry).copied().unwrap_or(0) > 1
            && !path_dups.iter().any(|item: &String| item.as_str() == entry)
        {
            path_dups.push(entry.to_string());
        }
    }

    let mut syntax = Vec::new();
    let mut secrets = Vec::new();
    for def in files_for(shell) {
        let path = to_path(home, def.rel);
        let Ok(Some(text)) = read_optional(&path) else {
            continue;
        };
        match run_process(binary, &["-n", path.to_string_lossy().as_ref()], SYNTAX_TIMEOUT) {
            Ok(result) => syntax.push(SyntaxIssue {
                file: def.rel.to_string(),
                ok: result.ok,
                error: if result.ok {
                    String::new()
                } else if result.stderr.is_empty() {
                    result.stdout
                } else {
                    result.stderr
                },
            }),
            Err(err) => syntax.push(SyntaxIssue {
                file: def.rel.to_string(),
                ok: false,
                error: err.message,
            }),
        }
        for (index, line) in text.lines().enumerate() {
            if line.trim_start().starts_with('#') {
                continue;
            }
            let Some(eq) = line.find('=') else { continue };
            let name = line[..eq].split_whitespace().last().unwrap_or("").trim();
            if name.len() < 4 || !name.chars().all(|ch| ch.is_ascii_uppercase() || ch.is_ascii_digit() || ch == '_') {
                continue;
            }
            let sensitive = ["TOKEN", "SECRET", "PASSWORD", "API_KEY", "PRIVATE_KEY", "ACCESS_KEY"]
                .iter()
                .any(|needle| name.contains(needle));
            if !sensitive {
                continue;
            }
            let value = line[eq + 1..].trim().trim_matches(|ch| ch == '"' || ch == '\'');
            if value.len() < 8 || value.starts_with('$') {
                continue;
            }
            secrets.push(SecretIssue {
                file: def.rel.to_string(),
                line: (index + 1) as i64,
                name: name.to_string(),
            });
        }
    }

    Ok(ShellDiag {
        startup_ms,
        startup_ok,
        startup_error,
        path_total: entries.len() as i64,
        path_dups,
        syntax,
        secrets,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(home: &Path, rel: &str, text: &str) {
        let path = home.join(rel.trim_start_matches("~/"));
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, text).unwrap();
    }

    fn file_of(scan: &ShellScan, shell: &str, display: &str) -> ShellFile {
        scan.shells
            .iter()
            .find(|item| item.id == shell)
            .unwrap()
            .files
            .iter()
            .find(|file| file.display == display)
            .unwrap()
            .clone()
    }

    #[test]
    fn scan_reads_whole_file_and_hash() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        write(home, "~/.zshrc", "export FOO=1\nalias ll='eza'\n");
        let scan = scan(home, "zsh");
        let file = file_of(&scan, "zsh", "~/.zshrc");
        assert!(file.exists);
        assert_eq!(file.text, "export FOO=1\nalias ll='eza'\n");
        assert_eq!(file.hash, hash(&file.text));
        let missing = file_of(&scan, "zsh", "~/.zshenv");
        assert!(!missing.exists);
        assert_eq!(missing.hash, hash(""));
        assert!(scan.shells.iter().find(|item| item.id == "zsh").unwrap().default);
    }

    #[test]
    fn first_save_into_a_missing_file_is_not_a_conflict() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let history_dir = home.join("history");
        let scan = scan(home, "fish");
        let file = file_of(&scan, "fish", "~/.config/fish/conf.d/bay.fish");
        let req = ApplyRequest {
            shell: "fish".to_string(),
            file: file.display.clone(),
            expected_hash: file.hash.clone(),
            text: "abbr -a ll -- 'eza -l'\n".to_string(),
        };
        apply_inner(home, &history_dir, &req, "fish", Some("/usr/bin/true")).unwrap();
        assert!(home.join(".config/fish/conf.d/bay.fish").exists());
    }

    #[test]
    fn apply_writes_whole_text_and_records_history() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let history_dir = home.join("history");
        write(home, "~/.zshrc", "# mine\nexport FOO=1\n");
        let scan = scan(home, "zsh");
        let file = file_of(&scan, "zsh", "~/.zshrc");
        let req = ApplyRequest {
            shell: "zsh".to_string(),
            file: file.display.clone(),
            expected_hash: file.hash.clone(),
            text: "# mine\nexport FOO=1\nalias ll='eza'\n".to_string(),
        };
        let out = apply_inner(home, &history_dir, &req, "zsh", Some("/usr/bin/true")).unwrap();
        assert_eq!(
            fs::read_to_string(home.join(".zshrc")).unwrap(),
            "# mine\nexport FOO=1\nalias ll='eza'\n"
        );
        assert!(out.history.iter().any(|rev| rev.trigger == "save" && rev.current));
        let baseline = out.history.iter().find(|rev| rev.trigger == "baseline").unwrap();
        assert!(baseline.pinned);
    }

    #[test]
    fn apply_conflicts_on_stale_hash() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let history_dir = home.join("history");
        write(home, "~/.zshrc", "x\n");
        let req = ApplyRequest {
            shell: "zsh".to_string(),
            file: "~/.zshrc".to_string(),
            expected_hash: "deadbeef".to_string(),
            text: "y\n".to_string(),
        };
        let err = apply_inner(home, &history_dir, &req, "zsh", Some("/usr/bin/true")).unwrap_err();
        assert!(matches!(err.code, ErrorCode::Conflict));
        assert_eq!(fs::read_to_string(home.join(".zshrc")).unwrap(), "x\n");
    }

    #[test]
    fn apply_rejects_unknown_files_and_oversize_text() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let history_dir = home.join("history");
        let err = apply_inner(
            home,
            &history_dir,
            &ApplyRequest {
                shell: "zsh".to_string(),
                file: "~/.not-a-shell-file".to_string(),
                expected_hash: hash("").to_string(),
                text: "x\n".to_string(),
            },
            "zsh",
            Some("/usr/bin/true"),
        )
        .unwrap_err();
        assert!(matches!(err.code, ErrorCode::InvalidPath));

        let big = "x".repeat(MAX_BYTES + 1);
        let err = apply_inner(
            home,
            &history_dir,
            &ApplyRequest {
                shell: "zsh".to_string(),
                file: "~/.zshrc".to_string(),
                expected_hash: hash("").to_string(),
                text: big,
            },
            "zsh",
            Some("/usr/bin/true"),
        )
        .unwrap_err();
        assert!(matches!(err.code, ErrorCode::TooLarge));
    }

    #[test]
    fn restore_round_trip_and_absent_snapshot() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let history_dir = home.join("history");
        let original = "# mine\nexport FOO=1\n";
        write(home, "~/.zshrc", original);
        let first = scan(home, "zsh");
        let file = file_of(&first, "zsh", "~/.zshrc");
        let out = apply_inner(
            home,
            &history_dir,
            &ApplyRequest {
                shell: "zsh".to_string(),
                file: file.display.clone(),
                expected_hash: file.hash.clone(),
                text: "# mine\nexport FOO=1\nalias ll='eza'\n".to_string(),
            },
            "zsh",
            Some("/usr/bin/true"),
        )
        .unwrap();
        let baseline = out.history.iter().find(|rev| rev.trigger == "baseline").unwrap();
        let current_hash = file_of(&out.scan, "zsh", "~/.zshrc").hash;
        let restored = restore_inner(
            home,
            &history_dir,
            "zsh",
            &baseline.id,
            &current_hash,
            "zsh",
            Some("/usr/bin/true"),
        )
        .unwrap();
        assert_eq!(fs::read_to_string(home.join(".zshrc")).unwrap(), original);
        assert!(restored.history.iter().any(|rev| rev.trigger == "restore"));

        let absent = restored.history.iter().find(|rev| rev.absent && rev.file == "~/.zshrc").cloned();
        if let Some(absent) = absent {
            let current = file_of(&restored.scan, "zsh", "~/.zshrc").hash;
            restore_inner(home, &history_dir, "zsh", &absent.id, &current, "zsh", Some("/usr/bin/true")).unwrap();
            assert!(!home.join(".zshrc").exists());
        }
    }

    #[test]
    fn history_keeps_latest_fifty_plus_pins() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut index = HistoryIndex::default();
        for n in 0..60 {
            let rev = Revision {
                id: format!("r{n}"),
                shell: "zsh".to_string(),
                file: "~/.zshrc".to_string(),
                ts: n,
                trigger: "save".to_string(),
                add: 0,
                del: 0,
                probe_ms: 0,
                pinned: n == 0,
                ok: true,
                error: String::new(),
                diff: Vec::new(),
                snapshot: None,
                hash: String::new(),
                absent: false,
                current: false,
            };
            record(dir, &mut index, rev, None).unwrap();
        }
        let list = history_list(dir, "zsh");
        assert_eq!(list.len(), 51);
        assert!(list.iter().any(|rev| rev.id == "r0" && rev.pinned));
        assert!(list.iter().any(|rev| rev.id == "r59"));
        assert!(!list.iter().any(|rev| rev.id == "r9"));
    }

    #[test]
    fn history_marks_latest_per_file_current() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut index = HistoryIndex::default();
        for (id, file, ts) in [("a", "~/.zshrc", 1), ("b", "~/.zprofile", 2), ("c", "~/.zshrc", 3)] {
            let rev = Revision {
                id: id.to_string(),
                shell: "zsh".to_string(),
                file: file.to_string(),
                ts,
                trigger: "save".to_string(),
                add: 0,
                del: 0,
                probe_ms: 0,
                pinned: false,
                ok: true,
                error: String::new(),
                diff: Vec::new(),
                snapshot: None,
                hash: String::new(),
                absent: false,
                current: false,
            };
            record(dir, &mut index, rev, None).unwrap();
        }
        let list = history_list(dir, "zsh");
        assert!(list.iter().find(|rev| rev.id == "c").unwrap().current);
        assert!(!list.iter().find(|rev| rev.id == "a").unwrap().current);
        assert!(list.iter().find(|rev| rev.id == "b").unwrap().current);
    }

    #[test]
    fn diff_reports_changes_and_keeps_context() {
        let (rows, add, del) = diff_lines("a\nb\nc\nd\ne\nf\ng\nh\n", "a\nb\nC\nd\ne\nf\ng\nh\n");
        assert_eq!((add, del), (1, 1));
        assert!(rows.iter().any(|row| row.kind == "add" && row.text == "C"));
        assert!(rows.iter().any(|row| row.kind == "del" && row.text == "c"));
        assert!(rows.iter().any(|row| row.kind == "ctx" && row.text == "a"));
    }

    #[test]
    fn diff_handles_multiple_disjoint_changes() {
        let (rows, add, del) = diff_lines("a\nb\nc\nd\ne\nf\n", "A\nb\nc\nd\ne\nF\n");
        assert_eq!((add, del), (2, 2));
        assert!(rows.iter().any(|row| row.text == "A"));
        assert!(rows.iter().any(|row| row.text == "F"));
    }

    #[test]
    fn scan_serializes_camel_case_for_the_frontend() {
        let tmp = tempfile::tempdir().unwrap();
        let scan = scan(tmp.path(), "zsh");
        let json = serde_json::to_string(&scan).unwrap();
        assert!(json.contains("\"defaultShell\""));
        assert!(json.contains("\"mtimeMs\""));
        assert!(json.contains("\"text\""));
        assert!(!json.contains("\"groups\""));
        let outcome = ApplyOutcome { scan, history: Vec::new(), probe_ms: 12 };
        let json = serde_json::to_string(&outcome).unwrap();
        assert!(json.contains("\"probeMs\""));
        assert!(json.contains("\"history\""));
    }

    #[test]
    fn writing_through_a_symlink_keeps_the_link() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let real = dir.join("dotfiles-zshrc");
        fs::write(&real, "old\n").unwrap();
        let link = dir.join(".zshrc");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        write_target(&link, "new\n").unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(&real).unwrap(), "new\n");
    }

    #[test]
    fn history_snapshot_round_trips() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut index = HistoryIndex::default();
        let rev = Revision {
            id: String::new(),
            shell: "zsh".to_string(),
            file: "~/.zshrc".to_string(),
            ts: now_ms(),
            trigger: "save".to_string(),
            add: 1,
            del: 0,
            probe_ms: 10,
            pinned: false,
            ok: true,
            error: String::new(),
            diff: Vec::new(),
            snapshot: None,
            hash: hash("hello\n"),
            absent: false,
            current: false,
        };
        record(dir, &mut index, rev, Some("hello\n")).unwrap();
        let list = history_list(dir, "zsh");
        assert_eq!(list.len(), 1);
        assert_eq!(load_snapshot(dir, &list[0]).unwrap().as_deref(), Some("hello\n"));
    }

    #[test]
    fn restore_text_deletes_when_the_snapshot_is_absent() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join(".zshrc");
        fs::write(&file, "x").unwrap();
        restore_text(&file, None).unwrap();
        assert!(!file.exists());
    }

    #[test]
    fn normalize_shell_handles_paths() {
        assert_eq!(normalize_shell("/bin/zsh"), "zsh");
        assert_eq!(normalize_shell("/opt/homebrew/bin/fish"), "fish");
        assert_eq!(normalize_shell("/bin/bash"), "bash");
        assert_eq!(normalize_shell(""), "zsh");
    }
}
