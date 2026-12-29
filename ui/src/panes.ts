import { baseName, esc, pretty } from './format';
import { I } from './icons';
import { t } from './i18n';
import { toolbarHTML } from './actions';
import { activeApp } from './apps';
import { inspectorOpen } from './inspector';
import {
  HEAD_H,
  colsTemplate,
  emptyHTML,
  headHTML,
  isDirEntry,
  nestKey,
  rowHTML,
  rowKey,
  scrollAnchorFor,
  searchEmptyHTML,
  searchHeadHTML,
  searchRowHTML,
  selectedEntries,
  tileHTML,
  visibleEntries,
} from './list';
import { columnDirs, columnsHTML, ensureColumns } from './columns';
import { docPaneHTML } from './doc';
import { hostsPaneHTML, hostsTools, paintHosts } from './hosts';
import { paintShell, shellPaneHTML, shellTools } from './shell';
import { settingsPaneHTML } from './settings';
import { welcomePaneHTML } from './welcome';
import { maximizedPane, paneChromeHTML, paneGripHTML } from './panehead';
import { demoAfterRender, demoDropIfStale } from './demo';
import { detachEditorViews, editorOutlineOpen, editorPaneHTML, editorViewState, paintEditor } from './editor';
import {
  agentPaneHTML,
  agentRuntimeOf,
  conversationOf,
  isRunning,
  paintChat,
  paintSlashMenu,
  resultPaneHTML,
} from './agent';
import { sessionsPaneHTML } from './sessions';
import { agentPaneLabel } from './agentpresets';
import { paintResult, shownSubmission } from './result';
import { clipCount } from './clip';
import { closeEditorKeys } from './edkeys';
import { COL_WIDTH, LOC_WIDTH, cutPaths, ensureColumnListing, hooks, isDark, isTrashPath, pageAgent, rowHeight, store, viewOf, ws } from './state';
import type { ColWidths, Entry, GroupLayout, LayoutNode, NestRec, Page, PageView } from './types';
import { curGroup, displayedIds, isDirPage, isOpen, pageById, paneCount } from './workspace';

/**
 * 表头列宽只属于拖过的那块面板，也只活在这趟运行里：换面板回来还在（按 pageId 记住），
 * 重启回默认，不写 state.json。没拖过的面板读 :root 上的默认值。
 */
const paneColWidths = new Map<string, ColWidths>();

export function paneColWidthsOf(pageId: string): ColWidths {
  return (
    paneColWidths.get(pageId) ?? {
      mtime: COL_WIDTH.mtime.def,
      ctime: COL_WIDTH.ctime.def,
      size: COL_WIDTH.size.def,
      kind: COL_WIDTH.kind.def,
      ext: COL_WIDTH.ext.def,
    }
  );
}

/** 拖动时改这块面板自己的 CSS 变量，其余面板与列表的重绘都不动。 */
export function setPaneColWidth(pageId: string, key: keyof ColWidths, px: number): void {
  paneColWidths.set(pageId, { ...paneColWidthsOf(pageId), [key]: px });
  applyPaneColWidths(pageId);
}

/** 面板 DOM 重建后把记着的宽度贴回去；`--cols` 跟着这块面板当前的列集与搜索态重算。 */
export function applyPaneColWidths(pageId: string): void {
  const el = paneElement(pageId);
  if (!el) return;
  const widths = paneColWidthsOf(pageId);
  for (const key of Object.keys(widths) as (keyof ColWidths)[]) {
    el.style.setProperty(`--c-${key}`, `${widths[key]}px`);
  }
  el.style.setProperty('--c-loc', `${LOC_WIDTH}px`);
  el.style.setProperty('--cols', colsTemplate(Boolean(viewOf(pageId).search)));
}

function crumbHTML(path: string): string {
  const home = store.home;
  const parts: { path: string; label: string; icon?: 'home' | 'disk' }[] = [];
  if (path === '/') {
    parts.push({ path: '/', label: store.volumes[0]?.name ?? 'Macintosh HD', icon: 'disk' });
  } else if (home && (path === home || path.startsWith(`${home}/`))) {
    parts.push({ path: home, label: baseName(home), icon: 'home' });
    let acc = home;
    for (const segment of path.slice(home.length).split('/').filter(Boolean)) {
      acc += `/${segment}`;
      parts.push({ path: acc, label: segment });
    }
  } else {
    let acc = '';
    for (const segment of path.split('/').filter(Boolean)) {
      acc += `/${segment}`;
      parts.push({ path: acc, label: segment });
    }
  }
  return parts
    .map((part, i) => {
      const last = i === parts.length - 1;
      return `<button class="crumb${last ? ' cur' : ''}" data-crumb="${esc(part.path)}" data-drop data-drop-dir="${esc(part.path)}">${part.icon ? I[part.icon] : ''}<span>${esc(part.label)}</span></button>`;
    })
    .join('<span class="sep">›</span>');
}

/**
 * 常驻只有一个 21px 的搜索 icon，点开才展开成输入框——省下的宽度都给面包屑。
 * 展开态是临时态，由 main 的点击/焦点管；这里只按「有没有词」决定 icon 是否转强调色。
 */
export function filterBoxHTML(pageId: string, query: string): string {
  const word = query.trim();
  const title = word ? esc(t('过滤：{word}', { word })) : esc(t('过滤 /'));
  return `<div class="fbox${word ? ' on' : ''}"><button class="ico" data-fopen="${pageId}" title="${title}">${I.search}</button><span class="slot"><input class="search" data-search="${pageId}" value="${esc(query)}" placeholder="${esc(t('过滤'))}" autocomplete="off" spellcheck="false" tabindex="-1"></span></div>`;
}

function paneHTML(page: Page): string {
  if (page.kind === 'settings') return settingsPaneHTML(page.id);
  if (page.kind === 'sessions') return sessionsPaneHTML(page.id);
  if (page.kind === 'welcome') return welcomePaneHTML(page.id);
  if (page.kind === 'agent') {
    // 这块面板绑哪条命令，就用哪条命令的进程与状态。
    const command = pageAgent(page);
    const runtime = agentRuntimeOf(command);
    const label = agentPaneLabel(command, runtime.name);
    const state = runtime.connected ? 'live' : runtime.connecting ? 'connecting' : 'idle';
    return agentPaneHTML(
      page.id,
      label,
      command !== '',
      state,
      isRunning(command),
      paneChromeHTML(page.id),
    );
  }
  if (page.kind === 'translation') {
    const sub = shownSubmission(page.id);
    return resultPaneHTML(page.id, sub?.title ?? page.title ?? '', sub?.path ?? '', paneChromeHTML(page.id));
  }
  if (page.kind === 'editor' || page.kind === 'scratch') return editorPaneHTML(page);
  if (page.kind === 'hosts') return hostsPaneHTML(page);
  if (page.kind === 'shell') return shellPaneHTML(page);
  if (page.kind === 'doc') return docPaneHTML(page);
  const w = ws();
  const search = viewOf(page.id).search;
  if (search) {
    return `<section class="pane searching${w.focused === page.id ? ' focused' : ''}" data-pane="${page.id}">
      <div class="sbar">
        ${I.search}
        <span class="q">${esc(search.query)}</span>
        <span class="scope">${t('在 {path} 下', { path: `<span class="p">${esc(pretty(page.path, store.home))}</span>` })}</span>
        <button class="sclose" data-pact="search-close" title="${esc(t('退出搜索 Esc'))}">×</button>
      </div>
      <div class="list" data-list="${page.id}">
        <div class="head"></div>
        <div class="rows"></div>
      </div>
      <div class="skiprow" data-skiprow hidden></div>
    </section>`;
  }
  return `<section class="pane${w.focused === page.id ? ' focused' : ''}" data-pane="${page.id}" data-drop data-drop-pane="${page.id}" data-drop-dir="${esc(page.path)}">
      <div class="pathbar">
        <button class="navbtn" data-pact="back" title="${esc(t('后退 ⌘['))}" ${page.idx === 0 ? 'disabled' : ''}>${I.chevL}</button>
        <button class="navbtn" data-pact="fwd" title="${esc(t('前进 ⌘]'))}" ${page.idx >= page.hist.length - 1 ? 'disabled' : ''}>${I.chevR}</button>
        <div class="crumbs">${crumbHTML(page.path)}</div>
        ${paneGripHTML()}
        ${filterBoxHTML(page.id, viewOf(page.id).query)}
        ${paneChromeHTML(page.id)}
        <button class="pb-btn" data-pact="more" title="${esc(t('面板菜单'))}">${I.more}</button>
      </div>
      <div class="list" data-list="${page.id}">
        <div class="head"></div>
        <div class="rows"></div>
      </div>
    </section>`;
}

function layoutHTML(node: LayoutNode): string {
  if (node.type === 'pane') {
    const page = pageById(ws(), node.page);
    return page ? paneHTML(page) : '';
  }
  // 两块面板之间不留缝；拖拽手柄是一条不占位、浮在接缝上的命中区，悬停才显形。
  return `<div class="split ${node.dir === 'row' ? 'h' : 'v'}">
      <div class="cell" style="flex:${node.ratio}">${layoutHTML(node.a)}</div>
      <div class="grip" title="${esc(t('拖动调整比例'))}"></div>
      <div class="cell" style="flex:${1 - node.ratio}">${layoutHTML(node.b)}</div>
    </div>`;
}

/** 上一次画面板时的工作区 / 面板区 / 显示着的页：同一面板区里新冒出来的页才是刚建的面板。 */
let lastShown: { wsId: string; group: GroupLayout; ids: Set<string> } | null = null;

/** 重建当前面板区的面板树；滚动位置与过滤词由页面视图状态负责恢复。 */
export function renderPanes(): void {
  const container = document.getElementById('panes');
  if (!container) return;
  // 面板结构变了，快捷键浮层的内容可能已经过期（换文件 / 换标签 / 关面板）。
  closeEditorKeys();
  // 演示态绑在那一块面板上：焦点换走 / 标签关掉就结束；重建 DOM 之后再把铺满标记补回去。
  demoDropIfStale();
  const w = ws();
  const ids = displayedIds(w);
  // 换工作区 / 换面板区时不播：只有同一个面板区里多出来的页才算新建。
  const group = w.groups[w.activeGroup];
  const previous = lastShown && lastShown.wsId === w.id && lastShown.group === group ? lastShown.ids : null;
  const fresh = previous ? ids.filter((id) => !previous.has(id)) : [];
  lastShown = { wsId: w.id, group, ids: new Set(ids) };
  const maxed = maximizedPane();
  // 设置页没有页面视图，整体重建就会滚回顶端；点一下设置项就跳回最上面太难受，就地记一下。
  const scrolls = new Map<string, number>();
  for (const el of container.querySelectorAll<HTMLElement>('.setbody')) {
    const id = el.closest<HTMLElement>('.pane')?.dataset.pane;
    if (id) scrolls.set(id, el.scrollTop);
  }
  // 编辑页的 CodeMirror 视图是活对象：重建 DOM 之前先摘下来，重建完挂回去。
  detachEditorViews();
  // 撑满：只画那一块，其它面板连位置都不占（指引在它自己的面板头里，不另起横条）。
  const solo = maxed ? pageById(w, maxed) : undefined;
  const groupNode = curGroup(w);
  container.innerHTML = solo ? paneHTML(solo) : groupNode ? layoutHTML(groupNode) : '';
  // 刚建的那块从右下角往左上角放大淡入：只在这一次重画挂类，普通重绘不会重播。
  for (const id of fresh) paneElement(id)?.classList.add('enter');
  const shown = solo ? [solo.id] : ids;
  for (const id of shown) {
    const page = pageById(w, id);
    if (page?.kind === 'settings') {
      const body = paneElement(id)?.querySelector<HTMLElement>('.setbody');
      const top = scrolls.get(id);
      if (body && top) body.scrollTop = top;
      continue;
    }
    if (page?.kind === 'agent') {
      paintChat(id);
      paintSlashMenu(id);
      continue;
    }
    if (page?.kind === 'translation') {
      paintResult(id);
      continue;
    }
    if (page?.kind === 'editor' || page?.kind === 'scratch') {
      paintEditor(id);
      continue;
    }
    if (page?.kind === 'hosts') {
      paintHosts(id);
      continue;
    }
    if (page?.kind === 'shell') {
      paintShell(id);
      continue;
    }
    if (!isDirPage(page)) continue;
    applyPaneColWidths(id);
    const el = listElement(id);
    if (el) el.scrollTop = viewOf(id).scroll;
    paintPane(id);
  }
  demoAfterRender();
}

export function paneElement(pageId: string): HTMLElement | null {
  return document.querySelector(`.pane[data-pane="${pageId}"]`);
}

/* ============================== 撑满 / 恢复动效 ============================== */

/** 与 style.css 里 `.panes.zoom` 的过渡时长一致。 */
const ZOOM_MS = 220;

type ZoomPair = { cell: HTMLElement; sib: HTMLElement | null; grip: HTMLElement | null; flex: string; sibFlex: string };

/**
 * 从目标面板往上，每一层 `.split` 里装着它的那格与另一格。
 * 原始 flex 简写要当场记下来：改过 flex-grow 之后简写就没了，恢复时得整条写回去。
 */
function zoomPairs(pane: HTMLElement): ZoomPair[] {
  const out: ZoomPair[] = [];
  let cell = pane.closest<HTMLElement>('.cell');
  while (cell) {
    const split = cell.parentElement;
    if (!split?.classList.contains('split')) break;
    const kids = [...split.children] as HTMLElement[];
    const sib = kids.find((el) => el !== cell && el.classList.contains('cell')) ?? null;
    out.push({
      cell,
      sib,
      grip: kids.find((el) => el.classList.contains('grip')) ?? null,
      flex: cell.style.flex,
      sibFlex: sib?.style.flex ?? '',
    });
    cell = split.parentElement?.closest<HTMLElement>('.cell') ?? null;
  }
  return out;
}

function otherPanes(pageId: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('#panes .pane')].filter((el) => el.dataset.pane !== pageId);
}

/**
 * 撑满：在现有分栏上把目标那一路的格子补到满、邻居收到 0 并淡出，
 * 动画结束后（`done`）再照常重画成单面板。返回是否真的开播。
 */
export function animatePaneMaximize(pageId: string, done: () => void): boolean {
  const pane = paneElement(pageId);
  const host = document.getElementById('panes');
  if (!pane || !host) return false;
  const pairs = zoomPairs(pane);
  if (!pairs.length) return false;
  host.classList.add('zoom');
  // 先把旧值压进样式，后面改的才有旧值可插值。
  void host.offsetWidth;
  for (const { cell, sib, grip } of pairs) {
    if (grip) grip.style.opacity = '0';
    cell.style.flexGrow = '1';
    if (sib) sib.style.flexGrow = '0';
  }
  for (const el of otherPanes(pageId)) el.style.opacity = '0';
  window.setTimeout(() => {
    host.classList.remove('zoom');
    done();
  }, ZOOM_MS);
  return true;
}

/**
 * 恢复：DOM 已经画成完整分栏，先把沿途格子摆成「只有目标占满」的起始态，同一帧里摆完
 * 不会闪出完整分栏；下一帧再补间回真实比例、邻居淡入。
 */
export function animatePaneRestore(pageId: string): boolean {
  const pane = paneElement(pageId);
  const host = document.getElementById('panes');
  if (!pane || !host) return false;
  const pairs = zoomPairs(pane);
  if (!pairs.length) return false;
  host.classList.add('zoom');
  for (const { cell, sib, grip } of pairs) {
    if (grip) grip.style.opacity = '0';
    cell.style.flexGrow = '1';
    if (sib) sib.style.flexGrow = '0';
  }
  for (const el of otherPanes(pageId)) el.style.opacity = '0';
  void host.offsetWidth;
  requestAnimationFrame(() => {
    for (const { cell, sib, grip, flex, sibFlex } of pairs) {
      cell.style.flex = flex;
      if (sib) sib.style.flex = sibFlex;
      if (grip) grip.style.removeProperty('opacity');
    }
    for (const el of otherPanes(pageId)) el.style.removeProperty('opacity');
    window.setTimeout(() => host.classList.remove('zoom'), ZOOM_MS);
  });
  return true;
}

function listElement(pageId: string): HTMLElement | null {
  return document.querySelector(`.list[data-list="${pageId}"]`);
}

function rowsElement(pageId: string): HTMLElement | null {
  return document.querySelector(`.list[data-list="${pageId}"] .rows`);
}

/* ============================== 进行中的落点 ============================== */

/** 压缩 / 解压正在写的那一条（新建的 zip 或解压目录）→ 行尾文案。
 *  名字是后端起的（唯一名、剥掉目录之后的名字），前端猜不出来，所以由进度事件带回来。 */
const busy = new Map<string, string>();

/** 记下 / 清掉一条，并立刻重画可见的行——别等下一次目录刷新才显出来。 */
export function markBusy(path: string, label: string | null): void {
  if (label) busy.set(path, label);
  else busy.delete(path);
  for (const pageId of displayedIds(ws())) paintRows(pageId);
}

/**
 * 就地展开的那几条子目录：还没拉过的挂上请求（和分栏共用一个缓存），到货后 columnsChanged 会再重画一次。
 * 从 `expanded` 走而不是画出来的那几行：刚展开的那一下子项还没接进顺序，那时才最需要去拉。
 * 只拉可见切片里画出来的那些——一直往下展开也不会一口气把整棵树读进来。
 */
function ensureExpandedListings(view: PageView): void {
  if (!view.expanded?.size) return;
  const visible = new Set(view.nested?.recs.map((rec) => rec.entry.path) ?? []);
  for (const path of view.expanded) if (visible.has(path)) ensureColumnListing(path);
}

/** 只重画可见窗口内的行，1 万条目也只处理几十行。 */
export function paintRows(pageId: string): void {
  const page = pageById(ws(), pageId);
  const listEl = listElement(pageId);
  const rowsEl = rowsElement(pageId);
  if (!page || !listEl || !rowsEl) return;
  const view = viewOf(pageId);
  const items = visibleEntries(page, view);
  const cut = cutPaths();
  view.filtered = items;
  // 锚点只在普通列表里落盘：分栏、图标、搜索各有各的滚动，不共用这一份位置。
  if (page.mode === 'list' && !view.search) view.scrollAnchor = scrollAnchorFor(view);
  // 废纸篓的内容归 TCC「完全磁盘访问权限」，没授权时列取会 EPERM：空态据此换成授权卡。
  const trashPath = store.places.find((item) => item.key === 'trash')?.path;

  if (view.search) {
    rowsEl.className = 'rows';
    rowsEl.style.height = `${items.length * rowHeight()}px`;
    if (!items.length) {
      rowsEl.style.height = `calc(100% - ${HEAD_H}px)`;
      rowsEl.innerHTML = searchEmptyHTML(view);
      return;
    }
    const top = listEl.scrollTop;
    const viewport = listEl.clientHeight || 600;
    const start = Math.max(0, Math.floor(Math.max(0, top - HEAD_H) / rowHeight()) - 4);
    const end = Math.min(items.length, start + Math.ceil(viewport / rowHeight()) + 8);
    rowsEl.innerHTML = items
      .slice(start, end)
      .map((entry, i) =>
        searchRowHTML(
          entry,
          start + i,
          view.sel.has(rowKey(view, entry)),
          view.search!.query,
          page.path,
          cut.has(entry.path),
          busy.get(entry.path) ?? null,
        ),
      )
      .join('');
    return;
  }

  if (page.mode === 'columns') {
    paintColumns(pageId, listEl, rowsEl);
    return;
  }

  if (page.mode === 'icons') {
    rowsEl.className = 'rows tiles';
    rowsEl.style.height = '';
    rowsEl.innerHTML = items.length
      ? items
          .map((entry) => tileHTML(entry, view.sel.has(entry.name), cut.has(entry.path), busy.get(entry.path) ?? null))
          .join('')
      : emptyHTML(view, true, trashPath, page.path);
    return;
  }

  rowsEl.className = 'rows';
  rowsEl.style.height = `${items.length * rowHeight()}px`;
  if (!items.length) {
    // 空态要铺满表头下面那块空间（.emptywrap 是绝对定位的）。
    rowsEl.style.height = `calc(100% - ${HEAD_H}px)`;
    rowsEl.innerHTML = emptyHTML(view, false, trashPath, page.path);
    return;
  }
  const top = listEl.scrollTop;
  const viewport = listEl.clientHeight || 600;
  const start = Math.max(0, Math.floor(Math.max(0, top - HEAD_H) / rowHeight()) - 4);
  const end = Math.min(items.length, start + Math.ceil(viewport / rowHeight()) + 8);
  // 就地展开出来的那几条带着缩进与身份（名字不再等于路径）；其余就是列表这一层的条目。
  const recs = new Map<Entry, NestRec>();
  for (const rec of view.nested?.recs ?? []) recs.set(rec.entry, rec);
  const expanded = view.expanded;
  rowsEl.innerHTML = items
    .slice(start, end)
    .map((entry: Entry, i: number) => {
      const rec = recs.get(entry);
      return rowHTML(
        entry,
        start + i,
        view.sel.has(rec ? nestKey(view, rec) : entry.name),
        cut.has(entry.path),
        busy.get(entry.path) ?? null,
        rec,
        expanded?.has(entry.path) ?? false,
      );
    })
    .join('');
  ensureExpandedListings(view);
}

/**
 * 分栏视图：整块栏链重画一遍，并把最右一栏留在视野里（栏多到放不下时左边可以滚回来）。
 * 画在 `.rows` 上、`.list` 只负责横向滚：切视图时不重建 DOM，和图标视图换 class 是同一套做法。
 * 每栏最多几十条，不做虚拟滚动；栏里的选中、拖放、右键都复用列表行的那套属性。
 */
function paintColumns(pageId: string, listEl: HTMLElement, rowsEl: HTMLElement): void {
  const page = pageById(ws(), pageId);
  if (!isDirPage(page)) return;
  const view = viewOf(pageId);
  const dirs = columnDirs(page, view);
  ensureColumns(page, view);
  // 滚动位置长在每栏自己的 .colrows 上，重画 innerHTML 会一并扔掉：
  // 选中一项（或某一栏到货）都得留在原处，所以按栏名记下再贴回去。
  const tops = new Map<string, number>();
  for (const col of rowsEl.querySelectorAll<HTMLElement>('.col')) {
    tops.set(col.dataset.dir ?? '', col.querySelector<HTMLElement>('.colrows')?.scrollTop ?? 0);
  }
  rowsEl.className = 'rows cols';
  rowsEl.style.height = '';
  rowsEl.innerHTML = columnsHTML(page, view, {
    cut: cutPaths(),
    busy: (path) => busy.get(path) ?? null,
    trashPath: store.places.find((item) => item.key === 'trash')?.path,
  });
  for (const col of rowsEl.querySelectorAll<HTMLElement>('.col')) {
    const body = col.querySelector<HTMLElement>('.colrows');
    const top = tops.get(col.dataset.dir ?? '') ?? 0;
    if (body && top) body.scrollTop = top;
  }
  // 栏链变了、或者面板 DOM 刚被重建过，才把视野推到最右；
  // 只是选中 / 祖先栏到货的重画要保留用户自己横向滚到的位置。
  const chain = dirs.join('\n');
  const seen = paneChains.get(pageId);
  if (!seen || seen.chain !== chain || seen.el !== rowsEl) listEl.scrollLeft = listEl.scrollWidth;
  paneChains.set(pageId, { chain, el: rowsEl });
}

/** 每块面板上一次画的栏链与那行容器：后者用来认出「DOM 重建过了」。 */
const paneChains = new Map<string, { chain: string; el: HTMLElement }>();

/** 剪贴板变了：每块面板里的行都可能从半透明变回来（或反过来），全部重画一遍。 */
export function paintClipboard(): void {
  for (const pageId of displayedIds(ws())) paintRows(pageId);
}

/** 搜索态底部那行：告诉用户哪些目录没搜，并给一次「这一次也不剪」的入口。 */
function paintSkipRow(pageId: string): void {
  const el = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"] [data-skiprow]`);
  const state = viewOf(pageId).search;
  if (!el || !state) return;
  if (!state.skippedCount && !state.expanded) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  if (state.expanded) {
    el.innerHTML = `<span>${esc(t('已包含 {n} 个目录', { n: state.skippedCount }))}</span>
      <span class="dim">${esc(state.skipped.join('、'))}</span>
      <button class="link" data-search-reveal="1">${esc(t('收起'))}</button>`;
    return;
  }
  el.innerHTML = `<span>${t('已跳过 <b>{n}</b> 个目录', { n: state.skippedCount })}</span>
    <span class="dim">${esc(state.skipped.join('、'))}</span>
    <button class="link" data-search-reveal="1">${esc(t('显示这些目录'))}</button>`;
}

/** 重画单个面板：表头 + 行。设置面板自带静态内容，不参与行重绘。 */
export function paintPane(pageId: string): void {
  const page = pageById(ws(), pageId);
  if (!isDirPage(page)) return;
  if (viewOf(pageId).search) {
    paintSkipRow(pageId);
    const searchHead = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"] .head`);
    if (searchHead) searchHead.innerHTML = searchHeadHTML();
    paintRows(pageId);
    return;
  }
  const head = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"] .head`);
  if (head) {
    if (page.mode === 'icons' || page.mode === 'columns') {
      head.style.display = 'none';
      head.innerHTML = '';
    } else {
      head.style.display = '';
      head.innerHTML = headHTML(page);
    }
  }
  paintRows(pageId);
}

export function paintSelection(pageId: string): void {
  const view = viewOf(pageId);
  const el = paneElement(pageId);
  if (!el) return;
  const page = pageById(ws(), pageId);
  // 分栏预览栏跟的是选中的目录：选中一动，要监听的目录集合也跟着变。
  hooks.selectionChanged();
  // 分栏视图里「选中了什么」会决定右边要不要多一栏（选中的那个目录的内容），所以整块重画。
  if (page?.mode === 'columns' && !view.search) {
    paintRows(pageId);
    return;
  }
  // 行上的 data-name 就是它在 sel 里的身份（分栏栏里是名字，列表子行是父路径 + 名字），直接比。
  el.querySelectorAll<HTMLElement>('[data-name]').forEach((node) => {
    node.classList.toggle('sel', view.sel.has(node.dataset.name ?? ''));
  });
}

export function paintFocus(): void {
  const w = ws();
  document.querySelectorAll<HTMLElement>('.pane').forEach((el) => {
    el.classList.toggle('focused', el.dataset.pane === w.focused);
  });
}

/** 焦点面板路径栏在窄面板下的可读性依赖容器宽度，重新挂载时刷新面包屑即可。 */
export function paintPathbar(pageId: string): void {
  const page = pageById(ws(), pageId);
  if (!isDirPage(page)) return;
  // 面板空白是拖放落点：页面在原地导航时不会重建 DOM，目标目录得跟着改。
  const section = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
  if (section) section.dataset.dropDir = page.path;
  const crumbs = document.querySelector(`.pane[data-pane="${pageId}"] .crumbs`);
  if (page && crumbs) crumbs.innerHTML = crumbHTML(page.path);
  const back = document.querySelector<HTMLButtonElement>(`.pane[data-pane="${pageId}"] [data-pact="back"]`);
  const fwd = document.querySelector<HTMLButtonElement>(`.pane[data-pane="${pageId}"] [data-pact="fwd"]`);
  if (page && back && fwd) {
    back.disabled = page.idx === 0;
    fwd.disabled = page.idx >= page.hist.length - 1;
  }
}

let lastToolbarHTML = '';

/**
 * 窗口工具栏：位置固定在内容区顶部，作用对象是焦点面板及其选中项。
 * 可用性依赖焦点与选中项，所以和状态区一起在每次选择/焦点变化后重画。
 */
export function paintToolbar(
  targets: { pageId: string; label: string }[] = [],
  defaultTarget: string | null = null,
): void {
  const el = document.getElementById('wtoolbar');
  // 内容没变就别重写：整块 innerHTML 一换，悬停在那几枚键上的气泡就没了宿主，
  // 一次无关的状态写回（选中、存盘、目录刷新）都会把气泡打成闪一下。
  const w = ws();
  const page = pageById(w, w.focused);
  if (!el || !page) return;
  const view = viewOf(page.id);
  const search = Boolean(view.search);
  const picked = search ? selectedEntries(page, view) : [];
  // 编辑页的工具组只在读得进来时给：读不进来 / 还在读时摆一排点了没反应的键，不如不摆。
  const editorView = page.kind === 'editor' || page.kind === 'scratch' ? editorViewState(page) : undefined;
  const editorTools = editorView && !editorView.loading && !editorView.block
    ? {
        mode: editorView.mode,
        dirty: editorView.dirty,
        outline: editorOutlineOpen(page.id),
        scratchType: page.kind === 'scratch' ? (page.scratchType ?? 'md') : undefined,
      }
    : undefined;
  const html = toolbarHTML({
    page,
    trash: page.kind === 'dir' && isTrashPath(page.path),
    // 搜索态按结果行换算选中（行身份是路径）；目录态直接用选中集。
    sel: search ? picked.length : view.sel.size,
    clip: clipCount(store.clipboard, store.systemClip),
    // 搬运可用性与菜单同源：只算当前面板区里的目录面板，设置页不算目标。
    hasTarget: targets.length > 0,
    showHidden: store.showHidden,
    inspector: inspectorOpen(),
    panes: paneCount(w),
    open: isOpen(w, page.id),
    pinTaken: w.pages.some((other) => other.pinned && other.pinPath === page.path),
    // 搜索态按选中项判断「对象是不是目录」，目录结果才没有重命名。
    leadIsDir: search ? picked.length === 1 && isDirEntry(picked[0]) : page.kind === 'dir',
    leadIsText: false,
    search,
    terminal: activeApp('terminal', store.terminalApp)?.name ?? '',
    editor: activeApp('editor', store.editorApp)?.name ?? '',
    dark: isDark(),
    theme: store.theme,
    translateEnabled: store.translateEnabled,
    translatable: 0,
    targets,
    defaultTarget,
    // Agent 页的刷新键跟原来面板头一样：对话里一条都没有时灰着。
    agentEmpty: page.kind === 'agent' ? conversationOf(page.id).items.length === 0 : false,
    editorTools,
    hosts: page.kind === 'hosts' ? hostsTools(page.id) : undefined,
    shell: page.kind === 'shell' ? shellTools() : undefined,
    empty: page.kind === 'dir' && view.entries.length === 0,
  });
  if (html === lastToolbarHTML && el.childElementCount > 0) return;
  lastToolbarHTML = html;
  el.innerHTML = html;
  collapseToolbar(el);
}

/**
 * 窄窗让位：先全部放出来，量工具栏这条自己装不装得下；装不下就按 data-retire 从低到高逐项收起。
 * 一项都不剩的组连胶囊一起收掉。右端便签 / Agent / 搜索与收起态的展开键没有 data-retire，永远不退。
 *
 * 旧版是一组写死的 container query 阈值，量着默认按钮定的；工具栏可编辑之后按钮集变了，
 * 阈值必然对不上，所以改成运行时量宽（窗口 / 侧栏 / 图标主题变化都走同一个入口）。
 */
export function collapseToolbar(el: HTMLElement): void {
  // 上下栏藏起来时工具栏不排版，量出来全是 0；等它重新可见，ResizeObserver 会再叫一次。
  if (!el.clientWidth) return;
  el.querySelectorAll<HTMLElement>('[data-retire]').forEach((node) => {
    node.style.display = '';
  });
  el.querySelectorAll<HTMLElement>('.tg[data-g]').forEach((node) => {
    node.style.display = '';
  });

  const levels = [
    ...new Set(
      [...el.querySelectorAll<HTMLElement>('[data-retire]')]
        .map((node) => Number(node.dataset.retire) || 0)
        .filter((level) => level > 0),
    ),
  ].sort((a, b) => a - b);

  const fits = () => el.scrollWidth <= el.clientWidth + 1;
  for (const level of levels) {
    if (fits()) break;
    el.querySelectorAll<HTMLElement>(`[data-retire="${level}"]`).forEach((node) => {
      node.style.display = 'none';
    });
    // 组里的项全被收起时，胶囊本身也不占位
    el.querySelectorAll<HTMLElement>('.tg[data-g]').forEach((group) => {
      const visible = [...group.querySelectorAll<HTMLElement>('[data-item]')].some(
        (node) => node.style.display !== 'none',
      );
      group.style.display = visible ? '' : 'none';
    });
  }
}

let collapseFrame = 0;

/** 窗口 / 侧栏 / 图标主题改变工具栏宽度时重新让位；一帧只量一次。 */
export function wireToolbarCollapse(): void {
  const el = document.getElementById('wtoolbar');
  if (!el || typeof ResizeObserver === 'undefined') return;
  new ResizeObserver(() => {
    if (collapseFrame) return;
    collapseFrame = requestAnimationFrame(() => {
      collapseFrame = 0;
      collapseToolbar(el);
    });
  }).observe(el);
}
