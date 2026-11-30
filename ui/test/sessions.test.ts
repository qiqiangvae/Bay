import { beforeEach, describe, expect, it } from 'vitest';
import type { Workspace } from '../src/types';
import {
  activateGroup,
  ensureInvariants,
  groupIndexOf,
  makeAgentPage,
  makeSessionsPage,
  makeWorkspace,
  openSessions,
} from '../src/workspace';

// state.ts 模块级要读 window.matchMedia（跟随系统明暗）；sessions.ts 还要 window.setTimeout 与 Tauri 宿主。
(globalThis as unknown as { window: unknown }).window = {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
};

const { store } = await import('../src/state');
const { addUserLine, beginCard, setAgentRuntime, setRunningRequestId } = await import('../src/agent');
const { pendingSessionDelete, sessionsPaneHTML, setPendingSessionDelete } = await import('../src/sessions');

const pane = (page: string) => ({ type: 'pane', page }) as const;

/** 一个工作区：一块目录页占第一块，第二块是 Agent 面板；agent 命令随便给一个只为了页头那枚名字。 */
function setup(): Workspace {
  const ws = makeWorkspace('测试', 'blue', ['/a']);
  const dir = ws.pages[0];
  const agent = makeAgentPage();
  ws.pages.push(agent);
  ws.groups = [
    {
      color: 'orange',
      node: { type: 'split', dir: 'row', ratio: 0.5, a: pane(dir.id), b: pane(agent.id) },
    },
  ];
  ws.activeGroup = 0;
  ws.focused = agent.id;
  ws.prevFocus = dir.id;
  store.workspaces = [ws];
  store.wsIndex = 0;
  // 内置 Claude Code 的启动命令：行里那一列要显示成「Claude Code」而不是整条命令。
  store.agentCommand = 'npx -y @agentclientprotocol/claude-agent-acp';
  setPendingSessionDelete(null);
  return ws;
}

const bodyOf = (html: string) => html.slice(html.indexOf('sessbody'));

describe('会话页的开法', () => {
  beforeEach(() => {
    setup();
  });

  it('每个工作区至多一个，第二次打开只切过去', () => {
    const first = openSessions(store.workspaces[0]);
    expect(first.created).toBe(true);
    expect(store.workspaces[0].groups.length).toBe(2);
    const second = openSessions(store.workspaces[0]);
    expect(second.created).toBe(false);
    expect(second.page.id).toBe(first.page.id);
    expect(store.workspaces[0].groups.length).toBe(2);
  });

  it('独占一块面板区：和别的页面挤在一起时读回来就拆开', () => {
    const ws = setup();
    const sessions = makeSessionsPage();
    ws.pages.push(sessions);
    const dir = ws.pages[0];
    ws.groups[0].node = { type: 'split', dir: 'row', ratio: 0.5, a: pane(dir.id), b: pane(sessions.id) };
    ensureInvariants(ws, '/a');
    expect(groupIndexOf(ws, sessions.id)).toBe(1);
    expect(ws.groups[0].node).toEqual(pane(dir.id));
  });
});

describe('会话页的行', () => {
  beforeEach(() => {
    setup();
  });

  it('一行一条 Agent 面板，写清标题、面板区与第几块', () => {
    const ws = store.workspaces[0];
    const agent = ws.pages.find((page) => page.kind === 'agent')!;
    addUserLine(agent.id, '把 README 翻成中文');
    openSessions(ws);
    const sessions = ws.pages.find((page) => page.kind === 'sessions')!;

    // 焦点回那块 Agent 面板：行上要标「当前」
    activateGroup(ws, groupIndexOf(ws, agent.id), agent.id);
    const html = sessionsPaneHTML(sessions.id);
    const body = bodyOf(html);
    expect(html).toContain('1 个会话');
    expect(body).toContain('把 README 翻成中文');
    // 位置自己一列（不挤在标题下面）：色点跟着面板区的组色走
    expect(body).toContain('class="swhere"');
    expect(body).toContain('面板区 1 · 第 2 块');
    expect(body).not.toContain('class="smeta"');
    expect(body).toContain('当前');
    expect(body).toContain('data-sessjump="' + agent.id + '"');
    // agent 名是一列：读这块面板绑的命令，没绑定才退回默认值。
    expect(body).toContain('class="sagent"');
    expect(body).toContain('Claude Code');
    // 页头主操作是 26px 的实体按钮，不是小工具控件（.linkbtn）
    expect(html).toContain('class="snew" data-sessnew="1"');
    expect(html).not.toContain('linkbtn primary');
  });

  it('还没写过消息的会话叫「新会话」，空态只在一条都没有时出现', () => {
    const ws = store.workspaces[0];
    const sessions = makeSessionsPage();
    ws.pages.push(sessions);
    expect(bodyOf(sessionsPaneHTML(sessions.id))).not.toContain('sempty');
    expect(bodyOf(sessionsPaneHTML(sessions.id))).toContain('sgrp');

    ws.pages = ws.pages.filter((page) => page.kind !== 'agent');
    expect(bodyOf(sessionsPaneHTML(sessions.id))).toContain('sempty');
  });

  it('agent 那一列读面板绑的命令；没绑定就用设置里的默认值', () => {
    const ws = store.workspaces[0];
    const agent = ws.pages.find((page) => page.kind === 'agent')!;
    const sessions = makeSessionsPage();
    ws.pages.push(sessions);
    setPendingSessionDelete(null);

    // 没绑定：按默认值（Claude Code）显示。
    expect(agent.agent).toBeUndefined();
    expect(bodyOf(sessionsPaneHTML(sessions.id))).toContain('Claude Code');

    // 绑定到 Codex：列跟着变，因为它记的是「接下来由谁跑」。
    agent.agent = 'npx -y @agentclientprotocol/codex-acp';
    const body = bodyOf(sessionsPaneHTML(sessions.id));
    expect(body).toContain('Codex');
    expect(body).not.toContain('Claude Code');
    expect(body).toContain('这块面板现在归它跑');
  });

  it('行状态读这块面板那条命令的那一轮：别的命令在跑不影响这一行', () => {
    const ws = store.workspaces[0];
    const first = ws.pages.find((page) => page.kind === 'agent')!;
    const codex = 'npx -y @agentclientprotocol/codex-acp';
    const second = makeAgentPage(codex);
    ws.pages.push(second);
    const sessions = makeSessionsPage();
    ws.pages.push(sessions);

    // Claude（默认值）这条命令正在给第一块面板回复；Codex 那条连上了但闲着。
    setAgentRuntime(store.agentCommand, { connected: true, name: 'claude' });
    setAgentRuntime(codex, { connected: true, name: 'codex' });
    const requestId = 'claude_turn';
    beginCard(first.id, requestId, '回答', '', 'chat');
    setRunningRequestId(store.agentCommand, requestId);

    const body = bodyOf(sessionsPaneHTML(sessions.id));
    const rowOf = (id: string) => {
      const at = body.indexOf(`data-page="${id}"`);
      return body.slice(at, body.indexOf('</li>', at));
    };
    expect(rowOf(first.id)).toContain('回复中');
    expect(rowOf(second.id)).toContain('空闲');
    expect(rowOf(second.id)).not.toContain('回复中');
    setRunningRequestId(store.agentCommand, null);
  });

  it('需要登录按行判断：页头不再挂全局 chip', () => {
    const ws = store.workspaces[0];
    const agent = ws.pages.find((page) => page.kind === 'agent')!;
    const sessions = makeSessionsPage();
    ws.pages.push(sessions);
    const codex = 'npx -y @agentclientprotocol/codex-acp';
    agent.agent = codex;
    setAgentRuntime(codex, { connected: true, sessionError: 'auth_required: 先在终端登录' });

    const html = sessionsPaneHTML(sessions.id);
    const head = html.slice(html.indexOf('sethead'), html.indexOf('sessbody'));
    expect(head).not.toContain('需要登录');
    expect(bodyOf(html)).toContain('需要登录');
  });

  it('删除要二次确认：pending 在哪一行，哪一行就换成确认条', () => {
    const ws = store.workspaces[0];
    const agent = ws.pages.find((page) => page.kind === 'agent')!;
    const sessions = makeSessionsPage();
    ws.pages.push(sessions);

    expect(bodyOf(sessionsPaneHTML(sessions.id))).not.toContain('srow confirm');
    setPendingSessionDelete(agent.id);
    const body = bodyOf(sessionsPaneHTML(sessions.id));
    expect(body).toContain('srow confirm');
    expect(body).toContain('data-sessok="' + agent.id + '"');
    expect(body).toContain('不能撤销');
    expect(pendingSessionDelete()).toBe(agent.id);
  });
});

describe('跳转用的面板区定位', () => {
  beforeEach(() => {
    setup();
  });

  it('activateGroup 认得出会话所在的那一块，切换后焦点就是它', () => {
    const ws = store.workspaces[0];
    const agent = ws.pages.find((page) => page.kind === 'agent')!;
    activateGroup(ws, 0, agent.id);
    expect(ws.activeGroup).toBe(0);
    expect(ws.focused).toBe(agent.id);
  });
});
