import * as L from './layout';
import type { LayoutNode, Page, PageDefaults, SpaceColor, Workspace } from './types';

let seq = 0;

function uid(prefix: string): string {
  seq += 1;
  const rand = Math.floor(Math.random() * 0x1000000).toString(36);
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}${rand}`;
}

export const PALETTE: SpaceColor[] = ['blue', 'purple', 'orange', 'green', 'pink'];
export const COLOR_NAME: Record<SpaceColor, string> = {
  blue: '蓝',
  purple: '紫',
  orange: '橙',
  green: '绿',
  pink: '粉',
};

export const DEFAULT_PAGE: PageDefaults = { mode: 'list', sort: { key: 'name', dir: 1 } };

export function makePage(path: string, pinned = false, defaults: PageDefaults = DEFAULT_PAGE): Page {
  return {
    id: uid('p'),
    kind: 'dir',
    path,
    pinned,
    hist: [path],
    idx: 0,
    mode: defaults.mode,
    sort: { ...defaults.sort },
  };
}

export function makeSettingsPage(): Page {
  return { id: uid('p'), kind: 'settings', path: '', pinned: false, hist: [], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 } };
}

export function isSettingsPage(page: Page | undefined): boolean {
  return page?.kind === 'settings';
}

export function makeWorkspace(
  name: string,
  color: SpaceColor,
  pinnedPaths: string[],
  tempPaths: string[] = [],
  defaults: PageDefaults = DEFAULT_PAGE,
): Workspace {
  const pages = [
    ...pinnedPaths.map((path) => makePage(path, true, defaults)),
    ...tempPaths.map((path) => makePage(path, false, defaults)),
  ];
  if (!pages.length) pages.push(makePage('/', false, defaults));
  return {
    id: uid('ws'),
    name,
    color,
    pages,
    groups: [{ type: 'pane', page: pages[0].id }],
    activeGroup: 0,
    focused: pages[0].id,
    prevFocus: pages[0].id,
  };
}

export function pageById(ws: Workspace, id: string): Page | undefined {
  return ws.pages.find((p) => p.id === id);
}

export function focusedPage(ws: Workspace): Page | undefined {
  return pageById(ws, ws.focused);
}

/** 面板区 = 一棵面板树；同一时刻只渲染当前面板区的那一棵。 */
export function curGroup(ws: Workspace): LayoutNode {
  return ws.groups[ws.activeGroup];
}

export function groupCount(ws: Workspace): number {
  return ws.groups.length;
}

export function groupIndexOf(ws: Workspace, pageId: string): number {
  return ws.groups.findIndex((group) => L.paneIds(group).includes(pageId));
}

/** 当前面板区的面板（= 正在显示的标签），按面板树先序。 */
export function displayedIds(ws: Workspace): string[] {
  return L.paneIds(curGroup(ws));
}

export function paneCount(ws: Workspace): number {
  return displayedIds(ws).length;
}

export function isDisplayed(ws: Workspace, pageId: string): boolean {
  return displayedIds(ws).includes(pageId);
}

/** 侧栏顺序：面板区按 groups 顺序依次排，组内按面板树先序；切面板区只换高亮，不重排。 */
export function tabOrderIds(ws: Workspace): string[] {
  return ws.groups.flatMap((group) => L.paneIds(group));
}

/** 页面在任意一个面板区里。 */
export function isOpen(ws: Workspace, pageId: string): boolean {
  return groupIndexOf(ws, pageId) >= 0;
}

/** 拖拽分栏缝：改当前面板区里某一条切分的比例（结构不变，不动其它叶子）。 */
export function setGroupRatio(ws: Workspace, path: number[], ratio: number): void {
  ws.groups[ws.activeGroup] = L.setRatio(curGroup(ws), path, ratio);
}

export function setFocus(ws: Workspace, pageId: string): void {
  if (!pageId || pageId === ws.focused || groupIndexOf(ws, pageId) !== ws.activeGroup) return;
  ws.prevFocus = ws.focused;
  ws.focused = pageId;
}

/** 切到某个面板区：整块换内容，焦点落在指定面板，不在这个面板区里就落在它的第一块面板。 */
export function activateGroup(ws: Workspace, index: number, focusId?: string): void {
  ws.activeGroup = Math.max(0, Math.min(index, ws.groups.length - 1));
  const ids = displayedIds(ws);
  ws.focused = focusId && ids.includes(focusId) ? focusId : ids[0];
  ws.prevFocus = ids.find((id) => id !== ws.focused) ?? ws.focused;
}

/** F5/F6 的目标：当前面板区里焦点之外的某个面板，优先 prevFocus。 */
export function transferTarget(ws: Workspace): string | null {
  const others = displayedIds(ws).filter((id) => id !== ws.focused);
  if (!others.length) return null;
  return others.includes(ws.prevFocus) ? ws.prevFocus : others[0];
}

function clonePage(page: Page): Page {
  return { ...page, id: uid('p'), hist: [...page.hist], sort: { ...page.sort } };
}

/** ⌘D / ⌘⇧D：在「当前面板区」内部切一块新面板，别的面板区不动。 */
export function splitFocused(ws: Workspace, dir: 'row' | 'col'): Page | null {
  const current = focusedPage(ws);
  if (!current || isSettingsPage(current)) return null;
  // 分栏副本是临时标签：关标签时一并移除，侧栏不会每次都多出一条固定标签。
  const copy = clonePage(current);
  copy.pinned = false;
  ws.pages.splice(ws.pages.indexOf(current) + 1, 0, copy);
  ws.groups[ws.activeGroup] = L.balance(L.splitAt(curGroup(ws), current.id, dir, copy.id));
  ws.prevFocus = ws.focused;
  ws.focused = copy.id;
  return copy;
}

/** 在当前面板区切一块面板装一个新目录页（目录行右键「在右侧/下方分栏中打开」）。 */
export function splitToPath(
  ws: Workspace,
  path: string,
  defaults: PageDefaults = DEFAULT_PAGE,
  dir: 'row' | 'col' = 'row',
): Page | null {
  const current = focusedPage(ws);
  if (!current) return null;
  const page = makePage(path, false, defaults);
  ws.pages.splice(ws.pages.indexOf(current) + 1, 0, page);
  ws.groups[ws.activeGroup] = L.balance(L.splitAt(curGroup(ws), current.id, dir, page.id));
  ws.prevFocus = ws.focused;
  ws.focused = page.id;
  return page;
}

/** 目录行右键「在新面板区中打开」：新建一个只有该目录的面板区，插在当前面板区之后并切过去。 */
export function openPathInNewGroup(
  ws: Workspace,
  path: string,
  defaults: PageDefaults = DEFAULT_PAGE,
): Page | null {
  const current = focusedPage(ws);
  if (!current) return null;
  const page = makePage(path, false, defaults);
  ws.pages.splice(ws.pages.indexOf(current) + 1, 0, page);
  ws.groups.splice(ws.activeGroup + 1, 0, { type: 'pane', page: page.id });
  activateGroup(ws, ws.activeGroup + 1, page.id);
  return page;
}

/** 侧栏临时区的「+」：新建一个面板区（里面只有一块面板，复制当前目录），插在当前面板区之后并切过去。 */
export function newGroup(ws: Workspace): Page | null {
  const current = focusedPage(ws);
  if (!current || isSettingsPage(current)) return null;
  const copy = clonePage(current);
  copy.pinned = false;
  ws.pages.splice(ws.pages.indexOf(current) + 1, 0, copy);
  ws.groups.splice(ws.activeGroup + 1, 0, { type: 'pane', page: copy.id });
  activateGroup(ws, ws.activeGroup + 1, copy.id);
  return copy;
}

/**
 * 点侧栏标签：在当前面板区 = 只切焦点；在别的面板区 = 整块切过去；
 * 已关闭的标签（只剩固定标签会这样）= 新建一个只有它的面板区。
 */
export function openTab(ws: Workspace, pageId: string): 'focus' | 'switch' | 'open' | null {
  if (!pageById(ws, pageId)) return null;
  const index = groupIndexOf(ws, pageId);
  if (index === ws.activeGroup) {
    setFocus(ws, pageId);
    return 'focus';
  }
  if (index >= 0) {
    activateGroup(ws, index, pageId);
    return 'switch';
  }
  ws.groups.splice(ws.activeGroup + 1, 0, { type: 'pane', page: pageId });
  activateGroup(ws, ws.activeGroup + 1, pageId);
  return 'open';
}

export type CloseResult = {
  removedPage: Page;
  /** 临时标签连页面一起删除；固定标签只从面板区移出，留在固定区。 */
  deletedPage: boolean;
  /** 这个面板区被关空、整块消失了。 */
  removedGroup: boolean;
  /** 面板区一个不剩时顺延打开的页面（下一个固定标签，或 home）。 */
  reopened?: Page;
  /** reopened 是 home 兜底。 */
  homeOpened?: boolean;
};

/** home 兜底：有同路径的目录页就复用，不制造重复页。 */
function homePage(ws: Workspace, homePath: string): Page {
  const existing = ws.pages.find((p) => p.kind === 'dir' && p.path === homePath);
  if (existing) return existing;
  const page = makePage(homePath);
  ws.pages.push(page);
  return page;
}

/**
 * 关标签（`⌘W` 与侧栏 ×）：从它所在面板区摘掉那块面板，临时标签连页面删除。
 * 焦点先落同面板区的相邻面板；这个面板区空了就整块消失、焦点回到它前面那个面板区
 * （新建面板区与设置页都插在当前面板区之后，关掉就回到进来的那一块）；
 * 一个面板区都不剩就按侧栏顺序重开下一个固定标签，都没有就打开 home。
 */
export function closePage(ws: Workspace, pageId: string, homePath: string): CloseResult | null {
  const page = pageById(ws, pageId);
  const index = groupIndexOf(ws, pageId);
  if (!page || index < 0) return null;

  const order = ws.pages.findIndex((p) => p.id === pageId);
  const tail = ws.pages.slice(order + 1);
  const inActive = index === ws.activeGroup;
  const wasFocused = ws.focused === pageId;
  const { node, next } = L.removePane(ws.groups[index], pageId);

  if (node) {
    ws.groups[index] = L.balance(node);
    if (wasFocused) activateGroup(ws, index, next ?? undefined);
    if (page.pinned) return { removedPage: page, deletedPage: false, removedGroup: false };
    ws.pages = ws.pages.filter((p) => p.id !== pageId);
    return { removedPage: page, deletedPage: true, removedGroup: false };
  }

  ws.groups.splice(index, 1);
  if (!page.pinned) ws.pages = ws.pages.filter((p) => p.id !== pageId);
  if (ws.groups.length) {
    if (inActive) activateGroup(ws, Math.max(0, index - 1));
    else if (index < ws.activeGroup) ws.activeGroup -= 1;
    return { removedPage: page, deletedPage: !page.pinned, removedGroup: true };
  }

  const nextPinned = tail.find((p) => p.pinned);
  const fallback = nextPinned ?? homePage(ws, homePath);
  ws.groups = [{ type: 'pane', page: fallback.id }];
  activateGroup(ws, 0);
  return { removedPage: page, deletedPage: !page.pinned, removedGroup: true, reopened: fallback, homeOpened: !nextPinned };
}

/** 「单栏」：只收敛当前面板区，其它面板区不动。 */
export function toSinglePanel(ws: Workspace): boolean {
  const ids = displayedIds(ws);
  if (ids.length <= 1) return false;
  const keep = ws.focused;
  const gone = new Set(ids.filter((id) => id !== keep && !pageById(ws, id)?.pinned));
  if (gone.size) ws.pages = ws.pages.filter((p) => !gone.has(p.id));
  ws.groups[ws.activeGroup] = { type: 'pane', page: keep };
  ws.prevFocus = keep;
  return true;
}

export function pinPage(ws: Workspace, pageId: string): void {
  const page = pageById(ws, pageId);
  if (page) page.pinned = true;
}

/** 取消固定；不在任何面板区里的标签没有地方待，直接从侧栏移除（返回是否移除）。 */
export function unpinPage(ws: Workspace, pageId: string): boolean {
  const page = pageById(ws, pageId);
  if (!page) return false;
  page.pinned = false;
  if (isOpen(ws, pageId)) return false;
  ws.pages = ws.pages.filter((p) => p.id !== pageId);
  return true;
}

/** 右键「固定到侧边栏」：已有同目录页就标记，否则新建一条未显示的固定标签。 */
export function pinPath(ws: Workspace, path: string, defaults: PageDefaults = DEFAULT_PAGE): void {
  const existing = ws.pages.find((p) => p.kind === 'dir' && p.path === path);
  if (existing) existing.pinned = true;
  else ws.pages.push(makePage(path, true, defaults));
}

export function duplicateWorkspace(ws: Workspace): Workspace {
  const pages = ws.pages.map((page) => {
    const copy = page.kind === 'settings' ? makeSettingsPage() : makePage(page.path, page.pinned);
    copy.pinned = page.pinned;
    copy.mode = page.mode;
    copy.sort = { ...page.sort };
    copy.hist = [...page.hist];
    copy.idx = page.idx;
    return copy;
  });
  const map: Record<string, string> = {};
  ws.pages.forEach((page, i) => {
    map[page.id] = pages[i].id;
  });
  return {
    id: uid('ws'),
    name: `${ws.name} 副本`,
    color: PALETTE[(PALETTE.indexOf(ws.color) + 1) % PALETTE.length],
    pages,
    groups: ws.groups.map((group) => L.remap(group, map)),
    activeGroup: ws.activeGroup,
    focused: map[ws.focused] ?? pages[0].id,
    prevFocus: map[ws.prevFocus] ?? pages[0].id,
  };
}

/**
 * 打开设置页：每个工作区至多一个，且永远独占一个面板区——不在任何面板区里和目录并排。
 * 已打开（任一面板区）就切过去并聚焦；否则新建一个只有它的面板区，插在当前面板区之后并切过去。
 */
export function openSettings(ws: Workspace): { page: Page; created: boolean } | null {
  let page = ws.pages.find((p) => p.kind === 'settings');
  const created = !page;
  if (!page) {
    page = makeSettingsPage();
    const current = focusedPage(ws);
    const at = current ? ws.pages.indexOf(current) + 1 : ws.pages.length;
    ws.pages.splice(at, 0, page);
  }
  const index = groupIndexOf(ws, page.id);
  if (index >= 0) {
    activateGroup(ws, index, page.id);
    return { page, created };
  }
  const at = ws.activeGroup + 1;
  ws.groups.splice(at, 0, { type: 'pane', page: page.id });
  activateGroup(ws, at, page.id);
  return { page, created };
}

/**
 * 设置页永远独占一个面板区：旧 state 里它和目录并排在同一块的，读回来就拆成独立面板区，
 * 焦点原本在设置页上就跟着它过去。
 */
function separateSettings(ws: Workspace): void {
  const page = ws.pages.find((p) => p.kind === 'settings');
  if (!page) return;
  const index = groupIndexOf(ws, page.id);
  if (index < 0) return;
  if (L.paneIds(ws.groups[index]).length <= 1) return;
  const { node } = L.removePane(ws.groups[index], page.id);
  if (node) ws.groups[index] = L.balance(node);
  ws.groups.splice(index + 1, 0, { type: 'pane', page: page.id });
  if (ws.focused === page.id) ws.activeGroup = index + 1;
  else if (ws.activeGroup > index) ws.activeGroup += 1;
}

/**
 * 修不变量：至少一个页面，面板区列表合法，焦点在当前面板区里。
 * 临时标签与面板 1:1：没有面板的临时页（旧 state 里未显示的临时标签）直接丢弃。
 */
export function ensureInvariants(ws: Workspace, fallbackPath: string): void {
  if (!ws.pages.length) ws.pages.push(makePage(fallbackPath));
  const ids = new Set(ws.pages.map((p) => p.id));
  ws.groups = L.normalizeGroups(ws.groups, ids, ws.pages[0].id);
  separateSettings(ws);
  const shown = new Set(ws.groups.flatMap((group) => L.paneIds(group)));
  ws.pages = ws.pages.filter((p) => p.pinned || shown.has(p.id));
  ws.activeGroup = Math.max(0, Math.min(Math.trunc(ws.activeGroup) || 0, ws.groups.length - 1));
  const displayed = displayedIds(ws);
  if (!displayed.includes(ws.focused)) ws.focused = displayed[0];
  if (!displayed.includes(ws.prevFocus)) ws.prevFocus = ws.focused;
}
