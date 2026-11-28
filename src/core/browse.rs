use crate::core::error::{ErrorCode, FsError};
use crate::core::pathutil;
use serde::Serialize;
use std::fs;
use std::os::macos::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;

/// UF_HIDDEN：Finder 里标记为隐藏的文件（如 ~/Library）。
const UF_HIDDEN: u32 = 0x8000;

const BUNDLE_EXTS: [&str; 8] = [
    "app", "bundle", "framework", "plugin", "kext", "prefpane", "qlgenerator", "xpc",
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
    /// 小写、不带点；`.gitignore` 这类点开头文件为 None。
    pub ext: Option<String>,
    pub is_hidden: bool,
    /// .app/.bundle 等，列表里按单条目展示，交给系统打开。
    pub is_bundle: bool,
    pub symlink_target: Option<String>,
    /// 符号链接指向目录时为 true，双击按「进入目录」处理。
    pub target_is_dir: bool,
    pub readonly: bool,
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

fn build_entry(path: &Path, show_hidden: bool) -> Option<Entry> {
    let name = pathutil::file_name_of(path)?;
    let link_meta = fs::symlink_metadata(path).ok()?;
    let (kind, size, mtime_meta, symlink_target, is_dir, target_is_dir) = if link_meta.file_type().is_symlink() {
        let target = fs::read_link(path).ok();
        let target_is_dir = fs::metadata(path).map(|m| m.is_dir()).unwrap_or(false);
        // 符号链接按链接本身展示；大小取目标的字节数会让列表跳动，固定 0。
        (EntryKind::Symlink, 0, &link_meta, target, false, target_is_dir)
    } else if link_meta.is_dir() {
        (EntryKind::Dir, 0, &link_meta, None, true, false)
    } else {
        (EntryKind::File, link_meta.len(), &link_meta, None, false, false)
    };
    if !show_hidden && (pathutil::is_hidden_name(&name) || link_meta.st_flags() & UF_HIDDEN != 0) {
        return None;
    }
    let readonly = link_meta.permissions().readonly();
    Some(Entry {
        is_hidden: pathutil::is_hidden_name(&name) || link_meta.st_flags() & UF_HIDDEN != 0,
        is_bundle: is_dir && is_bundle_name(&name),
        ext: if kind == EntryKind::File {
            path.extension().map(|e| e.to_string_lossy().to_lowercase())
        } else {
            None
        },
        name: name.clone(),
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

/// 单目录枚举，隐藏过滤在这里做；排序由前端负责。每 256 条回调一批，按 cancel 提前收尾。
pub fn read_entries(
    dir: &str,
    show_hidden: bool,
    cancel: &std::sync::atomic::AtomicBool,
    mut on_chunk: impl FnMut(Vec<Entry>),
) -> Result<usize, FsError> {
    let dir_path = Path::new(dir);
    let meta = fs::metadata(dir_path).map_err(|e| FsError::from_io(&e, Some(dir)))?;
    if !meta.is_dir() {
        return Err(FsError::new(
            ErrorCode::NotADirectory,
            format!("不是目录：{dir}"),
            Some(dir),
        ));
    }
    let rd = fs::read_dir(dir_path).map_err(|e| FsError::from_io(&e, Some(dir)))?;
    let mut total = 0usize;
    let mut batch: Vec<Entry> = Vec::with_capacity(256);
    for item in rd {
        if cancel.load(std::sync::atomic::Ordering::Acquire) {
            return Err(FsError::cancelled());
        }
        let Ok(item) = item else { continue };
        if let Some(entry) = build_entry(&item.path(), show_hidden) {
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
    Ok(total)
}

/// 搜索时默认剪掉的目录名（小写，精确匹配）。用户可以在被搜索的目录里放 `.bayignore` 追加规则。
const SKIP_DIRS: [&str; 7] = ["node_modules", ".git", "target", "dist", "build", ".next", ".venv"];

pub struct SearchReport {
    pub total: usize,
    /// 被剪掉的目录名，按首次遇到顺序去重，用来告诉用户哪些地方没搜。
    pub skipped: Vec<String>,
    pub skipped_count: usize,
}

/// 递归搜索文件名。遍历交给 `ignore`（取消 = `filter_entry` 剪枝），命中判定与 `Entry` 语义仍走 `build_entry`。
///
/// 被剪掉的目录自身不会被 `Walk` 吐出来，所以先记下它们的路径，遍历结束后补一次命中判断：
/// 用户搜的就是 `node_modules` 这个名字时，那条目录仍应出现在结果里。
pub fn search_entries(
    dir: &str,
    query: &str,
    show_hidden: bool,
    skip_noise: bool,
    cancel: Arc<AtomicBool>,
    mut on_chunk: impl FnMut(Vec<Entry>),
) -> Result<SearchReport, FsError> {
    let root = Path::new(dir);
    let meta = fs::metadata(root).map_err(|e| FsError::from_io(&e, Some(dir)))?;
    if !meta.is_dir() {
        return Err(FsError::new(
            ErrorCode::NotADirectory,
            format!("不是目录：{dir}"),
            Some(dir),
        ));
    }
    let needle = query.trim().to_lowercase();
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
            if skip_noise && SKIP_DIRS.contains(&name.as_str()) {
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
        let Some(entry) = build_entry(item.path(), show_hidden) else { continue };
        if !entry.name.to_lowercase().contains(&needle) {
            continue;
        }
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
    for path in pruned_paths {
        if let Some(name) = path.file_name().map(|name| name.to_string_lossy().to_string()) {
            if !skipped.iter().any(|seen| seen == &name) {
                skipped.push(name);
            }
        }
        let Some(entry) = build_entry(&path, show_hidden) else { continue };
        if !entry.name.to_lowercase().contains(&needle) {
            continue;
        }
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
        let total = read_entries(root.to_str().unwrap(), false, &cancel, |batch| {
            names.extend(batch.into_iter().map(|e| e.name));
        })
        .unwrap();
        assert_eq!(total, 2);
        assert!(names.contains(&"sub".to_string()));
        assert!(names.contains(&"a.txt".to_string()));

        let mut all = Vec::new();
        read_entries(root.to_str().unwrap(), true, &cancel, |batch| {
            all.extend(batch.into_iter().map(|e| e.name));
        })
        .unwrap();
        assert!(all.contains(&".secret".to_string()));
    }

    #[test]
    fn entry_reports_bundle_and_ext() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("Fake.app")).unwrap();
        File::create(root.join("Note.MD")).unwrap();

        let cancel = std::sync::atomic::AtomicBool::new(false);
        let mut entries = Vec::new();
        read_entries(root.to_str().unwrap(), false, &cancel, |b| entries.extend(b)).unwrap();
        let app = entries.iter().find(|e| e.name == "Fake.app").unwrap();
        assert!(app.is_bundle);
        assert_eq!(app.kind, EntryKind::Dir);
        let note = entries.iter().find(|e| e.name == "Note.MD").unwrap();
        assert_eq!(note.ext.as_deref(), Some("md"));
        assert_eq!(note.kind, EntryKind::File);
    }

    #[test]
    fn missing_dir_maps_to_not_found() {
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let err = read_entries("/definitely/not/here", false, &cancel, |_| {}).unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
    }

    fn search_names(root: &std::path::Path, query: &str, skip_noise: bool) -> (Vec<String>, usize) {
        let cancel = Arc::new(AtomicBool::new(false));
        let mut names = Vec::new();
        let report = search_entries(root.to_str().unwrap(), query, false, skip_noise, cancel, |batch| {
            names.extend(batch.into_iter().map(|e| e.name));
        })
        .unwrap();
        (names, report.skipped_count)
    }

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

        let (names, skipped) = search_names(root, "state", true);
        assert!(names.contains(&"state.rs".to_string()));
        assert!(names.contains(&"state_map.rs".to_string()));
        // 剪枝后不再进入依赖目录，也不进入点目录。
        assert!(!names.contains(&"state.js".to_string()));
        assert_eq!(skipped, 2);
    }

    #[test]
    fn search_without_pruning_finds_dependency_files() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        File::create(root.join("node_modules/pkg/state.js")).unwrap();

        let (names, skipped) = search_names(root, "state", false);
        assert_eq!(names, vec!["state.js".to_string()]);
        assert_eq!(skipped, 0);
    }

    #[test]
    fn search_does_not_prune_its_own_root() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("node_modules");
        fs::create_dir_all(&root).unwrap();
        File::create(root.join("state.js")).unwrap();

        let (names, skipped) = search_names(&root, "state", true);
        assert_eq!(names, vec!["state.js".to_string()]);
        assert_eq!(skipped, 0);
    }

    #[test]
    fn pruned_dir_itself_still_matches() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();

        let (names, skipped) = search_names(root, "node_modules", true);
        // 目录自身仍作为一条结果出现，只是不进去。
        assert!(names.contains(&"node_modules".to_string()));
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

        let (names, _) = search_names(root, "log", true);
        assert!(names.is_empty());
    }
}
