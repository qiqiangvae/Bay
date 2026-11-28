import { baseName, esc } from './format';
import { I } from './icons';
import type { AgentConfigOption } from './ipc';
import { translatedText } from './translate';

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

/**
 * Agent 页与结果页的面板骨架。会话、卡片与对照在这一步只落容器，
 * 内容由后续步骤填进来；两页都没有目录，因此不出现面包屑、过滤框与列表。
 */

export type CardState = 'pending' | 'streaming' | 'done' | 'stopped' | 'failed' | 'cached';

/** 卡片的来路：固定入口的翻译，还是输入框里手打的一句。 */
export type CardKind = 'translate' | 'chat';

/** 一张卡片 = 一次请求。`raw` 是 agent 的原话，`text` 是给人看的那份。 */
export type Card = {
  requestId: string;
  kind: CardKind;
  /** 卡片头：`翻译 · 报告.pdf`。 */
  title: string;
  /** 卡片头右侧的小字：目标语言。 */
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
  /** 源文件路径：钉成结果面板时要带过去。 */
  sourcePath: string;
};

export type Line = { role: 'user' | 'agent'; text: string };

export type Conversation = {
  lines: Line[];
  cards: Card[];
  /** 本会话是否已经自动开过结果面板；用户手动关过之后不再自动开。 */
  autoOpened: boolean;
  userClosed: boolean;
};

const conversations = new Map<string, Conversation>();
const cardsByRequest = new Map<string, { pageId: string; card: Card }>();

export function conversationOf(pageId: string): Conversation {
  let conv = conversations.get(pageId);
  if (!conv) {
    conv = { lines: [], cards: [], autoOpened: false, userClosed: false };
    conversations.set(pageId, conv);
  }
  return conv;
}

/** 丢掉一个面板的会话（关标签时连对话一起走）。 */
export function forgetConversation(pageId: string): void {
  composers.delete(pageId);
  const conv = conversations.get(pageId);
  if (!conv) return;
  for (const card of conv.cards) cardsByRequest.delete(card.requestId);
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
  conversationOf(pageId).lines.push({ role: 'user', text });
}

/** 新开一张卡片，挂到这个 requestId 上。 */
export function beginCard(
  pageId: string,
  requestId: string,
  title: string,
  sub: string,
  kind: CardKind = 'translate',
  sourcePath = '',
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
    tool: '',
    error: '',
    stopReason: '',
    truncated: false,
  };
  conversationOf(pageId).cards.push(card);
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
      break;
    case 'error':
      card.error = payload.text;
      card.state = 'failed';
      break;
    default:
      return null;
  }
  return entry.pageId;
}

/** 已完成的卡片按请求号取回来（缓存命中时复用）。 */
export function cardOf(requestId: string): Card | undefined {
  return cardsByRequest.get(requestId)?.card;
}

const CARD_LABEL: Record<CardState, string> = {
  pending: '准备中',
  streaming: '翻译中…',
  done: '完成',
  stopped: '已停止',
  failed: '失败',
  cached: '缓存',
};

function cardLabel(card: Card): string {
  if (card.kind === 'chat' && card.state === 'streaming') return '生成中…';
  return CARD_LABEL[card.state];
}

function cardHTML(card: Card): string {
  const body =
    card.state === 'failed'
      ? `<div class="card-fail">${esc(card.error || 'agent 没有返回结果')}</div>`
      : card.state === 'pending'
        ? `<div class="card-idle"><span class="spin"></span>${card.kind === 'chat' ? '准备中' : '准备中 · 正在把文件交给 agent'}</div>`
        : `<div class="card-text">${esc(card.text)}${card.state === 'streaming' ? '<span class="caret"></span>' : ''}</div>`;
  const note =
    card.state === 'stopped'
      ? '<div class="card-note">已停止 · 保留已出的部分</div>'
      : card.truncated
        ? '<div class="card-note">结果被截断（达到模型的单轮上限）</div>'
        : card.tool && card.state === 'streaming'
          ? `<div class="card-note">${esc(card.tool)}</div>`
          : '';
  const copy = card.state === 'done' || card.state === 'cached' || card.state === 'stopped';
  return `<article class="trcard" data-card="${esc(card.requestId)}">
      <div class="trhead"><span class="spark">${I.spark}</span><span class="trtitle">${esc(card.title)}</span>` +
    `<span class="trsub">${esc(card.sub)}</span><span class="trstate ${card.state}">${cardLabel(card)}</span></div>` +
    `<div class="trbody">${body}${note}</div>` +
    (copy && card.kind === 'translate'
      ? `<div class="tracts"><button class="primary" data-cardopen="${esc(card.requestId)}">在面板中打开</button>` +
        `<button data-cardcopy="${esc(card.requestId)}">复制译文</button></div>`
      : copy
        ? `<div class="tracts"><button data-cardcopy="${esc(card.requestId)}">复制</button></div>`
        : '') +
    '</article>';
}

/** 重画一块 Agent 面板的对话区。流式更新每来一批就调一次。 */
export function paintChat(pageId: string): void {
  const box = document.querySelector<HTMLElement>(`.chat[data-chat="${pageId}"]`);
  if (!box) return;
  const conv = conversationOf(pageId);
  const html =
    conv.lines
      .map((line) => `<div class="chatline ${line.role}">${esc(line.text)}</div>`)
      .join('') + conv.cards.map(cardHTML).join('');
  box.innerHTML = html || `<div class="chatempty">说点什么，或把文件拖进来。</div>`;
  box.scrollTop = box.scrollHeight;
}

/** 会话配置项（模型 / 推理强度…）的胶囊按钮：点开是 agent 给的那份可选值。 */
function configChips(): string {
  return runtime.config
    .filter((option) => option.kind === 'boolean' || option.options.length > 0)
    .map(
      (option) =>
        `<button class="cfchip" data-config="${esc(option.id)}" aria-haspopup="menu" title="${esc(option.name)}">` +
        `<span>${esc(configCurrentLabel(option))}</span>${I.chevD}</button>`,
    )
    .join('');
}

/**
 * Agent 面板：一条工具区（agent 选择器 + 可用标记 + 面板菜单）、对话区、输入框。
 * 选择器就是换 agent 的入口——这个面板用哪个 agent，在这里定。
 */
export function agentPaneHTML(
  pageId: string,
  label: string,
  state: 'live' | 'connecting' | 'idle',
): string {
  const composer = composerOf(pageId);
  const refs = composer.refs
    .map(
      (path) =>
        `<span class="ref" title="${esc(path)}">${I.sheet}<span>${esc(baseName(path))}</span>` +
        `<button data-refdrop="${esc(path)}" title="移除引用">×</button></span>`,
    )
    .join('');
  return `<section class="pane agent" data-pane="${pageId}">
      <div class="pathbar">
        <span class="agent-head">${I.spark}<button class="agent-pick" data-agentmenu="1" aria-haspopup="menu" title="选择 agent"><span>${esc(label)}</span>${I.chevD}</button></span>
        ${state === 'live' ? '<span class="agent-status live">可用</span>' : state === 'connecting' ? '<span class="agent-status">连接中…</span>' : ''}
        <button class="pb-btn" data-pact="more" title="面板菜单">${I.more}</button>
      </div>
      <div class="chat" data-chat="${pageId}"></div>
      <div class="agent-drop" data-agentdrop="${pageId}" hidden>
        <div class="dropzone" data-drop data-drop-agent="translate"><b>翻译</b><small>交给固定入口，按当前目标语言出译文</small></div>
        <div class="dropzone off"><b>OCR</b><small>暂不可用</small></div>
      </div>
      <div class="composer" data-drop data-drop-ref="1">
        ${composer.refs.length ? `<div class="refs">${refs}</div>` : ''}
        <textarea class="box" data-composer="${pageId}" rows="2" placeholder="说说要对这些文件做什么…" autocomplete="off" spellcheck="false">${esc(composer.draft)}</textarea>
        <div class="cfoot">
          ${configChips()}
          <button class="send" data-send="${pageId}" aria-label="发送" title="发送 ⏎">${I.send}</button>
        </div>
      </div>
    </section>`;
}

/** 结果面板：agent 产出的一个结果（译文，以及后续的对照）。 */
export function resultPaneHTML(pageId: string, title: string): string {
  return `<section class="pane result" data-pane="${pageId}">
      <div class="pathbar">
        <span class="agent-head">${I.sheet}<span class="agent-name">${esc(title || '结果')}</span></span>
        <button class="pb-btn" data-pact="more" title="面板菜单">${I.more}</button>
      </div>
      <div class="result-body" data-result="${pageId}" tabindex="0"></div>
    </section>`;
}
