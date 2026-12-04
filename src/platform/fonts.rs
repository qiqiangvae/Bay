use objc2::MainThreadMarker;
use objc2_app_kit::NSFontManager;

/// 系统字体族名（CSS 的 font-family 直接用）。
///
/// `NSFontManager` 只许在主线程用，所以只在启动时（setup 在主线程）取一次，
/// 结果缓存在 `AppState` 里；启动之后再装的字体要重启才会出现。
pub fn families() -> Vec<String> {
    let Some(mtm) = MainThreadMarker::new() else {
        crate::core::log::warn("fonts.probe", "字体探测没在主线程上跑", &[]);
        return Vec::new();
    };
    let manager = NSFontManager::sharedFontManager(mtm);
    let names = manager.availableFontFamilies().to_vec();
    let out = normalize(names.into_iter().map(|name| name.to_string()));
    if out.is_empty() {
        crate::core::log::warn("fonts.probe", "没探测到系统字体", &[]);
    } else {
        crate::core::log::info("fonts.probe", "字体族", &[("count", &out.len().to_string())]);
    }
    out
}

/// 去掉私有族名（以 `.` 开头）与空项，按不区分大小写排序并去重。
fn normalize(names: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut out: Vec<String> = names
        .into_iter()
        .filter(|name| !name.is_empty() && !name.starts_with('.'))
        .collect();
    out.sort_by_cached_key(|name| name.to_lowercase());
    out.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    out
}

#[cfg(test)]
mod tests {
    use super::normalize;

    #[test]
    fn drops_private_and_empty_families() {
        let out = normalize([".SF NS".to_string(), String::new(), "Menlo".to_string()]);
        assert_eq!(out, vec!["Menlo"]);
    }

    #[test]
    fn sorts_without_regard_to_case_and_dedupes() {
        let out =
            normalize(["songti sc", "Arial", "Songti SC", "arial", "Menlo"].map(String::from));
        assert_eq!(out, vec!["Arial", "Menlo", "songti sc"]);
    }
}
