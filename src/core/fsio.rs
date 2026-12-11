//! 用户数据的原子写：先写同目录的临时文件并落盘，再 rename 换位，最后把目录项也刷一次。
//!
//! 编辑页正文、导出文本、设置这几份东西坏一份就是数据丢失，所以统一走这里：
//! 半途失败或磁盘写满时，原来的那一份原封不动；断电最坏丢最后一次改动，不会留下半个文件。

use crate::core::error::FsError;
use std::fs;
use std::io::Write;
use std::path::Path;

/// 把 `bytes` 原子地写成 `path`。保留原文件的权限位（编辑一个 0600 的文件不能变成 0644）。
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), FsError> {
    let dir = path.parent().unwrap_or(Path::new("/"));
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .ok_or_else(|| FsError::invalid(crate::i18n::t("路径缺少文件名", &[])))?;
    // macOS 的进程临时名：同一目录里写入，rename 才是同卷的原子换位。
    let tmp = dir.join(format!(".{name}.bay-{}", std::process::id()));
    let result = (|| {
        let mut file = fs::File::create(&tmp).map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
        file.write_all(bytes).map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
        file.sync_all().map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
        drop(file);
        // create 出来的临时文件是 0644 / umask 结果，换位之前先对齐原文件的权限。
        if let Ok(meta) = fs::metadata(path) {
            let _ = fs::set_permissions(&tmp, meta.permissions());
        }
        fs::rename(&tmp, path).map_err(|e| FsError::from_io(&e, path.to_str()))?;
        // rename 换的是目录项，目录本身的改动也要落盘：断电后最坏是「少最后一次改动」，
        // 不能是「文件名指着一个空的 inode」。
        sync_dir(dir);
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// 让目录项的改动落盘。打不开目录就算了：这一步是加固，不是正确性的前提。
fn sync_dir(dir: &Path) {
    if let Ok(handle) = fs::File::open(dir) {
        let _ = handle.sync_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn writes_and_keeps_the_old_mode() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("note.md");
        fs::write(&path, b"old").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();

        write_atomic(&path, "新正文\n".as_bytes()).unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), "新正文\n");
        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "换位之后权限位要跟着原文件走");
    }

    #[test]
    fn failure_leaves_the_original_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub").join("note.md");
        // 父目录不存在：创建临时文件就会失败，原路径自然也没动过。
        assert!(write_atomic(&path, b"new").is_err());
        assert!(!path.exists());
        let leftover: Vec<_> = fs::read_dir(dir.path()).unwrap().flatten().collect();
        assert!(leftover.is_empty(), "失败的临时文件要清掉");
    }

    #[test]
    fn no_temp_file_is_left_behind_on_success() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.txt");
        write_atomic(&path, b"x").unwrap();
        let names: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, vec!["a.txt".to_string()]);
    }
}
