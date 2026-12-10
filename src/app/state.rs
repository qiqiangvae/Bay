use crate::core::ops::ConflictGate;
use crate::core::watch::Watcher;
use std::collections::HashMap;
use std::fs;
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

    /// 应用根目录：`~/Library/Application Support/Bay/`。日志与 MCP socket 留在这里，不是用户数据。
    pub fn root_dir(&self) -> PathBuf {
        support_dir(&self.home)
    }

    /// 用户数据根：`.../Bay/data/`，下面按功能分子目录。
    pub fn data_dir(&self) -> PathBuf {
        data_root(&self.home)
    }

    /// 偏好：主题、字体、搜索规则这些用户显式改过的值。
    pub fn state_file(&self) -> PathBuf {
        self.data_dir().join("prefs/state.json")
    }

    /// 布局：工作区 / 面板区 / 标签 / 历史，每次导航都会变。
    pub fn workspaces_file(&self) -> PathBuf {
        self.data_dir().join("prefs/workspaces.json")
    }

    /// 记忆目录：快捷搜索的 z 式候选，自动累积。
    pub fn visited_file(&self) -> PathBuf {
        self.data_dir().join("prefs/visited.json")
    }

    /// 便签：全应用一张临时文本纸的正文与类型。不进 workspaces.json（正文可能几十 KB）。
    pub fn scratch_file(&self) -> PathBuf {
        self.data_dir().join("notes/scratch.json")
    }

    /// Hosts 工具箱：分组定义与上一次应用写进系统的块。独立成一份，不跟布局 / 设置混。
    pub fn hosts_file(&self) -> PathBuf {
        self.data_dir().join("hosts/hosts.json")
    }

    /// Hosts 每次应用前的原文件备份；只留最近若干份。
    pub fn hosts_backup_dir(&self) -> PathBuf {
        self.data_dir().join("hosts/backups")
    }

    /// Shell 工具箱：版本快照与索引。每个文件留最近 50 份，基线永久保留。
    pub fn shell_history_dir(&self) -> PathBuf {
        self.data_dir().join("shell/history")
    }

    /// 崩溃草稿：编辑页正文的旁路副本。
    pub fn drafts_dir(&self) -> PathBuf {
        self.data_dir().join("drafts")
    }
}

pub fn support_dir(home: impl AsRef<std::path::Path>) -> PathBuf {
    home.as_ref().join("Library/Application Support/Bay")
}

pub fn data_root(home: impl AsRef<std::path::Path>) -> PathBuf {
    support_dir(home).join("data")
}

/// 旧版本把数据平铺在根目录，启动时按「根 → data 子目录」搬一次。
///
/// 目标已存在就跳过：宁可在根目录留一份旧文件，也不能覆盖新位置的数据。
/// 返回搬动的条目数。
pub fn migrate_legacy(home: &str) -> usize {
    const MOVES: &[(&str, &str)] = &[
        ("state.json", "prefs/state.json"),
        ("state.json.bak", "prefs/state.json.bak"),
        ("workspaces.json", "prefs/workspaces.json"),
        ("workspaces.json.bak", "prefs/workspaces.json.bak"),
        ("visited.json", "prefs/visited.json"),
        ("visited.json.bak", "prefs/visited.json.bak"),
        ("scratch.json", "notes/scratch.json"),
        ("hosts.json", "hosts/hosts.json"),
        ("hosts.json.bak", "hosts/hosts.json.bak"),
        ("hosts-backups", "hosts/backups"),
        ("agent-conversations.json", "agent/agent-conversations.json"),
        ("agent-conversations", "agent/agent-conversations"),
        ("drafts", "drafts"),
    ];
    let root = support_dir(home);
    let data = data_root(home);
    let mut moved = 0usize;
    for (from, to) in MOVES {
        let source = root.join(from);
        let target = data.join(to);
        if !source.exists() || target.exists() {
            continue;
        }
        if let Some(parent) = target.parent() {
            if fs::create_dir_all(parent).is_err() {
                continue;
            }
        }
        if fs::rename(&source, &target).is_ok() {
            moved += 1;
        }
    }
    moved
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn home(tmp: &tempfile::TempDir) -> String {
        tmp.path().to_string_lossy().to_string()
    }

    #[test]
    fn data_lives_under_data_subdir() {
        let tmp = tempfile::tempdir().unwrap();
        let root = support_dir(&home(&tmp));
        assert_eq!(data_root(&home(&tmp)), root.join("data"));
    }

    #[test]
    fn migrate_moves_flat_files_and_dirs_into_place() {
        let tmp = tempfile::tempdir().unwrap();
        let root = support_dir(&home(&tmp));
        fs::create_dir_all(root.join("hosts-backups")).unwrap();
        fs::write(root.join("state.json"), "prefs").unwrap();
        fs::write(root.join("hosts-backups/hosts-1.bak"), "bak").unwrap();
        fs::create_dir(root.join("agent-conversations")).unwrap();
        fs::write(root.join("agent-conversations/page_1.json"), "items").unwrap();

        assert_eq!(migrate_legacy(&home(&tmp)), 3);

        let data = data_root(&home(&tmp));
        assert_eq!(fs::read_to_string(data.join("prefs/state.json")).unwrap(), "prefs");
        assert_eq!(fs::read_to_string(data.join("hosts/backups/hosts-1.bak")).unwrap(), "bak");
        assert_eq!(
            fs::read_to_string(data.join("agent/agent-conversations/page_1.json")).unwrap(),
            "items"
        );
        assert!(!root.join("state.json").exists());
    }

    #[test]
    fn migrate_keeps_new_data_and_leaves_old_file() {
        let tmp = tempfile::tempdir().unwrap();
        let root = support_dir(&home(&tmp));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("state.json"), "old").unwrap();
        let data = data_root(&home(&tmp));
        fs::create_dir_all(data.join("prefs")).unwrap();
        fs::write(data.join("prefs/state.json"), "new").unwrap();

        assert_eq!(migrate_legacy(&home(&tmp)), 0);
        assert_eq!(fs::read_to_string(data.join("prefs/state.json")).unwrap(), "new");
        assert_eq!(fs::read_to_string(root.join("state.json")).unwrap(), "old");
    }
}
