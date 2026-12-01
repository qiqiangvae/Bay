//! 条目大小合计：简介抽屉里的「这个文件夹有多大」。
//!
//! 与列表不同，这里不剪枝、不过滤隐藏——用户问的是「占多少字节」，
//! 少算一块就等于给错数。遍历本身交给 `ignore`，符号链接按链接本身算 0 字节
//! （与列表一致：链接的目标算目标的，不算在链接头上）。

use crate::core::error::{ErrorCode, FsError};
use crate::i18n::t;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// 进度事件的节流间隔：太密会把 IPC 灌满，太稀看不出在动。
const PROGRESS_EVERY: Duration = Duration::from_millis(150);

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct MeasureReport {
    pub bytes: u64,
    pub files: u64,
    pub dirs: u64,
    /// 被取消时已经算到的部分照样返回：停止要能保留结果。
    pub cancelled: bool,
}

/// 合计多个条目的字节数：文件直接取 `metadata`，目录递归遍历。
///
/// `on_progress` 每 ~150ms 报一次当前累计，调用方拿去发事件。
pub fn measure(
    paths: &[String],
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(MeasureReport),
) -> Result<MeasureReport, FsError> {
    let mut report = MeasureReport::default();
    let mut last = Instant::now();
    let mut tick = |report: &MeasureReport, force: bool| {
        if force || last.elapsed() >= PROGRESS_EVERY {
            last = Instant::now();
            on_progress(*report);
        }
    };

    for path in paths {
        if cancel.load(Ordering::Acquire) {
            report.cancelled = true;
            return Ok(report);
        }
        let root = Path::new(path);
        let meta = fs::metadata(root).map_err(|e| FsError::from_io(&e, Some(path)))?;
        if meta.is_file() {
            report.bytes += meta.len();
            report.files += 1;
            tick(&report, false);
            continue;
        }
        if !meta.is_dir() {
            // 设备文件、FIFO 之类：不计。
            continue;
        }
        let walker = ignore::WalkBuilder::new(root)
            .standard_filters(false)
            .hidden(false)
            .follow_links(false)
            .build();
        for item in walker {
            if cancel.load(Ordering::Acquire) {
                report.cancelled = true;
                return Ok(report);
            }
            let Ok(item) = item else { continue };
            if item.depth() == 0 {
                continue;
            }
            let Some(kind) = item.file_type() else {
                continue;
            };
            if kind.is_dir() {
                report.dirs += 1;
            } else if kind.is_file() {
                report.files += 1;
                report.bytes += item.metadata().map(|meta| meta.len()).unwrap_or(0);
            }
            tick(&report, false);
        }
    }
    tick(&report, true);
    Ok(report)
}

/// 入口校验：每个路径都得存在，不然抽屉里算一个不存在的目录会静默给出 0。
pub fn validate(paths: &[String]) -> Result<(), FsError> {
    if paths.is_empty() {
        return Err(FsError::invalid(t("没有要计算的路径", &[])));
    }
    for path in paths {
        crate::core::pathutil::validate_path(path)?;
        if !Path::new(path).exists() {
            return Err(FsError::new(
                ErrorCode::NotFound,
                t("路径不存在：{path}", &[("path", path)]),
                Some(path),
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::error::ErrorCode;

    fn dir_with_tree() -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        let inner = root.path().join("inner");
        fs::create_dir_all(&inner).unwrap();
        fs::write(root.path().join("a.txt"), vec![0u8; 1000]).unwrap();
        fs::write(inner.join("b.txt"), vec![0u8; 2000]).unwrap();
        fs::create_dir_all(inner.join("deep")).unwrap();
        fs::write(inner.join("deep").join("c.txt"), vec![0u8; 3000]).unwrap();
        root
    }

    fn paths_of(dir: &tempfile::TempDir) -> Vec<String> {
        vec![dir.path().to_string_lossy().to_string()]
    }

    #[test]
    fn directory_size_counts_everything_below_it() {
        let root = dir_with_tree();
        let report = measure(&paths_of(&root), Arc::new(AtomicBool::new(false)), |_| {}).unwrap();
        assert_eq!(report.bytes, 6000);
        assert_eq!(report.files, 3);
        // inner 与 inner/deep 两个目录，根自己不算。
        assert_eq!(report.dirs, 2);
        assert!(!report.cancelled);
    }

    #[test]
    fn file_size_comes_from_metadata() {
        let root = dir_with_tree();
        let file = root.path().join("a.txt");
        let report = measure(
            &[file.to_string_lossy().to_string()],
            Arc::new(AtomicBool::new(false)),
            |_| {},
        )
        .unwrap();
        assert_eq!(report.bytes, 1000);
        assert_eq!(report.files, 1);
        assert_eq!(report.dirs, 0);
    }

    #[test]
    fn hidden_entries_are_counted() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join(".hidden"), vec![0u8; 512]).unwrap();
        let report = measure(&paths_of(&root), Arc::new(AtomicBool::new(false)), |_| {}).unwrap();
        assert_eq!(report.bytes, 512);
        assert_eq!(report.files, 1);
    }

    #[test]
    fn cancel_keeps_what_was_counted() {
        let root = dir_with_tree();
        let cancel = Arc::new(AtomicBool::new(true));
        let report = measure(&paths_of(&root), cancel, |_| {}).unwrap();
        assert!(report.cancelled);
        assert_eq!(report.bytes, 0);
    }

    #[test]
    fn missing_path_is_an_error() {
        let err = measure(
            &["/definitely/not/here".to_string()],
            Arc::new(AtomicBool::new(false)),
            |_| {},
        )
        .unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
    }
}
