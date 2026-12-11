//! 外部应用：把条目交给终端、编辑器，或「打开方式」里选中的任意应用。
//!
//! 两种来源，各管一件事：
//! - **默认终端 / 编辑器**：固定候选表按 bundle id 用 LaunchServices 探测是否安装；
//!   用户也可以从系统面板里挑任意 `.app`，选择只记 bundle id，显示名每次重新解析——
//!   换过自定义应用后重启还能认出来。
//! - **打开方式**：按条目问 LaunchServices 要全部能打开它的应用（含系统默认那一个），
//!   带显示名与 32px 图标，供右键子菜单直接列出来。
//!
//! 打开统一走 `open -b <bundle id> <条目>`：条目作为文档交给应用，目录也一样——
//! Terminal / iTerm2 / Warp / Ghostty / Hyper 与主流编辑器都认这一套。

use crate::core::error::FsError;
use crate::i18n::t;
use objc2::runtime::AnyObject;
use objc2::AnyThread;
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSBitmapImageFileType, NSBitmapImageRep, NSBitmapImageRepPropertyKey, NSCompositingOperation,
    NSDeviceRGBColorSpace, NSGraphicsContext, NSOpenPanel, NSWorkspace,
};
use objc2_foundation::{
    NSBundle, NSDictionary, NSFileManager, NSPoint, NSRect, NSSize, NSString, NSURL,
};
use serde::Serialize;
use std::cmp::Ordering;
use std::collections::HashMap;
use std::fs;
use std::process::Command;
use std::sync::{Mutex, OnceLock};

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

/// 列表里一个包的图标：`icon` 是 data URL，取不到为空串。
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleIcon {
    pub path: String,
    pub icon: String,
}

/// 一次最多取这么多个包的图标：前端按批问，单批有上限就够挡住异常调用。
pub const BUNDLE_ICON_BATCH: usize = 256;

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

/// 用指定应用打开条目；失败时把 `open` 的 stderr 当提示，不静默。
pub fn open(bundle_id: &str, path: &str) -> Result<(), FsError> {
    let output = launch_command(bundle_id, path)
        .output()
        .map_err(|err| FsError::from_io(&err, Some(path)))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    crate::core::log::warn(
        "open.with_app",
        "open -b 失败",
        &[
            ("bundle", bundle_id),
            ("stderr", &stderr.chars().take(200).collect::<String>()),
        ],
    );
    Err(FsError::invalid(if stderr.is_empty() {
        t("打不开这个目录：{path}", &[("path", path)])
    } else {
        stderr
    }))
}

/// 「打开方式」的一个候选：LaunchServices 认为它能打开这个条目。
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTarget {
    pub bundle: String,
    pub name: String,
    /// 系统默认应用：子菜单把它排在最前，右边标「默认」。
    pub default: bool,
    /// `data:image/png;base64,` 开头的 32px 图标；取不到时是空串，前端回落到纯名字。
    pub icon: String,
}

/// 能打开这个条目的应用：默认应用置顶，其余按名字排，同名同 bundle 只留一条。
///
/// 列表来自 LaunchServices（与 Finder 的「打开方式」同源），不经过候选表——
/// 固定候选表是给「默认终端 / 编辑器」用的，两者问的问题不同。
///
/// 候选只跟条目「是目录还是哪类文件」有关，不跟具体路径有关：按这一对缓存整份列表，
/// 同一类条目反复开菜单不再每次都去问 LaunchServices。打开设置页的「应用与操作」时
/// 会调 `forget_open_targets()` 整份丢掉——装完新应用回来要看得见，不用重启。
pub fn for_path(path: &str) -> Vec<OpenTarget> {
    let key = cache_key(path);
    if let Some(hit) = open_targets().lock().unwrap().get(&key) {
        return hit.clone();
    }
    let targets = resolve_open_targets(path);
    open_targets().lock().unwrap().insert(key, targets.clone());
    targets
}

/// 丢掉「打开方式」候选缓存：设置页刷新候选表时调用。
pub fn forget_open_targets() {
    open_targets().lock().unwrap_or_else(|p| p.into_inner()).clear();
}

fn cache_key(path: &str) -> String {
    let path = std::path::Path::new(path);
    let ext = path
        .extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    format!("{}\u{0}{ext}", path.is_dir())
}

fn open_targets() -> &'static Mutex<HashMap<String, Vec<OpenTarget>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Vec<OpenTarget>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn resolve_open_targets(path: &str) -> Vec<OpenTarget> {
    let url = NSURL::fileURLWithPath(&NSString::from_str(path));
    let workspace = NSWorkspace::sharedWorkspace();
    let default_bundle = workspace
        .URLForApplicationToOpenURL(&url)
        .and_then(|app| bundle_of(&app));
    let mut out: Vec<OpenTarget> = Vec::new();
    for app in workspace.URLsForApplicationsToOpenURL(&url).iter() {
        // 没有 bundle id 就 `open -b` 不了，这样的应用不进列表。
        let Some(bundle) = bundle_of(&app) else {
            continue;
        };
        if out.iter().any(|target| target.bundle == bundle) {
            continue;
        }
        out.push(OpenTarget {
            default: default_bundle.as_deref() == Some(bundle.as_str()),
            name: display_name(&app),
            icon: icon_data(&app, &bundle),
            bundle,
        });
    }
    order(out)
}

fn bundle_of(app: &NSURL) -> Option<String> {
    NSBundle::bundleWithURL(app)
        .and_then(|bundle| bundle.bundleIdentifier())
        .map(|id| id.to_string())
}

/// 应用在 Finder 里显示的名字：`displayNameAtPath` 会按 Info.plist 的本地化名走，
/// 比去掉 `.app` 后缀准（`wpsoffice.app` 显示成「WPS Office」）。
fn display_name(app: &NSURL) -> String {
    match app.path() {
        Some(path) => NSFileManager::defaultManager()
            .displayNameAtPath(&path)
            .to_string(),
        None => String::new(),
    }
}

/// 图标边长（px）：菜单按 16pt 显示，`@2x` 取 32。
const ICON_PX: isize = 32;

/// 应用图标缓存：按 bundle id 存 data URL。光栅化一个应用图标要几十毫秒，
/// 同一次会话里反复展开「打开方式」不该反复付这笔钱。
fn icon_cache() -> &'static Mutex<HashMap<String, String>> {
    static CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 应用图标的 32px PNG（data URL）。取不到任何一步就退回空串——菜单照样能列名字。
fn icon_data(app: &NSURL, bundle: &str) -> String {
    if let Some(hit) = icon_cache().lock().unwrap().get(bundle) {
        return hit.clone();
    }
    let data = app
        .path()
        .map(|path| render_png(&path.to_string(), ICON_PX))
        .unwrap_or_default();
    if !data.is_empty() {
        icon_cache()
            .lock()
            .unwrap()
            .insert(bundle.to_string(), data.clone());
    }
    data
}

/// 列表里的包（`.app` 等）要用的系统图标：同一条路径换尺寸各取一份，
/// 应用更新后修改时间变了也重取。
const BUNDLE_ICON_CAP: usize = 1024;

fn bundle_icon_cache() -> &'static Mutex<HashMap<String, String>> {
    static CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 一个包的 `side`×`side` PNG（data URL）。不是目录、或系统给不出图标就退回空串。
pub fn bundle_icon(path: &str, side: u32) -> String {
    let side = side.clamp(ICON_PX as u32, 128);
    let Ok(meta) = fs::metadata(path) else {
        return String::new();
    };
    if !meta.is_dir() {
        return String::new();
    }
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let key = format!("{side}|{mtime}|{path}");
    if let Some(hit) = bundle_icon_cache().lock().unwrap().get(&key) {
        return hit.clone();
    }
    let data = render_png(path, side as isize);
    if !data.is_empty() {
        let mut cache = bundle_icon_cache().lock().unwrap();
        // 简单的整块清理：一个会话里滚过的目录不会无限多，超了重取比维护 LRU 划算。
        if cache.len() >= BUNDLE_ICON_CAP {
            cache.clear();
        }
        cache.insert(key, data.clone());
    }
    data
}

/// 画到 `side`×`side` 的离屏位图再编码 PNG。比让 NSImage 自己出 TIFF 快一个数量级：
/// 后者会按图标原始尺寸（512 甚至 1024）光栅化，菜单 / 列表只要几十像素。
fn render_png(path: &str, side: isize) -> String {
    let icon = NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(path));
    let px = side as f64;
    icon.setSize(NSSize::new(px, px));
    let Some(rep) = (unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(),
            std::ptr::null_mut(),
            side,
            side,
            8,
            4,
            true,
            false,
            NSDeviceRGBColorSpace,
            0,
            0,
        )
    }) else {
        return String::new();
    };
    let Some(context) = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep) else {
        return String::new();
    };
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&context));
    icon.drawInRect_fromRect_operation_fraction(
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(px, px)),
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0)),
        NSCompositingOperation::SourceOver,
        1.0,
    );
    NSGraphicsContext::restoreGraphicsState_class();
    let properties = NSDictionary::<NSBitmapImageRepPropertyKey, AnyObject>::new();
    let Some(png) = (unsafe {
        rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &properties)
    }) else {
        return String::new();
    };
    format!(
        "data:image/png;base64,{}",
        crate::core::base64::encode(&png.to_vec())
    )
}

/// 先按名字排（`localizedStandardCompare`，与 Finder 同一套），再把默认应用提上来。
/// 两次都是稳定排序，默认那一个换到最后再提到最前，其余相对顺序不动。
fn order(mut list: Vec<OpenTarget>) -> Vec<OpenTarget> {
    list.sort_by(|a, b| {
        Ordering::from(
            NSString::from_str(&a.name).localizedStandardCompare(&NSString::from_str(&b.name)),
        )
    });
    list.sort_by_key(|target| !target.default);
    list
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
    .map_err(|err| FsError::invalid(t("打不开应用选择面板：{err}", &[("err", &err.to_string())])))?;
    rx.recv()
        .map_err(|_| FsError::invalid(t("应用选择面板没有返回结果", &[])))?
}

fn pick_panel() -> Result<Option<ExternalApp>, FsError> {
    let Some(mtm) = MainThreadMarker::new() else {
        return Err(FsError::invalid(t("应用选择面板只能在主线程打开", &[])));
    };
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(false);
    panel.setAllowsMultipleSelection(false);
    panel.setDirectoryURL(Some(&NSURL::fileURLWithPath(&NSString::from_str(
        "/Applications",
    ))));
    panel.setMessage(Some(&NSString::from_str(&t("选择应用", &[]))));
    panel.setPrompt(Some(&NSString::from_str(&t("选择", &[]))));
    if panel.runModal() != MODAL_OK {
        return Ok(None);
    }
    let Some(url) = panel.URLs().firstObject() else {
        return Ok(None);
    };
    let bundle =
        NSBundle::bundleWithURL(&url).ok_or_else(|| FsError::invalid(t("选中的不是应用程序包", &[])))?;
    let id = bundle
        .bundleIdentifier()
        .ok_or_else(|| FsError::invalid(t("这个应用没有 bundle id", &[])))?;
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

/// 编辑页「插入图片」：系统文件面板挑一个文件，只把路径交回前端。
/// 扩展名不在这里筛——图片判定在前端与 `image_data` 同一张表，这里多写一遍只会分叉。
pub fn choose_image(app: &tauri::AppHandle) -> Result<Option<String>, FsError> {
    if MainThreadMarker::new().is_some() {
        return pick_image_panel();
    }
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(pick_image_panel());
    })
    .map_err(|err| FsError::invalid(t("打不开图片选择面板：{err}", &[("err", &err.to_string())])))?;
    rx.recv()
        .map_err(|_| FsError::invalid(t("图片选择面板没有返回结果", &[])))?
}

fn pick_image_panel() -> Result<Option<String>, FsError> {
    let Some(mtm) = MainThreadMarker::new() else {
        return Err(FsError::invalid(t("图片选择面板只能在主线程打开", &[])));
    };
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(false);
    panel.setAllowsMultipleSelection(false);
    panel.setMessage(Some(&NSString::from_str(&t("选择图片", &[]))));
    panel.setPrompt(Some(&NSString::from_str(&t("插入", &[]))));
    if panel.runModal() != MODAL_OK {
        return Ok(None);
    }
    let Some(url) = panel.URLs().firstObject() else {
        return Ok(None);
    };
    let path = url
        .path()
        .map(|path| path.to_string())
        .ok_or_else(|| FsError::invalid(t("选中的不是一个文件", &[])))?;
    Ok(Some(path))
}

/// 便签「存为文件」：系统目录面板挑一个文件夹，只把路径交回前端。
/// `start` 是输入框里此刻的路径，存在就从那里开始；不存在就交给系统记着的上次位置。
pub fn choose_directory(
    app: &tauri::AppHandle,
    start: Option<String>,
) -> Result<Option<String>, FsError> {
    if MainThreadMarker::new().is_some() {
        return pick_directory_panel(start.as_deref());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(pick_directory_panel(start.as_deref()));
    })
    .map_err(|err| FsError::invalid(t("打不开目录选择面板：{err}", &[("err", &err.to_string())])))?;
    rx.recv()
        .map_err(|_| FsError::invalid(t("目录选择面板没有返回结果", &[])))?
}

fn pick_directory_panel(start: Option<&str>) -> Result<Option<String>, FsError> {
    let Some(mtm) = MainThreadMarker::new() else {
        return Err(FsError::invalid(t("目录选择面板只能在主线程打开", &[])));
    };
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(false);
    panel.setCanChooseDirectories(true);
    panel.setAllowsMultipleSelection(false);
    panel.setCanCreateDirectories(true);
    if let Some(start) = start.filter(|path| std::path::Path::new(path).is_dir()) {
        panel.setDirectoryURL(Some(&NSURL::fileURLWithPath(&NSString::from_str(start))));
    }
    panel.setMessage(Some(&NSString::from_str(&t("选择位置", &[]))));
    panel.setPrompt(Some(&NSString::from_str(&t("选择", &[]))));
    if panel.runModal() != MODAL_OK {
        return Ok(None);
    }
    let Some(url) = panel.URLs().firstObject() else {
        return Ok(None);
    };
    let path = url
        .path()
        .map(|path| path.to_string())
        .ok_or_else(|| FsError::invalid(t("选中的不是一个文件夹", &[])))?;
    Ok(Some(path))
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
    fn forgetting_open_targets_empties_the_cache() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        fs::write(&file, b"x").unwrap();
        let _ = for_path(&file.to_string_lossy());
        assert!(!open_targets()
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .is_empty());
        forget_open_targets();
        assert!(open_targets()
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .is_empty());
    }

    #[test]
    fn bundle_icons_come_back_as_png_data_urls() {
        // 拿本机装着的任意一个 .app 来画；一台都没装就跳过。
        let app = fs::read_dir("/Applications").ok().and_then(|rd| {
            rd.flatten()
                .map(|item| item.path())
                .find(|path| path.extension().is_some_and(|ext| ext == "app"))
        });
        let Some(app) = app else { return };
        let app = app.to_string_lossy().to_string();
        let small = bundle_icon(&app, 32);
        assert!(small.starts_with("data:image/png;base64,"), "取不到 {app} 的图标");
        // 尺寸不同就是另一份图；同一份再问一次走缓存。
        let large = bundle_icon(&app, 96);
        assert!(large.starts_with("data:image/png;base64,"));
        assert_ne!(small, large);
        assert_eq!(bundle_icon(&app, 32), small);
        // 不是目录 / 不存在的路径一律空串，前端退回主题图标。
        assert!(bundle_icon("/Applications/bay-no-such-app.app", 32).is_empty());
        let file = std::env::temp_dir().join("bay-not-a-bundle");
        fs::write(&file, b"x").unwrap();
        assert!(bundle_icon(&file.to_string_lossy(), 32).is_empty());
        let _ = fs::remove_file(&file);
    }

    #[test]
    fn default_target_comes_first_and_the_rest_is_sorted() {
        let target = |name: &str, default: bool| OpenTarget {
            bundle: name.to_string(),
            name: name.to_string(),
            default,
            icon: String::new(),
        };
        let ordered = order(vec![
            target("Zed", false),
            target("TextEdit", false),
            target("Typora", true),
        ]);
        let names: Vec<&str> = ordered.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, ["Typora", "TextEdit", "Zed"]);
    }

    /// 真的问一次 LaunchServices：本机至少有一个应用能打开这个仓库目录，
    /// 默认应用排最前，名字与图标都没丢。
    #[test]
    fn open_targets_come_back_with_default_first() {
        let targets = for_path(env!("CARGO_MANIFEST_DIR"));
        assert!(!targets.is_empty(), "目录一个能打开的应用都没有");
        assert!(targets[0].default, "默认应用没排在最前");
        assert!(targets
            .iter()
            .all(|t| !t.name.is_empty() && !t.bundle.is_empty()));
        assert!(targets
            .iter()
            .any(|t| t.icon.starts_with("data:image/png;base64,")));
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
