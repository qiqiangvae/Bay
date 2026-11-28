import './style.css';
import { ACTIONS, TOOLBAR_ACTIONS, actionLabel, type ActionCtx, type ActionId } from './actions';
import { askConflict, helpVisible, resetConfirmVisible, showHelp, showResetConfirm, toast } from './dialogs';
import { baseName, expand, isWithin, joinPath, parentOf, pretty, samePath } from './format';
import { events, ipc } from './ipc';
import { paneIds, removeAt, splitAt } from './layout';
import { HEAD_H, ROW_H, visibleEntries } from './list';
import { closeMenu, menuOpen, showMenu, wireMenus, type MenuEntry } from './menus';
import { paintFocus, paintPane, paintPathbar, paintRows, paintSelection, paintToolbar, renderPanes } from './panes';
import { renderSidebar, renderStatus, type RunningOp } from './sidebar';
import { applySetting, paintSettingsControls, resetAll, revealStateFile, setAppInfo, toggleSetting } from './settings';
import {
  applyDirChunk,
  applyDirEnd,
  applyTheme,
  defaultWorkspaces,
  forgetRequest,
  hooks,
  loadPage,
  pageDefaults,
  pageForRequest,
  pruneViews,
  reloadMatching,
  restoreState,
  scheduleReload,
  scheduleSave,
  showHiddenFiles,
  store,
  toFsError,
  viewOf,
  ws,
} from './state';
import type { Entry, OpConflict, OpDone, OpProgress, OpRequest, Page, SortKey, Workspace } from './types';
import {
  COLOR_NAME,
  PALETTE,
  closePage as closePageAction,
  isSettingsPage,
  openSettings as openSettingsAction,
  closePane as closePaneAction,
  duplicateWorkspace as duplicateWorkspaceAction,
  ensureInvariants,
  focusedPage,
  isDisplayed,
  makeWorkspace,
  newPageInFocused,
  pageById,
  pinPage,
  pinPath as pinPathAction,
  setFocus,
  splitFocused as splitFocusedAction,
  showPage as showPageAction,
  splitToPage as splitToPageAction,
  splitToPath as splitToPathAction,
  newPageWithPath,
  toSinglePane,
  transferTarget,
  unpinPage,
} from './workspace';

/* ============================== 状态与渲染 ============================== */

function w(): Workspace {
  return ws();
}

function pageOf(pageId: string): Page | undefined {
  return pageById(w(), pageId);
}

function currentPage(): Page | undefined {
  return focusedPage(w());
}

/** 页面在提示文案里的称呼：设置页没有目录名。 */
function pageLabel(page: Page): string {
  return page.kind === 'settings' ? '设置' : pretty(page.path, store.home);
}

let running: RunningOp | null = null;

function renderStatusBar(): void {
  renderStatus(running);
  // 工具栏按钮的可用性跟着焦点面板与选中项走，选择/焦点变化都会落到这里
  paintToolbar();
}

function renderAll(): void {
  document.getElementById('win')?.classList.toggle('rail', store.rail);
  renderSidebar();
  renderPanes();
  ensureListings();
  syncWatchers();
  renderStatusBar();
  scheduleSave();
}

function ensureListings(): void {
  for (const pageId of paneIds(w().layout)) {
    const page = pageOf(pageId);
    if (!page || page.kind === 'settings') continue;
    const view = viewOf(pageId);
    if (!view.loading && !view.loaded) loadPage(pageId);
  }
}

const watched = new Set<string>();

function syncWatchers(): void {
  const want = new Set<string>();
  for (const pageId of paneIds(w().layout)) {
    const page = pageOf(pageId);
    if (page && page.kind === 'dir') want.add(page.path);
  }
  for (const path of [...watched]) {
    if (!want.has(path)) {
      watched.delete(path);
      void ipc.unwatch(path).catch(() => {});
    }
  }
  for (const path of want) {
    if (!watched.has(path)) {
      watched.add(path);
      void ipc.watch(path).catch(() => {});
    }
  }
}

function repairFocus(target: Workspace): void {
  const ids = paneIds(target.layout);
  if (!ids.includes(target.focused)) target.focused = ids[0];
  if (!ids.includes(target.prevFocus)) target.prevFocus = target.focused;
}

/** 新创建的条目在目标面板里选中；⌘⇧N 之后直接进入重命名。 */
const pendingSelect = new Map<string, { name: string; rename?: boolean }>();

function onListingChanged(pageId: string): void {
  const view = viewOf(pageId);
  if (!view.loaded) {
    paintRows(pageId);
    renderStatusBar();
    return;
  }
  const pending = pendingSelect.get(pageId);
  if (pending) {
    pendingSelect.delete(pageId);
    view.sel = new Set([pending.name]);
    scrollToName(pageId, pending.name);
  } else {
    for (const name of [...view.sel]) {
      if (!view.entries.some((entry) => entry.name === name)) view.sel.delete(name);
    }
  }
  paintPane(pageId);
  if (pending) {
    paintSelection(pageId);
    if (pending.rename) startRename(pageId, pending.name);
  }
  renderStatusBar();
}

function displayedPagesFor(dir: string): string[] {
  const out: string[] = [];
  for (const pageId of paneIds(w().layout)) {
    const page = pageOf(pageId);
    if (page && samePath(page.path, dir)) out.push(pageId);
  }
  return out;
}

function reloadByPath(dir: string): void {
  for (const pageId of displayedPagesFor(dir)) scheduleReload(pageId);
}

function scrollToName(pageId: string, name: string): void {
  const page = pageOf(pageId);
  const listEl = document.querySelector<HTMLElement>(`.list[data-list="${pageId}"]`);
  if (!page || !listEl) return;
  const index = visibleEntries(page, viewOf(pageId)).findIndex((entry) => entry.name === name);
  if (index < 0) return;
  const top = index * ROW_H + HEAD_H;
  if (top < listEl.scrollTop + HEAD_H || top + ROW_H > listEl.scrollTop + listEl.clientHeight) {
    listEl.scrollTop = Math.max(0, top - listEl.clientHeight / 2);
    viewOf(pageId).scroll = listEl.scrollTop;
  }
  paintRows(pageId);
}

/* ============================== 导航 ============================== */

function clearSearchInput(pageId: string): void {
  const input = document.querySelector<HTMLInputElement>(`.searchbox input[data-search="${pageId}"]`);
  if (input) input.value = '';
}

function jumpToHistory(page: Page, pageId: string): void {
  page.path = page.hist[page.idx];
  const view = viewOf(pageId);
  view.sel.clear();
  view.anchor = undefined;
  view.query = '';
  view.scroll = 0;
  clearSearchInput(pageId);
  loadPage(pageId);
  paintPathbar(pageId);
  renderSidebar();
  renderStatusBar();
  syncWatchers();
  scheduleSave();
}

function navigate(pageId: string, path: string, options: { force?: boolean } = {}): void {
  const page = pageOf(pageId);
  if (!page || page.kind === 'settings') return;
  if (page.path === path && !options.force) {
    viewOf(pageId).sel.clear();
    paintSelection(pageId);
    renderStatusBar();
    return;
  }
  page.path = path;
  page.hist = page.hist.slice(0, page.idx + 1);
  page.hist.push(path);
  page.idx = page.hist.length - 1;
  jumpToHistory(page, pageId);
}

function goBack(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.idx <= 0) return;
  page.idx -= 1;
  jumpToHistory(page, pageId);
}

function goForward(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.idx >= page.hist.length - 1) return;
  page.idx += 1;
  jumpToHistory(page, pageId);
}

function goUp(pageId: string): void {
  const page = pageOf(pageId);
  if (page) navigate(pageId, parentOf(page.path));
}

async function goTo(input: string): Promise<boolean> {
  const raw = input.trim();
  if (!raw) return false;
  const page = currentPage();
  if (!page) return false;
  if (page.kind === 'settings') {
    toast('设置页没有目录，先切到一个目录标签');
    return false;
  }
  let path: string;
  if (raw === '~' || raw.startsWith('~/')) path = expand(raw, store.home);
  else if (raw.startsWith('/')) path = raw.replace(/\/+$/, '') || '/';
  else path = joinPath(page.path, raw);
  const ok = await ipc.isDir(path).catch(() => false);
  if (!ok) {
    toast(`路径不存在：${pretty(path, store.home)}`);
    return false;
  }
  navigate(w().focused, path);
  return true;
}

/* ============================== 选择与打开 ============================== */

function findEntry(pageId: string, name: string): Entry | undefined {
  return viewOf(pageId).entries.find((entry) => entry.name === name);
}

function openEntry(pageId: string, name: string): void {
  const page = pageOf(pageId);
  const entry = findEntry(pageId, name);
  if (!page || !entry) return;
  if (entry.kind === 'dir' && !entry.isBundle) {
    navigate(pageId, entry.path);
    return;
  }
  if (entry.kind === 'symlink' && entry.targetIsDir) {
    navigate(pageId, entry.path);
    return;
  }
  void ipc.openPath(entry.path).catch((error) => toast(toFsError(error).message));
}

function selectEntry(pageId: string, name: string, modifiers: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean }): void {
  const page = pageOf(pageId);
  if (!page) return;
  const view = viewOf(pageId);
  const names = visibleEntries(page, view).map((entry) => entry.name);
  const anchor = view.anchor;
  if (modifiers.shiftKey && anchor && names.includes(anchor)) {
    const a = names.indexOf(anchor);
    const b = names.indexOf(name);
    const [start, end] = a < b ? [a, b] : [b, a];
    view.sel = new Set(names.slice(start, end + 1));
  } else if (modifiers.metaKey || modifiers.ctrlKey) {
    if (view.sel.has(name)) view.sel.delete(name);
    else view.sel.add(name);
    view.anchor = name;
  } else {
    view.sel = new Set([name]);
    view.anchor = name;
  }
  paintSelection(pageId);
  renderStatusBar();
}

function clearSelection(pageId: string): void {
  const view = viewOf(pageId);
  if (!view.sel.size) return;
  view.sel.clear();
  paintSelection(pageId);
  renderStatusBar();
}

function moveSelection(delta: number): void {
  const pageId = w().focused;
  const page = pageOf(pageId);
  if (!page) return;
  const view = viewOf(pageId);
  const items = visibleEntries(page, view);
  if (!items.length) return;
  const first = view.sel.size ? [...view.sel][0] : '';
  const current = items.findIndex((entry) => entry.name === first);
  // 没有选中时，向下从第一项开始；向上停在第一项。
  const base = current < 0 ? (delta > 0 ? -1 : 0) : current;
  const at = Math.max(0, Math.min(items.length - 1, base + delta));
  const name = items[at].name;
  view.sel = new Set([name]);
  view.anchor = name;
  const listEl = document.querySelector<HTMLElement>(`.list[data-list="${pageId}"]`);
  if (listEl) {
    const top = at * ROW_H + HEAD_H;
    if (top < listEl.scrollTop + HEAD_H) listEl.scrollTop = Math.max(0, top - HEAD_H);
    else if (top + ROW_H > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = top + ROW_H - listEl.clientHeight;
    view.scroll = listEl.scrollTop;
  }
  paintRows(pageId);
  paintSelection(pageId);
  renderStatusBar();
}

function firstName(pageId: string): string | null {
  const page = pageOf(pageId);
  const view = viewOf(pageId);
  if (!page || !view.sel.size) return null;
  const names = new Set(visibleEntries(page, view).map((entry) => entry.name));
  for (const name of view.sel) if (names.has(name)) return name;
  return null;
}

/* ============================== 面板与标签 ============================== */

function setPaneFocus(pageId: string): void {
  const target = w();
  if (!isDisplayed(target, pageId) || target.focused === pageId) return;
  setFocus(target, pageId);
  paintFocus();
  renderSidebar();
  renderStatusBar();
  scheduleSave();
}

function splitFocused(dir: 'row' | 'col'): void {
  if (isSettingsPage(currentPage())) {
    toast('设置页不能分栏；需要并排请用标签右键「放到右侧分栏」');
    return;
  }
  const created = splitFocusedAction(w(), dir, store.maxPanes);
  if (!created) {
    toast(`最多 ${store.maxPanes} 个面板`);
    return;
  }
  renderAll();
  toast(dir === 'row' ? '右侧分栏：已复制当前目录' : '下方分栏：已复制当前目录');
}

function newPage(): void {
  if (isSettingsPage(currentPage())) {
    toast('设置页没有当前目录，先在目录标签上按 ⌘T');
    return;
  }
  if (!newPageInFocused(w(), pageDefaults())) return;
  renderAll();
}

/** 在右侧分栏里打开一个目录（新页面，不是复制当前页）。 */
function splitToPathAt(path: string): void {
  const created = splitToPathAction(w(), path, store.maxPanes, pageDefaults());
  if (!created) {
    toast(`最多 ${store.maxPanes} 个面板`);
    return;
  }
  renderAll();
}

function splitToPage(pageId: string): boolean {
  if (!splitToPageAction(w(), pageId, store.maxPanes)) return false;
  renderAll();
  return true;
}

/** 点侧栏标签：已显示就聚焦，未显示就替换焦点面板里的页面。 */
function showPageFromTab(pageId: string): void {
  const target = w();
  if (isDisplayed(target, pageId)) {
    setPaneFocus(pageId);
    return;
  }
  if (showPageAction(target, pageId)) renderAll();
}

/** ⋯（现在是齿轮）/⌘,：打开设置页；每个工作区至多一个，再点就聚焦。 */
function openSettings(): void {
  const result = openSettingsAction(w());
  if (!result) return;
  renderAll();
  if (result.created) toast('设置页已作为临时标签打开');
}

function closePaneOrTab(pageId: string): void {
  // 单面板时 ⌘W 关不掉面板，设置页就直接关标签。
  if (paneIds(w().layout).length > 1 || !isSettingsPage(pageOf(pageId))) {
    closePaneCurrent();
    return;
  }
  closeTab(pageId);
}

function closePaneCurrent(): void {
  const result = closePaneAction(w(), w().focused);
  if (!result) {
    toast('只剩一个面板，无法关闭');
    return;
  }
  pruneViews();
  renderAll();
  if (isSettingsPage(result.removedPage)) {
    toast(result.deletedPage ? '面板已关闭，设置页一并移除' : '面板已关闭，设置页留在侧栏');
  } else {
    toast(result.deletedPage ? '面板已关闭，临时目录页一并移除' : '面板已关闭，固定的目录页留在侧栏');
  }
}

function closeTab(pageId: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  if (page.pinned) {
    toast('固定标签不会随面板关闭，先取消固定');
    return;
  }
  if (!closePageAction(w(), pageId)) {
    toast('至少保留一个目录页');
    return;
  }
  pruneViews();
  renderAll();
}

function toSinglePaneAction(): void {
  if (!toSinglePane(w())) return;
  pruneViews();
  renderAll();
}

function pinCurrent(): void {
  const page = currentPage();
  if (!page) return;
  if (page.pinned) {
    toast('这个标签已经固定在侧栏了');
    return;
  }
  pinPage(w(), page.id);
  renderSidebar();
  scheduleSave();
  toast(`已固定 ${pageLabel(page)}，移到固定区`);
}

function pinTab(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.pinned) return;
  pinPage(w(), pageId);
  renderSidebar();
  scheduleSave();
  toast(`已固定 ${pageLabel(page)}`);
}

function unpinTab(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || !page.pinned) return;
  unpinPage(w(), pageId);
  renderSidebar();
  scheduleSave();
  toast('已取消固定，标签移到临时区');
}

function pinPath(path: string): void {
  pinPathAction(w(), path, pageDefaults());
  renderSidebar();
  scheduleSave();
  toast(`已固定 ${pretty(path, store.home)}`);
}

function revealPath(path: string): void {
  void ipc.reveal(path).catch((error) => toast(toFsError(error).message));
}

/* ============================== 工作区 ============================== */

function switchWorkspace(index: number): void {
  if (index === store.wsIndex || !store.workspaces[index]) return;
  store.wsIndex = index;
  renderAll();
}

function newWorkspace(): void {
  const color = PALETTE[store.wsIndex % PALETTE.length];
  const workspace = makeWorkspace(`工作区 ${store.workspaces.length + 1}`, color, [store.home]);
  store.workspaces.push(workspace);
  store.wsIndex = store.workspaces.length - 1;
  renderAll();
  startWorkspaceRename();
}

function duplicateWorkspace(): void {
  const copy = duplicateWorkspaceAction(w());
  store.workspaces.splice(store.wsIndex + 1, 0, copy);
  store.wsIndex += 1;
  renderAll();
  toast(`已复制为「${copy.name}」`);
}

function deleteWorkspace(): void {
  if (store.workspaces.length <= 1) {
    toast('至少保留一个工作区');
    return;
  }
  store.workspaces.splice(store.wsIndex, 1);
  if (store.wsIndex >= store.workspaces.length) store.wsIndex = store.workspaces.length - 1;
  renderAll();
  toast('工作区已删除');
}

function startWorkspaceRename(): void {
  const nameEl = document.querySelector<HTMLElement>('.ws-name');
  if (!nameEl) return;
  const input = document.createElement('input');
  input.className = 'ren';
  input.value = w().name;
  input.style.fontWeight = '600';
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (save && value) w().name = value;
    renderSidebar();
    scheduleSave();
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
}

/* ============================== 文件操作 ============================== */

type OpMeta = { label: string; sources: string[]; destDir?: string; renameAfter?: boolean };

const opMeta = new Map<string, OpMeta>();
/** 操作可能比 fs_op 回包更快结束，先把 done 存着，拿到 meta 后再收尾。 */
const earlyDone = new Map<string, OpDone>();

async function startOp(op: OpRequest, meta: OpMeta): Promise<void> {
  try {
    const { opId } = await ipc.fsOp(op);
    opMeta.set(opId, meta);
    // 进度可能先于回包到达，补上操作名。
    if (running && running.opId === opId) {
      running.label = meta.label;
      renderStatusBar();
    }
    const early = earlyDone.get(opId);
    if (early) {
      earlyDone.delete(opId);
      finishOp(early, meta);
    }
  } catch (error) {
    toast(toFsError(error).message);
  }
}

function transfer(moving: boolean): void {
  const target = w();
  const page = currentPage();
  if (!page) return;
  if (page.kind === 'settings') {
    toast('设置页没有文件可以搬运');
    return;
  }
  const targetId = transferTarget(target);
  if (!targetId) {
    toast('先用 ⌘D 分栏，再把文件搬过去');
    return;
  }
  const targetPage = pageOf(targetId);
  const view = viewOf(page.id);
  if (!targetPage) return;
  if (targetPage.kind === 'settings') {
    toast('另一个面板是设置页，没有目标目录');
    return;
  }
  if (!view.sel.size) {
    toast('先选中要搬运的项目');
    return;
  }
  if (samePath(page.path, targetPage.path)) {
    toast('两个面板是同一目录');
    return;
  }
  const names = [...view.sel];
  const sources = names.map((name) => joinPath(page.path, name));
  for (const source of sources) {
    if (samePath(targetPage.path, source) || isWithin(targetPage.path, source)) {
      toast('不能把文件夹放进它自己内部');
      return;
    }
  }
  void startOp(
    { kind: moving ? 'move' : 'copy', sources, destDir: targetPage.path, policy: 'ask' },
    { label: moving ? '移动' : '复制', sources, destDir: targetPage.path },
  );
}

function trashSelection(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.kind === 'settings') return;
  const view = viewOf(pageId);
  if (!view.sel.size) {
    toast('先选中要删除的项目');
    return;
  }
  const paths = [...view.sel].map((name) => joinPath(page.path, name));
  void startOp({ kind: 'trash', paths }, { label: '移到废纸篓', sources: paths });
}

function uniqueName(taken: Set<string>, name: string): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 2; n < 10000; n += 1) {
    const candidate = `${stem} ${n}${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
  return name;
}

function newFolder(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.kind === 'settings') return;
  const taken = new Set(viewOf(pageId).entries.map((entry) => entry.name));
  const name = uniqueName(taken, '未命名文件夹');
  void startOp({ kind: 'mkdir', dir: page.path, name }, { label: '新建文件夹', sources: [], destDir: page.path, renameAfter: true });
}

function submitRename(pageId: string, oldName: string, newName: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  if (!newName || newName === oldName) {
    paintPane(pageId);
    return;
  }
  const path = joinPath(page.path, oldName);
  void startOp({ kind: 'rename', path, newName }, { label: '重命名', sources: [path] });
}

function startRename(pageId: string, name: string): void {
  const row = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"] [data-name="${CSS.escape(name)}"]`);
  const label = row?.querySelector<HTMLElement>('.nm, .tname');
  if (!row || !label) return;
  const input = document.createElement('input');
  input.className = 'ren';
  input.value = name;
  label.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (save && value && value !== name) submitRename(pageId, name, value);
    else paintPane(pageId);
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
}

/* ============================== 操作事件 ============================== */

function onOpProgress(progress: OpProgress): void {
  const meta = opMeta.get(progress.opId);
  running = {
    opId: progress.opId,
    label: meta?.label ?? '操作',
    done: progress.done,
    total: progress.total,
    scanning: progress.phase === 'scan',
  };
  renderStatusBar();
}

const conflictQueue: OpConflict[] = [];
let conflictBusy = false;

async function pumpConflicts(): Promise<void> {
  if (conflictBusy) return;
  conflictBusy = true;
  while (conflictQueue.length) {
    const conflict = conflictQueue.shift();
    if (!conflict) continue;
    const answer = await askConflict({
      sourceName: baseName(conflict.source),
      destDir: parentOf(conflict.dest),
      isDir: conflict.isDir,
    });
    await ipc.opResolve(conflict.opId, answer.decision, answer.applyToAll).catch(() => false);
  }
  conflictBusy = false;
}

function onOpConflict(conflict: OpConflict): void {
  if (running && running.opId === conflict.opId) running.scanning = false;
  renderStatusBar();
  conflictQueue.push(conflict);
  void pumpConflicts();
}

function onOpDone(done: OpDone): void {
  if (running?.opId === done.opId) running = null;
  renderStatusBar();
  const meta = opMeta.get(done.opId);
  if (!meta) {
    earlyDone.set(done.opId, done);
    return;
  }
  opMeta.delete(done.opId);
  finishOp(done, meta);
}

function finishOp(done: OpDone, meta: OpMeta): void {
  if (!done.ok) {
    toast(done.cancelled ? `${meta.label}已取消` : (done.error?.message ?? `${meta.label}失败`));
    return;
  }
  if (done.created.length && meta.renameAfter) {
    const created = done.created[0];
    for (const pageId of displayedPagesFor(parentOf(created))) pendingSelect.set(pageId, { name: baseName(created), rename: true });
  } else if (done.created.length) {
    for (const created of done.created) {
      for (const pageId of displayedPagesFor(parentOf(created))) pendingSelect.set(pageId, { name: baseName(created) });
    }
  }
  const dirs = new Set<string>();
  for (const source of meta.sources) dirs.add(parentOf(source));
  if (meta.destDir) dirs.add(meta.destDir);
  for (const created of done.created) dirs.add(parentOf(created));
  for (const dir of dirs) reloadByPath(dir);
  toast(`${meta.label}完成`);
}

/* ============================== 菜单 ============================== */

/* ============================== 动作表驱动 ============================== */

function ctxFor(page: Page): ActionCtx {
  return {
    page,
    sel: viewOf(page.id).sel.size,
    panes: paneIds(w().layout).length,
    maxPanes: store.maxPanes,
    hasTarget: transferTarget(w()) !== null,
    showHidden: store.showHidden,
  };
}

function focusedCtx(): ActionCtx | null {
  const page = currentPage();
  return page ? ctxFor(page) : null;
}

/** 动作表里的定义 → 菜单项；右键菜单与工具栏 ⋯ 菜单都走这里，不各写一遍。 */
function actionItem(id: ActionId, c: ActionCtx): MenuEntry {
  return {
    label: actionLabel(id, c),
    hint: ACTIONS[id].hint,
    disabled: !ACTIONS[id].enabled(c),
    act: () => runAction(id, c.page.id),
  };
}

const DIR_ONLY_ACTIONS: ActionId[] = ['copyPath', 'newFolder', 'rename', 'trash', 'copyTo', 'moveTo', 'view', 'sort', 'splitRow', 'splitCol'];

function runAction(id: ActionId, pageId: string = w().focused, anchor?: HTMLElement): void {
  const page = pageOf(pageId);
  if (!page) return;
  // 设置页没有目录、条目与视图，目录类动作直接忽略（工具栏已置灰，这里是键盘入口的兜底）。
  if (page.kind === 'settings' && DIR_ONLY_ACTIONS.includes(id)) return;
  switch (id) {
    case 'copyPath':
      copyPaths(pageId);
      return;
    case 'newFolder':
      newFolder(pageId);
      return;
    case 'rename': {
      const name = firstName(pageId);
      if (name) startRename(pageId, name);
      return;
    }
    case 'trash':
      trashSelection(pageId);
      return;
    case 'copyTo':
      transfer(false);
      return;
    case 'moveTo':
      transfer(true);
      return;
    case 'splitRow':
      splitFocused('row');
      return;
    case 'splitCol':
      splitFocused('col');
      return;
    case 'view':
      page.mode = page.mode === 'list' ? 'icons' : 'list';
      paintPane(pageId);
      renderStatusBar();
      scheduleSave();
      return;
    case 'sort':
      openSortMenu(anchor ?? document.querySelector<HTMLElement>('#wtoolbar [data-wact="sort"]'));
      return;
    case 'hidden':
      showHiddenFiles(!store.showHidden);
      paintSettingsControls();
      renderStatusBar();
      return;
  }
}

/** 复制路径：有选中就复制选中项，没有就复制当前目录。走 execCommand 而不是 Clipboard API，WKWebView 里更稳。 */
function copyPaths(pageId: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  const names = [...viewOf(pageId).sel];
  const paths = names.length ? names.map((name) => joinPath(page.path, name)) : [page.path];
  const area = document.createElement('textarea');
  area.value = paths.join('\n');
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.left = '-1000px';
  document.body.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) {
    toast('复制失败');
    return;
  }
  toast(paths.length > 1 ? `已复制 ${paths.length} 条路径` : `已复制路径 ${pretty(paths[0], store.home)}`);
}

function openSortMenu(anchor: HTMLElement | null): void {
  const rect = anchor?.getBoundingClientRect();
  if (rect) sortMenu(w().focused, rect.left - 60, rect.bottom + 4);
}

/** 工具栏尾部的 ⋯：窄窗时被撤下去的动作也从这里进。 */
function moreMenu(anchor: HTMLElement): void {
  const c = focusedCtx();
  if (!c) return;
  const rect = anchor.getBoundingClientRect();
  showMenu(rect.right - 210, rect.bottom + 4, TOOLBAR_ACTIONS.map((id) => actionItem(id, c)));
}

function rowMenu(pageId: string, name: string, x: number, y: number): void {
  const page = pageOf(pageId);
  const entry = findEntry(pageId, name);
  if (!page) return;
  const targetId = transferTarget(w());
  const candidate = targetId ? pageOf(targetId) : undefined;
  const targetPage = candidate && candidate.kind === 'dir' ? candidate : undefined;
  const targetName = targetPage ? baseName(targetPage.path) : '';
  const dirLike = entry ? entry.kind === 'dir' || (entry.kind === 'symlink' && entry.targetIsDir) : false;
  const c = ctxFor(page);
  const items: MenuEntry[] = [
    { label: '打开', hint: '↵', act: () => openEntry(pageId, name) },
    { label: '在新目录页中打开', act: () => newPageAtPath(joinPath(page.path, name)) },
    { label: '在右侧分栏中打开', hint: '⌘D', act: () => splitToPathAt(joinPath(page.path, name)) },
    { sep: true },
    {
      label: targetPage ? `复制到「${targetName}」` : '复制到另一个面板',
      hint: 'F5',
      disabled: !targetPage,
      act: () => runAction('copyTo', pageId),
    },
    {
      label: targetPage ? `移动到「${targetName}」` : '移动到另一个面板',
      hint: 'F6',
      disabled: !targetPage,
      act: () => runAction('moveTo', pageId),
    },
    { sep: true },
    actionItem('rename', c),
    ...(dirLike ? [{ label: '固定到侧边栏', act: () => pinPath(joinPath(page.path, name)) } as MenuEntry] : []),
    { label: '在 Finder 中显示', act: () => revealPath(joinPath(page.path, name)) },
    { sep: true },
    actionItem('trash', c),
  ];
  showMenu(x, y, items);
}

function newPageAtPath(path: string): void {
  if (!newPageWithPath(w(), path, pageDefaults())) return;
  renderAll();
}

/** 面板菜单只管这一格：显示方式、切分、隐藏文件这些窗口级动作在窗口工具栏。 */
function paneMenu(pageId: string, x: number, y: number): void {
  const page = pageOf(pageId);
  if (!page) return;
  const c = ctxFor(page);
  if (page.kind === 'settings') {
    // 设置页没有目录与选中项，面板菜单只留面板级动作。
    showMenu(x, y, [
      { label: '单栏', disabled: c.panes <= 1, act: () => toSinglePaneAction() },
      { sep: true },
      { label: '快捷键与说明', act: () => showHelp(true) },
    ]);
    return;
  }
  const items: MenuEntry[] = [
    { label: '新建目录页', hint: '⌘T', act: () => newPage() },
    actionItem('newFolder', c),
    { sep: true },
    { label: '单栏', disabled: c.panes <= 1, act: () => toSinglePaneAction() },
    { sep: true },
    { label: page.pinned ? '取消固定当前目录' : '固定当前目录', act: () => (page.pinned ? unpinTab(page.id) : pinCurrent()) },
    { label: '在 Finder 中显示', act: () => revealPath(page.path) },
    { label: '关闭面板', hint: '⌘W', disabled: c.panes <= 1, act: () => closePaneCurrent() },
  ];
  showMenu(x, y, items);
}

function tabMenu(pageId: string, x: number, y: number): void {
  const page = pageOf(pageId);
  if (!page) return;
  const items: MenuEntry[] = [
    { label: '在当前面板打开', act: () => showPageFromTab(pageId) },
    {
      label: '放到右侧分栏',
      disabled: isDisplayed(w(), pageId) || paneIds(w().layout).length >= store.maxPanes,
      act: () => splitToPage(pageId),
    },
    { sep: true },
  ];
  if (page.pinned) items.push({ label: '取消固定', act: () => unpinTab(pageId) });
  else items.push({ label: '固定到侧边栏', act: () => pinTab(pageId) }, { label: '关闭标签', act: () => closeTab(pageId) });
  if (page.pinned && page.kind === 'dir') items.push({ label: '在 Finder 中显示', act: () => revealPath(page.path) });
  showMenu(x, y, items);
}

function sortMenu(pageId: string, x: number, y: number): void {
  const page = pageOf(pageId);
  if (!page) return;
  const entry = (key: SortKey, label: string): MenuEntry => ({
    label: `${page.sort.key === key ? '✓ ' : '　'}${label}`,
    act: () => toggleSort(pageId, key),
  });
  showMenu(x, y, [entry('name', '按名称'), entry('mtime', '按修改日期'), entry('size', '按大小'), entry('kind', '按种类')]);
}

function toggleSort(pageId: string, key: SortKey): void {
  const page = pageOf(pageId);
  if (!page) return;
  page.sort = page.sort.key === key ? { key, dir: page.sort.dir === 1 ? -1 : 1 } : { key, dir: 1 };
  paintPane(pageId);
  renderStatusBar();
  scheduleSave();
}

function workspaceMenu(x: number, y: number): void {
  const current = w();
  const items: MenuEntry[] = [
    { label: '重命名工作区', act: () => startWorkspaceRename() },
    { label: '复制工作区', act: () => duplicateWorkspace() },
    { label: '新建工作区', act: () => newWorkspace() },
    { sep: true },
    ...PALETTE.map(
      (color): MenuEntry => ({
        label: `${current.color === color ? '✓ ' : '　'}配色 · ${COLOR_NAME[color]}`,
        act: () => {
          current.color = color;
          renderSidebar();
          scheduleSave();
        },
      }),
    ),
    { sep: true },
    { label: '删除工作区', disabled: store.workspaces.length <= 1, act: () => deleteWorkspace() },
  ];
  showMenu(x, y, items);
}

/* ============================== DOM 事件 ============================== */

function paneIdOf(element: Element | null): string | null {
  return element?.closest<HTMLElement>('.pane')?.dataset.pane ?? null;
}

function pathAction(pageId: string, action: string, anchor: HTMLElement): void {
  if (action === 'back') goBack(pageId);
  else if (action === 'fwd') goForward(pageId);
  else if (action === 'more') {
    const rect = anchor.getBoundingClientRect();
    paneMenu(pageId, rect.left - 150, rect.bottom + 4);
  }
}

const dragged = { pageId: null as string | null };

function wireUiEvents(): void {
  document.addEventListener('mousedown', (event) => {
    const pane = (event.target as HTMLElement).closest<HTMLElement>('.pane');
    const pageId = pane?.dataset.pane;
    if (pageId) setPaneFocus(pageId);
  });

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-close]')) {
      showHelp(false);
      return;
    }
    if (target.closest('#help')) {
      showHelp(false);
      return;
    }

    const settingBtn = target.closest<HTMLElement>('.setbody [data-set]');
    if (settingBtn) {
      if (applySetting(settingBtn.dataset.set ?? '', settingBtn.dataset.value ?? '')) renderAll();
      return;
    }
    const switchBtn = target.closest<HTMLElement>('.setbody [data-toggle]');
    if (switchBtn) {
      toggleSetting(switchBtn.dataset.toggle ?? '');
      // 隐藏文件开关会改窗口工具栏那枚按钮的文案
      renderStatusBar();
      return;
    }
    const closePaneBtn = target.closest<HTMLElement>('[data-closepane]');
    if (closePaneBtn) {
      closeTab(closePaneBtn.dataset.closepane ?? '');
      return;
    }
    if (target.closest('[data-reveal-state]')) {
      revealStateFile();
      return;
    }
    if (target.closest('[data-reset-state]')) {
      showResetConfirm(true);
      return;
    }
    if (target.closest('[data-help]')) {
      showHelp(true);
      return;
    }
    if (target.closest('[data-reset-no]')) {
      showResetConfirm(false);
      return;
    }
    if (target.closest('[data-reset-yes]')) {
      showResetConfirm(false);
      void resetAll().then((ok) => toast(ok ? '已恢复默认设置，重启 QExp 生效' : '重置失败'));
      return;
    }
    if (target.closest('#reset') && !target.closest('.card')) {
      showResetConfirm(false);
      return;
    }

    const wsButton = target.closest<HTMLElement>('[data-ws]');
    if (wsButton) {
      const value = wsButton.dataset.ws ?? '';
      if (value === 'new') newWorkspace();
      else switchWorkspace(Number(value));
      return;
    }

    const toolbarButton = target.closest<HTMLElement>('[data-wact]');
    if (toolbarButton) {
      const action = toolbarButton.dataset.wact ?? '';
      if (action === 'more') moreMenu(toolbarButton);
      else if (action in ACTIONS) runAction(action as ActionId, w().focused, toolbarButton);
      return;
    }

    const actionEl = target.closest<HTMLElement>('[data-act]');
    if (actionEl) {
      const action = actionEl.dataset.act;
      const rect = actionEl.getBoundingClientRect();
      if (action === 'rail') {
        store.rail = true;
        renderAll();
      } else if (action === 'expand') {
        store.rail = false;
        renderAll();
      } else if (action === 'wsmenu') {
        workspaceMenu(rect.left, rect.bottom + 4);
      } else if (action === 'settings') {
        openSettings();
      }
      return;
    }

    const cancelButton = target.closest<HTMLElement>('[data-op-cancel]');
    if (cancelButton) {
      const opId = cancelButton.dataset.opCancel;
      if (opId) void ipc.opCancel(opId).catch(() => {});
      return;
    }

    const closeButton = target.closest<HTMLElement>('.pageclose');
    if (closeButton) {
      closeTab(closeButton.dataset.closepage ?? '');
      return;
    }
    if (target.closest('[data-newpage]')) {
      newPage();
      return;
    }
    if (target.closest('[data-pin-current]')) {
      pinCurrent();
      return;
    }
    const pageItem = target.closest<HTMLElement>('.page-item');
    if (pageItem?.dataset.page) {
      showPageFromTab(pageItem.dataset.page);
      return;
    }
    // 位置区的快捷位置与挂载卷都只做一件事：在焦点面板打开它的路径。
    const location = target.closest<HTMLElement>('[data-volume],[data-loc]');
    const locationPath = location?.dataset.volume ?? location?.dataset.loc;
    if (locationPath) {
      navigate(w().focused, locationPath);
      return;
    }
    const crumb = target.closest<HTMLElement>('[data-crumb]');
    if (crumb?.dataset.crumb) {
      const pageId = paneIdOf(crumb);
      if (pageId) navigate(pageId, crumb.dataset.crumb);
      return;
    }
    const paneAction = target.closest<HTMLElement>('[data-pact]');
    if (paneAction) {
      const pageId = paneIdOf(paneAction);
      if (pageId) pathAction(pageId, paneAction.dataset.pact ?? '', paneAction);
      return;
    }
    const sortHead = target.closest<HTMLElement>('[data-sort]');
    if (sortHead?.dataset.sort) {
      const pageId = paneIdOf(sortHead);
      if (pageId) toggleSort(pageId, sortHead.dataset.sort as SortKey);
      return;
    }
    const row = target.closest<HTMLElement>('.row, .tile');
    if (row?.dataset.name) {
      const pageId = paneIdOf(row);
      if (pageId) {
        selectEntry(pageId, row.dataset.name, event);
        setPaneFocus(pageId);
      }
      return;
    }
    if (target.closest('.list')) {
      const pageId = paneIdOf(target.closest('.pane'));
      if (pageId) clearSelection(pageId);
    }
  });

  document.addEventListener('dblclick', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('.ws-name')) {
      startWorkspaceRename();
      return;
    }
    const row = target.closest<HTMLElement>('.row, .tile');
    if (row?.dataset.name) {
      const pageId = paneIdOf(row);
      if (pageId) openEntry(pageId, row.dataset.name);
    }
  });

  document.addEventListener('contextmenu', (event) => {
    const target = event.target as HTMLElement;
    const pageItem = target.closest<HTMLElement>('.page-item');
    if (pageItem?.dataset.page) {
      event.preventDefault();
      tabMenu(pageItem.dataset.page, event.clientX, event.clientY);
      return;
    }
    const row = target.closest<HTMLElement>('.row, .tile');
    if (row?.dataset.name) {
      const pageId = paneIdOf(row);
      if (!pageId) return;
      event.preventDefault();
      setPaneFocus(pageId);
      if (!viewOf(pageId).sel.has(row.dataset.name)) selectEntry(pageId, row.dataset.name, {});
      rowMenu(pageId, row.dataset.name, event.clientX, event.clientY);
      return;
    }
    const pane = target.closest<HTMLElement>('.pane');
    if (pane?.dataset.pane) {
      event.preventDefault();
      paneMenu(pane.dataset.pane, event.clientX, event.clientY);
    }
  });

  document.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    if (!input.classList.contains('search')) return;
    const pageId = input.dataset.search;
    if (!pageId) return;
    viewOf(pageId).query = input.value;
    paintRows(pageId);
    renderStatusBar();
  });

  document.addEventListener(
    'scroll',
    (event) => {
      const el = event.target as HTMLElement;
      if (!el.classList?.contains('list')) return;
      const pageId = el.dataset.list;
      if (!pageId) return;
      viewOf(pageId).scroll = el.scrollTop;
      scheduleRowsRepaint(pageId);
    },
    true,
  );

  document.addEventListener('dragstart', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.page-item');
    if (!item?.dataset.page) return;
    dragged.pageId = item.dataset.page;
    item.classList.add('dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', item.dataset.page);
    }
  });
  document.addEventListener('dragover', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.page-item');
    if (!item || !dragged.pageId || item.dataset.page === dragged.pageId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.page-item.drop').forEach((node) => node.classList.remove('drop'));
    item.classList.add('drop');
  });
  document.addEventListener('dragleave', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.page-item');
    item?.classList.remove('drop');
  });
  document.addEventListener('drop', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.page-item');
    if (!item?.dataset.page || !dragged.pageId) return;
    event.preventDefault();
    const target = item.dataset.page;
    const source = dragged.pageId;
    dragged.pageId = null;
    dragMerge(target, source);
  });
  document.addEventListener('dragend', () => {
    dragged.pageId = null;
    document.querySelectorAll('.page-item').forEach((node) => node.classList.remove('dragging', 'drop'));
  });

  document.getElementById('goto')?.addEventListener('keydown', (event) => {
    const input = event.target as HTMLInputElement;
    if (event.key === 'Enter') {
      event.preventDefault();
      void goTo(input.value).then((ok) => {
        if (!ok) return;
        input.value = '';
        input.blur();
      });
    } else if (event.key === 'Escape') {
      event.preventDefault();
      input.value = '';
      input.blur();
    }
  });

  document.addEventListener('keydown', onKeyDown);
}

const rowsRaf = new Set<string>();

function scheduleRowsRepaint(pageId: string): void {
  if (rowsRaf.has(pageId)) return;
  rowsRaf.add(pageId);
  requestAnimationFrame(() => {
    rowsRaf.delete(pageId);
    paintRows(pageId);
  });
}

function dragMerge(targetId: string, sourceId: string): void {
  if (targetId === sourceId) return;
  const target = w();
  const targetPage = pageOf(targetId);
  const sourcePage = pageOf(sourceId);
  if (!targetPage || !sourcePage) return;
  if (!isDisplayed(target, targetId)) {
    if (!splitToPage(targetId)) return;
  }
  if (isDisplayed(target, sourceId)) {
    if (paneIds(target.layout).length <= 1) return;
    target.layout = removeAt(target.layout, sourceId) ?? target.layout;
  }
  if (paneIds(target.layout).length >= store.maxPanes) {
    toast(`最多 ${store.maxPanes} 个面板`);
    repairFocus(target);
    renderAll();
    return;
  }
  target.layout = splitAt(target.layout, targetId, 'row', sourceId);
  target.prevFocus = target.focused;
  target.focused = sourceId;
  repairFocus(target);
  renderAll();
  toast(`已并排：${pageLabel(targetPage)} + ${pageLabel(sourcePage)}`);
}

function toggleRail(): void {
  store.rail = !store.rail;
  renderAll();
}

function onKeyDown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement;
  const inInput = target.matches?.('input, textarea');
  if (event.key === 'Escape') {
    if (menuOpen()) {
      closeMenu();
      return;
    }
    if (helpVisible()) {
      showHelp(false);
      return;
    }
    if (resetConfirmVisible()) {
      showResetConfirm(false);
      return;
    }
    if (inInput) {
      (target as HTMLInputElement).blur();
      return;
    }
    clearSelection(w().focused);
    return;
  }
  if (inInput) return;

  const pageId = w().focused;
  const meta = event.metaKey || event.ctrlKey;
  if (meta) {
    const key = event.key.toLowerCase();
    if (event.code === 'Comma') openSettings();
    else if (event.shiftKey && key === 'd') splitFocused('col');
    else if (event.shiftKey && key === 'n') newFolder(pageId);
    else if (event.shiftKey && key === 'c') runAction('copyPath', pageId);
    else if (event.shiftKey && event.code === 'Period') {
      showHiddenFiles(!store.showHidden);
      paintSettingsControls();
      renderStatusBar();
    }
    else if (event.code === 'Backslash') toggleRail();
    else if (key === 'd') splitFocused('row');
    else if (/^[1-9]$/.test(key)) switchWorkspace(Number(key) - 1);
    else if (key === 't') newPage();
    else if (key === 'w') closePaneOrTab(pageId);
    else if (key === '[') goBack(pageId);
    else if (key === ']') goForward(pageId);
    else if (key === 'arrowup') goUp(pageId);
    else if (key === 'backspace') trashSelection(pageId);
    else if (key === 'k') document.getElementById('goto')?.focus();
    else return;
    event.preventDefault();
    return;
  }

  switch (event.key) {
    case 'ArrowDown':
      moveSelection(1);
      break;
    case 'ArrowUp':
      moveSelection(-1);
      break;
    case 'Enter': {
      const name = firstName(pageId);
      if (name) openEntry(pageId, name);
      break;
    }
    case 'F2': {
      const name = firstName(pageId);
      if (name) startRename(pageId, name);
      break;
    }
    case 'F5':
      transfer(false);
      break;
    case 'F6':
      transfer(true);
      break;
    case '/':
      document.querySelector<HTMLInputElement>(`.searchbox input[data-search="${pageId}"]`)?.focus();
      break;
    default:
      return;
  }
  event.preventDefault();
}

/* ============================== 启动 ============================== */

async function boot(): Promise<void> {
  store.home = await ipc.homeDir();
  store.volumes = await ipc.volumes().catch(() => []);
  store.places = await ipc.places().catch(() => []);
  const saved = await ipc.loadState().catch(() => null);
  const restored = saved ? restoreState(saved) : false;
  if (!restored) store.workspaces = defaultWorkspaces();
  for (const workspace of store.workspaces) ensureInvariants(workspace, store.maxPanes, store.home);
  store.rail = store.railStart;
  applyTheme();
  const info = await ipc.appInfo().catch(() => null);
  if (info) setAppInfo(info);

  hooks.listingChanged = onListingChanged;
  wireMenus();
  wireUiEvents();

  await events.dirChunk((payload) => {
    const pageId = pageForRequest(payload.requestId);
    if (!pageId) return;
    if (String(viewOf(pageId).pendingReq) !== payload.requestId) return;
    applyDirChunk(pageId, payload.entries);
  });
  await events.dirEnd((payload) => {
    const pageId = pageForRequest(payload.requestId);
    if (!pageId) return;
    if (String(viewOf(pageId).pendingReq) !== payload.requestId) return;
    applyDirEnd(pageId, payload.total, payload.error);
    forgetRequest(payload.requestId);
  });
  await events.fsChanged((payload) => reloadMatching(payload.dirs));
  await events.opProgress(onOpProgress);
  await events.opConflict(onOpConflict);
  await events.opDone(onOpDone);

  renderAll();
  scheduleSave();
}

void boot().catch((error) => {
  console.error(error);
  toast(`启动失败：${String(error)}`);
});
