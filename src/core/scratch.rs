//! 便签：全应用一张临时文本纸的落盘。正文与类型写进数据目录的 `notes/scratch.json`。
//!
//! 它不是文件：没有路径、不进文件操作、没有「保存」语义——输入即自动保存，存成文件由前端另走
//! `write_text`。这里只负责把最后一份正文原样收好，读不回来就当空纸（这是恢复入口，不该打断打开）。

use crate::core::error::{ErrorCode, FsError};
use crate::core::text::MAX_TEXT_BYTES;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

/// 便签的类型。与前端 `ui/src/scratch.ts` 的 `SCRATCH_TYPES` 同一张表：只认这几类，其余按 Markdown 读。
pub const TYPES: [&str; 6] = ["md", "json", "yaml", "toml", "config", "text"];
const DEFAULT_TYPE: &str = "md";

/// 便签正文的上限，**按字符数**算：前端 `editorStatus` 报的「N 字」（`charCount`，不算空白）
/// 与这里的口径只差空白，用户看到的就是这条线；按 UTF-8 字节算会让两三万汉字就撞线。
pub const MAX_SCRATCH_CHARS: u64 = MAX_TEXT_BYTES * 4;

/// 交给前端的便签。`kind` 序列化成 `type`：前端按 `type` 认，和文件扩展名一个口径。
/// `limit` 是字符上限：前端据此在打开时就判「这张纸还存得下吗」，而不是等写失败。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scratch {
    pub text: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub limit: u64,
}

/// 磁盘上的形状。两个字段都可能缺（旧档 / 半截写），读的时候各给默认值。
#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Stored {
    #[serde(default)]
    text: String,
    #[serde(default, rename = "type")]
    kind: String,
}

pub fn read(file: &Path) -> Option<Scratch> {
    let raw = fs::read(file).ok()?;
    let stored: Stored = serde_json::from_slice(&raw).ok()?;
    Some(Scratch {
        text: stored.text,
        kind: clean_kind(&stored.kind).to_string(),
        limit: MAX_SCRATCH_CHARS,
    })
}

pub fn write(file: &Path, text: &str, kind: &str) -> Result<(), FsError> {
    // 超过上限就不写：前端先校验同一把尺（`scratch.ts` 的 `scratchTooLarge`），这里兜底不让
    // 一份超限正文把数据目录撑坏。口径与前端一样按字符数。
    let chars = text.chars().count() as u64;
    if chars > MAX_SCRATCH_CHARS {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            format!("便签正文超过 {MAX_SCRATCH_CHARS} 字，不自动保存"),
            None,
        ));
    }
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| FsError::from_io(&e, parent.to_str()))?;
    }
    let tmp = file.with_extension("json.tmp");
    let json = serde_json::to_vec(&Stored {
        text: text.to_string(),
        kind: clean_kind(kind).to_string(),
    })
    .map_err(|e| FsError::new(ErrorCode::Io, e.to_string(), file.to_str()))?;
    // 先写临时文件再 rename：读到的永远是完整的一份，不会撞上写了一半的 JSON。
    fs::write(&tmp, json).map_err(|e| FsError::from_io(&e, tmp.to_str()))?;
    match fs::rename(&tmp, file) {
        Ok(()) => Ok(()),
        Err(err) => {
            let _ = fs::remove_file(&tmp);
            Err(FsError::from_io(&err, file.to_str()))
        }
    }
}

/// 类型只在白名单里认：不认识的按 Markdown（读坏档的人不用为一句类型名丢掉整张纸）。
fn clean_kind(raw: &str) -> &str {
    if TYPES.contains(&raw) {
        raw
    } else {
        DEFAULT_TYPE
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_then_read_round_trips() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("scratch.json");
        write(&file, "第一行\n第二行", "json").unwrap();
        let scratch = read(&file).unwrap();
        assert_eq!(scratch.text, "第一行\n第二行");
        assert_eq!(scratch.kind, "json");
        // 写的是临时文件 + rename，收尾不留 .tmp。
        assert!(!file.with_extension("json.tmp").exists());
    }

    #[test]
    fn missing_and_corrupt_read_as_none() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("scratch.json");
        assert!(read(&file).is_none());
        fs::write(&file, b"{ truncated").unwrap();
        assert!(read(&file).is_none());
    }

    #[test]
    fn unknown_type_falls_back_to_markdown() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("scratch.json");
        write(&file, "正文", "brainfuck").unwrap();
        assert_eq!(read(&file).unwrap().kind, "md");
    }

    #[test]
    fn oversized_text_is_refused() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("scratch.json");
        let text = "x".repeat((MAX_SCRATCH_CHARS + 1) as usize);
        assert_eq!(
            write(&file, &text, "md").unwrap_err().code,
            ErrorCode::TooLarge
        );
        assert!(read(&file).is_none(), "拒绝的那次不该留下半份正文");
    }

    #[test]
    fn limit_counts_chars_not_utf8_bytes() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("scratch.json");
        // 汉字 3 字节一个：按字节算，这个长度会被拒；按字符算它离上限还很远。
        let text = "字".repeat((MAX_TEXT_BYTES / 2) as usize);
        write(&file, &text, "md").unwrap();
        assert_eq!(read(&file).unwrap().text, text);
    }
}
