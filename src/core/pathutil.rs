//! 路径比较与命名规则。macOS 卷大小写不敏感且可能返回 NFD，比较前统一 NFC + 小写折叠。

use crate::core::error::FsError;
use std::collections::HashSet;
use std::path::Path;
use unicode_normalization::UnicodeNormalization;

pub fn nfc(s: &str) -> String {
    s.nfc().collect()
}

/// 规范化的比较键：NFC 后小写折叠，去掉结尾多余的 `/`。
pub fn cmp_key(s: &str) -> String {
    let trimmed = if s.len() > 1 {
        s.trim_end_matches('/')
    } else {
        s
    };
    nfc(trimmed).to_lowercase()
}

pub fn path_eq(a: &str, b: &str) -> bool {
    cmp_key(a) == cmp_key(b)
}

/// child 是否严格位于 ancestor 内部（不含相等）。
pub fn is_within(child: &str, ancestor: &str) -> bool {
    let child = cmp_key(child);
    let ancestor = cmp_key(ancestor);
    if ancestor == "/" {
        return child != "/" && child.starts_with('/');
    }
    child.len() > ancestor.len()
        && child.starts_with(&ancestor)
        && child.as_bytes().get(ancestor.len()) == Some(&b'/')
}

pub fn parent_of(path: &str) -> String {
    let trimmed = if path.len() > 1 {
        path.trim_end_matches('/')
    } else {
        path
    };
    match trimmed.rfind('/') {
        Some(0) | None => "/".to_string(),
        Some(i) => trimmed[..i].to_string(),
    }
}

/// 命令入口统一校验：绝对路径、不含 NUL。
pub fn validate_path(path: &str) -> Result<(), FsError> {
    if path.is_empty() {
        return Err(FsError::invalid("路径为空"));
    }
    if !path.starts_with('/') {
        return Err(FsError::invalid(format!("需要绝对路径：{path}")));
    }
    if path.contains('\0') {
        return Err(FsError::invalid("路径包含非法字符"));
    }
    Ok(())
}

pub fn is_hidden_name(name: &str) -> bool {
    name.starts_with('.')
}

pub fn validate_name(name: &str) -> Result<(), FsError> {
    if name.is_empty() {
        return Err(FsError::invalid("名称不能为空"));
    }
    if name == "." || name == ".." {
        return Err(FsError::invalid("名称不能是 . 或 .."));
    }
    if name.contains('/') || name.contains(':') || name.contains('\0') {
        return Err(FsError::invalid("名称不能包含「/」或「:」"));
    }
    if name.len() > 255 {
        return Err(FsError::invalid("名称过长"));
    }
    Ok(())
}

/// 目标目录里已占用该名字时，生成「名字 2.ext」式的可用名。
pub fn unique_name(taken: &HashSet<String>, name: &str) -> String {
    let keys: HashSet<String> = taken.iter().map(|s| cmp_key(s)).collect();
    if !keys.contains(&cmp_key(name)) {
        return name.to_string();
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    for n in 2..u32::MAX {
        let candidate = format!("{stem} {n}{ext}");
        if !keys.contains(&cmp_key(&candidate)) {
            return candidate;
        }
    }
    name.to_string()
}

pub fn file_name_of(path: &Path) -> Option<String> {
    path.file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(names: &[&str]) -> HashSet<String> {
        names.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn nfd_and_case_insensitive_paths_compare_equal() {
        // "é" 的 NFD 写法由 e + U+0301 组成
        assert!(path_eq("/tmp/cafe\u{301}", "/tmp/Café"));
        assert!(!path_eq("/tmp/a", "/tmp/b"));
        assert!(path_eq("/tmp/a/", "/tmp/a"));
    }

    #[test]
    fn within_checks_are_strict_and_boundary_aware() {
        assert!(is_within("/a/b/c", "/a"));
        assert!(!is_within("/ab/c", "/a"));
        assert!(!is_within("/a", "/a"));
        assert!(is_within("/a", "/"));
        assert!(!is_within("/", "/"));
    }

    #[test]
    fn parent_and_base_handle_root() {
        assert_eq!(parent_of("/a/b"), "/a");
        assert_eq!(parent_of("/a"), "/");
        assert_eq!(parent_of("/"), "/");
    }

    #[test]
    fn name_validation_rejects_path_separators() {
        assert!(validate_name("ok.txt").is_ok());
        assert!(validate_name("").is_err());
        assert!(validate_name("a/b").is_err());
        assert!(validate_name("a:b").is_err());
        assert!(validate_name("..").is_err());
        assert!(validate_name("a".repeat(256).as_str()).is_err());
    }

    #[test]
    fn unique_name_keeps_extension() {
        let taken = set(&["a.txt", "a 2.txt"]);
        assert_eq!(unique_name(&taken, "a.txt"), "a 3.txt");
        assert_eq!(unique_name(&taken, "B.TXT"), "B.TXT");
        let taken = set(&["A.TXT"]);
        assert_eq!(unique_name(&taken, "a.txt"), "a 2.txt");
        assert_eq!(unique_name(&set(&[]), "noext"), "noext");
    }
}
