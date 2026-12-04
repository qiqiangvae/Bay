//! 崩溃草稿：编辑页正文改动时按目标路径落一份旁路副本，进程崩了下次打开还能捞回来。
//! 每个目标对应一个哈希槽，槽里存着原路径：哈希只负责找到槽，认领草稿靠路径逐字比对。

use crate::core::error::{ErrorCode, FsError};
use crate::core::text::MAX_TEXT_BYTES;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// 交给前端的草稿。`at_ms` 是落盘时刻，前端据此显示「x 分钟前」。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub text: String,
    pub at_ms: i64,
}

/// 磁盘上的形状：比 `Draft` 多一个 `path`，读回时用它确认这份草稿确实属于请求的文件。
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    path: String,
    at_ms: i64,
    text: String,
}

pub fn write(dir: &Path, target: &str, text: &str) -> Result<(), FsError> {
    // 超过编辑上限就不写：草稿是旁路副本，宁可没有，也不让一次自动保存把编辑页顶成错误。
    if text.len() as u64 > MAX_TEXT_BYTES {
        return Ok(());
    }
    fs::create_dir_all(dir).map_err(|e| FsError::from_io(&e, dir.to_str()))?;
    let slot = slot_path(dir, target);
    let tmp = slot.with_extension("json.tmp");
    let json = serde_json::to_vec(&Stored {
        path: target.to_string(),
        at_ms: now_ms(),
        text: text.to_string(),
    })
    .map_err(|e| FsError::new(ErrorCode::Io, e.to_string(), slot.to_str()))?;
    // 先写临时文件再 rename：读到的一定是完整的一份草稿，不会碰上写了一半的 JSON。
    fs::write(&tmp, json).map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
    fs::rename(&tmp, &slot).map_err(|e| FsError::from_io(&e, slot.to_str()))
}

/// 读不到、解析失败、路径对不上都当「没有草稿」：这是恢复入口，不该因为它报错打断打开文件。
pub fn read(dir: &Path, target: &str) -> Option<Draft> {
    let raw = fs::read(slot_path(dir, target)).ok()?;
    let stored: Stored = serde_json::from_slice(&raw).ok()?;
    // 槽名只是哈希：撞车时同一槽会被另一条路径覆盖，路径逐字相同才认这份草稿。
    if stored.path != target {
        return None;
    }
    Some(Draft {
        text: stored.text,
        at_ms: stored.at_ms,
    })
}

pub fn clear(dir: &Path, target: &str) -> Result<(), FsError> {
    let slot = slot_path(dir, target);
    match fs::remove_file(&slot) {
        // 保存成功、丢弃草稿都会无脑调一次，本来就没有草稿也算清了。
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other.map_err(|e| FsError::from_io(&e, slot.to_str())),
    }
}

/// 启动时清一次：超过时限的草稿没有恢复价值，写一半崩掉留下的 `.tmp` 也一并清掉。
pub fn prune(dir: &Path, max_age: Duration) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut removed = 0usize;
    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(name) = file_name.to_str() else {
            continue;
        };
        if !is_draft_file(name) {
            continue;
        }
        let stale = entry
            .metadata()
            .and_then(|meta| meta.modified())
            .ok()
            .and_then(|at| at.elapsed().ok())
            .is_some_and(|age| age > max_age);
        if stale && fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }
    removed
}

fn slot_path(dir: &Path, target: &str) -> PathBuf {
    dir.join(format!("{}.json", hash_of(target)))
}

/// FNV-1a 64：只要一个稳定的短文件名，不要安全强度——防撞车的兜底是读时比对 `path`。
fn hash_of(target: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in target.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// 只认哈希槽自己的文件名：这条入口是 pub，误传到别的目录也不能把别人的文件删掉。
fn is_draft_file(name: &str) -> bool {
    let Some(stem) = name
        .strip_suffix(".json.tmp")
        .or_else(|| name.strip_suffix(".json"))
    else {
        return false;
    };
    stem.len() == 16 && stem.bytes().all(|b| b.is_ascii_hexdigit())
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ago(file: &Path, age: Duration) {
        let at = SystemTime::now() - age;
        let times = fs::FileTimes::new().set_modified(at);
        fs::File::options()
            .write(true)
            .open(file)
            .unwrap()
            .set_times(times)
            .unwrap();
    }

    #[test]
    fn write_then_read_round_trips() {
        let tmp = tempfile::tempdir().unwrap();
        let target = "/tmp/bay-草稿.md";
        let slot = slot_path(tmp.path(), target);

        write(tmp.path(), target, "第一行\n第二行\n").unwrap();

        let name = slot.file_name().unwrap().to_str().unwrap();
        assert_eq!(name.len(), 16 + ".json".len(), "槽名是 16 位哈希加 .json");
        assert!(name[..16]
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));

        let raw: serde_json::Value = serde_json::from_slice(&fs::read(&slot).unwrap()).unwrap();
        assert_eq!(raw["path"], serde_json::json!(target));
        assert_eq!(raw["text"], serde_json::json!("第一行\n第二行\n"));

        let draft = read(tmp.path(), target).unwrap();
        assert_eq!(draft.text, "第一行\n第二行\n");
        assert_eq!(draft.at_ms, raw["atMs"].as_i64().unwrap());
        assert!(
            !slot.with_extension("json.tmp").exists(),
            "写完后不该留下临时文件"
        );
    }

    #[test]
    fn clear_removes_the_draft() {
        let tmp = tempfile::tempdir().unwrap();
        let target = "/tmp/bay-clear.md";
        write(tmp.path(), target, "没存下来的正文").unwrap();
        assert!(read(tmp.path(), target).is_some());

        clear(tmp.path(), target).unwrap();
        assert!(read(tmp.path(), target).is_none());
        // 再清一次也没有草稿可清，不该报错。
        clear(tmp.path(), target).unwrap();
    }

    #[test]
    fn draft_of_another_path_is_not_served() {
        let tmp = tempfile::tempdir().unwrap();
        let a = "/tmp/bay-a.md";
        let b = "/tmp/bay-b.md";
        write(tmp.path(), a, "正文 A").unwrap();
        write(tmp.path(), b, "正文 B").unwrap();
        assert_eq!(read(tmp.path(), a).unwrap().text, "正文 A");
        assert_eq!(read(tmp.path(), b).unwrap().text, "正文 B");

        // 把 A 的草稿搬进 B 的槽，模拟哈希撞车：槽里的 path 对不上就不能当成 B 的草稿。
        let slot_a = slot_path(tmp.path(), a);
        let slot_b = slot_path(tmp.path(), b);
        fs::rename(&slot_a, &slot_b).unwrap();
        assert!(read(tmp.path(), b).is_none());
        assert!(read(tmp.path(), a).is_none());
    }

    #[test]
    fn corrupt_json_reads_as_none() {
        let tmp = tempfile::tempdir().unwrap();
        let target = "/tmp/bay-corrupt.md";
        fs::create_dir_all(tmp.path()).unwrap();
        fs::write(slot_path(tmp.path(), target), b"{ truncated").unwrap();
        assert!(read(tmp.path(), target).is_none());
    }

    #[test]
    fn prune_drops_old_drafts_and_keeps_recent() {
        let tmp = tempfile::tempdir().unwrap();
        let old = "/tmp/bay-old.md";
        let fresh = "/tmp/bay-fresh.md";
        write(tmp.path(), old, "旧草稿").unwrap();
        write(tmp.path(), fresh, "新草稿").unwrap();
        // 一周前的草稿没有恢复价值，用 30 天前作为「旧」。
        ago(
            &slot_path(tmp.path(), old),
            Duration::from_secs(30 * 24 * 3600),
        );

        prune(tmp.path(), Duration::from_secs(7 * 24 * 3600));

        assert!(!slot_path(tmp.path(), old).exists());
        assert!(read(tmp.path(), old).is_none());
        assert!(slot_path(tmp.path(), fresh).exists());
        assert_eq!(read(tmp.path(), fresh).unwrap().text, "新草稿");
    }
}
