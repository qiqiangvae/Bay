import { askShellConfirm, toast } from './dialogs';
import { esc } from './format';
import { I } from './icons';
import { t } from './i18n';
import { ipc } from './ipc';
import { paneChromeHTML, paneGripHTML } from './panehead';
import { hooks, toFsError, ws } from './state';
import type {
  Page,
  ShellDiag,
  ShellDiffRow,
  ShellGroup,
  ShellInfo,
  ShellNavId,
  ShellOutsideRow,
  ShellRevision,
  ShellRow,
  ShellScan,
} from './types';

/**
 * Shell 工具箱：zsh / bash / fish 的启动文件诊断、Bay 管理块编辑与历史版本。
 *
 * 这里只管界面与交互；扫描、组块、语法检查、原子写、健康探针与历史都在 Rust 的
 * `core/shell.rs`。管理块外的单行条目可以按行号就地改写，其余块外内容只读；
 * 保存和恢复走同一条安全管线。
 */

const SHELL_IDS = ['zsh', 'bash', 'fish'] as const;
const NAV_IDS = ['diag', 'order', 'history'] as const;

let scan: ShellScan | null = null;
let loading = false;
let shellId = 'zsh';
let sel: ShellNavId = 'diag';
let level: 'main' | 'source' | 'revision' = 'main';
let sourceDisplay = '';
let sourceText = '';
let sourceError = '';
let sourceMissing = false;
let revisionId = '';
let history: ShellRevision[] = [];
let diag: ShellDiag | null = null;
let diagError = '';
let diagLoading = false;
let busy = false;
let activePaneId = '';
let narrow = false;
let paneObserver: ResizeObserver | null = null;
const dirty = new Map<string, Set<string>>();
/** 扫描时管理块外的原值（按 shell:group 存，行号 → 名称/值），用来算 diff 和识别未保存的改动。 */
const outsideOrig = new Map<string, Map<number, { name: string; value: string }>>();
/** 扫描时的管理块快照，用来判断这次保存到底动了块还是只动了块外。 */
const groupOrig = new Map<string, { rows: string; enabled: boolean }>();

function outsideKey(shell: string, group: string): string {
  return `${shell}:${group}`;
}

function rememberGroup(shell: string, group: ShellGroup): void {
  outsideOrig.set(
    outsideKey(shell, group.id),
    new Map((group.outside ?? []).map((row) => [row.line, { name: row.name, value: row.value }])),
  );
  groupOrig.set(outsideKey(shell, group.id), { rows: JSON.stringify(group.rows), enabled: group.enabled });
}

function blockChanged(group: ShellGroup): boolean {
  const before = groupOrig.get(outsideKey(shellId, group.id));
  return !before || before.enabled !== group.enabled || before.rows !== JSON.stringify(group.rows);
}

/**
 * 别的组保存后，同一文件里块外条目的行号可能整体挪动。
 * 用「扫描时的原值」把没保存的编辑重新对到新行号上，避免下一刀改错行。
 */
function remapOutside(shell: string, previous: ShellGroup, incoming: ShellGroup): ShellOutsideRow[] {
  const key = outsideKey(shell, previous.id);
  const orig = outsideOrig.get(key) ?? new Map<number, { name: string; value: string }>();
  const next = new Map<number, { name: string; value: string }>();
  const used = new Set<number>();
  const rows = (previous.outside ?? []).map((row) => {
    const before = orig.get(row.line);
    if (!before) {
      next.set(row.line, { name: row.name, value: row.value });
      return row;
    }
    const match = (incoming.outside ?? []).find(
      (candidate) => !used.has(candidate.line) && candidate.name === before.name && candidate.value === before.value,
    );
    const line = match ? match.line : row.line;
    if (match) used.add(match.line);
    next.set(line, before);
    return match ? { ...row, line } : row;
  });
  outsideOrig.set(key, next);
  return rows;
}

function shellInfo(): ShellInfo | null {
  return scan?.shells.find((item) => item.id === shellId) ?? null;
}

function groupById(id: string): ShellGroup | null {
  return shellInfo()?.groups.find((item) => item.id === id) ?? null;
}

function dirtySet(): Set<string> {
  let set = dirty.get(shellId);
  if (!set) {
    set = new Set();
    dirty.set(shellId, set);
  }
  return set;
}

function isNav(id: string): id is 'diag' | 'order' | 'history' {
  return (NAV_IDS as readonly string[]).includes(id);
}

function currentGroup(): ShellGroup | null {
  if (level !== 'main' || isNav(sel)) return null;
  return groupById(sel);
}

function revisionById(id: string): ShellRevision | null {
  return history.find((rev) => rev.id === id) ?? null;
}

function groupLabel(id: string): string {
  if (id === 'alias') return shellId === 'fish' ? t('缩写') : t('常用别名');
  if (id === 'env') return t('环境变量');
  if (id === 'path') return 'PATH';
  return shellId === 'fish' ? t('函数') : t('自定义函数');
}

function triggerLabel(trigger: string): string {
  if (trigger === 'save') return t('保存');
  if (trigger === 'external') return t('外部修改');
  if (trigger === 'baseline') return t('基线');
  if (trigger === 'restore') return t('恢复');
  if (trigger === 'failed') return t('自动回滚');
  return trigger;
}

function formatTs(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '—';
  const now = new Date();
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return t('今天 {time}', { time });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return t('昨天 {time}', { time });
  return t('{month}月{day}日 {time}', {
    month: date.getMonth() + 1,
    day: date.getDate(),
    time,
  });
}

function fileHash(display: string): string {
  return shellInfo()?.groups.find((group) => group.display === display)?.hash ?? '';
}

function restorableGroups(rev: ShellRevision): string[] {
  const info = shellInfo();
  if (!info) return [];
  return info.groups.filter((group) => group.display === rev.file).map((group) => group.id);
}

function problemsCount(): number {
  if (!scan) return 0;
  return scan.problems.length + (diag && !diag.startupOk ? 1 : 0);
}

export function shellStatusLine(): string {
  const info = shellInfo();
  if (!info) return t('正在读取 Shell 配置…');
  const enabled = info.groups.filter((group) => group.enabled).length;
  return `${info.label} · ${t('{n} 组启用', { n: enabled })}`;
}

/** 有未保存的管理块改动：退出前问一句，别悄悄丢。 */
export function shellDirty(): boolean {
  return [...dirty.values()].some((set) => set.size > 0);
}

export function ensureShellLoaded(force = false): Promise<void> {
  if (loading) return Promise.resolve();
  if (scan && !force) return Promise.resolve();
  loading = true;
  return ipc
    .shellScan()
    .then(async (next) => {
      scan = next;
      next.shells.forEach((shell) => shell.groups.forEach((group) => rememberGroup(shell.id, group)));
      if (!next.shells.some((item) => item.id === shellId)) {
        shellId = next.defaultShell || next.shells[0]?.id || 'zsh';
      }
      history = await ipc.shellHistory(shellId).catch(() => []);
    })
    .catch((error) => {
      toast(toFsError(error).message);
    })
    .finally(() => {
      loading = false;
      hooks.shellChanged();
    });
}

function mergeScan(next: ShellScan): void {
  // 只替换当前 shell 的这一份：别的 shell 可能还压着未保存的编辑。
  // 同一 shell 里还没保存的分组也保留本地行，只把新文件的哈希带上，
  // 否则保存 A 组会把 B 组的未保存改动冲掉。
  const incoming = next.shells.find((item) => item.id === shellId);
  const old = scan?.shells.find((item) => item.id === shellId);
  if (incoming && old && scan) {
    const dirtyHere = dirtySet();
    incoming.groups = incoming.groups.map((group) => {
      if (!dirtyHere.has(group.id)) {
        rememberGroup(shellId, group);
        return group;
      }
      const previous = old.groups.find((item) => item.id === group.id);
      if (!previous) {
        rememberGroup(shellId, group);
        return group;
      }
      return {
        ...group,
        rows: previous.rows,
        enabled: previous.enabled,
        outside: remapOutside(shellId, previous, group),
      };
    });
    scan = { ...next, shells: scan.shells.map((item) => (item.id === shellId ? incoming : item)) };
  } else {
    scan = next;
    next.shells.forEach((shell) => shell.groups.forEach((group) => rememberGroup(shell.id, group)));
  }
}

async function reloadScan(): Promise<void> {
  const next = await ipc.shellScan();
  mergeScan(next);
  const currentScan = scan;
  if (!currentScan) return;
  if (!currentScan.shells.some((item) => item.id === shellId)) {
    shellId = currentScan.defaultShell || currentScan.shells[0]?.id || 'zsh';
  }
  history = await ipc.shellHistory(shellId).catch(() => []);
}

async function loadHistory(): Promise<void> {
  const target = shellId;
  const list = await ipc.shellHistory(target).catch(() => []);
  if (shellId !== target) return;
  history = list;
  hooks.shellChanged();
}

async function loadDiag(force = false): Promise<void> {
  if (diagLoading) return;
  if (diag && !force) return;
  const target = shellId;
  diagLoading = true;
  diagError = '';
  hooks.shellChanged();
  try {
    const next = await ipc.shellDiag(target);
    if (shellId === target) diag = next;
  } catch (error) {
    if (shellId === target) diagError = toFsError(error).message;
  } finally {
    if (shellId === target) diagLoading = false;
    hooks.shellChanged();
  }
}

function switchShell(id: string): void {
  if (id === shellId) return;
  shellId = id;
  level = 'main';
  sel = isNav(sel) ? sel : groupById(sel) ? sel : 'diag';
  sourceDisplay = '';
  revisionId = '';
  diag = null;
  diagError = '';
  diagLoading = false;
  history = [];
  hooks.shellChanged();
  void loadHistory();
}

function selectNav(id: ShellNavId): void {
  sel = id;
  level = 'main';
  sourceDisplay = '';
  revisionId = '';
  hooks.shellChanged();
}

function openRevision(id: string): void {
  revisionId = id;
  level = 'revision';
  hooks.shellChanged();
}

async function openSource(path: string, display: string): Promise<void> {
  level = 'source';
  sourceDisplay = display;
  sourceText = '';
  sourceError = '';
  const file = shellInfo()?.files.find((item) => item.display === display);
  sourceMissing = file ? !file.exists : false;
  hooks.shellChanged();
  if (sourceMissing) return;
  const target = shellId;
  try {
    const text = await ipc.readText(path);
    if (shellId !== target || sourceDisplay !== display) return;
    sourceText = text.text;
  } catch (error) {
    if (shellId !== target || sourceDisplay !== display) return;
    sourceError = toFsError(error).message;
  }
  hooks.shellChanged();
}

function markDirty(groupId: string): void {
  dirtySet().add(groupId);
}

function dropDirty(groupId: string): void {
  dirtySet().delete(groupId);
}

function toggleGroup(id: string): void {
  if (busy) return;
  const group = groupById(id);
  if (!group) return;
  group.enabled = !group.enabled;
  markDirty(id);
  hooks.shellChanged();
}

function addRow(): void {
  const group = currentGroup();
  if (!group || busy) return;
  group.rows.push(group.id === 'path' ? { name: '', value: '' } : { name: '', value: '' });
  markDirty(group.id);
  hooks.shellChanged();
  window.setTimeout(() => {
    const rows = document.querySelectorAll<HTMLElement>('.pane[data-pane] .shell-row');
    rows[rows.length - 1]?.querySelector<HTMLInputElement>('input')?.focus();
  }, 0);
}

function deleteRow(index: number): void {
  const group = currentGroup();
  if (!group || busy) return;
  group.rows.splice(index, 1);
  markDirty(group.id);
  hooks.shellChanged();
}

function serializePreview(group: ShellGroup, row: ShellRow): string {
  const name = row.name.trim();
  const value = row.value.trim();
  if (group.id === 'alias') {
    if (!name || !value) return '';
    return shellId === 'fish' ? `abbr -a ${name} -- '${value}'` : `alias ${name}='${value}'`;
  }
  if (group.id === 'env') {
    if (!name) return '';
    return shellId === 'fish' ? `set -gx ${name} '${value}'` : `export ${name}='${value}'`;
  }
  if (group.id === 'path') {
    if (!value) return '';
    return shellId === 'fish' ? `fish_add_path '${value}'` : `export PATH='${value}':$PATH`;
  }
  if (!name || !value) return '';
  return shellId === 'fish' ? `function ${name}\n  ${value}\nend` : `${name}() {\n  ${value}\n}`;
}

function blockPreview(group: ShellGroup): ShellDiffRow[] {
  const rows: ShellDiffRow[] = [
    { kind: 'ctx', text: `# >>> bay:${group.id} >>>` },
  ];
  group.rows.forEach((row) => {
    const line = serializePreview(group, row);
    if (line) rows.push({ kind: 'add', text: line });
  });
  rows.push({ kind: 'ctx', text: `# <<< bay:${group.id} <<<` });
  return rows;
}

/** 块外条目按它在文件里的最终写法展示，和 Rust 的改写保持一致。 */
function serializeOutside(group: ShellGroup, row: { name: string; value: string }): string {
  if (group.id === 'path') {
    const value = row.value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `export PATH="${value}":$PATH`;
  }
  if (group.id === 'func') return `${row.name}() { ${row.value} }`;
  const value = row.value.replace(/'/g, "'\\''");
  return group.id === 'env' ? `export ${row.name}='${value}'` : `alias ${row.name}='${value}'`;
}

function outsideChanged(group: ShellGroup): boolean {
  const orig = outsideOrig.get(outsideKey(shellId, group.id));
  const current = group.outside ?? [];
  if (!orig) return false;
  if (current.length !== orig.size) return true;
  return current.some((row) => {
    const before = orig.get(row.line);
    return !before || before.name !== row.name || before.value !== row.value;
  });
}

function outsideDiffRows(group: ShellGroup): ShellDiffRow[] {
  const orig = outsideOrig.get(outsideKey(shellId, group.id));
  if (!orig) return [];
  const rows: ShellDiffRow[] = [];
  const current = group.outside ?? [];
  orig.forEach((before, line) => {
    const now = current.find((row) => row.line === line);
    if (!now) {
      rows.push({ kind: 'del', text: serializeOutside(group, before) });
      return;
    }
    const after = serializeOutside(group, now);
    const old = serializeOutside(group, before);
    if (after !== old) {
      rows.push({ kind: 'del', text: old });
      rows.push({ kind: 'add', text: after });
    }
  });
  return rows;
}

function deleteOutsideRow(index: number): void {
  const group = currentGroup();
  if (!group || busy) return;
  (group.outside ?? []).splice(index, 1);
  markDirty(group.id);
  hooks.shellChanged();
}

function duplicateOutside(group: ShellGroup, row: ShellOutsideRow): boolean {
  return group.id === 'path'
    ? group.rows.some((item) => item.value.trim() === row.value.trim())
    : group.rows.some((item) => item.name.trim() === row.name.trim());
}

function hintFor(group: ShellGroup): string {
  if (group.id === 'path') {
    return shellId === 'fish'
      ? t('fish_add_path 会自动去重；改完新开终端才生效。')
      : t('PATH 写在 {file}，登录时加载；重复路径不会自动去重。', { file: group.display });
  }
  if (group.id === 'env') {
    return shellId === 'fish'
      ? t('fish 用 set -gx；只影响之后新开的 shell。')
      : t('变量写在 {file}；GUI 应用不会读到这里的值。', { file: group.display });
  }
  if (group.id === 'func') {
    return t('函数保存在管理块里；保存后新开终端生效。');
  }
  if (shellId === 'fish') {
    return t('fish 用 abbr，不用 alias：输入缩写时展开，不会留在历史命令里。');
  }
  if (shellId === 'bash') {
    return t('别名只在交互 shell 生效；macOS 登录 shell 需要 ~/.bash_profile source ~/.bashrc。');
  }
  return t('别名只在交互 shell 生效；保存后新开终端，或 source {file}。', { file: group.display });
}

/* ============================== HTML ============================== */

function currentFileLabel(): string {
  if (level === 'source') return sourceDisplay;
  if (level === 'revision') return revisionById(revisionId)?.file ?? '';
  const group = currentGroup();
  if (group) return group.display;
  if (sel === 'history') return `${shellId} · ${t('历史')}`;
  if (sel === 'order') return `${shellId} · ${t('启动顺序')}`;
  return `${shellId} · ${t('诊断')}`;
}

function navHTML(): string {
  const info = shellInfo();
  if (!info) return '';
  const warns = problemsCount();
  const rows: string[] = [];
  rows.push(`<div class="shell-nav-row${sel === 'diag' && level === 'main' ? ' sel' : ''}" data-shell-nav="diag">
    <span class="shell-nav-ic">${I.bolt}</span><span class="nm">${t('诊断')}</span>${warns ? `<span class="shell-badge">${warns}</span>` : ''}
  </div>`);
  rows.push(`<div class="shell-nav-row${sel === 'order' && level === 'main' ? ' sel' : ''}" data-shell-nav="order">
    <span class="shell-nav-ic">${I.list}</span><span class="nm">${t('启动顺序')}</span>
  </div>`);
  rows.push(`<div class="shell-nav-row${sel === 'history' && level === 'main' ? ' sel' : ''}" data-shell-nav="history">
    <span class="shell-nav-ic">${I.sortMtime}</span><span class="nm">${t('历史')}</span><span class="count">${history.length}</span>
  </div>`);
  rows.push(`<div class="shell-nav-sec"><span>${t('分组 · Bay 管理块')}</span><span class="sp"></span><span class="hint">${info.groups.filter((group) => group.enabled).length}/${info.groups.length} ${t('启用')}</span></div>`);
  info.groups.forEach((group) => {
    const dirtyNow = dirtySet().has(group.id);
    rows.push(`<div class="shell-nav-row group${sel === group.id && level === 'main' ? ' sel' : ''}${group.enabled ? '' : ' off'}" data-shell-nav="${esc(group.id)}">
      <button class="shell-switch${group.enabled ? ' on' : ''}" data-shell-toggle="${esc(group.id)}" role="switch" aria-checked="${group.enabled}" aria-label="${esc(t('启用 {name}', { name: groupLabel(group.id) }))}"></button>
      <span class="nm">${esc(groupLabel(group.id))}</span>
      ${dirtyNow ? '<span class="shell-dirty"></span>' : ''}
      <span class="count">${group.rows.length}</span>
    </div>`);
  });
  return `<aside class="shell-nav">
    <div class="shell-nav-head"><span>${t('文件与分组')}</span></div>
    <div class="shell-nav-list">${rows.join('')}</div>
    <div class="shell-nav-foot">${t('管理块外的单行条目也能就地改；条件块 / 多行函数只读。')}</div>
  </aside>`;
}

function navSelectHTML(): string {
  const info = shellInfo();
  if (!info) return '';
  const options = [
    `<option value="diag"${sel === 'diag' ? ' selected' : ''}>${t('诊断')}</option>`,
    `<option value="order"${sel === 'order' ? ' selected' : ''}>${t('启动顺序')}</option>`,
    `<option value="history"${sel === 'history' ? ' selected' : ''}>${t('历史')}</option>`,
    ...info.groups.map(
      (group) =>
        `<option value="${esc(group.id)}"${sel === group.id ? ' selected' : ''}>${esc(groupLabel(group.id))}</option>`,
    ),
  ];
  return `<select class="shell-select" data-shell-nav-select aria-label="${esc(t('文件与分组'))}">${options.join('')}</select>`;
}

function iconButton(act: string, icon: string, label: string, disabled = false): string {
  return `<button class="shell-icon" data-shell-act="${act}" title="${esc(label)}" aria-label="${esc(label)}"${disabled ? ' disabled' : ''}>${icon}</button>`;
}

function headHTML(): string {
  const group = currentGroup();
  if (group) {
    const dirtyNow = dirtySet().has(group.id);
    return `<header class="shell-edit-head">
      ${navSelectHTML()}
      <span class="shell-dot"></span>
      <span class="shell-edit-name">${esc(groupLabel(group.id))}</span>
      <span class="shell-chip mono">${esc(group.display)}</span>
      <span class="shell-chip">${t('Bay 管理块')}</span>
      ${(group.outside ?? []).length ? `<span class="shell-chip">${t('块外 {n} 条', { n: (group.outside ?? []).length })}</span>` : ''}
      <span class="sp"></span>
      <span class="shell-enable"><span>${group.enabled ? t('已启用') : t('已停用')}</span><button class="shell-switch${group.enabled ? ' on' : ''}" data-shell-toggle="${esc(group.id)}" role="switch" aria-checked="${group.enabled}" aria-label="${esc(t('启用 {name}', { name: groupLabel(group.id) }))}"></button></span>
      ${iconButton('source', I.editor, t('查看源码'))}
      ${iconButton('save', I.save, t('保存当前分组 ⌘S'), !dirtyNow || busy)}
    </header>`;
  }
  if (level === 'revision') {
    const rev = revisionById(revisionId);
    if (!rev) return '';
    return `<header class="shell-edit-head">
      ${navSelectHTML()}
      ${iconButton('rev-back', I.chevL, t('返回历史'))}
      <span class="shell-edit-name">${esc(t('{time} 的版本', { time: formatTs(rev.ts) }))}</span>
      <span class="shell-chip mono">${esc(rev.file)}</span>
      <span class="shell-chip ${rev.trigger === 'failed' ? 'warn' : ''}">${esc(triggerLabel(rev.trigger))}</span>
      ${rev.current ? `<span class="shell-chip ok">${t('当前')}</span>` : ''}
      <span class="sp"></span>
      ${rev.trigger === 'failed' ? '' : iconButton('pin', rev.pinned ? I.pinOff : I.pin, rev.pinned ? t('取消基线') : t('标为基线'))}
    </header>`;
  }
  if (level === 'source') {
    return `<header class="shell-edit-head">
      ${navSelectHTML()}
      ${iconButton('source-back', I.chevL, t('返回'))}
      <span class="shell-edit-name">${t('源码')}</span>
      <span class="shell-chip mono">${esc(sourceDisplay)}</span>
      <span class="shell-chip">${t('只读')}</span>
      <span class="sp"></span>
    </header>`;
  }
  if (sel === 'history') {
    return `<header class="shell-edit-head">
      ${navSelectHTML()}
      <span class="shell-edit-name">${t('历史')}</span>
      <span class="shell-chip mono">${shellId}</span>
      <span class="shell-chip">${t('{n} 个版本', { n: history.length })}</span>
      <span class="sp"></span>
      ${iconButton('history-refresh', I.rotate, t('刷新历史'))}
    </header>`;
  }
  if (sel === 'order') {
    return `<header class="shell-edit-head">
      ${navSelectHTML()}
      <span class="shell-edit-name">${t('启动顺序')}</span>
      <span class="shell-chip mono">${shellId}</span>
      <span class="sp"></span>
    </header>`;
  }
  const warns = diag ? diag.startupOk ? 0 : 1 : 0;
  return `<header class="shell-edit-head">
    ${navSelectHTML()}
    <span class="shell-edit-name">${t('诊断')}</span>
    <span class="shell-chip mono">${shellId}</span>
    <span class="shell-chip ${warns ? 'warn' : 'ok'}">${diag ? (warns ? t('检查发现问题') : t('检查通过')) : t('尚未检查')}</span>
    <span class="sp"></span>
    ${iconButton('diag-run', I.rotate, diag ? t('重新检查') : t('开始检查'), diagLoading)}
  </header>`;
}

function bannerHTML(): string {
  const group = currentGroup();
  if (group) {
    const dirtyNow = dirtySet().has(group.id);
    if (dirtyNow) {
      const outside = outsideChanged(group) ? t('，并按行号改块外条目') : t('，块外内容不动');
      const action = group.enabled
        ? esc(t('改动尚未写入；保存会重写 bay:{group} 块', { group: group.id }))
        : esc(t('保存会把 bay:{group} 整块移除', { group: group.id }));
      return `<div class="shell-banner warn">${I.pencil}<span class="tx">${action}${outside}</span><span class="sp"></span><button data-shell-act="save">${t('保存 ⌘S')}</button></div>`;
    }
    const outside = (group.outside ?? []).length
      ? t('只改写 bay:{group} 管理块；块外单行条目可就地改，其余保留', { group: group.id })
      : group.enabled
        ? t('只改写 bay:{group} 管理块；块外内容原样保留', { group: group.id })
        : t('这一组已停用；源码里没有 bay:{group} 块', { group: group.id });
    return `<div class="shell-banner info">${I.info}<span class="tx">${esc(outside)}</span><span class="sp"></span><button data-shell-act="source">${t('查看源码')}</button></div>`;
  }
  if (level === 'revision') {
    const rev = revisionById(revisionId);
    if (rev?.trigger === 'failed') {
      return `<div class="shell-banner error">${I.info}<span class="tx">${t('自动回滚记录：探针失败后已恢复上一版，文件当前是安全的。')}</span></div>`;
    }
    return `<div class="shell-banner info">${I.lock}<span class="tx">${t('历史只读；恢复前会先给当前状态拍照，恢复本身也能撤销。')}</span></div>`;
  }
  if (level === 'source') {
    return `<div class="shell-banner info">${I.lock}<span class="tx">${t('只读 · Bay 管理块已高亮；保存只改写你在分组里确认过的行。')}</span></div>`;
  }
  if (sel === 'history') {
    return `<div class="shell-banner info">${I.sortMtime}<span class="tx">${t('每次保存、外部修改、恢复前都留一份；恢复先给当前状态拍照。')}</span><span class="sp"></span><span class="meta">${t('每文件最近 50 份 + 基线')}</span></div>`;
  }
  if (sel === 'order') {
    return `<div class="shell-banner info">${I.info}<span class="tx">${t('按 shell 自身规则列出；登录 / 交互 / 所有 shell 的差别都在阶段标签里。')}</span><span class="sp"></span><span class="meta">${t('只读')}</span></div>`;
  }
  return `<div class="shell-banner info">${I.info}<span class="tx">${t('只读检查，不会修改任何文件。检查会启动一次你的 shell。')}</span><span class="sp"></span><span class="meta">${t('显式触发')}</span></div>`;
}

function groupBody(): string {
  const group = currentGroup();
  if (!group) return '';
  const isPath = group.id === 'path';
  const rows = group.rows
    .map((row, index) => {
      if (isPath) {
        return `<div class="shell-row${group.enabled ? '' : ' off'}" data-shell-row="${index}">
          <span class="shell-ord">${index + 1}</span>
          <input class="shell-in value" data-shell-field="value" data-shell-row="${index}" value="${esc(row.value)}" spellcheck="false" placeholder="/path/to/bin">
          <button class="shell-del" data-shell-del="${index}" title="${esc(t('删除这一条'))}" aria-label="${esc(t('删除这一条'))}">×</button>
        </div>`;
      }
      const namePlaceholder = group.id === 'env' ? t('变量名') : group.id === 'func' ? t('函数名') : t('别名');
      const valuePlaceholder = group.id === 'env' ? t('值') : group.id === 'func' ? t('函数体') : t('命令');
      return `<div class="shell-row${group.enabled ? '' : ' off'}" data-shell-row="${index}">
        <input class="shell-in name" data-shell-field="name" data-shell-row="${index}" value="${esc(row.name)}" spellcheck="false" placeholder="${esc(namePlaceholder)}">
        <span class="shell-sep">${group.id === 'env' ? '=' : '→'}</span>
        <input class="shell-in value" data-shell-field="value" data-shell-row="${index}" value="${esc(row.value)}" spellcheck="false" placeholder="${esc(valuePlaceholder)}">
        <button class="shell-del" data-shell-del="${index}" title="${esc(t('删除这一条'))}" aria-label="${esc(t('删除这一条'))}">×</button>
      </div>`;
    })
    .join('');
  const empty = group.rows.length
    ? ''
    : `<div class="shell-empty">${t('这一组还没有条目。添加一条，保存后第一次生效。')}</div>`;
  return `<div class="shell-edit-body">
    <div class="shell-cols${isPath ? ' path' : ''}"><span>${isPath ? t('顺序') : t('名称')}</span><span>${isPath ? t('路径（按顺序前插）') : group.id === 'env' ? t('值') : t('命令')}</span><span></span></div>
    <div class="shell-rows">${rows}</div>
    ${empty}
    <button class="shell-add" data-shell-act="add-row">${I.plus}<span>${t('添加{what}', { what: isPath ? t('路径') : group.id === 'env' ? t('变量') : group.id === 'func' ? t('函数') : group.id === 'alias' && shellId === 'fish' ? t('缩写') : t('别名') })}</span></button>
    <div class="shell-hint">${esc(hintFor(group))}</div>
    ${outsideBody(group)}
  </div>`;
}

/** 管理块外、按行号就地改写的单行条目。 */
function outsideBody(group: ShellGroup): string {
  const rows = group.outside ?? [];
  const skipped = group.outsideSkipped ?? 0;
  if (!rows.length && !skipped) return '';
  const isPath = group.id === 'path';
  const list = rows
    .map((row, index) => {
      const tag = duplicateOutside(group, row)
        ? `<span class="shell-out-tag">${esc(t('与 bay:{group} 重复', { group: group.id }))}</span>`
        : '';
      if (isPath) {
        return `<div class="shell-row out" data-shell-outrow="${index}">
          <span class="shell-ord out">${row.line}</span>
          <input class="shell-in shell-outin value" data-shell-outfield="value" data-shell-outrow="${index}" value="${esc(row.value)}" spellcheck="false" placeholder="/path/to/bin">
          ${tag}<button class="shell-del" data-shell-outdel="${index}" title="${esc(t('删除这一行'))}" aria-label="${esc(t('删除这一行'))}">×</button>
        </div>`;
      }
      const namePlaceholder = group.id === 'env' ? t('变量名') : group.id === 'func' ? t('函数名') : t('别名');
      const valuePlaceholder = group.id === 'env' ? t('值') : group.id === 'func' ? t('函数体') : t('命令');
      return `<div class="shell-row out" data-shell-outrow="${index}">
        <span class="shell-ord out">${row.line}</span>
        <input class="shell-in shell-outin name" data-shell-outfield="name" data-shell-outrow="${index}" value="${esc(row.name)}" spellcheck="false" placeholder="${esc(namePlaceholder)}">
        <span class="shell-sep">${group.id === 'env' ? '=' : '→'}</span>
        <input class="shell-in shell-outin value" data-shell-outfield="value" data-shell-outrow="${index}" value="${esc(row.value)}" spellcheck="false" placeholder="${esc(valuePlaceholder)}">
        ${tag}<button class="shell-del" data-shell-outdel="${index}" title="${esc(t('删除这一行'))}" aria-label="${esc(t('删除这一行'))}">×</button>
      </div>`;
    })
    .join('');
  const note = skipped
    ? t('还有 {n} 行无法静态解析（条件块 / 多行函数），保持原样。', { n: skipped })
    : t('只识别单行的 alias / export / PATH / 函数。');
  return `<div class="shell-out">
    <div class="shell-out-head">
      <span class="shell-out-title">${t('文件里已有的条目')}</span>
      <span class="shell-chip">${t('管理块外')}</span>
      <span class="shell-chip mono">${esc(group.display)}</span>
      <span class="sp"></span>
      <span class="shell-out-hint">${t('就地改写，保存前看 diff')}</span>
    </div>
    <div class="shell-rows out">${list}</div>
    <div class="shell-out-note">${esc(note)} ${esc(t('保存会按行号改写这些行；历史里的单组恢复只管管理块，整份恢复才会回到块外行。'))}</div>
  </div>`;
}

function diagBody(): string {
  if (diagLoading) {
    return `<div class="shell-edit-body"><div class="shell-empty"><span class="shell-spin"></span>${t('正在检查：会启动一次你的 shell…')}</div></div>`;
  }
  if (diagError) {
    return `<div class="shell-edit-body"><div class="shell-banner error">${I.info}<span class="tx">${esc(diagError)}</span><span class="sp"></span><button data-shell-act="diag-run">${t('重试')}</button></div></div>`;
  }
  if (!diag) {
    return `<div class="shell-edit-body"><div class="shell-empty">${t('诊断会启动一次当前 shell，读取启动耗时、PATH、语法与明文密钥；只读，不改任何文件。')}<div><button class="shell-run" data-shell-act="diag-run">${I.bolt}<span>${t('开始检查')}</span></button></div></div></div>`;
  }
  const syntaxBad = diag.syntax.filter((item) => !item.ok);
  const findings: string[] = [];
  (scan?.problems ?? []).forEach((problem) => {
    findings.push(`<div class="shell-find warn"><span class="dot"></span><div><b>${t('管理块读取出错')}</b><p>${esc(problem)}</p></div></div>`);
  });
  findings.push(
    diag.startupOk
      ? `<div class="shell-find ok"><span class="dot"></span><div><b>${t('健康探针通过')}</b><p>${t('新起一个交互 shell，正常启动，{n} ms。', { n: diag.startupMs })}</p></div></div>`
      : `<div class="shell-find warn"><span class="dot"></span><div><b>${t('启动失败')}</b><p>${esc(diag.startupError || t('新起的 shell 没有正常退出'))}</p></div></div>`,
  );
  findings.push(
    diag.pathDups.length
      ? `<div class="shell-find warn"><span class="dot"></span><div><b>${t('PATH 里有重复项')}</b><p>${esc(diag.pathDups.join(' · '))}</p></div></div>`
      : `<div class="shell-find ok"><span class="dot"></span><div><b>${t('PATH 没有重复项')}</b><p>${t('当前 {n} 条。', { n: diag.pathTotal })}</p></div></div>`,
  );
  if (syntaxBad.length) {
    syntaxBad.forEach((issue) => {
      findings.push(`<div class="shell-find warn"><span class="dot"></span><div><b>${esc(t('语法检查未通过 · {file}', { file: issue.file }))}</b><p>${esc(issue.error)}</p></div></div>`);
    });
  } else {
    findings.push(`<div class="shell-find ok"><span class="dot"></span><div><b>${t('语法检查通过')}</b><p>${t('{n} 个文件。', { n: diag.syntax.length })}</p></div></div>`);
  }
  diag.secrets.forEach((secret) => {
    findings.push(`<div class="shell-find warn"><span class="dot"></span><div><b>${esc(t('明文密钥 · {name}', { name: secret.name }))}</b><p>${esc(`${secret.file}:${secret.line}`)}</p></div></div>`);
  });
  return `<div class="shell-edit-body">
    <div class="shell-stats">
      <div class="stat"><span>${t('启动耗时')}</span><b>${diag.startupOk ? `${diag.startupMs} ms` : '—'}</b><em>${diag.startupOk ? t('到提示符') : t('启动失败')}</em></div>
      <div class="stat"><span>PATH</span><b>${diag.pathTotal}</b><em>${diag.pathDups.length ? t('{n} 条重复', { n: diag.pathDups.length }) : t('无重复')}</em></div>
      <div class="stat"><span>${t('Bay 管理块')}</span><b>${shellInfo()?.groups.filter((group) => group.enabled).length ?? 0} / ${shellInfo()?.groups.length ?? 0}</b><em>${t('块外单行条目可就地改')}</em></div>
    </div>
    <div class="shell-finds">${findings.join('')}</div>
  </div>`;
}

const ORDER: Record<string, { stage: string; files: { path: string; note?: string; bay?: boolean }[] }[]> = {
  zsh: [
    {
      stage: '所有 shell（登录 / 非登录都读）',
      files: [{ path: '/etc/zshenv' }, { path: '~/.zshenv', note: '环境变量最早生效' }],
    },
    {
      stage: '登录 shell',
      files: [{ path: '/etc/zprofile' }, { path: '~/.zprofile', note: 'PATH 管理块在这里', bay: true }],
    },
    {
      stage: '交互 shell',
      files: [{ path: '/etc/zshrc' }, { path: '~/.zshrc', note: '别名 / 变量 / 函数管理块在这里', bay: true }],
    },
    { stage: '登录 shell（最后）', files: [{ path: '/etc/zlogin' }, { path: '~/.zlogin' }] },
    {
      stage: '框架（由 .zshrc 显式 source）',
      files: [
        { path: '~/.oh-my-zsh/oh-my-zsh.sh', note: '会覆盖之前定义的 ls 等别名' },
        { path: '~/.zshrc 里的 starship / nvm 初始化', note: '启动耗时主要来源' },
      ],
    },
  ],
  bash: [
    { stage: '登录 shell', files: [{ path: '/etc/profile', note: '系统级 PATH 与语言环境' }] },
    {
      stage: '登录 shell',
      files: [
        { path: '~/.bash_profile', note: '存在时不再读 ~/.profile；PATH 管理块在这里', bay: true },
        { path: '~/.profile', note: '仅在 .bash_profile 不存在时读取' },
      ],
    },
    {
      stage: '交互 shell',
      files: [{ path: '~/.bashrc', note: '别名 / 变量 / 函数管理块在这里', bay: true }, { path: '/etc/bashrc' }],
    },
  ],
  fish: [
    {
      stage: '所有 fish 进程',
      files: [{ path: '/etc/fish/config.fish' }, { path: '~/.config/fish/config.fish', note: '用户主配置' }],
    },
    {
      stage: 'conf.d 片段（按文件名排序）',
      files: [
        { path: '~/.config/fish/conf.d/*.fish', note: '当前有多个片段' },
        { path: '~/.config/fish/conf.d/bay.fish', note: 'Bay 管理块；首次保存时创建', bay: true },
      ],
    },
    {
      stage: '函数与补全',
      files: [{ path: '~/.config/fish/functions/*.fish', note: '按需自动加载，不在启动时全部读取' }],
    },
  ],
};

function orderBody(): string {
  const stages = ORDER[shellId] ?? [];
  return `<div class="shell-edit-body"><div class="shell-order">${stages
    .map(
      (stage, index) => `<div class="shell-stage"><div class="num">${index + 1}</div><div class="body">
        <div class="stage-h">${esc(t(stage.stage))}</div>
        ${stage.files
          .map(
            (file) =>
              `<div class="file${file.bay ? ' bay' : ''}"><span class="p">${esc(file.path)}</span>${file.note ? `<span class="note">${esc(t(file.note))}</span>` : ''}${file.bay ? `<span class="tag">${t('Bay 块')}</span>` : ''}</div>`,
          )
          .join('')}
      </div></div>`,
    )
    .join('')}</div><div class="shell-hint">${esc(
    shellId === 'bash'
      ? t('关键差别：bash 登录 shell 不会自动读 .bashrc。要让别名在所有终端生效，~/.bash_profile 必须显式 source 它。')
      : shellId === 'fish'
        ? t('fish 的 conf.d 是目录级扩展点，按文件名排序加载；Bay 新建自己的 bay.fish，不碰 config.fish。')
        : t('zsh 的加载顺序取决于这份文件属于 login 还是 interactive；macOS Terminal 默认起登录 shell。'),
  )}</div></div>`;
}

function historyBody(): string {
  if (!history.length) {
    return `<div class="shell-edit-body"><div class="shell-empty">${t('还没有历史版本。第一次保存、发现外部修改或恢复时会自动留一份。')}</div></div>`;
  }
  const rows = history
    .map((rev) => {
      const groups = (rev.groups.length ? rev.groups : restorableGroups(rev))
        .map((id) => groupLabel(id))
        .join(' / ');
      const detail = rev.trigger === 'failed'
        ? `<span class="bad">${esc(rev.error || t('失败尝试'))}</span>`
        : [
            groups,
            rev.add || rev.del ? `<span class="add">+${rev.add || 0}</span> <span class="del">−${rev.del || 0}</span>` : '',
            rev.probeMs ? t('探针 {n} ms', { n: rev.probeMs }) : '',
            rev.absent ? t('文件当时不存在') : '',
          ]
            .filter(Boolean)
            .join(' · ');
      return `<div class="shell-rev ${rev.trigger}${rev.current ? ' cur' : ''}" data-shell-rev="${esc(rev.id)}">
        <span class="dot"></span>
        <div class="main">
          <div class="top"><span class="time">${esc(formatTs(rev.ts))}</span><span class="trg ${rev.trigger}">${esc(triggerLabel(rev.trigger))}</span><span class="chip mono">${esc(rev.file)}</span>${rev.pinned ? `<span class="chip warn">${t('基线')}</span>` : ''}${rev.current ? `<span class="chip ok">${t('当前')}</span>` : ''}</div>
          <div class="sub">${detail}</div>
        </div>
        <span class="go">${I.chevR}</span>
      </div>`;
    })
    .join('');
  return `<div class="shell-edit-body"><div class="shell-revs">${rows}</div><div class="shell-hint">${esc(t('版本按 shell 汇总、按文件恢复：.zshrc 的版本不会动 .zprofile。外部修改在 Bay 下次写入前先拍快照。'))}</div></div>`;
}

function diffHTML(rows: ShellDiffRow[]): string {
  if (!rows.length) {
    return `<div class="shell-diff"><div class="sdl ctx">${t('（这一版没有可展示的行级变化）')}</div></div>`;
  }
  return `<div class="shell-diff">${rows
    .slice(0, 240)
    .map((row) => {
      const mark = row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ' ';
      return `<div class="sdl ${row.kind}">${mark} ${esc(row.text)}</div>`;
    })
    .join('')}</div>`;
}

function revisionBody(): string {
  const rev = revisionById(revisionId);
  if (!rev) return '';
  const groups = restorableGroups(rev);
  const canRestore = rev.ok && rev.trigger !== 'failed' && !rev.current;
  const actions = canRestore
    ? `<div class="shell-actions">${groups
        .map((id) => `<button class="shell-btn" data-shell-act="restore" data-shell-scope="${esc(id)}">${t('只恢复 bay:{group}', { group: id })}</button>`)
        .join('')}<button class="shell-btn pri" data-shell-act="restore" data-shell-scope="*">${t('恢复整份文件')}</button></div>
      <div class="shell-warn">${esc(t('整份恢复会覆盖这一版之后块外的所有修改；单组恢复只替换对应的 Bay 管理块，其它内容不动。'))}</div>`
    : `<div class="shell-warn">${esc(
        rev.current
          ? t('这是当前版本；要回到更早的状态，选时间线里的其它版本。')
          : !rev.ok
            ? t('这条是失败尝试，文件已自动恢复到上一版，不能作为恢复目标。')
            : t('这一版没有可恢复的内容。'),
      )}</div>`;
  return `<div class="shell-edit-body">
    <div class="shell-meta">
      <div><span>${t('时间')}</span><b>${esc(formatTs(rev.ts))}</b></div>
      <div><span>${t('触发')}</span><b>${esc(triggerLabel(rev.trigger))}${rev.probeMs ? ` · ${rev.probeMs} ms` : ''}</b></div>
      <div><span>${t('文件')}</span><b class="mono">${esc(rev.file)}</b></div>
      <div><span>${t('可恢复')}</span><b>${groups.length ? groups.map((id) => `bay:${id}`).join(' · ') : '—'}</b></div>
    </div>
    <div class="shell-note">${esc(rev.error || t('版本只在 Bay 写入时产生；块外的手工修改在下次写入前另存一份。'))}</div>
    ${diffHTML(rev.diff)}
    ${actions}
  </div>`;
}

function sourceBody(): string {
  if (sourceMissing) {
    return `<div class="shell-edit-body"><div class="shell-empty">${t('这个文件还不存在；第一次保存时由 Bay 创建。')}</div></div>`;
  }
  if (sourceError) {
    return `<div class="shell-edit-body"><div class="shell-banner error">${I.info}<span class="tx">${esc(sourceError)}</span><span class="sp"></span><button data-shell-act="source">${t('重试')}</button></div></div>`;
  }
  let inBlock = false;
  const lines = sourceText.split('\n').map((line, index) => {
    const trimmed = line.trim();
    if (/^# >>> bay:[a-z]+ >>>$/.test(trimmed)) inBlock = true;
    const isBay = inBlock;
    const isEnd = /^# <<< bay:[a-z]+ <<<$/.test(trimmed);
    if (isEnd) inBlock = false;
    const cls = ['shell-src-line', isBay ? 'bay' : '', trimmed.startsWith('#') ? 'c' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}"><span class="no">${index + 1}</span><span class="tx">${esc(line) || '&nbsp;'}</span></div>`;
  });
  return `<div class="shell-edit-body source"><div class="shell-src">${lines.join('')}</div></div>`;
}

function footHTML(): string {
  const group = currentGroup();
  if (group) {
    const dirtyNow = dirtySet().has(group.id);
    const outsideCount = (group.outside ?? []).length;
    return `<footer class="shell-foot"><span>${t('{n} 条', { n: group.rows.length })}${outsideCount ? ` + ${t('{n} 条块外', { n: outsideCount })}` : ''}</span><span>·</span><span>${group.enabled ? t('启用中，保存时写入') : t('已停用，保存时整块移除')}</span><span class="sp"></span><span class="${dirtyNow ? 'warn' : ''}">${dirtyNow ? t('未保存') : t('与磁盘一致')}</span></footer>`;
  }
  if (level === 'revision') {
    const rev = revisionById(revisionId);
    return `<footer class="shell-foot"><span>${esc(rev?.file ?? '')}</span><span class="sp"></span><span>${rev ? `+${rev.add} −${rev.del}` : ''}</span></footer>`;
  }
  if (level === 'source') {
    return `<footer class="shell-foot"><span>${esc(sourceDisplay)}</span><span class="sp"></span><span>${t('{n} 行 · 只读', { n: sourceText ? sourceText.split('\n').length : 0 })}</span></footer>`;
  }
  if (sel === 'history') {
    return `<footer class="shell-foot"><span>${t('{n} 个版本', { n: history.length })}</span><span>·</span><span>${t('{n} 个基线', { n: history.filter((rev) => rev.pinned).length })}</span><span class="sp"></span><span>${t('恢复前先拍照')}</span></footer>`;
  }
  if (sel === 'order') {
    return `<footer class="shell-foot"><span>${t('只往用户文件里加块')}</span><span class="sp"></span><span>${t('系统文件只读')}</span></footer>`;
  }
  return `<footer class="shell-foot"><span>${t('诊断只读，不改文件')}</span><span class="sp"></span><span>${diag ? t('最近一次检查') : ''}</span></footer>`;
}

function editHTML(): string {
  const body = level === 'source'
    ? sourceBody()
    : level === 'revision'
      ? revisionBody()
      : sel === 'history'
        ? historyBody()
        : sel === 'order'
          ? orderBody()
          : sel === 'diag'
            ? diagBody()
            : groupBody();
  return `<section class="shell-edit">${headHTML()}${bannerHTML()}${body}${footHTML()}</section>`;
}

export function shellPaneHTML(page: Page): string {
  const focused = ws().focused === page.id ? ' focused' : '';
  if (!scan && !loading) void ensureShellLoaded();
  const body = scan
    ? `<div class="shell-body">${navHTML()}${editHTML()}</div>`
    : `<div class="shell-loading">${t('正在读取 Shell 配置…')}</div>`;
  return `<section class="pane shell${narrow ? ' narrow' : ''}${focused}" data-pane="${page.id}">
    <div class="pathbar shell-bar">
      <div class="crumbs shell-crumbs">
        <span class="shell-brand">${I.terminal}<span>Shell</span></span>
        <div class="shell-seg" role="group" aria-label="${esc(t('选择 Shell'))}">
          ${SHELL_IDS.map(
            (id) =>
              `<button data-shell-id="${id}" class="${id === shellId ? 'on' : ''}" aria-pressed="${id === shellId}">${id}</button>`,
          ).join('')}
        </div>
        <span class="shell-file">${esc(currentFileLabel())}</span>
        <span class="shell-state ${dirtySet().size ? 'warn' : busy ? 'busy' : 'ok'}">${busy ? t('正在检查…') : dirtySet().size ? t('有未保存改动') : t('已同步')}</span>
      </div>
      ${paneGripHTML()}
      <span class="ed-tools">${paneChromeHTML(page.id)}<button class="pb-btn" data-pact="more" title="${esc(t('面板菜单'))}">${I.more}</button></span>
    </div>
    ${body}
  </section>`;
}

/* ============================== 保存 / 恢复 ============================== */

async function saveGroup(group: ShellGroup): Promise<void> {
  if (busy || !scan) return;
  if (!dirtySet().has(group.id)) {
    toast(t('这个分组没有待保存的改动'));
    return;
  }
  const blockDirty = blockChanged(group);
  const outRows = outsideDiffRows(group);
  const outAdds = outRows.filter((row) => row.kind === 'add').length;
  const outDels = outRows.filter((row) => row.kind === 'del').length;
  const outside = (group.outside ?? []).map(({ name, value, line }) => ({ name, value, line }));
  const diff: ShellDiffRow[] = [];
  if (blockDirty && group.enabled) diff.push(...blockPreview(group));
  if (blockDirty && !group.enabled) diff.push({ kind: 'del', text: `# bay:${group.id} 整块` });
  if (outRows.length) {
    diff.push({ kind: 'ctx', text: `# ${t('块外条目（按行号改写）')}` });
    diff.push(...outRows);
  }
  const summary = blockDirty
    ? group.enabled
      ? t('重写 bay:{group} 管理块', { group: group.id }) + (outRows.length ? t('，并改写 {n} 行块外条目', { n: outAdds }) : t('，块外内容原样保留。'))
      : t('整块 bay:{group} 会被移除', { group: group.id }) + (outRows.length ? t('，块外条目按下面的 diff 另行改写。') : t('，块外内容原样保留。'))
    : t('只改块外条目，管理块不动。');
  const extra = outRows.length
    ? t('块外行按行号改写；条件块 / 多行函数不会被改动。写入前会拍快照，检查失败自动恢复。')
    : t('写入前会拍快照；语法检查或健康探针失败时自动恢复上一版。');
  const ok = await askShellConfirm({
    title: group.enabled ? t('保存到 {file}？', { file: group.display }) : t('从 {file} 移除这一组？', { file: group.display }),
    summary,
    diff,
    confirmLabel: t('检查并保存'),
    extra,
  });
  if (!ok) return;
  const previous = history.find((rev) => rev.current && rev.file === group.display) ?? null;
  busy = true;
  hooks.shellChanged();
  try {
    const outcome = await ipc.shellApply({
      shell: shellId,
      group: group.id,
      enabled: group.enabled,
      rows: group.rows,
      expectedHash: group.hash ?? '',
      outside,
    });
    dropDirty(group.id);
    mergeScan(outcome.scan);
    history = outcome.history;
    diag = null;
    const touchedOutside = outRows.length > 0;
    const message = touchedOutside
      ? blockDirty && group.enabled
        ? t('已写入 {file} 的 bay:{group} 块，并改写 {n} 行块外条目', { file: group.display, group: group.id, n: outAdds })
        : blockDirty
          ? t('已从 {file} 移除 bay:{group} 块，并改写 {n} 行块外条目', { file: group.display, group: group.id, n: outAdds })
          : t('已改写 {file} 的块外条目 · {n} 行已改', { file: group.display, n: outAdds || outDels })
      : group.enabled
        ? t('已写入 {file} 的 bay:{group} 块 · 块外内容未改动', { file: group.display, group: group.id })
        : t('已从 {file} 移除 bay:{group} 块 · 块外内容未改动', { file: group.display, group: group.id });
    const undoScope = touchedOutside ? '*' : group.id;
    toast(message, previous ? { label: t('撤销'), run: () => void restoreRevision(previous, undoScope) } : undefined);
  } catch (error) {
    const fs = toFsError(error);
    toast(fs.message);
    if (fs.code === 'conflict') {
      // 磁盘在 Bay 之外被改过：重新读一遍，放弃这份基于旧内容的改动。
      dropDirty(group.id);
      await reloadScan().catch(() => {});
      diag = null;
    } else {
      // 语法 / 探针失败时保留编辑内容，方便改完再存；只刷新历史里的失败记录。
      history = await ipc.shellHistory(shellId).catch(() => history);
    }
  } finally {
    busy = false;
    hooks.shellChanged();
  }
}

async function restoreRevision(rev: ShellRevision, scope: string): Promise<void> {
  if (busy || !scan) return;
  const whole = scope === '*';
  const previous = history.find((item) => item.current && item.file === rev.file) ?? null;
  const fileGroups = shellInfo()?.groups.filter((group) => group.display === rev.file) ?? [];
  const dirtyHere = fileGroups.some((group) => dirtySet().has(group.id));
  const ok = await askShellConfirm({
    title: whole ? t('恢复整份 {file}？', { file: rev.file }) : t('恢复 bay:{group} 这一组？', { group: scope }),
    summary: whole
      ? t('整份文件回到 {time} 的版本；这之后的块外修改会被覆盖。', { time: formatTs(rev.ts) })
      : t('只把 bay:{group} 换回 {time} 的内容；块外与其它组不动。', { group: scope, time: formatTs(rev.ts) }),
    diff: rev.diff,
    confirmLabel: t('检查并恢复'),
    danger: whole,
    extra: dirtyHere
      ? t('当前这份文件还有未保存的改动，恢复会丢掉它们。')
      : rev.absent
        ? t('这一版的文件尚不存在；恢复整份会删除当前文件。')
        : t('恢复前会先给当前状态拍照；健康检查失败会自动回到恢复前。'),
  });
  if (!ok) return;
  busy = true;
  hooks.shellChanged();
  try {
    const outcome = await ipc.shellRestore({
      shell: shellId,
      revisionId: rev.id,
      scope,
      group: whole ? '' : scope,
      expectedHash: fileHash(rev.file),
    });
    const affected = whole ? fileGroups.map((group) => group.id) : [scope];
    affected.forEach((id) => dropDirty(id));
    mergeScan(outcome.scan);
    history = outcome.history;
    level = 'main';
    sel = 'history';
    revisionId = '';
    diag = null;
    const message = whole
      ? t('已整份恢复到 {time} 的版本', { time: formatTs(rev.ts) })
      : t('已恢复 bay:{group} 到 {time} 的版本', { group: scope, time: formatTs(rev.ts) });
    toast(message, previous ? { label: t('撤销'), run: () => void restoreRevision(previous, scope) } : undefined);
  } catch (error) {
    const fs = toFsError(error);
    toast(fs.message);
    if (fs.code === 'conflict') {
      await reloadScan().catch(() => {});
      diag = null;
    } else {
      history = await ipc.shellHistory(shellId).catch(() => history);
    }
  } finally {
    busy = false;
    hooks.shellChanged();
  }
}

async function pinRevision(rev: ShellRevision): Promise<void> {
  try {
    await ipc.shellHistoryPin(rev.id, !rev.pinned);
    rev.pinned = !rev.pinned;
    hooks.shellChanged();
  } catch (error) {
    toast(toFsError(error).message);
  }
}

async function refreshAll(): Promise<void> {
  if (dirtySet().size) {
    toast(t('先保存或放弃当前改动再刷新'));
    return;
  }
  try {
    await reloadScan();
    diag = null;
    diagError = '';
    hooks.shellChanged();
    toast(t('已重新读取 Shell 配置'));
  } catch (error) {
    toast(toFsError(error).message);
  }
}

/** 工具栏入口：刷新 / 历史 / 源码。 */
export function shellAction(action: string): void {
  if (action === 'shell-refresh') void refreshAll();
  else if (action === 'shell-history') selectNav('history');
  else if (action === 'shell-source') {
    const group = currentGroup();
    if (group) void openSource(group.file, group.display);
    else toast(t('先选一个分组，再查看它的源码'));
  }
}

/** ⌘S：保存当前分组。 */
export function shellSaveShortcut(): void {
  if (busy) return;
  const group = currentGroup();
  if (!group) {
    toast(t('先选一个分组再保存'));
    return;
  }
  void saveGroup(group);
}

/* ============================== 挂载 ============================== */

function updateDirtyChrome(): void {
  if (!activePaneId) return;
  const root = document.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(activePaneId)}"]`);
  if (!root) return;
  const state = root.querySelector<HTMLElement>('.shell-state');
  if (state) {
    state.textContent = busy ? t('正在检查…') : dirtySet().size ? t('有未保存改动') : t('已同步');
    state.className = `shell-state ${dirtySet().size ? 'warn' : busy ? 'busy' : 'ok'}`;
  }
  const save = root.querySelector<HTMLButtonElement>('[data-shell-act="save"]');
  const group = currentGroup();
  if (save && group) save.disabled = !dirtySet().has(group.id) || busy;
  const banner = root.querySelector<HTMLElement>('.shell-banner');
  if (banner) banner.outerHTML = bannerHTML();
  const foot = root.querySelector<HTMLElement>('.shell-foot');
  if (foot) foot.outerHTML = footHTML();
  if (group) {
    const row = root.querySelector<HTMLElement>(`.shell-nav-row[data-shell-nav="${CSS.escape(group.id)}"]`);
    if (row) {
      const dot = row.querySelector<HTMLElement>('.shell-dirty');
      if (dirtySet().has(group.id) && !dot) {
        const marker = document.createElement('span');
        marker.className = 'shell-dirty';
        row.insertBefore(marker, row.querySelector('.count'));
      } else if (!dirtySet().has(group.id) && dot) {
        dot.remove();
      }
    }
  }
  hooks.shellStatusChanged();
}

export function paintShell(pageId: string): void {
  activePaneId = pageId;
  void ensureShellLoaded();
  const root = document.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(pageId)}"]`);
  if (!root || !scan) return;

  root.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const toggle = target.closest<HTMLElement>('[data-shell-toggle]');
    if (toggle) {
      event.stopPropagation();
      toggleGroup(toggle.dataset.shellToggle ?? '');
      return;
    }
    const nav = target.closest<HTMLElement>('[data-shell-nav]');
    if (nav) {
      selectNav(nav.dataset.shellNav ?? 'diag');
      return;
    }
    const shellTab = target.closest<HTMLElement>('[data-shell-id]');
    if (shellTab) {
      switchShell(shellTab.dataset.shellId ?? 'zsh');
      return;
    }
    const del = target.closest<HTMLElement>('[data-shell-del]');
    if (del) {
      deleteRow(Number(del.dataset.shellDel ?? '-1'));
      return;
    }
    const outDel = target.closest<HTMLElement>('[data-shell-outdel]');
    if (outDel) {
      deleteOutsideRow(Number(outDel.dataset.shellOutdel ?? '-1'));
      return;
    }
    const revRow = target.closest<HTMLElement>('[data-shell-rev]');
    if (revRow) {
      openRevision(revRow.dataset.shellRev ?? '');
      return;
    }
    const act = target.closest<HTMLElement>('[data-shell-act]');
    if (!act) return;
    const action = act.dataset.shellAct ?? '';
    if (action === 'save') {
      const group = currentGroup();
      if (group) void saveGroup(group);
    } else if (action === 'source') {
      const group = currentGroup();
      if (group) void openSource(group.file, group.display);
    } else if (action === 'source-back') {
      level = 'main';
          sourceDisplay = '';
      sourceText = '';
      sourceError = '';
      hooks.shellChanged();
    } else if (action === 'diag-run') {
      void loadDiag(true);
    } else if (action === 'history-refresh') {
      void loadHistory();
    } else if (action === 'rev-back') {
      level = 'main';
      revisionId = '';
      sel = 'history';
      hooks.shellChanged();
    } else if (action === 'pin') {
      const rev = revisionById(revisionId);
      if (rev) void pinRevision(rev);
    } else if (action === 'restore') {
      const rev = revisionById(revisionId);
      if (rev) void restoreRevision(rev, act.dataset.shellScope ?? '*');
    } else if (action === 'add-row') {
      addRow();
    }
  });

  root.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    const group = currentGroup();
    if (!group) return;
    if (input.classList.contains('shell-outin')) {
      const row = (group.outside ?? [])[Number(input.dataset.shellOutrow ?? '-1')];
      if (!row) return;
      if (input.dataset.shellOutfield === 'name') row.name = input.value;
      else row.value = input.value;
      markDirty(group.id);
      updateDirtyChrome();
      return;
    }
    if (!input.classList.contains('shell-in')) return;
    const index = Number(input.dataset.shellRow ?? '-1');
    const field = input.dataset.shellField === 'name' ? 'name' : 'value';
    const row = group.rows[index];
    if (!row) return;
    row[field] = input.value;
    markDirty(group.id);
    updateDirtyChrome();
  });

  root.addEventListener('change', (event) => {
    const select = event.target as HTMLSelectElement;
    if (!select.matches('[data-shell-nav-select]')) return;
    selectNav(select.value);
  });

  root.classList.toggle('narrow', root.clientWidth > 0 && root.clientWidth < 620);
  paneObserver?.disconnect();
  if (typeof ResizeObserver !== 'undefined') {
    paneObserver = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width < 620;
      if (next === narrow) return;
      narrow = next;
      root.classList.toggle('narrow', next);
    });
    paneObserver.observe(root);
  }
}
