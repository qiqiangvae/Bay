//! 应用内更新：把 Release 的 dmg 下到「下载」、核 sha256，再替换「应用程序」里的 Bay 并重启。
//!
//! 下载委托系统 curl（仓库里没有 HTTP 客户端，为一次下载引 reqwest 不划算），
//! 进度靠轮询临时文件大小，取消复用 `cancel` 那套 `Arc<AtomicBool>`。

use crate::app::events::{UpdateEnd, UpdateProgress};
use crate::app::state::AppState;
use crate::core::error::{ErrorCode, FsError};
use crate::i18n::t;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

/// 只认这个仓库的 Release 资产：这条命令不是通用下载器。
const RELEASE_PREFIX: &str = "https://github.com/qiqiangvae/Bay/releases/download/";
const TICK: Duration = Duration::from_millis(150);

fn valid_download_url(url: &str) -> bool {
    url.starts_with(RELEASE_PREFIX) && !url.contains(' ') && !url.contains("..")
}

/// 落盘用的文件名：只接受一层、`.dmg` 结尾，挡掉 `../` 这类路径。
fn safe_file_name(name: &str) -> Result<String, FsError> {
    let ok = name.ends_with(".dmg")
        && !name.starts_with('.')
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && name.len() <= 120;
    if !ok {
        return Err(FsError::invalid(t("下载文件名不合法：{name}", &[("name", name)])));
    }
    Ok(name.to_string())
}

fn sha256_of(path: &Path) -> Result<String, FsError> {
    let out = Command::new("/usr/bin/shasum")
        .args(["-a", "256"])
        .arg(path)
        .output()
        .map_err(|err| FsError::from_io(&err, path.to_str()))?;
    if !out.status.success() {
        return Err(FsError::new(
            ErrorCode::Io,
            t("算不出 sha256：{path}", &[("path", &path.display().to_string())]),
            path.to_str(),
        ));
    }
    String::from_utf8_lossy(&out.stdout)
        .split_whitespace()
        .next()
        .map(str::to_string)
        .ok_or_else(|| FsError::new(ErrorCode::Io, t("sha256 输出为空", &[]), path.to_str()))
}

/// curl 的错误尾巴：只留最后一行，够说明是 404 还是断网。
fn curl_error(errlog: &Path) -> String {
    let text = fs::read_to_string(errlog).unwrap_or_default();
    text.lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("")
        .trim()
        .to_string()
}

fn remove_quiet(path: &Path) {
    let _ = fs::remove_file(path);
}

fn run_ok(cmd: &mut Command, what: &str) -> Result<(), FsError> {
    let out = cmd.output().map_err(|err| FsError::from_io(&err, None))?;
    if out.status.success() {
        return Ok(());
    }
    let tail = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let message = if tail.is_empty() {
        t("{what}失败", &[("what", what)])
    } else {
        t("{what}失败：{tail}", &[("what", what), ("tail", &tail)])
    };
    Err(FsError::new(ErrorCode::Io, message, None))
}

/// `~/Downloads/Bay_<version>_universal.dmg`：用户自己也能找得到的地方。
fn download_path(home: &str, name: &str) -> PathBuf {
    Path::new(home).join("Downloads").join(name)
}

fn fetch(
    app: &AppHandle,
    request_id: &str,
    dest: &Path,
    url: &str,
    sha256: &str,
    total: u64,
    cancel: &AtomicBool,
) -> Result<String, FsError> {
    let dest_text = dest.to_string_lossy().to_string();
    // 同一版本已经下过且校验对得上：直接复用，不重复下十几 MB。
    if dest.exists() && sha256_of(dest)?.eq_ignore_ascii_case(sha256) {
        return Ok(dest_text);
    }

    let part = dest.with_extension("dmg.part");
    let errlog = dest.with_extension("dmg.err");
    remove_quiet(&part);
    remove_quiet(&errlog);
    let stderr = fs::File::create(&errlog).map_err(|err| FsError::from_io(&err, errlog.to_str()))?;

    let mut child = Command::new("/usr/bin/curl")
        .args(["-L", "--fail", "--silent", "--show-error", "--retry", "2", "--output"])
        .arg(&part)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::from(stderr))
        .spawn()
        .map_err(|err| FsError::from_io(&err, None))?;

    let status = loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            remove_quiet(&part);
            remove_quiet(&errlog);
            return Err(FsError::cancelled());
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                remove_quiet(&part);
                remove_quiet(&errlog);
                return Err(FsError::from_io(&err, None));
            }
        }
        let received = fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0);
        let _ = app.emit(
            "update:progress",
            UpdateProgress {
                request_id: request_id.to_string(),
                received,
                total,
            },
        );
        thread::sleep(TICK);
    };

    if !status.success() {
        let tail = curl_error(&errlog);
        remove_quiet(&part);
        remove_quiet(&errlog);
        let code = status.code().unwrap_or(-1).to_string();
        crate::core::log::warn(
            "update.download",
            "curl 失败",
            &[("exit", &code), ("tail", &tail.chars().take(160).collect::<String>())],
        );
        let message = if tail.is_empty() {
            t("下载失败（curl 退出 {code}）", &[("code", &code)])
        } else {
            t("下载失败（curl 退出 {code}）：{tail}", &[("code", &code), ("tail", &tail)])
        };
        return Err(FsError::new(ErrorCode::Io, message, None));
    }

    // 大小先对一遍：curl 退出时最后一块可能还没落盘，只算 sha 会得到一个「对不上」的模糊错误。
    if total > 0 {
        let got_len = fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0);
        if got_len != total {
            remove_quiet(&part);
            remove_quiet(&errlog);
            crate::core::log::error("update.download", "下载字节数与预期不符", &[]);
            return Err(FsError::new(
                ErrorCode::Io,
                t("安装不完整：期望 {total} 字节，拿到 {got}", &[("total", &total.to_string()), ("got", &got_len.to_string())]),
                None,
            ));
        }
    }
    let got = sha256_of(&part)?;
    if !got.eq_ignore_ascii_case(sha256) {
        remove_quiet(&part);
        remove_quiet(&errlog);
        crate::core::log::error("update.download", "sha256 不匹配", &[]);
        return Err(FsError::new(
            ErrorCode::Io,
            t(
                "安装包校验不通过：期望 {sha256}，拿到 {got}",
                &[("sha256", sha256), ("got", &got)],
            ),
            None,
        ));
    }
    fs::rename(&part, dest).map_err(|err| {
        remove_quiet(&part);
        FsError::from_io(&err, dest.to_str())
    })?;
    remove_quiet(&errlog);
    Ok(dest_text)
}

/// 当前这个 Bay.app 的路径：只认「应用程序」里的那份，其它位置（dev 跑出来的裸二进制、
/// 从别处拖来的副本）交给用户手动装——自动替换一个我们说不清位置的东西更容易出事。
fn install_target() -> Result<PathBuf, FsError> {
    let exe = std::env::current_exe().map_err(|err| FsError::from_io(&err, None))?;
    let bundle = exe
        .ancestors()
        .nth(3)
        .ok_or_else(|| FsError::new(ErrorCode::NotFound, t("找不到 Bay.app 的位置", &[]), None))?;
    let target = fs::canonicalize(bundle).map_err(|err| FsError::from_io(&err, bundle.to_str()))?;
    if target.extension().and_then(|ext| ext.to_str()) != Some("app") {
        return Err(FsError::new(
            ErrorCode::NotFound,
            t("当前不是从 .app 里运行的，没法自动安装", &[]),
            target.to_str(),
        ));
    }
    let parent = target.parent().unwrap_or(Path::new("/"));
    if parent != Path::new("/Applications") {
        return Err(FsError::new(
            ErrorCode::Busy,
            t("Bay 装在 {path}，不在「应用程序」里：请手动安装", &[("path", &parent.display().to_string())]),
            target.to_str(),
        ));
    }
    Ok(target)
}

fn install(dmg: &str) -> Result<(), FsError> {
    let target = install_target()?;
    let mount = std::env::temp_dir().join(format!("BayUpdate-{}", std::process::id()));
    let _ = fs::remove_dir_all(&mount);
    fs::create_dir_all(&mount).map_err(|err| FsError::from_io(&err, mount.to_str()))?;

    let attach = Command::new("/usr/bin/hdiutil")
        .args(["attach", "-nobrowse", "-noautoopen", "-quiet", "-mountpoint"])
        .arg(&mount)
        .arg(dmg)
        .output()
        .map_err(|err| FsError::from_io(&err, None))?;
    if !attach.status.success() {
        let _ = fs::remove_dir_all(&mount);
        crate::core::log::error(
            "update.install",
            "挂载 dmg 失败",
            &[("stderr", &String::from_utf8_lossy(&attach.stderr).trim().chars().take(160).collect::<String>())],
        );
        return Err(FsError::new(
            ErrorCode::Io,
            t("挂载 dmg 失败：{err}", &[("err", String::from_utf8_lossy(&attach.stderr).trim())]),
            Some(dmg),
        ));
    }

    let source = mount.join("Bay.app");
    let result = swap_bundle(&source, &target);

    let _ = Command::new("/usr/bin/hdiutil")
        .args(["detach", "-quiet"])
        .arg(&mount)
        .output();
    let _ = fs::remove_dir_all(&mount);
    result?;

    relaunch(&target).map_err(|err| FsError::from_io(&err, target.to_str()))?;
    crate::core::log::info("update.install", "已交给新版进程", &[]);
    Ok(())
}

/// 把新的 `source` 换到 `target`。顺序是「旧的先改名 → 新的就位 → 删旧的」：
///
/// 旧包任何时候都不会先被删掉。新版复制失败、rename 失败时旧包都还叫 `.Bay.app.old`，
/// 这里再挪回来——最坏的结果是「这次没更成」，而不是「应用程序里没有 Bay」。
fn swap_bundle(source: &Path, target: &Path) -> Result<(), FsError> {
    if !source.exists() {
        return Err(FsError::new(
            ErrorCode::NotFound,
            t("安装包里没有 Bay.app", &[]),
            source.to_str(),
        ));
    }
    let staging = target.with_file_name(".Bay.app.new");
    let retired = target.with_file_name(".Bay.app.old");
    let _ = fs::remove_dir_all(&staging);
    let _ = fs::remove_dir_all(&retired);
    run_ok(Command::new("/usr/bin/ditto").arg(source).arg(&staging), &t("复制 Bay.app", &[]))?;

    let moved_old = if target.exists() {
        fs::rename(target, &retired).map_err(|err| {
            let _ = fs::remove_dir_all(&staging);
            FsError::from_io(&err, target.to_str())
        })?;
        true
    } else {
        false
    };
    if let Err(err) = fs::rename(&staging, target) {
        if moved_old {
            let _ = fs::rename(&retired, target);
        }
        let _ = fs::remove_dir_all(&staging);
        return Err(FsError::from_io(&err, target.to_str()));
    }
    // 新的已经就位；旧包这时才删，删不掉（比如还占着）也不影响新包运行。
    if moved_old {
        let _ = fs::remove_dir_all(&retired);
    }
    Ok(())
}

/// 换完包后把新版打开。不能在本进程还活着时直接 `open`：同一个 bundle id 已经有实例在跑，
/// LaunchServices 只会激活它（实测换过磁盘上的包也一样，返回 0 但不启新进程），而这个实例
/// 400ms 后就要退。所以交给一个脱离本进程的 `sh`，等这个 pid 消失再开；最多等 6 秒。
fn relaunch(target: &Path) -> std::io::Result<()> {
    const WAIT_THEN_OPEN: &str = "i=0; while [ $i -lt 60 ]; do kill -0 \"$1\" 2>/dev/null || break; sleep 0.1; i=$((i+1)); done; exec /usr/bin/open -a \"$2\"";
    Command::new("/bin/sh")
        .arg("-c")
        .arg(WAIT_THEN_OPEN)
        .arg("sh")
        .arg(std::process::id().to_string())
        .arg(target)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
}

/// 下载一条：立刻返回，进度走 `update:progress`，收尾走 `update:end`。
#[tauri::command]
pub fn update_download(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    name: String,
    sha256: String,
    total: u64,
    request_id: String,
) -> Result<(), FsError> {
    if !valid_download_url(&url) {
        return Err(FsError::invalid(t("不是 Bay 的 Release 资产：{url}", &[("url", &url)])));
    }
    let name = safe_file_name(&name)?;
    let dest = download_path(&state.home, &name);
    let cancel = Arc::new(AtomicBool::new(false));
    crate::core::log::info(
        "update.download",
        "开始下载",
        &[("name", &name), ("total", &total.to_string())],
    );
    state
        .listings
        .lock()
        .unwrap()
        .insert(request_id.clone(), Arc::clone(&cancel));
    let listings = Arc::clone(&state.listings);
    thread::spawn(move || {
        let result = fetch(&app, &request_id, &dest, &url, &sha256, total, &cancel);
        match &result {
            Ok(path) => crate::core::log::info(
                "update.download",
                "完成",
                &[("path", &crate::core::log::redact_path(path))],
            ),
            Err(error) => crate::core::log::error(
                "update.download",
                "失败",
                &[("code", &format!("{:?}", error.code))],
            ),
        }
        let end = match result {
            Ok(path) => UpdateEnd {
                request_id: request_id.clone(),
                kind: "download",
                path: Some(path),
                error: None,
            },
            Err(error) => UpdateEnd {
                request_id: request_id.clone(),
                kind: "download",
                path: None,
                error: Some(error),
            },
        };
        let _ = app.emit("update:end", end);
        listings.lock().unwrap().remove(&request_id);
    });
    Ok(())
}

/// 安装一条：挂载、替换「应用程序」里的 Bay、起新版，然后本进程退出。
#[tauri::command]
pub fn update_install(app: AppHandle, path: String, request_id: String) -> Result<(), FsError> {
    if !path.ends_with(".dmg") || !Path::new(&path).exists() {
        return Err(FsError::new(
            ErrorCode::NotFound,
            t("找不到安装包：{path}", &[("path", &path)]),
            Some(&path),
        ));
    }
    thread::spawn(move || {
        crate::core::log::info("update.install", "开始安装", &[]);
        let result = install(&path);
        let ok = result.is_ok();
        match &result {
            Ok(()) => crate::core::log::info("update.install", "安装完成，准备重启", &[]),
            Err(error) => crate::core::log::error(
                "update.install",
                "安装失败",
                &[("code", &format!("{:?}", error.code))],
            ),
        }
        let end = match result {
            Ok(()) => UpdateEnd {
                request_id: request_id.clone(),
                kind: "install",
                path: None,
                error: None,
            },
            Err(error) => UpdateEnd {
                request_id: request_id.clone(),
                kind: "install",
                path: None,
                error: Some(error),
            },
        };
        let _ = app.emit("update:end", end);
        if ok {
            // 留一点时间让前端把那句话画出来，再退：新版已经由 open 起来了。
            thread::sleep(Duration::from_millis(400));
            app.exit(0);
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_url_must_point_at_our_release() {
        assert!(valid_download_url(
            "https://github.com/qiqiangvae/Bay/releases/download/v0.1.6/Bay_0.1.6_universal.dmg"
        ));
        assert!(!valid_download_url("https://example.com/Bay.dmg"));
        assert!(!valid_download_url(
            "https://github.com/someone/Bay/releases/download/v1/Bay_1.dmg"
        ));
        assert!(!valid_download_url(
            "https://github.com/qiqiangvae/Bay/releases/download/v1/../../evil.dmg"
        ));
    }

    /// 新版没送到时旧包必须还在：这里用「source 不存在」制造 ditto 失败，
    /// 旧包一个字节都不该被动过。
    #[test]
    fn failed_swap_leaves_the_installed_bundle_alone() {
        let tmp = tempfile::tempdir().unwrap();
        let target = tmp.path().join("Bay.app");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("version"), b"old").unwrap();

        let err = swap_bundle(&tmp.path().join("missing/Bay.app"), &target).unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
        assert_eq!(fs::read(target.join("version")).unwrap(), b"old");
        assert!(!tmp.path().join(".Bay.app.new").exists());
        assert!(!tmp.path().join(".Bay.app.old").exists());
    }

    #[test]
    fn swap_replaces_the_bundle_and_cleans_up() {
        let tmp = tempfile::tempdir().unwrap();
        let target = tmp.path().join("Bay.app");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("version"), b"old").unwrap();
        let source = tmp.path().join("dmg/Bay.app");
        fs::create_dir_all(&source).unwrap();
        fs::write(source.join("version"), b"new").unwrap();

        swap_bundle(&source, &target).unwrap();

        assert_eq!(fs::read(target.join("version")).unwrap(), b"new");
        assert!(!tmp.path().join(".Bay.app.new").exists());
        assert!(!tmp.path().join(".Bay.app.old").exists());
    }

    #[test]
    fn downloaded_file_name_stays_flat() {
        assert_eq!(
            safe_file_name("Bay_0.1.6_universal.dmg").unwrap(),
            "Bay_0.1.6_universal.dmg"
        );
        assert!(safe_file_name("../evil.dmg").is_err());
        assert!(safe_file_name("Bay.zip").is_err());
        assert!(safe_file_name(".hidden.dmg").is_err());
        assert!(safe_file_name("sub/Bay.dmg").is_err());
    }

    #[test]
    fn download_lands_in_downloads_dir() {
        let path = download_path("/Users/demo", "Bay_0.1.6_universal.dmg");
        assert_eq!(
            path,
            Path::new("/Users/demo/Downloads/Bay_0.1.6_universal.dmg")
        );
    }
}
