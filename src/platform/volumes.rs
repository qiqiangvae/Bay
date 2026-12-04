use crate::core::pathutil;
use crate::i18n::t;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeInfo {
    pub name: String,
    /// 挂载点的绝对路径。
    pub path: String,
    pub available: u64,
    pub total: u64,
}

/// 侧栏「位置」里的快捷位置：固定路径，不是卷，也没有容量。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceInfo {
    /// 与设置项对应的稳定标识：cloud / home / apps / network / trash。
    pub key: String,
    pub name: String,
    pub path: String,
}

fn statfs_of(path: &str) -> Option<libc::statfs> {
    let c_path = std::ffi::CString::new(path).ok()?;
    let mut st: libc::statfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statfs(c_path.as_ptr(), &mut st) } != 0 {
        crate::core::log::warn(
            "volumes.mount",
            "statfs 失败",
            &[("path", &crate::core::log::redact_path(path))],
        );
        return None;
    }
    Some(st)
}

fn disk_space(path: &str) -> (u64, u64) {
    let Some(st) = statfs_of(path) else {
        return (0, 0);
    };
    let block = st.f_bsize as u64;
    (st.f_bavail * block, st.f_blocks * block)
}

/// 同一个卷可能同时挂在 `/` 和 `/Volumes/<名字>`，按设备号去重。
fn device_of(path: &str) -> Option<u64> {
    use std::os::unix::fs::MetadataExt;
    fs::metadata(path).ok().map(|meta| meta.dev())
}

/// 启动卷 + `/Volumes` 下已挂载的卷。
pub fn mounted_volumes() -> Vec<VolumeInfo> {
    let mut out = Vec::new();
    let mut seen: Vec<u64> = Vec::new();
    let root_name = display_name("/").unwrap_or_else(|| "Macintosh HD".to_string());
    let (available, total) = disk_space("/");
    if let Some(device) = device_of("/") {
        seen.push(device);
    }
    out.push(VolumeInfo {
        name: root_name,
        path: "/".to_string(),
        available,
        total,
    });

    if let Ok(rd) = fs::read_dir("/Volumes") {
        for item in rd.flatten() {
            let path = item.path();
            if !path.is_dir() {
                continue;
            }
            let mount = path.to_string_lossy().to_string();
            let device = device_of(&mount);
            if let Some(id) = device {
                if seen.contains(&id) {
                    continue;
                }
                seen.push(id);
            }
            let fallback = pathutil::file_name_of(&path).unwrap_or_else(|| mount.clone());
            let (available, total) = disk_space(&mount);
            out.push(VolumeInfo {
                name: display_name(&mount).unwrap_or(fallback),
                path: mount,
                available,
                total,
            });
        }
    }
    crate::core::log::info("volumes.mount", "已挂载卷", &[("count", &out.len().to_string())]);
    out
}

/// 「位置」区的快捷位置：固定路径，路径不存在就不返回（如没开 iCloud 云盘）。
pub fn places(home: &str) -> Vec<PlaceInfo> {
    let home_name = pathutil::file_name_of(Path::new(home)).unwrap_or_else(|| home.to_string());
    let candidates = [
        (
            "cloud",
            t("iCloud 云盘", &[]),
            format!("{home}/Library/Mobile Documents/com~apple~CloudDocs"),
        ),
        ("home", home_name, home.to_string()),
        ("apps", t("应用程序", &[]), "/Applications".to_string()),
        ("network", t("网络", &[]), "/Network".to_string()),
        ("trash", t("废纸篓", &[]), format!("{home}/.Trash")),
    ];
    let places: Vec<PlaceInfo> = candidates
        .into_iter()
        .filter(|(_, _, path)| Path::new(path).is_dir())
        .map(|(key, name, path)| PlaceInfo {
            key: key.to_string(),
            name,
            path,
        })
        .collect();
    crate::core::log::info("places.build", "快捷位置", &[("count", &places.len().to_string())]);
    places
}

/// 卷的显示名（如「Macintosh HD」），取不到就直接用挂载点。
fn display_name(path: &str) -> Option<String> {
    use objc2_foundation::{NSFileManager, NSString};
    let fm = NSFileManager::defaultManager();
    let mounted = NSString::from_str(path);
    let name = fm.displayNameAtPath(&mounted);
    Some(name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn boot_volume_is_first_and_has_capacity() {
        let volumes = mounted_volumes();
        assert!(!volumes.is_empty());
        assert_eq!(volumes[0].path, "/");
        assert!(volumes[0].total > 0);
        assert_eq!(disk_space("/").1, volumes[0].total);
    }

    #[test]
    fn volumes_are_unique_by_device() {
        let volumes = mounted_volumes();
        let ids: Vec<u64> = volumes.iter().filter_map(|v| device_of(&v.path)).collect();
        let unique: std::collections::HashSet<u64> = ids.iter().copied().collect();
        assert_eq!(unique.len(), ids.len(), "卷列表里出现重复的同一文件系统");
    }

    #[test]
    fn places_point_at_existing_dirs() {
        let home = std::env::var("HOME").unwrap_or_default();
        let places = places(&home);
        assert!(places.iter().any(|place| place.key == "home"));
        assert!(places.iter().any(|place| place.key == "apps"));
        assert!(places.iter().any(|place| place.key == "trash"));
        for place in &places {
            assert!(Path::new(&place.path).is_dir(), "{} 不是目录", place.path);
        }
    }
}
