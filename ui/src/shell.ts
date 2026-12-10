import { askShellConfirm, toast } from './dialogs';
import { esc } from './format';
import { I } from './icons';
import { t } from './i18n';
import { ipc } from './ipc';
import { showMenu, type MenuEntry } from './menus';
import { paneChromeHTML, paneGripHTML } from './panehead';
import { hooks, toFsError, ws } from './state';
import type {
  Page,
  ShellDiffRow,
  ShellDiag,
  ShellFile,
  ShellInfo,
  ShellMode,
  ShellNavId,
  ShellRevision,
  ShellScan,
} from './types';

/**
 * Shell 工具箱：zsh / bash / fish 启动文件的整文件编辑。
 *
 * 同一份文件有三种看法：编辑是纯文本；预览按 shell 语义渲染成只读的表格与代码块；
 * 实时把同样的渲染结果变成可编辑。渲染只是展示层，底层始终是那一份文本；
 * 保存交给 Rust：哈希比对、语法检查、原子写、健康探针、历史快照都在那边完成。
 */

const SHELL_IDS = ['zsh', 'bash', 'fish'] as const;
const VIEWS: { id: 'diag' | 'order' | 'history'; label: string; icon: string }[] = [
  { id: 'diag', label: '诊断', icon: I.bolt },
  { id: 'order', label: '启动顺序', icon: I.list },
  { id: 'history', label: '历史', icon: I.sortMtime },
];
const PREFERRED_FILE: Record<string, string> = {
  zsh: '~/.zshrc',
  bash: '~/.bashrc',
  fish: '~/.config/fish/config.fish',
};

let scan: ShellScan | null = null;
let loading = false;
let shellId = 'zsh';
let sel: ShellNavId = 'file';
let mode: ShellMode = 'live';
let fileDisplay = '';
let level: 'main' | 'revision' = 'main';
let revisionId = '';
let history: ShellRevision[] = [];
let diag: ShellDiag | null = null;
let diagError = '';
let diagLoading = false;
let busy = false;
let activePaneId = '';
let narrow = false;
let paneObserver: ResizeObserver | null = null;

/** 未保存的文本按 `shell\u0000display` 记；没有条目就表示和磁盘一致。 */
const edits = new Map<string, string>();
const selectedByShell = new Map<string, string>();
const undoStacks = new Map<string, string[]>();
const redoStacks = new Map<string, string[]>();

let focusedLine: number | null = null;
let typingBefore = '';
let typingPushed = false;
let pendingFocus: { line: number; field?: 'name' | 'value' } | null = null;
let focusTimer: number | null = null;

let drag: { start: number; end: number } | null = null;
let dropAt: number | null = null;
let dragPending = false;

/* ============================== 状态与文件 ============================== */

const editKey = (sid: string, display: string): string => `${sid}\u0000${display}`;
const shellInfo = (): ShellInfo | null => scan?.shells.find((item) => item.id === shellId) ?? null;

function selectedFile(): ShellFile | null {
  const info = shellInfo();
  if (!info) return null;
  return info.files.find((file) => file.display === fileDisplay) ?? primaryFile(info);
}

function primaryFile(info: ShellInfo): ShellFile | null {
  return info.files.find((file) => file.display === PREFERRED_FILE[info.id]) ?? info.files[0] ?? null;
}

function textOf(file: ShellFile): string {
  return edits.get(editKey(shellId, file.display)) ?? file.text;
}

function isDirty(file: ShellFile): boolean {
  const edit = edits.get(editKey(shellId, file.display));
  return edit !== undefined && edit !== file.text;
}

function setText(file: ShellFile, text: string): void {
  const key = editKey(shellId, file.display);
  if (text === file.text) edits.delete(key);
  else edits.set(key, text);
}

function dirtyFiles(info: ShellInfo): ShellFile[] {
  return info.files.filter((file) => isDirty(file));
}

export function shellDirty(): boolean {
  if (!scan) return false;
  return scan.shells.some((item) =>
    item.files.some((file) => {
      const edit = edits.get(editKey(item.id, file.display));
      return edit !== undefined && edit !== file.text;
    }),
  );
}

/** 窗口工具栏读这一份：模式、有没有改动、当前能不能插入。 */
export function shellTools(): { mode: ShellMode; dirty: boolean; busy: boolean; canInsert: boolean } {
  const file = selectedFile();
  const canInsert = mode === 'live' && sel === 'file' && level === 'main' && Boolean(file) && !file?.error && !busy;
  return { mode, dirty: Boolean(file && isDirty(file)), busy, canInsert };
}

function revisionById(id: string): ShellRevision | null {
  return history.find((rev) => rev.id === id) ?? null;
}

function fileHash(display: string): string {
  return shellInfo()?.files.find((file) => file.display === display)?.hash ?? '';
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

export function shellStatusLine(): string {
  const info = shellInfo();
  if (!info) return t('正在读取 Shell 配置…');
  const dirty = dirtyFiles(info).length;
  return `${info.label} · ${t('{n} 个启动文件', { n: info.files.length })}${
    dirty ? ` · ${t('{n} 个未保存', { n: dirty })}` : ''
  }`;
}

function problemsCount(): number {
  if (!scan) return 0;
  return scan.problems.length + (diag && !diag.startupOk ? 1 : 0);
}

/* ============================== 加载 ============================== */

function chooseFile(info: ShellInfo): void {
  const remembered = selectedByShell.get(info.id);
  const target =
    remembered && info.files.some((file) => file.display === remembered)
      ? remembered
      : primaryFile(info)?.display ?? '';
  fileDisplay = target || info.files[0]?.display || '';
}

function mergeScan(next: ShellScan): void {
  scan = next;
  for (const [key, text] of [...edits]) {
    const split = key.indexOf('\u0000');
    const sid = key.slice(0, split);
    const display = key.slice(split + 1);
    const file = next.shells.find((item) => item.id === sid)?.files.find((item) => item.display === display);
    if (!file || file.text === text) edits.delete(key);
  }
}

export function ensureShellLoaded(force = false): Promise<void> {
  if (loading) return Promise.resolve();
  if (scan && !force) {
    const info = shellInfo();
    if (info && !fileDisplay) chooseFile(info);
    return Promise.resolve();
  }
  loading = true;
  return ipc
    .shellScan()
    .then(async (next) => {
      mergeScan(next);
      if (!next.shells.some((item) => item.id === shellId)) {
        shellId = next.defaultShell || next.shells[0]?.id || 'zsh';
      }
      const info = shellInfo();
      if (info) chooseFile(info);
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

async function reloadScan(): Promise<void> {
  mergeScan(await ipc.shellScan());
  const info = shellInfo();
  if (info) chooseFile(info);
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
  clearDrag();
  if (fileDisplay) selectedByShell.set(shellId, fileDisplay);
  shellId = id;
  sel = 'file';
  level = 'main';
  revisionId = '';
  diag = null;
  diagError = '';
  diagLoading = false;
  history = [];
  const info = shellInfo();
  if (info) chooseFile(info);
  hooks.shellChanged();
  void loadHistory();
}

function selectFile(display: string): void {
  clearDrag();
  fileDisplay = display;
  selectedByShell.set(shellId, display);
  sel = 'file';
  level = 'main';
  revisionId = '';
  hooks.shellChanged();
}

function selectView(view: 'diag' | 'order' | 'history'): void {
  clearDrag();
  sel = view;
  level = 'main';
  revisionId = '';
  hooks.shellChanged();
}

function setMode(next: ShellMode): void {
  if (mode === next) return;
  clearDrag();
  mode = next;
  pendingFocus = null;
  hooks.shellChanged();
}

function openRevision(id: string): void {
  revisionId = id;
  level = 'revision';
  hooks.shellChanged();
}

/* ============================== 解析 ============================== */

type Quote = 'single' | 'double' | 'bare' | 'auto';
type RowType = 'blank' | 'comment' | 'code' | 'alias' | 'env' | 'path' | 'func';

type Row = {
  type: RowType;
  indent?: string;
  name?: string;
  value?: string;
  q?: Quote;
  plain?: boolean;
  draft?: boolean;
  /** fish 行头原本的旗标；回写时照抄，别把 set -x 改成 set -gx、把 -Ux 改成 -gx。 */
  flags?: string;
  /** fish 的别名行原本用哪条命令写的：alias 与 abbr 语义不同，回写时不能互换。 */
  aliasForm?: 'alias' | 'abbr';
};

type Block =
  | { kind: 'blank'; start: number; end: number }
  | { kind: 'comment'; start: number; end: number; rows: number[] }
  | {
      kind: 'list';
      type: 'alias' | 'env' | 'path';
      start: number;
      end: number;
      rows: { line: number; row: Row; desc?: number }[];
    }
  | { kind: 'code' | 'func'; start: number; end: number; name?: string };

const entryTypes = new Set<RowType>(['alias', 'env', 'path']);

function quoteKind(raw: string): Quote {
  const text = raw.trim();
  if (text.startsWith("'")) return 'single';
  if (text.startsWith('"')) return 'double';
  return 'bare';
}

function unquoteValue(raw: string, sid: string): string {
  const text = raw.trim();
  if (
    text.length >= 2 &&
    ((text[0] === "'" && text[text.length - 1] === "'") || (text[0] === '"' && text[text.length - 1] === '"'))
  ) {
    const inner = text.slice(1, -1);
    if (text[0] === '"') return inner;
    return sid === 'fish' ? inner.replace(/\\'/g, "'").replace(/\\\\/g, '\\') : inner.replace(/'\\''/g, "'");
  }
  return text;
}

function quoteValue(sid: string, q: Quote, value: string): string {
  if (q === 'double') return `"${value}"`;
  if (q === 'single') {
    return sid === 'fish'
      ? `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
      : `'${value.replace(/'/g, "'\\''")}'`;
  }
  if (q === 'auto') {
    if (value.includes('$')) return `"${value}"`;
    if (value.includes(' ')) return quoteValue(sid, 'single', value);
  }
  return value;
}

function parsePathValue(raw: string): { value: string; q: Quote } | null {
  const text = raw.trim();
  const q = quoteKind(text);
  const inner = q === 'bare' ? text : text.slice(1, -1);
  if (!inner.endsWith(':$PATH')) return null;
  const value = inner.slice(0, -':$PATH'.length);
  return value ? { value, q } : null;
}

/** fish 的 set 是否带“导出”旗标：短旗标簇里的 x（-x / -gx / -Ux）或 --export。 */
function fishExported(flags: string): boolean {
  return flags
    .trim()
    .split(/\s+/)
    .some((flag) => flag === '--export' || (!flag.startsWith('--') && flag.startsWith('-') && flag.slice(1).includes('x')));
}

export function parseRow(sid: string, line: string): Row {
  const text = line.trim();
  if (text === '') return { type: 'blank' };
  if (text.startsWith('#')) return { type: 'comment' };
  let match: RegExpMatchArray | null;
  if (sid === 'fish') {
    // abbr 的 `--` 只是可选分隔符：`abbr -a gs git status` 与 `abbr -a gs -- git status` 等价。
    match = line.match(/^(\s*)abbr\s+(?:-a|--add)\s+([^\s]+)(?:\s+--(?:\s+(.*))?|\s+(.*))?$/);
    if (match) {
      const raw = match[3] ?? match[4] ?? '';
      return { type: 'alias', indent: match[1], name: match[2], value: unquoteValue(raw, sid), q: quoteKind(raw), aliasForm: 'abbr' };
    }
    // fish 内置 alias：`alias ll "ls -l"` 与 `alias ll='ls -l'` 都合法。
    match = line.match(/^(\s*)alias\s+([^\s=]+)(?:=(.*)|\s+(.*))?$/);
    if (match) {
      const raw = match[3] ?? match[4] ?? '';
      return { type: 'alias', indent: match[1], name: match[2], value: unquoteValue(raw, sid), q: quoteKind(raw), aliasForm: 'alias' };
    }
    // 顶层 `set -x` 就是全局导出；`-gx` / `-Ux` / `--export` 同理，旗标原样留着。
    match = line.match(/^(\s*)set\s+((?:--?[^\s]+\s+)+)([A-Za-z_][A-Za-z0-9_]*)(?:\s+(.*))?$/);
    if (match && fishExported(match[2])) {
      const raw = match[4] ?? '';
      return { type: 'env', indent: match[1], name: match[3], value: unquoteValue(raw, sid), q: quoteKind(raw), flags: match[2].trim() };
    }
    // fish_add_path 的 -g/-U/-a/-p 是旗标，不是路径的一部分。
    match = line.match(/^(\s*)fish_add_path\s+((?:--?[^\s]+\s+)*)(.+)$/);
    if (match) {
      return { type: 'path', indent: match[1], value: unquoteValue(match[3], sid), q: quoteKind(match[3]), flags: match[2].trim() || undefined };
    }
    if (/^\s*abbr\s+-a\s*$/.test(line)) return { type: 'alias', indent: '', name: '', value: '', q: 'auto', draft: true };
    if (/^\s*set\s+-gx\s*$/.test(line)) return { type: 'env', indent: '', name: '', value: '', q: 'auto', draft: true };
    if (/^\s*fish_add_path\s*$/.test(line)) return { type: 'path', indent: '', value: '', q: 'auto', draft: true };
  } else {
    match = line.match(/^(\s*)alias\s+([^\s=]+)=(.*)$/);
    if (match) return { type: 'alias', indent: match[1], name: match[2], value: unquoteValue(match[3], sid), q: quoteKind(match[3]) };
    match = line.match(/^(\s*)export\s+PATH=(.*)$/);
    if (match) {
      const parsed = parsePathValue(match[2]);
      if (parsed) return { type: 'path', indent: match[1], value: parsed.value, q: parsed.q };
      if (!match[2].trim()) return { type: 'path', indent: match[1], value: '', q: 'auto', draft: true };
    }
    match = line.match(/^(\s*)export\s+([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (match) return { type: 'env', indent: match[1], name: match[2], value: unquoteValue(match[3], sid), q: quoteKind(match[3]) };
    match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (match) return { type: 'env', indent: '', name: match[1], value: unquoteValue(match[2], sid), q: quoteKind(match[2]), plain: true };
    match = line.match(/^(\s*)([A-Za-z0-9_.-]+)\s*\(\)\s*\{(.*)\}\s*$/);
    if (match) return { type: 'func', indent: match[1], name: match[2], value: match[3].trim() };
    if (/^\s*alias\s*$/.test(line)) return { type: 'alias', indent: '', name: '', value: '', q: 'auto', draft: true };
    if (/^\s*export\s*$/.test(line)) return { type: 'env', indent: '', name: '', value: '', q: 'auto', draft: true };
    if (/^\s*\(\)\s*\{\s*\}\s*$/.test(line)) return { type: 'func', indent: '', name: '', value: '', draft: true };
  }
  return { type: 'code' };
}

function draftMarker(sid: string, kind: 'alias' | 'env' | 'path' | 'func'): string {
  if (sid === 'fish') {
    if (kind === 'alias') return 'abbr -a ';
    if (kind === 'env') return 'set -gx ';
    if (kind === 'path') return 'fish_add_path ';
    return 'function ';
  }
  if (kind === 'alias') return 'alias ';
  if (kind === 'env') return 'export ';
  if (kind === 'path') return 'export PATH=';
  return '() {  }';
}

export function serializeRow(sid: string, row: Row): string {
  const indent = row.indent ?? '';
  const q = row.q ?? 'auto';
  if (row.draft && !row.name && !row.value) {
    return indent + draftMarker(sid, row.type as 'alias' | 'env' | 'path' | 'func').trimEnd();
  }
  if (row.type === 'alias') {
    const name = row.name ?? '';
    const value = row.value ?? '';
    if (!name) return indent + draftMarker(sid, 'alias');
    if (sid === 'fish' && row.aliasForm === 'alias') {
      return `${indent}alias ${name}${value ? ` ${quoteValue(sid, q === 'bare' ? 'auto' : q, value)}` : ''}`;
    }
    if (!value) return indent + (sid === 'fish' ? `abbr -a ${name} -- ` : `alias ${name}=`);
    return sid === 'fish'
      ? `${indent}abbr -a ${name} -- ${quoteValue(sid, q === 'bare' ? 'auto' : q, value)}`
      : `${indent}alias ${name}=${quoteValue(sid, q, value)}`;
  }
  if (row.type === 'env') {
    const name = row.name ?? '';
    const value = row.value ?? '';
    if (!name) return indent + draftMarker(sid, 'env');
    return sid === 'fish'
      ? `${indent}set ${row.flags ?? '-gx'} ${name} ${quoteValue(sid, q, value)}`
      : `${indent}${row.plain ? '' : 'export '}${name}=${quoteValue(sid, q, value)}`;
  }
  if (row.type === 'path') {
    const value = row.value ?? '';
    const flags = row.flags ? `${row.flags} ` : '';
    return sid === 'fish'
      ? `${indent}${value ? `fish_add_path ${flags}${quoteValue(sid, q, value)}` : 'fish_add_path '}`
      : `${indent}${value ? `export PATH=${quoteValue(sid, q, value)}:$PATH` : 'export PATH='}`;
  }
  if (row.type === 'func') {
    const name = row.name ?? '';
    const value = row.value ?? '';
    if (!name) return indent + (sid === 'fish' ? 'function ' : '() {  }');
    return `${indent}${name}() { ${value} }`;
  }
  return indent;
}

function itemName(line: string): string {
  let match = line.match(/^\s*alias\s+([^\s=]+)(?:=|(?:\s|$))/);
  if (match) return `alias:${match[1]}`;
  match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=/);
  if (match) return `env:${match[1]}`;
  match = line.match(/^\s*set\s+(?:--?[^\s]+\s+)+([A-Za-z_][A-Za-z0-9_]*)/);
  if (match) return `env:${match[1]}`;
  match = line.match(/^\s*fish_add_path\s+(?:--?[^\s]+\s+)*(.+)$/);
  if (match) return `path:${match[1].trim()}`;
  match = line.match(/^\s*([A-Za-z0-9_.-]+)\s*\(\)\s*\{/);
  if (match) return `func:${match[1]}`;
  match = line.match(/^\s*(?:abbr\s+(?:-a|--add)\s+|function\s+)([A-Za-z0-9_.-]+)/);
  if (match) return `fish:${match[1]}`;
  return '';
}

function annotationFor(file: ShellFile, line: string, lines: string[]): string {
  const text = line.trim();
  if (!text || text.startsWith('#')) return '';
  if (/^alias\s+ls=/.test(text) && file.display.endsWith('.zshrc')) return t('被框架覆盖');
  if (/^export\s+PATH="\/usr\/local\/bin:\$PATH"/.test(text)) return t('重复路径');
  if (/^export\s+[A-Za-z_]*(TOKEN|SECRET|PASSWORD|API_KEY)[A-Za-z_]*=/.test(text)) return t('明文密钥');
  const name = itemName(line);
  return name && lines.filter((item) => itemName(item) === name).length > 1 ? t('重复定义') : '';
}

function braceDelta(line: string): number {
  let delta = 0;
  for (const ch of line) {
    if (ch === '{') delta += 1;
    else if (ch === '}') delta -= 1;
  }
  return delta;
}

function readFunction(sid: string, lines: string[], index: number): { name: string; end: number } | null {
  const text = (lines[index] ?? '').trim();
  if (!text || text.startsWith('#')) return null;
  if (sid === 'fish') {
    const match = text.match(/^function\s+([A-Za-z0-9_.:+-]+)/);
    if (!match) return null;
    let depth = 1;
    for (let i = index + 1; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (/^(function|if|for|while|switch|begin)\b/.test(line)) depth += 1;
      if (line === 'end') {
        depth -= 1;
        if (depth === 0) return { name: match[1], end: i };
      }
    }
    return { name: match[1], end: lines.length - 1 };
  }
  const match =
    text.match(/^function\s+([A-Za-z0-9_.:+-]+)\s*(?:\(\))?\s*\{/) ??
    text.match(/^([A-Za-z0-9_.:+-]+)\s*\(\)\s*\{/);
  if (!match) return null;
  let depth = 0;
  for (let i = index; i < lines.length; i += 1) {
    depth += braceDelta(lines[i]);
    if (depth <= 0) return { name: match[1], end: i };
  }
  return { name: match[1], end: lines.length - 1 };
}

function compoundEnd(sid: string, lines: string[], index: number): number | null {
  const text = (lines[index] ?? '').trim();
  if (sid === 'fish') {
    // fish 的复合语句一律用 end 收尾：if / for / while / begin / switch，函数体也是 end。
    if (!/^(if|for|while|begin|switch)\b/.test(text)) return null;
    let depth = 1;
    for (let i = index + 1; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (/^(if|for|while|begin|switch|function)\b/.test(line)) depth += 1;
      if (/^end\b/.test(line)) {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return lines.length - 1;
  }
  const match = text.match(/^(if|for|while|until|case|select)\b/);
  if (!match) return null;
  const close = match[1] === 'case' ? 'esac' : match[1] === 'if' ? 'fi' : 'done';
  let depth = 1;
  for (let i = index + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (new RegExp(`^${match[1]}\\b`).test(line)) depth += 1;
    if (line === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return lines.length - 1;
}

/** 连续注释成组：中间夹的空行不渲染，但行号仍按原文；遇到非注释 / 非空行就结束。 */
function commentRun(sid: string, lines: string[], start: number): { rows: number[]; end: number } {
  const rows: number[] = [];
  let end = start;
  let index = start;
  while (index < lines.length) {
    const type = parseRow(sid, lines[index]).type;
    if (type === 'comment') {
      rows.push(index);
      end = index;
      index += 1;
      continue;
    }
    if (type === 'blank') {
      let next = index;
      while (next < lines.length && parseRow(sid, lines[next]).type === 'blank') next += 1;
      if (next < lines.length && parseRow(sid, lines[next]).type === 'comment') {
        index = next;
        continue;
      }
    }
    break;
  }
  return { rows, end };
}

/** 条目分组允许跨过「单行注释 + 同类型条目」，注释记成下一条目的说明。 */
function parseEntryList(
  sid: string,
  lines: string[],
  start: number,
  type: 'alias' | 'env' | 'path',
  desc?: number,
): { rows: { line: number; row: Row; desc?: number }[]; end: number } {
  const rows: { line: number; row: Row; desc?: number }[] = [];
  let pending = desc;
  let index = start;
  while (index < lines.length) {
    const row = parseRow(sid, lines[index]);
    if (row.type === type) {
      rows.push({ line: index, row, desc: pending });
      pending = undefined;
      index += 1;
      continue;
    }
    if (row.type === 'comment' && parseRow(sid, lines[index + 1] ?? '').type === type) {
      pending = index;
      index += 1;
      continue;
    }
    break;
  }
  return { rows, end: index - 1 };
}

function parseBlocks(sid: string, lines: string[]): Block[] {
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const row = parseRow(sid, lines[index]);
    if (row.type === 'func') {
      blocks.push({ kind: 'func', name: row.name, start: index, end: index });
      index += 1;
      continue;
    }
    const fn = readFunction(sid, lines, index);
    if (fn) {
      blocks.push({ kind: 'func', name: fn.name, start: index, end: fn.end });
      index = fn.end + 1;
      continue;
    }
    const compound = compoundEnd(sid, lines, index);
    if (compound !== null) {
      blocks.push({ kind: 'code', start: index, end: compound });
      index = compound + 1;
      continue;
    }
    if (entryTypes.has(row.type)) {
      const type = row.type as 'alias' | 'env' | 'path';
      const list = parseEntryList(sid, lines, index, type);
      blocks.push({ kind: 'list', type, start: index, end: list.end, rows: list.rows });
      index = list.end + 1;
      continue;
    }
    if (row.type === 'comment') {
      const run = commentRun(sid, lines, index);
      const next = parseRow(sid, lines[run.end + 1] ?? '');
      if (run.rows.length === 1 && entryTypes.has(next.type)) {
        const type = next.type as 'alias' | 'env' | 'path';
        const list = parseEntryList(sid, lines, run.end + 1, type, run.rows[0]);
        blocks.push({ kind: 'list', type, start: index, end: list.end, rows: list.rows });
        index = list.end + 1;
        continue;
      }
      blocks.push({ kind: 'comment', start: index, end: run.end, rows: run.rows });
      index = run.end + 1;
      continue;
    }
    if (row.type === 'blank') {
      blocks.push({ kind: 'blank', start: index, end: index });
      index += 1;
      continue;
    }
    const start = index;
    while (index < lines.length) {
      const current = parseRow(sid, lines[index]);
      if (current.type !== 'code') break;
      if (readFunction(sid, lines, index)) break;
      const nested = compoundEnd(sid, lines, index);
      if (nested !== null) {
        index = nested + 1;
        continue;
      }
      index += 1;
    }
    if (index === start) index += 1;
    blocks.push({ kind: 'code', start, end: index - 1 });
  }
  return blocks;
}

/* ============================== 渲染 ============================== */

function modeLabel(): string {
  return mode === 'edit' ? t('纯文本') : mode === 'preview' ? t('预览') : t('实时');
}

function phaseLabel(phase: string): string {
  if (phase === 'all') return t('所有 shell');
  if (phase === 'login') return t('登录 shell');
  if (phase === 'interactive') return t('交互 shell');
  if (phase === 'fallback') return t('登录兜底');
  if (phase === 'snippet') return t('conf.d 片段');
  return phase;
}

function identifiableCount(file: ShellFile): number {
  return textOf(file)
    .split('\n')
    .filter((line) => {
      const type = parseRow(shellId, line).type;
      return entryTypes.has(type) || type === 'func';
    }).length;
}

function currentFileLabel(): string {
  if (level === 'revision') return revisionById(revisionId)?.file ?? '';
  if (sel === 'file') return selectedFile()?.display ?? '';
  const view = VIEWS.find((item) => item.id === sel);
  return `${shellId} · ${view?.label ?? ''}`;
}

function navListHTML(): string {
  const info = shellInfo();
  if (!info) return '';
  const rows: string[] = [];
  for (const view of VIEWS) {
    const active = sel === view.id && level === 'main';
    const badge = view.id === 'diag' && problemsCount() ? `<span class="shell-badge">${problemsCount()}</span>` : '';
    const count = view.id === 'history' ? `<span class="count">${history.length}</span>` : '';
    rows.push(`<div class="shell-nav-row${active ? ' sel' : ''}" data-shell-view="${view.id}">
      <span class="shell-nav-ic">${view.icon}</span><span class="nm">${t(view.label)}</span>${badge}${count}
    </div>`);
  }
  rows.push(`<div class="shell-nav-sec"><span>${t('文件 · 按加载顺序')}</span><span class="sp"></span><span class="hint">${info.files.length}</span></div>`);
  for (const file of info.files) {
    const active = sel === 'file' && fileDisplay === file.display && level === 'main';
    rows.push(`<div class="shell-nav-row${active ? ' sel' : ''}" data-shell-file="${esc(file.display)}">
      <span class="shell-nav-ic">${I.folder}</span>
      <span class="nm">${esc(file.display.replace('~/', ''))}</span>
      ${isDirty(file) ? '<span class="shell-dirty"></span>' : ''}
      <span class="count">${identifiableCount(file)}</span>
    </div>`);
  }
  return rows.join('');
}

function navHTML(): string {
  return `<aside class="shell-nav">
    <div class="shell-nav-head"><span>${t('文件与视图')}</span></div>
    <div class="shell-nav-list">${navListHTML()}</div>
    <div class="shell-nav-foot">${t('编辑是纯文本，预览只读，实时可直接改。拖动左侧手柄换位置，右键插入。')}</div>
  </aside>`;
}

function navSelectHTML(): string {
  const info = shellInfo();
  if (!info) return '';
  const options = [
    ...VIEWS.map(
      (view) =>
        `<option value="view:${view.id}"${sel === view.id && level === 'main' ? ' selected' : ''}>${t(view.label)}</option>`,
    ),
    ...info.files.map(
      (file) =>
        `<option value="file:${esc(file.display)}"${sel === 'file' && fileDisplay === file.display && level === 'main' ? ' selected' : ''}>${esc(file.display)}</option>`,
    ),
  ];
  return `<select class="shell-select" data-shell-nav-select aria-label="${esc(t('文件与视图'))}">${options.join('')}</select>`;
}

function headHTML(): string {
  const select = navSelectHTML();
  if (level === 'revision') {
    const rev = revisionById(revisionId);
    if (!rev) return '';
    return `<header class="shell-edit-head">
      ${select}
      <button class="shell-icon" data-shell-act="rev-back" title="${esc(t('返回历史'))}" aria-label="${esc(t('返回历史'))}">${I.chevL}</button>
      <span class="shell-edit-name">${esc(t('{time} 的版本', { time: formatTs(rev.ts) }))}</span>
      <span class="shell-chip mono">${esc(rev.file)}</span>
      <span class="shell-chip ${rev.trigger === 'failed' ? 'warn' : ''}">${esc(triggerLabel(rev.trigger))}</span>
      ${rev.current ? `<span class="shell-chip ok">${t('当前')}</span>` : ''}
      <span class="sp"></span>
      ${rev.trigger === 'failed' ? '' : `<button class="shell-icon" data-shell-act="pin" title="${esc(rev.pinned ? t('取消基线') : t('标为基线'))}" aria-label="${esc(rev.pinned ? t('取消基线') : t('标为基线'))}">${rev.pinned ? I.pinOff : I.pin}</button>`}
    </header>`;
  }
  if (sel === 'file') {
    const file = selectedFile();
    if (!file) return '';
    return `<header class="shell-edit-head">
      ${select}
      <span class="shell-dot"></span>
      <span class="shell-edit-name">${esc(file.display.split('/').pop() ?? file.display)}</span>
      <span class="shell-chip mono">${esc(file.display)}</span>
      <span class="shell-chip">${esc(phaseLabel(file.phase))}</span>
      <span class="shell-chip">${esc(modeLabel())}</span>
      ${file.exists ? '' : `<span class="shell-chip warn">${t('尚未创建')}</span>`}
      <span class="sp"></span>
    </header>`;
  }
  const view = VIEWS.find((item) => item.id === sel);
  const chip =
    sel === 'diag'
      ? `<span class="shell-chip mono">${shellId}</span><span class="shell-chip ${diag ? (diag.startupOk ? 'ok' : 'warn') : ''}">${diag ? (diag.startupOk ? t('检查通过') : t('检查发现问题')) : t('尚未检查')}</span>`
      : sel === 'history'
        ? `<span class="shell-chip mono">${shellId}</span><span class="shell-chip">${t('{n} 个版本', { n: history.length })}</span>`
        : `<span class="shell-chip mono">${shellId}</span>`;
  const action =
    sel === 'diag'
      ? `<button class="shell-icon" data-shell-act="diag-run" title="${esc(diag ? t('重新检查') : t('开始检查'))}" aria-label="${esc(diag ? t('重新检查') : t('开始检查'))}"${diagLoading ? ' disabled' : ''}>${I.rotate}</button>`
      : sel === 'history'
        ? `<button class="shell-icon" data-shell-act="history-refresh" title="${esc(t('刷新历史'))}" aria-label="${esc(t('刷新历史'))}">${I.rotate}</button>`
        : '';
  return `<header class="shell-edit-head">
    ${select}
    <span class="shell-edit-name">${esc(view ? t(view.label) : '')}</span>
    ${chip}
    <span class="sp"></span>
    ${action}
  </header>`;
}

function bannerHTML(): string {
  const file = selectedFile();
  if (level === 'revision') {
    const rev = revisionById(revisionId);
    if (rev?.trigger === 'failed') {
      return `<div class="shell-banner error">${I.info}<span class="tx">${t('自动回滚记录：探针失败后已恢复上一版，文件当前是安全的。')}</span></div>`;
    }
    return `<div class="shell-banner info">${I.lock}<span class="tx">${t('历史只读；恢复前会先给当前状态拍照，恢复本身也能撤销。')}</span></div>`;
  }
  if (sel === 'file') {
    if (file?.error) {
      return `<div class="shell-banner error">${I.info}<span class="tx">${esc(file.error)}</span></div>`;
    }
    if (file && isDirty(file)) {
      return `<div class="shell-banner warn">${I.pencil}<span class="tx">${t('有改动尚未写入；保存只替换改动过的行，其它行原样保留。')}</span><span class="sp"></span><span class="meta">${t('未保存')}</span></div>`;
    }
    const hint =
      mode === 'edit'
        ? t('纯文件编辑：与磁盘文本完全一致，不解析、不美化')
        : mode === 'preview'
          ? t('只读预览：别名与变量按两列表格渲染，函数与脚本按代码块渲染')
          : t('实时：点名称或值直接改，回车加一条；拖动左侧手柄换位置，右键插入新条目');
    return `<div class="shell-banner info">${I.info}<span class="tx">${esc(hint)}</span><span class="sp"></span><span class="meta">${file?.exists ? esc(modeLabel()) : t('尚未创建')}</span></div>`;
  }
  if (sel === 'history') {
    return `<div class="shell-banner info">${I.sortMtime}<span class="tx">${t('每次保存、外部修改、恢复前都留一份；恢复整份文件，先给当前状态拍照。')}</span><span class="sp"></span><span class="meta">${t('每文件最近 50 份 + 基线')}</span></div>`;
  }
  if (sel === 'order') {
    return `<div class="shell-banner info">${I.info}<span class="tx">${t('按 shell 自身规则列出；登录 / 交互 / 所有 shell 的差别都在阶段标签里。')}</span><span class="sp"></span><span class="meta">${t('只读')}</span></div>`;
  }
  return `<div class="shell-banner info">${I.info}<span class="tx">${t('只读检查，不会修改任何文件。检查会启动一次你的 shell。')}</span><span class="sp"></span><span class="meta">${t('显式触发')}</span></div>`;
}

function footHTML(): string {
  const file = selectedFile();
  if (level === 'revision') {
    const rev = revisionById(revisionId);
    return `<footer class="shell-foot"><span>${esc(rev?.file ?? '')}</span><span class="sp"></span><span>${rev ? `+${rev.add} −${rev.del}` : ''}</span></footer>`;
  }
  if (sel === 'file' && file) {
    const lines = textOf(file).split('\n').length;
    return `<footer class="shell-foot"><span>${t('{n} 行', { n: lines })} · ${t('{n} 条可识别', { n: identifiableCount(file) })}</span><span>·</span><span>${esc(phaseLabel(file.phase))}</span><span class="sp"></span><span class="${isDirty(file) ? 'warn' : ''}">${esc(modeLabel())} · ${isDirty(file) ? t('未保存') : t('与磁盘一致')}</span></footer>`;
  }
  if (sel === 'history') {
    return `<footer class="shell-foot"><span>${t('{n} 个版本', { n: history.length })}</span><span>·</span><span>${t('{n} 个基线', { n: history.filter((rev) => rev.pinned).length })}</span><span class="sp"></span><span>${t('恢复前先拍照')}</span></footer>`;
  }
  if (sel === 'order') {
    return `<footer class="shell-foot"><span>${t('只读')}</span><span class="sp"></span><span>${t('系统文件只读')}</span></footer>`;
  }
  return `<footer class="shell-foot"><span>${t('诊断只读，不改文件')}</span><span class="sp"></span><span>${diag ? t('最近一次检查') : ''}</span></footer>`;
}

function rowNo(index: number, readonly: boolean): string {
  return readonly ? '' : `<span class="sd-no">${index + 1}</span>`;
}

function grip(start: number, end: number, readonly: boolean, block = false): string {
  if (readonly) return '';
  return `<span class="${block ? 'sd-grip block' : 'sd-grip'}" draggable="true" data-drag-start="${start}" data-drag-end="${end}" title="${esc(t('拖动换位置'))}">${I.more}</span>`;
}

function entryRowHTML(file: ShellFile, line: string, index: number, row: Row, lines: string[], readonly: boolean): string {
  const anno = readonly ? '' : annotationFor(file, line, lines);
  const edit = readonly ? '' : ' contenteditable="true"';
  const del = readonly
    ? ''
    : `<button class="sd-del" data-shell-del="${index}" title="${esc(t('删除这一行'))}" aria-label="${esc(t('删除这一行'))}">×</button>`;
  if (row.type === 'path') {
    return `<div class="sd-row" data-line="${index}">${grip(index, index, readonly)}${rowNo(index, readonly)}<span class="sd-fields"><span class="sd-name label">${t('路径')}</span><span class="sd-value"${edit} data-field="value" data-ph="${esc(t('路径'))}">${esc(row.value ?? '')}</span></span><span class="sd-anno">${esc(anno)}</span>${del}</div>`;
  }
  const namePlaceholder = row.type === 'env' ? t('变量名') : t('别名');
  const valuePlaceholder = row.type === 'env' ? t('值') : t('命令');
  return `<div class="sd-row" data-line="${index}">${grip(index, index, readonly)}${rowNo(index, readonly)}<span class="sd-fields">
    <span class="sd-name"${edit} data-field="name" data-ph="${esc(namePlaceholder)}">${esc(row.name ?? '')}</span>
    <span class="sd-value"${edit} data-field="value" data-ph="${esc(valuePlaceholder)}">${esc(row.value ?? '')}</span>
  </span><span class="sd-anno">${esc(anno)}</span>${del}</div>`;
}

function textRowHTML(
  file: ShellFile,
  index: number,
  line: string,
  kind: 'comment' | 'comment desc',
  lines: string[],
  readonly: boolean,
): string {
  const anno = readonly ? '' : annotationFor(file, line, lines);
  const edit = readonly ? '' : ' contenteditable="true" data-raw="1"';
  const del = readonly
    ? ''
    : `<button class="sd-del" data-shell-del="${index}" title="${esc(t('删除这一行'))}" aria-label="${esc(t('删除这一行'))}">×</button>`;
  return `<div class="sd-row ${kind}" data-line="${index}">${grip(index, index, readonly)}${rowNo(index, readonly)}<span class="sd-text"${edit}>${esc(line)}</span><span class="sd-anno">${esc(anno)}</span>${del}</div>`;
}

function listBlockHTML(file: ShellFile, block: Extract<Block, { kind: 'list' }>, lines: string[], readonly: boolean): string {
  const titles = { alias: t('别名'), env: t('变量'), path: 'PATH' };
  const rows = block.rows
    .map(({ line, row, desc }) => {
      const note = desc === undefined ? '' : textRowHTML(file, desc, lines[desc], 'comment desc', lines, readonly);
      return note + entryRowHTML(file, lines[line], line, row, lines, readonly);
    })
    .join('');
  return `<div class="sd-block list" data-block-type="${block.type}" data-block-start="${block.start}" data-block-end="${block.end}">
    <div class="sd-head"><span class="sd-kind">${titles[block.type]}</span><span class="sd-count">${t('{n} 项', { n: block.rows.length })}</span><span class="sp"></span><span class="sd-hint">${readonly ? '' : t('回车加一条 · 右键插入')}</span></div>
    <div class="sd-body">${rows}</div>
  </div>`;
}

/** 多行备注合成一块：不加组头，只给一层淡底与细边；单行仍按普通行渲染。 */
function commentBlockHTML(file: ShellFile, block: Extract<Block, { kind: 'comment' }>, lines: string[], readonly: boolean): string {
  const rows = block.rows
    .map((line) => textRowHTML(file, line, lines[line], 'comment', lines, readonly))
    .join('');
  return `<div class="sd-comment-group" data-block-start="${block.start}" data-block-end="${block.end}">${rows}</div>`;
}

function codeBlockHTML(block: Extract<Block, { kind: 'code' | 'func' }>, lines: string[], readonly: boolean): string {
  const code = lines.slice(block.start, block.end + 1).join('\n');
  const isFunc = block.kind === 'func';
  const body = code
    .split('\n')
    .map((line) => (line.trim().startsWith('#') ? `<span class="c">${esc(line)}</span>` : esc(line) || ' '))
    .join('\n');
  const controls = readonly
    ? ''
    : `<button class="sd-code-btn" data-shell-code-edit="${block.start}" title="${esc(t('编辑代码块'))}" aria-label="${esc(t('编辑代码块'))}">${I.pencil}</button><button class="sd-code-btn del" data-shell-code-del="${block.start}" data-shell-code-end="${block.end}" title="${esc(t('删除代码块'))}" aria-label="${esc(t('删除代码块'))}">×</button>`;
  return `<div class="sd-block code" data-block-start="${block.start}" data-block-end="${block.end}">
    <div class="sd-head">${grip(block.start, block.end, readonly, true)}<span class="sd-kind">${isFunc ? t('函数') : t('脚本')}</span>${block.name ? `<span class="sd-fname">${esc(block.name)}</span>` : ''}<span class="sp"></span><span class="sd-range">${t('第 {start}–{end} 行', { start: block.start + 1, end: block.end + 1 })}</span>${controls}</div>
    <pre class="sd-pre"${readonly ? '' : ` title="${esc(t('点一下直接编辑'))}"`}>${body}</pre>
  </div>`;
}

function blankRowHTML(index: number): string {
  return `<div class="sd-row blank" data-line="${index}"><span class="sd-text blank" contenteditable="true" data-raw="1"></span></div>`;
}

function blockHTML(file: ShellFile, block: Block, lines: string[], readonly: boolean): string {
  if (block.kind === 'blank') return readonly ? '<div class="sd-gap"></div>' : blankRowHTML(block.start);
  if (block.kind === 'comment') {
    if (block.rows.length === 1) {
      return textRowHTML(file, block.rows[0], lines[block.rows[0]], 'comment', lines, readonly);
    }
    return commentBlockHTML(file, block, lines, readonly);
  }
  if (block.kind === 'list') return listBlockHTML(file, block, lines, readonly);
  return codeBlockHTML(block, lines, readonly);
}

function docHTML(file: ShellFile): string {
  const text = textOf(file);
  const lines = text.split('\n');
  const blocks = parseBlocks(shellId, lines);
  const readonly = mode === 'preview';
  return `<div class="shell-doc${readonly ? ' preview' : ''}">${blocks
    .map((block) => blockHTML(file, block, lines, readonly))
    .join('')}</div>`;
}

function textBodyHTML(file: ShellFile): string {
  const lines = textOf(file).split('\n');
  const numbers = lines.map((_, index) => index + 1).join('\n');
  return `<div class="shell-textwrap"><div class="shell-gutter"><div class="shell-gutter-in" data-shell-gutter>${numbers}</div></div><textarea class="shell-textarea" data-shell-textarea spellcheck="false" wrap="off">${esc(textOf(file))}</textarea></div>`;
}

function fileBodyHTML(file: ShellFile): string {
  if (file.error) {
    return `<div class="shell-edit-body"><div class="shell-empty">${esc(file.error)}</div></div>`;
  }
  if (mode === 'edit') {
    return `<div class="shell-edit-body textmode" data-shell-doc>${textBodyHTML(file)}</div>`;
  }
  return `<div class="shell-edit-body sd-docbody" data-shell-doc>${docHTML(file)}</div>`;
}

function viewBodyHTML(): string {
  if (level === 'revision') return revisionBody();
  if (sel === 'history') return historyBody();
  if (sel === 'order') return orderBody();
  if (sel === 'diag') return diagBody();
  const file = selectedFile();
  return file ? fileBodyHTML(file) : '';
}

function editHTML(): string {
  return `<section class="shell-edit">${headHTML()}${bannerHTML()}${viewBodyHTML()}${footHTML()}</section>`;
}

/* ============================== 只读视图 ============================== */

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
  const syntaxBad = diag.syntax.filter((issue) => !issue.ok);
  const findings: string[] = [];
  (scan?.problems ?? []).forEach((problem) => {
    findings.push(`<div class="shell-find warn"><span class="dot"></span><div><b>${t('文件读取出错')}</b><p>${esc(problem)}</p></div></div>`);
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
  const info = shellInfo();
  return `<div class="shell-edit-body">
    <div class="shell-stats">
      <div class="stat"><span>${t('启动耗时')}</span><b>${diag.startupOk ? `${diag.startupMs} ms` : '—'}</b><em>${diag.startupOk ? t('到提示符') : t('启动失败')}</em></div>
      <div class="stat"><span>PATH</span><b>${diag.pathTotal}</b><em>${diag.pathDups.length ? t('{n} 条重复', { n: diag.pathDups.length }) : t('无重复')}</em></div>
      <div class="stat"><span>${t('启动文件')}</span><b>${info?.files.length ?? 0} 个</b><em>${t('{n} 条可识别', { n: info ? info.files.reduce((n, file) => n + identifiableCount(file), 0) : 0 })}</em></div>
    </div>
    <div class="shell-finds">${findings.join('')}</div>
  </div>`;
}

type OrderStage = { stage: string; files: { path: string; note?: string }[] };

const ORDER: Record<string, OrderStage[]> = {
  zsh: [
    {
      stage: '所有 shell（登录 / 非登录都读）',
      files: [{ path: '/etc/zshenv' }, { path: '~/.zshenv', note: '环境变量最早生效' }],
    },
    { stage: '登录 shell', files: [{ path: '/etc/zprofile' }, { path: '~/.zprofile', note: 'PATH 在这里' }] },
    { stage: '交互 shell', files: [{ path: '/etc/zshrc' }, { path: '~/.zshrc', note: '别名 / 变量 / 函数在这里' }] },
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
        { path: '~/.bash_profile', note: '存在时不再读 ~/.profile' },
        { path: '~/.profile', note: '仅在 .bash_profile 不存在时读取' },
      ],
    },
    { stage: '交互 shell', files: [{ path: '~/.bashrc', note: '别名 / 变量 / 函数在这里' }, { path: '/etc/bashrc' }] },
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
        { path: '~/.config/fish/conf.d/bay.fish', note: '按文件名参与排序' },
      ],
    },
    { stage: '函数与补全', files: [{ path: '~/.config/fish/functions/*.fish', note: '按需自动加载，不在启动时全部读取' }] },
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
              `<div class="file"><span class="p">${esc(file.path)}</span>${file.note ? `<span class="note">${esc(t(file.note))}</span>` : ''}</div>`,
          )
          .join('')}
      </div></div>`,
    )
    .join('')}</div><div class="shell-hint">${esc(
    shellId === 'bash'
      ? t('关键差别：bash 登录 shell 不会自动读 .bashrc。要让别名在所有终端生效，~/.bash_profile 必须显式 source 它。')
      : shellId === 'fish'
        ? t('fish 的 conf.d 是目录级扩展点，按文件名排序加载；每个文件独立编辑。')
        : t('zsh 的加载顺序取决于这份文件属于 login 还是 interactive；macOS Terminal 默认起登录 shell。'),
  )}</div></div>`;
}

function historyBody(): string {
  if (!history.length) {
    return `<div class="shell-edit-body"><div class="shell-empty">${t('还没有历史版本。第一次保存、发现外部修改或恢复时会自动留一份。')}</div></div>`;
  }
  const rows = history
    .map((rev) => {
      const detail =
        rev.trigger === 'failed'
          ? `<span class="bad">${esc(rev.error || t('失败尝试'))}</span>`
          : [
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
  return `<div class="shell-edit-body"><div class="shell-revs">${rows}</div><div class="shell-hint">${esc(t('版本按 shell 汇总、按文件恢复：.zshrc 的版本不会动 .zprofile。恢复一律整份文件。'))}</div></div>`;
}

function diffHTML(rows: ShellDiffRow[]): string {
  if (!rows.length) return `<div class="shell-diff"><div class="sdl ctx">${t('（这一版没有可展示的行级变化）')}</div></div>`;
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
  const canRestore = rev.ok && rev.trigger !== 'failed' && !rev.current;
  const actions = canRestore
    ? `<div class="shell-actions"><button class="shell-btn pri" data-shell-act="restore">${t('恢复整份文件')}</button></div>
      <div class="shell-warn">${esc(t('恢复会覆盖这一版之后该文件的所有修改；当前状态会先拍一份快照。'))}</div>`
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
      <div><span>${t('恢复方式')}</span><b>${t('整份文件')}</b></div>
    </div>
    <div class="shell-note">${esc(rev.error || t('版本只在 Bay 写入时产生；文件在外部被改过时，会在下次写入前另存一份。'))}</div>
    ${diffHTML(rev.diff)}
    ${actions}
  </div>`;
}

/* ============================== 编辑动作 ============================== */

function keyOf(file: ShellFile): string {
  return editKey(shellId, file.display);
}

function pushUndo(file: ShellFile, text = textOf(file)): void {
  const key = keyOf(file);
  const stack = undoStacks.get(key) ?? [];
  stack.push(text);
  if (stack.length > 80) stack.shift();
  undoStacks.set(key, stack);
  redoStacks.set(key, []);
}

function undo(file: ShellFile): void {
  const key = keyOf(file);
  const stack = undoStacks.get(key) ?? [];
  if (!stack.length) {
    toast(t('没有可撤销的改动'));
    return;
  }
  const redoStack = redoStacks.get(key) ?? [];
  redoStack.push(textOf(file));
  redoStacks.set(key, redoStack);
  setText(file, stack.pop() ?? textOf(file));
  repaintAll(file);
}

function redo(file: ShellFile): void {
  const key = keyOf(file);
  const stack = redoStacks.get(key) ?? [];
  if (!stack.length) {
    toast(t('没有可重做的改动'));
    return;
  }
  const undoStack = undoStacks.get(key) ?? [];
  undoStack.push(textOf(file));
  undoStacks.set(key, undoStack);
  setText(file, stack.pop() ?? textOf(file));
  repaintAll(file);
}

function paneRoot(): HTMLElement | null {
  return activePaneId ? document.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(activePaneId)}"]`) : null;
}

function syncGutter(root: HTMLElement, textarea: HTMLTextAreaElement): void {
  const gutter = root.querySelector<HTMLElement>('[data-shell-gutter]');
  if (!gutter) return;
  const count = textarea.value.split('\n').length;
  if (gutter.textContent?.split('\n').length !== count) {
    gutter.textContent = Array.from({ length: count }, (_, index) => index + 1).join('\n');
  }
  gutter.style.transform = `translateY(${-textarea.scrollTop}px)`;
}

function refreshChrome(root: HTMLElement): void {
  const file = selectedFile();
  const state = root.querySelector<HTMLElement>('.shell-state');
  if (state) {
    const dirty = file ? isDirty(file) : false;
    state.textContent = busy ? t('正在检查…') : dirty ? t('有未保存改动') : t('已同步');
    state.className = `shell-state ${dirty ? 'warn' : busy ? 'busy' : 'ok'}`;
  }
  const banner = root.querySelector<HTMLElement>('.shell-banner');
  if (banner) banner.outerHTML = bannerHTML();
  const foot = root.querySelector<HTMLElement>('.shell-foot');
  if (foot) foot.outerHTML = footHTML();
  hooks.shellStatusChanged();
}

function repaintAll(file: ShellFile): void {
  const root = paneRoot();
  if (!root) return;
  const nav = root.querySelector<HTMLElement>('.shell-nav-list');
  if (nav) nav.innerHTML = navListHTML();
  const body = root.querySelector<HTMLElement>('[data-shell-doc]');
  if (body) {
    const scroll = body.scrollTop;
    body.outerHTML = fileBodyHTML(file);
    const next = root.querySelector<HTMLElement>('[data-shell-doc]');
    if (next) next.scrollTop = scroll;
  }
  refreshChrome(root);
  if (pendingFocus) {
    const target = pendingFocus;
    pendingFocus = null;
    window.setTimeout(() => focusLine(target.line, target.field), 0);
  }
}

function commitText(file: ShellFile, text: string, focus?: { line: number; field?: 'name' | 'value' }): void {
  setText(file, text);
  if (focus) pendingFocus = focus;
  repaintAll(file);
}

function focusLine(line: number, field?: 'name' | 'value'): void {
  const root = paneRoot();
  if (!root) return;
  const row = root.querySelector<HTMLElement>(`[data-line="${line}"]`);
  if (!row) return;
  const target = row.querySelector<HTMLElement>(field ? `[data-field="${field}"]` : '[contenteditable]');
  if (!target) return;
  target.focus();
  const range = document.createRange();
  range.selectNodeContents(target);
  range.collapse(false);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function linesOf(file: ShellFile): string[] {
  return textOf(file).split('\n');
}

function insertDraft(kind: 'alias' | 'env' | 'path' | 'func' | 'comment', at: number): void {
  const file = selectedFile();
  if (!file || busy || file.error || mode !== 'live' || sel !== 'file') return;
  pushUndo(file);
  if (kind === 'func') {
    const stub = shellId === 'fish' ? ['function myfunc', '  ', 'end'] : ['myfunc() {', '  ', '}'];
    const all = linesOf(file);
    all.splice(at, 0, ...stub);
    setText(file, all.join('\n'));
    repaintAll(file);
    window.setTimeout(() => openCodeEditor(at, at + stub.length - 1, true), 0);
    return;
  }
  const raw = kind === 'comment' ? '# ' : draftMarker(shellId, kind);
  const all = linesOf(file);
  all.splice(at, 0, raw);
  setText(file, all.join('\n'));
  pendingFocus = { line: at, field: kind === 'alias' || kind === 'env' ? 'name' : kind === 'path' ? 'value' : undefined };
  repaintAll(file);
}

function deleteLine(line: number): void {
  const file = selectedFile();
  if (!file || busy || mode !== 'live') return;
  pushUndo(file);
  const all = linesOf(file);
  all.splice(line, 1);
  setText(file, all.join('\n'));
  pendingFocus = { line: Math.max(0, line - 1) };
  repaintAll(file);
}

function deleteBlock(start: number, end: number): void {
  const file = selectedFile();
  if (!file || busy) return;
  pushUndo(file);
  const all = linesOf(file);
  all.splice(start, end - start + 1);
  setText(file, all.join('\n'));
  repaintAll(file);
}

function insertMenuAt(x: number, y: number, at: number): void {
  const items: MenuEntry[] = [
    { label: t('别名'), hint: t('名称和命令'), act: () => insertDraft('alias', at) },
    { label: t('变量'), hint: t('名称和值'), act: () => insertDraft('env', at) },
    { label: 'PATH', hint: t('追加一条路径'), act: () => insertDraft('path', at) },
    { label: t('函数'), hint: t('代码块'), act: () => insertDraft('func', at) },
    { sep: true },
    { label: t('注释'), hint: '# …', act: () => insertDraft('comment', at) },
  ];
  showMenu(x, y, items, t('插入'));
}

function openToolbarInsert(): void {
  const file = selectedFile();
  if (!file || busy || file.error || mode !== 'live' || sel !== 'file') {
    toast(t('切到实时模式再插入元素'));
    return;
  }
  const anchor = document.querySelector<HTMLElement>('[data-wact="shell-insert"]');
  const rect = anchor?.getBoundingClientRect();
  const at = focusedLine === null ? linesOf(file).length : focusedLine + 1;
  insertMenuAt(rect ? rect.left : 240, rect ? rect.bottom + 6 : 120, at);
}

/* ============================== 代码块就地编辑 ============================== */

function openCodeEditor(start: number, end: number, selectName = false): void {
  const root = paneRoot();
  const file = selectedFile();
  if (!root || !file) return;
  const card = root.querySelector<HTMLElement>(`.sd-block[data-block-start="${start}"]`);
  if (!card || card.querySelector('.sd-input')) return;
  const pre = card.querySelector<HTMLElement>('.sd-pre');
  if (!pre) return;
  const before = textOf(file);
  const textarea = document.createElement('textarea');
  textarea.className = 'sd-input';
  textarea.spellcheck = false;
  textarea.value = linesOf(file).slice(start, end + 1).join('\n');
  pre.replaceWith(textarea);
  card.querySelectorAll('.sd-code-btn').forEach((button) => {
    (button as HTMLElement).hidden = true;
  });
  const size = (): void => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.max(64, textarea.scrollHeight)}px`;
  };
  size();
  textarea.focus();
  if (selectName) {
    const match = textarea.value.match(/^(?:function\s+)?([A-Za-z0-9_.:+-]+)/);
    if (match) {
      const at = textarea.value.indexOf(match[1]);
      textarea.setSelectionRange(at, at + match[1].length);
    }
  } else {
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }
  let done = false;
  const repaint = (): void => {
    const current = selectedFile();
    if (!current || current.display !== file.display || mode !== 'live' || sel !== 'file') return;
    repaintAll(file);
  };
  const commit = (save: boolean): void => {
    if (done) return;
    done = true;
    if (!save) {
      window.setTimeout(repaint, 150);
      return;
    }
    const all = linesOf(file);
    all.splice(start, end - start + 1, ...textarea.value.split('\n'));
    const next = all.join('\n');
    if (next !== textOf(file)) {
      pushUndo(file, before);
      setText(file, next);
    }
    window.setTimeout(repaint, 150);
  };
  textarea.addEventListener('input', size);
  textarea.addEventListener('blur', () => commit(true));
  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      commit(false);
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      commit(true);
    }
  });
}

/* ============================== 拖拽 ============================== */

function showDrop(top: number, left: number, width: number): void {
  let indicator = document.getElementById('shell-drop');
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.id = 'shell-drop';
    indicator.className = 'sd-drop';
    document.body.appendChild(indicator);
  }
  indicator.style.top = `${top - 1}px`;
  indicator.style.left = `${left}px`;
  indicator.style.width = `${width}px`;
}

function hideDrop(): void {
  document.getElementById('shell-drop')?.remove();
}

function clearDrag(): void {
  drag = null;
  dropAt = null;
  dragPending = false;
  hideDrop();
  paneRoot()?.querySelectorAll('.dragging').forEach((element) => element.classList.remove('dragging'));
}

function dropTargetAt(event: DragEvent): { at: number; top: number; left: number; width: number } | null {
  const root = paneRoot();
  const file = selectedFile();
  if (!root || !file) return null;
  const element = document.elementFromPoint(event.clientX, event.clientY);
  if (!element) return null;
  const row = element.closest<HTMLElement>('[data-line]');
  if (row && root.contains(row)) {
    const rect = row.getBoundingClientRect();
    const line = Number(row.dataset.line ?? '0');
    const before = event.clientY < rect.top + rect.height / 2;
    return { at: before ? line : line + 1, top: before ? rect.top : rect.bottom, left: rect.left + 8, width: rect.width - 16 };
  }
  const block = element.closest<HTMLElement>('.sd-block, .sd-comment-group');
  if (block && root.contains(block)) {
    const rect = block.getBoundingClientRect();
    const start = Number(block.dataset.blockStart ?? '0');
    const end = Number(block.dataset.blockEnd ?? '0');
    const before = element.closest('.sd-head') ? true : event.clientY < rect.top + rect.height / 2;
    return { at: before ? start : end + 1, top: before ? rect.top : rect.bottom, left: rect.left, width: rect.width };
  }
  const doc = element.closest<HTMLElement>('.shell-doc');
  if (doc && root.contains(doc)) {
    const rect = doc.getBoundingClientRect();
    return { at: linesOf(file).length, top: Math.min(rect.bottom, innerHeight - 8), left: rect.left, width: rect.width };
  }
  return null;
}

function moveLines(file: ShellFile, start: number, end: number, at: number): void {
  if (at >= start && at <= end + 1) return;
  pushUndo(file);
  const all = linesOf(file);
  const moved = all.splice(start, end - start + 1);
  let target = at > start ? at - moved.length : at;
  target = Math.max(0, Math.min(all.length, target));
  all.splice(target, 0, ...moved);
  commitText(file, all.join('\n'));
}

/* ============================== 保存 / 恢复 ============================== */

function diffText(before: string, after: string): { rows: ShellDiffRow[]; add: number; del: number } {
  const a = before.split('\n');
  const b = after.split('\n');
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);
  const ops: { kind: ' ' | '+' | '-'; text: string }[] = [];
  if (aMid.length * bMid.length <= 4_000_000) {
    const n = aMid.length;
    const m = bMid.length;
    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        dp[i][j] = aMid[i] === bMid[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (aMid[i] === bMid[j]) {
        ops.push({ kind: ' ', text: aMid[i] });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ kind: '-', text: aMid[i] });
        i += 1;
      } else {
        ops.push({ kind: '+', text: bMid[j] });
        j += 1;
      }
    }
    while (i < n) {
      ops.push({ kind: '-', text: aMid[i] });
      i += 1;
    }
    while (j < m) {
      ops.push({ kind: '+', text: bMid[j] });
      j += 1;
    }
  } else {
    aMid.forEach((text) => ops.push({ kind: '-', text }));
    bMid.forEach((text) => ops.push({ kind: '+', text }));
  }
  let add = 0;
  let del = 0;
  const rows: ShellDiffRow[] = [];
  const push = (kind: ShellDiffRow['kind'], text: string): void => {
    if (rows.length < 240) rows.push({ kind, text });
  };
  a.slice(Math.max(0, prefix - 2), prefix).forEach((text) => push('ctx', text));
  let i = 0;
  while (i < ops.length) {
    if (ops[i].kind === ' ') {
      let j = i;
      while (j < ops.length && ops[j].kind === ' ') j += 1;
      const run = j - i;
      if (run > 6 && i > 0 && j < ops.length) {
        push('ctx', ops[i].text);
        push('ctx', ops[i + 1].text);
        push('ctx', '…');
        push('ctx', ops[j - 2].text);
        push('ctx', ops[j - 1].text);
      } else {
        for (let k = i; k < j; k += 1) push('ctx', ops[k].text);
      }
      i = j;
    } else {
      if (ops[i].kind === '+') add += 1;
      else del += 1;
      push(ops[i].kind === '+' ? 'add' : 'del', ops[i].text);
      i += 1;
    }
  }
  const afterStart = a.length - suffix;
  if (rows[rows.length - 1]?.text !== '…') {
    a.slice(afterStart, Math.min(afterStart + 2, a.length)).forEach((text) => push('ctx', text));
  }
  if (rows.length >= 240 && rows[rows.length - 1]?.text !== '…') rows.push({ kind: 'ctx', text: '…' });
  return { rows, add, del };
}

async function saveCurrent(): Promise<void> {
  const file = selectedFile();
  if (!file || busy) return;
  if (file.error) {
    toast(file.error);
    return;
  }
  if (!isDirty(file)) {
    toast(t('没有需要保存的改动'));
    return;
  }
  const text = textOf(file);
  const { rows, add, del } = diffText(file.text, text);
  if (!add && !del) {
    setText(file, file.text);
    const root = paneRoot();
    if (root) refreshChrome(root);
    toast(t('没有可保存的改动'));
    return;
  }
  const ok = await askShellConfirm({
    title: t('保存到 {file}？', { file: file.display }),
    summary: t('只替换改动过的 {n} 行，其它内容原样保留；顺序不变。', { n: add + del }),
    diff: rows,
    confirmLabel: t('检查并保存'),
    extra: t('写入前会拍快照；语法检查或健康探针失败时自动恢复上一版。'),
  });
  if (!ok) return;
  const previous = history.find((rev) => rev.current && rev.file === file.display) ?? null;
  busy = true;
  hooks.shellChanged();
  try {
    const outcome = await ipc.shellApply({
      shell: shellId,
      file: file.display,
      expectedHash: file.hash,
      text,
    });
    edits.delete(editKey(shellId, file.display));
    mergeScan(outcome.scan);
    history = outcome.history;
    diag = null;
    busy = false;
    hooks.shellChanged();
    toast(
      t('已写入 {file} · {n} 行已更新', { file: file.display, n: add + del }),
      previous ? { label: t('撤销'), run: () => void restoreRevision(previous) } : undefined,
    );
  } catch (error) {
    busy = false;
    const fs = toFsError(error);
    toast(fs.message);
    if (fs.code === 'conflict') {
      edits.delete(editKey(shellId, file.display));
      await reloadScan().catch(() => {});
      diag = null;
    } else {
      history = await ipc.shellHistory(shellId).catch(() => history);
    }
    hooks.shellChanged();
  }
}

async function restoreRevision(rev: ShellRevision): Promise<void> {
  if (busy) return;
  const previous = history.find((item) => item.current && item.file === rev.file) ?? null;
  const file = shellInfo()?.files.find((item) => item.display === rev.file);
  const dirty = file ? isDirty(file) : false;
  const ok = await askShellConfirm({
    title: t('恢复整份 {file}？', { file: rev.file }),
    summary: t('整份文件回到 {time} 的版本；这之后的所有修改会被覆盖。', { time: formatTs(rev.ts) }),
    diff: rev.diff,
    confirmLabel: t('检查并恢复'),
    danger: true,
    extra: dirty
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
      expectedHash: fileHash(rev.file),
    });
    edits.delete(editKey(shellId, rev.file));
    mergeScan(outcome.scan);
    history = outcome.history;
    diag = null;
    level = 'main';
    sel = 'file';
    fileDisplay = rev.file;
    selectedByShell.set(shellId, rev.file);
    busy = false;
    hooks.shellChanged();
    toast(
      t('已整份恢复到 {time} 的版本', { time: formatTs(rev.ts) }),
      previous ? { label: t('撤销'), run: () => void restoreRevision(previous) } : undefined,
    );
  } catch (error) {
    busy = false;
    const fs = toFsError(error);
    toast(fs.message);
    if (fs.code === 'conflict') {
      await reloadScan().catch(() => {});
      diag = null;
    } else {
      history = await ipc.shellHistory(shellId).catch(() => history);
    }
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
  if (shellDirty()) {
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

/* ============================== 事件 ============================== */

function rowOf(target: HTMLElement): HTMLElement | null {
  return target.closest<HTMLElement>('[data-line]');
}

function handleInput(event: Event, root: HTMLElement): void {
  const target = event.target as HTMLElement;
  const file = selectedFile();
  if (!file) return;
  const textarea = target.closest<HTMLTextAreaElement>('[data-shell-textarea]');
  if (textarea) {
    setText(file, textarea.value);
    syncGutter(root, textarea);
    refreshChrome(root);
    return;
  }
  if (mode !== 'live' || sel !== 'file' || level !== 'main') return;
  const element = target.closest<HTMLElement>('[contenteditable]');
  if (!element) return;
  const row = rowOf(element);
  if (!row) return;
  const line = Number(row.dataset.line ?? '0');
  if (!typingPushed) {
    pushUndo(file, typingBefore || textOf(file));
    typingPushed = true;
  }
  if (element.dataset.raw) {
    const all = linesOf(file);
    all[line] = element.textContent?.replace(/\n/g, '') ?? '';
    setText(file, all.join('\n'));
  } else {
    const current = linesOf(file)[line] ?? '';
    const parsed = parseRow(shellId, current);
    if (!entryTypes.has(parsed.type)) return;
    const name = row.querySelector<HTMLElement>('[data-field="name"]')?.textContent ?? parsed.name ?? '';
    const value = row.querySelector<HTMLElement>('[data-field="value"]')?.textContent ?? parsed.value ?? '';
    const all = linesOf(file);
    all[line] = serializeRow(shellId, { ...parsed, name, value });
    setText(file, all.join('\n'));
  }
  refreshChrome(root);
  scheduleAnnotations(root);
}

function handleKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement;
  const file = selectedFile();
  if (!file) return;
  if (target.closest('.sd-input')) return;
  if (mode === 'live' && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    if (target.closest('[data-shell-textarea]')) return;
    event.preventDefault();
    if (event.shiftKey) redo(file);
    else undo(file);
    return;
  }
  if (mode !== 'live' || sel !== 'file' || level !== 'main') return;
  const element = target.closest<HTMLElement>('[contenteditable]');
  if (!element) return;
  const row = rowOf(element);
  if (!row) return;
  const line = Number(row.dataset.line ?? '0');
  if (event.key === 'Enter') {
    event.preventDefault();
    const block = row.closest<HTMLElement>('.sd-block');
    const type = block?.dataset.blockType;
    if (row.classList.contains('comment')) {
      insertDraft('comment', line + 1);
    } else if (type === 'alias' || type === 'env' || type === 'path') {
      insertDraft(type, line + 1);
    } else {
      pushUndo(file);
      const all = linesOf(file);
      all.splice(line + 1, 0, '');
      setText(file, all.join('\n'));
      pendingFocus = { line: line + 1 };
      repaintAll(file);
    }
    return;
  }
  if (event.key === 'Backspace' && !element.textContent?.trim()) {
    event.preventDefault();
    deleteLine(line);
  }
}

function handleClick(event: MouseEvent): void {
  const target = event.target as HTMLElement;
  const shellTab = target.closest<HTMLElement>('[data-shell-id]');
  if (shellTab) {
    switchShell(shellTab.dataset.shellId ?? 'zsh');
    return;
  }
  const view = target.closest<HTMLElement>('[data-shell-view]');
  if (view) {
    const id = view.dataset.shellView;
    if (id === 'diag' || id === 'order' || id === 'history') selectView(id);
    return;
  }
  const fileRow = target.closest<HTMLElement>('[data-shell-file]');
  if (fileRow) {
    selectFile(fileRow.dataset.shellFile ?? '');
    return;
  }
  const revRow = target.closest<HTMLElement>('[data-shell-rev]');
  if (revRow) {
    openRevision(revRow.dataset.shellRev ?? '');
    return;
  }
  const del = target.closest<HTMLElement>('[data-shell-del]');
  if (del) {
    event.preventDefault();
    deleteLine(Number(del.dataset.shellDel ?? '0'));
    return;
  }
  const codeDel = target.closest<HTMLElement>('[data-shell-code-del]');
  if (codeDel) {
    event.preventDefault();
    deleteBlock(Number(codeDel.dataset.shellCodeDel ?? '0'), Number(codeDel.dataset.shellCodeEnd ?? '0'));
    return;
  }
  const codeEdit = target.closest<HTMLElement>('[data-shell-code-edit]');
  if (codeEdit) {
    const block = codeEdit.closest<HTMLElement>('.sd-block');
    if (block) openCodeEditor(Number(block.dataset.blockStart ?? '0'), Number(block.dataset.blockEnd ?? '0'));
    return;
  }
  const pre = target.closest<HTMLElement>('.sd-pre');
  if (pre && mode === 'live') {
    const block = pre.closest<HTMLElement>('.sd-block');
    if (block) openCodeEditor(Number(block.dataset.blockStart ?? '0'), Number(block.dataset.blockEnd ?? '0'));
    return;
  }
  const act = target.closest<HTMLElement>('[data-shell-act]');
  if (!act) return;
  const action = act.dataset.shellAct ?? '';
  if (action === 'rev-back') {
    level = 'main';
    revisionId = '';
    sel = 'history';
    hooks.shellChanged();
  } else if (action === 'pin') {
    const rev = revisionById(revisionId);
    if (rev) void pinRevision(rev);
  } else if (action === 'restore') {
    const rev = revisionById(revisionId);
    if (rev) void restoreRevision(rev);
  } else if (action === 'diag-run') {
    void loadDiag(true);
  } else if (action === 'history-refresh') {
    void loadHistory();
  }
}

function handleContextMenu(event: MouseEvent): void {
  if (mode !== 'live' || sel !== 'file' || level !== 'main') return;
  const target = event.target as HTMLElement;
  if (target.closest('textarea')) return;
  event.preventDefault();
  const row = target.closest<HTMLElement>('[data-line]');
  const block = target.closest<HTMLElement>('.sd-block, .sd-comment-group');
  const file = selectedFile();
  const at = row
    ? Number(row.dataset.line ?? '0') + 1
    : block
      ? Number(block.dataset.blockEnd ?? '0') + 1
      : file
        ? linesOf(file).length
        : 0;
  insertMenuAt(event.clientX, event.clientY, at);
}

function handleFocusIn(event: FocusEvent): void {
  const target = event.target as HTMLElement;
  if (!target.closest('[contenteditable]')) return;
  const file = selectedFile();
  if (!file) return;
  const row = rowOf(target);
  if (row) focusedLine = Number(row.dataset.line ?? '0');
  typingBefore = textOf(file);
  typingPushed = false;
  if (focusTimer !== null) {
    window.clearTimeout(focusTimer);
    focusTimer = null;
  }
}

function handleFocusOut(event: FocusEvent): void {
  if (mode !== 'live' || sel !== 'file') return;
  const target = event.target as HTMLElement;
  if (target.closest('.sd-input')) return;
  if (focusTimer !== null) window.clearTimeout(focusTimer);
  focusTimer = window.setTimeout(() => {
    focusTimer = null;
    if (dragPending || mode !== 'live' || sel !== 'file') return;
    const root = paneRoot();
    if (!root) return;
    const active = document.activeElement as HTMLElement | null;
    if (active?.closest('.shell-doc') || active?.closest('.sd-input') || active?.matches('[data-shell-textarea]')) return;
    const file = selectedFile();
    if (!file) return;
    const body = root.querySelector<HTMLElement>('[data-shell-doc]');
    if (body) {
      const scroll = body.scrollTop;
      body.outerHTML = fileBodyHTML(file);
      const next = root.querySelector<HTMLElement>('[data-shell-doc]');
      if (next) next.scrollTop = scroll;
    }
    refreshChrome(root);
  }, 120);
}

let annoTimer: number | null = null;
function scheduleAnnotations(root: HTMLElement): void {
  if (annoTimer !== null) window.clearTimeout(annoTimer);
  annoTimer = window.setTimeout(() => {
    annoTimer = null;
    const file = selectedFile();
    if (!file) return;
    const lines = linesOf(file);
    root.querySelectorAll<HTMLElement>('[data-line] .sd-anno').forEach((box) => {
      const row = box.closest<HTMLElement>('[data-line]');
      const line = Number(row?.dataset.line ?? '0');
      box.textContent = annotationFor(file, lines[line] ?? '', lines);
    });
  }, 160);
}

/* ============================== 工具栏与快捷键 ============================== */

/** 工具栏入口：刷新 / 历史 / 模式 / 插入 / 保存。 */
export function shellAction(action: string, value?: string): void {
  if (action === 'shell-refresh') {
    void refreshAll();
  } else if (action === 'shell-history') {
    selectView('history');
  } else if (action === 'shell-mode') {
    if (value === 'edit' || value === 'preview' || value === 'live') setMode(value);
  } else if (action === 'shell-insert') {
    openToolbarInsert();
  } else if (action === 'shell-save') {
    void saveCurrent();
  }
}

/** ⌘S：保存当前文件。 */
export function shellSaveShortcut(): void {
  void saveCurrent();
}

/* ============================== 挂载 ============================== */

export function shellPaneHTML(page: Page): string {
  const focused = ws().focused === page.id ? ' focused' : '';
  if (!scan && !loading) void ensureShellLoaded();
  const body = scan
    ? `<div class="shell-body">${navHTML()}${editHTML()}</div>`
    : `<div class="shell-loading">${t('正在读取 Shell 配置…')}</div>`;
  const file = selectedFile();
  const dirty = file ? isDirty(file) : false;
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
        <span class="shell-state ${dirty ? 'warn' : busy ? 'busy' : 'ok'}">${busy ? t('正在检查…') : dirty ? t('有未保存改动') : t('已同步')}</span>
      </div>
      ${paneGripHTML()}
      <span class="ed-tools">${paneChromeHTML(page.id)}<button class="pb-btn" data-pact="more" title="${esc(t('面板菜单'))}">${I.more}</button></span>
    </div>
    ${body}
  </section>`;
}

export function paintShell(pageId: string): void {
  activePaneId = pageId;
  void ensureShellLoaded();
  const root = document.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(pageId)}"]`);
  if (!root || root.dataset.shellWired === '1') return;
  root.dataset.shellWired = '1';

  root.addEventListener('click', (event) => handleClick(event));
  root.addEventListener('input', (event) => handleInput(event, root));
  root.addEventListener('keydown', (event) => handleKeydown(event));
  root.addEventListener('contextmenu', (event) => handleContextMenu(event));
  root.addEventListener('focusin', (event) => handleFocusIn(event));
  root.addEventListener('focusout', (event) => handleFocusOut(event));
  root.addEventListener(
    'scroll',
    (event) => {
      const target = event.target as HTMLElement;
      if (!target.matches?.('[data-shell-textarea]')) return;
      syncGutter(root, target as HTMLTextAreaElement);
    },
    true,
  );
  root.addEventListener('change', (event) => {
    const select = event.target as HTMLSelectElement;
    if (!select.matches('[data-shell-nav-select]')) return;
    const [kind, value] = select.value.split(':');
    if (kind === 'file') selectFile(value ?? '');
    else if (value === 'diag' || value === 'order' || value === 'history') selectView(value);
  });

  root.addEventListener('mousedown', (event) => {
    if ((event.target as HTMLElement).closest('[data-drag-start]')) dragPending = true;
  });
  root.addEventListener('mouseup', () => {
    if (!drag) dragPending = false;
  });
  root.addEventListener('dragstart', (event) => {
    const gripEl = (event.target as HTMLElement).closest<HTMLElement>('[data-drag-start]');
    if (!gripEl || mode !== 'live' || sel !== 'file') return;
    drag = { start: Number(gripEl.dataset.dragStart ?? '0'), end: Number(gripEl.dataset.dragEnd ?? '0') };
    dropAt = null;
    const item = gripEl.closest<HTMLElement>('.sd-row, .sd-block');
    item?.classList.add('dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', 'bay-shell');
      if (item) event.dataTransfer.setDragImage(item, 16, 12);
    }
  });
  root.addEventListener('dragover', (event) => {
    if (!drag) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const target = dropTargetAt(event);
    if (!target) {
      dropAt = null;
      hideDrop();
      return;
    }
    dropAt = target.at;
    showDrop(target.top, target.left, target.width);
  });
  root.addEventListener('drop', (event) => {
    if (!drag) return;
    event.preventDefault();
    const move = drag;
    const at = dropAt;
    clearDrag();
    const file = selectedFile();
    if (file && at !== null) moveLines(file, move.start, move.end, at);
  });
  root.addEventListener('dragend', clearDrag);

  const applyNarrow = (): void => {
    const next = root.clientWidth > 0 && root.clientWidth < 620;
    if (next === narrow) return;
    narrow = next;
    root.classList.toggle('narrow', next);
  };
  applyNarrow();
  paneObserver?.disconnect();
  if (typeof ResizeObserver !== 'undefined') {
    paneObserver = new ResizeObserver(applyNarrow);
    paneObserver.observe(root);
  }
}
