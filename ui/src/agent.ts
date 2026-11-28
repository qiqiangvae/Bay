import { baseName, esc } from './format';
import { I } from './icons';
import type { AgentConfigOption } from './ipc';
import { mdToHtml } from './md';
import { paragraphList, sessionTitle, translatedText } from './translate';

/** Agent 的运行期状态：连接与名字。只活在内存里，后续步骤由 ACP 会话更新。 */
export type AgentRuntime = { connected: boolean; connecting: boolean; name: string; config: AgentConfigOption[] };
let runtime: AgentRuntime = { connected: false, connecting: false, name: '', config: [] };
export function agentRuntime(): AgentRuntime {
  return runtime;
}
export function setAgentRuntime(next: Partial<AgentRuntime>): void {
  runtime = { ...runtime, ...next };
}

/** agent 报上来的会话配置项：模型、推理强度都在这份里，前端只负责摆出来。 */
export function agentConfigOptions(): AgentConfigOption[] {
  return runtime.config;
}

/** 配置项当前值的显示名；select 找不到对应项时退回原始值。 */
export function configCurrentLabel(option: AgentConfigOption): string {
  if (option.kind === 'boolean') return option.current === 'true' ? '开' : '关';
  return option.options.find((item) => item.value === option.current)?.name ?? option.current;
}

/** 配置项在胶囊上的类别名：模型 / 推理 / 其它按 agent 报的 category 归一。 */
function configCategory(option: AgentConfigOption): string {
  if (option.category === 'model') return '模型';
  if (option.category === 'thought_level') return '推理';
  if (option.category === 'mode') return '模式';
  return option.name;
}

export type CardState = 'pending' | 'streaming' | 'done' | 'stopped' | 'failed' | 'cached';

/** 卡片的来路：固定入口的翻译，还是输入框里手打的一句。 */
export type CardKind = 'translate' | 'chat';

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
  /** 最近一次工具调用的名字；只做一行提示，不铺时间线。 */
  tool: string;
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
};

export type Line = { role: 'user' | 'agent'; text: string };

/** 对话流里的一条：用户说的话，或者一张请求卡片。两者按发生顺序进同一个数组。 */
export type ChatItem = { kind: 'line'; line: Line } | { kind: 'card'; card: Card };

export type Conversation = {
  items: ChatItem[];
  /** 本会话是否已经自动开过结果面板；用户手动关过之后不再自动开。 */
  autoOpened: boolean;
  userClosed: boolean;
};

/** 有没有一轮请求在跑：发送键要在这时候变成停止。 */
let running: string | null = null;
export function isRunning(): boolean {
  return running !== null;
}
export function runningRequestId(): string | null {
  return running;
}
export function setRunningRequestId(requestId: string | null): void {
  running = requestId;
}

const conversations = new Map<string, Conversation>();
const cardsByRequest = new Map<string, { pageId: string; card: Card }>();
/** 对话是否贴着底：贴底才跟着新内容滚，往上翻就不动。 */
const pinned = new Map<string, boolean>();

export function conversationOf(pageId: string): Conversation {
  let conv = conversations.get(pageId);
  if (!conv) {
    conv = { items: [], autoOpened: false, userClosed: false };
    conversations.set(pageId, conv);
  }
  return conv;
}

/** 丢掉一个面板的会话（关标签时连对话一起走）。 */
export function forgetConversation(pageId: string): void {
  composers.delete(pageId);
  pinned.delete(pageId);
  const conv = conversations.get(pageId);
  if (!conv) return;
  for (const item of conv.items) if (item.kind === 'card') cardsByRequest.delete(item.card.requestId);
  conversations.delete(pageId);
}

/** 丢掉所有不在场的会话：关标签、关面板区、删工作区之后统一走这里。 */
export function forgetConversationsExcept(alive: Set<string>): void {
  for (const pageId of [...conversations.keys()]) {
    if (!alive.has(pageId)) forgetConversation(pageId);
  }
}

/** 输入框的草稿与「引用」的文件路径。存这儿是因为整块面板会被重画，DOM 里的字会没。 */
export type ComposerState = { draft: string; refs: string[] };

const composers = new Map<string, ComposerState>();

export function composerOf(pageId: string): ComposerState {
  let state = composers.get(pageId);
  if (!state) {
    state = { draft: '', refs: [] };
    composers.set(pageId, state);
  }
  return state;
}

export function setDraft(pageId: string, draft: string): void {
  composerOf(pageId).draft = draft;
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

/** 发出去之后清空：草稿与引用都不留到下一条。 */
export function clearComposer(pageId: string): void {
  composers.delete(pageId);
}

export function addUserLine(pageId: string, text: string): void {
  conversationOf(pageId).items.push({ kind: 'line', line: { role: 'user', text } });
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
    tool: '',
    error: '',
    stopReason: '',
    truncated: false,
    startedAt: Date.now(),
    endedAt: 0,
  };
  conversationOf(pageId).items.push({ kind: 'card', card });
  cardsByRequest.set(requestId, { pageId, card });
  return card;
}

/** 流式更新落到卡片上；返回它属于哪个面板，调用方据此重画那块对话。 */
export function applyUpdate(payload: { requestId: string; kind: string; text: string; stopReason: string }): string | null {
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
      break;
    case 'tool':
      card.tool = payload.text;
      if (card.state === 'pending') card.state = 'streaming';
      break;
    case 'done':
      card.stopReason = payload.stopReason;
      card.tool = '';
      card.truncated = payload.stopReason === 'max_tokens';
      card.state = payload.stopReason === 'cancelled' ? 'stopped' : 'done';
      card.endedAt = Date.now();
      break;
    case 'error':
      card.error = payload.text;
      card.state = 'failed';
      card.endedAt = Date.now();
      break;
    default:
      return null;
  }
  return entry.pageId;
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
  return seconds ? ` · ${seconds} 秒` : '';
}

/** 卡片头右侧那一行的读数：进行中才上色，终态是安静的字。 */
function stateReading(card: Card): { text: string; tone: 'go' | 'err' | 'dim' } {
  if (card.state === 'pending') return { text: card.kind === 'chat' ? '准备中' : '准备中 · 正在把文件交给 agent', tone: 'go' };
  if (card.state === 'streaming') return { text: card.kind === 'chat' ? '生成中…' : '译文中…', tone: 'go' };
  if (card.state === 'failed') return { text: '失败', tone: 'err' };
  if (card.state === 'stopped') return { text: '已停止', tone: 'dim' };
  if (card.state === 'cached') return { text: '缓存 · 文件未改动', tone: 'dim' };
  const count = paragraphList(card.text).length;
  return { text: `${count ? `${count} 段` : '完成'}${elapsed(card)}`, tone: 'dim' };
}

const fileChip = (path: string, title: string): string =>
  `<span class="fchip" title="${esc(path || title)}">${I.sheet}<span>${esc(baseName(path) || title)}</span></span>`;

/** 卡片正文：翻译只显示译文，对话原样；失败写原因，流式挂光标。 */
function cardBody(card: Card): string {
  if (card.state === 'failed') {
    return (
      `<div class="card-fail">${esc(card.error || 'agent 没有返回结果')}` +
      `<span class="why">这一轮没有拿到结果；文件没有被改动，可以重试。</span></div>`
    );
  }
  if (card.state === 'pending') {
    return `<div class="card-idle"><span class="spin"></span>${esc(stateReading(card).text)}</div>`;
  }
  const html = mdToHtml(card.text);
  const caret = card.state === 'streaming' ? '<span class="caret"></span>' : '';
  const note =
    card.state === 'stopped'
      ? `<div class="card-note">已停止 · 保留了已译出的部分</div>`
      : card.truncated
        ? `<div class="card-note">结果被截断（达到模型的单轮上限）</div>`
        : card.tool && card.state === 'streaming'
          ? `<div class="card-note">${esc(card.tool)}</div>`
          : '';
  return `<div class="md">${html}${caret}</div>${note}`;
}

/** 动作条：随状态变——运行中什么都不给（停止在输入框），失败只给重试。 */
function cardActions(card: Card): string {
  if (card.state === 'failed') {
    return (
      `<div class="card-acts"><button data-cardretry="${esc(card.requestId)}" class="pri">` +
      `${I.rotate}重试</button><span class="hint">失败不影响磁盘上的文件</span></div>`
    );
  }
  if (card.state === 'stopped') {
    return (
      `<div class="card-acts"><button data-cardcopy="${esc(card.requestId)}">${I.copy}复制已出的部分</button>` +
      `<button data-cardretry="${esc(card.requestId)}" class="quiet">${I.rotate}重新翻译</button></div>`
    );
  }
  if (card.state !== 'done' && card.state !== 'cached') return '';
  if (card.kind === 'chat') {
    return `<div class="card-acts"><button data-cardcopy="${esc(card.requestId)}">${I.copy}复制</button></div>`;
  }
  return (
    `<div class="card-acts">` +
    `<button class="pri" data-cardopen="${esc(card.requestId)}">${I.sheet}在面板中打开</button>` +
    `<button data-cardcopy="${esc(card.requestId)}">${I.copy}复制</button>` +
    `<button data-cardexport="${esc(card.requestId)}">${I.down}导出…</button>` +
    `<button class="quiet gap" data-cardretry="${esc(card.requestId)}">${I.rotate}重新翻译</button>` +
    `</div>`
  );
}

function cardHTML(card: Card): string {
  const reading = stateReading(card);
  const head =
    `<div class="card-head">` +
    (card.sourcePath ? fileChip(card.sourcePath, card.title) : `<span class="card-title">${esc(card.title)}</span>`) +
    (card.sub ? `<span class="card-sub">${esc(card.sub)}</span>` : '') +
    `<span class="card-state ${reading.tone}">${reading.tone === 'go' ? '<span class="spin"></span>' : ''}${esc(reading.text)}</span>` +
    `<button class="card-menu" aria-label="卡片菜单">${I.more}</button>` +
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
  return conversationOf(pageId)
    .items.map((item) =>
      item.kind === 'line'
        ? `<div class="chatline ${item.line.role}">${esc(item.line.text)}</div>`
        : cardHTML(item.card),
    )
    .join('');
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

/** 流式只换这一张卡片的正文与读数，不重画整块对话。 */
export function patchCard(requestId: string): void {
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

/** 会话配置项（模型 / 推理强度…）的胶囊按钮：点开是 agent 给的那份可选值。 */
function configChips(): string {
  const options = runtime.config.filter((option) => option.kind === 'boolean' || option.options.length > 0);
  if (!options.length) return '';
  return options
    .map(
      (option) =>
        `<button class="cfchip" data-config="${esc(option.id)}" aria-haspopup="menu" title="${esc(option.name)}">` +
        `<span class="cat">${esc(configCategory(option))}</span><span>${esc(configCurrentLabel(option))}</span>${I.chevD}</button>`,
    )
    .join('');
}

export type PaneStatus = 'live' | 'connecting' | 'idle';

function statusHTML(state: PaneStatus): string {
  if (state === 'live') return `<span class="agent-status live">可用</span>`;
  if (state === 'connecting') return `<span class="agent-status"><span class="spin"></span>连接中…</span>`;
  return `<span class="agent-status off">未连接</span>`;
}

/** 空态：三件能做的事 + 一行拖放说明，不是一句「说点什么」。 */
function emptyHTML(configured: boolean): string {
  if (!configured) {
    return (
      `<div class="agent-setup">` +
      `<b>还没选 agent</b>` +
      `<p>Bay 不含模型、不存 API key——翻译和对话都由你选的 agent 完成。</p>` +
      `<button data-agentmenu="1" class="setup-btn">选择 agent</button>` +
      `<p class="fine">翻译入口不会消失，点了也会到这里。</p>` +
      `</div>`
    );
  }
  return (
    `<div class="agent-empty">` +
    `<div class="eh">${I.spark}<b>让 agent 处理这些文件</b></div>` +
    `<p>Bay 不读文件内容：它只把绝对路径交给 agent，模型在你选的 agent 那边。</p>` +
    `<button class="estart" data-estart="translate">${I.translate}<span><b>翻译选中的文件</b>` +
    `<small>按当前目标语言出译文</small></span></button>` +
    `<button class="estart" data-estart="write">${I.pencil}<span><b>写一句指令</b>` +
    `<small>拖进来的文件会成为引用，路径随指令一起发出</small></span></button>` +
    `<button class="estart" data-estart="command">${I.slashIcon}<span><b>看可用命令</b>` +
    `<small>输入 / 打开命令表</small></span></button>` +
    `<p class="fine">拖到对话区＝发起翻译 · 拖到输入框＝引用</p>` +
    `</div>`
  );
}

/** 输入框：一整块卡片，一行起，随内容长；发送键三态（可发 / 停止 / 灰）。 */
function composerHTML(pageId: string, state: PaneStatus, running: boolean): string {
  const composer = composerOf(pageId);
  const refs = composer.refs
    .map(
      (path) =>
        `<span class="ref" title="${esc(path)}">${I.sheet}<span>${esc(baseName(path))}</span>` +
        `<button data-refdrop="${esc(path)}" title="移除引用">×</button></span>`,
    )
    .join('');
  const chips = configChips();
  const configured = state !== 'idle';
  const canSend = configured && !running && (composer.draft.trim().length > 0 || composer.refs.length > 0);
  const send = running
    ? `<button class="send stop" data-send="${esc(pageId)}" aria-label="停止" title="停止这一轮 Esc">${I.stop}</button>`
    : `<button class="send" data-send="${esc(pageId)}" aria-label="发送" title="发送 ⏎"${canSend ? '' : ' disabled'}>${I.send}</button>`;
  // 提示不占独立一行：生成中要说的「可以继续写、会排队」放进占位文案，空着时自然读得到。
  const placeholder = running ? '生成中可以继续写，发送会排队' : '写指令，拖文件进来当引用…';
  return (
    `<div class="composer" data-drop data-drop-ref="1">` +
    (refs ? `<div class="refs">${refs}</div>` : '') +
    `<textarea class="box" data-composer="${esc(pageId)}" rows="1" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false">${esc(composer.draft)}</textarea>` +
    `<div class="cfoot">${chips ? `<span class="cfchips">${chips}</span>` : ''}${send}</div>` +
    `</div>`
  );
}

/**
 * Agent 面板：一条工具区（agent 选择器 + 状态 + 面板菜单）、对话区、输入框。
 * 状态只有三种：连上 / 连不上 / 没配；会话配置项由 agent 报上来才出现。
 */
export function agentPaneHTML(pageId: string, label: string, state: PaneStatus, running: boolean): string {
  const configured = state !== 'idle';
  const empty = conversationOf(pageId).items.length === 0;
  return `<section class="pane agent" data-pane="${pageId}">
      <div class="pathbar">
        <span class="agent-head">${I.spark}<button class="agent-pick" data-agentmenu="1" aria-haspopup="menu" title="选择 agent"><span>${esc(label)}</span>${I.chevD}</button></span>
        ${statusHTML(state)}
        <button class="pb-btn" data-pact="more" title="面板菜单">${I.more}</button>
      </div>
      <div class="chatwrap">
        <div class="chat" data-chat="${pageId}" aria-live="polite" role="log">${empty ? emptyHTML(configured) : ''}</div>
        <div class="agent-drop" data-agentdrop="${pageId}" hidden>
          <div class="dropzone" data-drop data-drop-agent="translate"><b>翻译这批文件</b><small>按当前目标语言出译文</small></div>
          <div class="dropzone alt"><b>放进输入框当引用</b><small>不发起请求，松手后接着写指令</small></div>
        </div>
      </div>
      ${composerHTML(pageId, state, running)}
    </section>`;
}

/** 结果面板：身份在头部（文件 chip + 三个动作），视图与读数在吸顶条（result.ts 画）。 */
export function resultPaneHTML(pageId: string, title: string, path: string): string {
  return `<section class="pane result" data-pane="${pageId}">
      <div class="pathbar result-head">
        <span class="fchip" title="${esc(path)}">${I.sheet}<span>${esc(title || '结果')}</span></span>
        <span class="result-actions">
          <button class="pb-btn wide" data-resultact="export" title="导出译文（⌘S）">${I.down}导出…</button>
          <button class="pb-btn" data-resultact="copy" title="复制全文">${I.copy}</button>
          <button class="pb-btn" data-resultact="reveal" title="在 Finder 中显示源文件">${I.folder}</button>
          <button class="pb-btn" data-pact="more" title="面板菜单">${I.more}</button>
        </span>
      </div>
      <div class="result-body" data-result="${pageId}"></div>
    </section>`;
}
