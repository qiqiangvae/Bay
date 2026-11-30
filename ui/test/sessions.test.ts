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
const { addUserLine, hydrateHistory } = await import('../src/agent');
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
  // 存档里的 agent 是模块级的一份记忆：每例开头清掉，免得上一例串过来。
  hydrateHistory({ index: { [agent.id]: {} }, items: {} }, new Set([agent.id]));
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
    // Agent 面板在它那块面板区的第 2 块；面板区颜色跟着组走
    expect(body).toContain('面板区 1');
    expect(body).toContain('第 2 块');
    expect(body).toContain('当前');
    expect(body).toContain('data-sessjump="' + agent.id + '"');
    // agent 名是一列：全应用一个 agent 进程，每行都是同一个名字。
    expect(body).toContain('class="sagent"');
    expect(body).toContain('Claude Code');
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

  it('agent 那一列读存档里记的命令，不是当前用的那个', () => {
    const ws = store.workspaces[0];
    const agent = ws.pages.find((page) => page.kind === 'agent')!;
    const sessions = makeSessionsPage();
    ws.pages.push(sessions);
    // 这段对话是 Codex 起的；当前命令已经换成 Claude Code。
    hydrateHistory(
      {
        index: { [agent.id]: { session: 's1', agent: 'npx -y @agentclientprotocol/codex-acp' } },
        items: {},
      },
      new Set(ws.pages.map((page) => page.id)),
    );

    const body = bodyOf(sessionsPaneHTML(sessions.id));
    expect(body).toContain('Codex');
    expect(body).not.toContain('Claude Code<');
    // 和当前 agent 不是同一个：tooltip 里说清这段对话是谁的。
    expect(body).toContain('这条会话由它建立，当前 agent 是 Claude Code');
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
