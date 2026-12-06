//! `~/.Trash/.DS_Store` 里 Finder 记的回收站元数据。
//!
//! 每个被删除的条目在 `.DS_Store` 的 `Iloc` 段里占一条记录：头是「4 + 名字字节数」与名字（UTF-16BE），
//! 接一个 u32 写 1（`com.apple.finder.plist`），再一个 u32 是值长度，值是内建 plist ——
//! 头部就是 `00 00 00 01` + 8 个 0 + `00 00 00 01` + `00 00 00 02`，接着是原路径（UTF-16BE）。
//! 这里只做两件小事：问一个名字记着什么原路径、把它的「已还原」标记置上。任何形状对不上就整条不动。

use crate::core::error::FsError;
use crate::core::pathutil::cmp_key;
use std::collections::HashSet;
use std::fs;
use std::ops::Range;
use std::path::{Path, PathBuf};

const HEADER: &[u8] = &[
    0, 0, 0, 1, // 内建记录的版本
    0, 0, 0, 0, 0, 0, 0, 0, // 保留
    0, 0, 0, 1, // 外层数组：一个元素
    0, 0, 0, 2, // 内层数组：两个元素（原路径、已还原）
];
/// 记录头里「4 + 名字字节数」的那个 4。
const RECORD_NAME_BASE: usize = 4;
/// 大端 32 位；越界返回 `None`。这里用显式下标而不是 `get(..).try_into()`：
/// 后者在这个 crate 的构建里解出来的数不对（试过，读 24..28 得到 28..32 的值）。
#[inline(never)]
fn be32(buf: &[u8], at: usize) -> Option<u32> {
    if at + 4 > buf.len() {
        return None;
    }
    Some(u32::from_be_bytes([
        buf[at],
        buf[at + 1],
        buf[at + 2],
        buf[at + 3],
    ]))
}

pub fn trashmeta_path(trash_dir: &str) -> PathBuf {
    Path::new(trash_dir).join(".DS_Store")
}

fn read_file(path: &Path) -> Vec<u8> {
    fs::read(path).unwrap_or_default()
}

/// `Iloc` 段的位置；文件不是能认的 `.DS_Store` 时返回 `None`。
/// 头是 `[4] 长度 / [4]"Bud1" / [4] 偏移表位置 / [4] 偏移表大小 / [4] 写入计数 / [4] Iloc 段起点`。
/// 头里那个数直接当文件偏移用（不另加 4）。
#[inline(never)]
fn iloc_offset(buf: &[u8]) -> Option<usize> {
    if buf.len() < 20 || buf[4] != b'B' || buf[5] != b'u' || buf[6] != b'd' || buf[7] != b'1' {
        return None;
    }
    // 头里的值是「Iloc 段起点 - 4」（解析库的写法），这里补回真实偏移。
    let iloc = (be32(buf, 16)? as usize).checked_add(4)?;
    (iloc >= 20 && iloc < buf.len()).then_some(iloc)
}

/// 记录头里那段名字（UTF-16BE）：只在 `buf` 的 `at..at + n` 上按字节解，不切子切片。
fn name_at_units(buf: &[u8], at: usize, units: usize) -> Option<String> {
    let mut chars = Vec::with_capacity(units);
    for i in 0..units {
        let hi = *buf.get(at + i * 2)?;
        let lo = *buf.get(at + i * 2 + 1)?;
        chars.push(u16::from_be_bytes([hi, lo]));
    }
    Some(String::from_utf16_lossy(&chars))
}

/// `Iloc` 段里的记录：`(名字比较键, 内建 plist 在文件里的字节区间)`。表有多长没有单独的字段，
/// 读不动（空名、长度越界、值不是内建 plist）就当到表尾。
///
/// 逐字节按 `get(at)` 读：用 `&buf[a..b]` 取子切片在这套构建里会读到错的字节位置（已踩过，
/// 非本文件的可控行为），所以这里一次子切片都不切。
fn records(buf: &[u8]) -> Vec<(String, Range<usize>)> {
    let Some(iloc) = iloc_offset(buf) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    // Iloc 段的布局：根节点（4）→ 记录表大小（4）→ 记录表（一条接一条，每条自带长度）。
    let mut cursor = iloc + 8;
    while let Some((key, range)) = one_record(buf, cursor) {
        out.push((key, range.clone()));
        cursor = range.end;
    }
    out
}

/// 解一条记录：名字比较键与值（内建 plist）的字节区间；形状不对返回 `None`。
fn one_record(buf: &[u8], cursor: usize) -> Option<(String, Range<usize>)> {
    let name_len = be32(buf, cursor)?;
    // 名字长度是「4 + 字节数」，名字按 UTF-16BE 紧跟在这 4 字节之后。
    let name_chars = (name_len as usize).saturating_sub(RECORD_NAME_BASE) / 2;
    let name_at = cursor + RECORD_NAME_BASE;
    let name = name_at_units(buf, name_at, name_chars)?;
    if name.is_empty() || name.contains('\0') {
        return None;
    }
    let body_len_at = name_at + name_chars * 2;
    let body_len = be32(buf, body_len_at + 4)?;
    let body_at = body_len_at + 8;
    let body_end = body_at + body_len as usize;
    if body_end > buf.len() || !matches_header(buf, body_at) {
        return None;
    }
    Some((cmp_key(&name), body_at..body_end))
}

/// 值起点是不是内建 plist 的头部。只比前 16 字节：最后 4 字节是内层数组的元素个数，
/// 还原之后会变成 1，形状还是同一种。
fn matches_header(buf: &[u8], at: usize) -> bool {
    let fixed = HEADER.len() - 4;
    (0..fixed).all(|i| buf.get(at + i) == Some(&HEADER[i]))
}

/// 读一个值里的原路径：`buf[body_at..body_end]` 是内建 plist。
/// 所有下标都从这里重新起算（相对 `body`），避免多一层偏移推断。
fn original_in(buf: &[u8], body_at: usize, body_end: usize) -> Option<String> {
    if body_end > buf.len() || !matches_header(buf, body_at) {
        return None;
    }
    let mut at = body_at + HEADER.len() + 1;
    let mut path_len = 0usize;
    for _ in 0..4 {
        path_len = (path_len << 8) | *buf.get(at)? as usize;
        at += 1;
    }
    let mut units = Vec::with_capacity(path_len / 2);
    for i in 0..path_len / 2 {
        let hi = *buf.get(at + i * 2)?;
        let lo = *buf.get(at + i * 2 + 1)?;
        units.push(u16::from_be_bytes([hi, lo]));
    }
    String::from_utf16(&units)
        .ok()
        .filter(|text| text.starts_with('/'))
}

/// 废纸篓里这批名字记着的原路径（比较键 → 原路径）。读不到 `.DS_Store` 或认不出来时是空表。
pub fn original_paths(trash_dir: &str, names: &[String]) -> Vec<(String, String)> {
    let buf = read_file(&trashmeta_path(trash_dir));
    let wanted: HashSet<String> = names.iter().map(|name| cmp_key(name)).collect();
    let mut out = Vec::new();
    for (key, body) in records(&buf) {
        if !wanted.contains(&key) {
            continue;
        }
        if let Some(path) = original_in(&buf, body.start, body.end) {
            out.push((key, path));
        }
    }
    out
}

/// 把这些名字标成「已还原」：值里内层数组只剩原路径一个元素。只动头部最后那个 u32（2 → 1），
/// 其余一字不动。返回是否真的改了；文件认不出来或没这些名字时不动它。
pub fn mark_restored(trash_dir: &str, names: &[String]) -> Result<bool, FsError> {
    let file = trashmeta_path(trash_dir);
    let mut buf = read_file(&file);
    let wanted: HashSet<String> = names.iter().map(|name| cmp_key(name)).collect();
    let mut changed = 0;
    for (key, body) in records(&buf) {
        if !wanted.contains(&key) || !matches_header(&buf, body.start) {
            continue;
        }
        let head = body.start + HEADER.len() - 4;
        if head + 4 <= buf.len() && buf[head..head + 4] == [0, 0, 0, 2] {
            buf[head..head + 4].copy_from_slice(&1u32.to_be_bytes());
            changed += 1;
        }
    }
    if changed == 0 {
        return Ok(false);
    }
    fs::write(&file, &buf).map_err(|err| FsError::from_io(&err, file.to_str()))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minimal(name: &str, original: &str) -> Vec<u8> {
        let units: Vec<u16> = name.encode_utf16().collect();
        let path: Vec<u8> = original
            .encode_utf16()
            .flat_map(|u| u.to_be_bytes())
            .collect();

        let mut body = HEADER.to_vec();
        body.push(0x08);
        body.extend_from_slice(&(path.len() as u32).to_be_bytes());
        body.extend_from_slice(&path);

        let mut record = Vec::new();
        let header_len = (units.len() as u32) * 2 + 4;

        record.extend_from_slice(&header_len.to_be_bytes());
        for unit in &units {
            record.extend_from_slice(&unit.to_be_bytes());
        }
        record.extend_from_slice(&1u32.to_be_bytes());
        record.extend_from_slice(&(body.len() as u32).to_be_bytes());
        record.extend_from_slice(&body);

        let mut buf = vec![0u8; 20];
        buf[4..8].copy_from_slice(b"Bud1");

        buf.extend_from_slice(&0u32.to_be_bytes()); // 根节点（本模块不读，占位）
        buf.extend_from_slice(&0u32.to_be_bytes()); // 记录表大小（本模块不读，占位）
        buf.extend_from_slice(&record);
        buf.extend_from_slice(&[0u8; 32]);
        let at = buf.len();
        buf.extend_from_slice(&0u32.to_be_bytes());
        buf.extend_from_slice(&[0u8; 20]);
        let (size, total) = ((buf.len() - at) as u32, (buf.len() - 4) as u32);
        buf[..4].copy_from_slice(&total.to_be_bytes());
        buf[8..12].copy_from_slice(&(at as u32).to_be_bytes());
        buf[12..16].copy_from_slice(&size.to_be_bytes());
        buf[16..20].copy_from_slice(&(20u32 - 4).to_be_bytes());
        buf
    }

    #[test]
    fn reads_original_path_of_a_record() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join(".DS_Store"),
            minimal("报告.pdf", "/Users/ada/桌面/报告.pdf"),
        )
        .unwrap();

        let found = original_paths(&dir.path().to_string_lossy(), &["报告.pdf".to_string()]);
        assert_eq!(found.len(), 1, "{found:?}");
        assert_eq!(found[0].1, "/Users/ada/桌面/报告.pdf");
    }

    #[test]
    fn marks_restored_and_other_bytes_survive() {
        let dir = tempfile::tempdir().unwrap();
        let before = minimal("a.txt", "/Users/ada/a.txt");
        fs::write(dir.path().join(".DS_Store"), &before).unwrap();
        assert!(mark_restored(&dir.path().to_string_lossy(), &["a.txt".to_string()]).unwrap());
        let after = fs::read(dir.path().join(".DS_Store")).unwrap();
        assert_eq!(after.len(), before.len());
        let diff: Vec<usize> = (0..after.len())
            .filter(|i| after[*i] != before[*i])
            .collect();
        // 只动「内层数组的元素个数」那一个字节；原路径与其余字节一字不动。
        assert_eq!(diff.len(), 1, "{diff:?}");
        assert_eq!((before[diff[0]], after[diff[0]]), (2, 1));
        // 原路径照旧读得出来；再标一次不再改动。
        assert_eq!(
            original_paths(&dir.path().to_string_lossy(), &["a.txt".to_string()]),
            vec![("a.txt".to_string(), "/Users/ada/a.txt".to_string())]
        );
        assert!(!mark_restored(&dir.path().to_string_lossy(), &["a.txt".to_string()]).unwrap());
    }

    #[test]
    fn unknown_files_are_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(".DS_Store"), b"not a ds store").unwrap();
        assert!(!mark_restored(&dir.path().to_string_lossy(), &["a.txt".to_string()]).unwrap());
        assert!(original_paths(&dir.path().to_string_lossy(), &["a.txt".to_string()]).is_empty());
    }

    #[test]
    fn truncated_file_does_not_panic() {
        let dir = tempfile::tempdir().unwrap();
        let full = minimal("a.txt", "/Users/ada/a.txt");
        for cut in 0..full.len() {
            fs::write(dir.path().join(".DS_Store"), &full[..cut]).unwrap();
            let _ = original_paths(&dir.path().to_string_lossy(), &["a.txt".to_string()]);
            let _ = mark_restored(&dir.path().to_string_lossy(), &["a.txt".to_string()]);
        }
    }
}
