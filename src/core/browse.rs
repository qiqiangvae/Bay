use crate::core::error::{ErrorCode, FsError};
use crate::core::pathutil;
use crate::i18n::t;
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::os::macos::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;

/// UF_HIDDEN：Finder 里标记为隐藏的文件（如 ~/Library）。
const UF_HIDDEN: u32 = 0x8000;

const BUNDLE_EXTS: [&str; 8] = [
    "app",
    "bundle",
    "framework",
    "plugin",
    "kext",
    "prefpane",
    "qlgenerator",
    "xpc",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    Dir,
    File,
    Symlink,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// 原始名字，保留卷返回的 NFD 形态。
    pub name: String,
    pub path: String,
    pub kind: EntryKind,
    /// 目录为 0。
    pub size: u64,
    pub mtime_ms: i64,
    /// 创建时间（birthtime）；文件系统不给时为 0。
    pub born_ms: i64,
    /// 小写、不带点；`.gitignore` 这类点开头文件为 None。符号链接取目标的扩展名。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ext: Option<String>,
    #[serde(skip_serializing_if = "is_false")]
    pub is_hidden: bool,
    /// .app/.bundle 等，列表里按单条目展示，交给系统打开。符号链接按目标的名字判定。
    #[serde(skip_serializing_if = "is_false")]
    pub is_bundle: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symlink_target: Option<String>,
    /// 符号链接指向目录时为 true，双击按「进入目录」处理。
    #[serde(skip_serializing_if = "is_false")]
    pub target_is_dir: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub readonly: bool,
}

/// 下面这几个的默认值是 false / None，序列化时整个键省掉：
/// 一万条目一份列表能少三成 IPC 载荷，前端按 `undefined` 读同一个意思。
fn is_false(value: &bool) -> bool {
    !*value
}

pub fn is_bundle_name(name: &str) -> bool {
    match name.rfind('.') {
        Some(i) => BUNDLE_EXTS.contains(&name[i + 1..].to_lowercase().as_str()),
        None => false,
    }
}

fn mtime_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// 创建时间与 mtime 来自同一次 stat，不额外打系统调用。
fn born_ms(meta: &fs::Metadata) -> i64 {
    meta.created()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// 「始终显示的隐藏项」名单：一行一条，按条目名匹配、不区分大小写，`*` 与 `?` 是通配。
/// 一次解析给整批条目共用；空行与 `#` 注释忽略，空名单不放行任何东西。
pub(crate) struct HiddenAllow {
    patterns: Vec<Vec<char>>,
}

impl HiddenAllow {
    pub(crate) fn parse(rules: &str) -> Self {
        let patterns = rules
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with('#'))
            .map(|line| line.to_lowercase().chars().collect())
            .collect();
        Self { patterns }
    }

    fn allows(&self, name: &str) -> bool {
        if self.patterns.is_empty() {
            return false;
        }
        let name: Vec<char> = name.to_lowercase().chars().collect();
        self.patterns
            .iter()
            .any(|pattern| wildcard_match(pattern, &name))
    }
}

/// `*` 匹配任意串（含空）、`?` 匹配单个字符；两边都已小写化，这里只管形状。
fn wildcard_match(pattern: &[char], name: &[char]) -> bool {
    let (mut p, mut n) = (0usize, 0usize);
    let (mut star, mut resume) = (None, 0usize);
    while n < name.len() {
        if p < pattern.len() && (pattern[p] == '?' || pattern[p] == name[n]) {
            p += 1;
            n += 1;
        } else if p < pattern.len() && pattern[p] == '*' {
            star = Some(p);
            p += 1;
            resume = n;
        } else if let Some(at) = star {
            p = at + 1;
            resume += 1;
            n = resume;
        } else {
            return false;
        }
    }
    while p < pattern.len() && pattern[p] == '*' {
        p += 1;
    }
    p == pattern.len()
}

pub(crate) fn build_entry(path: &Path, show_hidden: bool, allow: &HiddenAllow) -> Option<Entry> {
    let name = pathutil::file_name_of(path)?;
    let link_meta = fs::symlink_metadata(path).ok()?;
    let (kind, size, mtime_meta, symlink_target, is_dir, target_is_dir) =
        if link_meta.file_type().is_symlink() {
            let target = fs::read_link(path).ok();
            let target_is_dir = fs::metadata(path).map(|m| m.is_dir()).unwrap_or(false);
            // 符号链接按链接本身展示；大小取目标的字节数会让列表跳动，固定 0。
            (
                EntryKind::Symlink,
                0,
                &link_meta,
                target,
                false,
                target_is_dir,
            )
        } else if link_meta.is_dir() {
            (EntryKind::Dir, 0, &link_meta, None, true, false)
        } else {
            (
                EntryKind::File,
                link_meta.len(),
                &link_meta,
                None,
                false,
                false,
            )
        };
    let is_hidden = pathutil::is_hidden_name(&name) || link_meta.st_flags() & UF_HIDDEN != 0;
    if is_hidden && !show_hidden && !allow.allows(&name) {
        return None;
    }
    let readonly = link_meta.permissions().readonly();
    // 符号链接的扩展名与包类型按目标算：列表要写目标真正的类型，链接形态另有一枚标识。
    let target_name = symlink_target
        .as_deref()
        .and_then(|t| Path::new(t).file_name())
        .map(|n| n.to_string_lossy().to_string());
    let ext = match kind {
        EntryKind::File => path.extension().map(|e| e.to_string_lossy().to_lowercase()),
        EntryKind::Symlink => target_name
            .as_deref()
            .and_then(|n| Path::new(n).extension())
            .map(|e| e.to_string_lossy().to_lowercase()),
        EntryKind::Dir => None,
    };
    let is_bundle = if kind == EntryKind::Symlink {
        target_name.as_deref().map(is_bundle_name).unwrap_or(false)
    } else {
        is_dir && is_bundle_name(&name)
    };
    Some(Entry {
        is_hidden,
        is_bundle,
        ext,
        name,
        path: path.to_string_lossy().to_string(),
        kind,
        size,
        mtime_ms: mtime_ms(mtime_meta),
        born_ms: born_ms(mtime_meta),
        symlink_target: symlink_target.map(|t| t.to_string_lossy().to_string()),
        target_is_dir,
        readonly,
    })
}

/// 单目录枚举，隐藏过滤在这里做；`always_show` 是「始终显示的隐藏项」名单，与搜索共用同一份判定。
/// 排序由前端负责。每 256 条回调一批，按 cancel 提前收尾。
pub fn read_entries(
    dir: &str,
    show_hidden: bool,
    always_show: &str,
    cancel: &std::sync::atomic::AtomicBool,
    mut on_chunk: impl FnMut(Vec<Entry>),
) -> Result<usize, FsError> {
    let dir_path = Path::new(dir);
    let meta = fs::metadata(dir_path).map_err(|e| FsError::from_io(&e, Some(dir)))?;
    if !meta.is_dir() {
        return Err(FsError::new(
            ErrorCode::NotADirectory,
            t("不是目录：{dir}", &[("dir", dir)]),
            Some(dir),
        ));
    }
    let allow = HiddenAllow::parse(always_show);
    let rd = fs::read_dir(dir_path).map_err(|e| FsError::from_io(&e, Some(dir)))?;
    let started = std::time::Instant::now();
    let mut total = 0usize;
    let mut skipped = 0usize;
    let mut batch: Vec<Entry> = Vec::with_capacity(256);
    for item in rd {
        if cancel.load(std::sync::atomic::Ordering::Acquire) {
            crate::core::log::warn(
                "dir.read",
                "取消",
                &[("path", &crate::core::log::redact_path(dir)), ("read", &total.to_string())],
            );
            return Err(FsError::cancelled());
        }
        let Ok(item) = item else {
            skipped += 1;
            continue;
        };
        if let Some(entry) = build_entry(&item.path(), show_hidden, &allow) {
            total += 1;
            batch.push(entry);
        }
        if batch.len() >= 256 {
            on_chunk(std::mem::take(&mut batch));
            batch.reserve(256);
        }
    }
    if !batch.is_empty() {
        on_chunk(batch);
    }
    crate::core::log::info(
        "dir.read",
        "已列出",
        &[
            ("path", &crate::core::log::redact_path(dir)),
            ("total", &total.to_string()),
            ("skipped", &skipped.to_string()),
            ("ms", &started.elapsed().as_millis().to_string()),
        ],
    );
    Ok(total)
}

/// 全局过滤规则：一行一条，语法同 `.gitignore`（`#` 注释、`!` 例外、目录尾斜杠）。
/// 不区分大小写、只作用于搜索的递归；空串就是不过滤。规则文本由前端存在 `state.json` 里。
pub(crate) fn build_ignore(root: &Path, rules: &str) -> Gitignore {
    let mut builder = GitignoreBuilder::new(root);
    let _ = builder.case_insensitive(true);
    for line in rules.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        // 写错的一条只作废它自己，不连坐整份规则。
        let _ = builder.add_line(None, line);
    }
    builder.build().unwrap_or_else(|_| Gitignore::empty())
}

pub struct SearchReport {
    pub total: usize,
    /// 被剪掉的目录名，按首次遇到顺序去重，用来告诉用户哪些地方没搜。
    pub skipped: Vec<String>,
    pub skipped_count: usize,
}

/// 递归搜索文件名。遍历交给 `ignore`（取消 = `filter_entry` 剪枝），命中判定与 `Entry` 语义仍走 `build_entry`。
/// `always_show` 是「始终显示的隐藏项」名单，与列表同一份判定；`rules` 是全局过滤规则（gitignore 语法）：
/// 命中目录就不进去，命中文件就不进结果。
///
/// 被剪掉的目录自身不会被 `Walk` 吐出来，所以先记下它们的路径，遍历结束后补一次命中判断：
/// 用户搜的就是 `node_modules` 这个名字时，那条目录仍应出现在结果里。
pub fn search_entries(
    dir: &str,
    query: &str,
    show_hidden: bool,
    always_show: &str,
    rules: &str,
    cancel: Arc<AtomicBool>,
    mut on_chunk: impl FnMut(Vec<Entry>),
) -> Result<SearchReport, FsError> {
    let root = Path::new(dir);
    let meta = fs::metadata(root).map_err(|e| FsError::from_io(&e, Some(dir)))?;
    if !meta.is_dir() {
        return Err(FsError::new(
            ErrorCode::NotADirectory,
            t("不是目录：{dir}", &[("dir", dir)]),
            Some(dir),
        ));
    }
    let allow = HiddenAllow::parse(always_show);
    let needle = query.trim().to_lowercase();
    let ignore = build_ignore(root, rules);
    let dir_ignore = ignore.clone();
    let pruned: Arc<Mutex<Vec<PathBuf>>> = Arc::new(Mutex::new(Vec::new()));
    let record = Arc::clone(&pruned);
    let watch = Arc::clone(&cancel);

    let mut builder = ignore::WalkBuilder::new(root);
    builder
        .standard_filters(false)
        .hidden(false)
        .follow_links(false)
        .sort_by_file_name(|a, b| a.cmp(b))
        .add_custom_ignore_filename(".bayignore")
        .filter_entry(move |item| {
            if watch.load(Ordering::Acquire) {
                return false;
            }
            // 根目录永远不剪：用户就是在它里面发起搜索的。
            if item.depth() == 0 || !item.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
                return true;
            }
            let name = item.file_name().to_string_lossy().to_lowercase();
            // 包按单个条目看待，和列表里一样不展开内容。
            if is_bundle_name(&name) {
                return false;
            }
            // 目录名命中规则：不进去，但记下来（被剪掉的目录自身仍可被搜到）。
            if dir_ignore.matched(item.path(), true).is_ignore() {
                record.lock().unwrap().push(item.path().to_path_buf());
                return false;
            }
            true
        });

    let mut total = 0usize;
    let mut batch: Vec<Entry> = Vec::with_capacity(256);
    for item in builder.build() {
        if cancel.load(Ordering::Acquire) {
            return Err(FsError::cancelled());
        }
        let Ok(item) = item else { continue };
        if item.depth() == 0 {
            continue;
        }
        // 文件命中规则就不进结果；目录已经在 filter_entry 里剪掉，不会走到这里。
        let is_dir = item.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
        if !is_dir && ignore.matched(item.path(), false).is_ignore() {
            continue;
        }
        // 判名用手里的文件名就够：命中之前不必为每个访问到的文件都 stat 一次。
        if !item.file_name().to_string_lossy().to_lowercase().contains(&needle) {
            continue;
        }
        let Some(entry) = build_entry(item.path(), show_hidden, &allow) else {
            continue;
        };
        total += 1;
        batch.push(entry);
        if batch.len() >= 256 {
            on_chunk(std::mem::take(&mut batch));
            batch.reserve(256);
        }
    }

    let pruned_paths = std::mem::take(&mut *pruned.lock().unwrap());
    let skipped_count = pruned_paths.len();
    let mut skipped: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for path in pruned_paths {
        let Some(name) = path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
        else {
            continue;
        };
        // 去重按集合走：剪掉的目录可能成千上万，别两两比。
        if seen.insert(name.clone()) {
            skipped.push(name.clone());
        }
        if !name.to_lowercase().contains(&needle) {
            continue;
        }
        let Some(entry) = build_entry(&path, show_hidden, &allow) else {
            continue;
        };
        total += 1;
        batch.push(entry);
    }

    if !batch.is_empty() {
        on_chunk(batch);
    }
    Ok(SearchReport {
        total,
        skipped,
        skipped_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;

    #[test]
    fn lists_entries_and_filters_hidden() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("sub")).unwrap();
        File::create(root.join("a.txt")).unwrap();
        File::create(root.join(".secret")).unwrap();

        let cancel = std::sync::atomic::AtomicBool::new(false);
        let mut names = Vec::new();
        let total = read_entries(root.to_str().unwrap(), false, "", &cancel, |batch| {
            names.extend(batch.into_iter().map(|e| e.name));
        })
        .unwrap();
        assert_eq!(total, 2);
        assert!(names.contains(&"sub".to_string()));
        assert!(names.contains(&"a.txt".to_string()));

        let mut all = Vec::new();
        read_entries(root.to_str().unwrap(), true, "", &cancel, |batch| {
            all.extend(batch.into_iter().map(|e| e.name));
        })
        .unwrap();
        assert!(all.contains(&".secret".to_string()));
    }

    /// 名单只放行命中的隐藏项：大小写不敏感、`*` 与 `?` 通配，没命中的仍然过滤。
    #[test]
    fn always_show_reveals_matching_hidden_entries() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        File::create(root.join(".env")).unwrap();
        File::create(root.join(".env.local")).unwrap();
        File::create(root.join(".secret")).unwrap();
        File::create(root.join("plain.txt")).unwrap();

        let cancel = std::sync::atomic::AtomicBool::new(false);
        let mut entries = Vec::new();
        read_entries(root.to_str().unwrap(), false, ".ENV*\n?secret", &cancel, |b| {
            entries.extend(b)
        })
        .unwrap();

        let mut names: Vec<&str> = entries.iter().map(|e| e.name.as_str()).collect();
        names.sort_unstable();
        assert_eq!(names, vec![".env", ".env.local", ".secret", "plain.txt"]);
        assert!(entries
            .iter()
            .filter(|e| e.name.starts_with('.'))
            .all(|e| e.is_hidden));
    }

    #[test]
    fn hidden_allow_ignores_comments_and_blank_lines() {
        let allow = HiddenAllow::parse("\n# 注释\n  .SSH  \n\n");
        assert!(allow.allows(".ssh"));
        assert!(!allow.allows(".git"));
        assert!(!HiddenAllow::parse("").allows(".ssh"));
    }

    #[test]
    fn entry_reports_bundle_and_ext() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("Fake.app")).unwrap();
        File::create(root.join("Note.MD")).unwrap();

        let cancel = std::sync::atomic::AtomicBool::new(false);
        let mut entries = Vec::new();
        read_entries(root.to_str().unwrap(), false, "", &cancel, |b| {
            entries.extend(b)
        })
        .unwrap();
        let app = entries.iter().find(|e| e.name == "Fake.app").unwrap();
        assert!(app.is_bundle);
        assert_eq!(app.kind, EntryKind::Dir);
        let note = entries.iter().find(|e| e.name == "Note.MD").unwrap();
        assert_eq!(note.ext.as_deref(), Some("md"));
        assert_eq!(note.kind, EntryKind::File);
    }

    /// 符号链接的种类按目标算：扩展名取目标的名字，指向 .app 的算包。
    #[test]
    fn symlink_reports_target_ext_and_bundle() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        File::create(root.join("photo.heic")).unwrap();
        fs::create_dir(root.join("Fake.app")).unwrap();
        std::os::unix::fs::symlink("photo.heic", root.join("照片")).unwrap();
        std::os::unix::fs::symlink("Fake.app", root.join("应用副本")).unwrap();

        let cancel = std::sync::atomic::AtomicBool::new(false);
        let mut entries = Vec::new();
        read_entries(root.to_str().unwrap(), false, "", &cancel, |b| {
            entries.extend(b)
        })
        .unwrap();
        let photo = entries.iter().find(|e| e.name == "照片").unwrap();
        assert_eq!(photo.kind, EntryKind::Symlink);
        assert_eq!(photo.ext.as_deref(), Some("heic"));
        assert!(!photo.is_bundle);
        let app = entries.iter().find(|e| e.name == "应用副本").unwrap();
        assert_eq!(app.kind, EntryKind::Symlink);
        assert!(app.is_bundle);
        assert!(app.target_is_dir);
    }

    /// 序列化省掉默认值：前端按 `undefined` 读，字段名一旦漏掉就是整份协议变了。
    #[test]
    fn entry_json_omits_default_flags() {
        let tmp = tempfile::tempdir().unwrap();
        File::create(tmp.path().join("plain.txt")).unwrap();

        let cancel = std::sync::atomic::AtomicBool::new(false);
        let mut json = String::new();
        read_entries(tmp.path().to_str().unwrap(), false, "", &cancel, |batch| {
            json = serde_json::to_string(&batch).unwrap();
        })
        .unwrap();

        assert!(!json.contains("isHidden"), "{json}");
        assert!(!json.contains("isBundle"), "{json}");
        assert!(!json.contains("symlinkTarget"), "{json}");
        assert!(!json.contains("targetIsDir"), "{json}");
        assert!(!json.contains("readonly"), "{json}");
        assert!(json.contains("\"ext\":\"txt\""), "{json}");
    }

    #[test]
    fn missing_dir_maps_to_not_found() {
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let err = read_entries("/definitely/not/here", false, "", &cancel, |_| {}).unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
    }

    fn search_names(root: &std::path::Path, query: &str, rules: &str) -> (Vec<String>, usize) {
        search_names_with(root, query, "", rules)
    }

    fn search_names_with(
        root: &std::path::Path,
        query: &str,
        always_show: &str,
        rules: &str,
    ) -> (Vec<String>, usize) {
        let cancel = Arc::new(AtomicBool::new(false));
        let mut names = Vec::new();
        let report = search_entries(
            root.to_str().unwrap(),
            query,
            false,
            always_show,
            rules,
            cancel,
            |batch| {
                names.extend(batch.into_iter().map(|e| e.name));
            },
        )
        .unwrap();
        (names, report.skipped_count)
    }

    /// 与设置页的默认值同一份：内置的 7 个目录名现在是默认规则。
    const DEFAULT_RULES: &str = "node_modules/\n.git/\ntarget/\ndist/\nbuild/\n.next/\n.venv/";

    #[test]
    fn search_prunes_noise_dirs_and_counts_them() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("src/deep")).unwrap();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        fs::create_dir(root.join(".git")).unwrap();
        File::create(root.join("src/state.rs")).unwrap();
        File::create(root.join("src/deep/state_map.rs")).unwrap();
        File::create(root.join("node_modules/pkg/state.js")).unwrap();
        File::create(root.join("notes.txt")).unwrap();

        let (names, skipped) = search_names(root, "state", DEFAULT_RULES);
        assert!(names.contains(&"state.rs".to_string()));
        assert!(names.contains(&"state_map.rs".to_string()));
        // 剪枝后不再进入依赖目录，也不进入点目录。
        assert!(!names.contains(&"state.js".to_string()));
        assert_eq!(skipped, 2);
    }

    /// 搜索与列表共用名单：被名单放行的隐藏文件能搜到，没放行的仍然不出现。
    #[test]
    fn always_show_applies_to_search() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        File::create(root.join(".env")).unwrap();
        File::create(root.join(".secret")).unwrap();

        let (names, _) = search_names(root, "e", "");
        assert!(names.is_empty());

        let (names, _) = search_names_with(root, "e", ".env", "");
        assert!(names.contains(&".env".to_string()));
        assert!(!names.contains(&".secret".to_string()));
    }

    #[test]
    fn search_without_rules_finds_dependency_files() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        File::create(root.join("node_modules/pkg/state.js")).unwrap();

        let (names, skipped) = search_names(root, "state", "");
        assert_eq!(names, vec!["state.js".to_string()]);
        assert_eq!(skipped, 0);
    }

    #[test]
    fn search_does_not_prune_its_own_root() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("node_modules");
        fs::create_dir_all(&root).unwrap();
        File::create(root.join("state.js")).unwrap();

        let (names, skipped) = search_names(&root, "state", DEFAULT_RULES);
        assert_eq!(names, vec!["state.js".to_string()]);
        assert_eq!(skipped, 0);
    }

    #[test]
    fn pruned_dir_itself_still_matches() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();

        let (names, skipped) = search_names(root, "node_modules", DEFAULT_RULES);
        // 目录自身仍作为一条结果出现，只是不进去。
        assert!(names.contains(&"node_modules".to_string()));
        assert_eq!(skipped, 1);
    }

    #[test]
    fn rules_hide_files_and_negation_brings_them_back() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("sub")).unwrap();
        File::create(root.join("app.log")).unwrap();
        File::create(root.join("keep.log")).unwrap();
        File::create(root.join("notes.txt")).unwrap();

        let (names, _) = search_names(root, "log", "*.log");
        assert!(names.is_empty());

        // 最后一条命中的规则赢：! 写例外。
        let (names, _) = search_names(root, "log", "*.log\n!keep.log");
        assert_eq!(names, vec!["keep.log".to_string()]);
    }

    #[test]
    fn rules_are_case_insensitive() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("Build")).unwrap();
        File::create(root.join("Build/out.o")).unwrap();

        let (names, skipped) = search_names(root, "out", "build/");
        assert!(names.is_empty());
        assert_eq!(skipped, 1);
    }

    #[test]
    fn broken_rule_only_drops_itself() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("dist")).unwrap();
        File::create(root.join("dist/bundle.js")).unwrap();
        File::create(root.join("keep.js")).unwrap();

        // `[` 是没写完的字符组：这条作废，后面的 dist/ 照常生效。
        let (names, skipped) = search_names(root, "js", "[\ndist/");
        assert_eq!(names, vec!["keep.js".to_string()]);
        assert_eq!(skipped, 1);
    }

    #[test]
    fn bayignore_is_respected_without_a_git_repo() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("sub")).unwrap();
        File::create(root.join("a.log")).unwrap();
        File::create(root.join("sub/b.log")).unwrap();
        fs::create_dir(root.join(".git")).unwrap();
        fs::write(root.join(".bayignore"), "*.log\n").unwrap();

        let (names, _) = search_names(root, "log", DEFAULT_RULES);
        assert!(names.is_empty());
    }
}
