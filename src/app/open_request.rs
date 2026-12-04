use std::path::Path;
use std::sync::{LazyLock, Mutex};
use tauri::{AppHandle, Emitter, Manager, Url};

/// 排着的外部打开请求。用进程内的静态表而不是 `AppState`：冷启动时
/// `application:openURLs:` 比 `setup` 还早到，那一刻 `AppState` 还没建好。
static PENDING: LazyLock<Mutex<Vec<String>>> = LazyLock::new(|| Mutex::new(Vec::new()));

/// 外部打开请求：Finder「打开方式」、把目录 / 文件拖到 Dock 图标、`open -a Bay <路径>` 走
/// `application:openURLs:`（即 `RunEvent::Opened`），`Bay <路径>` 走 argv。
///
/// 冷启动时前端还没起来，那一批不能指望事件送到，所以先排队：前端 boot 完取一次，
/// 之后每收到一条 `app:open-paths` 再取。
pub fn stash(app: &AppHandle, paths: Vec<String>) {
    let incoming = paths.len();
    let added = push_unique(&mut PENDING.lock().unwrap(), paths);
    if !added {
        return;
    }
    crate::core::log::info(
        "app.open_request",
        "外部打开请求入队",
        &[("in", &incoming.to_string())],
    );
    // 用户是在 Finder 里点的：把窗口提到眼前，别让新面板区开在后台。
    // 冷启动那一刻窗口可能还没建好，取不到就算了——应用本来就正在启动。
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    } else {
        crate::core::log::info("app.open_request", "窗口还没建好，先排队", &[]);
    }
    let _ = app.emit("app:open-paths", ());
}

/// 取走排队的那一批；取完即空。
pub fn take() -> Vec<String> {
    std::mem::take(&mut *PENDING.lock().unwrap())
}

/// 入队：顺序不变，已在队里的路径丢掉。返回是否真的加了新的（没加就不用再发事件）。
fn push_unique(pending: &mut Vec<String>, paths: Vec<String>) -> bool {
    let mut added = false;
    for path in paths {
        if !pending.contains(&path) {
            pending.push(path);
            added = true;
        }
    }
    added
}

/// 只认 `file://`：系统送来的也可能有别的协议（声明里没有，纯防御）。
pub fn paths_from_urls(urls: &[Url]) -> Vec<String> {
    let total = urls.len();
    let paths: Vec<String> = urls
        .iter()
        .filter(|url| url.scheme() == "file")
        .filter_map(|url| url.to_file_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
    if paths.len() < total {
        crate::core::log::warn(
            "app.open_request.drop",
            "有 URL 不是 file:// 或解析不出来",
            &[("dropped", &(total - paths.len()).to_string())],
        );
    }
    paths
}

/// argv 里确实存在的路径；`-psn_…` 这类系统参数与 `--mcp-server` 之类的开关都跳过。
pub fn cli_paths(args: impl Iterator<Item = String>) -> Vec<String> {
    let paths: Vec<String> = args
        .filter(|arg| !arg.starts_with('-'))
        .filter(|arg| Path::new(arg).exists())
        .collect();
    if !paths.is_empty() {
        crate::core::log::info(
            "app.open_request",
            "命令行带来路径",
            &[("count", &paths.len().to_string())],
        );
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_urls_become_paths_and_other_schemes_drop() {
        let urls = vec![
            Url::parse("file:///tmp/a%20b").unwrap(),
            Url::parse("https://example.com/x").unwrap(),
        ];
        assert_eq!(paths_from_urls(&urls), vec!["/tmp/a b".to_string()]);
    }

    #[test]
    fn queue_keeps_order_drops_duplicates_and_drains() {
        let mut pending = Vec::new();
        assert!(push_unique(
            &mut pending,
            vec!["/a".into(), "/b".into(), "/a".into()]
        ));
        assert_eq!(pending, vec!["/a", "/b"]);
        assert!(!push_unique(&mut pending, vec!["/b".into()]));
        assert_eq!(pending, vec!["/a", "/b"]);
        assert_eq!(std::mem::take(&mut pending), vec!["/a", "/b"]);
        assert!(pending.is_empty());
    }

    #[test]
    fn cli_args_keep_only_existing_non_flag_paths() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().to_str().unwrap().to_string();
        let missing = tmp.path().join("nope").to_str().unwrap().to_string();
        let args = vec!["-psn_0_123".to_string(), dir.clone(), missing];
        assert_eq!(cli_paths(args.into_iter()), vec![dir]);
    }
}
