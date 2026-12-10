use serde::Serialize;

use crate::core::browse::Entry;
use crate::core::error::FsError;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirChunk {
    pub request_id: String,
    pub entries: Vec<Entry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEnd {
    pub request_id: String,
    pub total: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<FsError>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchChunk {
    pub request_id: String,
    pub entries: Vec<Entry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchEnd {
    pub request_id: String,
    pub total: usize,
    /// 被剪掉的目录名（去重），只用于提示，不参与命中。
    pub skipped: Vec<String>,
    pub skipped_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<FsError>,
}

/// 快捷搜索的全盘结果：一次查询一份。`total` 是读到的命中条数，达到上限时 `truncated` 为真。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotlightEnd {
    pub request_id: String,
    pub entries: Vec<Entry>,
    pub total: usize,
    pub truncated: bool,
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<FsError>,
}

/// 简介抽屉的目录大小：边算边报，取消时照样把已经算到的部分发出来。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasureProgress {
    pub request_id: String,
    pub bytes: u64,
    pub files: u64,
    pub dirs: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasureEnd {
    pub request_id: String,
    pub bytes: u64,
    pub files: u64,
    pub dirs: u64,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsChanged {
    pub dirs: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpDone {
    pub op_id: String,
    pub ok: bool,
    pub cancelled: bool,
    pub created: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<FsError>,
}

/// 系统剪贴板里现在有哪些文件：写成功后的返回值与 `clipboard:changed` 的载荷共用这一份。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardSnapshot {
    pub change_count: i64,
    pub paths: Vec<String>,
}

/// 应用内更新的下载进度：按临时文件大小轮询出来的字节数，改不好看但够用。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub request_id: String,
    pub received: u64,
    pub total: u64,
}

/// 应用内更新的一次收尾：`kind` 是 `download` / `install`，成功时下载那条带着 dmg 的落点。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateEnd {
    pub request_id: String,
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<FsError>,
}
