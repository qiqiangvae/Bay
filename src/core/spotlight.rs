use crate::core::browse::{build_entry, build_ignore, Entry, HiddenAllow};
use crate::core::error::{ErrorCode, FsError};
use crate::i18n::t;
use ignore::gitignore::Gitignore;
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

/// 一次查询最多收这么多条路径：搜单个字母时整盘命中可能几十万，
/// 读满就停。这里只收路径字符串，排序截断后才对前 50 条做 stat。
pub const SCAN_LIMIT: usize = 20_000;
/// 交给浮层的最多条数。排序后取前这么多。
pub const RESULT_LIMIT: usize = 50;

pub struct SpotlightReport {
    /// 读到的命中条数；达到上限时只代表「至少这么多」。
    pub total: usize,
    pub truncated: bool,
}

/// 全盘按文件名搜。结果在返回前排好序：当前目录子树优先，其次前缀命中，再按名字长度与路径深浅。
/// 取消靠 `cancel`：每读一条检查一次，命中上限或取消时都会杀掉 mdfind。
pub fn search(
    query: &str,
    current_dir: Option<&str>,
    show_hidden: bool,
    always_show: &str,
    rules: &str,
    cancel: Arc<AtomicBool>,
) -> Result<(Vec<Entry>, SpotlightReport), FsError> {
    // 通配符在构造谓词前就剔掉：只打一个 `*` 时不该变成整盘全量查询。
    let needle: String = query
        .trim()
        .chars()
        .filter(|ch| !matches!(ch, '*' | '?'))
        .collect::<String>()
        .to_lowercase();
    if needle.is_empty() {
        return Ok((
            Vec::new(),
            SpotlightReport {
                total: 0,
                truncated: false,
            },
        ));
    }

    let mut child = Command::new("/usr/bin/mdfind")
        .arg("-0")
        .arg(predicate(&needle))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| FsError::from_io(&e, None))?;

    let Some(stdout) = child.stdout.take() else {
        let _ = child.wait();
        return Err(FsError::new(
            ErrorCode::Io,
            t("Spotlight 查询没有输出", &[]),
            None,
        ));
    };
    let mut reader = BufReader::new(stdout);
    // 过滤规则与目录搜索同一份（设置 › 搜索，gitignore 语法）；
    // 根取 `/`，规则里的 `target/` 按任意层级匹配，不绑某个项目目录。
    let skip = build_ignore(Path::new("/"), rules);
    // 先只收 (路径, 文件名)：这一层不做 stat，读两万条也只要几十毫秒；
    // 排序截到 50 条以后再问文件系统，才不会被整盘命中的无关文件拖慢。
    let mut hits: Vec<(String, String)> = Vec::new();
    let mut truncated = false;
    let mut buf = Vec::new();

    let read = loop {
        buf.clear();
        match reader.read_until(0, &mut buf) {
            Ok(0) => break Ok(()),
            Ok(_) => {}
            Err(err) => break Err(err),
        }
        if buf.last() == Some(&0) {
            buf.pop();
        }
        if buf.is_empty() {
            continue;
        }
        if cancel.load(Ordering::Acquire) {
            break Err(std::io::Error::from(std::io::ErrorKind::Interrupted));
        }
        let path = String::from_utf8_lossy(&buf).to_string();
        let Some(name) = Path::new(&path)
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.to_string())
        else {
            continue;
        };
        // 查询串里的通配符已经剔掉，这里再按字面量卡一遍：既保证语义与目录搜索一致，
        // 也挡住索引里大小写 / 归一化对不上的残留。
        if !name.to_lowercase().contains(&needle) {
            continue;
        }
        if ignored(&skip, &path) {
            continue;
        }
        hits.push((path, name));
        if hits.len() >= SCAN_LIMIT {
            truncated = true;
            break Err(std::io::Error::from(std::io::ErrorKind::Interrupted));
        }
    };

    let cancelled = cancel.load(Ordering::Acquire);
    // 提前结束（命中上限 / 取消 / 读失败）时 mdfind 可能还活着：先杀再读 stderr 与收尸，
    // 否则 read_to_string 会一直等一个还在输出的进程。
    if read.is_err() {
        let _ = child.kill();
    }
    let mut stderr = String::new();
    if let Some(mut pipe) = child.stderr.take() {
        let _ = pipe.read_to_string(&mut stderr);
    }
    drop(reader);
    let status = child.wait().ok();

    if cancelled {
        return Err(FsError::cancelled());
    }
    // 读满上限是我们自己杀掉的，不是查询失败；读到 EOF 正常结束时才看退出码。
    if !truncated {
        if let Err(err) = read {
            if status.and_then(|s| s.code()).is_some_and(|code| code != 0) {
                return Err(FsError::new(
                    ErrorCode::Io,
                    t("Spotlight 查询失败：{err}", &[("err", stderr.trim())]),
                    None,
                ));
            }
            return Err(FsError::from_io(&err, None));
        }
        if let Some(status) = status {
            if !status.success() {
                return Err(FsError::new(
                    ErrorCode::Io,
                    t("Spotlight 查询失败：{err}", &[("err", stderr.trim())]),
                    None,
                ));
            }
        }
    }

    let total = hits.len();
    hits.sort_by_key(|(path, name)| rank_key(name, path, &needle, current_dir));
    hits.truncate(RESULT_LIMIT);
    let allow = HiddenAllow::parse(always_show);
    let entries: Vec<Entry> = hits
        .iter()
        .filter_map(|(path, _)| build_entry(Path::new(path), show_hidden, &allow))
        .collect();
    Ok((entries, SpotlightReport { total, truncated }))
}

/// 命中路径的任何一级父目录命中规则也算过滤：`target/` 因此能挡掉任意层级 target 下的条目。
/// 目录自身（`.../target`）按非目录判断，搜「target」时仍能看见那个目录。
fn ignored(skip: &Gitignore, path: &str) -> bool {
    skip.matched_path_or_any_parents(path, false).is_ignore()
}

/// 构造 Spotlight 谓词。`*` / `?` 是 LIKE 通配符，直接剔掉：正常按名字搜索用不到它们，
/// 留着会让一个 `*` 变成整盘全量查询；单引号与反斜杠按字面量转义。
pub fn predicate(query: &str) -> String {
    let mut needle = String::with_capacity(query.len() + 8);
    for ch in query.chars() {
        match ch {
            '\\' | '\'' => {
                needle.push('\\');
                needle.push(ch);
            }
            '*' | '?' => {}
            _ => needle.push(ch),
        }
    }
    format!("kMDItemFSName == '*{needle}*'c")
}

/// 越小越靠前：非当前目录子树、非前缀命中、名字越长、路径越深都往后排。
pub fn rank_key(
    name: &str,
    path: &str,
    needle: &str,
    current_dir: Option<&str>,
) -> (bool, bool, usize, usize) {
    let lower = name.to_lowercase();
    let in_tree = current_dir.is_some_and(|dir| in_tree(path, dir));
    (
        !in_tree,
        !lower.starts_with(needle),
        name.chars().count(),
        path.matches('/').count(),
    )
}

fn in_tree(path: &str, dir: &str) -> bool {
    let dir = dir.trim_end_matches('/');
    !dir.is_empty()
        && dir.starts_with('/')
        && path.starts_with(dir)
        && path.as_bytes().get(dir.len()) == Some(&b'/')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn predicate_quotes_the_needle() {
        assert_eq!(predicate("browse"), "kMDItemFSName == '*browse*'c");
        assert_eq!(predicate("o'neil"), "kMDItemFSName == '*o\\'neil*'c");
        assert_eq!(predicate(r"a\b"), "kMDItemFSName == '*a\\\\b*'c");
    }

    #[test]
    fn wildcards_are_not_forwarded() {
        assert_eq!(predicate("*"), "kMDItemFSName == '**'c");
        assert_eq!(predicate("a*b?c"), "kMDItemFSName == '*abc*'c");
    }

    #[test]
    fn subtree_hits_rank_first() {
        let dir = "/Users/me/Code/Bay";
        let bay = rank_key("bay.rs", "/Users/me/Code/Bay/bay.rs", "bay", Some(dir));
        let other = rank_key("bay.rs", "/Users/me/Documents/bay.rs", "bay", Some(dir));
        assert!(bay < other);
    }

    #[test]
    fn prefix_beats_substring_and_shorter_names_win() {
        let dir = None;
        assert!(
            rank_key("bay.rs", "/a/bay.rs", "bay", dir)
                < rank_key("mbayo.rs", "/a/mbayo.rs", "bay", dir)
        );
        assert!(
            rank_key("bay.rs", "/a/bay.rs", "bay", dir)
                < rank_key("bay-longer.rs", "/a/bay-longer.rs", "bay", dir)
        );
        assert!(
            rank_key("bay.rs", "/a/bay.rs", "bay", dir)
                < rank_key("bay.rs", "/a/x/y/bay.rs", "bay", dir)
        );
    }

    #[test]
    fn a_sibling_with_a_shared_prefix_is_not_in_the_tree() {
        assert!(!in_tree("/Users/me/Code/Bay2/x", "/Users/me/Code/Bay"));
        assert!(in_tree("/Users/me/Code/Bay/x", "/Users/me/Code/Bay/"));
    }

    #[test]
    fn rules_prune_target_and_node_modules_at_any_depth() {
        let skip = build_ignore(Path::new("/"), "node_modules/\ntarget/");
        assert!(ignored(&skip, "/Users/me/proj/target/debug/Bay"));
        assert!(ignored(&skip, "/Users/me/proj/node_modules/pkg/x.js"));
        assert!(!ignored(&skip, "/Users/me/proj/src/main.rs"));
    }

    #[test]
    fn empty_rules_keep_everything() {
        let skip = build_ignore(Path::new("/"), "");
        assert!(!ignored(&skip, "/Users/me/proj/target/debug/Bay"));
    }

    #[test]
    fn the_users_rules_are_the_only_filter() {
        // 只写自己的规则：没写 target 就不过滤 target，过滤需求跟着设置走。
        let skip = build_ignore(Path::new("/"), "*.log");
        assert!(!ignored(&skip, "/Users/me/proj/target/debug/Bay"));
        assert!(ignored(&skip, "/Users/me/proj/debug.log"));
    }
}
