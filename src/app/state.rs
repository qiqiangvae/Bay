use crate::core::ops::ConflictGate;
use crate::core::watch::Watcher;
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::AppHandle;

pub struct OpHandle {
    pub cancel: Arc<AtomicBool>,
    pub gate: Arc<ConflictGate>,
}

pub struct AppState {
    pub home: String,
    pub watcher: Watcher,
    pub ops: Arc<Mutex<HashMap<String, OpHandle>>>,
    /// 文件操作串行执行：避免两个操作同时写同一个目标目录。
    pub op_lock: Arc<Mutex<()>>,
    pub listings: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    /// Quick Look 面板的子进程：同一时刻只留一个。
    pub preview: Arc<Mutex<Option<Child>>>,
    counter: AtomicU64,
}

impl AppState {
    pub fn new(app: AppHandle) -> Self {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/".to_string());
        migrate_state_dir(&home);
        Self {
            home,
            watcher: Watcher::new(app),
            ops: Arc::new(Mutex::new(HashMap::new())),
            op_lock: Arc::new(Mutex::new(())),
            listings: Arc::new(Mutex::new(HashMap::new())),
            preview: Arc::new(Mutex::new(None)),
            counter: AtomicU64::new(1),
        }
    }

    pub fn next_id(&self, prefix: &str) -> String {
        let n = self.counter.fetch_add(1, Ordering::Relaxed);
        format!("{prefix}_{n}")
    }

    /// 架构约定的持久化位置：`~/Library/Application Support/Bay/state.json`。
    pub fn state_file(&self) -> PathBuf {
        state_dir(&self.home).join("state.json")
    }
}

/// 改名前的配置目录；只在第一次启动时用来搬家。
const LEGACY_APP_DIR: &str = "QExp";
const APP_DIR: &str = "Bay";

fn app_support(home: &str) -> PathBuf {
    PathBuf::from(home).join("Library/Application Support")
}

fn state_dir(home: &str) -> PathBuf {
    app_support(home).join(APP_DIR)
}

/// 从 QExp 时代搬配置：新目录里还没有 state.json 时，把旧的 state.json 与损坏备份拷一份。
/// 只搬一次，旧目录留着不动。
fn migrate_state_dir(home: &str) {
    let dir = state_dir(home);
    if dir.join("state.json").exists() {
        return;
    }
    let old = app_support(home).join(LEGACY_APP_DIR);
    if !old.join("state.json").exists() {
        return;
    }
    if let Err(err) = std::fs::create_dir_all(&dir) {
        eprintln!("bay: 建不了配置目录（{err}）");
        return;
    }
    for name in ["state.json", "state.json.bak"] {
        let from = old.join(name);
        if from.exists() {
            if let Err(err) = std::fs::copy(&from, dir.join(name)) {
                eprintln!("bay: 迁移 {name} 失败（{err}）");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_legacy_state_once_and_never_overwrites() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().to_str().unwrap();
        let old = app_support(home).join(LEGACY_APP_DIR);
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("state.json"), "{\"version\":1}").unwrap();

        migrate_state_dir(home);
        assert_eq!(
            std::fs::read_to_string(state_dir(home).join("state.json")).unwrap(),
            "{\"version\":1}"
        );

        // 新位置已经有文件了就不再搬
        std::fs::write(state_dir(home).join("state.json"), "new").unwrap();
        migrate_state_dir(home);
        assert_eq!(
            std::fs::read_to_string(state_dir(home).join("state.json")).unwrap(),
            "new"
        );
    }
}
