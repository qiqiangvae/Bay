import { baseName, esc, expand, parentOf, pretty } from './format';
import { I } from './icons';
import { t } from './i18n';
import { events, ipc } from './ipc';
import { isDirEntry } from './list';
import { settingsHits } from './settings';
import {
  SCOPES,
  createDoubleShift,
  dotEntryVisible,
  isPathQuery,
  nextScope,
  normalizeQuery,
  pathScore,
  rankVisited,
  settingsForQuery,
  splitQuery,
  type PaletteScope,
} from './palettecore';
import { searchRules, store } from './state';
import type { ActionId } from './actions';
import type { Entry } from './types';

/**
 * 快捷搜索浮层（⇧⇧）：一个框接管「任何文件 / 前往路径 / 设置 / 命令」。
 *
 * 三种输入模式分开：
 * - 普通词＝z 式 + 全盘：内存里的记忆目录（`store.visited`）与当前目录直接子项立刻出来，
 *   同时停 140ms 后问一次 Spotlight（全盘按文件名搜），结果补在同一列末尾；
 * - `~` 或 `/` 开头＝路径补全：问一次所在目录的子项，`Tab` 逐段补全，不触发全盘搜索；
 * - 空输入只给本地候选，不碰磁盘。
 *
 * 改字、Esc、关闭浮层都会取消在途的全盘查询；递归兜底仍走列表末尾那行「只搜当前目录」，
 * 与目录页 `⌘↵` 同一条 `search` 通道、同一套剪枝规则。
 */

export type PaletteCommand = { id: ActionId; label: string; hint?: string };

/** 纯逻辑在 palettecore.ts（不碰 DOM，单测直接测那一份）。 */
export { createDoubleShift, nextScope, normalizeQuery, pathScore, rankVisited, splitQuery };
export type { PaletteScope };

/** 执行动作由 main.ts 提供：浮层只管描述，不摸页面、布局与动作实现。 */
export type PaletteHost = {
  /** 焦点面板的当前目录；焦点不是目录页时为 null（这些页面上没有「当前目录」可言）。 */
  currentDir: () => string | null;
  /** 当前目录已经加载好的条目：零 IO 层的文件候选。 */
  currentEntries: () => Entry[];
  navigateTo: (path: string) => void;
  splitTo: (path: string) => void;
  newGroupAt: (path: string) => void;
  /** 文件只定位：进它所在目录并选中它，不打开。 */
  revealFile: (path: string, where: 'current' | 'split' | 'group') => void;
  openSetting: (module: string, title: string) => void;
  commands: () => PaletteCommand[];
  runCommand: (id: ActionId) => void;
  toast: (text: string) => void;
};

/* ============================== 行的形状 ============================== */

type Row =
  | { kind: 'dir'; name: string; path: string; sub?: string; meta?: string; tag?: string }
  | { kind: 'file'; name: string; path: string; dir: string; sub?: string; meta?: string; tag?: string; deep?: boolean }
  | { kind: 'setting'; module: string; moduleName: string; group: string; title: string }
  | { kind: 'command'; id: ActionId; label: string; hint?: string }
  | { kind: 'recurse' };

type Kid = { name: string; path: string; isDir: boolean; hidden: boolean };

type Deep = { query: string; running: boolean; rows: Row[]; req: string };

/** 一次全盘查询：结果按 requestId 认领，改字就整条换掉。 */
type Global = {
  query: string;
  running: boolean;
  req: string;
  rows: Row[];
  total: number;
  truncated: boolean;
  elapsed: number;
  error: boolean;
};

/** 输入停下来才发全盘查询：连打时每个键都起一条 mdfind 不值当。 */
const GLOBAL_DELAY = 140;

const SCOPE_LABEL: Record<PaletteScope, string> = {
  all: '全部',
  paths: '路径与文件',
  settings: '设置',
  commands: '命令',
};

/* ============================== 状态 ============================== */

let host: PaletteHost | null = null;
let shell: HTMLElement | null = null;
let input: HTMLInputElement | null = null;
let scopeRow: HTMLElement | null = null;
let listEl: HTMLElement | null = null;
let footEl: HTMLElement | null = null;

const view = {
  open: false,
  scope: 'all' as PaletteScope,
  query: '',
  sel: 0,
  /** 当前可选的条目（键盘就按这个序列走）；递归那行在序列末尾。 */
  rows: [] as Row[],
  kids: [] as Kid[],
  /** 已经到货的那个目录（补全候选的来源）。 */
  kidsDir: '',
  /** 在途请求的目录与 id：同目录不重复问，换目录先撤旧的。 */
  kidDir: '',
  kidReq: '',
  deep: null as Deep | null,
  global: null as Global | null,
  /** 设置索引：开浮层时取一次，敲字只在内存里过滤。 */
  settings: null as { module: string; moduleName: string; group: string; title: string; text: string; pinned: boolean }[] | null,
};

let reqSeq = 0;
const nextReq = (): string => `palette:${(reqSeq += 1)}`;

/** 停手 140ms 后才真正发查询；改字时先把它清掉。 */
let globalTimer = 0;

/* ============================== 打开 / 关闭 ============================== */

export const paletteOpen = (): boolean => view.open;

export function wirePalette(next: PaletteHost): void {
  host = next;
}

/** `query` 是替别人打开时带进来的那段字（欢迎页输入框回车转交），原样落进输入框再走一遍正常流程。 */
export function openPalette(scope?: PaletteScope, query = ''): void {
  if (!host) return;
  const panel = build();
  view.open = true;
  panel.classList.add('on');
  view.scope = scope ?? 'all';
  view.sel = 0;
  view.settings = null;
  const seeded = normalizeQuery(query);
  if (input) input.value = seeded;
  view.query = seeded;
  view.deep = null;
  view.kids = [];
  view.kidsDir = '';
  input?.focus();
  // 先订好事件再问磁盘：订阅是一次 IPC 往返，晚于请求就会漏掉整条流
  void subscribeStreams();
  afterQueryChange();
}

export function closePalette(): void {
  if (!view.open) return;
  view.open = false;
  if (view.kidReq) void ipc.cancelListing(view.kidReq).catch(() => {});
  view.kidReq = '';
  view.kidDir = '';
  cancelDeep();
  cancelGlobal();
  if (shell) shell.classList.remove('on');
  input?.blur();
}

/* ============================== DOM ============================== */

/** 取 HTML 里那份骨架并接一次事件：节点在 HTML 里，WebView 才会在首帧把它画出来。 */
function build(): HTMLElement {
  if (shell) return shell;
  shell = document.getElementById('palette');
  if (!shell) throw new Error('缺少 #palette 骨架');
  input = shell.querySelector<HTMLInputElement>('.palinput');
  scopeRow = shell.querySelector<HTMLElement>('.scopes');
  listEl = shell.querySelector<HTMLElement>('.pallist');
  footEl = shell.querySelector<HTMLElement>('.palfoot');

  input?.addEventListener('input', onInput);
  input?.addEventListener('keydown', onKeyDown);
  // 点浮层外面＝关
  shell.addEventListener('mousedown', (event) => {
    if (event.target === shell) closePalette();
  });
  scopeRow?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-scope]');
    if (!button) return;
    view.scope = button.dataset.scope as PaletteScope;
    view.sel = 0;
    input?.focus();
    render();
  });
  // 指针划过候选行就改选中：键盘与鼠标共用 view.sel 一个序列。
  // 不滚列表——指针在底边时 scrollIntoView 会把列表推着走、行在指针下抖。
  listEl?.addEventListener('mousemove', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!item) return;
    const index = Number(item.dataset.i);
    if (index === view.sel || !Number.isInteger(index)) return;
    view.sel = index;
    paintSelection(false);
  });
  listEl?.addEventListener('mousedown', (event) => {
    const target = event.target as HTMLElement;
    const item = target.closest<HTMLElement>('[data-i]');
    if (!item) return;
    event.preventDefault();
    const row = view.rows[Number(item.dataset.i)];
    if (!row) return;
    run(row, event.metaKey || event.ctrlKey ? 'split' : event.shiftKey ? 'group' : 'current');
  });
  return shell;
}

/* ============================== 输入与键盘 ============================== */

function onInput(): void {
  if (!input) return;
  const normalized = normalizeQuery(input.value);
  if (normalized !== input.value) {
    // 全角波浪线换半角：等长替换，光标原地不动
    const at = input.selectionStart ?? normalized.length;
    input.value = normalized;
    input.setSelectionRange(at, at);
  }
  view.query = normalized;
  afterQueryChange();
}

/** 输入变了（打字 / 补全 / 带词打开）：本地候选立即重画，全盘查询按新词重排。 */
function afterQueryChange(): void {
  view.sel = 0;
  cancelDeep();
  cancelGlobal();
  void loadKids();
  const raw = view.query.trim();
  if (raw && !isPathQuery(raw)) scheduleGlobal(raw);
  else render();
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    closePalette();
    return;
  }
  // Tab 让给补全；换类型交给 ⇧Tab，两个键不再抢同一个动作
  if (event.key === 'Tab') {
    event.preventDefault();
    if (event.shiftKey) {
      view.scope = nextScope(view.scope, 1);
      view.sel = 0;
      render();
    } else {
      complete();
    }
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!view.rows.length) return;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    view.sel = (view.sel + step + view.rows.length) % view.rows.length;
    paintSelection();
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    const row = view.rows[view.sel];
    if (!row) return;
    run(row, event.metaKey || event.ctrlKey ? 'split' : event.shiftKey ? 'group' : 'current');
  }
}

/** Tab：把选中的候选补进输入框。目录补到结尾斜杠，接着还能继续往下打。 */
function complete(): void {
  const row = view.rows[view.sel];
  if (!row || row.kind === 'setting' || row.kind === 'command' || row.kind === 'recurse') return;
  const full = row.kind === 'dir' ? `${row.path}/` : row.path;
  // 用户用 ~ 打的就还用 ~ 补，别突然换成绝对路径
  const target = view.query.trim().startsWith('~') && store.home && full.startsWith(`${store.home}/`)
    ? `~${full.slice(store.home.length)}`
    : pretty(full, store.home);
  if (!input) return;
  input.value = target;
  view.query = target;
  afterQueryChange();
}

/* ============================== 路径补全（唯一会碰磁盘的候选） ============================== */

/** 路径模式：问一次所在目录的子项。同一个目录只问一次，换目录才重新发。 */
async function loadKids(): Promise<void> {
  const raw = view.query.trim();
  if (!isPathQuery(raw)) {
    if (view.kidReq) void ipc.cancelListing(view.kidReq).catch(() => {});
    view.kidReq = '';
    view.kidsDir = '';
    view.kids = [];
    return;
  }
  const parsed = splitQuery(raw);
  if (!parsed) return;
  const dir = expand(parsed.dir, store.home);
  // 已经问过的目录、或者同一目录正在问：都别再发
  if (dir === view.kidsDir || (view.kidReq && dir === view.kidDir)) return;
  if (view.kidReq) void ipc.cancelListing(view.kidReq).catch(() => {});
  const req = nextReq();
  view.kidReq = req;
  view.kidDir = dir;
  const entries = await listDir(dir, req).catch(() => []);
  // 期间又换了目录：旧结果直接丢（cancelListing 之外的双保险）
  if (view.kidReq !== req) return;
  view.kidReq = '';
  view.kidDir = '';
  view.kidsDir = dir;
  // 隐藏项全留着，露不露按「正在打的那一段」在 pathRows 里决定：按当前叶子过滤一遍再缓存的话，
  // 从 `~/.` 退回到 `~/` 后面那些点开头的还会赖在列表里。
  view.kids = entries.map((entry) => ({
    name: entry.name,
    path: entry.path,
    isDir: isDirEntry(entry),
    hidden: entry.isHidden === true,
  }));
  render();
}

/**
 * 目录 / 搜索这几条流的事件在浮层打开时就订好，之后一直挂着、按 requestId 分流。
 *
 * 不能「发请求的同时才订阅」：Tauri 的 `listen` 是一次 IPC 往返（几个 tick），
 * 而 `list_dir` 的后端线程一开始读就 emit，事件又不缓冲。晚一步订阅就收不到
 * `dir:end`，那个 Promise 永不落地——候选于是永远是空的（`~/.config` 打什么出来都没有）。
 */
let streams: Promise<void> | null = null;

function subscribeStreams(): Promise<void> {
  streams ??= (async () => {
    await events.dirChunk((payload) => {
      const wait = kidWait;
      if (wait?.req === payload.requestId) wait.rows.push(...payload.entries);
    });
    await events.dirEnd((payload) => {
      if (kidWait?.req === payload.requestId) kidWait.finish();
    });
    await events.searchChunk((payload) => {
      const deep = view.deep;
      if (!deep || payload.requestId !== deep.req) return;
      for (const entry of payload.entries) {
        deep.rows.push(
          isDirEntry(entry)
            ? { kind: 'dir', name: entry.name, path: entry.path, sub: t('子目录') }
            : { kind: 'file', name: entry.name, path: entry.path, dir: parentOf(entry.path), sub: t('子目录'), deep: true },
        );
      }
      render();
    });
    await events.searchEnd((payload) => {
      const deep = view.deep;
      if (!deep || payload.requestId !== deep.req) return;
      deep.running = false;
      render();
    });
    await events.spotlightEnd((payload) => {
      const global = view.global;
      if (!global || payload.requestId !== global.req) return;
      global.running = false;
      global.total = payload.total;
      global.truncated = payload.truncated;
      global.elapsed = payload.elapsedMs;
      global.error = !!payload.error;
      global.rows = payload.error ? [] : payload.entries.map(globalRow);
      render();
    });
  })();
  return streams;
}

/** 在途的那次目录请求：事件到了往这里塞，`dir:end` 或出错时收尾。 */
let kidWait: { req: string; rows: Entry[]; finish: () => void } | null = null;

/** 一次流式 list_dir 收成数组：浮层自己发请求、自己收批次，不和面板的请求混。 */
async function listDir(dir: string, req: string): Promise<Entry[]> {
  await subscribeStreams();
  return new Promise((resolve) => {
    const wait = { req, rows: [] as Entry[], finish: () => {} };
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      if (kidWait === wait) kidWait = null;
      resolve(wait.rows);
    };
    wait.finish = finish;
    kidWait = wait;
    // 后端 show_hidden=false 会把点开头的一律剔掉，补全就永远打不到 `.config` 这类目录，
    // 所以这里总是要全量；露不露给候选由 dotEntryVisible 按当前这一段决定。
    void ipc.listDir(dir, true, '', req).catch(() => finish());
  });
}

/* ============================== 候选 ============================== */

/** 当前模式下用来打高亮的那一段：路径模式只比叶子。 */
function needleOf(raw: string): string {
  if (isPathQuery(raw)) return (splitQuery(raw)?.leaf ?? '').toLowerCase();
  return raw.toLowerCase();
}

function pathRows(): Row[] {
  const raw = view.query.trim();
  const root = host?.currentDir() ?? null;
  if (isPathQuery(raw)) {
    const parsed = splitQuery(raw);
    if (!parsed) return [];
    const needle = parsed.leaf.toLowerCase();
    const withHidden = dotEntryVisible(parsed.leaf, store.showHidden);
    return view.kids
      .filter((kid) => (withHidden || !kid.hidden) && kid.name.toLowerCase().startsWith(needle))
      .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name))
      .slice(0, 40)
      .map((kid): Row => {
        if (kid.isDir) return { kind: 'dir', name: kid.name, path: kid.path, sub: parsed.dir };
        return { kind: 'file', name: kid.name, path: kid.path, dir: expand(parsed.dir, store.home), sub: parsed.dir };
      });
  }
  const rows: Row[] = [];
  // 本地候选先出，全盘结果随后补：同一路径只留先到的那条（访问记录 / 当前目录优先）。
  const seen = new Set<string>();
  const add = (row: Row): void => {
    if (row.kind === 'dir' || row.kind === 'file') {
      if (seen.has(row.path)) return;
      seen.add(row.path);
    }
    rows.push(row);
  };
  for (const item of rankVisited(raw, store.visited, Date.now())) {
    const shown = pretty(item.path, store.home);
    const name = baseName(shown);
    add({ kind: 'dir', name, path: item.path, meta: t('{n} 次', { n: item.hits }), sub: shown.slice(0, shown.length - name.length) });
  }
  if (root) {
    const needle = raw.toLowerCase();
    for (const entry of (host?.currentEntries() ?? []).filter((item) => !needle || item.name.toLowerCase().includes(needle)).slice(0, raw ? 6 : 5)) {
      add(
        isDirEntry(entry)
          ? { kind: 'dir', name: entry.name, path: entry.path, sub: pretty(root, store.home) }
          : { kind: 'file', name: entry.name, path: entry.path, dir: root, sub: t('当前目录') },
      );
    }
  }
  for (const row of view.deep?.rows ?? []) add(row);
  for (const row of view.global?.rows ?? []) add(row);
  return rows;
}

function settingRows(): Row[] {
  if (!view.settings) {
    view.settings = settingsHits().map((hit) => ({
      module: hit.module,
      moduleName: hit.moduleName,
      group: hit.group,
      title: hit.title,
      text: hit.text,
      pinned: hit.pinned,
    }));
  }
  return settingsForQuery(view.settings, view.query)
    .slice(0, 40)
    .map((hit): Row => ({ kind: 'setting', module: hit.module, moduleName: hit.moduleName, group: hit.group, title: hit.title }));
}

function commandRows(): Row[] {
  const needle = view.query.trim().toLowerCase();
  return (host?.commands() ?? [])
    .filter((item) => !needle || item.label.toLowerCase().includes(needle))
    .map((item): Row => ({ kind: 'command', id: item.id, label: item.label, hint: item.hint }));
}

/* ============================== 画 ============================== */

function render(): void {
  if (!shell || !input || !scopeRow || !listEl || !footEl) return;
  const raw = view.query.trim();
  const pathMode = isPathQuery(raw);
  const needle = needleOf(raw);

  // 三档都算：计数只跟输入有关，档位是「看哪一档」不是「算哪一档」——
  // 只算当前档的话，切到「路径与文件」后面那三档就全变 0，「全部」那个总数也跟着塌。
  const all: { id: PaletteScope; name: string; rows: Row[] }[] = [
    { id: 'paths', name: pathMode ? '路径补全' : '路径与文件', rows: pathRows() },
    { id: 'settings', name: '设置', rows: settingRows() },
    { id: 'commands', name: '命令', rows: commandRows() },
  ];
  const groups = view.scope === 'all' ? all : all.filter((group) => group.id === view.scope);

  const flat: Row[] = [];
  let html = '';
  for (const group of groups) {
    const shown = group.rows.filter((row) => row.kind !== 'recurse');
    if (!shown.length) {
      // 「全部」里空组整段不出现在眼前（空态文案只在单档视图里说）
      if (view.scope !== group.id) {
        // 什么都不画
      } else if (group.id === 'paths' && pathMode) {
        html += `<div class="palgrp">${t(group.name)}<span class="n">0</span><span class="sp">${t('{dir} 的直接子项', { dir: esc(splitQuery(raw)?.dir ?? '') })}</span></div>`;
        html += `<div class="palempty">${t('「{q}」下没有以「{leaf}」开头的子项。', { q: esc(raw), leaf: esc(splitQuery(raw)?.leaf ?? '') })}</div>`;
      } else if (group.id === 'paths') {
        html += `<div class="palgrp">${t(group.name)}<span class="n">0</span></div>`;
        // 全盘还在路上时不喊「没有」：本地没命中不代表整盘没有。
        if (!view.global?.running) {
          html += `<div class="palempty">${t('全盘没有匹配「{q}」的文件或目录。<br>Spotlight 不索引点开头的隐藏项与未建索引的位置。', { q: esc(raw) })}</div>`;
        }
      } else {
        html += `<div class="palempty">${t('没有匹配「{q}」的{kind}。', { q: esc(raw), kind: t(group.name) })}</div>`;
      }
    } else {
      // 设置组空输入时只列常用几行，组头把总项数写出来，免得以为设置只剩这么点
      const more = group.id === 'settings' && !raw ? `<span class="sp">${t('共 {n} 项 · 输入关键词', { n: view.settings?.length ?? 0 })}</span>` : '';
      html += `<div class="palgrp">${t(group.name)}<span class="n">${group.rows.length}</span>${more}</div>`;
    }
    for (const row of group.rows) {
      if (row.kind === 'recurse') {
        html += recurseHTML(raw, flat.length);
      } else {
        html += rowHTML(row, flat.length, view.sel === flat.length, needle);
      }
      flat.push(row);
    }
    // 递归行算在组里但不对应结果：把它从计数里扣掉后补的那行已经画在下面了
  }
  // 全盘状态行与兜底行都属于「路径与文件」这一档：切到设置/命令档时不占地方。
  const showGlobal = raw && !pathMode && (view.scope === 'all' || view.scope === 'paths');
  if (showGlobal) html += globalNoteHTML(raw);
  const canRecurseRow = showGlobal && host?.currentDir();
  if (canRecurseRow && view.deep?.query === raw && view.deep.running) {
    html += deepProgressHTML(raw);
  } else if (canRecurseRow && view.deep?.query === raw) {
    html += deepNoteHTML(raw);
  } else if (canRecurseRow) {
    html += recurseHTML(raw, flat.length);
    flat.push({ kind: 'recurse' });
  }
  if (!flat.length) {
    html += `<div class="palempty">${t('没有匹配「{q}」的东西。<br>路径打 <b>~</b> 或 <b>/</b> 开头可以逐段补全；<b>⇧Tab</b> 换类型。', { q: esc(raw) })}</div>`;
  }

  const total = all.reduce((sum, group) => sum + group.rows.filter((row) => row.kind !== 'recurse').length, 0);
  scopeRow.innerHTML =
    SCOPES.map((id) => {
      const group = all.find((item) => item.id === id);
      const count = id === 'all' ? total : group ? group.rows.filter((row) => row.kind !== 'recurse').length : 0;
      return `<button class="palscope${view.scope === id ? ' on' : ''}" role="tab" aria-selected="${view.scope === id}" data-scope="${id}">${t(SCOPE_LABEL[id])}<span class="n">${count}</span></button>`;
    }).join('') + (pathMode ? `<span class="sp">${t('Tab 补全 · ⇧Tab 换类型')}</span>` : '');

  listEl.innerHTML = html;
  view.rows = flat;
  view.sel = flat.length ? Math.max(0, Math.min(view.sel, flat.length - 1)) : 0;
  paintSelection();
  footEl.innerHTML =
    `<span><b>↑↓</b>${t('选择')}</span><span><b>Tab</b>${t('补全')}</span><span><b>⇧Tab</b>${t('换类型')}</span>` +
    `<span><b>↵</b>${t('打开')}</span><span><b>⌘↵</b>${t('隔壁分栏')}</span><span><b>⇧↵</b>${t('新面板区')}</span>` +
    `<span class="sp">${total ? t('{n} 项', { n: total }) : ''}</span>`;
}

/** 选中行：只挪 class，不整块重画（打字时的滚动与光标都别跳）。`scroll` 关掉时不给悬停用。 */
function paintSelection(scroll = true): void {
  if (!listEl) return;
  for (const el of listEl.querySelectorAll<HTMLElement>('.palit.on, .paldeep.on')) el.classList.remove('on');
  const on = listEl.querySelector<HTMLElement>(`[data-i="${view.sel}"]`);
  if (!on) return;
  on.classList.add('on');
  if (scroll) on.scrollIntoView({ block: 'nearest' });
}

function rowHTML(row: Row, index: number, on: boolean, needle: string): string {
  const cls = `palit${on ? ' on' : ''}`;
  const attrs = `data-i="${index}" role="option" aria-selected="${on}"`;
  if (row.kind === 'dir') {
    return (
      `<div class="${cls}" ${attrs}>${I.folder}<span class="nm">${markSeq(row.name, needle)}</span>` +
      `<span class="sub">${esc(row.sub ?? '')}</span>` +
      `<span class="meta">${row.tag ? `<span class="tag">${esc(row.tag)}</span>` : row.meta ? `<span class="hits">${esc(row.meta)}</span>` : ''}</span>${whereHTML()}</div>`
    );
  }
  if (row.kind === 'file') {
    return (
      `<div class="${cls}" ${attrs}>${I.doc}<span class="nm">${markSub(row.name, needle)}</span>` +
      `<span class="sub">${esc(row.sub ?? '')}</span>` +
      `<span class="meta">${row.deep ? `<span>${t('子目录')}</span>` : ''}${row.tag ? `<span class="tag">${esc(row.tag)}</span>` : ''}</span>${whereHTML()}</div>`
    );
  }
  if (row.kind === 'setting') {
    return (
      `<div class="${cls}" ${attrs}>${I.gear}<span class="nm">${markSub(t(row.title), needle)}</span>` +
      `<span class="sub">${esc(t(row.moduleName))} › ${esc(t(row.group))}</span><span class="meta"></span>` +
      `<span class="acts"><span class="act"><kbd>↵</kbd>${t('打开')}</span></span></div>`
    );
  }
  if (row.kind === 'recurse') return '';
  return (
    `<div class="${cls}" ${attrs}>${I.spark}<span class="nm">${markSub(row.label, needle)}</span>` +
    `<span class="meta">${row.hint ? `<span class="hits">${esc(row.hint)}</span>` : ''}</span>` +
    `<span class="acts"><span class="act"><kbd>↵</kbd>${t('执行')}</span></span></div>`
  );
}

/** 三颗位置提示：只画在选中行上。 */
const whereHTML = (): string =>
  '<span class="acts">' +
  `<span class="act"><kbd>↵</kbd>${t('当前面板')}</span>` +
  `<span class="act"><kbd>⌘↵</kbd>${t('隔壁分栏')}</span>` +
  `<span class="act"><kbd>⇧↵</kbd>${t('新面板区')}</span></span>`;

function recurseHTML(raw: string, index: number): string {
  const root = pretty(host?.currentDir() ?? '', store.home);
  const on = view.sel === index;
  return (
    `<div class="paldeep${on ? ' on' : ''}" data-i="${index}">${I.search}` +
    `<span>${t('只搜当前目录「{q}」（含隐藏项）', { q: esc(raw) })}</span><kbd>↵</kbd>` +
    `<span class="sp">${t('根＝焦点面板 {root}', { root: esc(root) })}</span></div>`
  );
}

function deepProgressHTML(raw: string): string {
  const root = pretty(host?.currentDir() ?? '', store.home);
  return `<div class="paldeep">${I.search}<span>${t('正在 {root} 下搜索「{q}」…', { root: esc(root), q: esc(raw) })}</span><span class="sp">${t('改一个字就取消')}</span></div>`;
}

function deepNoteHTML(raw: string): string {
  return (
    `<div class="paldeep">${I.search}<span>${t('已在子目录中搜过「{q}」，命中 {n}', { q: esc(raw), n: view.deep?.rows.length ?? 0 })}</span>` +
    `<span class="sp">${t('命中已并进上面')}</span></div>`
  );
}

/** 命中高亮：路径按子序列逐字标。 */
function markSeq(text: string, needle: string): string {
  if (!needle) return esc(text);
  const hay = text.toLowerCase();
  const marks = new Set<number>();
  let hi = 0;
  for (const ch of needle) {
    const at = hay.indexOf(ch, hi);
    if (at < 0) return esc(text);
    marks.add(at);
    hi = at + 1;
  }
  let out = '';
  let inside = false;
  for (let i = 0; i < text.length; i += 1) {
    const hit = marks.has(i);
    if (hit && !inside) out += '<mark>';
    if (!hit && inside) out += '</mark>';
    out += esc(text[i]);
    inside = hit;
  }
  return out + (inside ? '</mark>' : '');
}

/** 命中高亮：名字与设置项按子串标。 */
function markSub(text: string, needle: string): string {
  if (!needle) return esc(text);
  const hay = text.toLowerCase();
  let out = '';
  let at = 0;
  let hit = hay.indexOf(needle);
  while (hit >= 0) {
    out += `${esc(text.slice(at, hit))}<mark>${esc(text.slice(hit, hit + needle.length))}</mark>`;
    at = hit + needle.length;
    hit = hay.indexOf(needle, at);
  }
  return out + esc(text.slice(at));
}

/* ============================== 全盘搜索（Spotlight） ============================== */

/** 输入停下后的一次全盘查询：先把状态摆出来（本地候选照常），延迟到了再问 Spotlight。 */
function scheduleGlobal(raw: string): void {
  const global: Global = {
    query: raw,
    running: true,
    req: nextReq(),
    rows: [],
    total: 0,
    truncated: false,
    elapsed: 0,
    error: false,
  };
  view.global = global;
  render();
  globalTimer = window.setTimeout(() => {
    globalTimer = 0;
    void startGlobal(global);
  }, GLOBAL_DELAY);
}

async function startGlobal(global: Global): Promise<void> {
  // 在途期间又改了字：这一条已经作废。
  if (view.global !== global) return;
  await subscribeStreams();
  if (view.global !== global) return;
  void ipc
    .spotlight(
      global.query,
      host?.currentDir() ?? null,
      store.showHidden,
      store.alwaysShowHidden,
      searchRules(false),
      global.req,
    )
    .catch(() => {
      if (view.global !== global) return;
      global.running = false;
      global.error = true;
      render();
    });
}

/** 取消在途查询并清掉结果：改字、Esc、关闭浮层、换模式都走这里。 */
function cancelGlobal(): void {
  window.clearTimeout(globalTimer);
  globalTimer = 0;
  const global = view.global;
  view.global = null;
  if (global?.running) void ipc.cancelListing(global.req).catch(() => {});
}

function globalRow(entry: Entry): Row {
  const dir = parentOf(entry.path);
  const sub = pretty(dir, store.home);
  return isDirEntry(entry)
    ? { kind: 'dir', name: entry.name, path: entry.path, sub, tag: t('全盘') }
    : { kind: 'file', name: entry.name, path: entry.path, dir, sub, tag: t('全盘') };
}

function globalNoteHTML(raw: string): string {
  const global = view.global;
  if (!global || global.running) {
    return `<div class="paldeep loading">${I.search}<span>${t('正在全盘搜索「{q}」…', { q: esc(raw) })}</span><span class="sp">${t('改一个字即取消')}</span></div>`;
  }
  if (global.error) {
    return `<div class="paldeep">${I.search}<span>${t('全盘搜索不可用')}</span><span class="sp">${t('Spotlight 没有返回结果')}</span></div>`;
  }
  if (!global.total) {
    return `<div class="paldeep">${I.search}<span>${t('全盘没有命中「{q}」', { q: esc(raw) })}</span><span class="sp">${t('可能只有隐藏项或未索引文件')}</span></div>`;
  }
  const hits = global.truncated ? t('{n}+', { n: global.total }) : String(global.total);
  const took = global.elapsed < 1000 ? t('{ms}ms', { ms: global.elapsed }) : t('{s}s', { s: (global.elapsed / 1000).toFixed(1) });
  return `<div class="paldeep">${I.search}<span>${t('全盘命中 {n} 项 · {took}', { n: hits, took })}</span><span class="sp">${t('Spotlight 不索引隐藏项与未索引卷')}</span></div>`;
}

/* ============================== 递归搜索 ============================== */

function cancelDeep(): void {
  const deep = view.deep;
  if (!deep) return;
  view.deep = null;
  if (deep.running) void ipc.cancelListing(deep.req).catch(() => {});
}

async function startDeep(): Promise<void> {
  const raw = view.query.trim();
  const root = host?.currentDir() ?? null;
  if (!raw) return;
  if (!root) {
    host?.toast(t('这块面板没有目录，换个目录标签再搜'));
    return;
  }
  cancelDeep();
  const req = nextReq();
  view.deep = { query: raw, running: true, rows: [], req };
  render();
  void subscribeStreams().then(() => {
    if (view.deep?.req !== req) return;
    void ipc.search(root, raw, store.showHidden, store.alwaysShowHidden, searchRules(false), req).catch(() => {
      if (view.deep?.req === req) view.deep.running = false;
      render();
    });
  });
}

/* ============================== 执行 ============================== */

function run(row: Row, where: 'current' | 'split' | 'group'): void {
  if (!host) return;
  if (row.kind === 'recurse') {
    void startDeep();
    return;
  }
  if (row.kind === 'setting') {
    closePalette();
    host.openSetting(row.module, row.title);
    return;
  }
  if (row.kind === 'command') {
    closePalette();
    host.runCommand(row.id);
    return;
  }
  if (row.kind === 'dir') {
    closePalette();
    if (where === 'split') host.splitTo(row.path);
    else if (where === 'group') host.newGroupAt(row.path);
    else host.navigateTo(row.path);
    return;
  }
  // 文件：只定位——进它所在目录并选中它，开不开由列表里的人决定
  closePalette();
  host.revealFile(row.path, where);
}
