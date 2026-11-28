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
import { esc } from './format';

/**
 * Agent 页与结果页的面板骨架。会话、卡片与对照在这一步只落容器，
 * 内容由后续步骤填进来；两页都没有目录，因此不出现面包屑、过滤框与列表。
 */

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
      <div class="result-body" data-result="${pageId}"></div>
    </section>`;
}
