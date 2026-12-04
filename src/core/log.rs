//! 诊断日志：只写本机、路径脱敏、写失败静默。
//!
//! 口径（允许记什么、永不记什么、80 个埋点在哪儿）见
//! `.scratch/diagnostics-log/spec.md`。这里只落三件事：
//! - 写 `~/Library/Application Support/Bay/logs/bay.log`，超过 1 MB 轮转成 `bay.log.1`；
//! - `redact_path` / `redact_url`：路径留最后两层目录、文件名只留扩展名，URL 去 query；
//! - 兜底脱敏：任何一行里出现 `$HOME` 都换成 `~`，防调用点漏掉。

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

/// 单文件上限；超过就轮转成 `bay.log.1`（只留一份）。
const MAX_BYTES: u64 = 1 << 20;
/// 单行上限（字符）：异常的长行不进日志。
const MAX_LINE: usize = 8 * 1024;
/// 路径保留最后几层目录。
const KEEP_DIRS: usize = 2;

static DIR: OnceLock<PathBuf> = OnceLock::new();

/// 启动时调一次：建目录、记下位置、装 panic hook。之后再调无效。
pub fn init(data_dir: &Path) {
    let dir = data_dir.join("logs");
    let _ = fs::create_dir_all(&dir);
    let _ = DIR.set(dir);
    std::panic::set_hook(Box::new(|info| {
        let location = info
            .location()
            .map(|loc| format!("{}:{}", loc.file(), loc.line()))
            .unwrap_or_default();
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .map(|text| text.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_default();
        write(
            "err",
            "app.panic",
            &format!("at={location} {}", truncate(&redact_text(&payload), 200)),
            &[],
        );
    }));
}

pub fn info(tag: &str, msg: &str, fields: &[(&str, &str)]) {
    write("inf", tag, msg, fields);
}

pub fn warn(tag: &str, msg: &str, fields: &[(&str, &str)]) {
    write("wrn", tag, msg, fields);
}

pub fn error(tag: &str, msg: &str, fields: &[(&str, &str)]) {
    write("err", tag, msg, fields);
}

/// 路径的日志写法：家目录缩成 `~`，只留最后两层目录，文件名只留扩展名。
///
/// `/Users/me/Documents/2026/设计稿.png` → `~/…/2026/***.png`；
/// 外置卷保留卷名：`/Volumes/备份/a/b/c.md` → `/Volumes/备份/…/b/c.md`。
pub fn redact_path(path: &str) -> String {
    if path.is_empty() {
        return String::new();
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let shown = if !home.is_empty() && path == home {
        "~".to_string()
    } else if !home.is_empty() {
        match path.strip_prefix(&format!("{home}/")) {
            Some(rest) => format!("~/{rest}"),
            None => path.to_string(),
        }
    } else {
        path.to_string()
    };
    let Some((dirs, name)) = shown.rsplit_once('/') else {
        // 没有 `/` 的只有 `~` 与相对名：`~` 原样留着，其余当文件名打码。
        return if shown.starts_with('~') { "~".to_string() } else { "***".to_string() };
    };
    if name.is_empty() {
        return if dirs.is_empty() { "/".to_string() } else { shorten_dirs(dirs) };
    }
    let mut out = shorten_dirs(dirs);
    if !out.ends_with('/') {
        out.push('/');
    }
    out.push_str(&mask_name(name));
    out
}

/// URL 只留 `scheme://host/path`：query 与 fragment 一律丢掉。
pub fn redact_url(url: &str) -> String {
    let cut = url.find(['?', '#']).unwrap_or(url.len());
    truncate(&url[..cut], 200)
}

/// 系统版本：启动头与用户反馈对得上号用。
pub fn os_version() -> String {
    std::process::Command::new("/usr/bin/sw_vers")
        .arg("-productVersion")
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
        .unwrap_or_else(|| "unknown".to_string())
}

fn write(level: &str, tag: &str, msg: &str, fields: &[(&str, &str)]) {
    let Some(dir) = DIR.get() else {
        return;
    };
    append(dir, &compose(level, tag, msg, fields));
}

/// 一行的最终形状：时间戳、级别、tag、消息、`key=value`；整行过一遍兜底脱敏。
fn compose(level: &str, tag: &str, msg: &str, fields: &[(&str, &str)]) -> String {
    let mut line = String::with_capacity(160);
    line.push_str(&stamp());
    line.push(' ');
    line.push_str(level);
    line.push(' ');
    line.push_str(tag);
    if !msg.is_empty() {
        line.push(' ');
        line.push_str(msg);
    }
    for (key, value) in fields {
        if value.is_empty() {
            continue;
        }
        line.push(' ');
        line.push_str(key);
        line.push('=');
        // 字段值不能带空格：`key=value` 按空格切开才认得出来（`Application Support` 就是例子）。
        line.push_str(&value.replace(' ', "_"));
    }
    truncate(&redact_text(&line), MAX_LINE)
}

/// 一行一次 open/append/close：没有锁，也不会因为日志失败影响调用方。
fn append(dir: &Path, line: &str) {
    let file = dir.join("bay.log");
    rotate(&file);
    let Ok(mut handle) = OpenOptions::new().create(true).append(true).open(&file) else {
        return;
    };
    let _ = handle.write_all(line.as_bytes());
    let _ = handle.write_all(b"\n");
}

fn rotate(file: &Path) {
    let Ok(meta) = fs::metadata(file) else {
        return;
    };
    if meta.len() > MAX_BYTES {
        let _ = fs::rename(file, file.with_extension("log.1"));
    }
}

/// `2026-12-04 12:03:11.234`
fn stamp() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let seconds = now.as_secs() as libc::time_t;
    let millis = now.subsec_millis();
    let mut tm = unsafe { std::mem::zeroed::<libc::tm>() };
    unsafe { libc::localtime_r(&seconds, &mut tm) };
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:03}",
        tm.tm_year + 1900,
        tm.tm_mon + 1,
        tm.tm_mday,
        tm.tm_hour,
        tm.tm_min,
        tm.tm_sec,
        millis
    )
}

/// 兜底脱敏：调用了 `redact_path` 的路径不受影响，漏掉的地方把 `$HOME` 换成 `~`。
fn redact_text(text: &str) -> String {
    let home = std::env::var("HOME").unwrap_or_default();
    let replaced = if home.len() > 1 {
        text.replace(&home, "~")
    } else {
        text.to_string()
    };
    replaced.replace(['\n', '\r'], " ")
}

fn truncate(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    text.chars().take(max).collect::<String>() + "…"
}

fn shorten_dirs(dirs: &str) -> String {
    let (prefix, rest) = if dirs == "~" {
        ("~", "")
    } else if let Some(rest) = dirs.strip_prefix("~/") {
        ("~", rest)
    } else if let Some(rest) = dirs.strip_prefix('/') {
        ("", rest)
    } else {
        ("", dirs)
    };
    let parts: Vec<&str> = rest.split('/').filter(|part| !part.is_empty()).collect();
    if parts.len() <= KEEP_DIRS {
        return if prefix.is_empty() {
            format!("/{}", parts.join("/"))
        } else {
            format!("{prefix}/{}", parts.join("/"))
        };
    }
    let tail = parts[parts.len() - KEEP_DIRS..].join("/");
    if parts[0] == "Volumes" && parts.len() > KEEP_DIRS + 1 {
        return format!("/Volumes/{}/…/{tail}", parts[1]);
    }
    if prefix.is_empty() {
        format!("/…/{tail}")
    } else {
        format!("{prefix}/…/{tail}")
    }
}

fn mask_name(name: &str) -> String {
    if name.is_empty() {
        return String::new();
    }
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return "***".to_string();
    };
    let hidden = stem.is_empty();
    if hidden || ext.is_empty() || ext.len() > 16 || ext.contains('.') {
        return "***".to_string();
    }
    format!("***.{}", ext.to_ascii_lowercase())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_keeps_tail_dirs_masks_name_and_drops_home() {
        let home = std::env::var("HOME").unwrap_or_default();
        let deep = format!("{home}/Documents/2026/设计 稿/海报.PNG");
        assert_eq!(redact_path(&deep), "~/…/2026/设计 稿/***.png");
        let shallow = format!("{home}/note.md");
        assert_eq!(redact_path(&shallow), "~/***.md");
        assert_eq!(redact_path("/tmp"), "/***");
        assert_eq!(redact_path("~"), "~");
        assert_eq!(redact_path(""), "");
        assert_eq!(redact_path("/Volumes/Backup/x/y/z.tar.gz"), "/Volumes/Backup/…/x/y/***.gz");
    }

    #[test]
    fn field_values_keep_no_spaces_and_home_never_leaks() {
        let home = std::env::var("HOME").unwrap_or_default();
        let line = compose(
            "inf",
            "app.boot",
            "启动",
            &[
                ("data", &format!("{home}/Library/Application Support/Bay")),
                ("note", ""),
            ],
        );
        assert!(line.contains("data="), "字段没写出来: {line}");
        assert!(!line.contains("Application Support"), "字段值里不能有空格: {line}");
        assert!(!line.contains(&home), "家目录没被缩成 ~: {line}");
    }

    #[test]
    fn url_drops_query_and_fragment() {
        assert_eq!(
            redact_url("https://api.github.com/repos/a/b/releases?page=2#x"),
            "https://api.github.com/repos/a/b/releases"
        );
    }

    #[test]
    fn append_writes_lines_and_rotates_past_the_limit() {
        let dir = tempfile::tempdir().unwrap();
        append(dir.path(), "first");
        let file = dir.path().join("bay.log");
        assert!(fs::read_to_string(&file).unwrap().contains("first"));
        // 撑过上限后轮转：旧内容进 .1，新文件从空开始。
        for _ in 0..200 {
            append(dir.path(), &"x".repeat(6000));
        }
        assert!(dir.path().join("bay.log.1").exists());
        let rotated = fs::read_to_string(dir.path().join("bay.log.1")).unwrap();
        assert!(rotated.contains("first"));
    }
}
