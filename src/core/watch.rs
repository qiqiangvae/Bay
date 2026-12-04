//! FSEvents 监听：只订阅布局树里正在显示的目录，变化 200ms 去抖后按目录聚合上报。

use crate::core::pathutil;
use fsevents::{CreateFlags, FSEventStream, FnCallback};
use std::collections::BTreeSet;
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

type Changer = Arc<dyn Fn(Vec<String>) + Send + Sync>;

pub struct Watcher {
    paths: Arc<Mutex<BTreeSet<String>>>,
    tx: Sender<Vec<String>>,
}

impl Watcher {
    pub fn new(app: AppHandle) -> Self {
        let paths: Arc<Mutex<BTreeSet<String>>> = Arc::new(Mutex::new(BTreeSet::new()));
        let (tx, rx) = channel::<Vec<String>>();

        let emit: Changer = Arc::new(move |dirs: Vec<String>| {
            let _ = app.emit("fs:changed", crate::app::events::FsChanged { dirs });
        });
        let watched = Arc::clone(&paths);
        std::thread::Builder::new()
            .name("bay-fsevents".into())
            .spawn(move || {
                let mut stream: Option<FSEventStream<'static>> = None;
                // 每次订阅集合变化就重建一条流；重新赋值时旧流 drop 并 invalidate。
                for dirs in rx.iter() {
                    // 先停掉旧流再建新的，避免短暂监听过期目录。
                    if let Some(old) = stream.take() {
                        drop(old);
                    }
                    let snapshot = Arc::clone(&watched);
                    stream = create_stream(dirs, snapshot, Arc::clone(&emit));
                    if let Some(active) = stream.as_mut() {
                        if !start_stream(active) {
                            crate::core::log::warn("watch.rebuild", "FSEventStreamStart 失败，目录监听不可用", &[]);
                        }
                    }
                }
            })
            .expect("failed to spawn fsevents thread");

        Self { paths, tx }
    }

    /// 引用计数式订阅，重复调用同一目录不会重复建流。
    pub fn watch(&self, path: &str) {
        let mut paths = self.paths.lock().unwrap();
        if paths.insert(path.to_string()) {
            let snapshot: Vec<String> = paths.iter().cloned().collect();
            drop(paths);
            let _ = self.tx.send(snapshot);
        }
    }

    pub fn unwatch(&self, path: &str) {
        let mut paths = self.paths.lock().unwrap();
        if paths.remove(path) {
            let snapshot: Vec<String> = paths.iter().cloned().collect();
            drop(paths);
            let _ = self.tx.send(snapshot);
        }
    }

    /// 当前订阅的目录数：只给诊断日志用。
    pub fn count(&self) -> usize {
        self.paths.lock().map(|paths| paths.len()).unwrap_or(0)
    }
}

fn create_stream(
    paths: Vec<String>,
    watched: Arc<Mutex<BTreeSet<String>>>,
    emit: Changer,
) -> Option<FSEventStream<'static>> {
    if paths.is_empty() {
        return None;
    }
    let callback = FnCallback::new(move |events| {
        let mut hit: BTreeSet<String> = BTreeSet::new();
        let dirs: Vec<String> = watched.lock().unwrap().iter().cloned().collect();
        // 每个事件都要和每个被监听目录比一遍：规范化（NFC + 小写）各做一次，比较本身不再分配。
        let keys: Vec<String> = dirs.iter().map(|dir| pathutil::cmp_key(dir)).collect();
        for event in events.iter() {
            let changed = pathutil::cmp_key(&event.path.to_string_lossy());
            for (dir, key) in dirs.iter().zip(&keys) {
                if affects(key, &changed) {
                    hit.insert(dir.clone());
                }
            }
        }
        if !hit.is_empty() {
            // 每条事件都写会刷屏：同一条日志 10 秒内只记一次，够说明监听活着。
            static LAST: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            if now >= LAST.load(std::sync::atomic::Ordering::Relaxed) + 10 {
                LAST.store(now, std::sync::atomic::Ordering::Relaxed);
                crate::core::log::info("watch.change", "收到目录变化", &[("dirs", &hit.len().to_string())]);
            }
            emit(hit.into_iter().collect());
        }
    });
    Some(FSEventStream::create(
        callback,
        paths.iter().map(String::as_str),
        None,
        Duration::from_millis(200),
        // IgnoreSelf：本进程自己的文件操作由 op:done 触发刷新，别再走一遍外部变化，
        // 否则刚打出来的内联重命名输入框会被重绘冲掉。
        CreateFlags::FileEvents | CreateFlags::NoDefer | CreateFlags::IgnoreSelf,
    ))
}

fn start_stream(stream: &mut FSEventStream<'static>) -> bool {
    match stream.start() {
        Ok(token) => {
            // 运行令牌只是 FSEventStreamStop 的守卫；流本体已在 dispatch 队列上，
            // 泄漏令牌换来不必自引用地同时持有流与令牌。drop 流本身会 invalidate。
            std::mem::forget(token);
            true
        }
        Err(_) => false,
    }
}

/// 被监听的目录本身、它的直接子项发生变化，或它被整体改名/删除。
/// 两边都已经是 `cmp_key` 过的比较键，所以这里只做切片比较，不分配。
fn affects(dir: &str, changed: &str) -> bool {
    if dir == changed {
        return true;
    }
    // 直接子项：changed 的父目录就是 dir。
    let parent = match changed.rfind('/') {
        Some(0) | None => "/",
        Some(at) => &changed[..at],
    };
    if parent == dir {
        return true;
    }
    // dir 整个位于 changed 里面（监听目录被改名或挪走）。
    if changed == "/" {
        return dir != "/" && dir.starts_with('/');
    }
    dir.len() > changed.len()
        && dir.starts_with(changed)
        && dir.as_bytes().get(changed.len()) == Some(&b'/')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hits(dir: &str, changed: &str) -> bool {
        affects(&pathutil::cmp_key(dir), &pathutil::cmp_key(changed))
    }

    #[test]
    fn direct_children_and_self_count() {
        assert!(hits("/tmp/a", "/tmp/a"));
        assert!(hits("/tmp/a", "/tmp/a/b.txt"));
        assert!(!hits("/tmp/a", "/tmp/ab/c.txt"));
        assert!(hits("/tmp/a", "/tmp"));
        // 大小写与 NFD 归一化后仍算同一条。
        assert!(hits("/tmp/a", "/tmp/A/b.txt"));
        assert!(hits("/tmp", "/"));
    }
}
