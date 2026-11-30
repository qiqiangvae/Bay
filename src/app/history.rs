//! Agent 对话存档：一份小索引 + 每个面板一份对话内容。
//!
//! `~/Library/Application Support/Bay/agent-conversations.json` 只放恢复会话需要的那点东西
//! （面板 → 会话 id、建会话时的 cwd、起这条会话的 agent）；对话卡片按面板落在
//! `agent-conversations/<面板 id>.json`。这样写一块面板不碰别的面板，坏一份也只坏一份。
//!
//! 索引是「会话身份」的唯一真相，内容是「卡片内容」的唯一真相，两边互不写对方的字段。
//! 全部由 Rust 独占写（前端只把 items 原样推上来），写入都是先写临时文件再改名。

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// 索引版本。1 是旧的单文件格式（内联 items），读到就拆开放。
const INDEX_VERSION: u32 = 2;
/// 单份对话内容的版本。
const ITEMS_VERSION: u32 = 1;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct History {
    #[serde(default)]
    pub version: u32,
    #[serde(default)]
    pub pages: HashMap<String, PageRef>,
}

impl Default for History {
    fn default() -> Self {
        Self {
            version: INDEX_VERSION,
            pages: HashMap::new(),
        }
    }
}

/// 索引里的一行：恢复会话要的东西。不放条目数、字节数这类会跟内容文件对不上的派生值。
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct PageRef {
    /// agent 的会话 id：重启后拿它发 `session/load`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session: Option<String>,
    /// 建这条会话时的 cwd：`session/load` 要求与建会话时一致，所以跟 id 一起记。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    /// 建这条会话时的 agent 启动命令：会话页靠它说清这段对话是哪个 agent 的。
    /// 别拿「当前用的 agent」顶替——换过 agent 之后那就成了别人的名字。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPage {
    #[serde(default)]
    session: Option<String>,
    #[serde(default)]
    cwd: Option<String>,
    /// 建会话时用的 agent 启动命令；旧格式没有，读成 None。
    #[serde(default)]
    agent: Option<String>,
    /// 旧格式才有的内联条目；读到就搬进内容文件。
    #[serde(default)]
    items: Option<serde_json::Value>,
}

pub fn index_path(dir: &Path) -> PathBuf {
    dir.join("agent-conversations.json")
}

pub fn items_dir(dir: &Path) -> PathBuf {
    dir.join("agent-conversations")
}

/// 读索引；旧格式顺手拆开搬走。文件不在、坏了、版本不认识都当空——存档不该挡住启动。
pub fn load(dir: &Path) -> History {
    let path = index_path(dir);
    let Ok(text) = fs::read_to_string(&path) else {
        return History::default();
    };
    let Ok(raw) = serde_json::from_str::<serde_json::Value>(&text) else {
        quarantine(&path);
        return History::default();
    };
    let version = raw.get("version").and_then(|value| value.as_u64()).unwrap_or(0) as u32;
    if version != INDEX_VERSION && version != 1 {
        quarantine(&path);
        return History::default();
    }
    let Ok(legacy) = serde_json::from_value::<HashMap<String, RawPage>>(
        raw.get("pages").cloned().unwrap_or(serde_json::Value::Null),
    ) else {
        quarantine(&path);
        return History::default();
    };
    let mut history = History::default();
    let migrated = version == 1;
    for (page, entry) in legacy {
        if let Some(items) = entry.items {
            // 旧格式：把内联条目搬进内容文件，索引里只留身份。
            let _ = save_items(dir, &page, &items);
        }
        history.pages.insert(
            page,
            PageRef {
                session: entry.session,
                cwd: entry.cwd,
                agent: entry.agent,
            },
        );
    }
    if migrated {
        let _ = history.save(dir);
    }
    history
}

impl History {
    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        let text = serde_json::to_string_pretty(self)?;
        write_atomic(&index_path(dir), &text)
    }
}

/// 一个面板的对话内容。页 id 不合法（含路径分隔符之类）就当没有——它来自 IPC，是入口。
pub fn load_items(dir: &Path, page: &str) -> Option<serde_json::Value> {
    let path = items_path(dir, page)?;
    let Ok(text) = fs::read_to_string(&path) else {
        return None;
    };
    match serde_json::from_str::<serde_json::Value>(&text) {
        Ok(value) if value.get("version").and_then(|v| v.as_u64()) == Some(ITEMS_VERSION as u64) => {
            value.get("items").cloned()
        }
        _ => {
            // 坏一份只退这一份：索引里的会话 id 还在，上文照样能恢复，只是没有卡片。
            quarantine(&path);
            None
        }
    }
}

pub fn save_items(dir: &Path, page: &str, items: &serde_json::Value) -> std::io::Result<()> {
    let Some(path) = items_path(dir, page) else {
        return Ok(());
    };
    let body = serde_json::json!({ "version": ITEMS_VERSION, "items": items });
    write_atomic(&path, &serde_json::to_string(&body)?)
}

pub fn remove_items(dir: &Path, page: &str) {
    if let Some(path) = items_path(dir, page) {
        let _ = fs::remove_file(path);
    }
}

/// 页 id 直接拼成文件名，所以只放行安全字符（它不是路径，永远不给它 `/` 和 `..`）。
fn items_path(dir: &Path, page: &str) -> Option<PathBuf> {
    let safe = !page.is_empty()
        && page.len() <= 128
        && page
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    safe.then(|| items_dir(dir).join(format!("{page}.json")))
}

fn write_atomic(path: &Path, text: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    // 先写临时文件再改名：写到一半崩了也不能把上一次的存档带掉。
    let tmp = path.with_extension("json.tmp");
    let mut file = fs::File::create(&tmp)?;
    file.write_all(text.as_bytes())?;
    file.sync_all()?;
    fs::rename(&tmp, path)
}

/// 坏文件留一份现场再当空：直接覆盖掉就没得查了。
fn quarantine(path: &Path) {
    let _ = fs::rename(path, path.with_extension("json.bad"));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn index_and_items_are_separate_files() {
        let dir = temp_dir();
        let mut history = History::default();
        history.pages.insert(
            "p_1".to_string(),
            PageRef {
                session: Some("sess-1".to_string()),
                cwd: Some("/tmp/x".to_string()),
                agent: Some("npx -y @agentclientprotocol/claude-agent-acp".to_string()),
            },
        );
        history.save(dir.path()).unwrap();
        let items = serde_json::json!([{ "kind": "line", "line": { "role": "user", "text": "hi" } }]);
        save_items(dir.path(), "p_1", &items).unwrap();

        let text = fs::read_to_string(index_path(dir.path())).unwrap();
        assert!(!text.contains("\"items\""), "索引里不该有对话内容");

        let read = load(dir.path());
        assert_eq!(read.pages["p_1"].session.as_deref(), Some("sess-1"));
        assert_eq!(read.pages["p_1"].cwd.as_deref(), Some("/tmp/x"));
        // agent 跟着会话一起记：会话页那一列读的就是它，不是「当前用的 agent」。
        assert_eq!(
            read.pages["p_1"].agent.as_deref(),
            Some("npx -y @agentclientprotocol/claude-agent-acp")
        );
        assert_eq!(load_items(dir.path(), "p_1").unwrap(), items);
    }

    #[test]
    fn removes_only_that_page() {
        let dir = temp_dir();
        let mut history = History::default();
        history.pages.insert("p_1".to_string(), PageRef::default());
        history.pages.insert("p_2".to_string(), PageRef::default());
        history.save(dir.path()).unwrap();
        save_items(dir.path(), "p_1", &serde_json::json!([])).unwrap();
        save_items(dir.path(), "p_2", &serde_json::json!([])).unwrap();

        remove_items(dir.path(), "p_1");
        assert!(load_items(dir.path(), "p_1").is_none());
        assert!(load_items(dir.path(), "p_2").is_some());
    }

    #[test]
    fn legacy_single_file_is_split_once() {
        let dir = temp_dir();
        let legacy = serde_json::json!({
            "version": 1,
            "pages": {
                "p_old": {
                    "session": "sess-old",
                    "cwd": "/tmp/old",
                    "items": [{ "kind": "line", "line": { "role": "user", "text": "旧的" } }],
                    "updatedAt": 7
                }
            }
        });
        fs::write(index_path(dir.path()), serde_json::to_string(&legacy).unwrap()).unwrap();

        let history = load(dir.path());
        assert_eq!(history.pages["p_old"].session.as_deref(), Some("sess-old"));
        assert!(load_items(dir.path(), "p_old").is_some());
        // 迁移之后索引里不再有内联条目。
        let text = fs::read_to_string(index_path(dir.path())).unwrap();
        assert!(!text.contains("\"items\""));
    }

    #[test]
    fn broken_items_file_keeps_the_session() {
        let dir = temp_dir();
        let mut history = History::default();
        history.pages.insert(
            "p_1".to_string(),
            PageRef {
                session: Some("sess-1".to_string()),
                cwd: None,
                agent: None,
            },
        );
        history.save(dir.path()).unwrap();
        let path = items_path(dir.path(), "p_1").unwrap();
        fs::create_dir_all(items_dir(dir.path())).unwrap();
        fs::write(&path, "not json").unwrap();

        // 卡片没了，但会话 id 还在：还能恢复上文。
        assert!(load_items(dir.path(), "p_1").is_none());
        assert_eq!(load(dir.path()).pages["p_1"].session.as_deref(), Some("sess-1"));
        assert!(path.with_extension("json.bad").exists(), "坏文件要留现场");
    }

    #[test]
    fn unsafe_page_ids_never_touch_the_disk() {
        let dir = temp_dir();
        for page in ["", "../escape", "a/b", "p.1", "中文"] {
            assert!(save_items(dir.path(), page, &serde_json::json!([])).is_ok());
            assert!(load_items(dir.path(), page).is_none());
        }
        assert!(!items_dir(dir.path()).exists());
    }

    #[test]
    fn unknown_index_version_is_quarantined() {
        let dir = temp_dir();
        let path = index_path(dir.path());
        fs::write(&path, r#"{"version":99,"pages":{"p_1":{"session":"s"}}}"#).unwrap();
        assert!(load(dir.path()).pages.is_empty());
        assert!(path.with_extension("json.bad").exists());
    }

    #[test]
    fn save_leaves_no_temp_file_behind() {
        let dir = temp_dir();
        History::default().save(dir.path()).unwrap();
        save_items(dir.path(), "p_1", &serde_json::json!([])).unwrap();
        assert!(index_path(dir.path()).exists());
        assert!(!index_path(dir.path()).with_extension("json.tmp").exists());
        assert!(!items_path(dir.path(), "p_1")
            .unwrap()
            .with_extension("json.tmp")
            .exists());
    }

    #[test]
    fn missing_files_are_empty() {
        let dir = temp_dir();
        assert!(load(dir.path()).pages.is_empty());
        assert!(load_items(dir.path(), "p_1").is_none());
    }
}
