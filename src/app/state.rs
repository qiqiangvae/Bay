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
    /// 焦点在文本输入框里：编辑菜单的加速键据此交给系统而不是发给前端。
    pub editing: AtomicBool,
    /// 页面上有选中的文字（简介抽屉、状态栏、设置页这些只读文字）：
    /// ⌘C 据此复制这段文字，而不是当前面板里的文件。
    pub text_selection: AtomicBool,
    /// 启动时探测到的系统字体族（主线程调 NSFontManager，只取一次）。
    pub fonts: Vec<String>,
    counter: AtomicU64,
}

impl AppState {
    pub fn new(app: AppHandle) -> Self {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/".to_string());
        Self {
            home,
            watcher: Watcher::new(app),
            ops: Arc::new(Mutex::new(HashMap::new())),
            op_lock: Arc::new(Mutex::new(())),
            listings: Arc::new(Mutex::new(HashMap::new())),
            preview: Arc::new(Mutex::new(None)),
            editing: AtomicBool::new(false),
            text_selection: AtomicBool::new(false),
            fonts: crate::platform::fonts::families(),
            counter: AtomicU64::new(1),
        }
    }

    pub fn next_id(&self, prefix: &str) -> String {
        let n = self.counter.fetch_add(1, Ordering::Relaxed);
        format!("{prefix}_{n}")
    }

    /// 架构约定的持久化目录：`~/Library/Application Support/Bay/`。
    pub fn data_dir(&self) -> PathBuf {
        state_dir(&self.home)
    }

    /// 偏好：主题、字体、搜索规则这些用户显式改过的值。
    pub fn state_file(&self) -> PathBuf {
        self.data_dir().join("state.json")
    }

    /// 布局：工作区 / 面板区 / 标签 / 历史，每次导航都会变。
    pub fn workspaces_file(&self) -> PathBuf {
        self.data_dir().join("workspaces.json")
    }

    /// 记忆目录：快捷搜索的 z 式候选，自动累积。
    pub fn visited_file(&self) -> PathBuf {
        self.data_dir().join("visited.json")
    }

    /// 便签：全应用一张临时文本纸的正文与类型。不进 workspaces.json（正文可能几十 KB）。
    pub fn scratch_file(&self) -> PathBuf {
        self.data_dir().join("scratch.json")
    }

    /// Hosts 工具箱：分组定义与上一次应用写进系统的块。独立成一份，不跟布局 / 设置混。
    pub fn hosts_file(&self) -> PathBuf {
        self.data_dir().join("hosts.json")
    }

    /// Hosts 每次应用前的原文件备份；只留最近若干份。
    pub fn hosts_backup_dir(&self) -> PathBuf {
        self.data_dir().join("hosts-backups")
    }
}

fn state_dir(home: &str) -> PathBuf {
    PathBuf::from(home).join("Library/Application Support/Bay")
}
