//! 界面语言：源文案为键（ADR-0014）。
//!
//! 与前端 `ui/src/i18n.ts` 同一口径：中文零字典，`t()` 只填 `{name}` 占位符；英文查
//! `i18n/en.rs` 那张表，缺译回退源文案。当前语言存在全局量里，由前端的
//! `set_ui_language` 设置——后端文案多在错误路径上，把 `Lang` 一路传下去不划算。

mod en;

use std::sync::atomic::{AtomicU8, Ordering};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Lang {
    Zh,
    En,
}

static LANG: AtomicU8 = AtomicU8::new(0);

pub fn lang() -> Lang {
    if LANG.load(Ordering::Relaxed) == 1 {
        Lang::En
    } else {
        Lang::Zh
    }
}

pub fn set_lang(lang: Lang) {
    LANG.store(if lang == Lang::En { 1 } else { 0 }, Ordering::Relaxed);
}

/// 前端送来的语言码（`zh-Hans` / `en`）；认不出的按中文。
pub fn parse(code: &str) -> Lang {
    if code == "en" {
        Lang::En
    } else {
        Lang::Zh
    }
}

/// 源文案 → 指定语言的文案，再填 `{name}` 占位符。没给的占位符原样留着。
pub fn render(lang: Lang, source: &str, vars: &[(&str, &str)]) -> String {
    let mut text = match lang {
        Lang::Zh => source.to_string(),
        Lang::En => en::EN
            .iter()
            .find(|(zh, _)| *zh == source)
            .map(|(_, english)| (*english).to_string())
            .unwrap_or_else(|| source.to_string()),
    };
    for (key, value) in vars {
        text = text.replace(&format!("{{{key}}}"), value);
    }
    text
}

/// 当前界面语言下的文案。错误路径上直接 `i18n::t("…", &[])`。
pub fn t(source: &str, vars: &[(&str, &str)]) -> String {
    render(lang(), source, vars)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn render_keeps_source_for_zh_and_fills_placeholders() {
        assert_eq!(render(Lang::Zh, "「{name}」已存在", &[("name", "a.txt")]), "「a.txt」已存在");
        assert_eq!(render(Lang::Zh, "路径缺少文件名", &[]), "路径缺少文件名");
    }

    #[test]
    fn render_falls_back_when_english_is_missing() {
        assert_eq!(render(Lang::En, "这条还没翻", &[]), "这条还没翻");
    }

    #[test]
    fn parse_only_recognizes_en() {
        assert_eq!(parse("en"), Lang::En);
        assert_eq!(parse("zh-Hans"), Lang::Zh);
        assert_eq!(parse(""), Lang::Zh);
    }

    /// 英文表要覆盖源码里每一个 `t("…")` 字面量：`t(变量)` 不进扫描，
    /// 那种只出现在「值本来就取自数据表」的地方。
    #[test]
    fn english_table_covers_every_source_string() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut missing = Vec::new();
        let mut files = Vec::new();
        collect_rs_files(&root, &mut files);
        for path in files {
            // 语言模块自己的测试与表不进扫描；菜单标题用的是结构体字段，不走 t()。
            // 只按文件名与 `src/i18n/` 目录判断——工作树的路径里也可能带 i18n。
            let name = path.to_string_lossy();
            if name.ends_with("/i18n.rs") || name.contains("/i18n/") || name.ends_with("/menu_text.rs") {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(&path) else { continue };
            let body = match text.find("#[cfg(test)]") {
                Some(at) => &text[..at],
                None => &text[..],
            };
            for source in t_literals(body) {
                if !en::EN.iter().any(|(zh, _)| *zh == source) {
                    missing.push(format!("{}: {source}", path.display()));
                }
            }
        }
        assert!(missing.is_empty(), "英文表缺这些源文案：\n{}", missing.join("\n"));
    }

    fn collect_rs_files(dir: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                collect_rs_files(&path, out);
            } else if path.extension().is_some_and(|ext| ext == "rs") {
                out.push(path);
            }
        }
    }

    /// `t("…"` 的字面量：字符串里没有转义（后端文案都是纯文本）。
    /// `t(` 前一个字节是标识符字符的不算——`emit("…")` / `.get("…")` / `expect("…")` 里的
    /// `t(` 都在词尾，别当成调用；`t(` 与字面量之间允许换行（多行写法也算）。
    fn t_literals(body: &str) -> Vec<String> {
        let mut out = Vec::new();
        let mut from = 0;
        while let Some(at) = body[from..].find("t(") {
            let at = from + at;
            from = at + 2;
            let prev = body[..at].chars().next_back();
            if prev.is_some_and(|c| c.is_alphanumeric() || c == '_') {
                continue;
            }
            let after = body[from..].trim_start();
            let Some(literal) = after.strip_prefix('"') else { continue };
            let Some(end) = literal.find('"') else { continue };
            out.push(literal[..end].to_string());
        }
        out
    }
}
