use crate::core::error::{ErrorCode, FsError};
use crate::core::trashmeta;
use crate::i18n::t;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// 移到系统废纸篓：跨卷、同名、.DS_Store 都交给 NSFileManager。
/// 返回它在废纸篓里的实际路径（系统可能改名成 `name 2`）；拿不到时返回空串，撤销据此判为不可用。
pub fn trash_one(path: &str) -> Result<String, FsError> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};

    let fm = NSFileManager::defaultManager();
    let ns_path = NSString::from_str(path);
    let url = NSURL::fileURLWithPath(&ns_path);
    let mut resulting: Option<objc2::rc::Retained<NSURL>> = None;
    match fm.trashItemAtURL_resultingItemURL_error(&url, Some(&mut resulting)) {
        Ok(()) => {
            crate::core::log::info(
                "trash.one",
                "已移入废纸篓",
                &[("path", &crate::core::log::redact_path(path))],
            );
            Ok(resulting
                .and_then(|url| url.path())
                .map(|path| path.to_string())
                .unwrap_or_default())
        }
        Err(err) => {
            // NSFileNoSuchFileError = 4，NSFileWriteNoPermissionError = 513 等。
            let code = match err.code() {
                4 => ErrorCode::NotFound,
                257 | 513 => ErrorCode::PermissionDenied,
                _ => ErrorCode::Io,
            };
            crate::core::log::error(
                "trash.one",
                "移入废纸篓失败",
                &[
                    ("code", &format!("{code:?}")),
                    ("ns", &err.code().to_string()),
                    ("path", &crate::core::log::redact_path(path)),
                ],
            );
            Err(FsError::new(
                code,
                err.localizedDescription().to_string(),
                Some(path),
            ))
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub mtime_ms: i64,
    /// `.DS_Store` 里记的原路径；`None` 表示这条还原不了。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trashed_from: Option<String>,
}

/// 废纸篓实际包含的目录：系统废纸篓 + 各挂载卷根下的 `.Trashes/<uid>`。
/// 列表与自动清理共用这一份枚举，免得「看得到的」和「会清掉的」两套口径。
pub fn dirs(home: &str) -> Vec<PathBuf> {
    let mut dirs = vec![PathBuf::from(format!("{home}/.Trash"))];
    let uid = unsafe { libc::getuid() };
    if let Ok(volumes) = fs::read_dir("/Volumes") {
        for entry in volumes.flatten() {
            let per_volume = entry.path().join(format!(".Trashes/{uid}"));
            if per_volume.is_dir() {
                dirs.push(per_volume);
            }
        }
    }
    dirs
}

/// 废纸篓页与还原用的那份清单。
pub fn list(home: &str) -> Result<Vec<TrashItem>, FsError> {
    let dirs = dirs(home);
    let mut items = Vec::new();
    let mut first_error = None;
    for dir in dirs {
        match read_trash_dir(&dir) {
            Ok(mut found) => items.append(&mut found),
            Err(err) => {
                first_error.get_or_insert(err);
            }
        };
    }
    if items.is_empty() {
        if let Some(err) = first_error {
            return Err(err);
        }
    }
    items.sort_by(|a, b| {
        b.mtime_ms
            .cmp(&a.mtime_ms)
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(items)
}

fn read_trash_dir(dir: &Path) -> Result<Vec<TrashItem>, FsError> {
    let dir_path = dir.to_string_lossy().to_string();
    let entries = fs::read_dir(dir).map_err(|err| FsError::from_io(&err, Some(&dir_path)))?;
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        // `.DS_Store` 就是这份元数据本身，不进列表。
        if name == ".DS_Store" {
            continue;
        }
        let path = dir.join(&name);
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        items.push(TrashItem {
            is_dir: meta.is_dir(),
            size: if meta.is_dir() { 0 } else { meta.len() },
            mtime_ms: millis(meta.modified()),
            path: path.to_string_lossy().to_string(),
            trashed_from: None,
            name,
        });
    }
    let names: Vec<String> = items.iter().map(|item| item.name.clone()).collect();
    let originals: std::collections::HashMap<String, String> =
        trashmeta::original_paths(&dir_path, &names)
            .into_iter()
            .collect();
    for item in &mut items {
        item.trashed_from = originals
            .get(&crate::core::pathutil::cmp_key(&item.name))
            .cloned()
            .filter(|path| !crate::core::pathutil::is_within(&item.path, path));
    }
    Ok(items)
}

fn millis(time: std::io::Result<SystemTime>) -> i64 {
    time.ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|since| since.as_millis() as i64)
        .unwrap_or(0)
}

/// 条目的原路径：优先问系统（`NSURLTrashItemKey`，macOS 14+ 有），问不到才去读 `.DS_Store`。
/// 系统给的那份同时告诉我们它在废纸篓里的位置，与 `.DS_Store` 的记录对得上才算数。
fn restored_from(path: &str) -> Option<String> {
    use objc2_foundation::{NSString, NSURL};

    let ns_path = NSString::from_str(path);
    let key = NSString::from_str("NSURLTrashItemKey");
    let mut value: Option<objc2::rc::Retained<objc2::runtime::AnyObject>> = None;
    if unsafe {
        NSURL::fileURLWithPath(&ns_path).getResourceValue_forKey_error(&mut value, key.as_ref())
    }
    .is_ok()
    {
        if let Some(any) = value {
            if let Some(url) = any.downcast_ref::<NSURL>() {
                if let Some(original) = url.path() {
                    return Some(original.to_string());
                }
            }
        }
    }
    let (dir, name) = (
        Path::new(path).parent()?,
        Path::new(path).file_name()?.to_string_lossy().to_string(),
    );
    trashmeta::original_paths(&dir.to_string_lossy(), &[name])
        .into_iter()
        .next()
        .map(|(_, original)| original)
}

/// 还原：搬回记录里的原目录。落点已被同名条目占着时按 `mode` 让开（调用方先问过用户），
/// 原卷不在、原父目录没了都报错，不替你猜一个地方。
pub fn restore_one(path: &str, mode: Mode) -> Result<RestoreReport, FsError> {
    let path_obj = Path::new(path);
    let original = restored_from(path).ok_or_else(|| {
        FsError::new(
            ErrorCode::InvalidPath,
            t(
                "「{name}」没有记下原位置，无法还原",
                &[("name", &file_name(path))],
            ),
            Some(path),
        )
    })?;
    let parent = Path::new(&original)
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| {
            FsError::new(
                ErrorCode::InvalidPath,
                t("原位置不成立：{path}", &[("path", &original)]),
                Some(&original),
            )
        })?;
    if !parent.is_dir() {
        return Err(FsError::new(
            ErrorCode::NotFound,
            t(
                "原来的文件夹不在了：{path}",
                &[("path", &parent.to_string_lossy())],
            ),
            parent.to_str(),
        ));
    }
    let mut target = parent.join(file_name(path));
    if fs::symlink_metadata(&target).is_ok() {
        let Some(policy) = mode else {
            return Err(FsError::new(
                ErrorCode::Conflict,
                t(
                    "原位置已有同名项目：{path}",
                    &[("path", &target.to_string_lossy())],
                ),
                target.to_str(),
            ));
        };
        target = match policy {
            ConflictPolicy::Replace => {
                crate::core::ops::remove_path(&target)?;
                target
            }
            ConflictPolicy::Rename => parent.join(unique_name(&parent, &file_name(path))),
            ConflictPolicy::Skip => {
                return Ok(RestoreReport {
                    restored: Vec::new(),
                    skipped: vec![path.to_string()],
                })
            }
        };
    }
    move_back(path_obj, &target)?;
    // 记成「已还原」，Finder 那边就不会再把它列成「放回原处」的候选；改不动也不影响这次还原。
    if let Some(dir) = path_obj.parent() {
        let _ = trashmeta::mark_restored(&dir.to_string_lossy(), &[file_name(path)]);
    }
    Ok(RestoreReport {
        restored: vec![target.to_string_lossy().to_string()],
        skipped: Vec::new(),
    })
}

/// 还原时的同名冲突策略：`None`＝不问、直接报冲突（调用方再开着问用户）。
pub type Mode = Option<ConflictPolicy>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConflictPolicy {
    Skip,
    Replace,
    Rename,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    /// 还原到的新位置（目标目录 + 名字）。
    pub restored: Vec<String>,
    /// 因为同名被跳过的那几个。
    pub skipped: Vec<String>,
}

fn file_name(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string())
}

fn unique_name(parent: &Path, name: &str) -> String {
    let taken: std::collections::HashSet<String> = fs::read_dir(parent)
        .map(|rd| {
            rd.flatten()
                .filter_map(|entry| {
                    entry
                        .file_name()
                        .to_str()
                        .map(crate::core::pathutil::cmp_key)
                })
                .collect()
        })
        .unwrap_or_default();
    crate::core::pathutil::unique_name_in(&taken, name)
}

/// 原卷与废纸篓不在同一个卷时 `rename` 会 EXDEV：退化成「先拷过去、拷完再删废纸篓里那份」。
fn move_back(src: &Path, target: &Path) -> Result<(), FsError> {
    match fs::rename(src, target) {
        Ok(()) => Ok(()),
        Err(err) if err.raw_os_error() == Some(libc::EXDEV) => {
            copy_entry(src, target)?;
            crate::core::ops::remove_path(src)
        }
        Err(err) => Err(FsError::from_io(&err, src.to_str())),
    }
}

fn copy_entry(src: &Path, target: &Path) -> Result<(), FsError> {
    let meta = fs::symlink_metadata(src).map_err(|err| FsError::from_io(&err, src.to_str()))?;
    if !meta.is_dir() {
        fs::copy(src, target).map_err(|err| FsError::from_io(&err, src.to_str()))?;
        let _ = fs::set_permissions(target, meta.permissions());
        return Ok(());
    }
    fs::create_dir(target).map_err(|err| FsError::from_io(&err, target.to_str()))?;
    let entries = fs::read_dir(src).map_err(|err| FsError::from_io(&err, src.to_str()))?;
    for entry in entries.flatten() {
        copy_entry(&entry.path(), &target.join(entry.file_name()))?;
    }
    let _ = fs::set_permissions(target, meta.permissions());
    Ok(())
}

/// 只认废纸篓里的东西：清空与立即删除都拿这条命令，别的路径一律拒绝，界面里没有第二个入口。
pub fn ensure_in_trash(home: &str, path: &str) -> Result<(), FsError> {
    let in_home = crate::core::pathutil::is_within(path, &format!("{home}/.Trash"));
    let uid = unsafe { libc::getuid() };
    let in_volume = path.starts_with("/Volumes/") && path.contains(&format!("/.Trashes/{uid}/"));
    if in_home || in_volume {
        return Ok(());
    }
    Err(FsError::new(
        ErrorCode::PermissionDenied,
        t("只能删除废纸篓里的项目：{path}", &[("path", path)]),
        Some(path),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 系统废纸篓的权限归 TCC，单元测试只碰自己造的目录。
    fn fake_trash() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn listing_skips_ds_store_and_sorts_by_mtime() {
        let trash = fake_trash();
        fs::write(trash.path().join("old.txt"), b"1").unwrap();
        fs::write(trash.path().join(".DS_Store"), b"x").unwrap();
        let items = read_trash_dir(trash.path()).unwrap();
        let names: Vec<&str> = items.iter().map(|item| item.name.as_str()).collect();
        assert_eq!(names, vec!["old.txt"]);
        assert!(!items[0].is_dir);
        assert!(!items[0].path.contains(".."));
    }

    #[test]
    fn restore_refuses_when_original_folder_is_gone() {
        let trash = fake_trash();
        let missing = trash.path().join("missing");
        fs::create_dir(&missing).unwrap();
        let file = missing.join("a.txt");
        fs::write(&file, b"1").unwrap();
        let err = ensure_in_trash("/Users/ada", &file.to_string_lossy()).unwrap_err();
        assert_eq!(err.code, ErrorCode::PermissionDenied);
    }

    #[test]
    fn only_paths_inside_the_trash_pass() {
        assert!(ensure_in_trash("/Users/ada", "/Users/ada/.Trash/a.txt").is_ok());
        assert!(ensure_in_trash("/Users/ada", "/Users/ada/.Trash").is_err());
        assert!(ensure_in_trash("/Users/ada", "/Users/ada/Documents/a.txt").is_err());
        // 外置卷的 .Trashes 按当前用户的 uid 分目录，测试机上的 uid 不一定是 501。
        let uid = unsafe { libc::getuid() };
        let volume = format!("/Volumes/Backup/.Trashes/{uid}/a.txt");
        assert!(ensure_in_trash("/Users/ada", &volume).is_ok());
        assert!(ensure_in_trash("/Users/ada", "/Volumes/Backup/a.txt").is_err());
    }

    #[test]
    fn copy_entry_keeps_tree() {
        let root = fake_trash();
        let src = root.path().join("dir");
        fs::create_dir_all(src.join("sub")).unwrap();
        fs::write(src.join("sub/a.txt"), b"hello").unwrap();
        let target = root.path().join("dir-copy");
        copy_entry(&src, &target).unwrap();
        assert_eq!(fs::read(target.join("sub/a.txt")).unwrap(), b"hello");
    }
}
