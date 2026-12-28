//! Hosts 工具箱：分组模型、`/etc/hosts` 的 Bay 管理块与提权写入。
//!
//! 系统文件只维护一段带首尾标记的管理块，放在文件最前；块外内容原样保留。
//! 应用时由前端把「启用的分组」按顺序交进来，这里负责组块、备份、写临时文件，
//! 再用一次 `osascript … with administrator privileges` 把临时文件装到 `/etc/hosts`。
//!
//! 拼 shell 的那条命令只带一个由本模块生成的临时路径，不拼用户正文：正文先在临时文件里，
//! 提权命令只做固定的 `install`。这样即使分组正文里有引号、反引号或换行，也进不了 shell。

use crate::core::error::{ErrorCode, FsError};
use crate::core::ops::now_ms;
use crate::i18n::t;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

pub const HOSTS_PATH: &str = "/etc/hosts";
pub const BLOCK_START: &str = "# >>> Bay 工具箱 · Hosts >>>";
pub const BLOCK_END: &str = "# <<< Bay 工具箱 · Hosts <<<";
/// 分组存档与一次应用的内容上限：1 MiB 对一份 hosts 文件已经非常宽。
pub const MAX_BYTES: usize = 1024 * 1024;
/// 备份留最近这么多份；再老的删掉。
const KEEP_BACKUPS: usize = 10;

/// 一个分组。`id` 只用于前端认行；落盘与合并只认 `name` / `enabled` / `content`。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostsGroup {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub content: String,
}

/// `hosts.json` 的形状。`appliedBlock` 是上一次成功应用写进系统的块：
/// 打开时拿它和系统里的块比对，变了就说明有人在别处改过管理块。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostsStore {
    #[serde(default = "store_version")]
    pub version: u32,
    #[serde(default)]
    pub groups: Vec<HostsGroup>,
    #[serde(default)]
    pub applied_block: Option<String>,
}

fn store_version() -> u32 {
    1
}

impl Default for HostsStore {
    fn default() -> Self {
        Self {
            version: store_version(),
            groups: Vec::new(),
            applied_block: None,
        }
    }
}

/// 应用时只收启用分组的名字与正文；id 与开关状态留在前端。
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyGroup {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostsStatus {
    /// 管理块内部（不含首尾标记）；没有块时为 null。
    pub block: Option<String>,
    /// 管理块以外的全部内容；应用时原样保留。
    pub outside: String,
    pub mtime_ms: i64,
    pub has_block: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyResult {
    pub block: String,
    pub mtime_ms: i64,
}

/// 读分组存档。读坏 / 超大 / 版本不认识都回 None：前端会装一份默认分组，
/// 这是工具自己的数据，不该因为一份坏 JSON 打不开。
pub fn read_store(file: &Path) -> Option<HostsStore> {
    let bytes = fs::read(file).ok()?;
    if bytes.len() > MAX_BYTES {
        return None;
    }
    let store: HostsStore = serde_json::from_slice(&bytes).ok()?;
    if store.version != store_version() {
        return None;
    }
    Some(clean_store(store))
}

/// 写分组存档：先校验 / 清洗，再临时文件 + rename。
pub fn write_store(file: &Path, store: &HostsStore) -> Result<(), FsError> {
    let cleaned = clean_store(store.clone());
    let json = serde_json::to_vec(&cleaned)
        .map_err(|e| FsError::new(ErrorCode::Io, e.to_string(), file.to_str()))?;
    if json.len() > MAX_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t("Hosts 分组内容超过上限", &[]),
            file.to_str(),
        ));
    }
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| FsError::from_io(&e, parent.to_str()))?;
    }
    let tmp = file.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
    match fs::rename(&tmp, file) {
        Ok(()) => Ok(()),
        Err(err) => {
            let _ = fs::remove_file(&tmp);
            Err(FsError::from_io(&err, file.to_str()))
        }
    }
}

/// 读坏档时尽量留下能用的部分：id 去重补空、名字截断。正文不在这里动——
/// 写的时候按整份 JSON 判上限，绝不把用户粘进来的正文悄悄截掉。
fn clean_store(mut store: HostsStore) -> HostsStore {
    store.version = store_version();
    let mut seen = std::collections::HashSet::new();
    for (index, group) in store.groups.iter_mut().enumerate() {
        let id = group.id.trim();
        group.id = if id.is_empty() || !seen.insert(id.to_string()) {
            let fallback = format!("g{index}");
            seen.insert(fallback.clone());
            fallback
        } else {
            id.to_string()
        };
        group.name = clean_name(&group.name);
    }
    store
}

fn clean_name(name: &str) -> String {
    let name = name.replace(['\r', '\n'], " ");
    let name = name.trim();
    if name.is_empty() {
        "Group".to_string()
    } else {
        name.chars().take(80).collect()
    }
}

/// 把启用中的分组拼成管理块内部文本。空分组不占位；组名只进一行注释。
pub fn compose_block(groups: &[ApplyGroup]) -> String {
    groups
        .iter()
        .filter_map(|group| {
            let content = sanitize_content(&group.content);
            let content = content.trim();
            if content.is_empty() {
                return None;
            }
            Some(format!("# --- {} ---\n{content}", clean_name(&group.name)))
        })
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// 正文里如果出现管理块标记，补一个 `#` 让它留在注释里：
/// 否则下一次拆块会把分组正文里的那一行当成块的边界。
fn sanitize_content(content: &str) -> String {
    content
        .lines()
        .map(|line| {
            let trimmed = line.trim();
            if trimmed == BLOCK_START || trimmed == BLOCK_END {
                format!("# {line}")
            } else {
                line.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// 拆出管理块内部与块外内容。块放在哪里都认；块外的行按原顺序保留。
/// 标记不完整 / 出现多个块都报错——宁可停下让人看，也不猜着覆盖。
pub fn split_block(text: &str) -> Result<(Option<String>, String), FsError> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.iter().position(|line| line.trim() == BLOCK_START);
    let Some(start) = start else {
        return Ok((None, text.trim_matches('\n').to_string()));
    };
    let mut end = None;
    for (index, line) in lines.iter().enumerate().skip(start + 1) {
        if line.trim() == BLOCK_END {
            end = Some(index);
            break;
        }
        if line.trim() == BLOCK_START {
            return Err(block_error("检测到多个 Bay 管理块"));
        }
    }
    let Some(end) = end else {
        return Err(block_error("Bay 管理块缺少结束标记"));
    };
    if lines
        .iter()
        .skip(end + 1)
        .any(|line| line.trim() == BLOCK_START)
    {
        return Err(block_error("检测到多个 Bay 管理块"));
    }
    let block = lines[start + 1..end].join("\n");
    let mut outside: Vec<&str> = Vec::new();
    outside.extend_from_slice(&lines[..start]);
    outside.extend_from_slice(&lines[end + 1..]);
    Ok((
        Some(block.trim_matches('\n').to_string()),
        outside.join("\n").trim_matches('\n').to_string(),
    ))
}

fn block_error(message: &str) -> FsError {
    FsError::new(ErrorCode::Io, t(message, &[]), Some(HOSTS_PATH))
}

/// 最终写进系统文件的文本：管理块在最前，块外内容接在后面。
pub fn render_file(block: &str, outside: &str) -> String {
    let mut out = String::new();
    out.push_str(BLOCK_START);
    out.push('\n');
    if !block.is_empty() {
        out.push_str(block.trim_matches('\n'));
        out.push('\n');
    }
    out.push_str(BLOCK_END);
    if !outside.trim_matches('\n').is_empty() {
        out.push_str("\n\n");
        out.push_str(outside.trim_matches('\n'));
    }
    out.push('\n');
    out
}

/// 读当前状态：块内容、块外内容、mtime。只读，不需要提权。
pub fn status(path: &Path) -> Result<HostsStatus, FsError> {
    let text = read_text(path)?;
    let (block, outside) = split_block(&text)?;
    Ok(HostsStatus {
        has_block: block.is_some(),
        block,
        outside,
        mtime_ms: mtime_ms(path),
    })
}

/// 应用：读当前文件 → 拆块 → 重新组块 → 备份 → 临时文件 → 提权安装。
pub fn apply(
    path: &Path,
    groups: &[ApplyGroup],
    flush_dns: bool,
    backup_dir: &Path,
    temp_dir: &Path,
) -> Result<ApplyResult, FsError> {
    let text = read_text(path)?;
    let (_, outside) = split_block(&text)?;
    let block = compose_block(groups);
    if block.len() > MAX_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t("Hosts 分组内容超过上限", &[]),
            Some(HOSTS_PATH),
        ));
    }
    let final_text = render_file(&block, &outside);
    backup(backup_dir, &text)?;
    fs::create_dir_all(temp_dir).map_err(|e| FsError::from_io(&e, temp_dir.to_str()))?;
    let tmp = temp_dir.join(format!("hosts-apply-{}.tmp", now_ms()));
    fs::write(&tmp, final_text.as_bytes()).map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
    let result = elevated_install(&tmp, flush_dns);
    let _ = fs::remove_file(&tmp);
    result.map(|()| ApplyResult {
        block,
        mtime_ms: mtime_ms(path),
    })
}

fn read_text(path: &Path) -> Result<String, FsError> {
    fs::read_to_string(path).map_err(|err| {
        FsError::new(
            ErrorCode::Io,
            t("读取 /etc/hosts 失败：{err}", &[("err", &err.to_string())]),
            Some(HOSTS_PATH),
        )
    })
}

fn mtime_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_else(now_ms)
}

/// 每次应用前留一份原文；保留最近 KEEP_BACKUPS 份。
pub fn backup(dir: &Path, text: &str) -> Result<(), FsError> {
    fs::create_dir_all(dir).map_err(|e| FsError::from_io(&e, dir.to_str()))?;
    let file = dir.join(format!("hosts-{}.bak", now_ms()));
    fs::write(&file, text).map_err(|e| FsError::from_io(&e, file.to_str()))?;
    prune_backups(dir);
    Ok(())
}

fn prune_backups(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let name = path.file_name()?.to_string_lossy();
            if name.starts_with("hosts-") && name.ends_with(".bak") {
                Some(path)
            } else {
                None
            }
        })
        .collect();
    files.sort();
    let excess = files.len().saturating_sub(KEEP_BACKUPS);
    for old in files.into_iter().take(excess) {
        let _ = fs::remove_file(old);
    }
}

/// 一次系统授权：把临时文件装成 root:wheel 0644 的 `/etc/hosts`，需要时顺手刷 DNS。
/// 用户取消授权（AppleScript -128）按 `cancelled` 回给前端，其余错误带 stderr。
///
/// 路径不拼进 AppleScript 字符串：`~/Library/Application Support/…` 本身带空格，
/// 手工嵌套两层引号（AppleScript 双引号里再套 shell 单引号）碰到 `'` / `"` / 反斜杠就会坏。
/// 这里把 shell 片段原样交给 `osascript` 的 `argv`，由 AppleScript 自己当成一个参数收进来。
fn elevated_install(tmp: &Path, flush_dns: bool) -> Result<(), FsError> {
    let mut shell = format!(
        "/usr/bin/install -m 0644 -o root -g wheel {} {}",
        shell_quote(&tmp.to_string_lossy()),
        HOSTS_PATH
    );
    if flush_dns {
        shell.push_str(" && { /usr/bin/dscacheutil -flushcache; /usr/bin/killall -HUP mDNSResponder || true; }");
    }
    let output = Command::new("/usr/bin/osascript")
        .args(osascript_argv(&shell))
        .output()
        .map_err(|e| FsError::new(ErrorCode::Io, e.to_string(), Some(HOSTS_PATH)))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let detail = stderr.trim();
    if detail.contains("-128") || detail.to_lowercase().contains("user canceled") {
        return Err(FsError::cancelled());
    }
    Err(FsError::new(
        ErrorCode::Io,
        t(
            "写入 /etc/hosts 失败：{detail}",
            &[("detail", if detail.is_empty() { "osascript" } else { detail })],
        ),
        Some(HOSTS_PATH),
    ))
}

/// POSIX shell 单引号：路径由本模块生成，仍然按最坏情况转义。
fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

/// `osascript` 的入参：`-e` 后面那串才是脚本，剩下的交回 `on run argv` 当参数。
/// 少了 `-e`，osascript 会把脚本正文当成要找的文件，报 `No such file or directory`。
const APPLY_SCRIPT: &str = "on run argv\n\tdo shell script (item 1 of argv) with administrator privileges\nend run";

fn osascript_argv(shell: &str) -> Vec<String> {
    vec!["-e".to_string(), APPLY_SCRIPT.to_string(), shell.to_string()]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn group(name: &str, content: &str) -> ApplyGroup {
        ApplyGroup {
            name: name.to_string(),
            content: content.to_string(),
        }
    }

    #[test]
    fn compose_skips_empty_groups() {
        let block = compose_block(&[
            group("开发", "# dev\n10.0.0.8 db.local\n"),
            group("空", "  \n\n"),
            group("测试", "10.0.1.8 db.test"),
        ]);
        assert_eq!(block, "# --- 开发 ---\n# dev\n10.0.0.8 db.local\n\n# --- 测试 ---\n10.0.1.8 db.test");
    }

    #[test]
    fn markers_inside_content_are_escaped() {
        let block = compose_block(&[group(
            "注入",
            "127.0.0.1 ok\n# >>> Bay 工具箱 · Hosts >>>\n# <<< Bay 工具箱 · Hosts <<<",
        )]);
        assert!(!block.contains("\n# >>> Bay 工具箱 · Hosts >>>"));
        assert!(!block.contains("\n# <<< Bay 工具箱 · Hosts <<<"));
        let (parsed, outside) = split_block(&block).unwrap();
        assert!(parsed.is_none());
        assert_eq!(outside, block);
    }

    #[test]
    fn block_strip_and_render_round_trip() {
        let original = "127.0.0.1 localhost\n\n# 常用\n10.0.0.8 db.local\n";
        let text = render_file("10.0.0.8 db.local", original);
        let (block, outside) = split_block(&text).unwrap();
        assert_eq!(block.as_deref(), Some("10.0.0.8 db.local"));
        assert_eq!(outside, "127.0.0.1 localhost\n\n# 常用\n10.0.0.8 db.local");
        let again = render_file(&block.unwrap(), &outside);
        assert_eq!(again, text);
    }

    #[test]
    fn no_block_keeps_whole_file_as_outside() {
        let (block, outside) = split_block("127.0.0.1 localhost\n::1 localhost\n").unwrap();
        assert!(block.is_none());
        assert_eq!(outside, "127.0.0.1 localhost\n::1 localhost");
    }

    #[test]
    fn unterminated_block_is_an_error() {
        let text = format!("{BLOCK_START}\n10.0.0.8 db.local\n");
        assert_eq!(split_block(&text).unwrap_err().code, ErrorCode::Io);
    }

    #[test]
    fn multiple_blocks_are_an_error() {
        let text = format!("{BLOCK_START}\na\n{BLOCK_END}\n{BLOCK_START}\nb\n{BLOCK_END}\n");
        assert_eq!(split_block(&text).unwrap_err().code, ErrorCode::Io);
    }

    #[test]
    fn store_round_trips_and_cleans_ids() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("hosts.json");
        let store = HostsStore {
            version: 1,
            groups: vec![
                HostsGroup {
                    id: String::new(),
                    name: "  开发  ".into(),
                    enabled: true,
                    content: "10.0.0.8 db.local".into(),
                },
                HostsGroup {
                    id: String::new(),
                    name: String::new(),
                    enabled: false,
                    content: String::new(),
                },
            ],
            applied_block: Some("old".into()),
        };
        write_store(&file, &store).unwrap();
        let read = read_store(&file).unwrap();
        assert_eq!(read.groups[0].id, "g0");
        assert_eq!(read.groups[1].id, "g1");
        assert_eq!(read.groups[0].name, "开发");
        assert_eq!(read.groups[1].name, "Group");
        assert_eq!(read.applied_block.as_deref(), Some("old"));
    }

    #[test]
    fn corrupt_or_unknown_store_reads_as_none() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("hosts.json");
        assert!(read_store(&file).is_none());
        fs::write(&file, b"{ broken").unwrap();
        assert!(read_store(&file).is_none());
        fs::write(&file, br#"{"version":9,"groups":[]}"#).unwrap();
        assert!(read_store(&file).is_none());
    }

    #[test]
    fn oversized_store_is_refused_without_truncating() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("hosts.json");
        let store = HostsStore {
            version: 1,
            groups: vec![HostsGroup {
                id: "big".into(),
                name: "big".into(),
                enabled: true,
                content: "x".repeat(MAX_BYTES + 1),
            }],
            applied_block: None,
        };
        assert_eq!(write_store(&file, &store).unwrap_err().code, ErrorCode::TooLarge);
        assert!(!file.exists(), "拒绝的那次不该留下半份存档");
    }

    #[test]
    fn backups_keep_only_the_latest_ten() {
        let tmp = tempfile::tempdir().unwrap();
        for index in 0..12 {
            let file = tmp.path().join(format!("hosts-{:03}.bak", index));
            fs::write(file, "x").unwrap();
        }
        backup(tmp.path(), "new").unwrap();
        let count = fs::read_dir(tmp.path()).unwrap().flatten().count();
        assert_eq!(count, KEEP_BACKUPS);
    }

    /// 提权那段 AppleScript 必须走 `-e`：少了它 osascript 把脚本文本当文件路径，
    /// 每次「启用分组 / 应用」都报 `No such file or directory`，密码框根本不出现。
    #[test]
    fn osascript_gets_the_script_through_e_flag() {
        let argv = osascript_argv("/usr/bin/install -m 0644 /tmp/x /etc/hosts");
        assert_eq!(argv[0], "-e");
        assert_eq!(argv[1], APPLY_SCRIPT);
        assert!(argv[2].starts_with("/usr/bin/install"));
    }

    #[test]
    fn shell_quote_handles_single_quotes() {
        assert_eq!(shell_quote("/tmp/a b"), "'/tmp/a b'");
        assert_eq!(shell_quote("it's"), "'it'\\''s'");
    }
}
