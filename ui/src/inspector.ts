import { appIconHTML } from './appicons';
import { baseName, esc, fmtBytes, fmtDate, parentOf, pretty } from './format';
import { fileIcon } from './fileicons';
import { t } from './i18n';
import { I, kindLabel } from './icons';
import { ipc, type MeasureEnd, type MeasureProgress } from './ipc';
import { nestRecOf, selectedEntries } from './list';
import { capacityFor } from './sidebar';
import { dropTask, patchTask, upsertTask } from './tasks';
import { kindSummary, sizeKey, totalSize, zeroSize, type SizeInfo } from './size';
import { hooks, store, viewOf, ws } from './state';
import type { Entry, Page, PageView } from './types';

/**
 * 简介抽屉：浮在面板区右侧的瞬态卡片，跟着焦点面板的选中走。
 *
 * 它只读状态、只往 `#drawer` 里写 DOM；打开/关闭与事件绑定在 main.ts。
 * 目录大小是唯一的重活：一次只算一个目录、可取消、按「路径 + 目录自身 mtime」缓存。
 */

let open = false;
/** 上次渲染时的「谁被选中」，避免每次状态刷新都重写 DOM 与重起任务。 */
let signature = '';
const sizes = new Map<string, SizeInfo>();

type Job = {
  keys: string[];
  id: string | null;
  key: string | null;
  partial: SizeInfo;
  stopped: boolean;
};
let job: Job | null = null;
let seq = 0;

export function inspectorOpen(): boolean {
  return open;
}

export function toggleInspector(): void {
  if (open) {
    closeInspector();
    return;
  }
  open = true;
  signature = '';
  syncInspector();
  hooks.inspectorChanged();
}

export function closeInspector(): void {
  if (!open) return;
  open = false;
  signature = '';
  cancelMeasure();
  paint();
  hooks.inspectorChanged();
}

/** 拖动时要让出落点：抽屉盖住的那块面板仍是面板。 */
export function peekInspector(on: boolean): void {
  document.getElementById('drawer')?.classList.toggle('peek', on);
}

/** 选中、焦点、目录内容任一变化都走这里；没变就什么都不做。 */
/** 抽屉开着就按当前选中重画一次：包的系统图标是后到的，到货时要把那一枚换掉。 */
export function repaintInspector(): void {
  if (open) paint();
}

export function syncInspector(): void {
  if (!open) return;
  const sel = currentSelection();
  if (!sel) {
    closeInspector();
    return;
  }
  const sig = signatureOf(sel);
  if (sig === signature) return;
  signature = sig;
  // 换选中只撤任务，不起新的：目录大小要点「计算」才遍历。
  cancelMeasure();
  paint();
}

type Selection = { page: Page; entries: Entry[]; missing: boolean };

function focusedPage(): Page | null {
  const w = ws();
  return w.pages.find((page) => page.id === w.focused) ?? null;
}

/**
 * 抽屉要显示的那几条：跟列表同一个口径取选中项（就地展开的子行按 `nestKey` 认，见 `selectedEntries`）。
 * `missing` = 有选中、但一条都不在当前画出来的行里（父目录收起了、被过滤掉了）：
 * 这时候不能退回「显示当前文件夹」，得给一个明确的降级态。
 */
export function selectionOf(page: Page, view: PageView): Selection {
  const entries = selectedEntries(page, view);
  return { page, entries, missing: !entries.length && view.sel.size > 0 };
}

function currentSelection(): Selection | null {
  const page = focusedPage();
  if (!page || page.kind !== 'dir') return null;
  return selectionOf(page, viewOf(page.id));
}

function signatureOf({ page, entries, missing }: Selection): string {
  return `${page.id}|${page.path}|${missing}|${entries.map((e) => e.path).join('\t')}`;
}

/* ============================== 目录大小 ============================== */

function cancelMeasure(): void {
  if (job?.id) {
    void ipc.cancelListing(job.id).catch(() => {});
    dropTask(`measure:${job.id}`);
  }
  job = null;
}

/** 点「计算」才走这里：只算没缓存过的目录，一个请求一个目录，算完接下一个。 */
function startMeasure(entries: Entry[]): void {
  const keys = entries.filter((e) => e.kind === 'dir').map(sizeKey).filter((k) => !sizes.has(k));
  if (!keys.length) {
    cancelMeasure();
    return;
  }
  cancelMeasure();
  job = { keys, id: null, key: null, partial: zeroSize(), stopped: false };
  nextMeasure();
}

function nextMeasure(): void {
  if (!job) return;
  const key = job.keys.find((k) => !sizes.has(k));
  if (!key) {
    job = null;
    paint();
    return;
  }
  const id = `measure-${++seq}`;
  job.key = key;
  job.id = id;
  job.partial = zeroSize();
  // 缓存键是「路径|mtime」，真去算的只是路径。
  const path = key.slice(0, key.lastIndexOf('|'));
  upsertTask({
    id: `measure:${id}`,
    source: 'measure',
    icon: 'disk',
    title: t('计算「{name}」大小', { name: baseName(path) }),
    sub: t('正在遍历'),
    done: 0,
    total: 0,
    unit: 'scanned',
    startedAt: Date.now(),
    pageId: ws().focused,
    cancel: () => void ipc.cancelListing(id).catch(() => {}),
  });
  void ipc
    .measure([path], id)
    .catch(() => {
      if (!job || job.id !== id) return;
      job.id = null;
      job.key = null;
      dropTask(`measure:${id}`);
      nextMeasure();
    });
}

export function onMeasureProgress(payload: MeasureProgress): void {
  if (!job || job.id !== payload.requestId) return;
  job.partial = { bytes: payload.bytes, files: payload.files, dirs: payload.dirs };
  patchTask(`measure:${payload.requestId}`, { done: payload.files + payload.dirs });
  paint();
}

export function onMeasureEnd(payload: MeasureEnd): void {
  const current = job;
  if (!current || current.id !== payload.requestId) return;
  dropTask(`measure:${payload.requestId}`);
  const done: SizeInfo = { bytes: payload.bytes, files: payload.files, dirs: payload.dirs };
  current.id = null;
  if (payload.cancelled) {
    // 停止：保留已经算到的数字，界面上写「已停止」。
    current.partial = done;
    current.stopped = true;
    current.key = null;
    paint();
    return;
  }
  if (current.key) sizes.set(current.key, done);
  current.key = null;
  current.stopped = false;
  nextMeasure();
  paint();
}

/* ============================== 渲染 ============================== */

function paint(): void {
  const drawer = document.getElementById('drawer');
  if (!drawer) return;
  drawer.classList.toggle('on', open);
  const body = document.getElementById('drawer-body');
  const acts = document.getElementById('drawer-acts');
  if (!open || !body || !acts) return;
  const sel = currentSelection();
  if (!sel) return;
  if (!sel.entries.length) {
    // 有选中却一条都对不上：明说是哪条，别把外层目录当成它。
    if (sel.missing) {
      body.innerHTML = missingHTML();
      acts.innerHTML = '';
      return;
    }
    body.innerHTML = emptyHTML(sel.page);
    acts.innerHTML = `<button data-wact="copyPath">⧉ ${t('复制路径')}</button><button data-wact="reveal">↗ ${t('在 Finder 中显示')}</button>`;
    return;
  }
  if (sel.entries.length > 1) {
    body.innerHTML = multiHTML(sel.page, sel.entries);
    acts.innerHTML = `<button data-wact="copyPath">⧉ ${t('复制 {n} 个路径', { n: sel.entries.length })}</button>`;
    return;
  }
  const entry = sel.entries[0];
  body.innerHTML = singleHTML(sel.page, entry);
  const reveal = `<button data-wact="reveal">↗ ${t('在 Finder 中显示')}</button>`;
  acts.innerHTML =
    entry.kind === 'dir' || (entry.kind === 'symlink' && entry.targetIsDir)
      ? `<button data-wact="copyPath">⧉ ${t('复制路径')}</button>${reveal}<button data-wact="terminal">⌨ ${t('在终端中打开')}</button>`
      : `<button data-wact="copyPath">⧉ ${t('复制路径')}</button>${reveal}`;
}

function isSearching(page: Page): boolean {
  return Boolean(viewOf(page.id).search);
}

function heroHTML(icon: string, name: string, kind: string, count = 0, link = false): string {
  const badge = count > 1 ? ` data-n="${count}"` : '';
  return `<div class="hero"><div class="art${count > 1 ? ' multi' : ''}"${badge}>${icon}</div>
    <div class="name">${esc(name)}</div><div class="kind">${esc(kind)}${link ? I.link : ''}</div></div>`;
}

function rowHTML(name: string, value: string, sub = ''): string {
  return `<dt>${esc(name)}</dt><dd>${value}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</dd>`;
}

function emptyHTML(page: Page): string {
  const view = viewOf(page.id);
  const capacity = capacityFor(page.path);
  return `${heroHTML(fileIcon(fakeDir(page.path)), baseName(page.path) || page.path, t('文件夹 · 当前面板'))}
    <dl class="dl">
      ${rowHTML(t('位置'), `<span class="mono">${esc(pretty(page.path, store.home))}</span>`)}
      ${rowHTML(t('项数'), t('{n} 项', { n: view.entries.length }))}
      ${capacity === null ? '' : rowHTML(t('可用空间'), fmtBytes(capacity))}
    </dl>
    <div class="isep"></div>
    <p class="note">${t('没有选中项：显示当前文件夹')}</p>`;
}

/** 空态也要一个文件夹图标：借文件图标系统按名字解析，不另造一套。 */
function fakeDir(path: string): Entry {
  return {
    name: baseName(path) || path,
    path,
    kind: 'dir',
    size: 0,
    mtimeMs: 0,
    bornMs: 0,
    ext: null,
    isHidden: false,
    isBundle: false,
    symlinkTarget: null,
    targetIsDir: false,
    readonly: false,
  };
}

/** 选中还在、行却不在画出来的那份顺序里：收起 / 过滤把它藏了，只报这一句，不给动作（没有可指的条目）。 */
function missingHTML(): string {
  return `<div class="hero"><div class="art">${I.doc}</div><div class="name">${t('选中项不在当前列表里')}</div></div>
    <p class="note">${t('它所在的目录已收起，或被过滤掉了')}</p>`;
}

function multiHTML(page: Page, entries: Entry[]): string {
  const { size, pending } = totalSize(entries, sizes, job?.partial ?? zeroSize());
  const stopped = !pending ? false : Boolean(job?.stopped);
  const sub = pending ? (job?.id ? t('合计中…') : stopped ? t('已停止，下面是部分结果') : t('含未计算的文件夹')) : '';
  return `${heroHTML(appIconHTML(entries[0], 96) ?? fileIcon(entries[0]), t('{n} 项', { n: entries.length }), kindSummary(entries), entries.length)}
    <dl class="dl">
      ${rowHTML(t('大小'), fmtBytes(size.bytes), sub)}
      ${!pending ? '' : job?.id ? meterHTML('stop', t('停止')) : meterHTML('calc', job?.stopped ? t('重新计算') : t('计算'))}
      ${rowHTML(t('位置'), `<span class="mono">${esc(pretty(page.path, store.home))}</span>`)}
      ${rowHTML(t('种类'), kindSummary(entries))}
    </dl>
    <div class="isep"></div>
    <p class="note">${t('合计包含文件夹内容；可以中途停止')}</p>`;
}

export function singleHTML(page: Page, entry: Entry): string {
  const isDir = entry.kind === 'dir';
  const key = sizeKey(entry);
  const cached = sizes.get(key);
  const running = Boolean(job?.id && job.key === key);
  const stopped = !cached && !running && Boolean(job?.stopped && job.keys.includes(key));
  let sizeCell: string;
  let sub = '';
  let meter = '';
  if (!isDir) {
    sizeCell = fmtBytes(entry.size);
    sub = t('{n} 字节', { n: entry.size });
  } else if (cached) {
    sizeCell = fmtBytes(cached.bytes);
    sub = t('{bytes} 字节 · {n} 项', { bytes: cached.bytes, n: cached.files + cached.dirs });
  } else if (running && job) {
    sizeCell = fmtBytes(job.partial.bytes);
    sub = t('已扫 {n} 项…', { n: job.partial.files + job.partial.dirs });
    meter = meterHTML('stop', t('停止'));
  } else if (stopped && job) {
    sizeCell = fmtBytes(job.partial.bytes);
    sub = t('已停止 · 已扫 {n} 项', { n: job.partial.files + job.partial.dirs });
    meter = meterHTML('calc', t('重新计算'));
  } else {
    sizeCell = '—';
    sub = t('还没算');
    meter = meterHTML('calc', t('计算'));
  }
  // 就地展开的子行不在面板那个目录里：位置写它自己的父目录。
  const nested = nestRecOf(viewOf(page.id), entry);
  const where = isSearching(page) || nested ? parentOf(entry.path) : page.path;
  const link = entry.symlinkTarget
    ? rowHTML(t('链接指向'), `<span class="mono">${esc(entry.symlinkTarget)}</span>`)
    : '';
  const note = isSearching(page)
    ? t('搜索结果只读：要操作请先按 Esc 退出搜索。')
    : isDir
      ? t('算一次会记住，文件夹变了才重算')
      : '';
  return `${heroHTML(appIconHTML(entry, 96) ?? fileIcon(entry), entry.name, kindLabel(entry), 0, entry.kind === 'symlink')}
    <dl class="dl">
      ${rowHTML(t('大小'), sizeCell, sub)}
      ${meter}
      ${rowHTML(t('修改时间'), fmtDate(entry.mtimeMs))}
      ${entry.bornMs ? rowHTML(t('创建时间'), fmtDate(entry.bornMs)) : ''}
      ${rowHTML(t('位置'), `<span class="mono">${esc(pretty(where, store.home))}</span>`)}
      ${link}
      ${rowHTML(t('权限'), entry.readonly ? t('只读') : t('可读写'), entry.readonly ? t('可以复制，不能改名或删除') : '')}
    </dl>
    <div class="isep"></div>
    ${note ? `<p class="note">${esc(note)}</p>` : ''}`;
}

/** 进度条：不知道总量，所以是不定长的那种（一段来回走），不假装有百分比。 */
function meterHTML(kind: 'stop' | 'calc', label: string): string {
  return `<div class="meter"><div class="track"><i class="${kind === 'calc' ? 'idle' : ''}"></i></div>
    <button class="stop" data-drawer="${kind}">${label}</button></div>`;
}

/** 抽屉自己的（非动作表）交互：停止 / 重新计算。 */
export function drawerClick(target: HTMLElement): boolean {
  const button = target.closest<HTMLElement>('[data-drawer]');
  if (!button) return false;
  if (button.dataset.drawer === 'stop') {
    // 只发取消，别把 id 清掉：结束回包要靠它认领，才能把「已停止」和最后一批数字落下。
    if (job?.id) void ipc.cancelListing(job.id).catch(() => {});
  } else {
    // 计算 / 重新计算：把停下的那批丢掉重来（缓存里本来就没有它）。
    startMeasure(currentSelection()?.entries ?? []);
  }
  paint();
  return true;
}
