//! Shell 工具箱：zsh / bash / fish 启动文件里的 Bay 管理块、事务保存与历史快照。
//!
//! 只改文件里首尾带 `# >>> bay:<group> >>>` / `# <<< bay:<group> <<<` 的块，块外内容原样保留；
//! 每次保存先写历史快照，再语法检查、原子替换，最后起一个临时 shell 做健康探针，
//! 探针失败就恢复上一版。历史按文件留最近 50 份，手动固定的基线永久保留。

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

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Kind {
    Alias,
    Env,
    Path,
    Func,
}

impl Kind {
    fn of(group: &str) -> Option<Self> {
        match group {
            "alias" => Some(Self::Alias),
            "env" => Some(Self::Env),
            "path" => Some(Self::Path),
            "func" => Some(Self::Func),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellRow {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellGroup {
    pub id: String,
    pub file: String,
    pub display: String,
    pub enabled: bool,
    pub rows: Vec<ShellRow>,
    #[serde(default)]
    pub error: String,
    /// 扫描时这个文件的 FNV 哈希；保存前原样带回，Rust 用它发现外部修改。
    #[serde(default)]
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellFile {
    pub path: String,
    pub display: String,
    pub phase: String,
    pub exists: bool,
    pub mtime_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellInfo {
    pub id: String,
    pub label: String,
    pub default: bool,
    pub binary: String,
    pub files: Vec<ShellFile>,
    pub groups: Vec<ShellGroup>,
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
    /// 展示路径（`~/.zshrc`）；还原时按 shell + 组重新解析真实路径。
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub ts: i64,
    /// save / external / baseline / restore / failed
    #[serde(default)]
    pub trigger: String,
    #[serde(default)]
    pub groups: Vec<String>,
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
    pub group: String,
    pub enabled: bool,
    pub rows: Vec<ShellRow>,
    pub expected_hash: String,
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

fn group_rel(shell: &str, group: &str) -> Option<(&'static str, Kind)> {
    let kind = Kind::of(group)?;
    let rel = match (shell, kind) {
        ("zsh", Kind::Path) => "~/.zprofile",
        ("zsh", _) => "~/.zshrc",
        ("bash", Kind::Path) => "~/.bash_profile",
        ("bash", _) => "~/.bashrc",
        ("fish", _) => "~/.config/fish/conf.d/bay.fish",
        _ => return None,
    };
    Some((rel, kind))
}

fn to_path(home: &Path, display: &str) -> PathBuf {
    home.join(display.trim_start_matches("~/"))
}

fn group_target(home: &Path, shell: &str, group: &str) -> Option<(PathBuf, String, Kind)> {
    let (rel, kind) = group_rel(shell, group)?;
    Some((to_path(home, rel), rel.to_string(), kind))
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

/// 找到某个组的管理块字节范围（含首尾标记所在的整行与换行）。
fn block_range(text: &str, group: &str) -> Result<Option<(usize, usize)>, FsError> {
    let start_line = format!("# >>> bay:{group} >>>");
    let end_line = format!("# <<< bay:{group} <<<");
    let bytes = text.as_bytes();
    let mut pos = 0usize;
    let mut found_start: Option<usize> = None;
    let mut found_end: Option<usize> = None;
    while pos < bytes.len() {
        let next = bytes[pos..].iter().position(|b| *b == b'\n').map(|i| pos + i);
        let (content_end, line_end) = match next {
            Some(end) => (end, end + 1),
            None => (bytes.len(), bytes.len()),
        };
        let line = &text[pos..content_end];
        let trimmed = line
            .trim_end_matches('\r')
            .trim_start_matches('\u{feff}')
            .trim();
        if trimmed == start_line {
            if found_start.is_some() {
                return Err(block_error(group, "检测到多个 Bay 管理块"));
            }
            found_start = Some(pos);
        } else if trimmed == end_line && found_start.is_some() && found_end.is_none() {
            found_end = Some(line_end);
        }
        if line_end == pos {
            break;
        }
        pos = line_end;
    }
    match (found_start, found_end) {
        (Some(start), Some(end)) => Ok(Some((start, end))),
        (Some(_), None) => Err(block_error(group, "Bay 管理块缺少结束标记")),
        _ => Ok(None),
    }
}

fn block_error(group: &str, message: &str) -> FsError {
    FsError::new(
        ErrorCode::Io,
        t("{group}：{message}", &[("group", group), ("message", message)]),
        None,
    )
}

/// 拆出块内正文与块外内容。块外按原字节保留。
fn split_block(text: &str, group: &str) -> Result<(Option<String>, String), FsError> {
    let Some((start, end)) = block_range(text, group)? else {
        return Ok((None, text.to_string()));
    };
    let start_line_end = text[start..].find('\n').map(|i| start + i + 1).unwrap_or(end);
    let end_line_start = text[..end]
        .trim_end_matches(['\r', '\n'])
        .rfind('\n')
        .map(|i| i + 1)
        .unwrap_or(start);
    let inner = if start_line_end <= end_line_start {
        text[start_line_end..end_line_start].trim_matches(['\r', '\n']).to_string()
    } else {
        String::new()
    };
    let mut outside = String::with_capacity(text.len());
    outside.push_str(&text[..start]);
    outside.push_str(&text[end..]);
    Ok((Some(inner), outside))
}

/// 带首尾标记的原始块（用于从历史快照里原样搬回某个组）。
fn raw_block(text: &str, group: &str) -> Result<Option<String>, FsError> {
    let Some((start, end)) = block_range(text, group)? else {
        return Ok(None);
    };
    Ok(Some(text[start..end].to_string()))
}

fn newline_for(text: &str) -> &'static str {
    if text.contains("\r\n") { "\r\n" } else { "\n" }
}

fn block_text(shell: &str, kind: Kind, group: &str, rows: &[ShellRow], nl: &str) -> String {
    let start = format!("# >>> bay:{group} >>>");
    let end = format!("# <<< bay:{group} <<<");
    let mut out = String::new();
    out.push_str(&start);
    out.push_str(nl);
    for row in rows {
        let line = serialize_row(shell, kind, row);
        for part in line.lines() {
            if part.trim().is_empty() {
                continue;
            }
            if part.trim() == start || part.trim() == end {
                out.push('#');
            }
            out.push_str(part);
            out.push_str(nl);
        }
    }
    out.push_str(&end);
    out.push_str(nl);
    out
}

/// 把某个组的管理块换成新内容；块不存在就追加到文件末尾。
/// `block` 为 None 时移除块。块外内容除文件末尾换行外保持原样。
pub fn render_group_file(text: &str, group: &str, block: Option<&str>) -> Result<String, FsError> {
    let nl = newline_for(text);
    let bom = text.starts_with('\u{feff}');
    let body = if bom { &text['\u{feff}'.len_utf8()..] } else { text };
    let range = block_range(body, group)?;
    let with_bom = |value: String| {
        if bom {
            format!("\u{feff}{value}")
        } else {
            value
        }
    };
    if let Some(block) = block {
        let block_nl = block.replace("\r\n", "\n").replace('\n', nl);
        return match range {
            Some((start, end)) => {
                let mut out = String::with_capacity(body.len() + block_nl.len());
                out.push_str(&body[..start]);
                out.push_str(&block_nl);
                out.push_str(&body[end..]);
                Ok(with_bom(out))
            }
            None => {
                let base = body.trim_end_matches(['\r', '\n']);
                let mut out = String::new();
                out.push_str(base);
                if !base.is_empty() {
                    out.push_str(nl);
                    out.push_str(nl);
                }
                out.push_str(&block_nl);
                Ok(with_bom(out))
            }
        };
    }
    let Some((start, end)) = range else {
        return Ok(text.to_string());
    };
    let mut out = String::with_capacity(body.len());
    out.push_str(&body[..start]);
    out.push_str(&body[end..]);
    let mut out = out.trim_end_matches(['\r', '\n']).to_string();
    if !out.is_empty() {
        out.push_str(nl);
    }
    Ok(with_bom(out))
}

fn quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn quote_fish(value: &str) -> String {
    format!("'{}'", value.replace('\\', "\\\\").replace('\'', "\\'"))
}

fn serialize_row(shell: &str, kind: Kind, row: &ShellRow) -> String {
    let name = row.name.trim();
    let value = row.value.trim();
    match kind {
        Kind::Alias => {
            if name.is_empty() || value.is_empty() {
                String::new()
            } else if shell == "fish" {
                format!("abbr -a {} -- {}", name, quote_fish(value))
            } else {
                format!("alias {}={}", name, quote(value))
            }
        }
        Kind::Env => {
            if name.is_empty() {
                String::new()
            } else if shell == "fish" {
                format!("set -gx {} {}", name, quote_fish(value))
            } else {
                format!("export {}={}", name, quote(value))
            }
        }
        Kind::Path => {
            if value.is_empty() {
                String::new()
            } else if shell == "fish" {
                format!("fish_add_path {}", quote_fish(value))
            } else {
                format!("export PATH={}:$PATH", quote(value))
            }
        }
        Kind::Func => {
            if name.is_empty() || value.is_empty() {
                String::new()
            } else if shell == "fish" {
                format!("function {}\n  {}\nend", name, value.replace('\n', "\n  "))
            } else {
                format!("{}() {{\n  {}\n}}", name, value.replace('\n', "\n  "))
            }
        }
    }
}

fn unquote(value: &str) -> String {
    let value = value.trim();
    if value.len() >= 2 {
        let first = value.as_bytes()[0];
        let last = value.as_bytes()[value.len() - 1];
        if (first == b'\'' && last == b'\'') || (first == b'"' && last == b'"') {
            let inner = &value[1..value.len() - 1];
            return if first == b'\'' {
                inner.replace("'\\''", "'").replace("\\'", "'")
            } else {
                inner.to_string()
            };
        }
    }
    value.to_string()
}

fn parse_rows(shell: &str, kind: Kind, inner: &str) -> Vec<ShellRow> {
    let mut rows = Vec::new();
    let lines: Vec<&str> = inner.lines().collect();
    let mut index = 0;
    while index < lines.len() {
        let line = lines[index].trim();
        index += 1;
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        match kind {
            Kind::Alias => {
                if shell == "fish" {
                    let mut parts = line.splitn(3, ' ');
                    let _ = parts.next();
                    let _ = parts.next();
                    let rest = parts.next().unwrap_or("").trim();
                    let (name, value) = if let Some((name, value)) = rest.split_once("--") {
                        (name.trim(), value.trim())
                    } else {
                        ("", "")
                    };
                    if !name.is_empty() {
                        rows.push(ShellRow { name: name.to_string(), value: unquote(value) });
                    }
                } else if let Some(rest) = line.strip_prefix("alias ") {
                    if let Some((name, value)) = rest.split_once('=') {
                        rows.push(ShellRow { name: name.trim().to_string(), value: unquote(value) });
                    }
                }
            }
            Kind::Env => {
                let rest = if shell == "fish" {
                    line.strip_prefix("set -gx ").or_else(|| line.strip_prefix("set --global --export "))
                } else {
                    line.strip_prefix("export ")
                };
                if let Some(rest) = rest {
                    if let Some((name, value)) = rest.split_once('=') {
                        rows.push(ShellRow { name: name.trim().to_string(), value: unquote(value) });
                    } else if let Some((name, value)) = rest.split_once(char::is_whitespace) {
                        rows.push(ShellRow { name: name.trim().to_string(), value: unquote(value) });
                    }
                }
            }
            Kind::Path => {
                if shell == "fish" {
                    if let Some(rest) = line.strip_prefix("fish_add_path ") {
                        rows.push(ShellRow { name: String::new(), value: unquote(rest) });
                    }
                } else if let Some(rest) = line.strip_prefix("export PATH=") {
                    let rest = rest.trim().trim_end_matches(":$PATH").trim_end_matches(":\"$PATH\"");
                    rows.push(ShellRow { name: String::new(), value: unquote(rest) });
                }
            }
            Kind::Func => {
                if shell == "fish" {
                    if let Some(name) = line.strip_prefix("function ") {
                        let name = name.trim().to_string();
                        let mut body = Vec::new();
                        while index < lines.len() {
                            let body_line = lines[index].trim();
                            index += 1;
                            if body_line == "end" {
                                break;
                            }
                            if !body_line.is_empty() {
                                body.push(body_line.to_string());
                            }
                        }
                        rows.push(ShellRow { name, value: body.join("\n") });
                    }
                } else if line.contains("()") {
                    if let Some(paren) = line.find("()") {
                        let name = line[..paren].trim().to_string();
                        let mut body = line[paren + 2..].trim().to_string();
                        while index < lines.len() && !body.contains('}') {
                            body.push('\n');
                            body.push_str(lines[index].trim());
                            index += 1;
                        }
                        let body = body.trim().trim_start_matches('{').trim_end_matches('}').trim().to_string();
                        if !name.is_empty() {
                            rows.push(ShellRow { name, value: body });
                        }
                    }
                }
            }
        }
    }
    rows
}

/// 读一遍三个 shell 的启动文件与管理块。只读，不执行任何配置。
pub fn scan(home: &Path, default_shell: &str) -> ShellScan {
    let default_shell = normalize_shell(default_shell);
    let mut problems = Vec::new();
    let mut shells = Vec::new();
    for id in ["zsh", "bash", "fish"] {
        let files = files_for(id)
            .iter()
            .map(|def| {
                let path = to_path(home, def.rel);
                ShellFile {
                    exists: path.exists(),
                    mtime_ms: mtime_ms(&path),
                    path: path.to_string_lossy().to_string(),
                    display: def.rel.to_string(),
                    phase: def.phase.to_string(),
                }
            })
            .collect::<Vec<_>>();
        let mut groups = Vec::new();
        for group in ["alias", "env", "path", "func"] {
            let Some((path, display, kind)) = group_target(home, id, group) else {
                continue;
            };
            let mut entry = ShellGroup {
                id: group.to_string(),
                file: path.to_string_lossy().to_string(),
                display,
                enabled: false,
                rows: Vec::new(),
                error: String::new(),
                hash: String::new(),
            };
            match read_optional(&path) {
                Ok(Some(text)) => {
                    entry.hash = hash(&text);
                    match split_block(&text, group) {
                        Ok((block, _)) => {
                            if let Some(inner) = block {
                                entry.enabled = true;
                                entry.rows = parse_rows(id, kind, &inner);
                            }
                        }
                        Err(err) => entry.error = err.message,
                    }
                }
                Ok(None) => entry.hash = hash(""),
                Err(err) => entry.error = err.message,
            }
            if !entry.error.is_empty() {
                problems.push(format!("{}: {}", entry.display, entry.error));
            }
            groups.push(entry);
        }
        shells.push(ShellInfo {
            id: id.to_string(),
            label: shell_label(id).to_string(),
            default: id == default_shell,
            binary: shell_binary(id).to_string(),
            files,
            groups,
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
    normalize_shell(&std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string()))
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
                groups: Vec::new(),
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
                groups: Vec::new(),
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

fn diff_lines(before: &str, after: &str) -> (Vec<DiffRow>, i64, i64) {
    let before_lines: Vec<&str> = before.lines().collect();
    let after_lines: Vec<&str> = after.lines().collect();
    let mut prefix = 0usize;
    while prefix < before_lines.len() && prefix < after_lines.len() && before_lines[prefix] == after_lines[prefix] {
        prefix += 1;
    }
    let mut suffix = 0usize;
    while suffix < before_lines.len().saturating_sub(prefix)
        && suffix < after_lines.len().saturating_sub(prefix)
        && before_lines[before_lines.len() - 1 - suffix] == after_lines[after_lines.len() - 1 - suffix]
    {
        suffix += 1;
    }
    let context = 1usize;
    let start = prefix.saturating_sub(context);
    let before_mid_end = before_lines.len().saturating_sub(suffix);
    let after_mid_end = after_lines.len().saturating_sub(suffix);
    let mut rows = Vec::new();
    for line in &before_lines[start..prefix] {
        rows.push(DiffRow { kind: "ctx".to_string(), text: (*line).to_string() });
    }
    for line in &before_lines[prefix..before_mid_end] {
        rows.push(DiffRow { kind: "del".to_string(), text: (*line).to_string() });
    }
    for line in &after_lines[prefix..after_mid_end] {
        rows.push(DiffRow { kind: "add".to_string(), text: (*line).to_string() });
    }
    let tail_start = before_mid_end;
    let tail_end = (before_mid_end + context).min(before_lines.len());
    for line in &before_lines[tail_start..tail_end] {
        rows.push(DiffRow { kind: "ctx".to_string(), text: (*line).to_string() });
    }
    if rows.len() > MAX_DIFF_ROWS {
        rows.truncate(MAX_DIFF_ROWS);
        rows.push(DiffRow { kind: "ctx".to_string(), text: "…".to_string() });
    }
    let add = after_mid_end.saturating_sub(prefix) as i64;
    let del = before_mid_end.saturating_sub(prefix) as i64;
    (rows, add, del)
}

fn build_outcome(home: &Path, history_dir: &Path, shell: &str, default: &str, probe_ms: i64) -> ApplyOutcome {
    ApplyOutcome {
        scan: scan(home, default),
        history: history_list(history_dir, shell),
        probe_ms,
    }
}

/// 保存一个分组：快照 → 组块 → 语法检查 → 原子写入 → 健康探针（失败回滚）。
pub fn apply(
    home: &Path,
    history_dir: &Path,
    req: &ApplyRequest,
    default: &str,
) -> Result<ApplyOutcome, FsError> {
    apply_inner(home, history_dir, req, default, None)
}

fn apply_inner(
    home: &Path,
    history_dir: &Path,
    req: &ApplyRequest,
    default: &str,
    probe_binary: Option<&str>,
) -> Result<ApplyOutcome, FsError> {
    let Some((path, display, kind)) = group_target(home, &req.shell, &req.group) else {
        return Err(FsError::new(ErrorCode::InvalidPath, t("不认识这个 Shell 分组", &[]), None));
    };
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
    let mut index = read_index(history_dir);
    ensure_snapshots(history_dir, &mut index, &req.shell, &display, before.as_deref(), &before_hash)?;

    let block = if req.enabled {
        let block = block_text(&req.shell, kind, &req.group, &req.rows, "\n");
        Some(block)
    } else {
        None
    };
    let after = render_group_file(&before_text, &req.group, block.as_deref())?;
    if after.len() > MAX_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t("写回后文件超过 {limit} KiB，已取消", &[("limit", &(MAX_BYTES / 1024).to_string())]),
            path.to_str(),
        ));
    }
    if after == before_text {
        return Ok(build_outcome(home, history_dir, &req.shell, default, 0));
    }
    if let Err(err) = syntax_check(&req.shell, &after, &path) {
        let rev = Revision {
            id: String::new(),
            shell: req.shell.clone(),
            file: display.clone(),
            ts: now_ms(),
            trigger: "failed".to_string(),
            groups: vec![req.group.clone()],
            add: 0,
            del: 0,
            probe_ms: 0,
            pinned: false,
            ok: false,
            error: err.message.clone(),
            diff: Vec::new(),
            snapshot: None,
            hash: before_hash.clone(),
            absent: before.is_none(),
            current: false,
        };
        let _ = record(history_dir, &mut index, rev, None);
        return Err(err);
    }

    write_target(&path, &after)?;
    let probe = probe(&req.shell, &path, probe_binary);
    let probe_ms = match probe {
        Ok(ms) => ms,
        Err(err) => {
            let _ = restore_text(&path, before.as_deref());
            let rev = Revision {
                id: String::new(),
                shell: req.shell.clone(),
                file: display.clone(),
                ts: now_ms(),
                trigger: "failed".to_string(),
                groups: vec![req.group.clone()],
                add: 0,
                del: 0,
                probe_ms: 0,
                pinned: false,
                ok: false,
                error: err.message.clone(),
                diff: Vec::new(),
                snapshot: None,
                hash: before_hash.clone(),
                absent: before.is_none(),
                current: false,
            };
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
        file: display,
        ts: now_ms(),
        trigger: "save".to_string(),
        groups: vec![req.group.clone()],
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

/// 恢复到某个历史版本。`scope` 为 `group` 时只替换对应管理块，`*` 为整份文件。
pub fn restore(
    home: &Path,
    history_dir: &Path,
    shell: &str,
    revision_id: &str,
    scope: &str,
    group: &str,
    expected_hash: &str,
    default: &str,
) -> Result<ApplyOutcome, FsError> {
    restore_inner(
        home,
        history_dir,
        shell,
        revision_id,
        scope,
        group,
        expected_hash,
        default,
        None,
    )
}

#[allow(clippy::too_many_arguments)]
fn restore_inner(
    home: &Path,
    history_dir: &Path,
    shell: &str,
    revision_id: &str,
    scope: &str,
    group: &str,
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
    let path = to_path(home, &rev.file);
    let display = rev.file.clone();
    if !files_for(shell).iter().any(|def| def.rel == rev.file) {
        return Err(FsError::new(
            ErrorCode::InvalidPath,
            t("这个版本不属于当前 Shell", &[]),
            path.to_str(),
        ));
    }
    if scope != "*" {
        let Some((_, target_display, _)) = group_target(home, shell, group) else {
            return Err(FsError::new(ErrorCode::InvalidPath, t("不认识这个 Shell 分组", &[]), None));
        };
        if target_display != rev.file {
            return Err(FsError::new(
                ErrorCode::InvalidPath,
                t("这个版本不属于当前分组", &[]),
                path.to_str(),
            ));
        }
    }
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
    ensure_snapshots(history_dir, &mut index, shell, &display, before.as_deref(), &before_hash)?;

    let snapshot = load_snapshot(history_dir, &rev)?;
    let after = if scope == "*" {
        snapshot.clone()
    } else {
        let target_block = match &snapshot {
            Some(text) => raw_block(text, group)?,
            None => None,
        };
        Some(render_group_file(&before_text, group, target_block.as_deref())?)
    };
    let after_text = after.clone().unwrap_or_default();
    if after.as_ref().map(|text| text.len()).unwrap_or(0) > MAX_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t("恢复后文件超过 {limit} KiB，已取消", &[("limit", &(MAX_BYTES / 1024).to_string())]),
            path.to_str(),
        ));
    }
    if after == Some(before_text.clone()) {
        return Ok(build_outcome(home, history_dir, shell, default, 0));
    }
    if let Some(text) = &after {
        if let Err(err) = syntax_check(shell, text, &path) {
            return Err(err);
        }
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
    let (diff, add, del) = diff_lines(&before_text, &after_text);
    let groups = if scope == "*" {
        ["alias", "env", "path", "func"]
            .iter()
            .filter(|id| split_block(&after_text, id).ok().and_then(|(block, _)| block).is_some())
            .map(|id| (*id).to_string())
            .collect::<Vec<_>>()
    } else {
        vec![group.to_string()]
    };
    let new_rev = Revision {
        id: String::new(),
        shell: shell.to_string(),
        file: display,
        ts: now_ms(),
        trigger: "restore".to_string(),
        groups,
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

    fn row(name: &str, value: &str) -> ShellRow {
        ShellRow { name: name.to_string(), value: value.to_string() }
    }

    #[test]
    fn serialize_and_parse_round_trip_for_each_shell() {
        for shell in ["zsh", "bash", "fish"] {
            let rows = vec![row("ll", "eza -l --icons"), row("gs", "git status -sb")];
            let block = block_text(shell, Kind::Alias, "alias", &rows, "\n");
            let inner = block.lines().skip(1).take(rows.len()).collect::<Vec<_>>().join("\n");
            assert_eq!(parse_rows(shell, Kind::Alias, &inner), rows, "{shell}");
        }
    }

    #[test]
    fn path_rows_round_trip() {
        for shell in ["zsh", "bash", "fish"] {
            let rows = vec![row("", "$HOME/.local/bin"), row("", "/opt/homebrew/bin")];
            let block = block_text(shell, Kind::Path, "path", &rows, "\n");
            let inner = block.lines().skip(1).take(rows.len()).collect::<Vec<_>>().join("\n");
            assert_eq!(parse_rows(shell, Kind::Path, &inner), rows, "{shell}");
        }
    }

    #[test]
    fn replace_keeps_outside_and_moves_nothing_else() {
        let before = "export FOO=1\nalias ll='ls -l'\n";
        let block = block_text("zsh", Kind::Alias, "alias", &[row("ll", "eza")], "\n");
        let after = render_group_file(before, "alias", Some(&block)).unwrap();
        assert!(after.contains("export FOO=1"));
        assert!(after.contains("alias ll='ls -l'"));
        assert!(after.contains("alias ll='eza'"));
        let replaced = render_group_file(&after, "alias", Some(&block)).unwrap();
        assert_eq!(replaced, after);
    }

    #[test]
    fn removes_block_without_touching_other_lines() {
        let block = block_text("zsh", Kind::Env, "env", &[row("EDITOR", "nvim")], "\n");
        let with = render_group_file("export FOO=1\n", "env", Some(&block)).unwrap();
        let without = render_group_file(&with, "env", None).unwrap();
        assert_eq!(without, "export FOO=1\n");
    }

    #[test]
    fn multiple_blocks_are_refused() {
        let block = block_text("zsh", Kind::Alias, "alias", &[row("ll", "ls")], "\n");
        let doubled = format!("{block}{block}");
        assert!(render_group_file(&doubled, "alias", None).is_err());
    }

    #[test]
    fn marker_in_value_is_sanitized() {
        let rows = vec![row("bad", "# <<< bay:alias <<<")];
        let block = block_text("zsh", Kind::Func, "alias", &rows, "\n");
        let parsed = split_block(&block, "alias").unwrap().0.unwrap();
        assert!(parsed.lines().all(|line| line.trim() != "# <<< bay:alias <<<"));
        assert!(parsed.contains("bay:alias"));
    }

    #[test]
    fn crlf_and_bom_survive_rewrite() {
        let before = "\u{feff}export FOO=1\r\n";
        let block = block_text("zsh", Kind::Alias, "alias", &[row("ll", "ls")], "\r\n");
        let after = render_group_file(before, "alias", Some(&block)).unwrap();
        assert!(after.starts_with('\u{feff}'));
        assert!(after.contains("\r\n"));
        assert!(!after.contains("\n\n") || after.contains("\r\n\r\n"));
    }

    #[test]
    fn scan_reads_blocks_and_ignores_outside() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let zshrc = home.join(".zshrc");
        let block = block_text("zsh", Kind::Alias, "alias", &[row("ll", "eza")], "\n");
        fs::write(&zshrc, format!("export FOO=1\n{block}")).unwrap();
        let scan = scan(home, "zsh");
        let zsh = scan.shells.iter().find(|shell| shell.id == "zsh").unwrap();
        let alias = zsh.groups.iter().find(|group| group.id == "alias").unwrap();
        assert!(alias.enabled);
        assert_eq!(alias.rows, vec![row("ll", "eza")]);
        assert!(zsh.default);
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
                groups: vec!["alias".to_string()],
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
                groups: Vec::new(),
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
    fn diff_reports_added_and_removed() {
        let (rows, add, del) = diff_lines("a\nb\nc\n", "a\nB\nc\n");
        assert_eq!((add, del), (1, 1));
        assert!(rows.iter().any(|row| row.kind == "add" && row.text == "B"));
        assert!(rows.iter().any(|row| row.kind == "del" && row.text == "b"));
    }

    #[test]
    fn scan_serializes_camel_case_for_the_frontend() {
        let tmp = tempfile::tempdir().unwrap();
        let scan = scan(tmp.path(), "zsh");
        let json = serde_json::to_string(&scan).unwrap();
        assert!(json.contains("\"defaultShell\""));
        assert!(json.contains("\"mtimeMs\""));
        assert!(json.contains("\"groups\""));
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
            groups: vec!["alias".to_string()],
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
    fn first_save_into_a_missing_file_is_not_a_conflict() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let history_dir = home.join("history");
        let scanned = scan(home, "fish");
        let alias = scanned
            .shells
            .iter()
            .find(|shell| shell.id == "fish")
            .unwrap()
            .groups
            .iter()
            .find(|group| group.id == "alias")
            .unwrap();
        let req = ApplyRequest {
            shell: "fish".to_string(),
            group: "alias".to_string(),
            enabled: true,
            rows: vec![row("ll", "eza -l")],
            expected_hash: alias.hash.clone(),
        };
        apply_inner(home, &history_dir, &req, "fish", Some("/usr/bin/true")).unwrap();
        assert!(home.join(".config/fish/conf.d/bay.fish").exists());
        assert!(!alias.hash.is_empty(), "文件不存在时也要给出和 apply 一致的哈希");
    }

    #[test]
    fn apply_and_restore_round_trip_with_a_demo_home() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let zshrc = home.join(".zshrc");
        let original = "# mine\nexport FOO=1\n";
        fs::write(&zshrc, original).unwrap();
        let history_dir = home.join("history");

        let first = scan(home, "zsh");
        let alias_hash = first
            .shells
            .iter()
            .find(|shell| shell.id == "zsh")
            .unwrap()
            .groups
            .iter()
            .find(|group| group.id == "alias")
            .unwrap()
            .hash
            .clone();
        let req = ApplyRequest {
            shell: "zsh".to_string(),
            group: "alias".to_string(),
            enabled: true,
            rows: vec![row("ll", "eza")],
            expected_hash: alias_hash,
        };
        let out = apply_inner(home, &history_dir, &req, "zsh", Some("/usr/bin/true")).unwrap();
        let text = fs::read_to_string(&zshrc).unwrap();
        assert!(text.contains("# mine"));
        assert!(text.contains("alias ll='eza'"));
        assert!(out.history.iter().any(|rev| rev.trigger == "save" && rev.current));
        let baseline = out.history.iter().find(|rev| rev.trigger == "baseline").unwrap();
        assert!(baseline.pinned);

        let hash = out
            .scan
            .shells
            .iter()
            .find(|shell| shell.id == "zsh")
            .unwrap()
            .groups
            .iter()
            .find(|group| group.id == "alias")
            .unwrap()
            .hash
            .clone();
        restore_inner(home, &history_dir, "zsh", &baseline.id, "group", "alias", &hash, "zsh", Some("/usr/bin/true"))
            .unwrap();
        let grouped = fs::read_to_string(&zshrc).unwrap();
        assert!(!grouped.contains("bay:alias"));
        assert!(grouped.contains("# mine"));

        let hash = scan(home, "zsh")
            .shells
            .iter()
            .find(|shell| shell.id == "zsh")
            .unwrap()
            .groups
            .iter()
            .find(|group| group.id == "alias")
            .unwrap()
            .hash
            .clone();
        let last = restore_inner(home, &history_dir, "zsh", &baseline.id, "*", "", &hash, "zsh", Some("/usr/bin/true"))
            .unwrap();
        assert_eq!(fs::read_to_string(&zshrc).unwrap(), original);
        assert!(last.history.iter().any(|rev| rev.trigger == "restore"));

        let conflict = apply_inner(
            home,
            &history_dir,
            &ApplyRequest {
                shell: "zsh".to_string(),
                group: "alias".to_string(),
                enabled: true,
                rows: vec![row("ll", "ls")],
                expected_hash: "deadbeef".to_string(),
            },
            "zsh",
            Some("/usr/bin/true"),
        )
        .unwrap_err();
        assert!(matches!(conflict.code, ErrorCode::Conflict));
    }

    #[test]
    fn normalize_shell_handles_paths() {
        assert_eq!(normalize_shell("/bin/zsh"), "zsh");
        assert_eq!(normalize_shell("/opt/homebrew/bin/fish"), "fish");
        assert_eq!(normalize_shell("/bin/bash"), "bash");
        assert_eq!(normalize_shell(""), "zsh");
    }
}
