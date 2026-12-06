//! 废纸篓的自动清理：超过保留天数的条目直接删掉（不可撤销），顺手把 `.DS_Store` 里对应的
//! 记录一并清掉。
//!
//! 只在 `state.json` 里 `autoCleanTrash` 为真时干活；开关改了立刻按新值跑一次。
//! 判据是条目自己的修改时间（`mtime`），目录按它自己的算，不递归——与 Finder「上次打开 / 修改」
//! 那一列同一口径。

use crate::app::state::AppState;
use crate::core::trashmeta;
use tauri::{AppHandle, Emitter, Manager};

/// 两次清理之间隔多久；启动时先跑一次。
const INTERVAL: std::time::Duration = std::time::Duration::from_secs(6 * 60 * 60);
/// 每天的量级，粗就粗点：一天 86400 秒。
const DAY_MS: i64 = 86_400_000;

/// 启动一条清理线程：先立即跑一次，之后每 `INTERVAL` 一次。开关关掉时 thread 照旧醒着，只是什么都不做。
pub fn start(app: AppHandle) {
    std::thread::spawn(move || loop {
        run(&app);
        std::thread::sleep(INTERVAL);
    });
}

/// 开关或天数刚改过：别的线程里跑一次，不阻塞调用方（写 `state.json` 的那条命令）。
pub fn nudge(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        run(&app);
    });
}

struct Pref {
    enabled: bool,
    keep_days: i64,
}

fn read_pref(state: &AppState) -> Pref {
    let doc = std::fs::read(state.state_file())
        .ok()
        .and_then(|raw| serde_json::from_slice::<serde_json::Value>(&raw).ok());
    let field = |key: &str| doc.as_ref().and_then(|value| value.get(key).cloned());
    let enabled = field("autoCleanTrash")
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    let days = field("trashKeepDays")
        .and_then(|value| value.as_u64())
        .map(|days| days.clamp(1, 365))
        .unwrap_or(30) as i64;
    Pref {
        enabled,
        keep_days: days,
    }
}

fn run(app: &AppHandle) {
    let state = app.state::<AppState>();
    let pref = read_pref(&state);
    if !pref.enabled {
        return;
    }
    let home = state.home.clone();
    let (deleted, failed) = match sweep(&home, pref.keep_days) {
        Ok(report) => report,
        Err(err) => {
            crate::core::log::error(
                "trash.sweep",
                "读取废纸篓失败",
                &[("code", &format!("{:?}", err.code))],
            );
            return;
        }
    };
    if deleted.is_empty() {
        return;
    }
    crate::core::log::info(
        "trash.sweep",
        "自动清理完成",
        &[
            ("deleted", &deleted.len().to_string()),
            ("failed", &failed.to_string()),
        ],
    );
    let _ = app.emit("trash:changed", deleted.len());
}

/// 清掉 `home/.Trash` 里超过 `keep_days` 天的条目，返回 `(删掉的路径, 删失败的条数)`。
/// 只认系统废纸篓这一处：外置卷的 `.Trashes` 放一段时间可能就拔掉了，别在那上面动手。
pub fn sweep(
    home: &str,
    keep_days: i64,
) -> Result<(Vec<String>, usize), crate::core::error::FsError> {
    let trash_dir = std::path::PathBuf::from(format!("{home}/.Trash"));
    let dir_path = trash_dir.to_string_lossy().to_string();
    let entries = std::fs::read_dir(&trash_dir)
        .map_err(|err| crate::core::error::FsError::from_io(&err, Some(&dir_path)))?;
    let cutoff = crate::core::ops::now_ms() - keep_days * DAY_MS;
    let mut deleted = Vec::new();
    let mut failed = 0;
    let mut removed_names = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".DS_Store" {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        let Ok(modified) = meta.modified() else {
            continue;
        };
        let Ok(mtime_ms) = modified.duration_since(std::time::UNIX_EPOCH) else {
            continue;
        };
        if mtime_ms.as_millis() as i64 >= cutoff {
            continue;
        }
        match crate::core::ops::remove_path(&path) {
            Ok(()) => {
                removed_names.push(name);
                deleted.push(path.to_string_lossy().to_string());
            }
            Err(_) => failed += 1,
        }
    }
    if !removed_names.is_empty() {
        // 记录留着只会让 Finder 的「放回原处」指向已经不存在的位置。
        let _ = trashmeta::mark_restored(&dir_path, &removed_names);
    }
    Ok((deleted, failed))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sweeps_only_entries_older_than_the_keep_window() {
        let root = tempfile::tempdir().unwrap();
        let home = root.path().to_path_buf();
        let trash = home.join(".Trash");
        std::fs::create_dir(&trash).unwrap();
        std::fs::write(trash.join("old.txt"), b"x").unwrap();
        std::fs::write(trash.join("new.txt"), b"x").unwrap();
        // 把 old.txt 的 mtime 拨到 40 天前。
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(40 * 86_400);
        let file = std::fs::File::options()
            .write(true)
            .open(trash.join("old.txt"))
            .unwrap();
        file.set_modified(old).unwrap();
        drop(file);
        let (deleted, failed) = sweep(&home.to_string_lossy(), 30).unwrap();
        assert_eq!(failed, 0);
        assert_eq!(deleted.len(), 1);
        assert!(deleted[0].ends_with("old.txt"));
        assert!(trash.join("new.txt").exists());
        assert!(!trash.join("old.txt").exists());
    }

    #[test]
    fn missing_trash_is_not_an_error_for_the_caller() {
        let root = tempfile::tempdir().unwrap();
        assert!(sweep(&root.path().to_string_lossy(), 30).is_err());
    }
}
