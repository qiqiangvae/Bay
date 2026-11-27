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
            .name("qexp-fsevents".into())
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
                            eprintln!("qexp: FSEventStreamStart 失败，目录监听不可用");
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
        for event in events.iter() {
            let changed = event.path.to_string_lossy().to_string();
            for dir in &dirs {
                if affects(dir, &changed) {
                    hit.insert(dir.clone());
                }
            }
        }
        if !hit.is_empty() {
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
fn affects(dir: &str, changed: &str) -> bool {
    pathutil::path_eq(dir, changed)
        || pathutil::path_eq(&pathutil::parent_of(changed), dir)
        || pathutil::is_within(dir, changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn direct_children_and_self_count() {
        assert!(affects("/tmp/a", "/tmp/a"));
        assert!(affects("/tmp/a", "/tmp/a/b.txt"));
        assert!(!affects("/tmp/a", "/tmp/ab/c.txt"));
        assert!(affects("/tmp/a", "/tmp"));
    }
}
