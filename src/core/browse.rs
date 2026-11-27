use crate::core::error::{ErrorCode, FsError};
use crate::core::pathutil;
use serde::Serialize;
use std::fs;
use std::os::macos::fs::MetadataExt;
use std::path::Path;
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
}
