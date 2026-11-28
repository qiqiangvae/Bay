use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::schema::{
    CancelNotification, ContentBlock, InitializeRequest, NewSessionRequest, PromptRequest,
    SessionConfigKind, SessionConfigOption, SessionConfigOptionCategory, SessionId,
    SessionNotification, SessionUpdate, SetSessionConfigOptionRequest, StopReason, TextContent,
};
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::{
    on_receive_notification, AcpAgent, AcpAgentConfig, Agent, Client, LineDirection,
};
use serde::Serialize;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;

const WINDOW: &str = "main";
/// 探测用的 login+interactive shell 可能卡在用户自己的 rc 文件里，超时就放弃。
const PATH_PROBE_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStatus {
    pub configured: bool,
    pub connected: bool,
    pub name: String,
    pub command: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusPayload {
    connected: bool,
    name: String,
    message: String,
}

/// 会话配置项里的一个可选值。分组只用来把菜单分节，不给前端另立结构。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigValue {
    value: String,
    name: String,
    group: String,
}

/// 会话配置项：模型、推理强度这些都走它。`kind` 只有 select / boolean 两种。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigOption {
    id: String,
    name: String,
    /// 语义分类：model / thought_level / mode / 其他。前端据此决定摆哪个位置。
    category: String,
    kind: &'static str,
    current: String,
    options: Vec<ConfigValue>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdatePayload {
    request_id: String,
    kind: &'static str,
    text: String,
    stop_reason: String,
}

pub struct AgentState {
    inner: Mutex<Inner>,
}

impl Default for AgentState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Inner::default()),
        }
    }
}

#[derive(Default)]
struct Inner {
    command: String,
    name: String,
    connected: bool,
    /// 连接代号：上一代连接退出时的收尾不能清掉、也不能再影响新一代的状态。
    generation: u64,
    session: Option<SessionId>,
    connection: Option<ConnectionTo<Agent>>,
    /// 正在跑的一轮的 requestId；有值就是「这一轮还没结束」。
    turn: Option<String>,
    /// 连接任务：SDK 在任务里持有子进程，abort 任务即杀进程组。
    task: Option<JoinHandle<()>>,
    /// 从用户 shell 里探测到的 PATH；只探一次，换命令也复用。
    path: Option<String>,
    /// agent 在 session/new 里报上来的配置项（模型 / 推理强度…）；换 agent 就清空。
    config: Vec<ConfigOption>,
}

#[tauri::command]
pub fn agent_status(state: State<'_, AgentState>) -> AgentStatus {
    let inner = state.inner.lock().unwrap();
    AgentStatus {
        configured: !inner.command.is_empty(),
        connected: inner.connected,
        name: inner.name.clone(),
        command: inner.command.clone(),
    }
}

#[tauri::command]
pub async fn agent_start(
    app: AppHandle,
    state: State<'_, AgentState>,
    command: String,
) -> Result<(), String> {
    let command = command.trim().to_string();
    if command.is_empty() {
        return Err("启动命令不能为空".to_string());
    }
    kill(&state).await;

    let generation = {
        let mut inner = state.inner.lock().unwrap();
        inner.command = command.clone();
        inner.generation += 1;
        inner.generation
    };

    // 探测要跑一次用户 shell，可能卡几秒，放阻塞池里；结果只用于给子进程设 PATH。
    let cached = { state.inner.lock().unwrap().path.clone() };
    let path = match cached {
        Some(path) => path,
        None => {
            let probed = tauri::async_runtime::spawn_blocking(probe_path)
                .await
                .ok()
                .flatten();
            let path = probed.unwrap_or_else(fallback_path);
            state.inner.lock().unwrap().path = Some(path.clone());
            path
        }
    };

    let (startup_tx, mut startup_rx) = mpsc::unbounded_channel::<Result<(), String>>();
    let announced = Arc::new(AtomicBool::new(false));

    let task_app = app.clone();
    let notify_app = task_app.clone();
    let connect_app = task_app.clone();
    let startup_announced = Arc::clone(&announced);
    let connect_announced = Arc::clone(&announced);
    let connect_tx = startup_tx.clone();

    // sh -c 让用户能写带管道、环境变量、子命令的启动命令；PATH 用探测来的那份，
    // 否则从 DMG / 访达 启动时 homebrew、fnm、nvm 这些目录都不在继承的 PATH 里。
    let agent = AcpAgent::new(
        AcpAgentConfig::new("sh")
            .arg("-c")
            .arg(&command)
            .env("PATH", path),
    )
    .with_debug(|line, direction| {
        if direction == LineDirection::Stderr {
            eprintln!("[agent] {line}");
        }
    });

    let task = tauri::async_runtime::spawn(async move {
        let result = Client
            .v1()
            .name("Bay")
            .on_receive_notification(
                async move |notification: SessionNotification, _cx: ConnectionTo<Agent>| {
                    forward_update(&notify_app, notification);
                    Ok(())
                },
                on_receive_notification!(),
            )
            .connect_with(agent, async move |cx: ConnectionTo<Agent>| {
                let initialized = match cx
                    .send_request(InitializeRequest::new(ProtocolVersion::V1))
                    .block_task()
                    .await
                {
                    Ok(response) => response,
                    Err(err) => {
                        connect_announced.store(true, Ordering::Release);
                        let _ = connect_tx.send(Err(err.to_string()));
                        return Err(err);
                    }
                };
                // 有 title 就用 title：那是人读的名字（Codex / Claude Agent），name 是包名。
                let name = initialized
                    .agent_info
                    .map(|info| info.title.unwrap_or(info.name))
                    .unwrap_or_default();
                if !publish_connected(&connect_app, generation, &name, &cx) {
                    return Ok(());
                }
                connect_announced.store(true, Ordering::Release);
                let _ = connect_tx.send(Ok(()));
                // 顺手把会话建起来：模型 / 推理强度这些配置项是 session/new 带回来的，
                // 不建会话的话用户得先发一条消息才看得见它们。
                // 建不起来（例如还要登录）不算连接失败——第一条 prompt 会照常把错误报出来。
                if let Ok((session, config)) = create_session(&cx).await {
                    if begin_idle_session(&connect_app, generation, &session) {
                        emit_config(&connect_app, generation, &config);
                    }
                }
                cx.incoming_closed().await;
                Ok(())
            })
            .await;

        if !startup_announced.load(Ordering::Acquire) {
            let message = match &result {
                Ok(()) => "agent 启动失败".to_string(),
                Err(err) => err.to_string(),
            };
            let _ = startup_tx.send(Err(message));
        }
        finish(&task_app, generation, result);
    });
    // 两次 start 交叠时，后一代的代号才是有效的那份；过期任务直接 abort，别留一个停不掉的进程。
    let mut task = Some(task);
    {
        let mut inner = state.inner.lock().unwrap();
        if inner.generation == generation {
            inner.task = task.take();
        }
    }
    if let Some(task) = task {
        task.abort();
    }

    match startup_rx.recv().await {
        Some(Ok(())) => Ok(()),
        Some(Err(message)) => Err(message),
        None => Err("agent 启动失败".to_string()),
    }
}

#[tauri::command]
pub async fn agent_stop(app: AppHandle, state: State<'_, AgentState>) -> Result<(), String> {
    kill(&state).await;
    emit_status(&app, false, String::new(), String::new());
    Ok(())
}

#[tauri::command]
pub fn agent_prompt(
    app: AppHandle,
    state: State<'_, AgentState>,
    request_id: String,
    text: String,
) -> Result<(), String> {
    let (connection, session, generation) = {
        let mut inner = state.inner.lock().unwrap();
        if inner.turn.is_some() {
            return Err("上一轮还没结束".to_string());
        }
        if !inner.connected {
            return Err("agent 未启动".to_string());
        }
        let Some(connection) = inner.connection.clone() else {
            return Err("agent 未启动".to_string());
        };
        inner.turn = Some(request_id.clone());
        (connection, inner.session.clone(), inner.generation)
    };

    tauri::async_runtime::spawn(async move {
        let session = match session {
            Some(session) => session,
            None => match create_session(&connection).await {
                Ok((session, config)) => {
                    if !begin_session(&app, generation, &request_id, &session) {
                        return;
                    }
                    emit_config(&app, generation, &config);
                    session
                }
                Err(message) => {
                    finish_round(&app, generation, &request_id, Outcome::Error(message));
                    return;
                }
            },
        };
        let request = PromptRequest::new(session, vec![ContentBlock::Text(TextContent::new(text))]);
        let outcome = match connection.send_request(request).block_task().await {
            Ok(response) => Outcome::Done(stop_reason_text(response.stop_reason)),
            Err(err) => Outcome::Error(err.to_string()),
        };
        finish_round(&app, generation, &request_id, outcome);
    });
    Ok(())
}

#[tauri::command]
pub fn agent_cancel(state: State<'_, AgentState>, request_id: String) -> Result<(), String> {
    let (connection, session) = {
        let inner = state.inner.lock().unwrap();
        if inner.turn.as_deref() != Some(request_id.as_str()) {
            return Ok(());
        }
        (inner.connection.clone(), inner.session.clone())
    };
    let (Some(connection), Some(session)) = (connection, session) else {
        return Ok(());
    };
    connection
        .send_notification(CancelNotification::new(session))
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn agent_config(state: State<'_, AgentState>) -> Vec<ConfigOption> {
    state.inner.lock().unwrap().config.clone()
}

/// 改一项会话配置（模型 / 推理强度）。值按项的类型转：boolean 项收 "true" / "false"。
#[tauri::command]
pub async fn agent_config_set(
    app: AppHandle,
    state: State<'_, AgentState>,
    config_id: String,
    value: String,
) -> Result<(), String> {
    let (connection, session, generation, boolean) = {
        let inner = state.inner.lock().unwrap();
        if !inner.connected {
            return Err("agent 未启动".to_string());
        }
        let Some(connection) = inner.connection.clone() else {
            return Err("agent 未启动".to_string());
        };
        let Some(session) = inner.session.clone() else {
            return Err("会话还没建立：先发一条消息".to_string());
        };
        let boolean = inner
            .config
            .iter()
            .any(|option| option.id == config_id && option.kind == "boolean");
        (connection, session, inner.generation, boolean)
    };
    let request = if boolean {
        SetSessionConfigOptionRequest::new(session, config_id, value == "true")
    } else {
        SetSessionConfigOptionRequest::new(session, config_id, value.as_str())
    };
    let response = connection
        .send_request(request)
        .block_task()
        .await
        .map_err(|err| err.to_string())?;
    emit_config(&app, generation, &config_wire(&response.config_options));
    Ok(())
}

/// 关窗 / 退出时同步收尸：只 abort 的话，任务来不及被丢弃，Drop 里的进程组 SIGKILL 就不会执行。
pub fn shutdown(app: &AppHandle) {
    let handle = {
        let state = app.state::<AgentState>();
        let mut inner = state.inner.lock().unwrap();
        inner.connected = false;
        inner.name.clear();
        inner.session = None;
        inner.connection = None;
        inner.turn = None;
        inner.config.clear();
        inner.task.take()
    };
    if let Some(handle) = handle {
        handle.abort();
        let _ = tauri::async_runtime::block_on(handle);
    }
}

async fn kill(state: &AgentState) {
    let handle = {
        let mut inner = state.inner.lock().unwrap();
        inner.connected = false;
        inner.name.clear();
        inner.session = None;
        inner.connection = None;
        inner.turn = None;
        inner.config.clear();
        inner.task.take()
    };
    if let Some(handle) = handle {
        handle.abort();
        let _ = handle.await;
    }
}

/// 从用户自己的 shell 里求值一次 PATH。agent 进程本身不能跑 login/interactive shell：
/// 交互式 shell 会往 stdout 打 banner 和提示符，把 ACP 的 JSON-RPC 线路冲掉；
/// 这里只借用它的 PATH 字符串，stdout 不转给前端也不回显。
fn probe_path() -> Option<String> {
    let shell = std::env::var("SHELL")
        .ok()
        .filter(|shell| !shell.is_empty())
        .unwrap_or_else(|| "/bin/zsh".to_string());
    let mut child = Command::new(shell)
        .arg("-lic")
        .arg("printf %s \"$PATH\"")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;

    let deadline = Instant::now() + PATH_PROBE_TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let output = child.wait_with_output().ok()?;
                if !status.success() {
                    return None;
                }
                let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
                return path.contains('/').then_some(path);
            }
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(20));
            }
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            Err(_) => return None,
        }
    }
}

fn fallback_path() -> String {
    let home = std::env::var("HOME").unwrap_or_default();
    format!(
        "/opt/homebrew/bin:/usr/local/bin:{home}/.local/bin:{home}/.bun/bin:{home}/.cargo/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    )
}

/// 初始化成功后才把连接挂进状态；代号不符说明这一代已经被替掉了，什么都不做。
fn publish_connected(
    app: &AppHandle,
    generation: u64,
    name: &str,
    connection: &ConnectionTo<Agent>,
) -> bool {
    let state = app.state::<AgentState>();
    let mut inner = state.inner.lock().unwrap();
    if inner.generation != generation {
        return false;
    }
    inner.connected = true;
    inner.name = name.to_string();
    inner.connection = Some(connection.clone());
    inner.session = None;
    drop(inner);
    emit_status(app, true, name.to_string(), String::new());
    true
}

/** 连接后顺手建的会话：不动正在跑的那一轮，也不覆盖已有的会话。 */
fn begin_idle_session(app: &AppHandle, generation: u64, session: &SessionId) -> bool {
    let state = app.state::<AgentState>();
    let mut inner = state.inner.lock().unwrap();
    if inner.generation != generation || inner.session.is_some() {
        return false;
    }
    inner.session = Some(session.clone());
    true
}

fn begin_session(app: &AppHandle, generation: u64, request_id: &str, session: &SessionId) -> bool {
    let state = app.state::<AgentState>();
    let mut inner = state.inner.lock().unwrap();
    if inner.generation != generation || inner.turn.as_deref() != Some(request_id) {
        return false;
    }
    inner.session = Some(session.clone());
    true
}

/// 把 ACP 的配置项拍平成前端好用的结构：分组名带上，顺序保持 agent 给的顺序。
fn config_wire(options: &[SessionConfigOption]) -> Vec<ConfigOption> {
    options
        .iter()
        .map(|option| {
            let category = match &option.category {
                Some(SessionConfigOptionCategory::Model) => "model".to_string(),
                Some(SessionConfigOptionCategory::ModelConfig) => "model_config".to_string(),
                Some(SessionConfigOptionCategory::Mode) => "mode".to_string(),
                Some(SessionConfigOptionCategory::ThoughtLevel) => "thought_level".to_string(),
                Some(SessionConfigOptionCategory::Other(name)) => name.clone(),
                // 新分类（非穷举枚举）：原样透传给前端，前端不认识的就不摆。
                Some(other) => format!("{other:?}").to_lowercase(),
                None => String::new(),
            };
            match &option.kind {
                SessionConfigKind::Select(select) => {
                    let mut values = Vec::new();
                    match &select.options {
                        agent_client_protocol::v1::schema::SessionConfigSelectOptions::Ungrouped(items) => {
                            for item in items {
                                values.push(ConfigValue {
                                    value: item.value.to_string(),
                                    name: item.name.clone(),
                                    group: String::new(),
                                });
                            }
                        }
                        agent_client_protocol::v1::schema::SessionConfigSelectOptions::Grouped(groups) => {
                            for group in groups {
                                for item in &group.options {
                                    values.push(ConfigValue {
                                        value: item.value.to_string(),
                                        name: item.name.clone(),
                                        group: group.name.clone(),
                                    });
                                }
                            }
                        }
                        // 非穷举枚举：认不出的形状当没有可选值，至少不 panic。
                        _ => {}
                    }
                    ConfigOption {
                        id: option.id.to_string(),
                        name: option.name.clone(),
                        category,
                        kind: "select",
                        current: select.current_value.to_string(),
                        options: values,
                    }
                }
                SessionConfigKind::Boolean(toggle) => ConfigOption {
                    id: option.id.to_string(),
                    name: option.name.clone(),
                    category,
                    kind: "boolean",
                    current: toggle.current_value.to_string(),
                    options: Vec::new(),
                },
                _ => ConfigOption {
                    id: option.id.to_string(),
                    name: option.name.clone(),
                    category,
                    kind: "select",
                    current: String::new(),
                    options: Vec::new(),
                },
            }
        })
        .collect()
}

fn emit_config(app: &AppHandle, generation: u64, config: &[ConfigOption]) {
    let state = app.state::<AgentState>();
    let mut inner = state.inner.lock().unwrap();
    if inner.generation != generation {
        return;
    }
    inner.config = config.to_vec();
    drop(inner);
    let _ = app.emit_to(WINDOW, "agent:config", config.to_vec());
}

async fn create_session(connection: &ConnectionTo<Agent>) -> Result<(SessionId, Vec<ConfigOption>), String> {
    let cwd = std::env::current_dir().unwrap_or_else(|_| {
        PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/".to_string()))
    });
    connection
        .send_request(NewSessionRequest::new(cwd))
        .block_task()
        .await
        .map(|response| {
            let config = config_wire(response.config_options.as_deref().unwrap_or_default());
            (response.session_id, config)
        })
        .map_err(|err| err.to_string())
}

enum Outcome {
    Done(String),
    Error(String),
}

fn finish_round(app: &AppHandle, generation: u64, request_id: &str, outcome: Outcome) {
    let state = app.state::<AgentState>();
    let (connected, name) = {
        let mut inner = state.inner.lock().unwrap();
        if inner.generation != generation || inner.turn.as_deref() != Some(request_id) {
            return;
        }
        inner.turn = None;
        (inner.connected, inner.name.clone())
    };
    match outcome {
        Outcome::Done(stop_reason) => {
            emit_update(app, request_id, "done", String::new(), stop_reason)
        }
        Outcome::Error(message) => {
            emit_update(app, request_id, "error", message.clone(), String::new());
            // agent 的原文（auth_required / NO_ADAPTER 之类）同时留在状态里，前端别翻译。
            emit_status(app, connected, name, message);
        }
    }
}

/// 连接结束（子进程退出、握手失败、传输错误）：只有还是这一代才清状态、发事件。
fn finish(app: &AppHandle, generation: u64, result: Result<(), agent_client_protocol::Error>) {
    let message = match &result {
        Ok(()) => "agent 已退出".to_string(),
        Err(err) => err.to_string(),
    };
    let state = app.state::<AgentState>();
    {
        let mut inner = state.inner.lock().unwrap();
        if inner.generation != generation {
            return;
        }
        inner.connected = false;
        inner.name.clear();
        inner.session = None;
        inner.connection = None;
        inner.turn = None;
        inner.task = None;
    }
    emit_status(app, false, String::new(), message);
}

fn forward_update(app: &AppHandle, notification: SessionNotification) {
    let Some((kind, text)) = update_kind(&notification.update) else {
        return;
    };
    let request_id = app
        .state::<AgentState>()
        .inner
        .lock()
        .unwrap()
        .turn
        .clone()
        .unwrap_or_default();
    emit_update(app, &request_id, kind, text, String::new());
}

fn emit_status(app: &AppHandle, connected: bool, name: String, message: String) {
    let _ = app.emit_to(
        WINDOW,
        "agent:status",
        StatusPayload {
            connected,
            name,
            message,
        },
    );
}

fn emit_update(
    app: &AppHandle,
    request_id: &str,
    kind: &'static str,
    text: String,
    stop_reason: String,
) {
    let _ = app.emit_to(
        WINDOW,
        "agent:update",
        UpdatePayload {
            request_id: request_id.to_string(),
            kind,
            text,
            stop_reason,
        },
    );
}

fn update_kind(update: &SessionUpdate) -> Option<(&'static str, String)> {
    match update {
        SessionUpdate::AgentMessageChunk(chunk) => {
            content_text(&chunk.content).map(|text| ("chunk", text))
        }
        SessionUpdate::AgentThoughtChunk(chunk) => {
            content_text(&chunk.content).map(|text| ("thought", text))
        }
        SessionUpdate::ToolCall(call) => {
            let text = if call.title.is_empty() {
                call.name.clone().unwrap_or_default()
            } else {
                call.title.clone()
            };
            (!text.is_empty()).then_some(("tool", text))
        }
        SessionUpdate::ToolCallUpdate(update) => update
            .fields
            .title
            .clone()
            .filter(|title| !title.is_empty())
            .map(|title| ("tool", title)),
        _ => None,
    }
}

fn content_text(content: &ContentBlock) -> Option<String> {
    match content {
        ContentBlock::Text(text) if !text.text.is_empty() => Some(text.text.clone()),
        _ => None,
    }
}

/// ACP 的 stopReason 本身就是 snake_case 上线的；这里只兜住契约点名的四个，
/// 其余（例如 max_turn_requests）按 schema 自己的名字原样透出，不维护会过期的表。
fn stop_reason_text(reason: StopReason) -> String {
    match reason {
        StopReason::EndTurn => "end_turn".to_string(),
        StopReason::MaxTokens => "max_tokens".to_string(),
        StopReason::Refusal => "refusal".to_string(),
        StopReason::Cancelled => "cancelled".to_string(),
        other => serde_json::to_value(other)
            .ok()
            .and_then(|value| value.as_str().map(str::to_string))
            .unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_client_protocol::v1::schema::{ContentChunk, ToolCall};

    #[test]
    fn stop_reason_keeps_wire_names() {
        assert_eq!(stop_reason_text(StopReason::EndTurn), "end_turn");
        assert_eq!(stop_reason_text(StopReason::MaxTokens), "max_tokens");
        assert_eq!(stop_reason_text(StopReason::Refusal), "refusal");
        assert_eq!(stop_reason_text(StopReason::Cancelled), "cancelled");
        assert_eq!(
            stop_reason_text(StopReason::MaxTurnRequests),
            "max_turn_requests"
        );
    }

    #[test]
    fn update_kind_maps_streamed_updates() {
        let message = SessionUpdate::AgentMessageChunk(ContentChunk::new(ContentBlock::Text(
            TextContent::new("hi"),
        )));
        assert_eq!(update_kind(&message), Some(("chunk", "hi".to_string())));

        let thought = SessionUpdate::AgentThoughtChunk(ContentChunk::new(ContentBlock::Text(
            TextContent::new("why"),
        )));
        assert_eq!(update_kind(&thought), Some(("thought", "why".to_string())));

        let tool = SessionUpdate::ToolCall(ToolCall::new("call-1", "Read file"));
        assert_eq!(update_kind(&tool), Some(("tool", "Read file".to_string())));

        let empty = SessionUpdate::ToolCallUpdate(
            agent_client_protocol::v1::schema::ToolCallUpdate::new("call-1", Default::default()),
        );
        assert_eq!(update_kind(&empty), None);
    }
}
