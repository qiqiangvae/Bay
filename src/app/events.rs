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
