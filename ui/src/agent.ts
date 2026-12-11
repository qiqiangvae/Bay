import { baseName, esc } from './format';
import { I } from './icons';
import {
  AGENT_PRESETS,
  agentProbeError,
  agentProbes,
  agentRowHTML,
  type AgentLink,
} from './agentpresets';
import { t } from './i18n';
import { ipc, type AgentCommand, type AgentConfigOption } from './ipc';
import { mdToHtml } from './editor/md/md';
import { paneGripHTML } from './panehead';
import { submissionOfRequest } from './result';
import { pageAgent, store } from './state';
import { pageById } from './workspace';
import { paragraphList, sessionTitle, translatedText } from './translate';

/** 一条启动命令的进程状态：连接、名字、会话配置项。同命令的面板共用这一份。 */
export type AgentRuntime = {
  connected: boolean;
  connecting: boolean;
  name: string;
  config: AgentConfigOption[];
  /** agent 报上来的斜杠命令（skill 也在里面）；进程断开后作废。 */
  commands: AgentCommand[];
  /** agent 报上来的登录方式（人读的名字）；空＝它没报。 */
  authMethods: string[];
  /** 握手通了但 session/new 失败的原因；多半是还没登录。 */
  sessionError: string | null;
  /** 上一次握手失败的原因（含子进程 stderr 尾巴）；连上就清空。 */
  error: string;
  /** 拉起时定下的目录：写进环境说明交给 agent，之后换会话也不变（空＝还没拉起过）。 */
  dir: string;
};

const runtimes = new Map<string, AgentRuntime>();

/** 一条命令的进程状态；没起过就是一份空的开着。 */
export function agentRuntimeOf(command: string): AgentRuntime {
  let runtime = runtimes.get(command);
  if (!runtime) {
    runtime = {
      connected: false,
      connecting: false,
      name: '',
      config: [],
      commands: [],
      authMethods: [],
      sessionError: null,
      error: '',
      dir: '',
    };
    runtimes.set(command, runtime);
  }
  return runtime;
}

/** 前端记着状态的启动命令（有的只是读过一次）：空闲收尸与「没面板了」的清理按它遍历。 */
export function agentCommands(): string[] {
  return [...runtimes.keys()];
}

function currentWorkspace() {
  return store.workspaces[store.wsIndex];
}

function pageOfId(pageId: string) {
  const workspace = currentWorkspace();
  return workspace ? pageById(workspace, pageId) : undefined;
}

/** 焦点面板要用的命令；焦点不是 Agent 页就退回设置里那条默认值。 */
function focusedAgentCommand(): string {
  const workspace = currentWorkspace();
  const page = workspace ? pageById(workspace, workspace.focused) : undefined;
  if (page?.kind !== 'agent') return store.agentCommand;
  return pageAgent(page);
}

/** 焦点面板那个 agent 的运行期状态；设置页那一行按它取（面板自己用 `agentRuntimeOf`）。 */
export function agentRuntime(): AgentRuntime {
  return agentRuntimeOf(focusedAgentCommand());
}

export function setAgentRuntime(command: string, next: Partial<AgentRuntime>): void {
  runtimes.set(command, { ...agentRuntimeOf(command), ...next });
}

/** agent 报上来的会话配置项（模型、推理强度都在这份里）：按命令取。 */
export function agentConfigOptions(command: string): AgentConfigOption[] {
  return agentRuntimeOf(command).config;
}

/** 配置项当前值的显示名；select 找不到对应项时退回原始值。 */
export function configCurrentLabel(option: AgentConfigOption): string {
  if (option.kind === 'boolean') return option.current === 'true' ? t('开') : t('关');
  return option.options.find((item) => item.value === option.current)?.name ?? option.current;
}

/** 配置项的类别名：模型 / 推理 / 其它按 agent 报的 category 归一。胶囊上不印，菜单第一行印。 */
export function configCategory(option: AgentConfigOption): string {
  if (option.category === 'model') return t('模型');
  if (option.category === 'thought_level') return t('推理');
  if (option.category === 'mode') return t('模式');
  return option.name;
}

export type CardState = 'pending' | 'streaming' | 'done' | 'stopped' | 'failed' | 'cached';

/** 卡片的来路：固定入口的翻译，还是输入框里手打的一句。 */
export type CardKind = 'translate' | 'chat';

/** agent 报上来的一次工具调用；`ToolCallUpdate` 是增量的，缺的字段保留上一次的。 */
export type ToolInfo = {
  id: string;
  title?: string;
  kind?: string;
  status?: string;
  path?: string;
  output?: string;
};

/** 卡片上的工具行：由多次 ToolInfo 合并出来的当前样子。 */
export type ToolRow = {
  id: string;
  title: string;
  kind: string;
  status: string;
  path: string;
  output: string;
  /** 展开看产出：默认收起，代码块会顶掉正文。 */
  open: boolean;
};

/** 一次授权请求：代理要做什么，可以怎么答。 */
export type PermissionChoice = { optionId: string; name: string; kind: string };

export type PermissionRequest = {
  /** 这条授权来自哪条命令的进程：回话要回到它那儿。 */
  agent: string;
  permissionId: string;
  requestId: string;
  title: string;
  detail: string;
  options: PermissionChoice[];
};

/** 一张卡片 = 一次请求。`raw` 是 agent 的原话，`text` 是给人看的那份。 */
export type Card = {
  requestId: string;
  kind: CardKind;
  /** 卡片头：文件 chip 旁边的类型。 */
  title: string;
  /** 卡片头右侧的读数说明：目标语言。 */
  sub: string;
  state: CardState;
  /** agent 的原始输出（翻译带着 `<src>` / `<dst>` 标签）。 */
  raw: string;
  /** 正文：翻译只留译文段，对话原样。 */
  text: string;
  /** 这一轮用到的工具，按出现顺序排；状态是增量合并出来的。 */
  tools: ToolRow[];
  /** 工具筐展开没有：两条以上的调用收成一行，默认收起。 */
  trayOpen: boolean;
  error: string;
  stopReason: string;
  truncated: boolean;
  /** 源文件路径：钉成结果面板、导出都要带过去。 */
  sourcePath: string;
  /** 重试时重发的那句 prompt：队列里已经出队，只能靠卡片自己记住。 */
  prompt: string;
  /** 开始时 / 结束时的时刻：卡片头上那一行读数的秒数用它算。 */
  startedAt: number;
  endedAt: number;
  /** 这一轮写了几段（`bay_translation` 的回执 / 累计）；没有就是不知道。 */
  progress?: { done: number; total?: number };
};

export type Line = { role: 'user' | 'agent'; text: string };

/** 对话流里的一条：用户说的话，或者一张请求卡片。两者按发生顺序进同一个数组。 */
export type ChatItem = { kind: 'line'; line: Line } | { kind: 'card'; card: Card };

export type Conversation = {
  items: ChatItem[];
  /** 正在等用户回话的授权请求；一次只有一条，答完就清。 */
  permission: PermissionRequest | null;
  /** 用户手动关过结果面板之后，这一场对话不再自动把它弹回来。 */
  userClosed: boolean;
  /** 会话恢复的提示条：恢复成功或接不上历史，发出下一条消息就收起。 */
  notice: HistoryNotice | null;
};

/** 恢复提示：`restored` 是接着旧会话用的，`degraded` 是只能给你看，模型看不到上文。 */
export type HistoryNotice = { kind: 'restored'; count: number } | { kind: 'degraded' };

/** 每条命令同时只有一轮：命令 → 那一轮的 requestId。不同命令各跑各的，互不打断。 */
const turns = new Map<string, string>();
/** 还没轮到发的请求：一条命令一个队列，同命令的第二块面板排队等着。 */
export type QueuedTurn = { requestId: string; text: string; path?: string; page: string };
const queues = new Map<string, QueuedTurn[]>();

export function isRunning(command: string): boolean {
  return turns.has(command);
}
export function runningRequestId(command: string): string | null {
  return turns.get(command) ?? null;
}
export function setRunningRequestId(command: string, requestId: string | null): void {
  if (requestId) turns.set(command, requestId);
  else turns.delete(command);
}

/**
 * 这条命令排在最前面的请求：还在跑就返回 undefined——同命令的面板因此串行；
 * 别的命令有自己的队列，不受影响。
 */
export function takeTurn(command: string): QueuedTurn | undefined {
  if (turns.has(command)) return undefined;
  return queues.get(command)?.shift();
}

/** 一条请求排到这条命令的队尾；返回它前面还压着几条。 */
export function queueTurn(command: string, turn: QueuedTurn): number {
  let queue = queues.get(command);
  if (!queue) {
    queue = [];
    queues.set(command, queue);
  }
  queue.push(turn);
  return queue.length;
}

/** 进程没了：这一轮与它后面排的都作废（卡片已经随对话删掉，接着喂只会回「agent 未启动」）。 */
export function clearTurns(command: string): void {
  turns.delete(command);
  queues.delete(command);
}

/** 这块面板现在用哪条命令；面板已经不在（测试、刚关掉）就用设置里的默认值。 */
function commandOfPage(pageId: string): string {
  const page = pageOfId(pageId);
  return page ? pageAgent(page) : store.agentCommand;
}

const conversations = new Map<string, Conversation>();
const cardsByRequest = new Map<string, { pageId: string; card: Card }>();
/** 对话是否贴着底：贴底才跟着新内容滚，往上翻就不动。 */
const pinned = new Map<string, boolean>();

/* ---- 有新回复：这一轮回完了，那枚标签又不是你正看着的，就在行尾压一枚点 ---- */

/** 压着没看过的回复点的面板；只活在运行期，重启就没了（没人需要隔夜的「有新回复」）。 */
const attention = new Set<string>();

export function markAttention(pageId: string): void {
  attention.add(pageId);
}

export function clearAttention(pageId: string): void {
  attention.delete(pageId);
}

export function hasAttention(pageId: string): boolean {
  return attention.has(pageId);
}

export function conversationOf(pageId: string): Conversation {
  let conv = conversations.get(pageId);
  if (!conv) {
    conv = { items: [], permission: null, userClosed: false, notice: null };
    conversations.set(pageId, conv);
  }
  return conv;
}

/** 丢掉一个面板的会话（关标签时连对话一起走）。存档也跟着丢：面板都没了，没谁是它的恢复对象。 */
export function forgetConversation(pageId: string): void {
  composers.delete(pageId);
  pinned.delete(pageId);
  attention.delete(pageId);
  const timer = historyTimers.get(pageId);
  if (timer !== undefined) clearTimeout(timer);
  historyTimers.delete(pageId);
  const conv = conversations.get(pageId);
  if (!conv) return;
  for (const item of conv.items) if (item.kind === 'card') cardsByRequest.delete(item.card.requestId);
  conversations.delete(pageId);
  void ipc.agentHistoryForget(pageId).catch(() => {});
}

/* ---- 对话存档：重启或空闲断开之后接回来 ---- */

/** 一条消息发出后收起恢复提示：它只解释「刚才发生了什么」，不该常驻。 */
export function clearHistoryNotice(pageId: string): void {
  const conv = conversationOf(pageId);
  if (conv.notice) conv.notice = null;
}

export function setHistoryNotice(pageId: string, notice: HistoryNotice): void {
  conversationOf(pageId).notice = notice;
}

const historyTimers = new Map<string, number>();

/** 对话变了就攒一下再落盘：一轮回答几十个增量，不能每条都写文件。 */
export function markHistoryDirty(pageId: string): void {
  const existing = historyTimers.get(pageId);
  if (existing !== undefined) clearTimeout(existing);
  historyTimers.set(
    pageId,
    setTimeout(() => {
      historyTimers.delete(pageId);
      void ipc.agentHistorySave(pageId, historyItemsOf(pageId)).catch(() => {});
    }, 800),
  );
}

/** 每个面板最多留这么多条：再往前的对话是翻不到的，留着只是让文件变大。 */
const HISTORY_MAX_ITEMS = 200;
/** 一条工具输出最多留这么多字符。 */
const HISTORY_TOOL_OUTPUT = 4000;
/** 一张卡片的正文 / 原话各留这么多字符。 */
const HISTORY_CARD_TEXT = 128_000;

/** 超长就截断，末尾写清楚被截了多少——存档里的东西不该看起来像完整的。 */
function clipText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…（存档截断，原长 ${text.length} 字符）`;
}

/** 落盘用的那份 items：在跑的卡片收成「已中断」，工具筐一律收起，超长的截断。 */
export function historyItemsOf(pageId: string): ChatItem[] {
  const items = conversationOf(pageId).items.slice(-HISTORY_MAX_ITEMS);
  return items.map((item) => {
    if (item.kind === 'line') return item;
    const card: Card = {
      ...item.card,
      raw: clipText(item.card.raw, HISTORY_CARD_TEXT),
      text: clipText(item.card.text, HISTORY_CARD_TEXT),
      tools: item.card.tools.map((row) => ({
        ...row,
        open: false,
        output: clipText(row.output, HISTORY_TOOL_OUTPUT),
      })),
    };
    if (card.state === 'pending' || card.state === 'streaming') {
      card.state = 'stopped';
      card.stopReason = 'interrupted';
      card.endedAt = card.endedAt || Date.now();
    }
    return { kind: 'card', card };
  });
}

const CARD_STATES: CardState[] = ['pending', 'streaming', 'done', 'stopped', 'failed', 'cached'];

/** 存档里的卡片补回默认值：旧存档可能缺字段，缺了也得能画。 */
function hydrateCard(raw: unknown): Card | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Partial<Card>;
  if (typeof data.requestId !== 'string' || !data.requestId) return null;
  const state = CARD_STATES.includes(data.state as CardState) ? (data.state as CardState) : 'stopped';
  // 存档时还在跑的卡片：恢复过来只能是「中断」，别让它顶着「生成中」永远转下去。
  const interrupted = state === 'pending' || state === 'streaming';
  return {
    requestId: data.requestId,
    kind: data.kind === 'chat' ? 'chat' : 'translate',
    title: typeof data.title === 'string' ? data.title : '',
    sub: typeof data.sub === 'string' ? data.sub : '',
    state: interrupted ? 'stopped' : state,
    raw: typeof data.raw === 'string' ? data.raw : '',
    text: typeof data.text === 'string' ? data.text : '',
    tools: Array.isArray(data.tools)
      ? data.tools
          .filter((row): row is ToolRow => !!row && typeof row === 'object')
          .map((row) => ({
            id: String(row.id ?? ''),
            title: String(row.title ?? ''),
            kind: String(row.kind ?? ''),
            status: String(row.status ?? ''),
            path: String(row.path ?? ''),
            output: String(row.output ?? ''),
            open: false,
          }))
      : [],
    trayOpen: false,
    error: typeof data.error === 'string' ? data.error : '',
    stopReason: data.stopReason ? String(data.stopReason) : interrupted ? 'interrupted' : '',
    truncated: data.truncated === true,
    sourcePath: typeof data.sourcePath === 'string' ? data.sourcePath : '',
    prompt: typeof data.prompt === 'string' ? data.prompt : '',
    startedAt: typeof data.startedAt === 'number' ? data.startedAt : 0,
    endedAt: typeof data.endedAt === 'number' ? data.endedAt : 0,
  };
}

/**
 * 启动时把存档摆回对话里。只装卡片：会话要等 agent 连上、`session/load` 回来才知道能不能接。
 * 不在场（页已经没了）的存档直接丢，别让文件越攒越大。
 */
export function hydrateHistory(
  saved: {
    index: Record<string, { session?: string; cwd?: string }>;
    items: Record<string, unknown[]>;
  },
  alive: Set<string>,
): void {
  for (const pageId of Object.keys(saved.index)) {
    // 面板已经没了：顺手把它的存档删掉，别让文件越攒越大。
    if (!alive.has(pageId)) {
      void ipc.agentHistoryForget(pageId).catch(() => {});
      continue;
    }
    const stored = saved.items[pageId];
    const items: ChatItem[] = [];
    for (const raw of Array.isArray(stored) ? stored : []) {
      const item = raw as { kind?: string; line?: Line; card?: unknown };
      if (item?.kind === 'line' && item.line && typeof item.line.text === 'string') {
        items.push({
          kind: 'line',
          line: { role: item.line.role === 'agent' ? 'agent' : 'user', text: item.line.text },
        });
        continue;
      }
      const card = hydrateCard(item?.card);
      if (card) items.push({ kind: 'card', card });
    }
    if (!items.length) continue;
    const conv = conversationOf(pageId);
    conv.items = items;
    conv.notice = null;
    for (const item of items) {
      if (item.kind === 'card') cardsByRequest.set(item.card.requestId, { pageId, card: item.card });
    }
  }
}

/** 丢掉所有不在场的会话：关标签、关面板区、删工作区之后统一走这里。 */
export function forgetConversationsExcept(alive: Set<string>): void {
  for (const pageId of [...conversations.keys()]) {
    if (!alive.has(pageId)) forgetConversation(pageId);
  }
}

/** 对话内查找：查询词、当前第几个、命令表的选中行。都跟着面板走，重画不丢。 */
export type FindState = { query: string; index: number; open: boolean; slash: number };

const finds = new Map<string, FindState>();

export function findOf(pageId: string): FindState {
  let state = finds.get(pageId);
  if (!state) {
    state = { query: '', index: 0, open: false, slash: 0 };
    finds.set(pageId, state);
  }
  return state;
}

/** 收起查找条：查询词留着，再按 ⌘F 还是这一句。 */
export function closeFind(pageId: string): void {
  const state = findOf(pageId);
  state.open = false;
  state.index = 0;
}

/**
 * 对话里能被找到的条目：一句话、一张卡（标题 + 正文 + 工具名）、一条授权请求。
 * 查找按「条目」跳，不往字符级高亮做——命中就滚到那一条并框出来。
 */
export function entryTexts(pageId: string): string[] {
  const conv = conversationOf(pageId);
  const texts = conv.items.map((item) =>
    item.kind === 'line'
      ? item.line.text
      : [item.card.title, item.card.sub, item.card.text, item.card.tools.map((row) => row.title).join(' ')]
          .filter(Boolean)
          .join(' '),
  );
  if (conv.permission) texts.push(`${conv.permission.title} ${conv.permission.detail}`);
  return texts;
}

/** 命中的条目下标；查询词为空时没有命中。 */
export function findHits(pageId: string): number[] {
  const { query } = findOf(pageId);
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return entryTexts(pageId)
    .map((text, index) => (text.toLowerCase().includes(needle) ? index : -1))
    .filter((index) => index >= 0);
}

/** 输入框的草稿与「引用」的文件路径。存这儿是因为整块面板会被重画，DOM 里的字会没。 */
export type ComposerState = {
  draft: string;
  refs: string[];
  command: string;
  /** 命令表被 Esc 收起过：草稿还留着，敲下一个字再铺开，别让重画面板把它又弹出来。 */
  slashOff: boolean;
  /** 输入框放大着：只增高输入框本身，面板大小不动；运行态，不落盘。 */
  zoom: boolean;
};

const composers = new Map<string, ComposerState>();

export function composerOf(pageId: string): ComposerState {
  let state = composers.get(pageId);
  if (!state) {
    state = { draft: '', refs: [], command: '', slashOff: false, zoom: false };
    composers.set(pageId, state);
  }
  return state;
}

export function setDraft(pageId: string, draft: string): void {
  const state = composerOf(pageId);
  state.draft = draft;
  state.slashOff = false;
}

/** 拖到输入框上＝引用：只加路径，不触发任何动作，接着写指令。 */
export function addRefs(pageId: string, paths: string[]): void {
  const state = composerOf(pageId);
  for (const path of paths) if (!state.refs.includes(path)) state.refs.push(path);
}

export function dropRef(pageId: string, path: string): void {
  const state = composerOf(pageId);
  state.refs = state.refs.filter((item) => item !== path);
}

/**
 * 草稿打全一条认识的命令（`/translate`、`/lang`、`/clear`）就把它提成胶囊：命令名从正文里
 * 摘出来单独存，剩下的字当参数。这样它是一整块——高亮、退格一次删掉、发送时再拼回一行。
 */
export function takeCommand(pageId: string): boolean {
  const state = composerOf(pageId);
  if (state.command) return false;
  const parsed = parseSlashCommand(state.draft.trim());
  if (!parsed || !slashTable(pageId).some((item) => item.name === parsed.name)) return false;
  state.command = parsed.name;
  state.draft = parsed.args;
  return true;
}

/** 删掉命令胶囊；后面写的参数不动。 */
export function dropCommand(pageId: string): void {
  composerOf(pageId).command = '';
}

/** 发出去之后清空：草稿与引用都不留到下一条。 */
export function clearComposer(pageId: string): void {
  composers.delete(pageId);
}

export function addUserLine(pageId: string, text: string): void {
  const conv = conversationOf(pageId);
  conv.notice = null;
  conv.items.push({ kind: 'line', line: { role: 'user', text } });
  markHistoryDirty(pageId);
}

/** 会话标题：第一条用户指令的前 16 字；还没写过就是「新会话」。 */
export function conversationTitleOf(pageId: string): string {
  for (const item of conversationOf(pageId).items) {
    if (item.kind === 'line' && item.line.role === 'user') return sessionTitle(item.line.text);
  }
  return sessionTitle('');
}

/** 新开一张卡片，挂到这个 requestId 上。 */
export function beginCard(
  pageId: string,
  requestId: string,
  title: string,
  sub: string,
  kind: CardKind = 'translate',
  sourcePath = '',
  prompt = '',
): Card {
  const card: Card = {
    requestId,
    kind,
    title,
    sub,
    state: 'pending',
    raw: '',
    text: '',
    sourcePath,
    prompt,
    tools: [],
    trayOpen: false,
    error: '',
    stopReason: '',
    truncated: false,
    startedAt: Date.now(),
    endedAt: 0,
  };
  conversationOf(pageId).items.push({ kind: 'card', card });
  cardsByRequest.set(requestId, { pageId, card });
  markHistoryDirty(pageId);
  return card;
}

/** 流式更新落到卡片上；返回它属于哪个面板，调用方据此重画那块对话；没有可见变化就返回 null。 */
export function applyUpdate(payload: {
  requestId: string;
  kind: string;
  text: string;
  stopReason: string;
  tool?: ToolInfo;
}): string | null {
  const entry = cardsByRequest.get(payload.requestId);
  if (!entry) return null;
  const { card } = entry;
  switch (payload.kind) {
    case 'chunk':
      card.raw += payload.text;
      card.text = card.kind === 'translate' ? translatedText(card.raw) : card.raw;
      card.state = 'streaming';
      break;
    case 'thought':
      // 思考过程不进卡片：卡片只讲结果，免得一句译文被几百字推理顶下去。
      // 它也不改任何看得见的东西，所以不给重绘——一次整块重画在长对话里就是几十毫秒，滚动正卡在这上面。
      return null;
    case 'tool':
      // 工具有更新说明 agent 已经开工：卡片从「准备中」换成「生成中」。
      if (payload.tool) mergeTool(card, payload.tool);
      if (card.state === 'pending') card.state = 'streaming';
      break;
    case 'done':
      // 这一轮收尾：没答的授权卡不再有意义，别让它挂在对话里。
      conversationOf(entry.pageId).permission = null;
      card.stopReason = payload.stopReason;
      card.truncated = payload.stopReason === 'max_tokens';
      card.state = payload.stopReason === 'cancelled' ? 'stopped' : 'done';
      delete card.progress;
      card.endedAt = Date.now();
      break;
    case 'error':
      conversationOf(entry.pageId).permission = null;
      card.error = payload.text;
      card.state = 'failed';
      card.endedAt = Date.now();
      break;
    default:
      return null;
  }
  if (payload.kind === 'done' || payload.kind === 'error') markHistoryDirty(entry.pageId);
  return entry.pageId;
}

/** 进度只落在卡片头那一行读数上：它是 `bay_translation` 的副产物，不是单独一次调用。 */
export function applySteps(requestId: string, steps: number, total?: number): string | null {
  const entry = cardsByRequest.get(requestId);
  if (!entry) return null;
  const { card } = entry;
  card.progress = { done: steps, total };
  return entry.pageId;
}

/** 同一个工具调用的增量更新合并进同一行：agent 只发改动过的字段。 */
function mergeTool(card: Card, info: ToolInfo): void {
  let row = card.tools.find((item) => item.id === info.id);
  if (!row) {
    row = { id: info.id, title: '', kind: 'other', status: 'pending', path: '', output: '', open: false };
    card.tools.push(row);
  }
  if (info.title) row.title = info.title;
  if (info.kind) row.kind = info.kind;
  if (info.status) row.status = info.status;
  if (info.path) row.path = info.path;
  if (info.output) row.output = info.output;
}

/** 展开 / 收起一条工具行。 */
export function toggleTool(requestId: string, toolId: string): void {
  const row = cardOf(requestId)?.tools.find((item) => item.id === toolId);
  if (row) row.open = !row.open;
}

/** 展开 / 收起这张卡的工具筐。 */
export function toggleTray(requestId: string): void {
  const card = cardOf(requestId);
  if (card) card.trayOpen = !card.trayOpen;
}

/** 已完成的卡片按请求号取回来（缓存命中、钉面板时复用）。 */
export function cardOf(requestId: string): Card | undefined {
  return cardsByRequest.get(requestId)?.card;
}

/** 这张卡片属于哪块面板：重试与导出要知道画在哪。 */
export function pageIdOfCard(requestId: string): string | undefined {
  return cardsByRequest.get(requestId)?.pageId;
}

/** 一轮的秒数；还没结束就是空串。 */
function elapsed(card: Card): string {
  if (!card.endedAt) return '';
  const seconds = Math.max(0, Math.round((card.endedAt - card.startedAt) / 1000));
  return seconds ? ` · ${t('{n} 秒', { n: seconds })}` : '';
}

/** 这一轮正卡在授权上：卡片头写「等你确认」，而不是「生成中」。 */
function awaitingPermission(card: Card): boolean {
  const pageId = cardsByRequest.get(card.requestId)?.pageId;
  if (!pageId) return false;
  return conversations.get(pageId)?.permission?.requestId === card.requestId;
}

/** 卡片头右侧那一行的读数：进行中才上色，终态是安静的字。 */
function stateReading(card: Card): { text: string; tone: 'go' | 'err' | 'dim' } {
  if (awaitingPermission(card)) return { text: t('等你确认'), tone: 'go' };
  if (card.state === 'pending') {
    // 一条命令一次只跑一轮：还没轮到的那张写「排队中」，别让人以为卡住了。
    const pageId = cardsByRequest.get(card.requestId)?.pageId;
    if (runningRequestId(pageId ? commandOfPage(pageId) : store.agentCommand) !== card.requestId) {
      return { text: t('排队中'), tone: 'dim' };
    }
    return { text: card.kind === 'chat' ? t('准备中') : t('准备中 · 正在把文件交给 agent'), tone: 'go' };
  }
  if (card.state === 'streaming') {
    // 长文档的唯一「看得出在动」：已写段数 / 这一轮声明的总段数。
    if (card.progress) {
      const { done, total } = card.progress;
      return {
        text: total ? t('第 {done}/{total}', { done, total }) : t('已写 {n} 段', { n: done }),
        tone: 'go',
      };
    }
    return { text: card.kind === 'chat' ? t('生成中…') : t('译文中…'), tone: 'go' };
  }
  if (card.state === 'failed') return { text: t('失败'), tone: 'err' };
  if (card.state === 'stopped') return { text: t('已停止'), tone: 'dim' };
  if (card.state === 'cached') return { text: t('缓存 · 文件未改动'), tone: 'dim' };
  const count = paragraphList(card.text).length;
  return { text: `${count ? t('{n} 段', { n: count }) : t('完成')}${elapsed(card)}`, tone: 'dim' };
}

const fileChip = (path: string, title: string): string =>
  `<span class="fchip" title="${esc(path || title)}">${I.sheet}<span>${esc(baseName(path) || title)}</span></span>`;

/** 卡片正文：翻译只显示译文，对话原样；失败写原因，流式挂光标。 */
function cardBody(card: Card): string {
  if (card.state === 'failed') {
    return (
      `<div class="card-fail">${esc(card.error || t('agent 没有返回结果'))}` +
      `<span class="why">${t('这一轮没有拿到结果；文件没有被改动，可以重试。')}</span></div>`
    );
  }
  if (card.state === 'pending') {
    return `<div class="card-idle"><span class="spin"></span>${esc(stateReading(card).text)}</div>${toolsHTML(card)}`;
  }
  const html = mdToHtml(card.text);
  const caret = card.state === 'streaming' ? '<span class="caret"></span>' : '';
  const tools = toolsHTML(card);
  const note =
    card.state === 'stopped'
      ? `<div class="card-note">${t('已停止 · 保留了已译出的部分')}</div>`
      : card.truncated
        ? `<div class="card-note">${t('结果被截断（达到模型的单轮上限）')}</div>`
        : '';
  return `<div class="md">${html}${caret}</div>${note}${tools}`;
}

/**
 * 动作条的按钮：只剩图标，文字进气泡（`data-tip`，短语放 `data-sub`）。
 * 同一个字符串也做 `aria-label`——没有文字的按钮，读屏否则只剩「按钮」。
 */
function actBtn(cls: string, attr: string, tip: string, icon: string, sub = ''): string {
  return (
    `<button${cls ? ` class="${cls}"` : ''} ${attr} data-tip="${tip}"` +
    `${sub ? ` data-sub="${sub}"` : ''} aria-label="${tip}">${icon}</button>`
  );
}

/** 动作条：随状态变——运行中什么都不给（停止在输入框），失败只给重试。 */
function cardActions(card: Card): string {
  const id = esc(card.requestId);
  const open = (cls: string) =>
    actBtn(cls, `data-cardopen="${id}"`, t('在面板中打开'), I.sheet, t('⌥ 点击开到新面板区'));
  if (card.state === 'failed') {
    return (
      `<div class="card-acts">${actBtn('pri', `data-cardretry="${id}"`, t('重试'), I.rotate)}` +
      `<span class="hint">${t('失败不影响磁盘上的文件')}</span></div>`
    );
  }
  if (card.state === 'stopped') {
    return (
      `<div class="card-acts">${actBtn('', `data-cardcopy="${id}"`, t('复制已出的部分'), I.copy)}` +
      `${actBtn('quiet', `data-cardretry="${id}"`, t('重试'), I.rotate)}</div>`
    );
  }
  if (card.state !== 'done' && card.state !== 'cached') return '';
  if (card.kind === 'chat') {
    // 对话里翻出来的也是成品：这一轮有就给「在面板中打开」，不再只有入口那一张卡能给。
    const entry = submissionOfRequest(card.requestId) ? open('pri') : '';
    return `<div class="card-acts">${entry}${actBtn('', `data-cardcopy="${id}"`, t('复制'), I.copy)}</div>`;
  }
  return (
    `<div class="card-acts">` +
    open('pri') +
    actBtn('', `data-cardcopy="${id}"`, t('复制'), I.copy) +
    actBtn('', `data-cardexport="${id}"`, t('导出'), I.down) +
    actBtn('quiet gap', `data-cardretry="${id}"`, t('重试'), I.rotate) +
    `</div>`
  );
}

/** 工具行按种类选图标：读者一眼看出这一步是读、是写、还是跑命令。 */
const TOOL_ICON: Record<string, string> = {
  read: I.eye,
  edit: I.pencil,
  delete: I.trash,
  move: I.transfer,
  search: I.search,
  execute: I.terminal,
  think: I.spark,
  fetch: I.down,
  switch_mode: I.auto,
};

const TOOL_STATE: Record<string, string> = {
  pending: '待执行',
  in_progress: '执行中',
  completed: '完成',
  failed: '失败',
};

/** 一行工具调用：标题 + 状态，有产出就折起来，点开头展开成一段等宽文本。 */
function toolHTML(requestId: string, row: ToolRow): string {
  const icon = TOOL_ICON[row.kind] ?? I.more;
  const tone = row.status === 'failed' ? ' err' : row.status === 'completed' ? ' ok' : '';
  const state = TOOL_STATE[row.status] ?? '';
  const head =
    `<button class="th" data-toolreq="${esc(requestId)}" data-toolid="${esc(row.id)}" aria-expanded="${row.open}">` +
    icon +
    `<span class="nm">${esc(row.title || t('工具调用'))}</span>` +
    (row.path ? `<span class="px">${esc(baseName(row.path))}</span>` : '') +
    (state ? `<span class="st${tone}">${esc(t(state))}</span>` : '') +
    (row.output ? `<span class="ch">${I.chevD}</span>` : '') +
    `</button>`;
  const body = row.open && row.output ? `<pre class="td">${esc(row.output)}</pre>` : '';
  return `<div class="tool" data-status="${esc(row.status)}">${head}${body}</div>`;
}

/** 摘要里按工具种类分的那几类；`bay:` 开头的算是把东西交给 Bay。 */
const TOOL_GROUP: Record<string, string> = {
  read: '读',
  edit: '改',
  delete: '删',
  move: '移',
  search: '搜',
  execute: '运行',
  think: '想',
  fetch: '取',
  switch_mode: '换',
};

export type TraySummary = {
  count: number;
  /** `读 6 · 运行 3`：按第一次出现的顺序排，不排序。 */
  mix: string;
  /** 正在跑的那一条；都停了就是空串。 */
  running: string;
  failed: number;
};

/**
 * 工具筐的头：几条、各是哪类、在跑哪条、几条失败。少于两条不值得收——
 * 多一层壳反而更吵，所以给 `null`，调用方退回原来的单行。
 */
export function trayOf(tools: ToolRow[]): TraySummary | null {
  if (tools.length < 2) return null;
  const groups = new Map<string, number>();
  let running = '';
  let failed = 0;
  for (const row of tools) {
    const group = row.title.startsWith('bay:') ? t('交付') : t(TOOL_GROUP[row.kind] ?? '其他');
    groups.set(group, (groups.get(group) ?? 0) + 1);
    if (row.status === 'failed') failed += 1;
    if (row.status === 'pending' || row.status === 'in_progress') running = row.title || t('工具调用');
  }
  const mix = [...groups].map(([name, count]) => `${name} ${count}`).join(' · ');
  return { count: tools.length, mix, running, failed };
}

/** 收起时是「在跑哪条」或「几条失败」，完成态右侧不写字（卡片头已经有读数）。 */
function trayState(tray: TraySummary): string {
  if (tray.running) return `<span class="st"><span class="spin"></span>${esc(tray.running)}</span>`;
  if (tray.failed) return `<span class="st err">${t('{n} 失败', { n: tray.failed })}</span>`;
  return '';
}

/** 工具区：只有一条就还是那一行；两条以上收进筐，点筐头展开。 */
function toolsHTML(card: Card): string {
  const tray = trayOf(card.tools);
  if (!tray) return card.tools.map((row) => toolHTML(card.requestId, row)).join('');
  const open = card.trayOpen;
  const head =
    `<button class="trayhead" data-trayreq="${esc(card.requestId)}" aria-expanded="${open}">` +
    I.list +
    `<span class="nm">${t('{n} 次工具调用', { n: tray.count })}</span>` +
    `<span class="mix">${esc(tray.mix)}</span>` +
    trayState(tray) +
    `<span class="ch">${I.chevD}</span>` +
    `</button>`;
  // 收着的时候不铺行：几十行、每行一枚图标，流式每重建一次都要白解析一遍（点开才画）。
  const body = open
    ? `<div class="traybody">${card.tools.map((row) => toolHTML(card.requestId, row)).join('')}</div>`
    : '';
  return `<div class="tray" data-open="${open ? '1' : '0'}">${head}${body}</div>`;
}

/** 授权卡：卡在对话末尾等一句话，按钮就是 agent 给的那几个选项。 */
function permissionHTML(request: PermissionRequest): string {
  const buttons = request.options
    .map((option) => {
      const tone = option.kind.startsWith('allow')
        ? ' pri'
        : option.kind.startsWith('reject')
          ? ' quiet gap'
          : '';
      return (
        `<button class="pbtn${tone}" data-permact="${esc(request.permissionId)}" data-option="${esc(option.optionId)}">` +
        `${esc(option.name)}</button>`
      );
    })
    .join('');
  return (
    `<div class="perm" data-perm="${esc(request.permissionId)}">` +
    `<div class="ph">${I.info}<span>${esc(request.title)}</span></div>` +
    (request.detail ? `<div class="pb"><span class="hint">${esc(request.detail)}</span></div>` : '') +
    `<div class="pf">${buttons}</div>` +
    `</div>`
  );
}

/** 记下一条授权请求：它属于哪一轮由 Rust 那边给，答完由调用方清。 */
export function setPermission(pageId: string, request: PermissionRequest): void {
  conversationOf(pageId).permission = request;
  markHistoryDirty(pageId);
}

export function permissionOf(pageId: string): PermissionRequest | null {
  return conversationOf(pageId).permission;
}

export function clearPermission(pageId: string): void {
  conversationOf(pageId).permission = null;
  markHistoryDirty(pageId);
}

function cardHTML(card: Card): string {
  const reading = stateReading(card);
  const head =
    `<div class="card-head">` +
    (card.sourcePath ? fileChip(card.sourcePath, card.title) : `<span class="card-title">${esc(card.title)}</span>`) +
    (card.sub ? `<span class="card-sub">${esc(card.sub)}</span>` : '') +
    `<span class="card-state ${reading.tone}">${reading.tone === 'go' ? '<span class="spin"></span>' : ''}${esc(reading.text)}</span>` +
    `<button class="card-menu" aria-label="${t('卡片菜单')}">${I.more}</button>` +
    `</div>`;
  return (
    `<article class="trcard" data-card="${esc(card.requestId)}" data-state="${card.state}">` +
    head +
    `<div class="card-body">${cardBody(card)}</div>` +
    cardActions(card) +
    `</article>`
  );
}

/** 对话区的正文：用户说的话与卡片按发生顺序串起来，不是先排完话再排卡片。 */
export function chatHTML(pageId: string): string {
  const conv = conversationOf(pageId);
  const items = conv.items
    .map((item) =>
      item.kind === 'line'
        ? `<div class="chatline ${item.line.role}">${esc(item.line.text)}</div>`
        : cardHTML(item.card),
    )
    .join('');
  const notice = noticeHTML(conv.notice);
  return notice + items + (conv.permission ? permissionHTML(conv.permission) : '');
}

/** 恢复提示：只在会话刚接上/接不上时出现，发出下一条消息就收。 */
function noticeHTML(notice: HistoryNotice | null): string {
  if (!notice) return '';
  if (notice.kind === 'restored') {
    const rounds = notice.count ? ` · ${t('<b>{n}</b> 轮对话', { n: notice.count })}` : '';
    return `<div class="chatnote"><span class="ico">↺</span><span>${t('已恢复上次会话{rounds}。', { rounds })}</span></div>`;
  }
  return `<div class="chatnote warn"><span class="ico">!</span><span>${t('这个 agent 不支持恢复历史：<b>已开新会话</b>，上面的记录只是存档，模型看不到。')}</span></div>`;
}

/** 重画一块 Agent 面板的对话区；贴底才跟着滚，往上翻不动。 */
export function paintChat(pageId: string): void {
  const box = document.querySelector<HTMLElement>(`.chat[data-chat="${pageId}"]`);
  if (!box) return;
  const html = chatHTML(pageId);
  // 空态由 agentPaneHTML 铺在 chat 里：没有内容时一个字都别动，清掉就成了白板。
  if (!html) return;
  const stick = pinned.get(pageId) ?? true;
  box.innerHTML = html;
  if (stick) box.scrollTop = box.scrollHeight;
  else box.scrollTop = Math.min(box.scrollTop, box.scrollHeight - box.clientHeight);
}

/** 两次重建之间至少隔这么久：一帧重建一次的话，长回答里主线程会被吃满（实测一块 2 万字的卡片一帧要 4~9ms）。 */
/**
 * 两次重建之间的间隔：下限就是它，之后跟着上一次重建实际花了多久自适应。
 * 重建里 WebKit 会把整篇文档的布局算出来（实测大对话里一次几十毫秒），
 * 按 50ms 一次地重建会把主线程吃满，滚动和拖动就跟着卡。
 */
const PATCH_GAP_MIN_MS = 50;
const PATCH_GAP_MAX_MS = 400;
const patchRaf = new Set<string>();
const patchAt = new Map<string, number>();
const patchGap = new Map<string, number>();

/**
 * 流式只换这一张卡片的正文与读数，不重画整块对话。
 * 一轮回答会来几十上百个增量，所以跟着帧走，但两次重建之间留出间隔，
 * 并且间隔按上一次的耗时放开：一次重建越贵，下一次拉得越开，给滚动和拖动留出余量；快的时候自己收回 50ms。
 * 冷却里也要把帧排上，尾包不会丢——卡片最终一定是最后收到的样子。
 */
export function patchCard(requestId: string): void {
  if (patchRaf.has(requestId)) return;
  patchRaf.add(requestId);
  const tick = (): void => {
    const gap = patchGap.get(requestId) ?? PATCH_GAP_MIN_MS;
    const wait = gap - (performance.now() - (patchAt.get(requestId) ?? 0));
    if (wait > 0) {
      requestAnimationFrame(tick);
      return;
    }
    patchRaf.delete(requestId);
    const started = performance.now();
    patchAt.set(requestId, started);
    patchCardNow(requestId);
    const cost = performance.now() - started;
    patchGap.set(requestId, Math.min(PATCH_GAP_MAX_MS, Math.max(PATCH_GAP_MIN_MS, cost * 4)));
  };
  requestAnimationFrame(tick);
}

function patchCardNow(requestId: string): void {
  const entry = cardsByRequest.get(requestId);
  if (!entry) return;
  const node = document.querySelector<HTMLElement>(`.trcard[data-card="${requestId}"]`);
  if (!node) return;
  const fresh = document.createElement('div');
  fresh.innerHTML = cardHTML(entry.card);
  node.replaceWith(fresh.firstElementChild as HTMLElement);
  const box = document.querySelector<HTMLElement>(`.chat[data-chat="${entry.pageId}"]`);
  if (box && (pinned.get(entry.pageId) ?? true)) box.scrollTop = box.scrollHeight;
}

/** 对话区的滚动位置变化时记一笔：贴底才继续跟随。 */
export function trackPinned(pageId: string): void {
  const box = document.querySelector<HTMLElement>(`.chat[data-chat="${pageId}"]`);
  if (!box) return;
  pinned.set(pageId, box.scrollHeight - box.scrollTop - box.clientHeight < 24);
}

/** 会话配置项（模型 / 推理强度…）的胶囊按钮：只印当前值，点开的菜单第一行才说类别。 */
function configChips(pageId: string): string {
  const options = agentConfigOptions(commandOfPage(pageId)).filter(
    (option) => option.kind === 'boolean' || option.options.length > 0,
  );
  if (!options.length) return '';
  return options
    .map(
      (option) =>
        `<button class="cfchip" data-config="${esc(option.id)}" aria-haspopup="menu" title="${esc(option.name)}">` +
        `<span class="val">${esc(configCurrentLabel(option))}</span>${I.chevD}</button>`,
    )
    .join('');
}

export type PaneStatus = 'live' | 'connecting' | 'idle';

function statusHTML(state: PaneStatus): string {
  if (state === 'live') return `<span class="agent-status live">${t('可用')}</span>`;
  if (state === 'connecting') return `<span class="agent-status"><span class="spin"></span>${t('连接中…')}</span>`;
  // 断了就地把重连挂在这句话上：不用先想起面板菜单里还有一条。
  return `<button class="agent-status off" data-agentreconnect="1" title="${t('重新连接 agent ⌘R')}">${t('未连接 · 重新连接')}</button>`;
}

/** Bay 自己的命令：动作在 Bay 这边（翻译、换语言、清会话），不发给 agent。 */
export const SLASH_COMMANDS: { name: string; desc: string }[] = [
  { name: 'translate', desc: '翻译引用的文件或后面的文字' },
  { name: 'lang', desc: '换目标语言' },
  { name: 'clear', desc: '清空对话，开新会话' },
];

/** 命令表的一行。`from` 决定发送时走哪条路：bay 自己干，agent 的原样交给它。 */
export type SlashCommand = { name: string; desc: string; hint?: string; from: 'bay' | 'agent' };

function bayTable(): SlashCommand[] {
  return SLASH_COMMANDS.map((command) => ({ name: command.name, desc: t(command.desc), from: 'bay' as const }));
}

/** 这块面板绑的那条命令连着没：命令表只在连着时算数。 */
function agentConnected(pageId: string): boolean {
  const page = pageOfId(pageId);
  const command = page?.kind === 'agent' ? pageAgent(page) : '';
  return Boolean(command && agentRuntimeOf(command).connected);
}

/** 这块面板那个 agent 报上来的命令；没连上就不算——进程没了，它报的表一起作废。 */
function agentTable(pageId: string): SlashCommand[] {
  const page = pageOfId(pageId);
  const command = page?.kind === 'agent' ? pageAgent(page) : '';
  const runtime = command ? agentRuntimeOf(command) : undefined;
  if (!runtime?.connected) return [];
  const builtin = new Set(SLASH_COMMANDS.map((item) => item.name));
  return runtime.commands
    .filter((item) => !builtin.has(item.name))
    .map((item) => ({ name: item.name, desc: item.description, hint: item.hint, from: 'agent' as const }));
}

/** 菜单与发送共用的那一份：内置三条在前，agent 报的按它给的顺序接在后面。 */
export function slashTable(pageId: string): SlashCommand[] {
  return [...bayTable(), ...agentTable(pageId)];
}

/**
 * 这个 agent 报过命令表没。报过就只认表里的（打错了挡一下，别把猜的东西发出去）；
 * 没报（DSH 的 ACP 一条都不报）就没法判断，`/名字` 原样发给它，认不认它自己说了算。
 */
export function agentReportsCommands(pageId: string): boolean {
  return agentTable(pageId).length > 0;
}

/**
 * 发送时解析这一行：命令名 + 命令后面那段（`/translate 你好` → args 是「你好」）。
 * 名字放宽到「不含空白即可」：skill 名常带 `-` 或 `:`（`code-review`、`mcp:xxx`）。
 * 参数不在这里丢掉——`/translate` 的原文就在里面，没引用文件时全靠它。
 */
export function parseSlashCommand(draft: string): { name: string; args: string } | null {
  const found = /^\/([^\s]+)\s*([\s\S]*)$/.exec(draft);
  return found ? { name: found[1], args: found[2].trim() } : null;
}

/** 输入框里打了 `/xx`：先给名字前缀命中的，再给名字里含的，最后给描述里含的。 */
export function slashMatches(draft: string, table: SlashCommand[] = bayTable()): SlashCommand[] {
  // 不 trim：打下空格说明已经在填参数了，表该收起来。
  const typed = /^\/(\S*)$/.exec(draft);
  if (!typed) return [];
  const query = typed[1].toLowerCase();
  if (!query) return table;
  const prefix = table.filter((command) => command.name.toLowerCase().startsWith(query));
  const named = table.filter(
    (command) => !prefix.includes(command) && command.name.toLowerCase().includes(query),
  );
  const described = table.filter(
    (command) => !prefix.includes(command) && !named.includes(command) && command.desc.toLowerCase().includes(query),
  );
  return [...prefix, ...named, ...described];
}

/**
 * 命令表的行：跟着输入框走，选中项由 findOf(...).slash 决定。
 * 整张表都画进那个能滚的浮层里（agent 能报一百多条），↑/↓ 走的是完整的表，
 * 不用靠继续打字才够得着后面几行；agent 一条都没报（DSH 的 ACP 现在就是这样）时
 * 也把这件事说出来，别让人以为表坏了。
 */
export function slashRowsHTML(pageId: string, draft: string): string {
  const table = slashTable(pageId);
  const matches = slashMatches(draft, table);
  if (!matches.length) return '';
  const picked = Math.min(findOf(pageId).slash, matches.length - 1);
  const rows = matches
    .map((command, index) => {
      const on = index === picked ? ' on' : '';
      const hint = command.hint ? `<span class="hint">${esc(command.hint)}</span>` : '';
      const from = command.from === 'bay' ? `<span class="from">Bay</span>` : '';
      return (
        `<button class="row2${on}" data-slash="${esc(command.name)}" role="option" aria-selected="${index === picked}">` +
        `<code>/${esc(command.name)}</code><span>${esc(command.desc)}</span>${hint}${from}</button>`
      );
    })
    .join('');
  const none = agentConnected(pageId) && !agentTable(pageId).length
    ? `<div class="none">${t('还没收到 agent 的命令表；打 /名字 也照样发给它。')}</div>`
    : '';
  return rows + none;
}

/**
 * 命令表是「草稿 + 这块面板那个 agent 报的命令」的函数：面板重画（连接状态、命令表变了）
 * 之后照当前草稿重新铺一次，别让一张已经铺开的表被重画抹掉、也不让它停在旧内容上。
 */
export function paintSlashMenu(pageId: string): void {
  const box = document.querySelector<HTMLElement>(`[data-slashfor="${pageId}"]`);
  if (!box) return;
  const state = composerOf(pageId);
  const rows = state.slashOff ? '' : slashRowsHTML(pageId, state.draft);
  box.innerHTML = rows;
  box.hidden = !rows;
  if (!rows) {
    findOf(pageId).slash = 0;
    return;
  }
  // 表能有一百多行：↑/↓ 走到浮层外面时把它滚进来，别让选中项跑没了。
  box.querySelector<HTMLElement>('.row2.on')?.scrollIntoView({ block: 'nearest' });
}

/** Esc 收起命令表：草稿留着，敲下一个字再铺开。 */
export function hideSlashMenu(pageId: string): void {
  composerOf(pageId).slashOff = true;
  paintSlashMenu(pageId);
}

/** 查找条：常驻在对话上方，⌘F 时才显形；命中数由 main 往里面写。 */
function findBarHTML(pageId: string): string {
  const state = findOf(pageId);
  return (
    `<div class="findbar" data-findbar="${pageId}"${state.open ? '' : ' hidden'}>` +
    I.search +
    `<input data-find="${pageId}" value="${esc(state.query)}" placeholder="${t('在这个对话里查找')}" autocomplete="off" spellcheck="false" />` +
    `<span class="cnt" data-findcnt="${pageId}"></span>` +
    `<button class="step" data-findstep="-1" title="${t('上一处 ⇧⏎')}">${I.chevD}</button>` +
    `<button class="step up" data-findstep="1" title="${t('下一处 ⏎')}">${I.chevD}</button>` +
    `<button class="x" data-findclose="1" title="${t('关闭 Esc')}">×</button>` +
    `</div>`
  );
}

/**
 * 未配置时的空态：四个内置项一张表，开关就是「用它」——打开＝写命令 + 立刻连一次，不跳设置页。
 * 和设置页那一张表逐字相同，只是没有「自定义」行。
 */
function setupHTML(): string {
  const failed = agentProbeError();
  if (failed) {
    return (
      `<div class="agent-setup"><b>${t('没拿到本机探测结果')}</b>` +
      `<p>${esc(failed)}</p>` +
      `<button class="setup-btn" data-agentprobe="1">${t('再试一次')}</button>` +
      `<p class="fine">${t('一直不行就重启 Bay。')}</p></div>`
    );
  }
  if (!agentProbes().length) {
    return `<div class="agent-setup"><b>${t('选一个 agent')}</b><p>${t('正在探测本机装了什么……')}</p></div>`;
  }
  const link = agentLink();
  return (
    `<div class="agent-setup agent-choose">` +
    `<p class="lead">${t('探到的都在这里。打开开关就用它，翻译和对话都走它。')}</p>` +
    `<div class="setrows">${AGENT_PRESETS.map((preset) => agentRowHTML(preset, false, link)).join('')}</div>` +
    `<p class="fine">${t('没有想用的？')}<button class="linkbtn" data-agentmenu="1">${t('自定义命令…')}</button></p>` +
    `</div>`
  );
}

/** 行渲染要的那一小撮运行时状态：能不能连、连上了没、报了什么。 */
export function agentLink(): AgentLink {
  const runtime = agentRuntime();
  return {
    connected: runtime.connected,
    connecting: runtime.connecting,
    sessionError: runtime.sessionError ?? '',
    error: runtime.error,
  };
}

/** 空态：三件能做的事 + 一行拖放说明，不是一句「说点什么」。 */
function emptyHTML(configured: boolean): string {
  if (!configured) return setupHTML();
  return (
    `<div class="agent-empty">` +
    `<div class="eh">${I.spark}<b>${t('让 agent 处理这些文件')}</b></div>` +
    `<p>${t('Bay 不读文件内容：它只把绝对路径交给 agent，模型在你选的 agent 那边。')}</p>` +
    `<button class="estart" data-estart="translate">${I.translate}<span><b>${t('翻译选中的文件')}</b>` +
    `<small>${t('按当前目标语言出译文')}</small></span></button>` +
    `<button class="estart" data-estart="write">${I.pencil}<span><b>${t('写一句指令')}</b>` +
    `<small>${t('拖进来的文件会成为引用，路径随指令一起发出')}</small></span></button>` +
    `<button class="estart" data-estart="command">${I.slashIcon}<span><b>${t('看可用命令')}</b>` +
    `<small>${t('输入 / 打开命令表')}</small></span></button>` +
    `<p class="fine">${t('拖到对话区＝发起翻译 · 拖到输入框＝引用')}</p>` +
    `</div>`
  );
}

/** 命令胶囊：命令名是一整块，× 或退格一次删掉。 */
function commandChipHTML(name: string): string {
  return (
    `<span class="ref cmd" title="/${esc(name)} · ${t('退格删掉')}"><code>/${esc(name)}</code>` +
    `<button data-commanddrop="1" title="${t('删除命令')}">×</button></span>`
  );
}

/** 有了命令胶囊，占位文案只说这条命令还差什么。 */
function commandHint(pageId: string, name: string, hasRefs: boolean): string {
  const command = slashTable(pageId).find((item) => item.name === name);
  // Agent 报的命令带参数提示就用它的原话；没说就不替它下结论，退回通用占位。
  if (command?.hint) return command.hint;
  if (command?.from === 'agent') return '';
  if (name !== 'translate') return t('这条命令不用参数');
  return hasRefs ? t('留着空的就翻引用这批文件') : t('要翻的文字；或把文件拖进来当引用');
}

/** 输入框：一整块卡片，一行起，随内容长；发送键三态（可发 / 停止 / 灰）。 */
function composerHTML(pageId: string, state: PaneStatus, running: boolean): string {
  const composer = composerOf(pageId);
  const command = composer.command ? commandChipHTML(composer.command) : '';
  const refs = composer.refs
    .map(
      (path) =>
        `<span class="ref" title="${esc(path)}">${I.sheet}<span>${esc(baseName(path))}</span>` +
        `<button data-refdrop="${esc(path)}" title="${t('移除引用')}">×</button></span>`,
    )
    .join('');
  const chips = configChips(pageId);
  const configured = state !== 'idle';
  const canSend =
    configured &&
    !running &&
    (composer.draft.trim().length > 0 || composer.refs.length > 0 || Boolean(composer.command));
  const send = running
    ? `<button class="send stop" data-send="${esc(pageId)}" aria-label="${t('停止')}" title="${t('停止这一轮 Esc')}">${I.stop}</button>`
    : `<button class="send" data-send="${esc(pageId)}" aria-label="${t('发送')}" title="${t('发送 ⏎')}"${canSend ? '' : ' disabled'}>${I.send}</button>`;
  // 提示不占独立一行：生成中要说的「可以继续写、会排队」放进占位文案，空着时自然读得到。
  const hint = composer.command ? commandHint(pageId, composer.command, composer.refs.length > 0) : '';
  const placeholder = running ? t('生成中可以继续写，发送会排队') : hint || t('写指令，拖文件进来当引用…');
  // 放大键：输入框自己增高，面板不动。放大态常驻一句「连按两次发送」，放大键换成向内的 ⤡。
  const zoomLabel = composer.zoom ? t('还原输入框') : t('放大输入框');
  const zoomBtn =
    `<button class="zoombtn${composer.zoom ? ' on' : ''}" data-zoom="${esc(pageId)}" title="${zoomLabel}" aria-label="${zoomLabel}">` +
    (composer.zoom ? I.restore : I.max) +
    `</button>`;
  const cfhint = composer.zoom ? t('放大中：⏎ 连按两次发送') : '';
  return (
    `<div class="composer${composer.zoom ? ' zoom' : ''}" data-drop data-drop-ref="1">` +
    (refs ? `<div class="refs">${refs}</div>` : '') +
    // 命令胶囊和正文同一行：胶囊占住开头，参数接着写；正文换行时胶囊停在第一行。
    `<div class="cline">` +
    command +
    `<textarea class="box" data-composer="${esc(pageId)}" rows="1" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false">${esc(composer.draft)}</textarea>` +
    `</div>` +
    `<div class="cfoot">${chips ? `<span class="cfchips">${chips}</span>` : ''}` +
    `<span class="cfhint" data-cfhint="${esc(pageId)}">${esc(cfhint)}</span>` +
    zoomBtn +
    send +
    `</div>` +
    `</div>`
  );
}

/** 提示位里那句「放大中：⏎ 连按两次发送」；清掉待确认态时回到这一句。 */
function composerHintText(pageId: string): string {
  return composerOf(pageId).zoom ? t('放大中：⏎ 连按两次发送') : '';
}

function composerCard(pageId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-composer="${pageId}"]`)?.closest<HTMLElement>('.composer') ?? null;
}

/**
 * 放大 / 还原输入框：只切状态并就地改这一块（整块重画会把光标和输入法打断）。
 * 放大态的高度由 CSS 定，textarea 交给 100% 自己滚；还原时按内容重算高度。
 */
export function setComposerZoom(pageId: string, zoom: boolean): void {
  composerOf(pageId).zoom = zoom;
  const box = document.querySelector<HTMLTextAreaElement>(`[data-composer="${pageId}"]`);
  const card = composerCard(pageId);
  if (!box || !card) return;
  card.classList.toggle('zoom', zoom);
  const btn = card.querySelector<HTMLElement>('[data-zoom]');
  if (btn) {
    const label = zoom ? t('还原输入框') : t('放大输入框');
    btn.classList.toggle('on', zoom);
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = zoom ? I.restore : I.max;
  }
  clearComposerArm(pageId);
  if (zoom) {
    box.style.height = '';
  } else {
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 200)}px`;
  }
  box.focus();
}

const armTimers = new Map<string, number>();

/** 放大态的第一记 ⏎：抖一下发送键、提示「再按一次」，窗口到点自己收回。 */
export function armComposerSend(pageId: string, windowMs: number): void {
  const card = composerCard(pageId);
  if (!card) return;
  const send = card.querySelector<HTMLButtonElement>('.send');
  const cfhint = card.querySelector<HTMLElement>('[data-cfhint]');
  if (send) {
    send.classList.remove('shake');
    void send.offsetWidth; // 先摘类再强制回流，连按才能重播抖动
    send.classList.add('shake');
  }
  if (cfhint) {
    cfhint.classList.add('wait');
    cfhint.textContent = t('再按一次 ⏎ 发送');
  }
  const prev = armTimers.get(pageId);
  if (prev) clearTimeout(prev);
  armTimers.set(
    pageId,
    window.setTimeout(() => {
      armTimers.delete(pageId);
      const cardNow = composerCard(pageId);
      cardNow?.querySelector<HTMLButtonElement>('.send')?.classList.remove('shake');
      const hintNow = cardNow?.querySelector<HTMLElement>('[data-cfhint]');
      if (hintNow) {
        hintNow.classList.remove('wait');
        hintNow.textContent = composerHintText(pageId);
      }
    }, windowMs),
  );
}

/** 收起「等第二下」的外观（发送、打字打断、还原输入框都走这里）。 */
export function clearComposerArm(pageId: string): void {
  const timer = armTimers.get(pageId);
  if (timer) {
    clearTimeout(timer);
    armTimers.delete(pageId);
  }
  const card = composerCard(pageId);
  card?.querySelector<HTMLButtonElement>('.send')?.classList.remove('shake');
  const cfhint = card?.querySelector<HTMLElement>('[data-cfhint]');
  if (cfhint) {
    cfhint.classList.remove('wait');
    cfhint.textContent = composerHintText(pageId);
  }
}

/**
 * Agent 面板：一条工具区（agent 选择器 + 连接状态 + 面板菜单）、对话区、输入框。
 * 刷新对话在窗口工具栏上（它是这一页的动作，不是面板头的身份）；`configured` 是「设过默认 agent 没」，
 * 与连没连上无关——没配才给那张选择表，配了没连上只是头部那句「未连接 · 重新连接」。
 */
export function agentPaneHTML(
  pageId: string,
  label: string,
  configured: boolean,
  state: PaneStatus,
  running: boolean,
  chrome: string,
): string {
  const empty = conversationOf(pageId).items.length === 0;
  return `<section class="pane agent" data-pane="${pageId}">
      <div class="pathbar">
        <span class="agent-head">${I.spark}<button class="agent-pick" data-agentmenu="1" aria-haspopup="menu" title="${t('选择 agent')}"><span>${esc(label)}</span>${I.chevD}</button></span>
        ${paneGripHTML()}
        ${statusHTML(state)}
        ${chrome}
        <button class="pb-btn" data-pact="more" title="${t('面板菜单')}">${I.more}</button>
      </div>
      <div class="chatwrap">
        ${findBarHTML(pageId)}
        <div class="chat" data-chat="${pageId}" aria-live="polite" role="log">${empty ? emptyHTML(configured) : ''}</div>
        <div class="slash" data-slashfor="${pageId}" role="listbox" hidden></div>
        <div class="agent-drop" data-agentdrop="${pageId}" hidden>
          <div class="dropzone" data-drop data-drop-agent="translate"><b>${t('翻译这批文件')}</b><small>${t('按当前目标语言出译文')}</small></div>
          <div class="dropzone alt"><b>${t('放进输入框当引用')}</b><small>${t('不发起请求，松手后接着写指令')}</small></div>
        </div>
      </div>
      ${composerHTML(pageId, state, running)}
    </section>`;
}

/** 结果面板：头部只剩身份（标题 chip）与撑满 / 关闭 / ⋯；导出、复制、Finder 在窗口工具栏上。 */
export function resultPaneHTML(pageId: string, title: string, path: string, chrome: string): string {
  return `<section class="pane result" data-pane="${pageId}">
      <div class="pathbar result-head">
        <span class="fchip" title="${esc(path)}">${I.sheet}<span>${esc(title || t('结果'))}</span></span>
        ${paneGripHTML()}
        <span class="result-actions">
          ${chrome}
          <button class="pb-btn" data-pact="more" title="${t('面板菜单')}">${I.more}</button>
        </span>
      </div>
      <div class="vrail" data-vrail="${pageId}" role="tablist" aria-label="${t('结果历史')}" hidden></div>
      <div class="result-body" data-result="${pageId}"></div>
    </section>`;
}
