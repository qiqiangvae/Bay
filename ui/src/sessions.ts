//! 会话页：把每一块 Agent 面板摆成一行——状态、标题、它落在哪个工作区 / 面板区 / 第几块。
//!
//! 这一页不自己存名单：一行就是一个 `kind=agent` 页面，状态与标题都从 `agent.ts` 的运行期数据现取；
//! 唯一属于这一页的状态是「哪一行正在等你确认删除」（`pending`），因为重画会把 DOM 换掉。
//!
//! Agent 是进程级的：全应用一个进程、一个 agent 命令，每块面板只是它的一条 ACP 会话，
//! 所以 agent 名只写在页头一次，行里不重复。

import { agentOfPage, agentRuntime, conversationTitleOf, pageIdOfCard, runningRequestId } from './agent';
import { agentPaneLabel } from './agentpresets';
import { esc } from './format';
import { I } from './icons';
import { paneIds } from './layout';
import { paneChromeHTML } from './panehead';
import { store, ws } from './state';
import type { Page, Workspace } from './types';
import { COLOR_HEX, groupIndexOf, groupOrder } from './workspace';

/** 正等着确认删除的那一行；一次只一条，确认 / 取消 / 删完都清掉。 */
let pending: string | null = null;

export function pendingSessionDelete(): string | null {
  return pending;
}

export function setPendingSessionDelete(pageId: string | null): void {
  pending = pageId;
}

/** 一行会话的状态：跑着的那一轮 / 握手中 / 连着 / 断开（存档还在）。 */
type SessionState = { key: 'run' | 'busy' | 'idle' | 'sleep'; label: string };

function stateOf(page: Page): SessionState {
  const turn = runningRequestId();
  if (turn && pageIdOfCard(turn) === page.id) return { key: 'run', label: '回复中' };
  const runtime = agentRuntime();
  if (runtime.connecting) return { key: 'busy', label: '连接中' };
  if (runtime.connected) return { key: 'idle', label: '空闲' };
  // 进程断开不等于会话没了：存档还在，发一条消息会自动重连并接回上文。
  return { key: 'sleep', label: '休眠' };
}

/** 位置读数：面板区 N（色点＝那块面板区的颜色）· 第几块；面板区里只有一块时不写「第几块」。 */
function locationHTML(workspace: Workspace, page: Page): string {
  const index = groupIndexOf(workspace, page.id);
  if (index < 0) return '';
  const group = workspace.groups[index];
  const ordinal = groupOrder(workspace).indexOf(index) + 1;
  const panes = paneIds(group.node);
  const block =
    panes.length > 1 ? `<span class="sepn">·</span><span class="sloc">第 ${panes.indexOf(page.id) + 1} 块</span>` : '';
  return `<span class="sloc" style="--c:${COLOR_HEX[group.color]}"><i class="gdot"></i>面板区 ${ordinal}</span>${block}`;
}

/** 这一行的面板是不是正握着键盘：同一工作区、同一面板区、同一块。 */
function isCurrent(workspace: Workspace, page: Page): boolean {
  return (
    store.workspaces[store.wsIndex] === workspace &&
    workspace.activeGroup === groupIndexOf(workspace, page.id) &&
    workspace.focused === page.id
  );
}

function confirmHTML(page: Page): string {
  const title = esc(pageTitle(page));
  return `<li class="srow confirm" data-sessconfirm="${page.id}">
        <i class="cwarn" aria-hidden="true">!</i>
        <div class="sconf"><b>删除「${title}」？</b><span>关掉那块 Agent 面板，对话存档一起删掉，不能撤销。</span></div>
        <div class="sconfacts"><button class="ghostbtn" data-sesscancel="1">取消</button><button class="dangerbtn" data-sessok="${page.id}" aria-label="确认删除会话「${title}」">删除</button></div>
      </li>`;
}

function rowHTML(workspace: Workspace, page: Page): string {
  if (pending === page.id) return confirmHTML(page);
  const state = stateOf(page);
  const title = pageTitle(page);
  const blank = title === NEW_SESSION;
  const where = esc(`${workspace.name} · ${locationName(workspace, page)}`);
  const label = esc(`定位到 ${where} 的 Agent 会话「${title}」`);
  return `<li class="srow" data-st="${state.key}" data-page="${page.id}">
        <button class="srowhit" data-sessjump="${page.id}" aria-label="${label}"></button>
        <i class="sdot"></i>
        <div class="smain">
          <div class="sline">
            <span class="stitle${blank ? ' blank' : ''}">${esc(title)}</span>
            ${isCurrent(workspace, page) ? '<span class="snow">当前</span>' : ''}
          </div>
          <div class="smeta">${locationHTML(workspace, page)}</div>
        </div>
        ${agentCell(page)}
        <div class="stail">
          <span class="schip${state.key === 'run' ? ' run' : ''}">${state.label}</span>
          <button class="sdel" data-sessdel="${page.id}" title="删除会话" aria-label="删除会话「${esc(title)}」">${I.trash}</button>
        </div>
      </li>`;
}

/** 缩略的「工作区 › 面板区 N · 第 k 块」，只给人读的气泡（aria-label 用）。 */
function locationName(workspace: Workspace, page: Page): string {
  const index = groupIndexOf(workspace, page.id);
  if (index < 0) return '不在面板区里';
  const group = workspace.groups[index];
  const ordinal = groupOrder(workspace).indexOf(index) + 1;
  const panes = paneIds(group.node);
  return panes.length > 1 ? `面板区 ${ordinal} 第 ${panes.indexOf(page.id) + 1} 块` : `面板区 ${ordinal}`;
}

/** 当前这个 agent 的名字：内置项给名字，自定义命令退回 agent 自报的名字。 */
function currentAgentName(): string {
  return agentPaneLabel(store.agentCommand, agentRuntime().name);
}

/**
 * 一行里的 agent 名：先读存档里记的那条启动命令——换过 agent 之后，这段对话仍然是当初那个 agent 的。
 * 老存档没记（或还没恢复过会话）才退回当前 agent；记的就是当前命令时，借运行期名字显示得好看些。
 */
function agentNameOf(page: Page): string {
  const recorded = agentOfPage(page.id);
  if (!recorded) return currentAgentName();
  return agentPaneLabel(recorded, recorded === store.agentCommand ? agentRuntime().name : '');
}

/** agent 那一格：和当前 agent 不是同一条命令时，用 tooltip 说清「这段对话是谁的」。 */
function agentCell(page: Page): string {
  const recorded = agentOfPage(page.id);
  const name = agentNameOf(page);
  const hint =
    recorded && recorded !== store.agentCommand
      ? `${name}：这条会话由它建立，当前 agent 是 ${currentAgentName()}`
      : name;
  return `<span class="sagent" title="${esc(hint)}">${esc(name)}</span>`;
}

/** 「第一条用户消息的前 16 字」由 `conversationTitleOf` 给，还没写过就是「新会话」。 */
const NEW_SESSION = '新会话';

function pageTitle(page: Page): string {
  return conversationTitleOf(page.id);
}

function sectionHTML(workspace: Workspace, pages: Page[]): string {
  return `<section class="sgrp" data-wsid="${workspace.id}">
      <h3 class="sgrphead"><i class="wsdot" style="--c:${COLOR_HEX[workspace.color]}"></i>${esc(workspace.name)}<span class="cnt">${pages.length}</span></h3>
      <ul class="srows">${pages.map((page) => rowHTML(workspace, page)).join('')}</ul>
    </section>`;
}

function summaryHTML(pages: Page[]): string {
  if (!pages.length) return '还没有会话';
  const running = pages.filter((page) => stateOf(page).key === 'run').length;
  return `${pages.length} 个会话${running ? ` · ${running} 个在回复` : ''}`;
}

function headHTML(pageId: string, pages: Page[]): string {
  const alert = agentRuntime().sessionError;
  return `<div class="sethead">
        <span class="ttl">${I.convo}会话</span>
        <span class="ssum">${esc(summaryHTML(pages))}</span>
        ${alert ? `<span class="schip auth" title="${esc(alert)}">需要登录</span>` : ''}
        <span class="sp"></span>
        <button class="linkbtn primary" data-sessnew="1">${I.plus}新会话</button>
        ${paneChromeHTML(pageId)}
      </div>`;
}

/** 会话页：页头一行统计与入口，下面是按工作区分组的会话行。 */
export function sessionsPaneHTML(pageId: string): string {
  const groups = store.workspaces
    .map((workspace) => ({ workspace, pages: workspace.pages.filter((page) => page.kind === 'agent') }))
    .filter((group) => group.pages.length > 0);
  const pages = groups.flatMap((group) => group.pages);
  const body = pages.length
    ? groups.map((group) => sectionHTML(group.workspace, group.pages)).join('')
    : `<div class="sempty">${I.convo}<b>还没有 Agent 会话</b><p>Agent 会话跟着面板走：开一块 Agent 面板，这里就多一行。</p><button class="linkbtn primary" data-sessnew="1">打开 Agent 面板</button></div>`;
  return `<section class="pane${ws().focused === pageId ? ' focused' : ''} sess" data-pane="${pageId}">
      ${headHTML(pageId, pages)}
      <div class="sessbody">${body}</div>
    </section>`;
}
