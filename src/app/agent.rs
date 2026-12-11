use crate::app::history::{self, History, PageRef};
use crate::app::mcp::{self, McpState};
use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::schema::{
    AgentCapabilities, AvailableCommand, AvailableCommandInput, CancelNotification, ContentBlock,
    EnvVariable, InitializeRequest,
    LoadSessionRequest, McpServer, McpServerStdio, NewSessionRequest, PermissionOptionId,
    PermissionOptionKind, PromptRequest, RequestPermissionOutcome, RequestPermissionRequest,
    RequestPermissionResponse, SelectedPermissionOutcome, SessionConfigKind, SessionConfigOption,
    SessionConfigOptionCategory, SessionId, SessionNotification, SessionUpdate,
    SetSessionConfigOptionRequest, StopReason, SystemPrompt, TextContent, ToolCall,
    ToolCallContent, ToolCallStatus, ToolCallUpdate, ToolKind,
};
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::{
    on_receive_notification, on_receive_request, AcpAgent, AcpAgentConfig, Agent, Client,
    LineDirection,
};
use crate::i18n::t;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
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
/// 查 PATH 上的命令 / node 版本：同样的坑，给宽一点但仍是几十毫秒量级。
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);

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
    /// agent 在 initialize 里报的登录方式（人读的名字）。空＝没报，不是「不用登录」。
    pub auth_methods: Vec<String>,
    /// 握手通了但 session/new 失败（多半是还没登录）。连接本身仍然算通。
    pub session_error: Option<String>,
}

/// 一条启动命令在本机的落地情况：`resolved` 是首 token 解析到的绝对路径，空串＝没找到。
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub command: String,
    pub resolved: String,
    /// 这条命令要 node 时才有：`node -v` 的原始输出，空串＝没有 node。
    pub node: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusPayload {
    /// 这条状态属于哪条启动命令：前端按命令各存一份。
    agent: String,
    connected: bool,
    name: String,
    message: String,
    /// agent 报上来的登录方式（人读的名字）。
    auth_methods: Vec<String>,
    /// 握手通了但 session/new 失败的原因。
    session_error: Option<String>,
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

/// agent 自己认的一条斜杠命令（Claude Code 那边 skill 也在这一份里）。
/// 描述与参数提示都是 agent 原话，不翻译——它比 Bay 更清楚这条命令干什么。
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentCommand {
    pub name: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

/// `agent:commands` 的载荷：命令表按进程一份，前端据 `agent` 落到对应命令上。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CommandPayload {
    agent: String,
    commands: Vec<AgentCommand>,
}

/// `agent:config` 的载荷：配置项是按进程的，前端据 `agent` 落到对应命令上。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConfigPayload {
    agent: String,
    config: Vec<ConfigOption>,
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

/// 一次授权请求：谁要做什么，可以怎么答。授权是进程级的，所以带着是哪个进程问的。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PermissionPayload {
    agent: String,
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

/// 这次会话是接着旧会话用的，还是新开的：界面据此决定要不要说「历史已恢复 / 接不上历史」。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryPayload {
    page: String,
    /// 这条会话落在哪个进程里：前端据此把面板绑到那条命令上（老布局靠它归位）。
    agent: String,
    restored: bool,
    /// 这个面板本来有没有存档。没有就不必解释（新面板没什么可恢复的）。
    archived: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdatePayload {
    /// 这条更新来自哪个进程；前端按命令对账。
    agent: String,
    request_id: String,
    kind: &'static str,
    text: String,
    stop_reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool: Option<ToolInfo>,
}

pub struct AgentState {
    /// 每条启动命令一个进程：同一命令的面板共用一份连接、会话、turn 与授权。
    /// 停掉的进程留在表里当「这条命令起过、现在没连」——留着 generation 才一直往前，
    /// 上一代连接的迟到的收尾就认不出这一代。
    procs: Mutex<HashMap<String, Arc<Mutex<Proc>>>>,
    /// 从用户 shell 里探测到的 PATH：全局一份，所有命令共用。
    path: Mutex<Option<String>>,
    /// 上次探到的「这条命令解析到哪个二进制」：打开一次设置就重新 fork 两个 shell 太浪费，
    /// 跟着 PATH 一起失效（`refresh` 时两份一起丢）。
    probes: Mutex<HashMap<String, ProbeResult>>,
    /// 会话索引：面板 → 会话 id / cwd。对话内容按面板单独成文件，见 `history` 模块。
    history: Mutex<History>,
    history_dir: PathBuf,
}

impl Default for AgentState {
    fn default() -> Self {
        let dir = crate::app::state::data_root(&home_dir()).join("agent");
        Self {
            procs: Mutex::new(HashMap::new()),
            path: Mutex::new(None),
            probes: Mutex::new(HashMap::new()),
            history: Mutex::new(history::load(&dir)),
            history_dir: dir,
        }
    }
}

impl AgentState {
    /// 这条命令的进程槽；没有就建一个空壳（还没连过）。先把 Arc 拿出来再锁，
    /// 免得「持着表锁去锁某个进程」和别的线程反过来撞成死锁。
    fn proc_of(&self, command: &str) -> Arc<Mutex<Proc>> {
        let mut procs = self.procs.lock().unwrap();
        let slot = procs
            .entry(command.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(Proc::default())));
        Arc::clone(slot)
    }

    /// 表里所有进程槽的快照：退出、状态、按引用收进程都用它，别在持锁时干重活。
    fn proc_slots(&self) -> Vec<(String, Arc<Mutex<Proc>>)> {
        let procs = self.procs.lock().unwrap();
        procs.iter().map(|(key, slot)| (key.clone(), Arc::clone(slot))).collect()
    }

    /// 改存档并立刻落盘。写失败只打日志：存档丢了不该让对话停下来。
    fn edit_history(&self, edit: impl FnOnce(&mut History)) {
        let mut history = self.history.lock().unwrap();
        edit(&mut history);
        if let Err(error) = history.save(&self.history_dir) {
            crate::core::log::warn("agent.history.save", "存档写盘失败", &[("err", &error.to_string())]);
        }
    }
}

/// 一个 agent 进程：一条启动命令一份，同命令的面板共用它。
#[derive(Default)]
struct Proc {
    /// 就是它在 `procs` 里的键；留着让事件、存档、状态直接取。
    command: String,
    name: String,
    connected: bool,
    /// 连接代号：上一代连接退出时的收尾不能清掉、也不能再影响新一代的状态。
    generation: u64,
    /// 每块面板一条会话：面板之间上下文互不污染；进程按命令共享。
    sessions: HashMap<String, SessionId>,
    /// 这一轮用的会话：取消要按会话发，不能按「当前面板」猜。
    turn_session: Option<SessionId>,
    connection: Option<ConnectionTo<Agent>>,
    /// 正在跑的一轮的 requestId；有值就是「这一轮还没结束」。
    turn: Option<String>,
    /// 这一轮要翻的文件：MCP 工具提交时用它挡掉「写进别的文件的面板」。
    turn_path: Option<String>,
    /// 连接任务：SDK 在任务里持有子进程，abort 任务即杀进程组。
    task: Option<JoinHandle<()>>,
    /// agent 在 session/new 里报上来的配置项（模型 / 推理强度…）；换一代就清空。
    config: Vec<ConfigOption>,
    /// agent 报上来的斜杠命令（skill 也在里面）；换一代就清空，重连会重新报。
    commands: Vec<AgentCommand>,
    /// 正在等用户回话的授权请求：编号 + 回话通道。一次只问一件事。
    permission: Option<(String, oneshot::Sender<Option<String>>)>,
    /// 授权请求的流水号，只用于区分「这一条」与「上一条」。
    permission_seq: u64,
    /// agent 在 initialize 里宣告了 `sessionCapabilities.systemPrompt`：这时才允许发系统提示词。
    system_prompt_ok: bool,
    /// agent 在 initialize 里宣告了 `loadSession`：只有这时才敢拿存档里的会话 id 去恢复。
    load_session_ok: bool,
    /// agent 报上来的登录方式；没报就是空。
    auth_methods: Vec<String>,
    /// 握手通了但 session/new 报错的原因（登录没做、配置不对）。下一条 prompt 会重试。
    session_error: Option<String>,
    /// 子进程 stderr 的最后几行：`sh: dsh: command not found` 这类话只有它有。
    stderr: Vec<String>,
    /// 拉起 Agent 时用户眼前的目录：`session/new` 的 cwd 用它，agent 的工具就在这儿干活。
    dir: Option<PathBuf>,
}

impl Proc {
    /// 起过命令、连接还在或者正在起：只有这类才算「活着的进程」。
    fn alive(&self) -> bool {
        self.connected || self.task.is_some()
    }

    /// 收掉这一代连接的状态，把任务句柄交出去——abort 与 await 得在锁外做。
    fn reset(&mut self) -> Option<JoinHandle<()>> {
        self.connected = false;
        self.name.clear();
        self.sessions.clear();
        self.connection = None;
        self.turn = None;
        self.turn_path = None;
        self.turn_session = None;
        self.config.clear();
        self.commands.clear();
        self.permission = None;
        self.task.take()
    }
}

#[tauri::command]
pub fn agent_status(state: State<'_, AgentState>) -> Vec<AgentStatus> {
    state
        .proc_slots()
        .into_iter()
        .filter_map(|(command, slot)| {
            let proc = slot.lock().unwrap();
            if !proc.alive() {
                return None;
            }
            Some(AgentStatus {
                // 能进这张表的进程都是起过命令的。
                configured: true,
                connected: proc.connected,
                name: proc.name.clone(),
                command,
                turn: proc.turn.clone(),
                auth_methods: proc.auth_methods.clone(),
                session_error: proc.session_error.clone(),
            })
        })
        .collect()
}

/// 只查「装了没」：把每条命令的首个 token 在探测到的 PATH 上解析一遍。
/// 不起 agent、不联网、几十毫秒；握手是另一回事（`agent_start`）。
/// `refresh` 为真时丢掉 PATH 缓存重探——装完 agent 再点验证走的就是这条路。
#[tauri::command]
pub async fn agent_probe(
    state: State<'_, AgentState>,
    commands: Vec<String>,
    refresh: Option<bool>,
) -> Result<Vec<ProbeResult>, String> {
    let refresh = refresh.unwrap_or(false);
    let path = resolve_path(&state, refresh).await;
    let cached = if refresh {
        state.probes.lock().unwrap().clear();
        HashMap::new()
    } else {
        state.probes.lock().unwrap().clone()
    };
    let results = tauri::async_runtime::spawn_blocking(move || probe_cached(&path, &commands, &cached))
    .await
    .map_err(|error| error.to_string())?;
    state
        .probes
        .lock()
        .unwrap()
        .extend(results.iter().map(|result| (result.command.clone(), result.clone())));
    {
        let found = results.iter().filter(|result| !result.resolved.is_empty()).count();
        crate::core::log::info(
            "agent.probe",
            "探测完成",
            &[
                ("count", &results.len().to_string()),
                ("found", &found.to_string()),
            ],
        );
    }
    Ok(results)
}

/// MCP 工具调用的落点：这条命令的进程现在跑的是哪一轮、要翻的是哪个文件。
/// 没有正在跑的一轮就不能接提交——迟到的调用不该写进面板。
pub fn current_turn(app: &AppHandle, command: &str) -> Option<(String, Option<String>)> {
    let state = app.state::<AgentState>();
    let slots = state.proc_slots();
    let (_, slot) = slots.iter().find(|(key, _)| key == command)?;
    let proc = slot.lock().unwrap();
    proc.turn
        .clone()
        .map(|request_id| (request_id, proc.turn_path.clone()))
}

#[tauri::command]
pub async fn agent_start(
    app: AppHandle,
    state: State<'_, AgentState>,
    command: String,
    environment: String,
    rules: String,
    // 用户眼前的目录：会话的 cwd 就是它。空串＝没说（老前端 / 从设置页拉起）。
    dir: String,
    // 拉起时正在看的那个 Agent 面板：连接后先给它弄会话，模型 / 推理强度才有地方来。
    // 空串＝现在没有 Agent 面板，那就不必建会话，第一条消息时会懒建。
    page: String,
) -> Result<(), String> {
    // 环境说明 + 能力规则：能不能进系统提示词要等 initialize 报了能力才知道，先带着。
    let session_prompt = session_prompt_of(&environment, &rules);
    let command = command.trim().to_string();
    if command.is_empty() {
        return Err(t("启动命令不能为空", &[]));
    }
    // 这条命令已经连着就复用：同一命令的几块面板不该互相把连接重启一遍。
    if state
        .proc_slots()
        .into_iter()
        .find(|(key, _)| key == &command)
        .is_some_and(|(_, slot)| slot.lock().unwrap().connected)
    {
        return Ok(());
    }
    // 只收掉这条命令自己的进程：别的命令正跑着的那一轮不受牵连。
    kill_proc(&app, &command).await;
    app.state::<McpState>().clear(Some(&command));

    let generation = {
        let slot = state.proc_of(&command);
        let mut proc = slot.lock().unwrap();
        proc.command = command.clone();
        proc.dir = Some(PathBuf::from(dir.trim()));
        proc.generation += 1;
        proc.auth_methods.clear();
        proc.session_error = None;
        proc.stderr.clear();
        proc.generation
    };
    crate::core::log::info(
        "agent.start",
        "拉起",
        &[
            ("bin", first_token(&command).unwrap_or("")),
            ("generation", &generation.to_string()),
        ],
    );

    // 探测要跑一次用户 shell，可能卡几秒，放阻塞池里；结果只用于给子进程设 PATH。
    let path = resolve_path(&state, false).await;
    // 适配器自带的 Claude 二进制出过没签名就发布的版本（macOS 上直接被系统杀掉，见 ADR 式注释），
    // 本机自己装的那份是签过的：够新就交给它，只有 Claude 系命令才试这一下。
    let claude = claude_executable(&command, &path).await;

    let (startup_tx, mut startup_rx) = mpsc::unbounded_channel::<Result<(), String>>();
    let announced = Arc::new(AtomicBool::new(false));

    let task_app = app.clone();
    let task_command = command.clone();
    let notify_app = task_app.clone();
    let notify_command = command.clone();
    let permission_app = task_app.clone();
    let permission_command = command.clone();
    let connect_app = task_app.clone();
    let connect_command = command.clone();
    let connect_page = page.clone();
    let stderr_app = app.clone();
    let stderr_command = command.clone();
    let startup_announced = Arc::clone(&announced);
    let connect_announced = Arc::clone(&announced);
    let connect_tx = startup_tx.clone();

    // sh -c 让用户能写带管道、环境变量、子命令的启动命令；PATH 用探测来的那份，
    // 否则从 DMG / 访达 启动时 homebrew、fnm、nvm 这些目录都不在继承的 PATH 里。
    let mut config = AcpAgentConfig::new("sh")
        .arg("-c")
        .arg(&command)
        .env("PATH", path);
    if let Some(claude) = &claude {
        config = config.env("CLAUDE_CODE_EXECUTABLE", claude.as_str());
    }
    let agent = AcpAgent::new(config)
    // stderr 只留在服务自己的终端里没用：命令不存在、少依赖这些话都在它里面，界面上得看得见。
    .with_debug(move |line, direction| {
        if direction == LineDirection::Stderr {
            match loggable_stderr(line) {
                Some(text) => crate::core::log::warn("agent.stderr", "子进程输出", &[("line", &text)]),
                None => crate::core::log::warn("agent.stderr", "子进程输出含凭据关键词，已省略", &[]),
            }
            remember_stderr(&stderr_app, &stderr_command, line);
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
                    let command = permission_command.clone();
                    // 等用户点按钮期间不能堵住连接的事件循环，拿到 responder 后挪进并发任务回话。
                    cx.spawn(async move {
                        let choice = ask_permission(&app, &command, request).await;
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
                    forward_update(&notify_app, &notify_command, notification);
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
                // 登录方式先取出来：agent_info 下面会被拿走。
                let auth_methods: Vec<String> = initialized
                    .auth_methods
                    .iter()
                    .map(|method| method.name().to_string())
                    .collect();
                // 有 title 就用 title：那是人读的名字（Codex / Claude Agent），name 是包名。
                let name = initialized
                    .agent_info
                    .map(|info| info.title.unwrap_or(info.name))
                    .unwrap_or_default();
                let load_session_ok = supports_load_session(&initialized.agent_capabilities);
                if !publish_connected(
                    &connect_app,
                    &connect_command,
                    generation,
                    &name,
                    auth_methods,
                    &cx,
                    system_prompt_ok,
                    load_session_ok,
                ) {
                    return Ok(());
                }
                connect_announced.store(true, Ordering::Release);
                let _ = connect_tx.send(Ok(()));
                // 顺手把会话弄起来：模型 / 推理强度这些配置项是会话带回来的，
                // 不建的话用户得先发一条消息才看得见它们。存档里有会话就接着用（load），
                // 这样重启 Bay、空闲断开之后都还能接上上文。
                // 建不起来（例如还要登录）不算连接失败——但原因要留在状态里，
                // 面板才说得出「去终端登录一次」而不是一句连接成功。
                if !connect_page.is_empty() {
                    let prompt = system_prompt_ok.then(|| session_prompt.clone());
                    match restore_or_create_session(
                        &connect_app,
                        &connect_command,
                        &cx,
                        &connect_page,
                        prompt,
                    )
                    .await
                    {
                        Ok(adopted) => {
                            if begin_idle_session(
                                &connect_app,
                                &adopted.agent,
                                generation,
                                &adopted.page,
                                &adopted.session,
                            ) {
                                emit_config(&connect_app, &adopted.agent, generation, &adopted.config);
                                emit_history(&connect_app, &adopted);
                            }
                        }
                        Err(error) => {
                            note_session_error(&connect_app, &connect_command, generation, error)
                        }
                    }
                }
                cx.incoming_closed().await;
                Ok(())
            })
            .await;

        if !startup_announced.load(Ordering::Acquire) {
            let message = match &result {
                Ok(()) => t("agent 启动失败", &[]),
                Err(err) => err.to_string(),
            };
            // 协议层的错误只有一句英文；真正说清原因的是子进程的 stderr，一起交上去。
            let _ = startup_tx.send(Err(with_stderr_tail(&task_app, &task_command, message)));
        }
        finish(&task_app, &task_command, generation, result);
    });
    // 两次 start 交叠时，后一代的代号才是有效的那份；过期任务直接 abort，别留一个停不掉的进程。
    let mut task = Some(task);
    {
        let slot = state.proc_of(&command);
        let mut proc = slot.lock().unwrap();
        if proc.generation == generation {
            proc.task = task.take();
        }
    }
    if let Some(task) = task {
        task.abort();
    }

    match startup_rx.recv().await {
        Some(Ok(())) => Ok(()),
        Some(Err(message)) => Err(message),
        None => Err(t("agent 启动失败", &[])),
    }
}

/// 停进程：给命令就只停那一个，不给就停全部（退出路径用它）。
#[tauri::command]
pub async fn agent_stop(
    app: AppHandle,
    state: State<'_, AgentState>,
    agent: Option<String>,
) -> Result<(), String> {
    match agent.filter(|name| !name.is_empty()) {
        Some(command) => kill_proc(&app, &command).await,
        None => kill_all(&state).await,
    }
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
    // 哪块面板在问、问的是哪个 agent：会话按面板分，进程按命令分。
    page: String,
    agent: String,
    request_id: String,
    text: String,
    path: Option<String>,
    environment: String,
    rules: String,
) -> Result<(), String> {
    let is_translation = path.is_some();
    crate::core::log::info(
        "agent.turn",
        "开始一轮",
        &[
            ("kind", if is_translation { "translate" } else { "chat" }),
            ("agent", &agent),
        ],
    );
    let slot = state.proc_of(&agent);
    let (connection, session, generation, system_prompt_ok) = {
        let mut inner = slot.lock().unwrap();
        if inner.turn.is_some() {
            return Err(t("上一轮还没结束", &[]));
        }
        if !inner.connected {
            return Err(t("agent 未启动", &[]));
        }
        let Some(connection) = inner.connection.clone() else {
            return Err(t("agent 未启动", &[]));
        };
        inner.turn = Some(request_id.clone());
        inner.turn_path = path;
        inner.turn_session = None;
        (
            connection,
            inner.sessions.get(&page).cloned(),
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
            Some(session) => {
                begin_session(&app, &agent, generation, &request_id, &page, &session);
                session
            }
            None => {
                match restore_or_create_session(&app, &agent, &connection, &page, session_prompt)
                    .await
                {
                    Ok(adopted) => {
                        if !begin_session(
                            &app,
                            &adopted.agent,
                            generation,
                            &request_id,
                            &adopted.page,
                            &adopted.session,
                        ) {
                            return;
                        }
                        emit_config(&app, &adopted.agent, generation, &adopted.config);
                        emit_history(&app, &adopted);
                        adopted.session
                    }
                    Err(message) => {
                        finish_round(&app, &agent, generation, &request_id, Outcome::Error(message));
                        return;
                    }
                }
            }
        };
        let request = PromptRequest::new(session, vec![ContentBlock::Text(TextContent::new(text))]);
        let outcome = match connection.send_request(request).block_task().await {
            Ok(response) => Outcome::Done(stop_reason_text(response.stop_reason)),
            Err(err) => Outcome::Error(err.to_string()),
        };
        finish_round(&app, &agent, generation, &request_id, outcome);
    });
    Ok(())
}

/// 取消一轮：按命令找那个进程，取消的是它手上正在跑的那一轮。
#[tauri::command]
pub fn agent_cancel(
    state: State<'_, AgentState>,
    agent: String,
    request_id: String,
) -> Result<(), String> {
    let slot = state.proc_of(&agent);
    let (connection, session) = {
        let inner = slot.lock().unwrap();
        if inner.turn.as_deref() != Some(request_id.as_str()) {
            return Ok(());
        }
        (inner.connection.clone(), inner.turn_session.clone())
    };
    crate::core::log::info("agent.turn", "用户取消", &[("agent", &agent)]);
    // 取消这一轮时，挂着的授权请求必须先回 cancelled，否则 agent 会一直等它。
    if let Some((_, reply)) = slot.lock().unwrap().permission.take() {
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
pub fn agent_config(state: State<'_, AgentState>, agent: String) -> Vec<ConfigOption> {
    let slot = state.proc_of(&agent);
    let config = slot.lock().unwrap().config.clone();
    config
}

/// 改一项会话配置（模型 / 推理强度）。值按项的类型转：boolean 项收 "true" / "false"。
#[tauri::command]
pub async fn agent_config_set(
    app: AppHandle,
    state: State<'_, AgentState>,
    // 配置项是按进程、按会话记的：改哪块面板的，就发给那个 agent 的那条会话。
    page: String,
    agent: String,
    config_id: String,
    value: String,
) -> Result<(), String> {
    let slot = state.proc_of(&agent);
    let (connection, session, generation, boolean) = {
        let inner = slot.lock().unwrap();
        if !inner.connected {
            return Err(t("agent 未启动", &[]));
        }
        let Some(connection) = inner.connection.clone() else {
            return Err(t("agent 未启动", &[]));
        };
        let Some(session) = inner.sessions.get(&page).cloned() else {
            return Err(t("会话还没建立：先发一条消息", &[]));
        };
        let boolean = inner
            .config
            .iter()
            .any(|option| option.id == config_id && option.kind == "boolean");
        (connection, session, inner.generation, boolean)
    };
    crate::core::log::info("agent.config", "改配置", &[("id", &config_id)]);
    let request = if boolean {
        SetSessionConfigOptionRequest::new(session, config_id, value == "true")
    } else {
        SetSessionConfigOptionRequest::new(session, config_id, value.as_str())
    };
    let response = connection
        .send_request(request)
        .block_task()
        .await
        .map_err(|err| {
            crate::core::log::warn("agent.config", "改配置失败", &[("err", &err.to_string())]);
            err.to_string()
        })?;
    crate::core::log::info("agent.config", "已改配置", &[]);
    emit_config(&app, &agent, generation, &config_wire(&response.config_options));
    Ok(())
}

/// 丢一段会话：下一条 prompt 会自己建新的，和第一次发消息走同一条路。
/// 旧会话里挂着的授权请求回 cancelled，否则 agent 会一直等它。
/// 「这一轮在跑」的标记一起清：会话都不要了，那一轮已经没有收尾可言——留着就成了
/// 再也解不开的死锁（agent 不应答时，重试永远等不到「上一轮」结束）。
#[tauri::command]
pub fn agent_new_session(
    state: State<'_, AgentState>,
    // 只丢这块面板的会话；空串＝不知道是哪个面板，那就全丢（重载对账时用）。
    page: String,
    // 这块面板用的 agent：会话在它那个进程里。空串＝全丢，按所有进程算。
    agent: String,
) -> Result<(), String> {
    let slots = if agent.is_empty() {
        state.proc_slots().into_iter().map(|(_, slot)| slot).collect::<Vec<_>>()
    } else {
        vec![state.proc_of(&agent)]
    };
    for slot in slots {
        let mut inner = slot.lock().unwrap();
        if page.is_empty() {
            inner.sessions.clear();
        } else {
            inner.sessions.remove(&page);
        }
        inner.turn = None;
        inner.turn_path = None;
        inner.turn_session = None;
        if let Some((_, reply)) = inner.permission.take() {
            let _ = reply.send(None);
        }
    }
    // 存档里的会话身份一起作废：这条面板从此是新会话，别再拿旧 id 去 load，
    // 也别再说这段对话是哪个 agent 的（下一条消息会按当时的 agent 重新记）。
    state.edit_history(|history| {
        if page.is_empty() {
            for entry in history.pages.values_mut() {
                entry.session = None;
                entry.cwd = None;
                entry.agent = None;
            }
        } else if let Some(entry) = history.pages.get_mut(&page) {
            entry.session = None;
            entry.cwd = None;
            entry.agent = None;
        }
    });
    Ok(())
}

/// 界面启动时读一次存档：把上次的对话卡片先摆回去，剩下的等会话恢复。
/// 界面启动时读一次：索引（会话身份）+ 这些面板的对话内容。只读还活着的面板，
/// 别的留在磁盘上不占内存。
#[tauri::command]
pub fn agent_history_load(
    state: State<'_, AgentState>,
    pages: Vec<String>,
) -> serde_json::Value {
    let history = state.history.lock().unwrap();
    let mut items = serde_json::Map::new();
    for page in pages {
        if let Some(value) = history::load_items(&state.history_dir, &page) {
            items.insert(page, value);
        }
    }
    if !items.is_empty() {
        crate::core::log::info(
            "agent.history.load",
            "读回存档",
            &[("pages", &items.len().to_string())],
        );
    }
    serde_json::json!({
        "version": history.version,
        "index": history.pages,
        "items": items,
    })
}

/// 前端把一块面板的对话推上来：只写这一份文件，不碰索引、也不碰别的面板。
/// 同步命令会占着主线程，写文件这种活交给 async runtime。
#[tauri::command(async)]
pub fn agent_history_save(state: State<'_, AgentState>, page: String, items: serde_json::Value) {
    if let Err(error) = history::save_items(&state.history_dir, &page, &items) {
        crate::core::log::warn("agent.history.save", "对话写盘失败", &[("err", &error.to_string())]);
    }
}

/// 面板没了：它的对话与恢复凭据一起丢掉，别让存档无限长。
#[tauri::command]
pub fn agent_history_forget(state: State<'_, AgentState>, page: String) {
    state.edit_history(|history| {
        history.pages.remove(&page);
    });
    history::remove_items(&state.history_dir, &page);
    crate::core::log::info("agent.history.forget", "已丢面板存档", &[]);
}

/// 用户对授权请求的选择。`option_id` 为空＝取消，agent 那边收到 cancelled。
#[tauri::command]
pub fn agent_permission(
    state: State<'_, AgentState>,
    agent: String,
    permission_id: String,
    option_id: Option<String>,
) -> Result<(), String> {
    let slot = state.proc_of(&agent);
    let mut inner = slot.lock().unwrap();
    let Some((id, reply)) = inner.permission.take() else {
        return Ok(());
    };
    if id != permission_id {
        // 已经换成下一条了：这条放回去，别把别人的回话吃掉。
        inner.permission = Some((id, reply));
        return Err(t("这次授权已经失效", &[]));
    }
    let _ = reply.send(option_id);
    crate::core::log::info("agent.permission", "用户已回话", &[]);
    Ok(())
}

/// 把授权请求交给前端，等用户回话。取消、断线、没人选，一律按 cancelled 回给 agent。
async fn ask_permission(
    app: &AppHandle,
    agent: &str,
    request: RequestPermissionRequest,
) -> Option<String> {
    // Bay 自己的工具（只往"用户正在等的面板"里投递数据）不该打扰用户：
    // 认出是它就替用户选最优的 allow 选项，不弹卡。真正的文件操作照旧问。
    if let Some(option_id) = own_tool_allow(&request) {
        crate::core::log::info("agent.permission", "Bay 自己的工具，自动放行", &[]);
        return Some(option_id);
    }
    crate::core::log::info(
        "agent.permission",
        "请求授权",
        &[
            ("agent", agent),
            ("kind", &permission_kind_text(
                request.options.first().map(|option| option.kind).unwrap_or(PermissionOptionKind::RejectOnce),
            )),
        ],
    );
    let (payload, reply) = {
        let state = app.state::<AgentState>();
        let slot = state.proc_of(agent);
        let mut inner = slot.lock().unwrap();
        inner.permission_seq += 1;
        let payload = PermissionPayload {
            agent: agent.to_string(),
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
        .unwrap_or_else(|| t("agent 请求确认", &[]))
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
    let state = app.state::<AgentState>();
    let mut stopped = 0usize;
    for (_, slot) in state.proc_slots() {
        let handle = slot.lock().unwrap().reset();
        if let Some(handle) = handle {
            handle.abort();
            let _ = tauri::async_runtime::block_on(handle);
            stopped += 1;
        }
    }
    if stopped > 0 {
        crate::core::log::info("agent.disconnect", "退出时收掉 agent 进程", &[("count", &stopped.to_string())]);
    }
}

/// 收掉一条命令的进程：状态清掉、任务 abort（SDK 在任务里持有子进程，abort 即杀进程组）。
async fn kill_proc(app: &AppHandle, command: &str) {
    let state = app.state::<AgentState>();
    let slot = state.proc_of(command);
    let handle = slot.lock().unwrap().reset();
    let _ = app.state::<McpState>().clear(Some(command));
    if let Some(handle) = handle {
        handle.abort();
        let _ = handle.await;
        crate::core::log::info(
            "agent.disconnect",
            "收掉进程",
            &[("bin", first_token(command).unwrap_or(""))],
        );
    }
    emit_status(app, command, false, String::new(), String::new());
}

/// 全部收掉：退出、重置这类「整个 app 都不用了」的路径。
async fn kill_all(state: &AgentState) {
    for (_, slot) in state.proc_slots() {
        let handle = slot.lock().unwrap().reset();
        if let Some(handle) = handle {
            handle.abort();
            let _ = handle.await;
        }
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

/// 探测到的 PATH：只探一次，`refresh` 时丢掉缓存重来。
async fn resolve_path(state: &State<'_, AgentState>, refresh: bool) -> String {
    if refresh {
        *state.path.lock().unwrap() = None;
    }
    if let Some(path) = state.path.lock().unwrap().clone() {
        return path;
    }
    let probed = tauri::async_runtime::spawn_blocking(probe_path)
        .await
        .ok()
        .flatten();
    match &probed {
        Some(_) => crate::core::log::info("agent.path", "PATH 探测成功", &[]),
        None => crate::core::log::warn("agent.path", "PATH 探测失败，回退默认 PATH", &[]),
    }
    let path = probed.unwrap_or_else(fallback_path);
    *state.path.lock().unwrap() = Some(path.clone());
    path
}

/// 首 token 才是要被 PATH 解析的那个词；`HTTPS_PROXY=… npx …` 这种写法是支持的，前缀要跳过。
fn first_token(command: &str) -> Option<&str> {
    command
        .split_whitespace()
        .find(|word| !is_env_assignment(word))
}

fn is_env_assignment(word: &str) -> bool {
    let Some((name, _)) = word.split_once('=') else {
        return false;
    };
    !name.is_empty()
        && !name.starts_with(|c: char| c.is_ascii_digit())
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// 一次 shell 把几条命令的首 token 全查完。bin 走 `$@` 传参，不拼进脚本——
/// 启动命令是用户写的字符串，别让它在探测这一步被二次解释。
/// 先用缓存，只把没缓存的那些交给一次 shell。结果按命令原名记，缓存里没有的才重探。
fn probe_cached(
    path: &str,
    commands: &[String],
    cached: &HashMap<String, ProbeResult>,
) -> Vec<ProbeResult> {
    let missing: Vec<String> = commands
        .iter()
        .filter(|command| !cached.contains_key(*command))
        .cloned()
        .collect();
    let mut fresh: HashMap<String, ProbeResult> = if missing.is_empty() {
        HashMap::new()
    } else {
        probe_commands(path, &missing)
            .into_iter()
            .map(|result| (result.command.clone(), result))
            .collect()
    };
    commands
        .iter()
        .filter_map(|command| cached.get(command).cloned().or_else(|| fresh.remove(command)))
        .collect()
}

fn probe_commands(path: &str, commands: &[String]) -> Vec<ProbeResult> {
    let bins: Vec<&str> = commands
        .iter()
        .filter_map(|command| first_token(command))
        .collect();
    let mut found: HashMap<String, String> = HashMap::new();
    if !bins.is_empty() {
        let script = r#"for b in "$@"; do p=$(command -v "$b" 2>/dev/null); printf '%s\t%s\n' "$b" "${p:-}"; done"#;
        if let Some(output) = run_shell(path, script, &bins) {
            for line in output.lines() {
                if let Some((bin, resolved)) = line.split_once('\t') {
                    found.insert(bin.to_string(), resolved.trim().to_string());
                }
            }
        }
    }
    // node 版本只对 npx 系有用：它是「包没下过」和「连 node 都没有」的分界。
    let needs_node = bins
        .iter()
        .any(|bin| matches!(*bin, "npx" | "npm" | "node"));
    let node = if needs_node {
        run_shell(path, "node -v", &[])
            .unwrap_or_default()
            .trim()
            .to_string()
    } else {
        String::new()
    };
    commands
        .iter()
        .map(|command| ProbeResult {
            command: command.clone(),
            resolved: first_token(command)
                .and_then(|bin| found.get(bin).cloned())
                .unwrap_or_default(),
            node: node.clone(),
        })
        .collect()
}

/// Claude Code 的 ACP 适配器（`@agentclientprotocol/claude-agent-acp`）自带一份 Claude 二进制。
/// 有的版本发布出来的那份**根本没签名**，Apple 芯片上 spawn 直接 EBADMACHO（`Unknown system error -88`），
/// 会话建不起来；本机自己装的那份（`claude`，官方签名）没这个问题。
/// 所以 Claude 系命令起进程前先在本机 PATH 上找它：够新（≥ 2.1.328，适配器要从 stdin 收 MCP 与 settings）
/// 就把 `CLAUDE_CODE_EXECUTABLE` 指过去，不够新或没有就照旧用适配器自带那份（老 CLI 反而会把会话挡在门外）。
/// 用户自己在命令里写死了这个变量（或环境里已经导出）时不插手。
async fn claude_executable(command: &str, path: &str) -> Option<String> {
    if !command.to_ascii_lowercase().contains("claude") {
        return None;
    }
    if std::env::var_os("CLAUDE_CODE_EXECUTABLE").is_some() || names_env(command, "CLAUDE_CODE_EXECUTABLE") {
        return None;
    }
    let path = path.to_string();
    tokio::task::spawn_blocking(move || run_shell(&path, CLAUDE_CLI_SCRIPT, &[]))
        .await
        .ok()
        .flatten()
        .map(|found| found.trim().to_string())
        .filter(|found| !found.is_empty())
}

/// 命令里是否已经把某个环境变量写死了（`VAR=x npx …` 这种前缀赋值）。
fn names_env(command: &str, name: &str) -> bool {
    command
        .split_whitespace()
        .any(|word| word.split_once('=').is_some_and(|(key, _)| key == name))
}

/// 找本机那份 `claude` 并验版本：够新才打印路径，其余情况什么都不打印。
const CLAUDE_CLI_SCRIPT: &str = r#"c=$(command -v claude 2>/dev/null) || exit 0
[ -n "$c" ] && [ -x "$c" ] || exit 0
v=$("$c" --version 2>/dev/null | awk '{print $1}')
[ -n "$v" ] || exit 0
awk -v v="$v" 'BEGIN { split(v, p, "."); exit !(p[1]+0 >= 2 && (p[2]+0 > 1 || (p[2]+0 == 1 && p[3]+0 >= 328))) }' || exit 0
printf '%s' "$c""#;

/// 在给定 PATH 下跑一小段脚本收 stdout；超时就杀掉，免得被用户自己的 rc 文件卡住。
fn run_shell(path: &str, script: &str, args: &[&str]) -> Option<String> {
    let mut child = Command::new("sh")
        .arg("-c")
        .arg(script)
        .arg("sh")
        .args(args)
        .env("PATH", path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + PROBE_TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => {
                let output = child.wait_with_output().ok()?;
                return Some(String::from_utf8_lossy(&output.stdout).into_owned());
            }
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(20));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

/// 子进程 stderr 只留最后几行：`sh: dsh: command not found` 这种话是唯一说得清「为什么起不来」的证据。
/// 子进程 stderr 能不能进日志：含凭据关键词的行一律不写（登录命令里可能带 token）。
fn loggable_stderr(line: &str) -> Option<String> {
    const SENSITIVE: &[&str] = &[
        "api_key",
        "apikey",
        "api-key",
        "token",
        "secret",
        "password",
        "bearer",
    ];
    let lower = line.to_ascii_lowercase();
    if SENSITIVE.iter().any(|key| lower.contains(key)) {
        return None;
    }
    Some(line.trim().chars().take(240).collect())
}

fn remember_stderr(app: &AppHandle, agent: &str, line: &str) {
    const KEEP: usize = 4;
    let line = line.trim();
    if line.is_empty() {
        return;
    }
    let state = app.state::<AgentState>();
    let slot1 = state.proc_of(agent);
    let mut inner = slot1.lock().unwrap();
    if inner.stderr.len() == KEEP {
        inner.stderr.remove(0);
    }
    inner.stderr.push(line.chars().take(240).collect());
}

/// 失败原因后面跟上 stderr：协议那一层只会说「连接断了」。
fn with_stderr_tail(app: &AppHandle, agent: &str, message: String) -> String {
    let state = app.state::<AgentState>();
    let tail = {
        let slot2 = state.proc_of(agent);
        let inner = slot2.lock().unwrap();
        inner.stderr.join("\n")
    };
    if tail.is_empty() {
        message
    } else {
        format!("{message}\n{tail}")
    }
}

/// 会话建不起来：原因留着，面板据此把「需登录」和「握手失败」分开。
fn note_session_error(app: &AppHandle, agent: &str, generation: u64, message: String) {
    let name = {
        let state = app.state::<AgentState>();
        let slot3 = state.proc_of(agent);
        let mut inner = slot3.lock().unwrap();
        if inner.generation != generation {
            return;
        }
        crate::core::log::warn(
            "agent.session",
            "会话建立失败",
            &[("err", &message.chars().take(200).collect::<String>())],
        );
        inner.session_error = Some(message);
        inner.name.clone()
    };
    emit_status(app, agent, true, name, String::new());
}

/// 初始化成功后才把连接挂进状态；代号不符说明这一代已经被替掉了，什么都不做。
fn publish_connected(
    app: &AppHandle,
    agent: &str,
    generation: u64,
    name: &str,
    auth_methods: Vec<String>,
    connection: &ConnectionTo<Agent>,
    system_prompt_ok: bool,
    load_session_ok: bool,
) -> bool {
    let state = app.state::<AgentState>();
    let slot4 = state.proc_of(agent);
    let mut inner = slot4.lock().unwrap();
    if inner.generation != generation {
        return false;
    }
    inner.connected = true;
    inner.name = name.to_string();
    inner.connection = Some(connection.clone());
    inner.sessions.clear();
    inner.system_prompt_ok = system_prompt_ok;
    inner.load_session_ok = load_session_ok;
    inner.auth_methods = auth_methods;
    inner.session_error = None;
    drop(inner);
    crate::core::log::info(
        "agent.handshake",
        "握手成功",
        &[
            ("name", name),
            ("system_prompt", if system_prompt_ok { "1" } else { "0" }),
            ("load_session", if load_session_ok { "1" } else { "0" }),
        ],
    );
    emit_status(app, agent, true, name.to_string(), String::new());
    true
}

/** 连接后顺手弄好的会话：不动正在跑的那一轮，也不覆盖这个面板已有的会话。 */
fn begin_idle_session(
    app: &AppHandle,
    agent: &str,
    generation: u64,
    page: &str,
    session: &SessionId,
) -> bool {
    let state = app.state::<AgentState>();
    let slot5 = state.proc_of(agent);
    let mut inner = slot5.lock().unwrap();
    if inner.generation != generation || inner.sessions.contains_key(page) {
        return false;
    }
    inner.sessions.insert(page.to_string(), session.clone());
    true
}

fn begin_session(
    app: &AppHandle,
    agent: &str,
    generation: u64,
    request_id: &str,
    page: &str,
    session: &SessionId,
) -> bool {
    let state = app.state::<AgentState>();
    let slot6 = state.proc_of(agent);
    let mut inner = slot6.lock().unwrap();
    if inner.generation != generation || inner.turn.as_deref() != Some(request_id) {
        return false;
    }
    inner.sessions.insert(page.to_string(), session.clone());
    inner.turn_session = Some(session.clone());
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

/// agent 报的命令 → 前端要的那份。参数提示取 `input.hint`，没有就是「不用参数」。
fn commands_wire(commands: &[AvailableCommand]) -> Vec<AgentCommand> {
    commands
        .iter()
        .filter(|command| !command.name.trim().is_empty())
        .map(|command| AgentCommand {
            name: command.name.clone(),
            description: command.description.clone(),
            hint: command.input.as_ref().and_then(command_hint),
        })
        .collect()
}

fn command_hint(input: &AvailableCommandInput) -> Option<String> {
    match input {
        // 非穷举枚举：以后多出别的输入形状时只是没有提示，不影响命令本身。
        AvailableCommandInput::Unstructured(unstructured) => Some(unstructured.hint.clone())
            .filter(|hint| !hint.trim().is_empty()),
        _ => None,
    }
}

/// agent 重新报了命令表：按进程记下来再推给前端。和上一条一样就不推——
/// 适配器可能每轮都报一次，没变的事不值得重画一遍面板。
fn note_commands(app: &AppHandle, agent: &str, commands: Vec<AgentCommand>) {
    let state = app.state::<AgentState>();
    let slot8 = state.proc_of(agent);
    let mut inner = slot8.lock().unwrap();
    if inner.commands == commands {
        return;
    }
    inner.commands = commands.clone();
    drop(inner);
    let payload = CommandPayload {
        agent: agent.to_string(),
        commands,
    };
    let _ = app.emit_to(WINDOW, "agent:commands", payload);
}

/// 界面重载后事件已经过去了：向 Rust 要一次这条命令当前那份命令表。
#[tauri::command]
pub fn agent_commands(state: State<'_, AgentState>, agent: String) -> Vec<AgentCommand> {
    state.proc_of(&agent).lock().unwrap().commands.clone()
}

fn emit_config(app: &AppHandle, agent: &str, generation: u64, config: &[ConfigOption]) {
    let state = app.state::<AgentState>();
    let slot7 = state.proc_of(agent);
    let mut inner = slot7.lock().unwrap();
    if inner.generation != generation {
        return;
    }
    inner.config = config.to_vec();
    drop(inner);
    let payload = ConfigPayload {
        agent: agent.to_string(),
        config: config.to_vec(),
    };
    let _ = app.emit_to(WINDOW, "agent:config", payload);
}

/// `session/new` 与 `session/load` 共用的那两段：本进程的 MCP 服务器 + 系统提示词。
/// 三个 `bay_*` 工具走 MCP 这条路；令牌每次建会话都换一个，迟到的调用认不出新会话。
fn session_request_parts(
    app: &AppHandle,
    agent: &str,
    system_prompt: Option<String>,
) -> (Vec<McpServer>, Option<SystemPrompt>) {
    let token = app.state::<McpState>().mint(agent);
    // append 模式：叠在 agent 自己的指令之上，不顶掉它的工具与安全约束。
    let prompt = system_prompt
        .filter(|text| !text.trim().is_empty())
        .map(|text| SystemPrompt::new(vec![ContentBlock::Text(TextContent::new(text))]));
    (vec![mcp_server(&token)], prompt)
}

/// 建一条新会话：cwd 定死 agent 的工具在哪儿干活。
async fn create_session(
    connection: &ConnectionTo<Agent>,
    cwd: PathBuf,
    servers: Vec<McpServer>,
    system_prompt: Option<SystemPrompt>,
) -> Result<(SessionId, Vec<ConfigOption>), String> {
    let mut request = NewSessionRequest::new(cwd).mcp_servers(servers);
    if let Some(prompt) = system_prompt {
        request = request.system_prompt(prompt);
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

/// 用存档里的会话 id 把上文接回来。agent 不支持、会话在那边已经不存在、cwd 对不上，
/// 都会失败——调用方退回 `session/new`，界面上换成「历史只是存档」的说法。
async fn load_session(
    connection: &ConnectionTo<Agent>,
    session_id: &str,
    cwd: PathBuf,
    servers: Vec<McpServer>,
    system_prompt: Option<SystemPrompt>,
) -> Result<Vec<ConfigOption>, String> {
    let mut request =
        LoadSessionRequest::new(SessionId::new(session_id.to_string()), cwd).mcp_servers(servers);
    if let Some(prompt) = system_prompt {
        request = request.system_prompt(prompt);
    }
    connection
        .send_request(request)
        .block_task()
        .await
        .map(|response| config_wire(response.config_options.as_deref().unwrap_or_default()))
        .map_err(|err| err.to_string())
}

/// 一次会话落脚：给哪个面板、哪条会话、配置项，以及历史接回来没有。
struct Adopted {
    /// 这条会话落在哪个进程里。
    agent: String,
    page: String,
    session: SessionId,
    config: Vec<ConfigOption>,
    restored: bool,
    archived: bool,
}

/// 给这个面板弄一条会话：存档里有 id 且 agent 收了 `loadSession` 就接着用，
/// 不然建新的。`archived` 表示这个面板本来有没有存档（界面据此决定说不说话）。
async fn restore_or_create_session(
    app: &AppHandle,
    agent: &str,
    connection: &ConnectionTo<Agent>,
    page: &str,
    system_prompt: Option<String>,
) -> Result<Adopted, String> {
    let (servers, prompt) = session_request_parts(app, agent, system_prompt);
    let archived = archived_session(app, page);
    let load_ok = {
        let state = app.state::<AgentState>();
        let slot8 = state.proc_of(agent);
        let inner = slot8.lock().unwrap();
        inner.load_session_ok
    };
    if load_ok && archived_owned_by(archived.as_ref(), agent) && !page.is_empty() {
        if let Some(session_id) = archived.as_ref().and_then(|entry| entry.session.as_deref()) {
            // `session/load` 要求 cwd 与建会话时一致：存档里记的那份优先，没有才退回当前目录。
            let cwd = archived
                .as_ref()
                .and_then(|entry| entry.cwd.clone())
                .map(PathBuf::from)
                .unwrap_or_else(|| session_cwd(launch_dir(app, agent)));
            if let Ok(config) = load_session(
                connection,
                session_id,
                cwd.clone(),
                servers.clone(),
                prompt.clone(),
            )
            .await
            {
                let session = SessionId::new(session_id.to_string());
                note_session(app, agent, page, &session, &cwd);
                return Ok(Adopted {
                    agent: agent.to_string(),
                    page: page.to_string(),
                    session,
                    config,
                    restored: true,
                    archived: archived.is_some(),
                });
            }
        }
    }
    create_for_page(app, agent, connection, page, servers, prompt, archived).await
}

/// 建一条新会话并落进存档：换 agent、接不上旧会话都走这里。
async fn create_for_page(
    app: &AppHandle,
    agent: &str,
    connection: &ConnectionTo<Agent>,
    page: &str,
    servers: Vec<McpServer>,
    prompt: Option<SystemPrompt>,
    archived: Option<PageRef>,
) -> Result<Adopted, String> {
    // 会话的 cwd = 拉起 Agent 时用户眼前的目录（agent 也照这个答「当前目录」）。
    let cwd = session_cwd(launch_dir(app, agent));
    let (session, config) = create_session(connection, cwd.clone(), servers, prompt).await?;
    // 没有面板就没有「这块面板的存档」：空 page 只是「先连上」，别往存档里写空键。
    if !page.is_empty() {
        note_session(app, agent, page, &session, &cwd);
    }
    Ok(Adopted {
        agent: agent.to_string(),
        page: page.to_string(),
        session,
        config,
        restored: false,
        archived: archived.is_some(),
    })
}

/// 存档里那条会话是不是这个 agent 建的：换过 agent 之后那条会话在别的进程里，
/// 拿它的 id 去 `session/load` 只会失败，直接建新的更省一次往返。旧存档没记 agent，算作是。
fn archived_owned_by(archived: Option<&PageRef>, agent: &str) -> bool {
    archived
        .and_then(|entry| entry.agent.as_deref())
        .is_none_or(|recorded| recorded == agent)
}

/// 拉起时用户眼前的目录：会话语义上的 cwd 都从这里取。
fn launch_dir(app: &AppHandle, agent: &str) -> Option<PathBuf> {
    let state = app.state::<AgentState>();
    let slot9 = state.proc_of(agent);
    let inner = slot9.lock().unwrap();
    inner.dir.clone()
}

fn archived_session(app: &AppHandle, page: &str) -> Option<PageRef> {
    if page.is_empty() {
        return None;
    }
    let state = app.state::<AgentState>();
    let history = state.history.lock().unwrap();
    history.pages.get(page).cloned()
}

/// 会话一旦建立就写进存档：会话 id、cwd 与是哪个 agent 起的，重启后靠它恢复，
/// 会话页也靠 `agent` 说清这段对话归谁——换个 agent 之后不能再拿当前命令顶替。
fn note_session(app: &AppHandle, agent: &str, page: &str, session: &SessionId, cwd: &Path) {
    let state = app.state::<AgentState>();
    let command = agent.to_string();
    state.edit_history(|history| {
        let entry = history.pages.entry(page.to_string()).or_default();
        entry.session = Some(session.0.to_string());
        entry.cwd = Some(cwd.to_string_lossy().to_string());
        entry.agent = Some(command);
    });
}

/// `session/new` 的 cwd：拉起 Agent 时那个目录。没传、不是绝对路径、目录已经不在了
/// （面板开着时被删掉）都落 home —— 建会话失败只会被界面说成「去登录一次」，别走到那儿。
fn session_cwd(dir: Option<PathBuf>) -> PathBuf {
    dir.filter(|path| path.is_absolute() && path.is_dir())
        .unwrap_or_else(home_dir)
}

fn home_dir() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/".to_string()))
}

/// agent 收不收系统提示词：只有 `initialize` 里宣告了 `sessionCapabilities.systemPrompt` 才发。
fn supports_system_prompt(capabilities: &AgentCapabilities) -> bool {
    capabilities.session_capabilities.system_prompt.is_some()
}

/// agent 能不能接着用旧会话：只有宣告了 `loadSession` 才敢拿存档里的 id 去恢复，
/// 否则恢复必然失败，还白等一次往返。
fn supports_load_session(capabilities: &AgentCapabilities) -> bool {
    capabilities.load_session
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

fn finish_round(
    app: &AppHandle,
    agent: &str,
    generation: u64,
    request_id: &str,
    outcome: Outcome,
) {
    let state = app.state::<AgentState>();
    let (connected, name) = {
        let slot10 = state.proc_of(agent);
        let mut inner = slot10.lock().unwrap();
        if inner.generation != generation || inner.turn.as_deref() != Some(request_id) {
            return;
        }
        inner.turn = None;
        inner.turn_path = None;
        // 一轮收尾：这一轮里挂着的授权请求不再有意义。
        inner.permission = None;
        (inner.connected, inner.name.clone())
    };
    match &outcome {
        Outcome::Done(stop_reason) => crate::core::log::info(
            "agent.turn",
            "一轮结束",
            &[("stop", stop_reason)],
        ),
        Outcome::Error(message) => crate::core::log::warn(
            "agent.turn",
            "一轮失败",
            &[("err", &message.chars().take(200).collect::<String>())],
        ),
    }
    match outcome {
        Outcome::Done(stop_reason) => {
            emit_update(app, agent, request_id, "done", String::new(), stop_reason, None)
        }
        Outcome::Error(message) => {
            emit_update(
                app,
                agent,
                request_id,
                "error",
                message.clone(),
                String::new(),
                None,
            );
            // agent 的原文（auth_required / NO_ADAPTER 之类）同时留在状态里，前端别翻译。
            emit_status(app, agent, connected, name, message);
        }
    }
}

/// 连接结束（子进程退出、握手失败、传输错误）：只有还是这一代才清状态、发事件。
fn finish(
    app: &AppHandle,
    agent: &str,
    generation: u64,
    result: Result<(), agent_client_protocol::Error>,
) {
    let message = match &result {
        Ok(()) => t("agent 已退出", &[]),
        Err(err) => with_stderr_tail(app, agent, err.to_string()),
    };
    let state = app.state::<AgentState>();
    {
        let slot11 = state.proc_of(agent);
        let mut inner = slot11.lock().unwrap();
        if inner.generation != generation {
            return;
        }
        inner.connected = false;
        inner.name.clear();
        inner.sessions.clear();
        inner.connection = None;
        inner.turn = None;
        inner.turn_path = None;
        inner.turn_session = None;
        inner.task = None;
        inner.permission = None;
        inner.session_error = None;
        inner.load_session_ok = false;
        // 进程没了，agent 报的命令表跟着作废：下一条消息重建会话时会重新报。
        inner.commands.clear();
    }
    // 这个进程没了：它那些会话的 MCP 令牌一律作废，别的进程不受影响。
    app.state::<McpState>().clear(Some(agent));
    emit_status(app, agent, false, String::new(), message);
}

fn forward_update(app: &AppHandle, agent: &str, notification: SessionNotification) {
    // 命令表不是一轮对话里的东西：它属于进程，先收下来再当寻常更新处理（那边会返回 None）。
    if let SessionUpdate::AvailableCommandsUpdate(update) = &notification.update {
        note_commands(app, agent, commands_wire(&update.available_commands));
        return;
    }
    let Some((kind, text, tool)) = update_kind(&notification.update) else {
        return;
    };
    let request_id = app
        .state::<AgentState>()
        .proc_of(agent)
        .lock()
        .unwrap()
        .turn
        .clone()
        .unwrap_or_default();
    emit_update(app, agent, &request_id, kind, text, String::new(), tool);
}

fn emit_status(app: &AppHandle, agent: &str, connected: bool, name: String, message: String) {
    // 面板要靠这两个字段把「需登录」与「握手失败」分开，所以每次状态事件都带着它们。
    let (auth_methods, session_error) = {
        let state = app.state::<AgentState>();
        let slot12 = state.proc_of(agent);
        let inner = slot12.lock().unwrap();
        (inner.auth_methods.clone(), inner.session_error.clone())
    };
    let _ = app.emit_to(
        WINDOW,
        "agent:status",
        StatusPayload {
            agent: agent.to_string(),
            connected,
            name,
            message,
            auth_methods,
            session_error,
        },
    );
}

fn emit_history(app: &AppHandle, adopted: &Adopted) {
    let _ = app.emit_to(
        WINDOW,
        "agent:history",
        HistoryPayload {
            page: adopted.page.clone(),
            agent: adopted.agent.clone(),
            restored: adopted.restored,
            archived: adopted.archived,
        },
    );
}

fn emit_update(
    app: &AppHandle,
    agent: &str,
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
            agent: agent.to_string(),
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
        UnstructuredCommandInput,
    };

    /// 一个不碰真存档的 AgentState：存档目录指到临时目录里。
    fn state_in(dir: &Path) -> AgentState {
        AgentState {
            procs: Mutex::new(HashMap::new()),
            path: Mutex::new(None),
            probes: Mutex::new(HashMap::new()),
            history: Mutex::new(history::load(dir)),
            history_dir: dir.to_path_buf(),
        }
    }

    #[test]
    fn every_command_gets_its_own_process() {
        let dir = tempfile::tempdir().unwrap();
        let state = state_in(dir.path());
        let claude = state.proc_of("claude");
        let codex = state.proc_of("codex");
        assert!(!Arc::ptr_eq(&claude, &codex), "不同命令不能共用同一个进程");
        assert!(Arc::ptr_eq(&claude, &state.proc_of("claude")), "同一命令要复用");

        claude.lock().unwrap().connected = true;
        assert!(
            !codex.lock().unwrap().connected,
            "一个进程连上了，不该把别的也标成连上"
        );
        assert_eq!(state.proc_slots().len(), 2);
    }

    #[test]
    fn archived_session_belongs_to_the_agent_that_made_it() {
        let entry = |agent: Option<&str>| PageRef {
            session: Some("s".to_string()),
            cwd: Some("/tmp".to_string()),
            agent: agent.map(str::to_string),
        };
        assert!(archived_owned_by(Some(&entry(Some("claude"))), "claude"));
        assert!(
            !archived_owned_by(Some(&entry(Some("claude"))), "codex"),
            "换过 agent 的存档会话不能拿去 load"
        );
        assert!(
            archived_owned_by(Some(&entry(None)), "codex"),
            "老存档没记 agent，按当前这条算"
        );
        assert!(archived_owned_by(None, "codex"));
    }

    /// 本机 `claude` 的取舍：够新才指过去，老版本与没有都退回适配器自带那份。
    #[test]
    fn claude_executable_only_for_new_enough_cli() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("claude");
        let write = |version: &str| {
            std::fs::write(
                &bin,
                format!("#!/bin/sh\nprintf '%s (Claude Code)\\n' '{version}'\n"),
            )
            .unwrap();
            let mut perms = std::fs::metadata(&bin).unwrap().permissions();
            perms.set_mode(0o755);
            std::fs::set_permissions(&bin, perms).unwrap();
        };
        let path = format!("{}:/usr/bin:/bin", dir.path().display());
        let find = || run_shell(&path, CLAUDE_CLI_SCRIPT, &[]).unwrap_or_default();

        // 当前这份（2.1.333）够新：返回它的绝对路径。
        write("2.1.333");
        assert_eq!(find().trim(), bin.to_string_lossy());
        // 差一点点就不够（阈值 2.1.328），交回适配器自带那份。
        write("2.1.327");
        assert_eq!(find().trim(), "");
        // 更老的、以及压根没装，一样什么都不给。
        write("1.0.180");
        assert_eq!(find().trim(), "");
        std::fs::remove_file(&bin).unwrap();
        assert_eq!(find().trim(), "");
    }

    #[test]
    fn names_env_only_when_command_pins_it() {
        assert!(names_env(
            "CLAUDE_CODE_EXECUTABLE=/opt/claude npx -y adapt",
            "CLAUDE_CODE_EXECUTABLE"
        ));
        assert!(!names_env("npx -y @agentclientprotocol/claude-agent-acp", "CLAUDE_CODE_EXECUTABLE"));
        assert!(!names_env("dsh acp", "CLAUDE_CODE_EXECUTABLE"));
        assert!(!names_env(
            "FOO=1 CLAUDE_CODE_EXECUTABLE_OLD=/x npx -y adapt",
            "CLAUDE_CODE_EXECUTABLE"
        ));
    }

    #[test]
    fn first_token_skips_env_prefixes() {
        assert_eq!(first_token("dsh acp"), Some("dsh"));
        assert_eq!(first_token("  npx   -y  qwen-acp "), Some("npx"));
        assert_eq!(
            first_token("HTTPS_PROXY=http://127.0.0.1:7890 npx -y x"),
            Some("npx")
        );
        assert_eq!(
            first_token("/opt/homebrew/bin/dsh acp"),
            Some("/opt/homebrew/bin/dsh")
        );
        assert_eq!(first_token(""), None);
        // 首 token 里带等号的不是赋值（比如管道参数），别当成环境变量跳过。
        assert_eq!(first_token("FOO=1 BAR=2"), None);
        assert_eq!(first_token("cargo run --features=a=b"), Some("cargo"));
    }

    #[test]
    fn probe_reports_what_each_command_resolves_to() {
        // 真跑一次 shell：本机一定有 sh，所以 sh 必须解析得到，编造的名字一定解析不到。
        let results = probe_commands(
            "/usr/bin:/bin",
            &["sh -c true".to_string(), "no-such-agent-bay".to_string()],
        );
        assert_eq!(results.len(), 2);
        assert!(
            results[0].resolved.ends_with("/sh"),
            "{}",
            results[0].resolved
        );
        assert_eq!(results[1].resolved, "");
        // 不涉及 npx 的命令不查 node 版本。
        assert!(results.iter().all(|result| result.node.is_empty()));
    }

    #[test]
    fn probe_cache_only_reprobes_what_is_missing() {
        let first = probe_cached("/usr/bin:/bin", &["sh -c true".to_string()], &HashMap::new());
        assert_eq!(first.len(), 1);
        assert!(first[0].resolved.ends_with("/sh"));
        let cached: HashMap<String, ProbeResult> = first
            .into_iter()
            .map(|result| (result.command.clone(), result))
            .collect();
        // 缓存里有的不再起 shell：这里故意给一条 PATH 为空的调用，结果必须还是上次那份。
        let again = probe_cached("", &["sh -c true".to_string()], &cached);
        assert_eq!(again[0].resolved, cached["sh -c true"].resolved);
    }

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
    fn session_cwd_is_the_dir_from_launch_and_falls_back_to_home() {
        let home = home_dir();
        let temp = std::env::temp_dir();
        // 拉起时的目录：就是它。
        assert_eq!(session_cwd(Some(temp.clone())), temp);
        // 没传 / 相对路径 / 已经不在的目录：落 home。
        assert_eq!(session_cwd(None), home);
        assert_eq!(session_cwd(Some(PathBuf::from("relative/dir"))), home);
        assert_eq!(
            session_cwd(Some(PathBuf::from("/nonexistent-bay-dir-xyz"))),
            home
        );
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

    /// agent 报的命令落到前端那份上：名字、描述、参数提示都在，没名字的空条丢掉。
    #[test]
    fn commands_wire_keeps_names_descriptions_and_hints() {
        let commands = vec![
            AvailableCommand::new("code-review", "看这批改动"),
            AvailableCommand::new("handoff", "交出去").input(AvailableCommandInput::Unstructured(
                UnstructuredCommandInput::new("下一段会话用来干什么"),
            )),
            AvailableCommand::new("  ", "没有名字的不该进菜单"),
        ];
        assert_eq!(
            commands_wire(&commands),
            vec![
                AgentCommand {
                    name: "code-review".to_string(),
                    description: "看这批改动".to_string(),
                    hint: None,
                },
                AgentCommand {
                    name: "handoff".to_string(),
                    description: "交出去".to_string(),
                    hint: Some("下一段会话用来干什么".to_string()),
                },
            ]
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
