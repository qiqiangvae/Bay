//! MCP 出口：agent 把成品直接交给 Bay，界面只负责呈现。
//!
//! 两条腿：
//! 1. **服务器模式**（`Bay --mcp-server`）：这个进程由 agent 按 `session/new` 里的
//!    `mcp_servers` 拉起，说 stdio JSON-RPC；每次 `tools/call` 都经本机 unix socket
//!    转给 GUI，再把结果回给 agent。它不开窗口、不读设置、不落盘。
//! 2. **GUI 侧的监听**：收一行 JSON、校验参数、把成品/进度 emit 给前端。
//!
//! 只做两个工具（`bay_result` / `bay_progress`），不给任何开面板、切视图、导出的工具：
//! 面板什么时候出现由「一轮结束」决定，视图由用户决定，agent 只能提交内容。

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

/// 本二进制带上这个参数时只跑 MCP 服务器，不开窗口。
pub const SERVER_ARG: &str = "--mcp-server";
const WINDOW: &str = "main";
const MAX_BLOCKS: usize = 2000;
const MAX_BLOCK_BYTES: usize = 32 * 1024;
const MAX_TOTAL_BYTES: usize = 4 * 1024 * 1024;
const SOCKET_TIMEOUT: Duration = Duration::from_secs(30);

/// 会话令牌，`session/new` 时生成、随 env 交给 MCP 服务器进程。
///
/// 它不是安全边界（socket 所在目录 0700、只听本机），只用来回答「这条调用属于
/// 现存的哪个会话」：会话重建之后旧令牌就该失效。
#[derive(Default)]
pub struct McpState {
    tokens: Mutex<HashSet<String>>,
}

impl McpState {
    /// 生成一个令牌并记住它。用时间 + pid 拼，够区分，也不必为此引一个随机数库。
    pub fn mint(&self) -> String {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|dur| dur.as_nanos())
            .unwrap_or_default();
        let token = format!("{:x}-{:x}", std::process::id(), stamp);
        self.tokens.lock().unwrap().insert(token.clone());
        token
    }

    pub fn valid(&self, token: &str) -> bool {
        self.tokens.lock().unwrap().contains(token)
    }

    /// 连接断了、会话换了：旧令牌一起作废，迟到的调用不会写进新会话。
    pub fn clear(&self) {
        self.tokens.lock().unwrap().clear();
    }
}

/// socket 放在应用自己的数据目录里：同目录 0700，只有本用户能连。
pub fn socket_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
    PathBuf::from(home).join("Library/Application Support/Bay/mcp.sock")
}

/* ============================ 服务器侧（被 agent 拉起） ============================ */

struct Rpc {
    line: String,
}

impl Rpc {
    fn id(&self) -> Option<Value> {
        serde_json::from_str::<Value>(&self.line)
            .ok()
            .and_then(|value| value.get("id").cloned())
            .filter(|id| !id.is_null())
    }

    fn method(&self) -> String {
        serde_json::from_str::<Value>(&self.line)
            .ok()
            .and_then(|value| value.get("method")?.as_str().map(str::to_string))
            .unwrap_or_default()
    }

    fn params(&self) -> Value {
        serde_json::from_str::<Value>(&self.line)
            .ok()
            .and_then(|value| value.get("params").cloned())
            .unwrap_or(Value::Null)
    }
}

/// `Bay --mcp-server`：一行一条 JSON-RPC，直到 stdin 关掉。
pub fn serve_stdio() -> ! {
    let token = std::env::var("BAY_SESSION").unwrap_or_default();
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let rpc = Rpc { line };
        if let Some(reply) = answer(&rpc, &token) {
            let _ = writeln!(out, "{reply}");
            let _ = out.flush();
        }
    }
    std::process::exit(0)
}

/// 一条请求 → 一条响应；通知（没有 id）不回答。
fn answer(rpc: &Rpc, token: &str) -> Option<String> {
    let id = rpc.id()?;
    let method = rpc.method();
    let body = match method.as_str() {
        "initialize" => {
            // 版本按客户端报的回落；agent 不认也无所谓，它只看 tools/list。
            let wanted = rpc
                .params()
                .get("protocolVersion")
                .and_then(|value| value.as_str())
                .map(str::to_string)
                .unwrap_or_else(|| "2025-06-18".to_string());
            json!({
                "protocolVersion": wanted,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "bay", "version": env!("CARGO_PKG_VERSION") }
            })
        }
        "ping" => json!({}),
        "tools/list" => tools_json(),
        "tools/call" => {
            let params = rpc.params();
            let tool = params
                .get("name")
                .and_then(|value| value.as_str())
                .unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(Value::Null);
            match forward(token, tool, &args) {
                Ok(reply) => json!({
                    "content": [{ "type": "text", "text": reply_text(&reply) }],
                    "isError": false
                }),
                Err(message) => json!({
                    "content": [{ "type": "text", "text": message }],
                    "isError": true
                }),
            }
        }
        // 新版客户端开场会先问 server/discover（MCP 2026-07-28 扩展）：
        // 回 method not found，它照常回落到 initialize。
        _ => {
            return Some(
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32601, "message": "method not found" }
                })
                .to_string(),
            );
        }
    };
    Some(json!({ "jsonrpc": "2.0", "id": id, "result": body }).to_string())
}

fn reply_text(reply: &Value) -> String {
    if reply.get("ok").and_then(|ok| ok.as_bool()).unwrap_or(false) {
        match reply.get("blocks").and_then(|value| value.as_u64()) {
            Some(count) => format!("已交给 Bay：{count} 段"),
            None => "已交给 Bay".to_string(),
        }
    } else {
        reply
            .get("error")
            .and_then(|value| value.as_str())
            .unwrap_or("调用没有成功")
            .to_string()
    }
}

/// 工具表。`bay_result` 只往"用户正在等的那块面板"里投递数据，所以声明只读。
fn tools_json() -> Value {
    json!({
        "tools": [
            {
                "name": "bay_result",
                "description": "把一份成品交给 Bay 渲染：标题 + 段落。翻译时 text 放译文、alt 放这一段对应的原文。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "面板标签与导出名的主体，翻译时就是文件名" },
                        "path": { "type": "string", "description": "源文件绝对路径；给了就必须是本轮要翻的那个文件" },
                        "kind": { "type": "string", "enum": ["translation", "text"], "description": "成品类型，默认 text" },
                        "lang": { "type": "string", "description": "目标语言标签，翻译时给" },
                        "blocks": {
                            "type": "array",
                            "description": "按段落顺序",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "text": { "type": "string", "description": "主文本：译文或正文" },
                                    "alt": { "type": "string", "description": "对照用的另一份文本（翻译时放原文），没有就省略" }
                                },
                                "required": ["text"]
                            }
                        }
                    },
                    "required": ["title", "blocks"]
                },
                "annotations": {
                    "title": "提交成品",
                    "readOnlyHint": true,
                    "destructiveHint": false,
                    "idempotentHint": false,
                    "openWorldHint": false
                }
            },
            {
                "name": "bay_progress",
                "description": "报这一轮的进度，只更新卡片头上那一行读数，不碰面板。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "done": { "type": "integer", "minimum": 0 },
                        "total": { "type": "integer", "minimum": 1 },
                        "note": { "type": "string" }
                    },
                    "required": ["done", "total"]
                },
                "annotations": { "title": "报进度", "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false }
            }
        ]
    })
}

/// 把一次调用交给 GUI：一行 JSON 出去，一行 JSON 回来。
fn forward(token: &str, tool: &str, args: &Value) -> Result<Value, String> {
    let request = json!({ "session": token, "tool": tool, "args": args }).to_string();
    let mut stream = UnixStream::connect(socket_path())
        .map_err(|err| format!("连不上 Bay（应用还在跑吗）：{err}"))?;
    let _ = stream.set_read_timeout(Some(SOCKET_TIMEOUT));
    writeln!(stream, "{request}").map_err(|err| err.to_string())?;
    let mut line = String::new();
    BufReader::new(stream)
        .read_line(&mut line)
        .map_err(|err| err.to_string())?;
    serde_json::from_str(&line).map_err(|err| format!("Bay 回了一句读不懂的话：{err}"))
}

/* ============================ GUI 侧（听 socket） ============================ */

#[derive(Deserialize)]
struct BridgeCall {
    #[serde(default)]
    session: String,
    #[serde(default)]
    tool: String,
    #[serde(default)]
    args: Value,
}

/// 起监听线程。socket 先删旧的再绑，权限收成 0600。
pub fn listen(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let path = socket_path();
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
            let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
        }
        let _ = std::fs::remove_file(&path);
        let listener = match UnixListener::bind(&path) {
            Ok(listener) => listener,
            Err(err) => {
                eprintln!("bay: MCP 监听失败（{:?}）：{err}", path);
                return;
            }
        };
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
        for incoming in listener.incoming() {
            let Ok(stream) = incoming else { continue };
            let app = app.clone();
            std::thread::spawn(move || serve_bridge(app, stream));
        }
    });
}

fn serve_bridge(app: tauri::AppHandle, stream: UnixStream) {
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(copy) => copy,
        Err(_) => return,
    });
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() {
        return;
    }
    let reply = match serde_json::from_str::<BridgeCall>(&line) {
        Ok(call) => dispatch(&app, call),
        Err(err) => json!({ "ok": false, "error": format!("参数读不懂：{err}") }),
    };
    let mut sink = stream;
    let _ = writeln!(sink, "{reply}");
    let _ = sink.flush();
}

/// 一次调用落到哪：两个工具、一层校验、一条事件。
fn dispatch(app: &tauri::AppHandle, call: BridgeCall) -> Value {
    use tauri::{Emitter, Manager};
    let state = app.state::<McpState>();
    if !state.valid(&call.session) {
        return json!({ "ok": false, "error": "这个会话已经失效" });
    }
    let Some((request_id, expected)) = crate::app::agent::current_turn(app) else {
        return json!({ "ok": false, "error": "这一轮已经结束了" });
    };
    match call.tool.as_str() {
        "bay_result" => match parse_result(&call.args, expected.as_deref()) {
            Ok(payload) => {
                let count = payload.blocks.len();
                let event = SubmissionEvent {
                    request_id,
                    ..payload
                };
                let _ = app.emit_to(WINDOW, "agent:submission", event);
                json!({ "ok": true, "blocks": count })
            }
            Err(message) => json!({ "ok": false, "error": message }),
        },
        "bay_progress" => match parse_progress(&call.args) {
            Ok((done, total, note)) => {
                let _ = app.emit_to(
                    WINDOW,
                    "agent:progress",
                    ProgressEvent {
                        request_id,
                        done,
                        total,
                        note,
                    },
                );
                json!({ "ok": true })
            }
            Err(message) => json!({ "ok": false, "error": message }),
        },
        other => json!({ "ok": false, "error": format!("没有这个工具：{other}") }),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockPayload {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alt: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmissionEvent {
    pub request_id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    pub blocks: Vec<BlockPayload>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent {
    request_id: String,
    done: u64,
    total: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<String>,
}

fn text_of(value: &Value, field: &str) -> Option<String> {
    value
        .get(field)
        .and_then(|item| item.as_str())
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

/// `bay_result` 的参数校验。越界直接拒绝并说清原因，别让一份坏数据进面板。
pub fn parse_result(args: &Value, expected_path: Option<&str>) -> Result<SubmissionEvent, String> {
    let title = text_of(args, "title").ok_or("title 不能为空")?;
    if title.chars().count() > 200 {
        return Err("title 太长了（上限 200 字）".to_string());
    }
    if let (Some(wanted), Some(given)) = (expected_path, text_of(args, "path")) {
        if wanted != given {
            return Err(format!("path 不是这一轮要翻的文件：{given}"));
        }
    }
    let kind = match args
        .get("kind")
        .and_then(|value| value.as_str())
        .unwrap_or("text")
    {
        "translation" => "translation",
        "text" => "text",
        other => return Err(format!("kind 只认 translation / text：{other}")),
    };
    let raw_blocks = args
        .get("blocks")
        .and_then(|value| value.as_array())
        .ok_or("blocks 必须是一个数组")?;
    if raw_blocks.is_empty() {
        return Err("blocks 是空的".to_string());
    }
    if raw_blocks.len() > MAX_BLOCKS {
        return Err(format!(
            "段落太多了（{}，上限 {MAX_BLOCKS}）",
            raw_blocks.len()
        ));
    }
    let mut total = 0usize;
    let mut blocks = Vec::with_capacity(raw_blocks.len());
    for raw in raw_blocks {
        let text = text_of(raw, "text").ok_or("有一段没有 text")?;
        if text.len() > MAX_BLOCK_BYTES {
            return Err("有一段太长了（单段上限 32KB）".to_string());
        }
        total += text.len();
        let alt = text_of(raw, "alt");
        if let Some(alt) = &alt {
            if alt.len() > MAX_BLOCK_BYTES {
                return Err("有一段原文太长了（单段上限 32KB）".to_string());
            }
            total += alt.len();
        }
        blocks.push(BlockPayload { text, alt });
    }
    if total > MAX_TOTAL_BYTES {
        return Err("整份太大了（上限 4MB），分批交".to_string());
    }
    Ok(SubmissionEvent {
        request_id: String::new(),
        title,
        path: text_of(args, "path"),
        kind: kind.to_string(),
        lang: text_of(args, "lang"),
        blocks,
    })
}

fn parse_progress(args: &Value) -> Result<(u64, u64, Option<String>), String> {
    let done = args
        .get("done")
        .and_then(|value| value.as_u64())
        .ok_or("done 必须是整数")?;
    let total = args
        .get("total")
        .and_then(|value| value.as_u64())
        .ok_or("total 必须是整数")?;
    if total == 0 || done > total {
        return Err("进度不成立（0 ≤ done ≤ total，total > 0）".to_string());
    }
    Ok((done, total, text_of(args, "note")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tool_list_declares_both_tools_read_only() {
        let list = tools_json();
        let tools = list
            .get("tools")
            .and_then(|value| value.as_array())
            .unwrap();
        let names: Vec<&str> = tools
            .iter()
            .filter_map(|tool| tool.get("name").and_then(|name| name.as_str()))
            .collect();
        assert_eq!(names, vec!["bay_result", "bay_progress"]);
        for tool in tools {
            let read_only = tool
                .get("annotations")
                .and_then(|annotations| annotations.get("readOnlyHint"))
                .and_then(|flag| flag.as_bool());
            assert_eq!(read_only, Some(true), "自称只读才配得上不弹授权");
        }
    }

    #[test]
    fn result_blocks_are_normalized_and_counted() {
        let args = json!({
            "title": " 报告.pdf ",
            "path": "/demo/报告.pdf",
            "kind": "translation",
            "lang": "简体中文",
            "blocks": [
                { "text": " 甲 ", "alt": " A " },
                { "text": "乙" }
            ]
        });
        let payload = parse_result(&args, Some("/demo/报告.pdf")).unwrap();
        assert_eq!(payload.title, "报告.pdf");
        assert_eq!(payload.kind, "translation");
        assert_eq!(payload.blocks.len(), 2);
        assert_eq!(payload.blocks[0].text, "甲");
        assert_eq!(payload.blocks[0].alt.as_deref(), Some("A"));
        assert_eq!(payload.blocks[1].alt, None);
    }

    #[test]
    fn result_rejects_another_file_and_broken_shapes() {
        let ok = json!({ "title": "t", "path": "/demo/b.pdf", "blocks": [{ "text": "x" }] });
        assert!(parse_result(&ok, Some("/demo/a.pdf")).is_err());
        // 没给 path 就不校验：非翻译类成品没有源文件。
        assert!(parse_result(
            &json!({ "title": "t", "blocks": [{ "text": "x" }] }),
            Some("/demo/a.pdf")
        )
        .is_ok());

        assert!(
            parse_result(&json!({ "title": "  ", "blocks": [{ "text": "x" }] }), None).is_err()
        );
        assert!(parse_result(&json!({ "title": "t" }), None).is_err());
        assert!(parse_result(&json!({ "title": "t", "blocks": [] }), None).is_err());
        assert!(parse_result(&json!({ "title": "t", "blocks": [{ "alt": "a" }] }), None).is_err());
        assert!(parse_result(
            &json!({ "title": "t", "kind": "other", "blocks": [{ "text": "x" }] }),
            None
        )
        .is_err());
    }

    #[test]
    fn progress_is_bounded() {
        assert_eq!(
            parse_progress(&json!({ "done": 3, "total": 24 })).unwrap(),
            (3, 24, None)
        );
        assert!(parse_progress(&json!({ "done": 5, "total": 4 })).is_err());
        assert!(parse_progress(&json!({ "done": 0, "total": 0 })).is_err());
        assert!(parse_progress(&json!({ "done": 1 })).is_err());
    }

    #[test]
    fn stdio_answers_initialize_and_tool_list_and_ignores_notifications() {
        let init = Rpc { line: r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25"}}"#.into() };
        let reply: Value = serde_json::from_str(&answer(&init, "tok").unwrap()).unwrap();
        assert_eq!(reply["result"]["protocolVersion"], "2025-11-25");
        assert_eq!(reply["result"]["serverInfo"]["name"], "bay");

        let list = Rpc {
            line: r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#.into(),
        };
        let reply: Value = serde_json::from_str(&answer(&list, "tok").unwrap()).unwrap();
        assert!(reply["result"]["tools"].as_array().unwrap().len() == 2);

        // 通知没有 id：不回话，否则会打断客户端。
        let note = Rpc {
            line: r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#.into(),
        };
        assert!(answer(&note, "tok").is_none());

        // 不认识的方法（含新版客户端的 server/discover）回 method not found。
        let unknown = Rpc {
            line: r#"{"jsonrpc":"2.0","id":3,"method":"server/discover"}"#.into(),
        };
        let reply: Value = serde_json::from_str(&answer(&unknown, "tok").unwrap()).unwrap();
        assert_eq!(reply["error"]["code"], -32601);
    }
}
