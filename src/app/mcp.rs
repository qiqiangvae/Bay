//! MCP 出口：agent 把译文、把「东西在哪」交给 Bay，界面只负责呈现。
//!
//! 两条腿：
//! 1. **服务器模式**（`Bay --mcp-server`）：这个进程由 agent 按 `session/new` 里的
//!    `mcp_servers` 拉起，说 stdio JSON-RPC；每次 `tools/call` 都经本机 unix socket
//!    转给 GUI，再把结果回给 agent。它不开窗口、不读设置、不落盘。
//! 2. **GUI 侧的监听**：收一行 JSON、校验参数、把译文/定位请求 emit 给前端。
//!
//! 四个工具，按**能力**分：`bay_translation` 交译文（翻译这条链路的呈现面），
//! `bay_point` / `bay_open` 做定位（与能力无关，任何 agent 工作都用得上），
//! `bay_progress` 报任务进度（粒度由 agent 定）。没有关闭、改选中、写文件的工具。

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Mutex;
use std::time::Duration;

/// 本二进制带上这个参数时只跑 MCP 服务器，不开窗口。
pub const SERVER_ARG: &str = "--mcp-server";
const WINDOW: &str = "main";
const MAX_BLOCKS: usize = 2000;
const MAX_BLOCK_BYTES: usize = 32 * 1024;
const MAX_TOTAL_BYTES: usize = 4 * 1024 * 1024;
const MAX_PATHS: usize = 50;
const MAX_NOTE_CHARS: usize = 40;
/// 状态栏空间有限：任务名与副文案都截断，别让一条进度把槽位撑爆。
const MAX_TASK_TITLE: usize = 80;
const MAX_TASK_DETAIL: usize = 200;
const MAX_TASK_ID: usize = 80;
const SOCKET_TIMEOUT: Duration = Duration::from_secs(30);
/// 定位类调用要等界面回话（hit / placed 只有界面知道）。
const REPLY_TIMEOUT: Duration = Duration::from_secs(5);

/// 会话令牌 + 这一轮的译文 + 定位调用的回话通道。
///
/// 令牌不是安全边界（socket 所在目录 0700、只听本机），只用来回答「这条调用属于
/// 现存的哪个会话」：会话重建之后旧令牌就该失效。
#[derive(Default)]
pub struct McpState {
    /// 令牌 → 它属于哪个 agent 进程：同一个 Bay 里可能同时开着好几个 agent。
    tokens: Mutex<HashMap<String, String>>,
    /// 这一轮正在写的那份译文：第一次 `bay_translation` 铸造 id，同轮后续复用。
    /// 按 request_id 分，几个 agent 各写各的不互相顶掉。
    writing: Mutex<HashMap<String, Writing>>,
    /// 定位类调用等着界面回话：call id → 一端。
    waiting: Mutex<HashMap<String, Sender<Value>>>,
    next_id: AtomicU64,
    next_call: AtomicU64,
}

struct Writing {
    /// 哪个 agent 进程写的：清一个进程的令牌时别把别人的那份译文也一起丢了。
    agent: String,
    id: String,
    steps: usize,
}

impl McpState {
    /// 生成一个令牌并记住它。用时间 + pid 拼，够区分，也不必为此引一个随机数库。
    pub fn mint(&self, agent: &str) -> String {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|dur| dur.as_nanos())
            .unwrap_or_default();
        let token = format!("{:x}-{:x}", std::process::id(), stamp);
        self.tokens
            .lock()
            .unwrap()
            .insert(token.clone(), agent.to_string());
        token
    }

    pub fn valid(&self, token: &str) -> bool {
        self.tokens.lock().unwrap().contains_key(token)
    }

    /// 令牌属于哪个进程：MCP 调用要按它去找那一轮。
    pub fn agent_of(&self, token: &str) -> Option<String> {
        self.tokens.lock().unwrap().get(token).cloned()
    }

    /// 连接断了、会话换了、一轮结束：令牌与未写完的那份一起作废。
    /// 给 `agent` 就只清那个进程的，别的进程正写着的那份不动。
    pub fn clear(&self, agent: Option<&str>) {
        match agent {
            Some(agent) => {
                self.tokens
                    .lock()
                    .unwrap()
                    .retain(|_, owner| owner != agent);
                self.writing
                    .lock()
                    .unwrap()
                    .retain(|_, open| open.agent != agent);
            }
            None => {
                self.tokens.lock().unwrap().clear();
                self.writing.lock().unwrap().clear();
            }
        }
    }

    /// 这一轮的提交 id：同一轮复用，换一轮才铸造新的。id 只在进程内有效。
    fn submission(&self, request_id: &str, agent: &str) -> String {
        let mut writing = self.writing.lock().unwrap();
        if let Some(open) = writing.get(request_id) {
            return open.id.clone();
        }
        let seq = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        let id = format!("sub_{seq}");
        writing.insert(
            request_id.to_string(),
            Writing {
                agent: agent.to_string(),
                id: id.clone(),
                steps: 0,
            },
        );
        id
    }

    /// 记下这一批写了几段，回报累计段数——卡片头的读数就是它。
    fn add_steps(&self, request_id: &str, id: &str, count: usize) -> usize {
        let mut writing = self.writing.lock().unwrap();
        if let Some(open) = writing.get_mut(request_id) {
            if open.id == id {
                open.steps += count;
                return open.steps;
            }
        }
        count
    }

    fn open_call(&self) -> (String, Receiver<Value>) {
        let call = format!(
            "call_{}",
            self.next_call.fetch_add(1, Ordering::Relaxed) + 1
        );
        let (tx, rx) = channel();
        self.waiting.lock().unwrap().insert(call.clone(), tx);
        (call, rx)
    }

    /// 界面对定位类调用回话。认不得的 call id 直接丢弃。
    pub fn reply(&self, call_id: &str, payload: Value) -> bool {
        let sender = self.waiting.lock().unwrap().remove(call_id);
        match sender {
            Some(sender) => sender.send(payload).is_ok(),
            None => false,
        }
    }

    fn drop_call(&self, call_id: &str) {
        self.waiting.lock().unwrap().remove(call_id);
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
                    "content": [{ "type": "text", "text": reply_text(tool, &reply) }],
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

/// 回给 agent 的那句话。界面给的句柄（提交 id、`hit`、`placed`）必须原样带上——
/// 模型只看得见这段文字，回执丢了就等于开环：它既不能 `bay_open` 自己的提交，
/// 也不知道这次到底圈中了没有。
fn reply_text(tool: &str, reply: &Value) -> String {
    if !reply.get("ok").and_then(|ok| ok.as_bool()).unwrap_or(false) {
        return reply
            .get("error")
            .and_then(|value| value.as_str())
            .unwrap_or("调用没有成功")
            .to_string();
    }
    if let Some(message) = reply.get("error").and_then(|value| value.as_str()) {
        return message.to_string();
    }
    match tool {
        "bay_translation" => {
            let id = reply.get("id").and_then(|value| value.as_str());
            let steps = reply.get("steps").and_then(|value| value.as_u64());
            match (id, steps) {
                (Some(id), Some(steps)) => format!("已写进面板：累计 {steps} 段 · 提交 {id}"),
                (Some(id), None) => format!("已写进面板 · 提交 {id}"),
                (None, Some(steps)) => format!("已写进面板：累计 {steps} 段"),
                (None, None) => "已交给 Bay".to_string(),
            }
        }
        "bay_point" => match reply.get("hit").and_then(|value| value.as_u64()) {
            Some(0) => "hit 0：那个目录这会儿没开着，先用 bay_open 打开它再指".to_string(),
            Some(hit) => format!("hit {hit}"),
            None => "已交给 Bay".to_string(),
        },
        "bay_open" => match reply.get("placed").and_then(|value| value.as_str()) {
            Some(placed) => match reply.get("created").and_then(|value| value.as_bool()) {
                Some(true) => format!("已打开（placed: {placed}，新开一块）"),
                _ => format!("已经开着（placed: {placed}）"),
            },
            None => "已交给 Bay".to_string(),
        },
        "bay_progress" => "已更新状态栏进度".to_string(),
        _ => "已交给 Bay".to_string(),
    }
}

/// 工具表：按能力分。`bay_translation` 是翻译这条链路的呈现面；
/// `bay_point` / `bay_open` 是定位，与能力无关，所以被共用。
fn tools_json() -> Value {
    json!({
        "tools": [
            {
                "name": "bay_translation",
                "description": "把译文的下一批段落写进 Bay 的翻译结果面板。可以一次交完，也可以边译边交；同一轮里的多次调用合成同一份译文。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "blocks": {
                            "type": "array",
                            "description": "按段落顺序；dst 是这段的译文，src 是它对应的原文（可选，缺了就没有原文对照）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "dst": { "type": "string", "description": "这段的译文" },
                                    "src": { "type": "string", "description": "这段的原文，用来做对照视图" }
                                },
                                "required": ["dst"]
                            }
                        },
                        "total": { "type": "integer", "minimum": 1, "description": "这一轮总段数，第一批给一次；给了卡片头才读得出第 N/M" },
                        "title": { "type": "string", "description": "面板标签与导出名的主体；给了 path 就从文件名推" },
                        "path": { "type": "string", "description": "源文件绝对路径；只有这一轮没有文件上下文时才需要给" },
                        "lang": { "type": "string", "description": "目标语言标签；有它导出名才带语言后缀" }
                    },
                    "required": ["blocks"]
                },
                "annotations": {
                    "title": "提交译文",
                    "readOnlyHint": true,
                    "destructiveHint": false,
                    "idempotentHint": false,
                    "openWorldHint": false
                }
            },
            {
                "name": "bay_point",
                "description": "在文件列表里把指定的几个文件圈出来给用户看（描边，不改变选中）。用于「刚生成的那个」「我要动的这几个，你看一眼」。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "paths": {
                            "type": "array",
                            "description": "绝对路径，1–50 条；每一项都必须是磁盘上真实存在的文件或目录",
                            "items": { "type": "string" }
                        },
                        "note": { "type": "string", "description": "一句话理由，跟圈一起出现、一起消失" }
                    },
                    "required": ["paths"]
                },
                "annotations": { "title": "指给用户看", "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false }
            },
            {
                "name": "bay_open",
                "description": "把一块面板开到用户眼前：某个目录的目录页，或 bay_translation 回执里那个提交的译文面板。已经开着就什么都不做，也不打开文件（那由用户双击）。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "target": { "type": "string", "description": "目录绝对路径，或提交 id（sub_...）" },
                        "place": { "type": "string", "enum": ["here", "beside"], "description": "放哪：当前分组 / 旁边新开一组" }
                    },
                    "required": ["target"]
                },
                "annotations": { "title": "打开面板", "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false }
            },
            {
                "name": "bay_progress",
                "description": "在 Bay 的状态栏登记一个进行中的任务，或更新 / 结束它。粒度由你自己定：同一个 id 连着报就是一条；不给 id 就是这一轮一条。用户切到别的页面时，状态栏是唯一还能看见你在干活的地方。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "id": { "type": "string", "description": "任务标识；同一任务后续调用复用它，缺省用这一轮（即一轮一条）" },
                        "title": { "type": "string", "description": "任务名，一句话" },
                        "detail": { "type": "string", "description": "副文案：当前步骤、路径或计数" },
                        "done": { "type": "number", "minimum": 0, "description": "已完成量" },
                        "total": { "type": "number", "minimum": 0, "description": "总量；不给或 0 就画不定式条" },
                        "state": { "type": "string", "enum": ["running", "done"], "description": "默认 running；done 把它从状态栏移除" }
                    },
                    "required": ["title"]
                },
                "annotations": { "title": "上报任务进度", "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false }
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

/// 数据目录建成 / 收成 0700。这个目录是 MCP 唯一的信任边界，所以：
/// 先按 0700 建（`DirBuilder` 的 mode 在 `mkdir` 那一刻生效，不存在「先 0755 再 chmod」的窗口），
/// 已存在时再显式 chmod 一次——旧版本建出来的可能是 0755。
fn ensure_private_dir(dir: &std::path::Path) -> bool {
    use std::os::unix::fs::DirBuilderExt;
    if !dir.exists() {
        let created = std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir);
        if created.is_err() {
            return false;
        }
    }
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)).is_ok()
}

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
            if !ensure_private_dir(dir) {
                crate::core::log::error(
                    "mcp.listen",
                    "数据目录收不成 0700，MCP 不监听",
                    &[("path", &crate::core::log::redact_path(&dir.to_string_lossy()))],
                );
                return;
            }
        }
        let _ = std::fs::remove_file(&path);
        let listener = match UnixListener::bind(&path) {
            Ok(listener) => listener,
            Err(err) => {
                crate::core::log::error(
                    "mcp.listen",
                    "MCP 监听失败",
                    &[("path", &crate::core::log::redact_path(&path.to_string_lossy())), ("err", &err.to_string())],
                );
                return;
            }
        };
        // socket 自己的权限：bind 用的是当前 umask，这里补一次 0600。
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
        crate::core::log::info("mcp.listen", "MCP 已监听", &[]);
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
        Ok(call) => {
            let tool = call.tool.clone();
            let result = dispatch(&app, call);
            let ok = result
                .get("ok")
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false);
            crate::core::log::info(
                "mcp.bridge",
                "工具调用",
                &[("tool", &tool), ("ok", if ok { "1" } else { "0" })],
            );
            result
        }
        Err(err) => {
            crate::core::log::warn("mcp.tool", "调用参数读不懂", &[("err", &err.to_string())]);
            json!({ "ok": false, "error": format!("参数读不懂：{err}") })
        }
    };
    let mut sink = stream;
    let _ = writeln!(sink, "{reply}");
    let _ = sink.flush();
}

/// 一次调用落到哪：翻译进面板、定位问界面、其余拒绝。
fn dispatch(app: &tauri::AppHandle, call: BridgeCall) -> Value {
    use tauri::{Emitter, Manager};
    let state = app.state::<McpState>();
    if !state.valid(&call.session) {
        return json!({ "ok": false, "error": "这个会话已经失效" });
    }
    // 令牌认得出是哪个 agent 发来的：同一时刻可能有好几个进程各跑自己那一轮。
    let Some(agent) = state.agent_of(&call.session) else {
        return json!({ "ok": false, "error": "这个会话已经失效" });
    };
    let Some((request_id, expected)) = crate::app::agent::current_turn(app, &agent) else {
        return json!({ "ok": false, "error": "这一轮已经结束了" });
    };
    match call.tool.as_str() {
        "bay_translation" => match parse_translation(&call.args, expected.as_deref()) {
            Ok(chunk) => {
                let id = state.submission(&request_id, &agent);
                let steps = state.add_steps(&request_id, &id, chunk.blocks.len());
                let event = TranslationEvent {
                    request_id,
                    id: id.clone(),
                    steps,
                    title: chunk.title,
                    path: chunk.path,
                    lang: chunk.lang,
                    total: chunk.total,
                    blocks: chunk.blocks,
                };
                let _ = app.emit_to(WINDOW, "agent:translation", event);
                json!({ "ok": true, "id": id, "steps": steps })
            }
            Err(message) => json!({ "ok": false, "error": message }),
        },
        "bay_point" => match parse_point(&call.args) {
            Ok((paths, note)) => ask(
                app,
                &state,
                "agent:point",
                json!({ "paths": paths, "note": note }),
            ),
            Err(message) => json!({ "ok": false, "error": message }),
        },
        "bay_open" => match parse_open(&call.args) {
            Ok((target, place)) => ask(
                app,
                &state,
                "agent:open",
                json!({ "target": target, "place": place }),
            ),
            Err(message) => json!({ "ok": false, "error": message }),
        },
        "bay_progress" => match parse_progress(&call.args) {
            Ok(progress) => {
                // 没给 id 就是这一轮一条：同一轮的后续调用原地更新。
                let task_id = progress.id.unwrap_or_else(|| request_id.clone());
                let event = TaskEvent {
                    request_id,
                    task_id,
                    title: progress.title,
                    detail: progress.detail,
                    done: progress.done,
                    total: progress.total,
                    state: progress.state,
                };
                let _ = app.emit_to(WINDOW, "agent:task", event);
                json!({ "ok": true })
            }
            Err(message) => json!({ "ok": false, "error": message }),
        },
        other => json!({ "ok": false, "error": format!("没有这个工具：{other}") }),
    }
}

/// 定位类调用：带上 call id 发一条事件，等界面把 `hit` / `placed` 回过来。
///
/// 这是「靠回执自我纠错」的前提——界面不回话就等于开环，agent 永远不知道指中没有。
fn ask(app: &tauri::AppHandle, state: &McpState, event: &str, payload: Value) -> Value {
    use tauri::Emitter;
    let (call_id, replies) = state.open_call();
    let mut body = payload;
    body["callId"] = Value::String(call_id.clone());
    let _ = app.emit_to(WINDOW, event, body);
    match replies.recv_timeout(REPLY_TIMEOUT) {
        Ok(reply) => reply,
        Err(_) => {
            state.drop_call(&call_id);
            json!({ "ok": false, "error": "界面没有回应（可能正在忙别的）" })
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockPayload {
    pub dst: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub src: Option<String>,
}

/// 一批译文：一次 `bay_translation` 调用。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationChunk {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    pub blocks: Vec<BlockPayload>,
}

/// 发给前端的那一批：加上这一轮的请求、提交 id 与累计段数。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationEvent {
    pub request_id: String,
    pub id: String,
    pub steps: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    pub blocks: Vec<BlockPayload>,
}

/// 一条任务进度：`bay_progress` 的入参。粒度归 agent——同一个 id 连着报就是一条，
/// 缺省 id 就是「一轮一条」。
#[derive(Debug, Clone)]
pub struct ProgressArgs {
    pub id: Option<String>,
    pub title: String,
    pub detail: Option<String>,
    pub done: f64,
    pub total: f64,
    /// "running" | "done"
    pub state: String,
}

/// 交给界面的进度事件。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskEvent {
    pub request_id: String,
    pub task_id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    pub done: f64,
    pub total: f64,
    pub state: String,
}

fn text_of(value: &Value, field: &str) -> Option<String> {
    value
        .get(field)
        .and_then(|item| item.as_str())
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

/// `bay_progress` 的参数校验。进度只是展示，坏数字直接拒绝，别画出一根倒着走的条。
pub fn parse_progress(args: &Value) -> Result<ProgressArgs, String> {
    let title = text_of(args, "title").ok_or("title 不能为空")?;
    if title.chars().count() > MAX_TASK_TITLE {
        return Err(format!("title 太长（上限 {MAX_TASK_TITLE} 字）"));
    }
    let id = text_of(args, "id").map(|id| id.chars().take(MAX_TASK_ID).collect());
    let detail = text_of(args, "detail").map(|text| text.chars().take(MAX_TASK_DETAIL).collect());
    let mut done = args.get("done").and_then(Value::as_f64).unwrap_or(0.0);
    let total = args.get("total").and_then(Value::as_f64).unwrap_or(0.0);
    if !done.is_finite() || done < 0.0 {
        return Err("done 不能是负数".to_string());
    }
    if !total.is_finite() || total < 0.0 {
        return Err("total 不能是负数".to_string());
    }
    if total > 0.0 && done > total {
        done = total;
    }
    let state = match args.get("state").and_then(Value::as_str) {
        Some("done") => "done",
        Some("running") | None => "running",
        Some(other) => return Err(format!("state 只有 running / done：{other}")),
    };
    Ok(ProgressArgs {
        id,
        title,
        detail,
        done,
        total,
        state: state.to_string(),
    })
}

/// `bay_translation` 的参数校验。越界直接拒绝并说清原因，别让坏数据进面板。
pub fn parse_translation(
    args: &Value,
    expected_path: Option<&str>,
) -> Result<TranslationChunk, String> {
    if let (Some(wanted), Some(given)) = (expected_path, text_of(args, "path")) {
        if wanted != given {
            return Err(format!("path 不是这一轮要翻的文件：{given}"));
        }
    }
    let total = match args.get("total").and_then(|value| value.as_u64()) {
        Some(total) if total > 0 => Some(total),
        Some(_) => return Err("total 要大于 0".to_string()),
        None => None,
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
    let mut written = 0usize;
    let mut blocks = Vec::with_capacity(raw_blocks.len());
    for raw in raw_blocks {
        let dst = text_of(raw, "dst").ok_or("有一段没有 dst（译文）")?;
        if dst.len() > MAX_BLOCK_BYTES {
            return Err("有一段太长了（单段上限 32KB）".to_string());
        }
        written += dst.len();
        let src = text_of(raw, "src");
        if let Some(src) = &src {
            if src.len() > MAX_BLOCK_BYTES {
                return Err("有一段原文太长了（单段上限 32KB）".to_string());
            }
            written += src.len();
        }
        blocks.push(BlockPayload { dst, src });
    }
    if written > MAX_TOTAL_BYTES {
        return Err("整份太大了（上限 4MB），分批交".to_string());
    }
    Ok(TranslationChunk {
        title: text_of(args, "title"),
        path: text_of(args, "path"),
        lang: text_of(args, "lang"),
        total,
        blocks,
    })
}

fn parse_point(args: &Value) -> Result<(Vec<String>, Option<String>), String> {
    let raw = args
        .get("paths")
        .and_then(|value| value.as_array())
        .ok_or("paths 必须是一个数组")?;
    if raw.is_empty() {
        return Err("paths 是空的".to_string());
    }
    if raw.len() > MAX_PATHS {
        return Err(format!("路径太多了（{}，上限 {MAX_PATHS}）", raw.len()));
    }
    let mut paths = Vec::with_capacity(raw.len());
    for item in raw {
        let path = item
            .as_str()
            .map(str::trim)
            .filter(|path| !path.is_empty())
            .ok_or("paths 里有一项不是路径")?;
        if !std::path::Path::new(path).exists() {
            return Err(format!("这个路径不存在：{path}"));
        }
        paths.push(path.to_string());
    }
    let note = text_of(args, "note");
    if let Some(note) = &note {
        if note.chars().count() > MAX_NOTE_CHARS {
            return Err(format!("note 太长了（上限 {MAX_NOTE_CHARS} 字）"));
        }
    }
    Ok((paths, note))
}

fn parse_open(args: &Value) -> Result<(String, String), String> {
    let target = text_of(args, "target").ok_or("target 不能为空")?;
    // 只认两样：绝对路径（目录页）或本进程的提交 id（`sub_12`）。校验放在入口这一层，
    // 界面那边拿到的是确定形态的东西，不必再猜。
    if !target.starts_with('/') && !is_submission_id(&target) {
        return Err(format!("target 只认绝对路径或提交 id（sub_…）：{target}"));
    }
    let place = match args
        .get("place")
        .and_then(|value| value.as_str())
        .unwrap_or("here")
    {
        "here" => "here",
        "beside" => "beside",
        other => return Err(format!("place 只认 here / beside：{other}")),
    };
    Ok((target, place.to_string()))
}

/// `sub_` + 一串数字：`McpState::submission` 铸造的 id 形状。
fn is_submission_id(target: &str) -> bool {
    target
        .strip_prefix("sub_")
        .is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_target_accepts_only_paths_and_submission_ids() {
        assert!(parse_open(&json!({ "target": "/Users/a" })).is_ok());
        assert!(parse_open(&json!({ "target": "sub_12" })).is_ok());
        assert!(parse_open(&json!({ "target": "sub_" })).is_err());
        assert!(parse_open(&json!({ "target": "sub_1x" })).is_err());
        assert!(parse_open(&json!({ "target": "relative/dir" })).is_err());
        assert!(parse_open(&json!({ "target": "--help" })).is_err());
    }

    #[test]
    fn tool_list_declares_four_tools_read_only() {
        let list = tools_json();
        let tools = list
            .get("tools")
            .and_then(|value| value.as_array())
            .unwrap();
        let names: Vec<&str> = tools
            .iter()
            .filter_map(|tool| tool.get("name").and_then(|name| name.as_str()))
            .collect();
        assert_eq!(
            names,
            vec!["bay_translation", "bay_point", "bay_open", "bay_progress"],
            "工具按能力分：翻译一个，定位两个，进度一个"
        );
        for tool in tools {
            let read_only = tool
                .get("annotations")
                .and_then(|annotations| annotations.get("readOnlyHint"))
                .and_then(|flag| flag.as_bool());
            assert_eq!(read_only, Some(true), "自称只读才配得上不弹授权");
        }
    }

    #[test]
    fn progress_arguments_are_clamped_and_state_checked() {
        let progress = parse_progress(&json!({
            "id": "scan",
            "title": " 扫描仓库 ",
            "detail": " 已读 120 个文件 ",
            "done": 130,
            "total": 120
        }))
        .unwrap();
        assert_eq!(progress.id.as_deref(), Some("scan"));
        assert_eq!(progress.title, "扫描仓库");
        assert_eq!(progress.detail.as_deref(), Some("已读 120 个文件"));
        assert_eq!(progress.done, 120.0, "done 不该超过 total");
        assert_eq!(progress.total, 120.0);
        assert_eq!(progress.state, "running");

        // 没给 id / state：一轮一条、默认进行中。
        let plain = parse_progress(&json!({ "title": "整理" })).unwrap();
        assert_eq!(plain.id, None);
        assert_eq!(plain.state, "running");

        let finished = parse_progress(&json!({ "title": "整理", "state": "done" })).unwrap();
        assert_eq!(finished.state, "done");

        assert!(parse_progress(&json!({ "title": "  " })).is_err());
        assert!(parse_progress(&json!({ "title": "x", "done": -1 })).is_err());
        assert!(parse_progress(&json!({ "title": "x", "total": -1 })).is_err());
        assert!(parse_progress(&json!({ "title": "x", "state": "paused" })).is_err());
    }

    #[test]
    fn translation_blocks_are_normalized_and_counted() {
        let args = json!({
            "title": " 报告.pdf ",
            "path": "/demo/报告.pdf",
            "lang": "简体中文",
            "total": 24,
            "blocks": [
                { "dst": " 甲 ", "src": " A " },
                { "dst": "乙" }
            ]
        });
        let chunk = parse_translation(&args, Some("/demo/报告.pdf")).unwrap();
        assert_eq!(chunk.title.as_deref(), Some("报告.pdf"));
        assert_eq!(chunk.total, Some(24));
        assert_eq!(chunk.blocks.len(), 2);
        assert_eq!(chunk.blocks[0].dst, "甲");
        assert_eq!(chunk.blocks[0].src.as_deref(), Some("A"));
        assert_eq!(chunk.blocks[1].src, None);
    }

    #[test]
    fn translation_rejects_another_file_and_broken_shapes() {
        let ok = json!({ "path": "/demo/b.pdf", "blocks": [{ "dst": "x" }] });
        assert!(parse_translation(&ok, Some("/demo/a.pdf")).is_err());
        // 没给 path 就不校验：对话里发起的翻译没有固定入口那条路径。
        assert!(
            parse_translation(&json!({ "blocks": [{ "dst": "x" }] }), Some("/demo/a.pdf")).is_ok()
        );
        assert!(parse_translation(&json!({ "blocks": [] }), None).is_err());
        assert!(parse_translation(&json!({ "blocks": [{ "src": "a" }] }), None).is_err());
        assert!(
            parse_translation(&json!({ "blocks": [{ "dst": "x" }], "total": 0 }), None).is_err()
        );
    }

    #[test]
    fn point_and_show_reject_what_they_cannot_address() {
        assert!(parse_point(&json!({ "paths": [] })).is_err());
        assert!(parse_point(&json!({ "paths": ["/definitely/not/here"] })).is_err());
        assert!(parse_point(&json!({ "paths": "/tmp" })).is_err());
        assert!(parse_point(&json!({ "paths": ["/tmp"], "note": "好".repeat(41) })).is_err());
        assert!(parse_point(&json!({ "paths": ["/tmp"] })).is_ok());

        assert!(parse_open(&json!({})).is_err());
        assert!(parse_open(&json!({ "target": "/tmp", "place": "middle" })).is_err());
        // schema 里只有 here / beside：布局没有标签层，`tab` 也得拒。
        assert!(parse_open(&json!({ "target": "/tmp", "place": "tab" })).is_err());
        assert_eq!(
            parse_open(&json!({ "target": "/tmp" })).unwrap(),
            ("/tmp".to_string(), "here".to_string())
        );
        assert_eq!(
            parse_open(&json!({ "target": "sub_3", "place": "beside" })).unwrap(),
            ("sub_3".to_string(), "beside".to_string())
        );
    }

    #[test]
    fn one_turn_one_submission_and_steps_accumulate() {
        let state = McpState::default();
        let first = state.submission("req_1", "a");
        assert_eq!(
            first,
            state.submission("req_1", "a"),
            "同一轮复用同一份"
        );
        assert_eq!(state.add_steps("req_1", &first, 12), 12);
        assert_eq!(state.add_steps("req_1", &first, 12), 24);

        let second = state.submission("req_2", "a");
        assert_ne!(first, second, "换一轮就是新的一份");
        assert_eq!(state.add_steps("req_2", &second, 3), 3);

        state.clear(None);
        assert_ne!(
            state.submission("req_3", "a"),
            second,
            "清掉之后不再复用旧 id"
        );
    }


    #[test]
    fn clearing_one_agent_keeps_the_others_tokens_and_writings() {
        let state = McpState::default();
        let mine = state.mint("claude");
        let other = state.mint("codex");
        let my_submission = state.submission("req_1", "claude");
        let other_submission = state.submission("req_2", "codex");

        state.clear(Some("claude"));

        assert!(!state.valid(&mine), "自己那条命令的令牌该作废");
        assert!(state.valid(&other), "别的 agent 正跑着，令牌不能被牵连");
        assert_ne!(
            state.submission("req_1", "claude"),
            my_submission,
            "清掉之后这一轮重新铸造"
        );
        assert_eq!(
            state.submission("req_2", "codex"),
            other_submission,
            "另一个进程的那一轮照旧"
        );
    }

    #[test]
    fn tokens_remember_which_agent_minted_them() {
        let state = McpState::default();
        let token = state.mint("claude");
        assert_eq!(state.agent_of(&token).as_deref(), Some("claude"));
        assert_eq!(state.agent_of("nope"), None);
    }

    #[test]
    fn replies_are_matched_by_call_id() {
        let state = McpState::default();
        let (call, replies) = state.open_call();
        assert!(state.reply(&call, json!({ "ok": true, "hit": 2 })));
        let payload = replies.recv().unwrap();
        assert_eq!(payload["hit"], 2);
        assert!(
            !state.reply(&call, json!({ "ok": true })),
            "一条回话只能兑现一次"
        );
    }

    #[test]
    fn receipts_carry_the_handles_the_agent_needs() {
        assert_eq!(
            reply_text(
                "bay_translation",
                &json!({ "ok": true, "id": "sub_2", "steps": 12 })
            ),
            "已写进面板：累计 12 段 · 提交 sub_2"
        );
        assert_eq!(
            reply_text("bay_point", &json!({ "ok": true, "hit": 2 })),
            "hit 2"
        );
        // 0 不报错，但要给出下一步怎么办。
        assert!(reply_text("bay_point", &json!({ "ok": true, "hit": 0 })).contains("bay_open"));
        assert_eq!(
            reply_text(
                "bay_open",
                &json!({ "ok": true, "placed": "beside", "created": true })
            ),
            "已打开（placed: beside，新开一块）"
        );
        assert_eq!(
            reply_text(
                "bay_open",
                &json!({ "ok": true, "placed": "here", "created": false })
            ),
            "已经开着（placed: here）"
        );
        assert_eq!(
            reply_text(
                "bay_open",
                &json!({ "ok": false, "error": "找不到这份译文" })
            ),
            "找不到这份译文"
        );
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
        assert!(reply["result"]["tools"].as_array().unwrap().len() == 4);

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
