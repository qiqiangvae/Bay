//! 编辑面板的文本读写：读进来统一成 LF 无 BOM，写回时按读到的形状还原。

use crate::core::error::{ErrorCode, FsError};
use crate::i18n::t;
use serde::Serialize;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

pub const MAX_TEXT_BYTES: u64 = 2 * 1024 * 1024;

const BOM: [u8; 3] = [0xEF, 0xBB, 0xBF];
/// 只看开头这一段判二进制：整文件扫 NUL 对大文件是白扫。
const NUL_SCAN_BYTES: usize = 8 * 1024;

/// 读入时定下的编码形状，前端原样传回 `save` 即可还原。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub text: String,
    pub eol: String,
    pub bom: bool,
    pub mtime_ms: i64,
    pub size: u64,
}

pub fn read(path: &Path) -> Result<TextFile, FsError> {
    let meta = fs::metadata(path).map_err(|e| FsError::from_io(&e, path.to_str()))?;
    if meta.len() > MAX_TEXT_BYTES {
        return Err(FsError::new(
            ErrorCode::TooLarge,
            t(
                "文件 {size} 字节，超过 {limit} MiB 的编辑上限",
                &[
                    ("size", &meta.len().to_string()),
                    ("limit", &(MAX_TEXT_BYTES / 1024 / 1024).to_string()),
                ],
            ),
            path.to_str(),
        ));
    }
    let bytes = fs::read(path).map_err(|e| FsError::from_io(&e, path.to_str()))?;
    let head = &bytes[..bytes.len().min(NUL_SCAN_BYTES)];
    if head.contains(&0) {
        return Err(FsError::new(
            ErrorCode::NotText,
            t("二进制文件，不能按文本编辑", &[]),
            path.to_str(),
        ));
    }
    let (bom, body) = match bytes.strip_prefix(BOM.as_slice()) {
        Some(rest) => (true, rest),
        None => (false, &bytes[..]),
    };
    let raw = std::str::from_utf8(body).map_err(|_| {
        FsError::new(
            ErrorCode::NotText,
            t("文件不是合法的 UTF-8 文本", &[]),
            path.to_str(),
        )
    })?;
    let eol = if raw.contains("\r\n") { "crlf" } else { "lf" };
    // 落单的 \r（老式 Mac 换行）也当换行，否则整篇会被挤成一行。
    let text = if raw.contains('\r') {
        raw.replace("\r\n", "\n").replace('\r', "\n")
    } else {
        raw.to_string()
    };
    Ok(TextFile {
        text,
        eol: eol.to_string(),
        bom,
        mtime_ms: mtime_ms(&meta),
        size: meta.len(),
    })
}

/// 写回。`expect_mtime_ms` 是读入时的 mtime：磁盘已变就拒绝，这是防静默覆盖的唯一保证。
/// 落盘走 `fsio::write_atomic`：写满或写到一半失败时，磁盘上还是原来那一份。
pub fn save(
    path: &Path,
    text: &str,
    eol: &str,
    bom: bool,
    expect_mtime_ms: Option<i64>,
) -> Result<i64, FsError> {
    let meta = fs::metadata(path).map_err(|e| FsError::from_io(&e, path.to_str()))?;
    if let Some(expected) = expect_mtime_ms {
        if mtime_ms(&meta) != expected {
            return Err(FsError::new(
                ErrorCode::Conflict,
                t("文件已在外部改动，请重新加载后再保存", &[]),
                path.to_str(),
            ));
        }
    }
    let mut out = Vec::with_capacity(text.len() + 3);
    if bom {
        out.extend_from_slice(&BOM);
    }
    let body = if eol == "crlf" {
        text.replace('\n', "\r\n")
    } else {
        text.to_string()
    };
    out.extend_from_slice(body.as_bytes());
    crate::core::fsio::write_atomic(path, &out)?;
    // 写完再 stat 一次：返回的必须是落盘后的真实 mtime，供前端下一次保存做比对。
    let meta = fs::metadata(path).map_err(|e| FsError::from_io(&e, path.to_str()))?;
    Ok(mtime_ms(&meta))
}

fn mtime_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn write(dir: &Path, name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let path = dir.join(name);
        fs::write(&path, bytes).unwrap();
        path
    }

    #[test]
    fn reads_lf_and_roundtrips() {
        let tmp = tempfile::tempdir().unwrap();
        let path = write(tmp.path(), "a.txt", b"one\ntwo\n");

        let file = read(&path).unwrap();
        assert_eq!(file.text, "one\ntwo\n");
        assert_eq!(file.eol, "lf");
        assert!(!file.bom);
        assert_eq!(file.size, 8);
        assert!(file.mtime_ms > 0);

        let mtime = save(&path, "uno\ndos\n", "lf", false, Some(file.mtime_ms)).unwrap();
        let again = read(&path).unwrap();
        assert_eq!(again.text, "uno\ndos\n");
        assert_eq!(again.eol, "lf");
        assert!(!again.bom);
        assert_eq!(again.mtime_ms, mtime);
        assert_eq!(fs::read(&path).unwrap(), b"uno\ndos\n");
    }

    #[test]
    fn crlf_with_bom_roundtrips() {
        let tmp = tempfile::tempdir().unwrap();
        let path = write(tmp.path(), "b.txt", b"\xEF\xBB\xBFa\r\nb\r\nc");

        let file = read(&path).unwrap();
        assert!(file.bom);
        assert_eq!(file.eol, "crlf");
        assert_eq!(file.text, "a\nb\nc");
        // size 是磁盘上的字节数，含 BOM 与 \r
        assert_eq!(file.size, 10);

        save(&path, &file.text, &file.eol, file.bom, Some(file.mtime_ms)).unwrap();
        let raw = fs::read(&path).unwrap();
        assert_eq!(raw, b"\xEF\xBB\xBFa\r\nb\r\nc");

        let again = read(&path).unwrap();
        assert_eq!(again.text, file.text);
        assert_eq!(again.eol, "crlf");
        assert!(again.bom);
    }

    #[test]
    fn lone_cr_becomes_newline() {
        let tmp = tempfile::tempdir().unwrap();
        let path = write(tmp.path(), "c.txt", b"a\rb");

        let file = read(&path).unwrap();
        assert_eq!(file.text, "a\nb");
        assert_eq!(file.eol, "lf");
    }

    #[test]
    fn rejects_binary_and_invalid_utf8() {
        let tmp = tempfile::tempdir().unwrap();
        let nul = write(tmp.path(), "bin", b"head\0tail");
        assert_eq!(read(&nul).unwrap_err().code, ErrorCode::NotText);

        let bad = write(tmp.path(), "bad.txt", b"\xFF\xFEnot utf8");
        assert_eq!(read(&bad).unwrap_err().code, ErrorCode::NotText);
    }

    #[test]
    fn rejects_too_large() {
        let tmp = tempfile::tempdir().unwrap();
        let path = write(tmp.path(), "big.txt", b"x");
        fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(MAX_TEXT_BYTES + 1)
            .unwrap();
        assert_eq!(read(&path).unwrap_err().code, ErrorCode::TooLarge);
    }

    #[test]
    fn rejects_directory() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(read(tmp.path()).unwrap_err().code, ErrorCode::NotADirectory);
    }

    #[test]
    fn save_refuses_when_file_changed_externally() {
        let tmp = tempfile::tempdir().unwrap();
        let path = write(tmp.path(), "d.txt", b"original\n");
        let file = read(&path).unwrap();

        // mtime 只到毫秒：同一毫秒内的改动无法区分，测试必须跨过毫秒边界。
        std::thread::sleep(std::time::Duration::from_millis(5));
        fs::write(&path, b"changed by someone else\n").unwrap();
        let err = save(&path, "mine", "lf", false, Some(file.mtime_ms)).unwrap_err();
        assert_eq!(err.code, ErrorCode::Conflict);
        assert!(err.message.contains("外部改动"));
        assert_eq!(fs::read(&path).unwrap(), b"changed by someone else\n");
    }

    #[test]
    fn save_without_expect_overwrites() {
        let tmp = tempfile::tempdir().unwrap();
        let path = write(tmp.path(), "e.txt", b"original\n");
        let _ = read(&path).unwrap();

        fs::write(&path, b"changed\n").unwrap();
        // expect=None 是用户明确选择的「保留我的」，直接覆盖。
        save(&path, "keep mine\n", "lf", false, None).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"keep mine\n");
    }

    #[test]
    fn save_missing_file_is_not_found() {
        let tmp = tempfile::tempdir().unwrap();
        let err = save(&tmp.path().join("nope.txt"), "x", "lf", false, None).unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
    }

    /// 写到一半失败时磁盘上必须还是原来那份：整份截断重写在这里会留下空文件。
    #[test]
    fn failed_save_leaves_the_original_intact() {
        let tmp = tempfile::tempdir().unwrap();
        let path = write(tmp.path(), "f.txt", "旧正文\n".as_bytes());
        // 目录只读：创建同目录临时文件失败。文件本身仍可读，所以能走到写盘这一步。
        let mut perms = fs::metadata(tmp.path()).unwrap().permissions();
        perms.set_mode(0o555);
        fs::set_permissions(tmp.path(), perms).unwrap();

        let result = save(&path, "新正文", "lf", false, None);

        let mut restore = fs::metadata(tmp.path()).unwrap().permissions();
        restore.set_mode(0o755);
        fs::set_permissions(tmp.path(), restore).unwrap();

        assert!(result.is_err(), "只读目录下应当写失败");
        assert_eq!(fs::read_to_string(&path).unwrap(), "旧正文\n", "失败不能动原文件");
    }
}
