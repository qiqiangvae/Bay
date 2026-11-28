import './style.css';
import { ACTIONS, TOOLBAR_ACTIONS, menuLabel, type ActionCtx, type ActionId } from './actions';
import { askConflict, helpVisible, resetConfirmVisible, showHelp, showResetConfirm, toast } from './dialogs';
import { baseName, expand, isWithin, joinPath, parentOf, pretty, samePath } from './format';
import { events, ipc } from './ipc';
import { HEAD_H, ROW_H, visibleEntries } from './list';
import {
  paneMenu as paneMenuNodes,
  placeMenu as placeMenuNodes,
  rowMenu as rowMenuNodes,
  sortItems,
  tabMenu as tabMenuNodes,
  workspaceMenu as workspaceMenuNodes,
  type MenuContext,
  type MenuNode,
  type MenuRun,
  type MenuTarget,
} from './menu';
import { closeMenu, menuOpen, showMenu, wireMenus, type MenuEntry } from './menus';
import { paintFocus, paintPane, paintPathbar, paintRows, paintSelection, paintToolbar, renderPanes } from './panes';
import { renderSidebar, renderStatus, type RunningOp } from './sidebar';
import { applySetting, paintSettingsControls, resetAll, revealStateFile, setAppInfo, toggleSetting } from './settings';
import {
  applyAppIcon,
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
import type {
  Entry,
  OpConflict,
  OpDone,
  OpProgress,
  OpRequest,
  Page,
  SortKey,
  SpaceColor,
  ViewMode,
  Workspace,
} from './types';
import {
  PALETTE,
  closePage as closePageAction,
  displayedIds,
  duplicateWorkspace as duplicateWorkspaceAction,
  ensureInvariants,
  focusedPage,
  isDisplayed,
  isOpen,
  isSettingsPage,
  makeWorkspace,
  newGroup as newGroupAction,
  openPathInNewGroup as openPathInNewGroupAction,
  openSettings as openSettingsAction,
  openTab as openTabAction,
  pageById,
  paneCount,
  pinPage,
  pinPath as pinPathAction,
  setFocus,
  splitFocused as splitFocusedAction,
  splitToPath as splitToPathAction,
  toSinglePanel,
  transferTarget,
  unpinPage,
  type CloseResult,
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

/** 切面板区 / 切工作区时，重新列一次新露出来的面板目录：不在当前面板区时不监听，缓存可能已经过期。 */
let lastShown = '';

function ensureListings(): void {
  const workspace = w();
  const key = `${store.wsIndex}:${workspace.activeGroup}`;
  const switched = key !== lastShown;
  lastShown = key;
  for (const pageId of displayedIds(workspace)) {
    const page = pageOf(pageId);
    if (!page || page.kind === 'settings') continue;
    const view = viewOf(pageId);
    if (!view.loading && !view.loaded) loadPage(pageId);
    else if (switched && view.loaded) scheduleReload(pageId);
  }
}

const watched = new Set<string>();

/** 只监听当前面板区的面板目录：切面板区时差量 watch/unwatch。 */
function syncWatchers(): void {
  const want = new Set<string>();
  for (const pageId of displayedIds(w())) {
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
  for (const pageId of displayedIds(w())) {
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
    toast('设置页不参与分栏复制；用 ⌘, 可以把它和目录并排');
    return;
  }
  if (!splitFocusedAction(w(), dir)) return;
  renderAll();
  toast(dir === 'row' ? '右侧分栏：在当前面板区复制了当前目录' : '下方分栏：在当前面板区复制了当前目录');
}

/** 在当前面板区切一块面板装一个新目录（目录行右键「在右侧/下方分栏中打开」）。 */
function splitToPathAt(path: string, dir: 'row' | 'col'): void {
  if (!splitToPathAction(w(), path, pageDefaults(), dir)) return;
  renderAll();
}

/** 目录行右键「在新面板区中打开」：新面板区里只有这个目录的临时标签。 */
function openInNewGroupAt(path: string): void {
  if (!openPathInNewGroupAction(w(), path, pageDefaults())) return;
  renderAll();
}

/** 侧栏临时区的「+」：新建一个面板区（里面只有一块面板，复制当前目录），插在当前面板区之后并切过去。 */
function newGroup(): void {
  if (!newGroupAction(w())) {
    toast('设置页没有当前目录，先在一个目录标签上新建面板区');
    return;
  }
  renderAll();
  toast('新建面板区：复制了当前目录，这个面板区里只有这一块面板');
}

/** 点侧栏标签：同区只切焦点，别区整块切过去，已关闭的标签给它新建一个面板区。 */
function openTab(pageId: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  const action = openTabAction(w(), pageId);
  if (!action) return;
  if (action === 'focus') {
    paintFocus();
    renderSidebar();
    renderStatusBar();
    scheduleSave();
    return;
  }
  renderAll();
  if (action === 'open') toast(`已新建面板区并在里面打开「${pageLabel(page)}」`);
}

/** ⋯（现在是齿轮）/⌘,：设置页已打开就切过去聚焦，否则在当前面板区新增一块面板装它。 */
function openSettings(): void {
  const result = openSettingsAction(w());
  if (!result) return;
  renderAll();
  if (result.created) toast('设置页已打开；它和目录并列在当前面板区里');
}

function closeTab(pageId: string): void {
  const result = closePageAction(w(), pageId, store.home);
  if (!result) return;
  pruneViews();
  renderAll();
  toast(closeMessage(result));
}

function closeMessage(result: CloseResult): string {
  if (result.reopened) {
    return result.homeOpened
      ? '标签已关闭；一个标签都不剩，已打开 home 标签'
      : `标签已关闭；面板区没了，已打开「${pageLabel(result.reopened)}」`;
  }
  if (result.removedGroup) return '标签已关闭；面板区空了，已切到另一个面板区';
  if (result.deletedPage) return '标签已关闭，临时标签连同页面一起移除';
  return `标签已关闭，「${pageLabel(result.removedPage)}」留在固定区`;
}

function toSinglePaneAction(): void {
  if (!toSinglePanel(w())) return;
  pruneViews();
  renderAll();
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
  const removed = unpinPage(w(), pageId);
  renderSidebar();
  scheduleSave();
  toast(removed ? '已取消固定；已关闭的标签没有面板可待，直接从侧栏移除' : '已取消固定，标签移到临时区');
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

/** 复制/移动选中的条目：targetId 由菜单指定，缺省用 F5/F6 的目标面板（prevFocus）。 */
function transferTo(moving: boolean, targetId?: string): void {
  const page = currentPage();
  if (!page) return;
  if (page.kind === 'settings') {
    toast('设置页没有文件可以搬运');
    return;
  }
  const id = targetId ?? transferTarget(w());
  if (!id) {
    toast('先用 ⌘D 分栏，再把文件搬过去');
    return;
  }
  const targetPage = pageOf(id);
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

function transfer(moving: boolean): void {
  transferTo(moving);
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

/** 动作表要的上下文：一个页面 + 选中数 + 面板与标签状态。 */
function ctxFor(page: Page): ActionCtx {
  return {
    page,
    sel: viewOf(page.id).sel.size,
    hasTarget: transferTarget(w()) !== null,
    showHidden: store.showHidden,
    panes: paneCount(w()),
    open: isOpen(w(), page.id),
    leadIsDir: page.kind === 'dir',
  };
}

function focusedCtx(): ActionCtx | null {
  const page = currentPage();
  return page ? ctxFor(page) : null;
}

/** 工具栏尾部的 ⋯：动作表原样铺开，保留禁用态（工具栏位置固定，按钮不消失）。 */
function actionItem(id: ActionId, c: ActionCtx): MenuEntry {
  return {
    label: menuLabel(id, c),
    hint: ACTIONS[id].hint,
    disabled: !ACTIONS[id].enabled(c),
    act: () => runAction(id, c.page.id),
  };
}

/** 设置页没有目录、条目与视图：这些动作即使被键盘触发也不做任何事。 */
const DIR_ONLY_ACTIONS: ActionId[] = [
  'copyPath',
  'newFolder',
  'rename',
  'trash',
  'copyTo',
  'moveTo',
  'splitRow',
  'splitCol',
  'view',
  'sort',
  'open',
  'openNewGroup',
  'openSplitRow',
  'openSplitCol',
  'copyName',
  'pinPath',
  'reveal',
  'terminal',
  'viewChoice',
  'sortChoice',
];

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
      setViewMode(pageId, page.mode === 'list' ? 'icons' : 'list');
      return;
    case 'sort':
      openSortMenu(anchor ?? document.querySelector<HTMLElement>('#wtoolbar [data-wact="sort"]'));
      return;
    case 'hidden':
      showHiddenFiles(!store.showHidden);
      paintSettingsControls();
      renderStatusBar();
      return;
    default:
      return;
  }
}

/* ---------- 场景表 → 菜单项 ---------- */

function menuContext(page: Page, over: Partial<MenuContext> = {}): MenuContext {
  return {
    page,
    sel: viewOf(page.id).sel.size,
    open: isOpen(w(), page.id),
    panes: paneCount(w()),
    showHidden: store.showHidden,
    targets: transferTargets(page),
    ...over,
  };
}

/** 复制/移动到哪些面板：当前面板区里除自己以外的目录面板，同目录排除、同路径只留一条。 */
function transferTargets(page: Page): MenuTarget[] {
  const seen = new Set([page.path]);
  const targets: MenuTarget[] = [];
  for (const id of displayedIds(w())) {
    if (id === page.id) continue;
    const other = pageOf(id);
    if (!other || other.kind !== 'dir' || seen.has(other.path)) continue;
    seen.add(other.path);
    targets.push({ pageId: other.id, label: `「${baseName(other.path)}」`, path: other.path });
  }
  return targets;
}

/** 场景描述 → 引擎要的菜单项；执行统一收口到 runMenu。 */
function toEntries(nodes: MenuNode[], pageId: string): MenuEntry[] {
  return nodes.map((node) => {
    if ('sep' in node) return { sep: true };
    return {
      label: node.label,
      ...(node.hint ? { hint: node.hint } : {}),
      ...(node.check === undefined ? {} : { check: node.check }),
      ...(node.sub ? { sub: toEntries(node.sub, pageId) } : {}),
      act: () => runMenu(node.run, node.arg, pageId),
    };
  });
}

function showNodes(nodes: MenuNode[], pageId: string, x: number, y: number, label: string): void {
  showMenu(x, y, toEntries(nodes, pageId), label);
}

function rowMenu(pageId: string, name: string, x: number, y: number): void {
  const page = pageOf(pageId);
  const lead = findEntry(pageId, name);
  if (!page || !lead) return;
  showNodes(rowMenuNodes(menuContext(page, { lead })), pageId, x, y, '文件');
}

function paneMenu(pageId: string, x: number, y: number): void {
  const page = pageOf(pageId);
  if (!page) return;
  showNodes(paneMenuNodes(menuContext(page)), pageId, x, y, page.kind === 'settings' ? '设置面板' : '面板');
}

function tabMenu(pageId: string, x: number, y: number): void {
  const page = pageOf(pageId);
  if (!page) return;
  showNodes(tabMenuNodes(menuContext(page)), pageId, x, y, '标签');
}

function workspaceMenu(x: number, y: number): void {
  showNodes(workspaceMenuNodes(w().color, store.workspaces.length > 1), w().focused, x, y, '工作区');
}

function placeMenuAt(path: string, x: number, y: number): void {
  showNodes(placeMenuNodes(path), w().focused, x, y, '位置');
}

/** 工具栏「排序」按钮：同一套排序项（键 + 方向两个单选组）。 */
function openSortMenu(anchor: HTMLElement | null): void {
  const page = currentPage();
  const rect = anchor?.getBoundingClientRect();
  if (!page || !rect) return;
  showMenu(rect.left - 60, rect.bottom + 4, toEntries(sortItems(page), page.id), '排序方式');
}

/** 工具栏尾部的 ⋯：窄窗时被撤下去的动作也从这里进。 */
function moreMenu(anchor: HTMLElement): void {
  const c = focusedCtx();
  if (!c) return;
  const rect = anchor.getBoundingClientRect();
  showMenu(rect.right - 210, rect.bottom + 4, TOOLBAR_ACTIONS.map((id) => actionItem(id, c)));
}

/** 打开终端：目录用系统 Terminal 打开（`open -a Terminal`）。 */
function openTerminal(path: string): void {
  if (!path) return;
  void ipc.openTerminal(path).catch((error) => toast(toFsError(error).message));
}

/** 菜单动作的执行口：场景表只给 id 与参数，状态与 IPC 都留在这里。 */
function runMenu(run: MenuRun, arg: string | undefined, pageId: string): void {
  const page = pageOf(pageId);
  const pagePath = page?.path ?? '';
  switch (run) {
    case 'open':
      if (arg) openEntry(pageId, baseName(arg));
      return;
    case 'openNewGroup':
      if (arg) openInNewGroupAt(arg);
      return;
    case 'openSplitRow':
      if (arg) splitToPathAt(arg, 'row');
      return;
    case 'openSplitCol':
      if (arg) splitToPathAt(arg, 'col');
      return;
    case 'copyName':
      copyNames(pageId);
      return;
    case 'copyPath':
      copyPaths(pageId);
      return;
    case 'pinPath':
      if (arg) pinPath(arg);
      return;
    case 'pinPage':
      pinTab(pageId);
      return;
    case 'unpinPage':
      unpinTab(pageId);
      return;
    case 'openTab':
      openTab(pageId);
      return;
    case 'closeTab':
      closeTab(pageId);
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
    case 'newGroup':
      newGroup();
      return;
    case 'splitRow':
      splitFocused('row');
      return;
    case 'splitCol':
      splitFocused('col');
      return;
    case 'single':
      toSinglePaneAction();
      return;
    case 'reveal':
      revealPath(arg ?? pagePath);
      return;
    case 'terminal':
      openTerminal(arg ?? pagePath);
      return;
    case 'help':
      showHelp(true);
      return;
    case 'hidden':
      runAction('hidden', pageId);
      return;
    case 'copyTo':
      transferTo(false, arg);
      return;
    case 'moveTo':
      transferTo(true, arg);
      return;
    case 'setView':
      setViewMode(pageId, arg === 'icons' ? 'icons' : 'list');
      return;
    case 'setSortKey':
      setSortKey(pageId, (arg as SortKey | undefined) ?? 'name');
      return;
    case 'setSortDir':
      setSortDir(pageId, arg === '-1' ? -1 : 1);
      return;
    case 'setColor':
      setWorkspaceColor((arg as SpaceColor | undefined) ?? 'blue');
      return;
    case 'openPath':
      if (arg) navigate(w().focused, arg);
      return;
    case 'workspaceRename':
      startWorkspaceRename();
      return;
    case 'workspaceDuplicate':
      duplicateWorkspace();
      return;
    case 'workspaceNew':
      newWorkspace();
      return;
    case 'workspaceDelete':
      deleteWorkspace();
      return;
    case 'viewChoice':
    case 'sortChoice':
      // 子菜单标题，只有展开行为，不会被真正执行。
      return;
    default:
      return;
  }
}

function setViewMode(pageId: string, mode: ViewMode): void {
  const page = pageOf(pageId);
  if (!page || page.mode === mode) return;
  page.mode = mode;
  paintPane(pageId);
  renderStatusBar();
  scheduleSave();
}

function setSortKey(pageId: string, key: SortKey): void {
  const page = pageOf(pageId);
  if (!page) return;
  page.sort = { key, dir: page.sort.dir };
  paintPane(pageId);
  renderStatusBar();
  scheduleSave();
}

function setSortDir(pageId: string, dir: 1 | -1): void {
  const page = pageOf(pageId);
  if (!page) return;
  page.sort = { key: page.sort.key, dir };
  paintPane(pageId);
  renderStatusBar();
  scheduleSave();
}

function setWorkspaceColor(color: SpaceColor): void {
  w().color = color;
  renderSidebar();
  scheduleSave();
}

/** 点表头：同一键再点一次翻方向（菜单里改成显式的升序/降序两项）。 */
function toggleSort(pageId: string, key: SortKey): void {
  const page = pageOf(pageId);
  if (!page) return;
  page.sort = page.sort.key === key ? { key, dir: page.sort.dir === 1 ? -1 : 1 } : { key, dir: 1 };
  paintPane(pageId);
  renderStatusBar();
  scheduleSave();
}

/** WKWebView 里 execCommand 比 Clipboard API 稳。 */
function copyText(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.left = '-1000px';
  document.body.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  return copied;
}

/** 复制路径：有选中就复制选中项，没有就复制当前目录。 */
function copyPaths(pageId: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  const names = [...viewOf(pageId).sel];
  const paths = names.length ? names.map((name) => joinPath(page.path, name)) : [page.path];
  if (!copyText(paths.join('\n'))) {
    toast('复制失败');
    return;
  }
  toast(paths.length > 1 ? `已复制 ${paths.length} 条路径` : `已复制路径 ${pretty(paths[0], store.home)}`);
}

function copyNames(pageId: string): void {
  const names = [...viewOf(pageId).sel];
  if (!names.length) return;
  if (!copyText(names.join('\n'))) {
    toast('复制失败');
    return;
  }
  toast(names.length > 1 ? `已复制 ${names.length} 个名称` : `已复制名称 ${names[0]}`);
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
    if (target.closest('[data-newgroup]')) {
      newGroup();
      return;
    }
    const pageItem = target.closest<HTMLElement>('.page-item');
    if (pageItem?.dataset.page) {
      openTab(pageItem.dataset.page);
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

  // 右键全窗口接管：每个区域有自己的场景，没有专属菜单的区域只吞掉系统菜单。
  document.addEventListener('contextmenu', (event) => {
    const target = event.target as HTMLElement;
    if (!target.closest) return;
    if (target.closest('input, textarea')) return;
    event.preventDefault();
    closeMenu();

    const pageItem = target.closest<HTMLElement>('.page-item');
    if (pageItem?.dataset.page) {
      tabMenu(pageItem.dataset.page, event.clientX, event.clientY);
      return;
    }
    const wsTitle = target.closest<HTMLElement>('.ws-title');
    if (wsTitle) {
      workspaceMenu(event.clientX, event.clientY);
      return;
    }
    const location = target.closest<HTMLElement>('[data-volume],[data-loc]');
    const locationPath = location?.dataset.volume ?? location?.dataset.loc;
    if (locationPath) {
      placeMenuAt(locationPath, event.clientX, event.clientY);
      return;
    }
    const row = target.closest<HTMLElement>('.row, .tile');
    if (row?.dataset.name) {
      const pageId = paneIdOf(row);
      if (!pageId) return;
      setPaneFocus(pageId);
      if (!viewOf(pageId).sel.has(row.dataset.name)) selectEntry(pageId, row.dataset.name, {});
      rowMenu(pageId, row.dataset.name, event.clientX, event.clientY);
      return;
    }
    const pane = target.closest<HTMLElement>('.pane');
    if (pane?.dataset.pane) {
      const pageId = pane.dataset.pane;
      setPaneFocus(pageId);
      // 空白处右键先清选中：菜单里的动作不再指向上一批选中项。
      if (pageOf(pageId)?.kind === 'dir') clearSelection(pageId);
      paneMenu(pageId, event.clientX, event.clientY);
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
    else if (key === 'w') closeTab(pageId);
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
  for (const workspace of store.workspaces) ensureInvariants(workspace, store.home);
  store.rail = store.railStart;
  applyTheme();
  applyAppIcon();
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
