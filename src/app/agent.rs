use crate::app::mcp::{self, McpState};
use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::schema::{
    AgentCapabilities, CancelNotification, ContentBlock, EnvVariable, InitializeRequest, McpServer,
    McpServerStdio, NewSessionRequest, PermissionOptionId, PermissionOptionKind, PromptRequest,
    RequestPermissionOutcome, RequestPermissionRequest, RequestPermissionResponse,
    SelectedPermissionOutcome, SessionConfigKind, SessionConfigOption, SessionConfigOptionCategory,
    SessionId, SessionNotification, SessionUpdate, SetSessionConfigOptionRequest, StopReason,
    SystemPrompt, TextContent, ToolCall, ToolCallContent, ToolCallStatus, ToolCallUpdate, ToolKind,
};
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::{
    on_receive_notification, on_receive_request, AcpAgent, AcpAgentConfig, Agent, Client,
    LineDirection,
};
use serde::Serialize;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{mpsc, oneshot};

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
    /// 正在跑的那一轮。前端重载后自己的队列是空的，靠它对账：界面上已经没有这张卡，
    /// 就得把这一轮丢掉，否则之后每条 prompt（含每次重试）都会被「上一轮还没结束」挡住。
    pub turn: Option<String>,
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

/// 工具调用的一次快照。`ToolCallUpdate` 是增量的：只有带过来的字段才有值，
/// 前端按 id 合并，缺的字段保留上一次的。
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolInfo {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    /// 受影响的第一个路径，卡片上用；没有就不显示。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// 工具产出的文字（已截断），展开时看。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
}

/// 一次授权请求：谁要做什么，可以怎么答。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PermissionPayload {
    /// 正在跑的那一轮，前端据此找到卡片。
    request_id: String,
    /// 这次授权的编号，回话时要带回来。
    permission_id: String,
    title: String,
    detail: String,
    options: Vec<PermissionChoice>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PermissionChoice {
    option_id: String,
    name: String,
    /// allow_once / allow_always / reject_once / reject_always
    kind: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdatePayload {
    request_id: String,
    kind: &'static str,
    text: String,
    stop_reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool: Option<ToolInfo>,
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
    /// 这一轮要翻的文件：MCP 工具提交时用它挡掉「写进别的文件的面板」。
    turn_path: Option<String>,
    /// 连接任务：SDK 在任务里持有子进程，abort 任务即杀进程组。
    task: Option<JoinHandle<()>>,
    /// 从用户 shell 里探测到的 PATH；只探一次，换命令也复用。
    path: Option<String>,
    /// agent 在 session/new 里报上来的配置项（模型 / 推理强度…）；换 agent 就清空。
    config: Vec<ConfigOption>,
    /// 正在等用户回话的授权请求：编号 + 回话通道。一次只问一件事。
    permission: Option<(String, oneshot::Sender<Option<String>>)>,
    /// 授权请求的流水号，只用于区分「这一条」与「上一条」。
    permission_seq: u64,
    /// agent 在 initialize 里宣告了 `sessionCapabilities.systemPrompt`：这时才允许发系统提示词。
    system_prompt_ok: bool,
}

#[tauri::command]
pub fn agent_status(state: State<'_, AgentState>) -> AgentStatus {
    let inner = state.inner.lock().unwrap();
    AgentStatus {
        configured: !inner.command.is_empty(),
        connected: inner.connected,
        name: inner.name.clone(),
        command: inner.command.clone(),
        turn: inner.turn.clone(),
    }
}

/// MCP 工具调用的落点：现在这一轮是谁、要翻的是哪个文件。
/// 没有正在跑的一轮就不能接提交——迟到的调用不该写进面板。
pub fn current_turn(app: &AppHandle) -> Option<(String, Option<String>)> {
    let state = app.state::<AgentState>();
    let inner = state.inner.lock().unwrap();
    inner
        .turn
        .clone()
        .map(|request_id| (request_id, inner.turn_path.clone()))
}

#[tauri::command]
pub async fn agent_start(
    app: AppHandle,
    state: State<'_, AgentState>,
    command: String,
    environment: String,
    rules: String,
) -> Result<(), String> {
    // 环境说明 + 能力规则：能不能进系统提示词要等 initialize 报了能力才知道，先带着。
    let session_prompt = session_prompt_of(&environment, &rules);
    let command = command.trim().to_string();
    if command.is_empty() {
        return Err("启动命令不能为空".to_string());
    }
    kill(&state).await;
    app.state::<McpState>().clear();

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
    let permission_app = task_app.clone();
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
            // agent→client 的授权请求：不接的话 SDK 回 -32601，需要授权的 agent 那一轮直接失败。
            .on_receive_request(
                async move |request: RequestPermissionRequest,
                            responder,
                            cx: ConnectionTo<Agent>| {
                    let app = permission_app.clone();
                    // 等用户点按钮期间不能堵住连接的事件循环，拿到 responder 后挪进并发任务回话。
                    cx.spawn(async move {
                        let choice = ask_permission(&app, request).await;
                        let outcome = match choice {
                            Some(option_id) => RequestPermissionOutcome::Selected(
                                SelectedPermissionOutcome::new(PermissionOptionId::new(option_id)),
                            ),
                            None => RequestPermissionOutcome::Cancelled,
                        };
                        let _ = responder.respond(RequestPermissionResponse::new(outcome));
                        Ok::<(), agent_client_protocol::Error>(())
                    })?;
                    Ok::<(), agent_client_protocol::Error>(())
                },
                on_receive_request!(),
            )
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
                // 系统提示词不是所有 agent 都收：只有宣告了 sessionCapabilities.systemPrompt 才发。
                let system_prompt_ok = supports_system_prompt(&initialized.agent_capabilities);
                // 有 title 就用 title：那是人读的名字（Codex / Claude Agent），name 是包名。
                let name = initialized
                    .agent_info
                    .map(|info| info.title.unwrap_or(info.name))
                    .unwrap_or_default();
                if !publish_connected(&connect_app, generation, &name, &cx, system_prompt_ok) {
                    return Ok(());
                }
                connect_announced.store(true, Ordering::Release);
                let _ = connect_tx.send(Ok(()));
                // 顺手把会话建起来：模型 / 推理强度这些配置项是 session/new 带回来的，
                // 不建会话的话用户得先发一条消息才看得见它们。
                // 建不起来（例如还要登录）不算连接失败——第一条 prompt 会照常把错误报出来。
                let prompt = system_prompt_ok.then(|| session_prompt.clone());
                if let Ok((session, config)) = create_session(&connect_app, &cx, prompt).await {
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

/// 界面对定位类调用的回话：`bay_point` / `bay_open` 的 `hit` / `placed` 只有界面知道。
#[tauri::command]
pub fn agent_tool_reply(state: State<'_, McpState>, call_id: String, reply: serde_json::Value) {
    state.reply(&call_id, reply);
}

#[tauri::command]
pub fn agent_prompt(
    app: AppHandle,
    state: State<'_, AgentState>,
    request_id: String,
    text: String,
    path: Option<String>,
    environment: String,
    rules: String,
) -> Result<(), String> {
    let is_translation = path.is_some();
    let (connection, session, generation, system_prompt_ok) = {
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
        inner.turn_path = path;
        (
            connection,
            inner.session.clone(),
            inner.generation,
            inner.system_prompt_ok,
        )
    };
    // 不支持系统提示词的 agent：同一段话前置到这一轮消息前面（聊天轮只带环境说明）。
    let text = compose_turn_text(
        system_prompt_ok,
        &environment,
        &rules,
        is_translation,
        &text,
    );
    let session_prompt = system_prompt_ok.then(|| session_prompt_of(&environment, &rules));

    tauri::async_runtime::spawn(async move {
        let session = match session {
            Some(session) => session,
            None => match create_session(&app, &connection, session_prompt).await {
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
    // 取消这一轮时，挂着的授权请求必须先回 cancelled，否则 agent 会一直等它。
    if let Some((_, reply)) = state.inner.lock().unwrap().permission.take() {
        let _ = reply.send(None);
    }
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

/// 丢一段会话：下一条 prompt 会自己建新的，和第一次发消息走同一条路。
/// 旧会话里挂着的授权请求回 cancelled，否则 agent 会一直等它。
/// 「这一轮在跑」的标记一起清：会话都不要了，那一轮已经没有收尾可言——留着就成了
/// 再也解不开的死锁（agent 不应答时，重试永远等不到「上一轮」结束）。
#[tauri::command]
pub fn agent_new_session(app: AppHandle, state: State<'_, AgentState>) -> Result<(), String> {
    {
        let mut inner = state.inner.lock().unwrap();
        inner.session = None;
        inner.turn = None;
        inner.turn_path = None;
        if let Some((_, reply)) = inner.permission.take() {
            let _ = reply.send(None);
        }
    }
    // 旧会话的 MCP 令牌一起作废：新会话会拿到新的一个。
    app.state::<McpState>().clear();
    Ok(())
}

/// 用户对授权请求的选择。`option_id` 为空＝取消，agent 那边收到 cancelled。
#[tauri::command]
pub fn agent_permission(
    state: State<'_, AgentState>,
    permission_id: String,
    option_id: Option<String>,
) -> Result<(), String> {
    let mut inner = state.inner.lock().unwrap();
    let Some((id, reply)) = inner.permission.take() else {
        return Ok(());
    };
    if id != permission_id {
        // 已经换成下一条了：这条放回去，别把别人的回话吃掉。
        inner.permission = Some((id, reply));
        return Err("这次授权已经失效".to_string());
    }
    let _ = reply.send(option_id);
    Ok(())
}

/// 把授权请求交给前端，等用户回话。取消、断线、没人选，一律按 cancelled 回给 agent。
async fn ask_permission(app: &AppHandle, request: RequestPermissionRequest) -> Option<String> {
    // Bay 自己的工具（只往"用户正在等的面板"里投递数据）不该打扰用户：
    // 认出是它就替用户选最优的 allow 选项，不弹卡。真正的文件操作照旧问。
    if let Some(option_id) = own_tool_allow(&request) {
        return Some(option_id);
    }
    let (payload, reply) = {
        let state = app.state::<AgentState>();
        let mut inner = state.inner.lock().unwrap();
        inner.permission_seq += 1;
        let payload = PermissionPayload {
            request_id: inner.turn.clone().unwrap_or_default(),
            permission_id: format!("perm_{}", inner.permission_seq),
            title: permission_title(&request),
            detail: permission_detail(&request),
            options: request
                .options
                .iter()
                .map(|option| PermissionChoice {
                    option_id: option.option_id.to_string(),
                    name: option.name.clone(),
                    kind: permission_kind_text(option.kind),
                })
                .collect(),
        };
        let (tx, rx) = oneshot::channel();
        // 上一条还没人回：直接丢掉，它那边会收到 cancelled。
        inner.permission = Some((payload.permission_id.clone(), tx));
        (payload, rx)
    };
    let _ = app.emit_to(WINDOW, "agent:permission", payload);
    reply.await.ok().flatten()
}

/// 这条授权请求是不是 Bay 自己提供的工具（`bay_translation` / `bay_point` / `bay_open`）：是就给一个放行选项。
///
/// 认法只能靠标题：协议的权限请求里没有工具名字段，只有 `title / kind / raw_input`。
/// 优先 `allow_always`（本会话不再问），没有就 `allow_once`；一个 allow 都没给就交回界面。
fn own_tool_allow(request: &RequestPermissionRequest) -> Option<String> {
    let title = request
        .tool_call
        .fields
        .title
        .as_deref()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !title.contains("bay_translation")
        && !title.contains("bay_point")
        && !title.contains("bay_open")
    {
        return None;
    }
    let pick = request
        .options
        .iter()
        .find(|option| matches!(option.kind, PermissionOptionKind::AllowAlways))
        .or_else(|| {
            request
                .options
                .iter()
                .find(|option| matches!(option.kind, PermissionOptionKind::AllowOnce))
        })?;
    Some(pick.option_id.to_string())
}

/// 要确认什么：工具的标题（没有就用工具名），再没有就一句兜底的话。
fn permission_title(request: &RequestPermissionRequest) -> String {
    let fields = &request.tool_call.fields;
    fields
        .title
        .clone()
        .filter(|title| !title.is_empty())
        .or_else(|| fields.name.clone().filter(|name| !name.is_empty()))
        .unwrap_or_else(|| "agent 请求确认".to_string())
}

/// 一行补充：受影响的第一个路径；没有就空着。
fn permission_detail(request: &RequestPermissionRequest) -> String {
    request
        .tool_call
        .fields
        .locations
        .as_deref()
        .and_then(first_path)
        .unwrap_or_default()
}

fn permission_kind_text(kind: PermissionOptionKind) -> String {
    match kind {
        PermissionOptionKind::AllowOnce => "allow_once",
        PermissionOptionKind::AllowAlways => "allow_always",
        PermissionOptionKind::RejectOnce => "reject_once",
        PermissionOptionKind::RejectAlways => "reject_always",
        // 非穷举枚举：认不出的当拒绝，宁可少给权限。
        _ => "reject_once",
    }
    .to_string()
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
        inner.turn_path = None;
        inner.config.clear();
        // 挂着的授权请求没人能回了：丢掉回话通道，agent 那边按 cancelled 收场。
        inner.permission = None;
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
        inner.turn_path = None;
        inner.config.clear();
        inner.permission = None;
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
    system_prompt_ok: bool,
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
    inner.system_prompt_ok = system_prompt_ok;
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

/// 建会话：同时把 Bay 自己的 MCP 服务器交给 agent（三个 `bay_*` 工具走这条路）。
/// 令牌每次新会话都换一个，旧令牌随之作废——迟到的调用不会写进新会话。
async fn create_session(
    app: &AppHandle,
    connection: &ConnectionTo<Agent>,
    system_prompt: Option<String>,
) -> Result<(SessionId, Vec<ConfigOption>), String> {
    let cwd = std::env::current_dir().unwrap_or_else(|_| {
        PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/".to_string()))
    });
    let token = app.state::<McpState>().mint();
    let server = mcp_server(&token);
    let mut request = NewSessionRequest::new(cwd).mcp_servers(vec![server]);
    // append 模式：叠在 agent 自己的指令之上，不顶掉它的工具与安全约束。
    if let Some(text) = system_prompt.filter(|text| !text.trim().is_empty()) {
        request = request.system_prompt(SystemPrompt::new(vec![ContentBlock::Text(
            TextContent::new(text),
        )]));
    }
    connection
        .send_request(request)
        .block_task()
        .await
        .map(|response| {
            let config = config_wire(response.config_options.as_deref().unwrap_or_default());
            (response.session_id, config)
        })
        .map_err(|err| err.to_string())
}

/// agent 收不收系统提示词：只有 `initialize` 里宣告了 `sessionCapabilities.systemPrompt` 才发。
fn supports_system_prompt(capabilities: &AgentCapabilities) -> bool {
    capabilities.session_capabilities.system_prompt.is_some()
}

/// 系统提示词正文：环境说明在前，能力规则在后。空的那段不占位置。
fn session_prompt_of(environment: &str, rules: &str) -> String {
    join_parts(&[environment, rules])
}

/// agent 不支持系统提示词时的退路：同一段话前置到这一轮消息前面。
/// 聊天轮只带环境说明——翻译规则进去只会让它把闲聊也当翻译。
fn compose_turn_text(
    supported: bool,
    environment: &str,
    rules: &str,
    is_translation: bool,
    text: &str,
) -> String {
    if supported {
        return text.to_string();
    }
    let rules = if is_translation { rules } else { "" };
    join_parts(&[environment, rules, text])
}

fn join_parts(parts: &[&str]) -> String {
    parts
        .iter()
        .map(|part| part.trim())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// 交给 agent 的 MCP 服务器定义：就是本进程，带 `--mcp-server` 时只跑 stdio 循环。
fn mcp_server(token: &str) -> McpServer {
    let exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("Bay"));
    McpServer::Stdio(
        McpServerStdio::new("bay", exe)
            .args(vec![mcp::SERVER_ARG.to_string()])
            .env(vec![EnvVariable::new("BAY_SESSION", token)]),
    )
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
        inner.turn_path = None;
        // 一轮收尾：这一轮里挂着的授权请求不再有意义。
        inner.permission = None;
        (inner.connected, inner.name.clone())
    };
    match outcome {
        Outcome::Done(stop_reason) => {
            emit_update(app, request_id, "done", String::new(), stop_reason, None)
        }
        Outcome::Error(message) => {
            emit_update(
                app,
                request_id,
                "error",
                message.clone(),
                String::new(),
                None,
            );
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
        inner.turn_path = None;
        inner.task = None;
        inner.permission = None;
    }
    // 连接没了：旧会话的 MCP 令牌一律作废。
    app.state::<McpState>().clear();
    emit_status(app, false, String::new(), message);
}

fn forward_update(app: &AppHandle, notification: SessionNotification) {
    let Some((kind, text, tool)) = update_kind(&notification.update) else {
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
    emit_update(app, &request_id, kind, text, String::new(), tool);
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
    tool: Option<ToolInfo>,
) {
    let _ = app.emit_to(
        WINDOW,
        "agent:update",
        UpdatePayload {
            request_id: request_id.to_string(),
            kind,
            text,
            stop_reason,
            tool,
        },
    );
}

fn update_kind(update: &SessionUpdate) -> Option<(&'static str, String, Option<ToolInfo>)> {
    match update {
        SessionUpdate::AgentMessageChunk(chunk) => {
            content_text(&chunk.content).map(|text| ("chunk", text, None))
        }
        SessionUpdate::AgentThoughtChunk(chunk) => {
            content_text(&chunk.content).map(|text| ("thought", text, None))
        }
        // 工具调用不定长：一行一个，字段按增量合并，标题为空也照发（状态可能变了）。
        SessionUpdate::ToolCall(call) => Some(("tool", String::new(), Some(tool_from_call(call)))),
        SessionUpdate::ToolCallUpdate(update) => {
            Some(("tool", String::new(), Some(tool_from_update(update))))
        }
        _ => None,
    }
}

fn tool_from_call(call: &ToolCall) -> ToolInfo {
    ToolInfo {
        id: call.tool_call_id.to_string(),
        title: (!call.title.is_empty()).then(|| call.title.clone()),
        kind: Some(tool_kind_text(call.kind)),
        status: Some(tool_status_text(call.status)),
        path: first_path(&call.locations),
        output: tool_output(&call.content),
    }
}

fn tool_from_update(update: &ToolCallUpdate) -> ToolInfo {
    let fields = &update.fields;
    ToolInfo {
        id: update.tool_call_id.to_string(),
        title: fields.title.clone().filter(|title| !title.is_empty()),
        kind: fields.kind.map(tool_kind_text),
        status: fields.status.map(tool_status_text),
        path: fields.locations.as_deref().and_then(first_path),
        output: fields.content.as_deref().and_then(tool_output),
    }
}

fn first_path(locations: &[agent_client_protocol::v1::schema::ToolCallLocation]) -> Option<String> {
    let first = locations.first()?;
    Some(first.path.to_string_lossy().to_string())
}

/// 工具产出的文字：取第一段非空文本，截到 1200 字（够看清，不会把一屏撑爆）。
fn tool_output(content: &[ToolCallContent]) -> Option<String> {
    for item in content {
        let ToolCallContent::Content(block) = item else {
            continue;
        };
        if let Some(text) = content_text(&block.content) {
            let clipped: String = text.chars().take(1200).collect();
            return Some(clipped);
        }
    }
    None
}

fn tool_kind_text(kind: ToolKind) -> String {
    match kind {
        ToolKind::Read => "read",
        ToolKind::Edit => "edit",
        ToolKind::Delete => "delete",
        ToolKind::Move => "move",
        ToolKind::Search => "search",
        ToolKind::Execute => "execute",
        ToolKind::Think => "think",
        ToolKind::Fetch => "fetch",
        ToolKind::SwitchMode => "switch_mode",
        _ => "other",
    }
    .to_string()
}

fn tool_status_text(status: ToolCallStatus) -> String {
    match status {
        ToolCallStatus::Pending => "pending",
        ToolCallStatus::InProgress => "in_progress",
        ToolCallStatus::Completed => "completed",
        ToolCallStatus::Failed => "failed",
        _ => "",
    }
    .to_string()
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
    use agent_client_protocol::v1::schema::{
        ContentChunk, PermissionOption, ToolCall, ToolCallUpdate, ToolCallUpdateFields,
    };

    #[test]
    fn own_tools_answer_themselves_but_other_tools_ask() {
        let ask = |title: &str, kinds: Vec<PermissionOptionKind>| {
            let fields = ToolCallUpdateFields::new().title(title.to_string());
            let options = kinds
                .into_iter()
                .enumerate()
                .map(|(index, kind)| PermissionOption::new(format!("opt{index}"), "x", kind))
                .collect();
            RequestPermissionRequest::new("s1", ToolCallUpdate::new("call1", fields), options)
        };

        // 自己的工具：优先 allow_always，本会话不再问。
        let request = ask(
            "bay: bay_translation",
            vec![
                PermissionOptionKind::AllowOnce,
                PermissionOptionKind::AllowAlways,
            ],
        );
        assert_eq!(own_tool_allow(&request).as_deref(), Some("opt1"));
        // 只有 allow_once 也能替用户点掉。
        let request = ask("bay_point", vec![PermissionOptionKind::AllowOnce]);
        assert_eq!(own_tool_allow(&request).as_deref(), Some("opt0"));
        // 别家的工具照旧问，更没有 allow 选项时也交回界面。
        let request = ask("Write 报告.md", vec![PermissionOptionKind::AllowOnce]);
        assert!(own_tool_allow(&request).is_none());
        let request = ask("bay_translation", vec![PermissionOptionKind::RejectOnce]);
        assert!(own_tool_allow(&request).is_none());
    }

    #[test]
    fn environment_and_rules_make_one_system_prompt() {
        assert_eq!(session_prompt_of("环境", "规则"), "环境\n\n规则");
        // 空的那段不占位置：能力规则被清掉时只剩环境说明。
        assert_eq!(session_prompt_of("环境", "  "), "环境");
        assert_eq!(session_prompt_of("  ", "  "), "");
    }

    #[test]
    fn unsupported_agents_get_the_prompt_in_front_of_the_message() {
        // 支持系统提示词的 agent：消息原样，规则已经在会话里。
        assert_eq!(
            compose_turn_text(true, "环境", "规则", true, "翻成简体中文：/a.pdf"),
            "翻成简体中文：/a.pdf"
        );
        // 不支持：翻译轮带环境 + 规则。
        assert_eq!(
            compose_turn_text(false, "环境", "规则", true, "翻成简体中文：/a.pdf"),
            "环境\n\n规则\n\n翻成简体中文：/a.pdf"
        );
        // 聊天轮只带环境说明——翻译规则进去只会让它把闲聊也当翻译。
        assert_eq!(
            compose_turn_text(false, "环境", "规则", false, "这是什么"),
            "环境\n\n这是什么"
        );
    }

    #[test]
    fn system_prompt_capability_comes_from_initialize() {
        let yes: AgentCapabilities = serde_json::from_value(
            serde_json::json!({ "sessionCapabilities": { "systemPrompt": {} } }),
        )
        .unwrap();
        assert!(supports_system_prompt(&yes));
        let no: AgentCapabilities =
            serde_json::from_value(serde_json::json!({ "sessionCapabilities": {} })).unwrap();
        assert!(!supports_system_prompt(&no));
    }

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
        assert_eq!(
            update_kind(&message),
            Some(("chunk", "hi".to_string(), None))
        );

        let thought = SessionUpdate::AgentThoughtChunk(ContentChunk::new(ContentBlock::Text(
            TextContent::new("why"),
        )));
        assert_eq!(
            update_kind(&thought),
            Some(("thought", "why".to_string(), None))
        );
    }

    #[test]
    fn tool_call_carries_structured_fields() {
        let call = ToolCall::new("call-1", "读取 报告.pdf")
            .kind(ToolKind::Read)
            .status(ToolCallStatus::InProgress)
            .locations(vec![
                agent_client_protocol::v1::schema::ToolCallLocation::new("/tmp/报告.pdf"),
            ])
            .content(vec![ToolCallContent::from(ContentBlock::Text(
                TextContent::new("24 页"),
            ))]);
        let (kind, text, tool) = update_kind(&SessionUpdate::ToolCall(call)).unwrap();
        assert_eq!((kind, text.as_str()), ("tool", ""));
        let tool = tool.unwrap();
        assert_eq!(tool.id, "call-1");
        assert_eq!(tool.title.as_deref(), Some("读取 报告.pdf"));
        assert_eq!(tool.kind.as_deref(), Some("read"));
        assert_eq!(tool.status.as_deref(), Some("in_progress"));
        assert_eq!(tool.path.as_deref(), Some("/tmp/报告.pdf"));
        assert_eq!(tool.output.as_deref(), Some("24 页"));
    }

    #[test]
    fn tool_update_only_carries_what_changed() {
        let mut fields = agent_client_protocol::v1::schema::ToolCallUpdateFields::default();
        fields.status = Some(ToolCallStatus::Completed);
        let update = agent_client_protocol::v1::schema::ToolCallUpdate::new("call-1", fields);
        let (_, _, tool) = update_kind(&SessionUpdate::ToolCallUpdate(update)).unwrap();
        let tool = tool.unwrap();
        assert_eq!(tool.status.as_deref(), Some("completed"));
        assert_eq!(tool.title, None);
        assert_eq!(tool.output, None);
    }

    #[test]
    fn permission_payload_reads_title_and_options() {
        let mut fields = agent_client_protocol::v1::schema::ToolCallUpdateFields::default();
        fields.title = Some("写入 报告.zh.md".to_string());
        let request = RequestPermissionRequest::new(
            "session-1",
            agent_client_protocol::v1::schema::ToolCallUpdate::new("call-1", fields),
            vec![PermissionOption::new(
                "allow-once",
                "允许一次",
                PermissionOptionKind::AllowOnce,
            )],
        );
        assert_eq!(permission_title(&request), "写入 报告.zh.md");
        assert_eq!(permission_detail(&request), "");
        assert_eq!(
            permission_kind_text(PermissionOptionKind::AllowOnce),
            "allow_once"
        );
        assert_eq!(
            permission_kind_text(PermissionOptionKind::RejectAlways),
            "reject_always"
        );
    }
}
