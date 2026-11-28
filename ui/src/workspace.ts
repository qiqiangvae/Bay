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
    layout: { type: 'pane', page: pages[0].id },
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

export function paneCount(ws: Workspace): number {
  return L.paneIds(ws.layout).length;
}

export function isDisplayed(ws: Workspace, pageId: string): boolean {
  return L.paneIds(ws.layout).includes(pageId);
}

export function setFocus(ws: Workspace, pageId: string): void {
  if (!pageId || pageId === ws.focused || !isDisplayed(ws, pageId)) return;
  ws.prevFocus = ws.focused;
  ws.focused = pageId;
}

/** F5/F6 的目标：焦点之外的某个面板，优先 prevFocus。 */
export function transferTarget(ws: Workspace): string | null {
  const others = L.paneIds(ws.layout).filter((id) => id !== ws.focused);
  if (!others.length) return null;
  return others.includes(ws.prevFocus) ? ws.prevFocus : others[0];
}

function clonePage(page: Page): Page {
  return { ...page, id: uid('p'), hist: [...page.hist], sort: { ...page.sort } };
}

/** 复制焦点页为右/下分栏的新面板，新面板接走焦点。 */
export function splitFocused(ws: Workspace, dir: 'row' | 'col', maxPanes: number): Page | null {
  if (paneCount(ws) >= maxPanes) return null;
  const current = focusedPage(ws);
  if (!current || isSettingsPage(current)) return null;
  // 分栏副本是临时标签：关面板时一并移除，侧栏不会每次都多出一条固定标签。
  const copy = clonePage(current);
  copy.pinned = false;
  ws.pages.splice(ws.pages.indexOf(current) + 1, 0, copy);
  ws.layout = L.splitAt(ws.layout, current.id, dir, copy.id);
  ws.prevFocus = ws.focused;
  ws.focused = copy.id;
  return copy;
}

/** 把一个新目录页放到焦点面板右侧。 */
export function splitToPath(ws: Workspace, path: string, maxPanes: number, defaults: PageDefaults = DEFAULT_PAGE): Page | null {
  if (paneCount(ws) >= maxPanes) return null;
  const current = focusedPage(ws);
  if (!current) return null;
  const page = makePage(path, false, defaults);
  ws.pages.splice(ws.pages.indexOf(current) + 1, 0, page);
  ws.layout = L.splitAt(ws.layout, current.id, 'row', page.id);
  ws.prevFocus = ws.focused;
  ws.focused = page.id;
  return page;
}

/** 把侧栏里已存在但没显示的页面放到右侧分栏。 */
export function splitToPage(ws: Workspace, pageId: string, maxPanes: number): boolean {
  if (paneCount(ws) >= maxPanes || isDisplayed(ws, pageId) || !pageById(ws, pageId)) return false;
  ws.layout = L.splitAt(ws.layout, ws.focused, 'row', pageId);
  ws.prevFocus = ws.focused;
  ws.focused = pageId;
  return true;
}

/** 点击未显示的标签：替换焦点面板里的页面。 */
export function showPage(ws: Workspace, pageId: string): boolean {
  if (!pageById(ws, pageId) || isDisplayed(ws, pageId)) return false;
  ws.layout = L.replaceAt(ws.layout, ws.focused, pageId);
  ws.prevFocus = ws.focused;
  ws.focused = pageId;
  return true;
}

/** 新建一个目录页并替换焦点面板（⌘T 与「在新目录页中打开」共用）。 */
export function newPageWithPath(ws: Workspace, path: string, defaults: PageDefaults = DEFAULT_PAGE): Page | null {
  const current = focusedPage(ws);
  if (!current) return null;
  const page = makePage(path, false, defaults);
  ws.pages.splice(ws.pages.indexOf(current) + 1, 0, page);
  ws.layout = L.replaceAt(ws.layout, current.id, page.id);
  ws.prevFocus = ws.focused;
  ws.focused = page.id;
  return page;
}

/** ⌘T：用当前目录开一个新目录页并替换焦点面板；视图与排序取设置里的默认值。 */
export function newPageInFocused(ws: Workspace, defaults: PageDefaults = DEFAULT_PAGE): Page | null {
  const current = focusedPage(ws);
  if (!current || isSettingsPage(current)) return null;
  return newPageWithPath(ws, current.path, defaults);
}

/** 关面板：固定标签留在侧栏，临时标签连页面一起删。 */
export function closePane(ws: Workspace, pageId: string): { removedPage: Page | undefined; deletedPage: boolean } | null {
  if (paneCount(ws) <= 1) return null;
  const page = pageById(ws, pageId);
  ws.layout = L.removeAt(ws.layout, pageId) ?? ws.layout;
  const ids = L.paneIds(ws.layout);
  if (!ids.includes(ws.focused)) {
    ws.focused = ids.includes(ws.prevFocus) ? ws.prevFocus : ids[0];
  }
  ws.prevFocus = ws.focused;
  const pinned = page?.pinned ?? false;
  if (page && !pinned && ws.pages.length > 1) {
    ws.pages = ws.pages.filter((p) => p.id !== pageId);
    return { removedPage: page, deletedPage: true };
  }
  return { removedPage: page, deletedPage: false };
}

/** 关标签（临时标签的 ×）：显示中的话先摘掉它的面板。 */
export function closePage(ws: Workspace, pageId: string): boolean {
  const page = pageById(ws, pageId);
  if (!page || page.pinned || ws.pages.length <= 1) return false;
  const index = ws.pages.findIndex((p) => p.id === pageId);
  if (isDisplayed(ws, pageId)) {
    if (paneCount(ws) > 1) {
      ws.layout = L.removeAt(ws.layout, pageId) ?? ws.layout;
      const ids = L.paneIds(ws.layout);
      if (!ids.includes(ws.focused)) ws.focused = ids[0];
      ws.prevFocus = ws.focused;
    } else {
      const rest = ws.pages.filter((p) => p.id !== pageId);
      const fallback = rest[Math.min(index, rest.length - 1)];
      ws.layout = { type: 'pane', page: fallback.id };
      ws.focused = fallback.id;
      ws.prevFocus = fallback.id;
    }
  }
  ws.pages = ws.pages.filter((p) => p.id !== pageId);
  return true;
}

export function toSinglePane(ws: Workspace): boolean {
  if (paneCount(ws) <= 1) return false;
  ws.layout = { type: 'pane', page: ws.focused };
  ws.prevFocus = ws.focused;
  return true;
}

export function pinPage(ws: Workspace, pageId: string): void {
  const page = pageById(ws, pageId);
  if (page) page.pinned = true;
}

export function unpinPage(ws: Workspace, pageId: string): void {
  const page = pageById(ws, pageId);
  if (page) page.pinned = false;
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
    layout: L.remap(ws.layout as LayoutNode, map),
    focused: map[ws.focused] ?? pages[0].id,
    prevFocus: map[ws.prevFocus] ?? pages[0].id,
  };
}

/** 打开设置页：每工作区至多一个；已显示就聚焦，未显示就替换焦点面板。 */
export function openSettings(ws: Workspace): { page: Page; created: boolean } | null {
  const current = focusedPage(ws);
  let page = ws.pages.find((p) => p.kind === 'settings');
  const created = !page;
  if (!page) {
    page = makeSettingsPage();
    const at = current ? ws.pages.indexOf(current) + 1 : ws.pages.length;
    ws.pages.splice(at, 0, page);
  }
  if (!isDisplayed(ws, page.id)) {
    if (!current) return null;
    ws.layout = L.replaceAt(ws.layout, current.id, page.id);
    ws.prevFocus = current.id;
    ws.focused = page.id;
    return { page, created };
  }
  setFocus(ws, page.id);
  return { page, created };
}

/** 修不变量：至少一个页面，布局树合法且焦点在树里。 */
export function ensureInvariants(ws: Workspace, maxPanes: number, fallbackPath: string): void {
  if (!ws.pages.length) ws.pages.push(makePage(fallbackPath));
  const ids = new Set(ws.pages.map((p) => p.id));
  ws.layout = L.normalize(ws.layout, ids, maxPanes, ws.pages[0].id);
  const displayed = L.paneIds(ws.layout);
  if (!displayed.includes(ws.focused)) ws.focused = displayed[0];
  if (!displayed.includes(ws.prevFocus)) ws.prevFocus = ws.focused;
}
