//! 外部应用：把目录交给终端或编辑器打开。
//!
//! 候选表按 bundle id 用 LaunchServices 探测是否安装；用户也可以从系统面板里挑任意
//! `.app`，选择只记 bundle id，显示名每次启动重新解析——换过自定义应用后重启还能认出来。
//! 打开统一走 `open -b <bundle id> <目录>`：目录作为文档交给应用，Terminal / iTerm2 /
//! Warp / Ghostty / Hyper 与主流编辑器都认这一套。

use crate::core::error::FsError;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSOpenPanel, NSWorkspace};
use objc2_foundation::{NSBundle, NSString, NSURL};
use serde::Serialize;
use std::process::Command;

/// `NSModalResponseOK`：系统面板点了确认。
const MODAL_OK: isize = 1;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalApp {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalAppList {
    pub terminals: Vec<ExternalApp>,
    pub editors: Vec<ExternalApp>,
}

/// 候选清单：按这个顺序显示；没装的不出现。
const TERMINALS: &[(&str, &str)] = &[
    ("com.apple.Terminal", "Terminal"),
    ("com.googlecode.iterm2", "iTerm2"),
    ("dev.warp.Warp-Stable", "Warp"),
    ("com.mitchellh.ghostty", "Ghostty"),
    ("net.kovidgoyal.kitty", "kitty"),
    ("org.alacritty", "Alacritty"),
    ("com.github.wez.wezterm", "WezTerm"),
    ("co.zeit.hyper", "Hyper"),
];

const EDITORS: &[(&str, &str)] = &[
    ("com.microsoft.VSCode", "Visual Studio Code"),
    ("com.microsoft.VSCodeInsiders", "VS Code Insiders"),
    ("com.todesktop.230313mzl4w4u92", "Cursor"),
    ("dev.zed.Zed", "Zed"),
    ("com.sublimetext.4", "Sublime Text"),
    ("com.panic.Nova", "Nova"),
    ("com.macromates.TextMate", "TextMate"),
    ("com.barebones.bbedit", "BBEdit"),
    ("com.jetbrains.intellij", "IntelliJ IDEA"),
    ("com.jetbrains.WebStorm", "WebStorm"),
    ("com.jetbrains.pycharm", "PyCharm"),
    ("com.jetbrains.goland", "GoLand"),
    ("com.apple.dt.Xcode", "Xcode"),
    ("com.jetbrains.fleet", "Fleet"),
];

/// 这个 bundle id 对应的 `.app` 在哪；顺带拿到显示名（URL 最后一段去掉 `.app`）。
fn resolve(bundle_id: &str) -> Option<(String, String)> {
    let id = NSString::from_str(bundle_id);
    let url = NSWorkspace::sharedWorkspace().URLForApplicationWithBundleIdentifier(&id)?;
    let file = url.lastPathComponent()?.to_string();
    let name = file.strip_suffix(".app").unwrap_or(&file).to_string();
    Some((bundle_id.to_string(), name))
}

/// 已安装的候选清单；`chosen` 是设置里存的 bundle id（可能来自「选择其他应用…」），
/// 不在候选表里也带进列表，否则自定义应用重启后就没名字了。
pub fn list(chosen_terminal: Option<&str>, chosen_editor: Option<&str>) -> ExternalAppList {
    ExternalAppList {
        terminals: pick(TERMINALS, chosen_terminal),
        editors: pick(EDITORS, chosen_editor),
    }
}

fn pick(table: &[(&str, &str)], chosen: Option<&str>) -> Vec<ExternalApp> {
    let mut out: Vec<ExternalApp> = table
        .iter()
        .filter(|(id, _)| resolve(id).is_some())
        .map(|(id, name)| ExternalApp {
            id: (*id).to_string(),
            name: (*name).to_string(),
        })
        .collect();
    if let Some(chosen) = chosen.filter(|id| !id.is_empty()) {
        if !out.iter().any(|app| app.id == chosen) {
            if let Some((id, name)) = resolve(chosen) {
                out.push(ExternalApp { id, name });
            }
        }
    }
    out
}

fn launch_command(bundle_id: &str, path: &str) -> Command {
    let mut cmd = Command::new("open");
    cmd.arg("-b").arg(bundle_id).arg(path);
    cmd
}

/// 用指定应用打开目录；失败时把 `open` 的 stderr 当提示，不静默。
pub fn open(bundle_id: &str, path: &str) -> Result<(), FsError> {
    let output = launch_command(bundle_id, path)
        .output()
        .map_err(|err| FsError::from_io(&err, Some(path)))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    Err(FsError::invalid(if stderr.is_empty() {
        format!("打不开这个目录：{path}")
    } else {
        stderr
    }))
}

/// 系统应用选择面板。命令线程可能已经在主线程（IPC 回调）——那样直接开面板；
/// 否则投到主线程再等结果，不能反过来把主线程卡在 `recv` 上。
pub fn choose(app: &tauri::AppHandle) -> Result<Option<ExternalApp>, FsError> {
    if MainThreadMarker::new().is_some() {
        return pick_panel();
    }
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(pick_panel());
    })
    .map_err(|err| FsError::invalid(format!("打不开应用选择面板：{err}")))?;
    rx.recv()
        .map_err(|_| FsError::invalid("应用选择面板没有返回结果"))?
}

fn pick_panel() -> Result<Option<ExternalApp>, FsError> {
    let Some(mtm) = MainThreadMarker::new() else {
        return Err(FsError::invalid("应用选择面板只能在主线程打开"));
    };
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(false);
    panel.setAllowsMultipleSelection(false);
    panel.setDirectoryURL(Some(&NSURL::fileURLWithPath(&NSString::from_str(
        "/Applications",
    ))));
    panel.setMessage(Some(&NSString::from_str("选择用来打开目录的应用")));
    panel.setPrompt(Some(&NSString::from_str("选择")));
    if panel.runModal() != MODAL_OK {
        return Ok(None);
    }
    let Some(url) = panel.URLs().firstObject() else {
        return Ok(None);
    };
    let bundle = NSBundle::bundleWithURL(&url)
        .ok_or_else(|| FsError::invalid("选中的不是应用程序包"))?;
    let id = bundle
        .bundleIdentifier()
        .ok_or_else(|| FsError::invalid("这个应用没有 bundle id"))?;
    let file = url
        .lastPathComponent()
        .map(|name| name.to_string())
        .unwrap_or_else(|| id.to_string());
    let name = file.strip_suffix(".app").unwrap_or(&file).to_string();
    Ok(Some(ExternalApp {
        id: id.to_string(),
        name,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn candidate_tables_have_unique_ids_and_names() {
        for table in [TERMINALS, EDITORS] {
            let mut ids: Vec<&str> = table.iter().map(|(id, _)| *id).collect();
            ids.sort_unstable();
            ids.dedup();
            assert_eq!(ids.len(), table.len(), "候选表里 bundle id 重复");
            assert!(table.iter().all(|(_, name)| !name.is_empty()));
        }
    }

    #[test]
    fn open_launches_by_bundle_id_and_passes_the_directory() {
        let args: Vec<String> = launch_command("com.googlecode.iterm2", "/tmp/demo")
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect();
        assert_eq!(args, ["-b", "com.googlecode.iterm2", "/tmp/demo"]);
    }
}
