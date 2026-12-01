//! 会话页：把每一块 Agent 面板摆成一行——状态、标题、它落在哪个工作区 / 面板区 / 第几块。
//!
//! 这一页不自己存名单：一行就是一个 `kind=agent` 页面，状态与标题都从 `agent.ts` 的运行期数据现取；
//! 唯一属于这一页的状态是「哪一行正在等你确认删除」（`pending`），因为重画会把 DOM 换掉。
//!
//! agent 是按命令分进程的：一行里的「归谁跑」读面板绑的命令，状态读那条命令的进程，
//! 所以两块面板用不同 agent 时，各写各的名字、各报各的连接状态。

import { agentRuntimeOf, conversationTitleOf, pageIdOfCard, runningRequestId } from './agent';
import { agentPaneLabel } from './agentpresets';
import { esc } from './format';
import { t } from './i18n';
import { I } from './icons';
import { paneIds } from './layout';
import { paneChromeHTML } from './panehead';
import { pageAgent, store, ws } from './state';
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
  const command = pageAgent(page);
  const turn = runningRequestId(command);
  if (turn && pageIdOfCard(turn) === page.id) return { key: 'run', label: t('回复中') };
  const runtime = agentRuntimeOf(command);
  if (runtime.connecting) return { key: 'busy', label: t('连接中') };
  if (runtime.connected) return { key: 'idle', label: t('空闲') };
  // 进程断开不等于会话没了：存档还在，发一条消息会自动重连并接回上文。
  return { key: 'sleep', label: t('休眠') };
}

/** 位置那一格：面板区 N · 第 k 块（色点＝那块面板区的颜色）；只装一块时不写「第几块」。 */
function locationHTML(workspace: Workspace, page: Page): string {
  const index = groupIndexOf(workspace, page.id);
  if (index < 0) return '';
  const group = workspace.groups[index];
  const ordinal = groupOrder(workspace).indexOf(index) + 1;
  const panes = paneIds(group.node);
  const block = panes.length > 1 ? ` · ${t('第 {n} 块', { n: panes.indexOf(page.id) + 1 })}` : '';
  const groupLabel = t('面板区 {n}', { n: ordinal });
  return `<span class="swhere" style="--c:${COLOR_HEX[group.color]}" title="${groupLabel}${block}"><i class="gdot"></i>${groupLabel}${block}</span>`;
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
        <div class="sconf"><b>${t('删除「{title}」？', { title })}</b><span>${t('关掉那块 Agent 面板，对话存档一起删掉，不能撤销。')}</span></div>
        <div class="sconfacts"><button class="ghostbtn" data-sesscancel="1">${t('取消')}</button><button class="dangerbtn" data-sessok="${page.id}" aria-label="${t('确认删除会话「{title}」', { title })}">${t('删除')}</button></div>
      </li>`;
}

/** 行尾那一格：需要登录是这条命令的进程级状态，优先于「空闲 / 休眠」。 */
function tailHTML(page: Page, state: SessionState, title: string): string {
  const runtime = agentRuntimeOf(pageAgent(page));
  const chip = runtime.sessionError
    ? `<span class="schip auth" title="${esc(runtime.sessionError)}">${t('需要登录')}</span>`
    : `<span class="schip${state.key === 'run' ? ' run' : ''}">${state.label}</span>`;
  return `<div class="stail">${chip}<button class="sdel" data-sessdel="${page.id}" title="${t('删除会话')}" aria-label="${t('删除会话「{title}」', { title: esc(title) })}">${I.trash}</button></div>`;
}

function rowHTML(workspace: Workspace, page: Page): string {
  if (pending === page.id) return confirmHTML(page);
  const state = stateOf(page);
  const title = pageTitle(page);
  const blank = title === newSessionLabel();
  const where = esc(`${workspace.name} · ${locationName(workspace, page)}`);
  const label = esc(t('定位到 {where} 的 Agent 会话「{title}」', { where, title }));
  return `<li class="srow" data-st="${state.key}" data-page="${page.id}">
        <button class="srowhit" data-sessjump="${page.id}" aria-label="${label}"></button>
        <i class="sdot"></i>
        <div class="sline">
          <span class="stitle${blank ? ' blank' : ''}">${esc(blank ? t('新会话') : title)}</span>
          ${isCurrent(workspace, page) ? `<span class="snow">${t('当前')}</span>` : ''}
        </div>
        ${locationHTML(workspace, page)}
        ${agentCell(page)}
        ${tailHTML(page, state, title)}
      </li>`;
}

/** 缩略的「工作区 › 面板区 N · 第 k 块」，只给人读的气泡（aria-label 用）。 */
function locationName(workspace: Workspace, page: Page): string {
  const index = groupIndexOf(workspace, page.id);
  if (index < 0) return t('不在面板区里');
  const group = workspace.groups[index];
  const ordinal = groupOrder(workspace).indexOf(index) + 1;
  const panes = paneIds(group.node);
  return panes.length > 1
    ? t('面板区 {n} 第 {k} 块', { n: ordinal, k: panes.indexOf(page.id) + 1 })
    : t('面板区 {n}', { n: ordinal });
}

/**
 * 一行里的 agent 名：读面板现在绑的这条命令——列回答的是「接下来的消息由谁接」。
 * 名字借运行期自报的那份（自定义命令时好看些），没连上就退回命令本身。
 */
function agentCell(page: Page): string {
  const command = pageAgent(page);
  const name = agentPaneLabel(command, agentRuntimeOf(command).name);
  const hint = t('{name}：这块面板现在归它跑', { name });
  return `<span class="sagent" title="${esc(hint)}">${esc(name)}</span>`;
}

/** 「第一条用户消息的前 16 字」由 `conversationTitleOf` 给，还没写过就是「新会话」（按界面语言生成）。 */
const newSessionLabel = (): string => t('新会话');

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
  if (!pages.length) return t('还没有会话');
  const running = pages.filter((page) => stateOf(page).key === 'run').length;
  return `${t('{n} 个会话', { n: pages.length })}${running ? ` · ${t('{n} 个在回复', { n: running })}` : ''}`;
}

function headHTML(pageId: string, pages: Page[]): string {
  return `<div class="sethead">
        <span class="ttl">${I.convo}${t('会话')}</span>
        <span class="ssum">${esc(summaryHTML(pages))}</span>
        <span class="sp"></span>
        <button class="snew" data-sessnew="1">${I.plus}${t('新会话')}</button>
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
    : `<div class="sempty">${I.convo}<b>${t('还没有 Agent 会话')}</b><p>${t('Agent 会话跟着面板走：开一块 Agent 面板，这里就多一行。')}</p><button class="snew" data-sessnew="1">${t('打开 Agent 面板')}</button></div>`;
  return `<section class="pane${ws().focused === pageId ? ' focused' : ''} sess" data-pane="${pageId}">
      ${headHTML(pageId, pages)}
      <div class="sessbody">${body}</div>
    </section>`;
}
