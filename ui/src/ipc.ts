import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { Effect, EffectState, getCurrentWindow } from '@tauri-apps/api/window';
import type {
  AppInfo,
  BundleIcon,
  ConflictDecision,
  Entry,
  ExternalApp,
  ExternalAppList,
  FsError,
  HostsStatus,
  HostsStore,
  OpConflict,
  OpDone,
  OpenTarget,
  OpProgress,
  OpRequest,
  PlaceInfo,
  ShellDiag,
  ShellRevision,
  ShellScan,
  TextFile,
  UpdateEnd,
  UpdateProgress,
  VolumeInfo,
} from './types';

export type DirChunk = { requestId: string; entries: Entry[] };
export type ShellOutcome = { scan: ShellScan; history: ShellRevision[]; probeMs: number };
export type DirEnd = { requestId: string; total: number; error?: FsError };
export type SearchChunk = { requestId: string; entries: Entry[] };
export type SearchEnd = {
  requestId: string;
  total: number;
  skipped: string[];
  skippedCount: number;
  error?: FsError;
};
/** 快捷搜索的全盘结果：一次查询一份，`truncated` 说明读到了扫描上限。 */
export type SpotlightEnd = {
  requestId: string;
  entries: Entry[];
  total: number;
  truncated: boolean;
  elapsedMs: number;
  error?: FsError;
};
export type FsChanged = { dirs: string[] };
/** 还原的结果：`restored` 是搬回去的新位置，`skipped` 是没还原成的那几条。 */
export type RestoreReport = { restored: string[]; skipped: string[] };
/** 永久删除的结果：`rejected` 是不在废纸篓里、因此被后端拒掉的那几条。 */
export type DeleteReport = { deleted: string[]; rejected: string[] };

/** ACP 接入的一句话状态。一个进程一条，`agent` / `command` 是它的启动命令。 */
export type AgentStatus = {
  /** 进程按哪条命令起的；老后端只给 command，两者取一。 */
  agent?: string;
  command?: string;
  connected: boolean;
  name: string;
  /** 正在跑的那一轮；前端自己没有这张卡时说明上一次界面状态没了，要对账丢掉它。 */
  turn: string | null;
  /** agent 报上来的登录方式（人读的名字）；空＝没报，不等于不用登录。 */
  authMethods: string[];
  /** 握手通了但 session/new 失败的原因；多数就是还没登录。 */
  sessionError: string | null;
};

/** 一条启动命令在本机的落地情况：`resolved` 空串＝PATH 上没找到。 */
export type AgentProbe = { command: string; resolved: string; node: string };
/** 一轮 prompt 的流式产出：kind 决定前端往卡片里放什么。 */
/** agent 报上来的一次工具调用；增量更新时只有改动过的字段。 */
export type AgentTool = {
  id: string;
  title?: string;
  kind?: string;
  status?: string;
  path?: string;
  output?: string;
};
export type AgentUpdate = {
  /** 这条增量来自哪条命令的进程。 */
  agent: string;
  requestId: string;
  kind: string;
  text: string;
  stopReason: string;
  tool?: AgentTool;
};
/** Agent 自己上报的任务进度（MCP 工具 bay_progress）：粒度由 agent 定。 */
export type AgentTaskEvent = {
  requestId: string;
  taskId: string;
  title: string;
  detail?: string;
  done: number;
  total: number;
  state: 'running' | 'done';
};
/** agent 通过 Bay 自己的 MCP 工具交上来的一份成品：一次调用一份。 */
/** 一批译文（MCP 工具 bay_translation）：同一轮的多次调用合成一份。 */
export type AgentTranslation = {
  requestId: string;
  id: string;
  steps: number;
  title?: string;
  path?: string;
  lang?: string;
  total?: number;
  blocks: { dst: string; src?: string }[];
};
/** 定位请求：只有界面知道 `hit` / `placed`，所以带 callId 等回话。 */
export type AgentPoint = { callId: string; paths: string[]; note?: string };
export type AgentOpen = { callId: string; target: string; place: 'here' | 'beside' };

/** agent→client 的授权请求：title/detail 是给人看的，options 是能点的答案。 */
export type AgentPermission = {
  agent: string;
  requestId: string;
  permissionId: string;
  title: string;
  detail: string;
  options: { optionId: string; name: string; kind: string }[];
};
export type AgentStatusEvent = {
  agent: string;
  connected: boolean;
  name: string;
  message: string;
  authMethods: string[];
  sessionError: string | null;
};
/** 一条命令的会话配置项；随 session/new 一起来，之后 agent 改了也会推。 */
export type AgentConfigEvent = { agent: string; config: AgentConfigOption[] };
/** agent 报上来的斜杠命令（skill 也在里面）：一条命令的进程一份，会话建好就报。 */
export type AgentCommand = { name: string; description: string; hint?: string };
export type AgentCommandsEvent = { agent: string; commands: AgentCommand[] };

/** 会话落脚的结果：接回旧会话了，还是只能新开一条。 */
export type AgentHistoryEvent = {
  page: string;
  agent: string;
  restored: boolean;
  archived: boolean;
};

/** 索引里的一块面板：恢复会话要的两样东西，加上是哪条命令起的会话。对话条目在单独的文件里。 */
export type AgentHistoryPage = { session?: string; cwd?: string; agent?: string };

export type AgentHistoryFile = {
  version: number;
  /** 面板 → 会话 id / cwd。 */
  index: Record<string, AgentHistoryPage>;
  /** 面板 → 对话条目（只含这次请求里还活着的面板）。 */
  items: Record<string, unknown[]>;
};
/** 会话配置项里的一个可选值；`group` 只用来把菜单分节。 */
export type AgentConfigValue = { value: string; name: string; group: string };
/** agent 在 session/new 里报上来的配置项：模型、推理强度这些都走它。 */
export type AgentConfigOption = {
  id: string;
  name: string;
  category: string;
  kind: 'select' | 'boolean';
  current: string;
  options: AgentConfigValue[];
};

/** 系统剪贴板快照：写成功后的返回值与 `clipboard:changed` 的载荷共用这一份。 */
export type ClipboardSnapshot = { changeCount: number; paths: string[] };

/** 简介抽屉的目录大小：边算边报，取消时也把已算到的部分发出来。 */
export type MeasureProgress = { requestId: string; bytes: number; files: number; dirs: number };
export type MeasureEnd = MeasureProgress & { cancelled: boolean };

export const ipc = {
  homeDir: () => invoke<string>('home_dir'),
  volumes: () => invoke<VolumeInfo[]>('volumes'),
  /** 启动时探测到的系统字体族；设置页字体下拉用。 */
  fontFamilies: () => invoke<string[]>('font_families'),
  places: () => invoke<PlaceInfo[]>('places'),
  isDir: (path: string) => invoke<boolean>('is_dir', { path }),
  /** 路径上有没有东西（文件或目录都算）：预填名字时查撞名。 */
  pathExists: (path: string) => invoke<boolean>('path_exists', { path }),
  /** 「在访达中显示」交给谁：true=Bay（写文件夹默认应用与 NSFileViewer），false=访达。 */
  setFolderHandler: (replace: boolean) => invoke<void>('set_folder_handler', { replace }),
  /** 系统现在给文件夹与「在访达中显示」用的应用；`isBay` 说明两者都已生效。 */
  folderHandler: () => invoke<{ bundle: string; isBay: boolean }>('folder_handler'),
  /** 外部打开请求：Finder「打开方式」/ 在访达中显示 / 拖到图标 / 命令行送来的路径；取一次就清空。 */
  openPaths: () => invoke<string[]>('take_open_paths'),
  listDir: (path: string, showHidden: boolean, alwaysShow: string, requestId: string) =>
    invoke<void>('list_dir', { path, showHidden, alwaysShow, requestId }),
  cancelListing: (requestId: string) => invoke<void>('cancel', { requestId }),
  /** 应用内更新：下到「下载」并核 sha256，收尾走 `update:end`；取消复用 cancelListing。 */
  updateDownload: (args: { url: string; name: string; sha256: string; total: number; requestId: string }) =>
    invoke<void>('update_download', args),
  /** 挂载 dmg、替换「应用程序」里的 Bay，成功后本进程退出。 */
  updateInstall: (path: string, requestId: string) =>
    invoke<void>('update_install', { path, requestId }),
  /** 系统菜单的勾选态：视图 / 排序键 / 方向 / 隐藏文件 / 暗色，状态一变推一次。 */
  syncMenu: (flags: { view: string; sort: string; dir: string; hidden: boolean; dark: boolean }) =>
    invoke<void>('sync_menu', { flags }),
  /** 系统首选语言（如 `zh-Hans-CN`）：`locale` 是 system 时拿它解析界面语言。 */
  systemLanguage: () => invoke<string>('system_language'),
  /** 界面语言换到 Rust：后端文案与原生菜单跟着换。 */
  setUiLanguage: (lang: string) => invoke<void>('set_ui_language', { lang }),
  search: (path: string, query: string, showHidden: boolean, alwaysShow: string, rules: string, requestId: string) =>
    invoke<void>('search', { path, query, showHidden, alwaysShow, rules, requestId }),
  /** 快捷搜索：Spotlight 全盘按文件名找；结果走 `spotlight:end`，取消复用 cancelListing。 */
  spotlight: (
    query: string,
    currentDir: string | null,
    showHidden: boolean,
    alwaysShow: string,
    rules: string,
    requestId: string,
  ) => invoke<void>('spotlight_search', { query, currentDir, showHidden, alwaysShow, rules, requestId }),
  watch: (path: string) => invoke<void>('watch', { path }),
  unwatch: (path: string) => invoke<void>('unwatch', { path }),
  fsOp: (op: OpRequest) => invoke<{ opId: string }>('fs_op', { op }),
  /** 废纸篓页的清单：条目 + 各自的原路径。其它目录不走这条。 */
  trashList: () => invoke<Entry[]>('trash_list'),
  /** 还原：搬回原目录；同名冲突的结论由界面先问好再传。 */
  fsRestore: (paths: string[], onConflict?: ConflictDecision) =>
    invoke<RestoreReport>('fs_restore', { paths, onConflict }),
  /** 永久删除（不进废纸篓）：后端只认废纸篓里的路径。 */
  fsDelete: (paths: string[]) => invoke<DeleteReport>('fs_delete', { paths }),
  /** 废纸篓自动清理的两项偏好：写进 state.json，并让清理线程立刻按新值跑一次。 */
  saveTrashPref: (autoClean: boolean, keepDays: number) =>
    invoke<void>('save_trash_pref', { autoClean, keepDays }),
  opCancel: (opId: string) => invoke<void>('op_cancel', { opId }),
  opResolve: (opId: string, decision: ConflictDecision, applyToAll: boolean) =>
    invoke<boolean>('op_resolve', { opId, decision, applyToAll }),
  openPath: (path: string) => invoke<void>('open_path', { path }),
  /** 写一条诊断日志：只落本机 `logs/bay.log`，前端不重试、不提示。 */
  appLog: (level: 'inf' | 'wrn' | 'err', tag: string, msg: string, fields: [string, string][]) =>
    invoke<void>('app_log', { level, tag, msg, fields }),
  /** 打开外部 https 网址（更新说明）：`open_path` 只收存在的路径，不走这条。 */
  openUrl: (url: string) => invoke<void>('open_url', { url }),
  reveal: (path: string) => invoke<void>('reveal_in_finder', { path }),
  /** 废纸篓没有「完全磁盘访问权限」时的入口：打开系统设置那一页。 */
  openFullDiskAccess: () => invoke<void>('open_full_disk_access'),
  /** 已安装的终端 / 编辑器候选；设置里选过的自定义应用也会带在列表里。 */
  externalApps: (terminal: string, editor: string) =>
    invoke<ExternalAppList>('external_apps', { terminal, editor }),
  openWithApp: (bundle: string, path: string) => invoke<void>('open_with_app', { bundle, path }),
  /** 「打开方式」的候选：能打开这个条目的应用，默认应用在前。 */
  openApps: (path: string) => invoke<OpenTarget[]>('open_apps', { path }),
  /** 列表里包（.app 等）的系统图标：一次一批，取不到的 icon 是空串。 */
  bundleIcons: (paths: string[], px: number) => invoke<BundleIcon[]>('bundle_icons', { paths, px }),
  /** 系统应用选择面板；取消时返回 null。 */
  chooseApp: () => invoke<ExternalApp | null>('choose_app'),
  /** 返回 qlmanage 的 pid；面板已经关掉时是 null。 */
  preview: (path: string) => invoke<number>('preview_file', { path }),
  previewPid: () => invoke<number | null>('preview_pid'),
  previewClose: () => invoke<void>('preview_close'),
  /**
   * 窗口材质：玻璃主题换成液态玻璃，旁边那个侧栏材质做 macOS 26 及以下的自带回退；
   * 传 null 表示其它主题，直接清空材质——原生皮肤是不透明的纯色侧栏，Islands 全不透明，
   * 留着系统材质等于让系统渲染一层被完全盖住的模糊。
   *
   * radius 16 对上玻璃主题的窗口圆角（.win 的 16px）：原生材质是铺满整窗的一整块，
   * 不给圆角的话窗口四角露出来的是方的。interactive 只在 macOS 27+ 上有意义（材质对交互有反应），
   * 低版本没有这个属性，忽略即可。
   */
  setWindowEffect: (glass: 'regular' | 'clear' | null) =>
    glass
      ? getCurrentWindow().setEffects({
          effects: [glass === 'clear' ? Effect.LiquidGlassClear : Effect.LiquidGlassRegular, Effect.Sidebar],
          state: EffectState.FollowsWindowActiveState,
          radius: 16,
          interactive: true,
        })
      : getCurrentWindow().clearEffects(),
  /**
   * 系统设置里的「减少透明度」。Safari / WKWebView 不认 prefers-reduced-transparency，
   * 玻璃主题只能问系统要这个状态。
   */
  reduceTransparency: () => invoke<boolean>('reduce_transparency'),
  /** 原生外观：窗口材质与原生面板按它取亮/暗变体；传 null 表示跟随系统。 */
  setWindowTheme: (theme: 'dark' | 'light' | null) => getCurrentWindow().setTheme(theme),
  /** 导出：把一段文本写成文件（目标已存在时由 Rust 拒绝，不覆盖）。 */
  writeText: (path: string, contents: string) => invoke<void>('write_text', { path, contents }),
  /** 编辑页：读一个文本文件（BOM / 行尾 / mtime 一起带回来）。非文本与超大文件由 Rust 侧拒绝。 */
  readText: (path: string) => invoke<TextFile>('read_text', { path }),
  /**
   * 编辑页：写回。`expectMtimeMs` 是读进来时的 mtime，磁盘已经变了就报 conflict，绝不静默覆盖；
   * 用户选「保留我的」时传 null。返回写完之后的新 mtime。
   */
  saveText: (path: string, text: string, eol: string, bom: boolean, expectMtimeMs: number | null) =>
    invoke<number>('save_text', { path, text, eol, bom, expectMtimeMs }),
  /** 编辑页里的图片：本地图片文件 → data URL（单张 8 MiB 以内，只认图片扩展名）。 */
  imageData: (path: string) => invoke<{ dataUrl: string; bytes: number }>('image_data', { path }),
  /** 编辑页贴图：剪贴板图片 → 同级的隐藏目录，返回相对 md 的路径（`.abc/图.png`）。 */
  savePastedImage: (path: string, data: string, ext: string) =>
    invoke<string>('save_pasted_image', { path, data, ext }),
  /** 编辑页插图：系统文件面板挑一张图（取消回 null）。路径由前端按文档目录算相对 / 绝对。 */
  pickImage: () => invoke<string | null>('pick_image'),
  /** 便签存为文件：系统目录面板挑一个文件夹（取消回 null）；start 是面板的起始位置。 */
  pickDirectory: (start?: string) => invoke<string | null>('pick_directory', { start: start ?? null }),
  /** 崩溃草稿：正文防抖写一份到应用支持目录，重启后还有得救。 */
  draftWrite: (path: string, text: string) => invoke<void>('draft_write', { path, text }),
  /** 打开文件时问一次有没有草稿；没有 / 读不出来回 null。 */
  draftRead: (path: string) => invoke<{ text: string; atMs: number } | null>('draft_read', { path }),
  draftClear: (path: string) => invoke<void>('draft_clear', { path }),
  /** 便签：全应用一张临时文本纸，正文与类型存在数据目录；没有 / 读坏回 null。 */
  // limit 是这张纸的字符上限，与 Rust `MAX_SCRATCH_CHARS` 同一把尺。
  scratchRead: () => invoke<{ text: string; type: string; limit: number } | null>('scratch_read'),
  /** 便签：自动保存正文与类型（超过 2 MiB 由 Rust 拒绝）。 */
  scratchWrite: (text: string, kind: string) => invoke<void>('scratch_write', { text, kind }),
  /** Hosts 工具箱：分组定义（没有 / 读坏回 null，由前端装默认分组）。 */
  hostsRead: () => invoke<HostsStore | null>('hosts_read'),
  /** Hosts 工具箱：保存分组定义与上一次应用的块（Rust 原子写 hosts.json）。 */
  hostsWrite: (store: HostsStore) => invoke<void>('hosts_write', { store }),
  /** 读 /etc/hosts：管理块内部、块外内容与 mtime。只读。 */
  hostsStatus: () => invoke<HostsStatus>('hosts_status'),
  /** 应用启用分组：一次系统授权，块外原样保留；`flushDns` 决定是否顺手刷 DNS。 */
  hostsApply: (groups: { name: string; content: string }[], flushDns: boolean) =>
    invoke<{ block: string; mtimeMs: number }>('hosts_apply', { groups, flushDns }),
  /** Shell 工具箱：扫描三个 shell 的启动文件全文。只读。 */
  shellScan: () => invoke<ShellScan>('shell_scan'),
  /** Shell 工具箱：保存一份文件的整份文本（Rust 内完成快照、语法检查、原子写与健康探针）。 */
  shellApply: (args: { shell: string; file: string; expectedHash: string; text: string }) =>
    invoke<ShellOutcome>('shell_apply', args),
  /** Shell 工具箱：诊断（启动耗时 / PATH / 语法 / 明文密钥）。会真的起一次用户 shell。 */
  shellDiag: (shell: string) => invoke<ShellDiag>('shell_diag', { shell }),
  /** Shell 工具箱：某个 shell 的版本时间线。 */
  shellHistory: (shell: string) => invoke<ShellRevision[]>('shell_history', { shell }),
  /** Shell 工具箱：固定 / 取消固定基线。 */
  shellHistoryPin: (id: string, pinned: boolean) => invoke<void>('shell_history_pin', { id, pinned }),
  /** Shell 工具箱：恢复历史版本，恢复单位是整份文件。 */
  shellRestore: (args: { shell: string; revisionId: string; expectedHash: string }) =>
    invoke<ShellOutcome>('shell_restore', args),
  saveState: (state: unknown) => invoke<void>('save_state', { state }),
  loadState: () => invoke<unknown | null>('load_state'),
  /** 布局单独一份：每次导航都会变，跟设置在同一个文件里会互相拖累。 */
  saveWorkspaces: (data: unknown) => invoke<void>('save_workspaces', { data }),
  loadWorkspaces: () => invoke<unknown | null>('load_workspaces'),
  /** 记忆目录单独一份：自动累积，可随时丢弃。 */
  saveVisited: (data: unknown) => invoke<void>('save_visited', { data }),
  loadVisited: () => invoke<unknown | null>('load_visited'),
  /** 读不回来的那份先挪成 .bak：接着会用默认值写回，不备份就被盖掉。 */
  backupState: (target: 'state' | 'workspaces' | 'visited') => invoke<void>('backup_state', { target }),
  appInfo: () => invoke<AppInfo>('app_info'),
  resetState: () => invoke<void>('reset_state'),
  quitApp: () => invoke<void>('quit_app'),
  setAppIcon: (palette: string) => invoke<void>('set_app_icon', { palette }),
  /** 简介抽屉的目录大小：结果走 `measure:progress` / `measure:end`，取消复用 `cancel`。 */
  measure: (paths: string[], requestId: string) =>
    invoke<void>('measure_sizes', { paths, requestId }),
  /** 越出窗口后把这一拖交给系统：`copy` 是 ⌥（会话开始后改不了）。 */
  dragOut: (paths: string[], copy: boolean) => invoke<void>('drag_out', { paths, copy }),
  /** 焦点是否在文本输入框里：编辑菜单的加速键靠它决定走系统还是走文件。 */
  setEditingFocus: (editing: boolean) => invoke<void>('set_editing_focus', { editing }),
  /** 页面上有没有选中的词：⌘C 靠它决定复制这段文字还是复制文件。 */
  setTextSelection: (selected: boolean) => invoke<void>('set_text_selection', { selected }),
  /** 把文件 URL 写进系统剪贴板；空列表＝只清空。返回写之后的 changeCount。 */
  clipboardWrite: (paths: string[]) => invoke<ClipboardSnapshot>('clipboard_write', { paths }),
  /** 系统剪贴板里现在有哪些文件。 */
  clipboardRead: () => invoke<ClipboardSnapshot>('clipboard_read'),

  /* ---- ACP：按命令分进程，同一条命令的面板共用一个 ---- */
  agentStatus: () => invoke<AgentStatus[]>('agent_status'),
  /** 只查「装了没」：解析每条命令的首 token，不起进程、不联网。`refresh` 丢掉 PATH 缓存重探。 */
  agentProbe: (commands: string[], refresh = false) =>
    invoke<AgentProbe[]>('agent_probe', { commands, refresh }),
  /** `environment` / `rules` 两段提示词随会话建立交给 agent（能不能进系统提示词由 Rust 判断）。 */
  /** `dir` 是用户眼前的目录：会话的 cwd 用它，agent 的工具就在这儿干活。 */
  agentStart: (command: string, environment: string, rules: string, dir: string, page: string) =>
    invoke<void>('agent_start', { command, environment, rules, dir, page }),
  /** 不传 agent＝停掉所有进程（退出、最后一个 Agent 面板关掉）。 */
  agentStop: (agent?: string) => invoke<void>('agent_stop', { agent: agent ?? null }),
  /** `path` 是这一轮要翻的文件：MCP 提交时用它挡掉写进别的文件的面板。`page` 决定用哪条会话。 */
  agentPrompt: (
    page: string,
    agent: string,
    requestId: string,
    text: string,
    path: string | undefined,
    environment: string,
    rules: string,
  ) => invoke<void>('agent_prompt', { page, agent, requestId, text, path: path ?? null, environment, rules }),
  agentCancel: (agent: string, requestId: string) => invoke<void>('agent_cancel', { agent, requestId }),
  /** 丢掉这块面板的会话：下一条 prompt 会自己建新的，上下文才真断。空 page＝全丢。 */
  agentNewSession: (page: string, agent: string) => invoke<void>('agent_new_session', { page, agent }),
  /** 对话存档：启动时读回来，改动后攒着推上去，面板关掉就丢。 */
  agentHistoryLoad: (pages: string[]) => invoke<AgentHistoryFile>('agent_history_load', { pages }),
  agentHistorySave: (page: string, items: unknown[]) =>
    invoke<void>('agent_history_save', { page, items }),
  agentHistoryForget: (page: string) => invoke<void>('agent_history_forget', { page }),
  /** 定位类调用的回话：`hit` / `placed` 由界面算出来。 */
  agentToolReply: (callId: string, reply: Record<string, unknown>) =>
    invoke<void>('agent_tool_reply', { callId, reply }),
  agentConfig: (agent: string) => invoke<AgentConfigOption[]>('agent_config', { agent }),
  /** 界面重载后事件已经过去了：要一次这条命令当前的斜杠命令表。 */
  agentCommands: (agent: string) => invoke<AgentCommand[]>('agent_commands', { agent }),
  agentConfigSet: (page: string, agent: string, configId: string, value: string) =>
    invoke<void>('agent_config_set', { page, agent, configId, value }),
  /** 回一句授权：optionId 为空＝取消（agent 那边收到 cancelled）。 */
  agentPermission: (agent: string, permissionId: string, optionId: string | null) =>
    invoke<void>('agent_permission', { agent, permissionId, optionId }),
};

/** 从 Finder 拖进来的原生事件：坐标已换成 CSS px（原点在 webview 左上角）。 */
export type FileDrop =
  | { type: 'enter' | 'drop'; paths: string[]; x: number; y: number }
  | { type: 'over'; x: number; y: number }
  | { type: 'leave' };

export const events = {
  /** OS 拖入：路径是绝对路径，不受 WebView 的 dataTransfer 限制。 */
  fileDrop: (cb: (event: FileDrop) => void): Promise<UnlistenFn> =>
    getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload;
      if (payload.type === 'leave') {
        cb({ type: 'leave' });
        return;
      }
      const scale = window.devicePixelRatio || 1;
      const x = payload.position.x / scale;
      const y = payload.position.y / scale;
      if (payload.type === 'over') cb({ type: 'over', x, y });
      else cb({ type: payload.type, paths: payload.paths, x, y });
    }),
  dirChunk: (cb: (payload: DirChunk) => void): Promise<UnlistenFn> =>
    listen<DirChunk>('dir:chunk', (e) => cb(e.payload)),
  dirEnd: (cb: (payload: DirEnd) => void): Promise<UnlistenFn> =>
    listen<DirEnd>('dir:end', (e) => cb(e.payload)),
  searchChunk: (cb: (payload: SearchChunk) => void): Promise<UnlistenFn> =>
    listen<SearchChunk>('search:chunk', (e) => cb(e.payload)),
  searchEnd: (cb: (payload: SearchEnd) => void): Promise<UnlistenFn> =>
    listen<SearchEnd>('search:end', (e) => cb(e.payload)),
  spotlightEnd: (cb: (payload: SpotlightEnd) => void): Promise<UnlistenFn> =>
    listen<SpotlightEnd>('spotlight:end', (e) => cb(e.payload)),
  fsChanged: (cb: (payload: FsChanged) => void): Promise<UnlistenFn> =>
    listen<FsChanged>('fs:changed', (e) => cb(e.payload)),
  /** Quick Look 面板关掉了（Esc 或别的途径）：载荷是关掉的那扇窗的 pid。 */
  previewClosed: (cb: (pid: number) => void): Promise<UnlistenFn> =>
    listen<number>('preview:closed', (e) => cb(e.payload)),
  /** 应用内更新：下载进度与下载/安装的收尾。 */
  updateProgress: (cb: (payload: UpdateProgress) => void): Promise<UnlistenFn> =>
    listen<UpdateProgress>('update:progress', (e) => cb(e.payload)),
  updateEnd: (cb: (payload: UpdateEnd) => void): Promise<UnlistenFn> =>
    listen<UpdateEnd>('update:end', (e) => cb(e.payload)),
  opProgress: (cb: (payload: OpProgress) => void): Promise<UnlistenFn> =>
    listen<OpProgress>('op:progress', (e) => cb(e.payload)),
  opConflict: (cb: (payload: OpConflict) => void): Promise<UnlistenFn> =>
    listen<OpConflict>('op:conflict', (e) => cb(e.payload)),
  opDone: (cb: (payload: OpDone) => void): Promise<UnlistenFn> =>
    listen<OpDone>('op:done', (e) => cb(e.payload)),
  measureProgress: (cb: (payload: MeasureProgress) => void): Promise<UnlistenFn> =>
    listen<MeasureProgress>('measure:progress', (e) => cb(e.payload)),
  measureEnd: (cb: (payload: MeasureEnd) => void): Promise<UnlistenFn> =>
    listen<MeasureEnd>('measure:end', (e) => cb(e.payload)),
  /** 系统剪贴板变了：只带「现在是什么」，谁写的、算不算数由前端判断。 */
  clipboardChanged: (cb: (payload: ClipboardSnapshot) => void): Promise<UnlistenFn> =>
    listen<ClipboardSnapshot>('clipboard:changed', (e) => cb(e.payload)),
  /** 自动清理删掉了东西：废纸篓页据此重列（载荷是删掉的数量）。 */
  trashChanged: (cb: (count: number) => void): Promise<UnlistenFn> =>
    listen<number>('trash:changed', (e) => cb(e.payload)),
  /** 系统拖放会话结束（放下或取消）：本应用只负责收摊与重列，不携带数据。 */
  dragEnd: (cb: () => void): Promise<UnlistenFn> => listen('drag:end', () => cb()),
  /* ---- ACP ---- */
  /** ACP 连接状态与流式产出（一轮 prompt 的增量都走这里）。 */
  agentStatus: (cb: (payload: AgentStatusEvent) => void): Promise<UnlistenFn> =>
    listen<AgentStatusEvent>('agent:status', (e) => cb(e.payload)),
  agentUpdate: (cb: (payload: AgentUpdate) => void): Promise<UnlistenFn> =>
    listen<AgentUpdate>('agent:update', (e) => cb(e.payload)),
  /** Agent 通过 bay_progress 上报的任务进度。 */
  agentTask: (cb: (payload: AgentTaskEvent) => void): Promise<UnlistenFn> =>
    listen<AgentTaskEvent>('agent:task', (e) => cb(e.payload)),
  /** 会话接回来了 / 只能新开：界面据此摆恢复提示。 */
  agentHistory: (cb: (payload: AgentHistoryEvent) => void): Promise<UnlistenFn> =>
    listen<AgentHistoryEvent>('agent:history', (e) => cb(e.payload)),
  agentConfig: (cb: (payload: AgentConfigEvent) => void): Promise<UnlistenFn> =>
    listen<AgentConfigEvent>('agent:config', (e) => cb(e.payload)),
  agentCommands: (cb: (payload: AgentCommandsEvent) => void): Promise<UnlistenFn> =>
    listen<AgentCommandsEvent>('agent:commands', (e) => cb(e.payload)),
  agentPermission: (cb: (payload: AgentPermission) => void): Promise<UnlistenFn> =>
    listen<AgentPermission>('agent:permission', (e) => cb(e.payload)),
  /** agent 交上来的一批译文（MCP 工具 bay_translation）。 */
  agentTranslation: (cb: (payload: AgentTranslation) => void): Promise<UnlistenFn> =>
    listen<AgentTranslation>('agent:translation', (e) => cb(e.payload)),
  /** 让用户看那几个文件（bay_point）；回话之前 agent 一直等着。 */
  agentPoint: (cb: (payload: AgentPoint) => void): Promise<UnlistenFn> =>
    listen<AgentPoint>('agent:point', (e) => cb(e.payload)),
  /** 把某块面板开到眼前（bay_open）。 */
  agentOpen: (cb: (payload: AgentOpen) => void): Promise<UnlistenFn> =>
    listen<AgentOpen>('agent:open', (e) => cb(e.payload)),
  /** 关窗 / ⌘Q 被进行中的文件操作拦下：只用来提示，不携带数据。 */
  closeBlocked: (cb: () => void): Promise<UnlistenFn> => listen('app:close-blocked', () => cb()),
  /** 要退出了：前端把没存的正文补存完，再调 quitApp 放行。 */
  exitRequested: (cb: () => void): Promise<UnlistenFn> => listen('app:exit-requested', () => cb()),
  /** 有外部打开请求排队：前端取走并落地。 */
  openPaths: (cb: () => void): Promise<UnlistenFn> => listen('app:open-paths', () => cb()),
  /** 编辑菜单的加速键落在文件侧：edit:copy / edit:cut / edit:paste / edit:undo / edit:select-all。 */
  editAction: (cb: (id: string) => void): Promise<UnlistenFn> =>
    listen<string>('menu:edit', (e) => cb(e.payload)),
  /** 系统菜单栏里 app: 开头的项：文件 / 显示 / 帮助 / 检查更新 / 更新日志。 */
  appAction: (cb: (id: string) => void): Promise<UnlistenFn> =>
    listen<string>('menu:app', (e) => cb(e.payload)),
};
