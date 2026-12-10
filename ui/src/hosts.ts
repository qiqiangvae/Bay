import { askHostsApply, askHostsDeleteGroup, toast } from './dialogs';
import { esc } from './format';
import { I } from './icons';
import { t } from './i18n';
import { ipc } from './ipc';
import { paneChromeHTML, paneGripHTML } from './panehead';
import { hooks, toFsError, ws } from './state';
import type { HostsGroup, HostsStatus, HostsStore, HostsView, Page } from './types';

/**
 * Hosts 工具箱：分组（SwitchHosts 那套）× `/etc/hosts` 的 Bay 管理块。
 *
 * 内容分两层：
 * - `hosts.json` 里的分组定义，输入即防抖保存；
 * - 系统文件里的管理块，只在点「应用」时用当前启用分组重新生成，块外内容原样保留。
 *
 * 这里只管界面与分组文本；读写系统文件、备份、提权都在 Rust 的 `core/hosts.rs`。
 */

export const HOSTS_PATH = '/etc/hosts';
export const BLOCK_START = '# >>> Bay 工具箱 · Hosts >>>';
export const BLOCK_END = '# <<< Bay 工具箱 · Hosts <<<';
const SYSTEM_ID = '__system';
const FINAL_ID = '__final';
const SAVE_DELAY = 350;

export type HostsLine =
  | { type: 'blank'; raw: string }
  | { type: 'comment'; raw: string }
  | { type: 'entry'; raw: string; disabled: boolean; ip: string; names: string; note: string };

export type HostsTools = {
  loaded: boolean;
  pending: boolean;
  view: HostsView;
  system: boolean;
  final: boolean;
  applying: boolean;
};

/* ============================== 分组文本 ============================== */

function isIp(value: string): boolean {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) || (/^[0-9a-fA-F:]+$/.test(value) && value.includes(':'));
}

function splitNote(rest: string): { names: string; note: string } {
  const at = rest.search(/\s#/);
  if (at < 0) return { names: rest.trim(), note: '' };
  return {
    names: rest.slice(0, at).trim(),
    note: rest.slice(at).replace(/^\s*#\s?/, '').trim(),
  };
}

/** 一段 hosts 文本拆成行：注释 / 空行原样留着，禁用条目认成 `disabled: true` 的条目。 */
export function parseHosts(text: string): HostsLine[] {
  return text.replace(/\r\n?/g, '\n').split('\n').map((raw) => {
    if (!raw.trim()) return { type: 'blank', raw };
    const lead = raw.match(/^\s*/)?.[0] ?? '';
    const body = raw.slice(lead.length);
    if (body.startsWith('#')) {
      const inner = body.replace(/^#\s?/, '');
      const tokens = inner.trim().split(/\s+/);
      if (tokens.length >= 2 && isIp(tokens[0])) {
        const rest = inner.replace(/^\s*\S+\s+/, '');
        const { names, note } = splitNote(rest);
        return { type: 'entry', raw, disabled: true, ip: tokens[0], names, note };
      }
      return { type: 'comment', raw };
    }
    const match = body.match(/^(\S+)(\s+)(.*)$/);
    if (!match) return { type: 'comment', raw };
    const { names, note } = splitNote(match[3]);
    return { type: 'entry', raw, disabled: false, ip: match[1], names, note };
  });
}

/** 行模型写回文本：注释 / 空行保留原文，条目统一用制表符对齐，备注用 `# ` 接在后面。 */
export function serializeHosts(lines: HostsLine[]): string {
  return lines
    .map((line) => {
      if (line.type !== 'entry') return line.raw;
      const head = `${line.ip}\t${line.names}`.replace(/\s+$/, '');
      const note = line.note.trim() ? ` # ${line.note.trim()}` : '';
      return `${line.disabled ? '# ' : ''}${head}${note}`;
    })
    .join('\n');
}

function sanitizeBlockContent(content: string): string {
  return content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      return trimmed === BLOCK_START || trimmed === BLOCK_END ? `# ${line}` : line;
    })
    .join('\n');
}

function blockName(name: string): string {
  const cleaned = name.replace(/[\r\n]/g, ' ').trim();
  return cleaned ? Array.from(cleaned).slice(0, 80).join('') : 'Group';
}

/** 启用分组按数组顺序拼成管理块内部文本；空分组不占位。与 Rust `core/hosts.rs` 同一条规则。 */
export function composeBlock(groups: HostsGroup[]): string {
  return groups
    .filter((group) => group.enabled)
    .map((group) => ({ name: blockName(group.name), content: sanitizeBlockContent(group.content).trim() }))
    .filter((group) => group.content !== '')
    .map((group) => `# --- ${group.name} ---\n${group.content}`)
    .join('\n\n');
}

function trimNewlines(text: string): string {
  return text.replace(/^\n+|\n+$/g, '');
}

/** 应用后会写进 `/etc/hosts` 的完整文本：管理块在最前，块外内容原样接在后面。与 Rust `render_file` 同一条规则。 */
export function renderHostsFile(block: string, outside: string): string {
  const body = trimNewlines(block);
  const rest = trimNewlines(outside);
  let out = `${BLOCK_START}\n`;
  if (body) out += `${body}\n`;
  out += BLOCK_END;
  if (rest) out += `\n\n${rest}`;
  out += '\n';
  return out;
}

function activeEntries(text: string): number {
  return parseHosts(text).filter((line) => line.type === 'entry' && !line.disabled).length;
}

function allEntries(text: string): number {
  return parseHosts(text).filter((line) => line.type === 'entry').length;
}

function commentLines(text: string): number {
  return parseHosts(text).filter((line) => line.type === 'comment').length;
}

function textLines(text: string): number {
  const trimmed = text.replace(/\n$/, '');
  return trimmed ? trimmed.split('\n').length : 0;
}

export function highlightHosts(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      if (line === '') return ' ';
      if (/^\s*#/.test(line)) return `<span class="c">${esc(line)}</span>`;
      const match = line.match(/^(\s*)(\S+)(\s+)(.*)$/);
      if (!match) return esc(line);
      const at = match[4].search(/\s#/);
      const names = at >= 0 ? match[4].slice(0, at) : match[4];
      const note = at >= 0 ? match[4].slice(at) : '';
      return `${esc(match[1])}<span class="ip">${esc(match[2])}</span>${esc(match[3])}<span class="host">${esc(names)}</span>${note ? `<span class="c">${esc(note)}</span>` : ''}`;
    })
    .join('\n');
}

/* ============================== 运行期状态 ============================== */

let store: HostsStore | null = null;
let status: HostsStatus | null = null;
let statusError = '';
let loading: Promise<void> | null = null;
let selectedId = '';
let lastGroupId = '';
let view: HostsView = 'list';
let bannerHidden = false;
let renamingId = '';
let focusNewLine = false;
let applying = false;
let dragId: string | null = null;
let saveTimer: number | undefined;
/** 写存档串行：两次并发写落地顺序反了会把新分组盖回旧的。 */
let saveChain: Promise<void> = Promise.resolve();
let currentLines: HostsLine[] = [];
let idSeq = 0;

function newId(): string {
  idSeq += 1;
  return `g${Date.now().toString(36)}${idSeq.toString(36)}`;
}

function cleanName(name: string): string {
  const cleaned = name.replace(/[\r\n]/g, ' ').trim();
  return cleaned ? Array.from(cleaned).slice(0, 80).join('') : t('新分组');
}

function defaultGroup(): HostsGroup {
  return { id: newId(), name: t('默认分组'), enabled: true, content: '' };
}

function cleanStore(raw: HostsStore | null): HostsStore {
  const seen = new Set<string>();
  const groups = Array.isArray(raw?.groups)
    ? raw!.groups
        .filter((group): group is HostsGroup => Boolean(group) && typeof group === 'object')
        .slice(0, 200)
        .map((group, index) => {
          const rawId = typeof group.id === 'string' ? group.id.trim() : '';
          const id = rawId && !seen.has(rawId) ? rawId : `g${index}`;
          seen.add(id);
          return {
            id,
            name: cleanName(typeof group.name === 'string' ? group.name : ''),
            enabled: group.enabled === true,
            content: (typeof group.content === 'string' ? group.content : '').replace(/\r\n?/g, '\n'),
          };
        })
    : [];
  return {
    version: 1,
    groups: groups.length ? groups : [defaultGroup()],
    appliedBlock: typeof raw?.appliedBlock === 'string' ? raw.appliedBlock : null,
  };
}

export function ensureHostsLoaded(): Promise<void> {
  if (store && status) return Promise.resolve();
  if (loading) return loading;
  loading = (async () => {
    const saved = await ipc.hostsRead().catch((err) => {
      console.error('读取 hosts.json 失败', err);
      return null;
    });
    store = cleanStore(saved);
    status = null;
    statusError = '';
    try {
      status = await ipc.hostsStatus();
    } catch (error) {
      statusError = toFsError(error).message;
    }
    if (!selectedId || !store.groups.some((group) => group.id === selectedId)) {
      selectedId = store.groups.find((group) => group.enabled)?.id ?? store.groups[0].id;
    }
    lastGroupId = selectedId;
    // 老存档没记 appliedBlock：把当前块当作上一次应用的块，避免一打开就报「系统文件已变化」。
    if (status?.hasBlock && store.appliedBlock == null) {
      store.appliedBlock = status.block;
      scheduleSave();
    }
    hooks.hostsChanged();
  })().finally(() => {
    loading = null;
  });
  return loading;
}

function selectedGroup(): HostsGroup | undefined {
  return store?.groups.find((group) => group.id === selectedId);
}

function enabledGroups(): HostsGroup[] {
  return store?.groups.filter((group) => group.enabled) ?? [];
}

function systemSelected(): boolean {
  return selectedId === SYSTEM_ID;
}

function finalSelected(): boolean {
  return selectedId === FINAL_ID;
}

/** 最终预览的正文：启用分组拼出的块 + 系统内容。没有读回系统文件时为空。 */
function finalText(): string {
  return status ? renderHostsFile(desiredBlock(), status.outside) : '';
}

function desiredBlock(): string {
  return composeBlock(enabledGroups());
}

function pending(): boolean {
  if (!store || !status || statusError) return false;
  const desired = desiredBlock();
  return status.hasBlock ? desired !== (status.block ?? '') : desired !== '';
}

/** 一个分组在管理块里的那一段；空分组不占位。 */
export function groupSection(group: HostsGroup): string {
  const content = sanitizeBlockContent(group.content).trim();
  return content ? `# --- ${blockName(group.name)} ---\n${content}` : '';
}

/** 这个分组相对系统里的 Bay 块有没有未保存的改动：启用但不在块里，或停用却还在块里。 */
export function groupPendingIn(block: string | null, group: HostsGroup): boolean {
  const applied = block ?? '';
  const header = `# --- ${blockName(group.name)} ---`;
  if (group.enabled) {
    const section = groupSection(group);
    // 空组不该占位；以前有内容、现在清空的，要靠组头认出旧段还在。
    return section ? !applied.includes(section) : applied.includes(header);
  }
  // 停用：组头还在块里，说明这一组还没从系统里移除。正文改没改都算待保存。
  return applied.includes(header);
}

/** 启用的分组换了先后顺序也算这一组的未保存改动：保存时块内的先后会跟着变。 */
export function orderPendingIn(block: string | null, groups: HostsGroup[], group: HostsGroup): boolean {
  if (!group.enabled) return false;
  const name = blockName(group.name);
  const applied = (block ?? '')
    .split('\n')
    .map((line) => /^# --- (.+) ---$/.exec(line)?.[1] ?? '')
    .filter(Boolean);
  const current = groups
    .filter((item) => item.enabled && groupSection(item) !== '')
    .map((item) => blockName(item.name));
  const before = applied.indexOf(name);
  const now = current.indexOf(name);
  return before >= 0 && now >= 0 && before !== now;
}

function groupPending(group: HostsGroup): boolean {
  if (!status || statusError) return false;
  return groupPendingIn(status.block, group) || orderPendingIn(status.block, enabledGroups(), group);
}

function systemChanged(): boolean {
  // 外部改过块、而且改出来的内容也不是工具箱此刻要写的：才值得提醒。
  // 如果外部块恰好等于启用分组拼出来的内容，状态就是「已生效」，不该再挂一条警告。
  return Boolean(
    store?.appliedBlock != null &&
      status?.hasBlock &&
      status.block !== store.appliedBlock &&
      status.block !== desiredBlock(),
  );
}

function stateKind(): 'pending' | 'ok' | 'unmanaged' | 'error' | 'loading' {
  if (statusError) return 'error';
  if (!status) return 'loading';
  if (pending()) return 'pending';
  if (!status.hasBlock) return 'unmanaged';
  return 'ok';
}

function stateLabel(): string {
  switch (stateKind()) {
    case 'error':
      return t('读取失败');
    case 'loading':
      return t('读取中');
    case 'pending':
      return t('待应用');
    case 'unmanaged':
      return t('未接管');
    default:
      return t('已生效');
  }
}

export function hostsTools(_pageId: string): HostsTools {
  return {
    loaded: Boolean(store && status && !statusError),
    pending: pending(),
    view,
    system: systemSelected(),
    final: finalSelected(),
    applying,
  };
}

/** 侧栏工具箱入口上那枚小点：只有真有待应用改动才亮。 */
export function hostsPending(): boolean {
  return Boolean(store && status && !statusError && pending());
}

/** 工具箱卡片右上角的角标。 */
export function hostsBadge(): { text: string; tone: 'accent' | 'warn' | 'muted' } | null {
  if (statusError) return { text: t('读取失败'), tone: 'warn' };
  if (!store) return null;
  if (pending()) return { text: t('待应用'), tone: 'warn' };
  const count = enabledGroups().length;
  return count
    ? { text: t('{n} 启用', { n: count }), tone: 'accent' }
    : { text: t('未启用'), tone: 'muted' };
}

/** 状态区那一行：分组数、记录数与状态。 */
export function hostsStatusLine(): string {
  if (statusError) return t('读取失败');
  if (!store || !status) return t('读取中');
  let line = `${t('{n} 个分组已启用', { n: enabledGroups().length })} · ${t('{n} 条记录', {
    n: activeEntries(desiredBlock()),
  })}`;
  if (pending()) line += ` · ${t('待应用')}`;
  else if (!status.hasBlock) line += ` · ${t('未接管')}`;
  return line;
}

/* ============================== 面板 HTML ============================== */

function groupRow(group: HostsGroup): string {
  const dirty = groupPending(group);
  return `<div class="hosts-group${group.id === selectedId ? ' sel' : ''}" data-hgroup="${esc(group.id)}" draggable="true">
    <button class="hosts-switch${group.enabled ? ' on' : ''}" data-hact="toggle-group" data-hid="${esc(group.id)}" role="switch" aria-checked="${group.enabled}" aria-label="${esc(t('启用'))}"></button>
    <span class="hosts-group-name">${esc(group.name)}</span>
    ${dirty ? `<span class="hosts-dirty" title="${esc(t('这个分组有未保存的改动'))}"></span>` : ''}
    <span class="hosts-group-count">${allEntries(group.content)}</span>
    <span class="hosts-grip" title="${esc(t('拖动排序'))}">⋮⋮</span>
  </div>`;
}

function groupsHTML(): string {
  const rows = (store?.groups ?? []).map(groupRow).join('');
  const system = `<div class="hosts-group system${systemSelected() ? ' sel' : ''}" data-hgroup="${SYSTEM_ID}">
    <span class="hosts-lock">${I.lock}</span>
    <span class="hosts-group-name">${t('系统内容')}</span>
    <span class="hosts-group-count">${status ? textLines(status.outside) : '—'}</span>
  </div>`;
  const final = `<div class="hosts-group final${finalSelected() ? ' sel' : ''}" data-hgroup="${FINAL_ID}">
    <span class="hosts-lock">${I.eye}</span>
    <span class="hosts-group-name">${t('最终预览')}</span>
    <span class="hosts-group-count">${status ? textLines(finalText()) : '—'}</span>
  </div>`;
  return `<aside class="hosts-groups">
    <div class="hosts-groups-head">
      <span>${t('分组')}</span><span class="sp"></span>
      <button class="hosts-icon" data-hact="new-group" title="${esc(t('新建分组'))}" aria-label="${esc(t('新建分组'))}">${I.plus}</button>
    </div>
    <div class="hosts-group-list" data-hgroups>${rows}${system}${final}</div>
    <div class="hosts-groups-foot">${t('拖动排序 · 靠前的分组优先')}</div>
  </aside>`;
}

function groupSelectHTML(): string {
  const options = (store?.groups ?? [])
    .map(
      (group) =>
        `<option value="${esc(group.id)}"${group.id === selectedId ? ' selected' : ''}>${esc(group.name)}</option>`,
    )
    .join('');
  return `<select class="hosts-select" data-hselect aria-label="${esc(t('分组'))}">${options}<option value="${SYSTEM_ID}"${systemSelected() ? ' selected' : ''}>${t('系统内容')}</option><option value="${FINAL_ID}"${finalSelected() ? ' selected' : ''}>${t('最终预览')}</option></select>`;
}

function groupHeader(group: HostsGroup): string {
  const count = allEntries(group.content);
  const dirty = groupPending(group);
  const name =
    renamingId === group.id
      ? `<input class="hosts-rename" data-hrename value="${esc(group.name)}" spellcheck="false" aria-label="${esc(t('分组名'))}">`
      : `<span class="hosts-edit-name" data-hact="start-rename" title="${esc(t('重命名分组'))}">${esc(group.name)}</span>`;
  return `<header class="hosts-edit-head">
    ${groupSelectHTML()}
    <span class="hosts-dot"></span>
    ${name}
    <span class="hosts-edit-count">${t('{n} 条记录', { n: count })}</span>
    <span class="sp"></span>
    <span class="hosts-enable"><span>${t('启用')}</span><button class="hosts-switch${group.enabled ? ' on' : ''}" data-hact="toggle-group" data-hid="${esc(group.id)}" role="switch" aria-checked="${group.enabled}" aria-label="${esc(t('启用'))}"></button></span>
    <button class="hosts-icon hosts-save" data-hact="save-group" title="${esc(t('保存当前分组 ⌘S'))}" aria-label="${esc(t('保存当前分组'))}"${dirty && !applying ? '' : ' disabled'}>${I.save}</button>
    <button class="hosts-icon" data-hact="group-menu" title="${esc(t('分组操作'))}" aria-label="${esc(t('分组操作'))}" aria-haspopup="menu">${I.more}</button>
    <div class="hosts-menu" data-hmenu hidden>
      <button data-hact="group-act" data-hgroup-act="rename">${t('重命名')}</button>
      <button data-hact="group-act" data-hgroup-act="duplicate">${t('复制分组')}</button>
      <button data-hact="group-act" data-hgroup-act="delete" class="danger">${t('删除分组')}</button>
    </div>
  </header>`;
}

function systemHeader(): string {
  return `<header class="hosts-edit-head">
    ${groupSelectHTML()}
    <span class="hosts-lock">${I.lock}</span>
    <span class="hosts-edit-name">${t('系统内容')}</span>
    <span class="hosts-edit-count">${status ? t('{n} 行 · 只读', { n: textLines(status.outside) }) : ''}</span>
    <span class="sp"></span>
    <span class="hosts-chip">${t('管理块以外')}</span>
    <button class="hosts-icon" data-hact="back-group" title="${esc(t('返回分组'))}" aria-label="${esc(t('返回分组'))}">${I.chevL}</button>
  </header>`;
}

function finalHeader(): string {
  return `<header class="hosts-edit-head">
    ${groupSelectHTML()}
    <span class="hosts-lock">${I.eye}</span>
    <span class="hosts-edit-name">${t('最终预览')}</span>
    <span class="hosts-edit-count">${status ? t('{n} 行 · 只读', { n: textLines(finalText()) }) : ''}</span>
    <span class="sp"></span>
    <span class="hosts-chip">${t('应用后写入')}</span>
    <button class="hosts-icon" data-hact="back-group" title="${esc(t('返回分组'))}" aria-label="${esc(t('返回分组'))}">${I.chevL}</button>
  </header>`;
}

function bannerHTML(): string {
  if (statusError) {
    return `<div class="hosts-banner error">${I.info}<span class="tx">${esc(statusError)}</span><button data-hact="retry">${t('重试')}</button></div>`;
  }
  if (systemSelected()) {
    return `<div class="hosts-banner info">${I.info}<span class="tx">${t('这部分在 Bay 管理块以外；应用 hosts 时原样保留。')}</span></div>`;
  }
  if (finalSelected()) {
    return `<div class="hosts-banner info">${I.info}<span class="tx">${t('这是应用后会写入 /etc/hosts 的完整内容：Bay 管理块 + 块外内容。')}</span></div>`;
  }
  if (systemChanged()) {
    return `<div class="hosts-banner warn">${I.info}<span class="tx">${t('系统文件里的 Bay 块已变化；应用时以工具箱为准覆盖。')}</span><button data-hact="system">${t('查看系统内容')}</button></div>`;
  }
  if (bannerHidden) return '';
  return `<div class="hosts-banner info">${I.info}<span class="tx">${t('启用的分组按顺序写入 Bay 管理块；块外内容原样保留。')}</span><button data-hact="system">${t('查看系统内容')}</button><button class="hosts-x" data-hact="hide-banner" title="${esc(t('关闭'))}">×</button></div>`;
}

function entryRows(lines: HostsLine[]): string {
  return lines
    .map((line, index) => {
      if (line.type === 'blank') return '<div class="hosts-line blank"></div>';
      if (line.type === 'comment') {
        return `<div class="hosts-line comment" title="${esc(line.raw.trim())}">${esc(line.raw.trim())}</div>`;
      }
      return `<div class="hosts-line entry${line.disabled ? ' off' : ''}" data-hline-row="${index}">
        <button class="hosts-check${line.disabled ? '' : ' on'}" data-hact="toggle-line" data-hline="${index}" title="${esc(t(line.disabled ? '启用这一条' : '停用这一条'))}" aria-label="${esc(t(line.disabled ? '启用这一条' : '停用这一条'))}"></button>
        <input class="hosts-in ip" data-hline="${index}" data-hfield="ip" value="${esc(line.ip)}" spellcheck="false" aria-label="IP">
        <input class="hosts-in names" data-hline="${index}" data-hfield="names" value="${esc(line.names)}" spellcheck="false" aria-label="${esc(t('域名'))}">
        <input class="hosts-in note" data-hline="${index}" data-hfield="note" value="${esc(line.note)}" spellcheck="false" placeholder="${esc(t('备注'))}" aria-label="${esc(t('备注'))}">
        <button class="hosts-line-del" data-hact="delete-line" data-hline="${index}" title="${esc(t('删除这一条'))}" aria-label="${esc(t('删除这一条'))}">×</button>
      </div>`;
    })
    .join('');
}

function listBody(group: HostsGroup): string {
  currentLines = parseHosts(group.content);
  const empty = currentLines.every((line) => line.type === 'blank');
  return `<div class="hosts-lines">${empty ? '' : entryRows(currentLines)}</div>` +
    (empty ? `<div class="hosts-empty">${t('这个分组还没有条目。添加一条，或切到源码直接粘贴。')}</div>` : '') +
    `<button class="hosts-add" data-hact="add-entry">${I.plus}<span>${t('添加一条')}</span></button>`;
}

function sourceBody(readonly = false): string {
  if (readonly) {
    return `<div class="hosts-source readonly"><div class="hosts-gutter" data-hgutter></div><pre class="hosts-sys" data-hsys></pre></div>`;
  }
  return `<div class="hosts-source"><div class="hosts-gutter" data-hgutter></div><div class="hosts-srcbox"><pre class="hosts-highlight" data-hpre aria-hidden="true"></pre><textarea class="hosts-input" data-hsrc spellcheck="false" autocomplete="off" aria-label="${esc(t('源码'))}"></textarea></div></div>`;
}

function footerHTML(): string {
  if (systemSelected()) {
    return `<span>${t('只读 · 不会被 Bay 修改')}</span><span class="sp"></span><span>${t('应用时原样保留')}</span>`;
  }
  if (finalSelected()) {
    return `<span>${t('只读 · 应用后写入')}</span><span class="sp"></span><span>${t('管理块 + 块外内容')}</span>`;
  }
  const group = selectedGroup();
  if (!group) return '';
  const dirty = groupPending(group);
  return `<span>${t('{n} 条记录', { n: allEntries(group.content) })} · ${t('{n} 行注释', { n: commentLines(group.content) })}</span><span class="sp"></span><span class="${dirty ? 'warn-tx' : ''}">${dirty ? t('这个分组有未保存的改动') : t('与系统一致')}</span>`;
}

function editorHTML(): string {
  if (!store) return `<div class="hosts-loading">${t('正在读取 /etc/hosts…')}</div>`;
  if (systemSelected()) {
    return `${systemHeader()}${bannerHTML()}<div class="hosts-editor source" data-heditor>${status ? sourceBody(true) : ''}</div><footer class="hosts-foot">${footerHTML()}</footer>`;
  }
  if (finalSelected()) {
    return `${finalHeader()}${bannerHTML()}<div class="hosts-editor source" data-heditor>${status ? sourceBody(true) : ''}</div><footer class="hosts-foot">${footerHTML()}</footer>`;
  }
  const group = selectedGroup();
  if (!group) return '';
  const body = view === 'source' ? sourceBody() : listBody(group);
  return `${groupHeader(group)}${bannerHTML()}<div class="hosts-editor${view === 'source' ? ' source' : ''}" data-heditor>${body}</div><footer class="hosts-foot">${footerHTML()}</footer>`;
}

/** 列表是结构化视图：进来时把空行从分组正文里去掉；源码态不动。 */
function normalizeListView(): void {
  if (view !== 'list' || systemSelected() || finalSelected()) return;
  const group = selectedGroup();
  if (!group) return;
  const parsed = parseHosts(group.content);
  if (!parsed.some((line) => line.type === 'blank')) return;
  const next = serializeHosts(parsed.filter((line) => line.type !== 'blank'));
  if (next === group.content) return;
  group.content = next;
  scheduleSave();
}

export function hostsPaneHTML(page: Page): string {
  const focused = ws().focused === page.id ? ' focused' : '';
  if (!store) void ensureHostsLoaded();
  normalizeListView();
  return `<section class="pane hosts${focused}" data-pane="${page.id}">
    <div class="pathbar hosts-bar">
      <div class="crumbs hosts-crumbs">
        <span class="hosts-brand">${I.hosts}<span>Hosts</span></span>
        <span class="hosts-path">${HOSTS_PATH}</span>
        <span class="hosts-state ${stateKind()}">${esc(stateLabel())}</span>
      </div>
      ${paneGripHTML()}
      <span class="ed-tools">${paneChromeHTML(page.id)}<button class="pb-btn" data-pact="more" title="${esc(t('面板菜单'))}">${I.more}</button></span>
    </div>
    ${store ? `<div class="hosts-body">${groupsHTML()}<section class="hosts-edit">${editorHTML()}</section></div>` : `<div class="hosts-loading">${t('正在读取 /etc/hosts…')}</div>`}
  </section>`;
}

/* ============================== 交互 ============================== */

function selectGroup(id: string): void {
  if (!store) return;
  if (id === SYSTEM_ID || id === FINAL_ID) {
    selectedId = id;
  } else {
    if (!store.groups.some((group) => group.id === id)) return;
    selectedId = id;
    lastGroupId = id;
  }
  renamingId = '';
  hooks.hostsChanged();
}

function toggleSystem(): void {
  if (systemSelected()) {
    if (store?.groups.some((group) => group.id === lastGroupId)) selectedId = lastGroupId;
    else selectedId = store?.groups[0]?.id ?? '';
  } else {
    if (!finalSelected()) lastGroupId = selectedId;
    selectedId = SYSTEM_ID;
  }
  renamingId = '';
  hooks.hostsChanged();
}

function toggleFinal(): void {
  if (finalSelected()) {
    if (store?.groups.some((group) => group.id === lastGroupId)) selectedId = lastGroupId;
    else selectedId = store?.groups[0]?.id ?? '';
  } else {
    if (!systemSelected()) lastGroupId = selectedId;
    selectedId = FINAL_ID;
  }
  renamingId = '';
  hooks.hostsChanged();
}

function toggleGroup(id: string): void {
  if (applying) return;
  const group = store?.groups.find((item) => item.id === id);
  if (!group) return;
  const previous = group.enabled;
  group.enabled = !group.enabled;
  scheduleSave();
  hooks.hostsChanged();
  // 开关本身就是这一组的保存动作：拨完直接走整体重拼；取消授权时把开关拨回去。
  void applyGroup({ group, previousEnabled: previous });
}

function addGroup(): void {
  if (!store) return;
  const group: HostsGroup = { id: newId(), name: t('新分组'), enabled: false, content: '' };
  const at = store.groups.findIndex((item) => item.id === selectedId);
  store.groups.splice(at >= 0 ? at + 1 : store.groups.length, 0, group);
  selectedId = group.id;
  lastGroupId = group.id;
  view = 'list';
  renamingId = group.id;
  scheduleSave();
  hooks.hostsChanged();
}

function duplicateGroup(group: HostsGroup): void {
  if (!store) return;
  const copy: HostsGroup = {
    id: newId(),
    name: t('{name} 副本', { name: group.name }),
    enabled: false,
    content: group.content,
  };
  const at = store.groups.findIndex((item) => item.id === group.id);
  store.groups.splice(at + 1, 0, copy);
  selectedId = copy.id;
  lastGroupId = copy.id;
  scheduleSave();
  hooks.hostsChanged();
  toast(t('已复制「{name}」', { name: group.name }));
}

async function deleteGroup(group: HostsGroup): Promise<void> {
  if (!store) return;
  if (store.groups.length <= 1) {
    toast(t('至少保留一个分组'));
    return;
  }
  if (!(await askHostsDeleteGroup(group.name))) return;
  const at = store.groups.findIndex((item) => item.id === group.id);
  if (at < 0) return;
  store.groups.splice(at, 1);
  if (selectedId === group.id) {
    const next = store.groups[Math.min(at, store.groups.length - 1)];
    selectedId = next.id;
    lastGroupId = next.id;
  }
  scheduleSave();
  hooks.hostsChanged();
  toast(t('已删除「{name}」', { name: group.name }));
}

function startRename(): void {
  const group = selectedGroup();
  if (!group) return;
  renamingId = group.id;
  hooks.hostsChanged();
}

function commitRename(value: string): void {
  const group = store?.groups.find((item) => item.id === renamingId);
  if (!group) return;
  const trimmed = value.trim();
  if (trimmed) group.name = cleanName(trimmed);
  renamingId = '';
  scheduleSave();
  hooks.hostsChanged();
}

function addEntry(): void {
  const group = selectedGroup();
  if (!group) return;
  const base = group.content.replace(/\s+$/, '');
  group.content = `${base ? `${base}\n` : ''}127.0.0.1\tnew.local`;
  view = 'list';
  focusNewLine = true;
  scheduleSave();
  hooks.hostsChanged();
}

function updateService(): void {
  const group = selectedGroup();
  if (!group) return;
  const entries = allEntries(group.content);
  const head = document.querySelector<HTMLElement>('.hosts-edit-count');
  if (head) head.textContent = t('{n} 条记录', { n: entries });
  const save = document.querySelector<HTMLButtonElement>('.hosts-save');
  if (save) save.disabled = !groupPending(group) || applying;
  updateRailDirty(group);
  const foot = document.querySelector<HTMLElement>('.hosts-foot');
  if (foot) foot.innerHTML = footerHTML();
  const chip = document.querySelector<HTMLElement>('.hosts-state');
  if (chip) {
    chip.textContent = stateLabel();
    chip.className = `hosts-state ${stateKind()}`;
  }
  hooks.hostsStatusChanged();
}

/** 正文里敲字时只动这一组那一行：条数与「未保存」小点，不重画面板。 */
function updateRailDirty(group: HostsGroup): void {
  const row = document.querySelector<HTMLElement>(`.hosts-group[data-hgroup="${CSS.escape(group.id)}"]`);
  if (!row) return;
  const count = row.querySelector<HTMLElement>('.hosts-group-count');
  if (count) count.textContent = String(allEntries(group.content));
  const dirty = groupPending(group);
  let dot = row.querySelector<HTMLElement>('.hosts-dirty');
  if (dirty && !dot) {
    dot = document.createElement('span');
    dot.className = 'hosts-dirty';
    dot.title = t('这个分组有未保存的改动');
    row.insertBefore(dot, count);
  } else if (!dirty && dot) {
    dot.remove();
  }
}

function setView(next: HostsView): void {
  if (systemSelected() || finalSelected()) {
    selectedId = store?.groups.some((group) => group.id === lastGroupId) ? lastGroupId : store?.groups[0]?.id ?? '';
  }
  view = next;
  renamingId = '';
  hooks.hostsChanged();
}

function scheduleSave(): void {
  if (!store) return;
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = undefined;
    void saveNow();
  }, SAVE_DELAY);
}

async function saveNow(): Promise<void> {
  if (!store) return;
  const snapshot: HostsStore = {
    version: 1,
    groups: store.groups.map((group) => ({ ...group })),
    appliedBlock: store.appliedBlock ?? null,
  };
  const run = saveChain.then(async () => {
    try {
      await ipc.hostsWrite(snapshot);
    } catch (error) {
      toast(toFsError(error).message);
    }
  });
  saveChain = run;
  await run;
}

/** 退出 / 关页前把防抖中的分组写到 hosts.json。 */
export async function flushHosts(): Promise<void> {
  if (saveTimer !== undefined) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  await saveNow();
}

type ApplyTrigger = { group: HostsGroup; previousEnabled?: boolean };

/**
 * 保存一个分组：系统里仍只有一段 Bay 管理块，所以实际写法是用所有启用分组重拼整段；
 * `previousEnabled` 只给「拨开关」那条路：授权取消 / 写失败时把开关拨回去，保持开关与系统一致。
 */
async function applyGroup(trigger: ApplyTrigger): Promise<void> {
  if (!store || !status || statusError || applying) return;
  if (!groupPending(trigger.group)) {
    await saveNow();
    if (trigger.previousEnabled !== undefined) {
      toast(t('已保存「{name}」（系统块没有变化）', { name: trigger.group.name }));
    } else {
      toast(t('这个分组没有待保存的改动'));
    }
    return;
  }
  const groups = enabledGroups()
    .filter((group) => group.content.trim() !== '')
    .map((group) => ({ name: blockName(group.name), content: group.content }));
  const answer = await askHostsApply({
    groups: groups.length,
    entries: activeEntries(desiredBlock()),
    lines: textLines(status.outside),
    group: trigger.group.name,
  });
  if (!answer.ok) {
    if (trigger.previousEnabled !== undefined) {
      trigger.group.enabled = trigger.previousEnabled;
      scheduleSave();
      hooks.hostsChanged();
    }
    return;
  }
  applying = true;
  hooks.hostsStatusChanged();
  toast(t('等待系统授权…'));
  try {
    const result = await ipc.hostsApply(groups, answer.flush);
    store.appliedBlock = result.block;
    status = { ...status, block: result.block, hasBlock: true, mtimeMs: result.mtimeMs };
    // 应用期间块外内容也可能被人改过：重新读一次，系统内容视图与 mtime 跟着最新文件走。
    const fresh = await ipc.hostsStatus().catch(() => null);
    if (fresh) status = fresh;
    await saveNow();
    toast(
      answer.flush
        ? t('已保存「{name}」到 /etc/hosts · DNS 已刷新', { name: trigger.group.name })
        : t('已保存「{name}」到 /etc/hosts', { name: trigger.group.name }),
    );
  } catch (error) {
    const fs = toFsError(error);
    if (trigger.previousEnabled !== undefined) {
      trigger.group.enabled = trigger.previousEnabled;
      scheduleSave();
    }
    toast(fs.code === 'cancelled' ? t('已取消授权') : fs.message);
  } finally {
    applying = false;
    hooks.hostsChanged();
  }
}

async function refreshHosts(): Promise<void> {
  if (!store) {
    await ensureHostsLoaded();
    return;
  }
  try {
    status = await ipc.hostsStatus();
    statusError = '';
    toast(t('已重新读取 /etc/hosts'));
  } catch (error) {
    status = null;
    statusError = toFsError(error).message;
    toast(statusError);
  }
  hooks.hostsChanged();
}

/** 工具栏 / 快捷键入口；`data-hview` 的取值由调用方单独传。 */
export function hostsAction(action: string, viewValue?: string): void {
  if (action === 'hosts-refresh') void refreshHosts();
  else if (action === 'hosts-view' && (viewValue === 'list' || viewValue === 'source')) setView(viewValue);
  else if (action === 'hosts-system') toggleSystem();
  else if (action === 'hosts-final') toggleFinal();
}

/** ⌘S：保存当前分组。开关拨动也会走同一个保存；文本改完用这个手势落盘。 */
export async function hostsSaveShortcut(): Promise<void> {
  if (!store || !status || statusError || applying) return;
  if (systemSelected() || finalSelected()) {
    toast(t('先选一个分组再保存'));
    return;
  }
  const group = selectedGroup();
  if (!group) return;
  if (!groupPending(group)) {
    if (!group.enabled) {
      await saveNow();
      toast(t('这个分组未启用，改动只保存在分组里'));
    } else {
      toast(t('这个分组没有待保存的改动'));
    }
    return;
  }
  await applyGroup({ group });
}

/* ============================== 挂载 ============================== */

function syncSource(input: HTMLTextAreaElement, pre: HTMLElement, gutter: HTMLElement): void {
  pre.innerHTML = highlightHosts(input.value);
  const count = input.value.split('\n').length;
  gutter.textContent = Array.from({ length: count }, (_, index) => index + 1).join('\n');
}

let menuCloserWired = false;
let paneObserver: ResizeObserver | null = null;

/** 点分组菜单以外的地方收起菜单；只在真画过一次面板后挂，node 单测不碰 DOM。 */
function wireMenuCloser(): void {
  if (menuCloserWired) return;
  menuCloserWired = true;
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-hmenu]') || target.closest('[data-hact="group-menu"]')) return;
    document.querySelectorAll<HTMLElement>('[data-hmenu]').forEach((menu) => {
      menu.hidden = true;
    });
  });
}

export function paintHosts(pageId: string): void {
  void ensureHostsLoaded();
  const root = document.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(pageId)}"]`);
  if (!root || !store) return;
  wireMenuCloser();

  const select = root.querySelector<HTMLSelectElement>('[data-hselect]');
  select?.addEventListener('change', () => selectGroup(select.value));

  // 面板窄到两栏挤不下时，左栏分组收成头上那枚下拉；宽度由容器自己量，不跟窗口宽度走。
  root.classList.toggle('narrow', root.clientWidth > 0 && root.clientWidth < 620);
  paneObserver?.disconnect();
  if (typeof ResizeObserver !== 'undefined') {
    paneObserver = new ResizeObserver(([entry]) => {
      root.classList.toggle('narrow', entry.contentRect.width < 620);
    });
    paneObserver.observe(root);
  }

  const group = selectedGroup();
  if (!systemSelected() && !finalSelected() && group) {
    if (view === 'source') {
      const input = root.querySelector<HTMLTextAreaElement>('[data-hsrc]');
      const pre = root.querySelector<HTMLElement>('[data-hpre]');
      const gutter = root.querySelector<HTMLElement>('[data-hgutter]');
      if (input && pre && gutter) {
        input.value = group.content;
        syncSource(input, pre, gutter);
        input.addEventListener('input', () => {
          group.content = input.value;
          syncSource(input, pre, gutter);
          scheduleSave();
          updateService();
        });
        input.addEventListener('scroll', () => {
          pre.scrollTop = input.scrollTop;
          pre.scrollLeft = input.scrollLeft;
          gutter.scrollTop = input.scrollTop;
        });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Tab') {
            event.preventDefault();
            input.setRangeText('\t', input.selectionStart, input.selectionEnd, 'end');
            input.dispatchEvent(new Event('input'));
          }
        });
      }
    } else {
      currentLines = parseHosts(group.content);
      root.querySelectorAll<HTMLInputElement>('[data-hfield]').forEach((input) => {
        input.addEventListener('input', () => {
          const line = currentLines[Number(input.dataset.hline)];
          if (!line || line.type !== 'entry') return;
          const field = input.dataset.hfield as 'ip' | 'names' | 'note';
          line[field] = field === 'note' ? input.value.replace(/^\s*#\s?/, '') : input.value;
          group.content = serializeHosts(currentLines);
          scheduleSave();
          updateService();
        });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            input.blur();
          }
        });
      });
    }
  }

  if (systemSelected() || finalSelected()) {
    const pre = root.querySelector<HTMLElement>('[data-hsys]');
    const gutter = root.querySelector<HTMLElement>('[data-hgutter]');
    const text = finalSelected() ? finalText() : status?.outside ?? '';
    if (pre && gutter && status) {
      pre.innerHTML = highlightHosts(text);
      const count = text.split('\n').length;
      gutter.textContent = Array.from({ length: count }, (_, index) => index + 1).join('\n');
      pre.addEventListener('scroll', () => {
        gutter.scrollTop = pre.scrollTop;
      });
    }
  }

  const renameInput = root.querySelector<HTMLInputElement>('[data-hrename]');
  if (renameInput) {
    renameInput.focus();
    renameInput.select();
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      if (commit) commitRename(renameInput.value);
      else {
        renamingId = '';
        hooks.hostsChanged();
      }
    };
    renameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        finish(true);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
      }
    });
    renameInput.addEventListener('blur', () => finish(true));
  }

  if (focusNewLine) {
    focusNewLine = false;
    const inputs = root.querySelectorAll<HTMLInputElement>('.hosts-in.ip');
    const last = inputs[inputs.length - 1];
    if (last) {
      last.focus();
      last.select();
    }
  }

  root.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const act = target.closest<HTMLElement>('[data-hact]');
    if (act) {
      const action = act.dataset.hact;
      if (action === 'new-group') addGroup();
      else if (action === 'toggle-group' && act.dataset.hid) toggleGroup(act.dataset.hid);
      else if (action === 'start-rename') startRename();
      else if (action === 'group-menu') {
        event.stopPropagation();
        const menu = root.querySelector<HTMLElement>('[data-hmenu]');
        if (menu) menu.hidden = !menu.hidden;
      } else if (action === 'group-act') {
        const g = selectedGroup();
        if (!g) return;
        const kind = act.dataset.hgroupAct;
        if (kind === 'rename') startRename();
        else if (kind === 'duplicate') duplicateGroup(g);
        else if (kind === 'delete') void deleteGroup(g);
      } else if (action === 'back-group') {
        if (finalSelected()) toggleFinal();
        else toggleSystem();
      } else if (action === 'system') {
        if (!systemSelected()) toggleSystem();
      } else if (action === 'final') {
        if (!finalSelected()) toggleFinal();
      } else if (action === 'hide-banner') {
        bannerHidden = true;
        hooks.hostsChanged();
      } else if (action === 'retry') {
        void refreshHosts();
      } else if (action === 'save-group') {
        void hostsSaveShortcut();
      } else if (action === 'add-entry') {
        addEntry();
      } else if (action === 'toggle-line') {
        const index = Number(act.dataset.hline);
        const line = currentLines[index];
        const g = selectedGroup();
        if (line && line.type === 'entry' && g) {
          line.disabled = !line.disabled;
          g.content = serializeHosts(currentLines);
          scheduleSave();
          hooks.hostsChanged();
        }
      } else if (action === 'delete-line') {
        const index = Number(act.dataset.hline);
        const g = selectedGroup();
        if (g && currentLines[index]) {
          currentLines.splice(index, 1);
          g.content = serializeHosts(currentLines);
          scheduleSave();
          hooks.hostsChanged();
        }
      }
      return;
    }
    const row = target.closest<HTMLElement>('.hosts-group[data-hgroup]');
    if (row?.dataset.hgroup) selectGroup(row.dataset.hgroup);
  });

  // 分组拖动排序：只重排启用顺序，内容与开关都不动。
  const list = root.querySelector<HTMLElement>('[data-hgroups]');
  if (list) {
    list.addEventListener('dragstart', (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>('.hosts-group[data-hgroup]');
      if (!row || row.dataset.hgroup === SYSTEM_ID) {
        event.preventDefault();
        return;
      }
      dragId = row.dataset.hgroup ?? null;
      row.classList.add('dragging');
      event.dataTransfer?.setData('text/plain', dragId ?? '');
    });
    list.addEventListener('dragover', (event) => {
      if (!dragId) return;
      const row = (event.target as HTMLElement).closest<HTMLElement>('.hosts-group[data-hgroup]');
      if (!row || row.dataset.hgroup === SYSTEM_ID) return;
      event.preventDefault();
      list.querySelectorAll('.hosts-group').forEach((item) => item.classList.remove('drag-over'));
      row.classList.add('drag-over');
    });
    list.addEventListener('dragleave', (event) => {
      (event.target as HTMLElement).closest<HTMLElement>('.hosts-group')?.classList.remove('drag-over');
    });
    list.addEventListener('drop', (event) => {
      if (!dragId || !store) return;
      const row = (event.target as HTMLElement).closest<HTMLElement>('.hosts-group[data-hgroup]');
      if (!row || row.dataset.hgroup === SYSTEM_ID) return;
      event.preventDefault();
      const moved = store.groups.find((group) => group.id === dragId);
      if (!moved) return;
      store.groups = store.groups.filter((group) => group.id !== dragId);
      const at = store.groups.findIndex((group) => group.id === row.dataset.hgroup);
      store.groups.splice(Math.max(0, at), 0, moved);
      dragId = null;
      scheduleSave();
      hooks.hostsChanged();
      toast(t('已调整分组顺序'));
    });
    list.addEventListener('dragend', () => {
      dragId = null;
      list.querySelectorAll('.hosts-group').forEach((item) => item.classList.remove('dragging', 'drag-over'));
    });
  }
}
