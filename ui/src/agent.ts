import { esc } from './format';
import { I } from './icons';

/** Agent 的运行期状态：连接与名字。只活在内存里，后续步骤由 ACP 会话更新。 */
export type AgentRuntime = { connected: boolean; name: string };
let runtime: AgentRuntime = { connected: false, name: '' };
export function agentRuntime(): AgentRuntime {
  return runtime;
}
export function setAgentRuntime(next: Partial<AgentRuntime>): void {
  runtime = { ...runtime, ...next };
}

/**
 * Agent 页与结果页的面板骨架。会话、卡片与对照在这一步只落容器，
 * 内容由后续步骤填进来；两页都没有目录，因此不出现面包屑、过滤框与列表。
 */

export type CardState = 'pending' | 'streaming' | 'done' | 'stopped' | 'failed' | 'cached';

/** 一张卡片 = 一次固定入口的请求。`text` 是流式累积的正文。 */
export type Card = {
  requestId: string;
  /** 卡片头：`翻译 · 报告.pdf`。 */
  title: string;
  /** 卡片头右侧的小字：目标语言。 */
  sub: string;
  state: CardState;
  text: string;
  /** 最近一次工具调用的名字；只做一行提示，不铺时间线。 */
  tool: string;
  error: string;
  stopReason: string;
  truncated: boolean;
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
  const conv = conversations.get(pageId);
  if (!conv) return;
  for (const card of conv.cards) cardsByRequest.delete(card.requestId);
  conversations.delete(pageId);
}

export function addUserLine(pageId: string, text: string): void {
  conversationOf(pageId).lines.push({ role: 'user', text });
}

/** 新开一张卡片，挂到这个 requestId 上。 */
export function beginCard(pageId: string, requestId: string, title: string, sub: string): Card {
  const card: Card = {
    requestId,
    title,
    sub,
    state: 'pending',
    text: '',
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
      card.text += payload.text;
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

function cardHTML(card: Card): string {
  const body =
    card.state === 'failed'
      ? `<div class="card-fail">${esc(card.error || 'agent 没有返回结果')}</div>`
      : card.state === 'pending'
        ? `<div class="card-idle"><span class="spin"></span>准备中 · 正在把文件交给 agent</div>`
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
    `<span class="trsub">${esc(card.sub)}</span><span class="trstate ${card.state}">${CARD_LABEL[card.state]}</span></div>` +
    `<div class="trbody">${body}${note}</div>` +
    (copy
      ? `<div class="tracts"><button data-cardopen="${esc(card.requestId)}">在面板中打开</button>` +
        `<button data-cardcopy="${esc(card.requestId)}">复制译文</button></div>`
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

/** Agent 面板：一条工具区（名字 + 连接状态 + 面板菜单）、对话区、输入框。 */
export function agentPaneHTML(pageId: string, status: string, agentName: string): string {
  const live = agentRuntime().connected ? 'live' : '';
  return `<section class="pane agent" data-pane="${pageId}">
      <div class="pathbar">
        <span class="agent-head">${I.spark}<span class="agent-name">${esc(agentRuntime().name || agentName || 'Agent')}</span></span>
        <span class="agent-status ${live}">${esc(status)}</span>
        <button class="pb-btn" data-pact="more" title="面板菜单">${I.more}</button>
      </div>
      <div class="chat" data-chat="${pageId}"></div>
      <div class="composer"><div class="box">说点什么，或把文件拖进来…</div></div>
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
