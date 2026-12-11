import { baseName } from './format';
import { t } from './i18n';
import * as L from './layout';
import type { PaneDrop } from './layout';
import type {
  DocId,
  EditorMode,
  GroupLayout,
  LayoutNode,
  Page,
  PageDefaults,
  PageKind,
  PageOrigin,
  ScratchType,
  SpaceColor,
  Workspace,
} from './types';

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

/** 色点的实色：侧栏圆球与配色菜单共用一份，避免两处各写一套 hex。 */
export const COLOR_HEX: Record<SpaceColor, string> = {
  blue: '#0a84ff',
  purple: '#bf5af2',
  orange: '#ff9f0a',
  green: '#30d158',
  pink: '#ff375f',
};

export const DEFAULT_PAGE: PageDefaults = { mode: 'list', sort: { key: 'name', dir: 1 } };

export function makePage(path: string, pinned = false, defaults: PageDefaults = DEFAULT_PAGE): Page {
  return {
    id: uid('p'),
    kind: 'dir',
    path,
    pinned,
    pinPath: pinned ? path : '',
    pinName: undefined,
    hist: [path],
    idx: 0,
    mode: defaults.mode,
    sort: { ...defaults.sort },
  };
}

/** 非目录页（设置 / Agent / 结果 / 文档 / 欢迎页 / 便签 / Hosts / Shell）共用的空壳：没有路径与历史。 */
function makeShellPage(kind: 'settings' | 'sessions' | 'agent' | 'translation' | 'welcome' | 'doc' | 'scratch' | 'hosts' | 'shell'): Page {
  return {
    id: uid('p'),
    kind,
    path: '',
    pinned: false,
    pinPath: '',
    pinName: undefined,
    hist: [],
    idx: 0,
    mode: 'list',
    sort: { key: 'name', dir: 1 },
  };
}

export function makeSettingsPage(): Page {
  return makeShellPage('settings');
}

export function makeSessionsPage(): Page {
  return makeShellPage('sessions');
}

/** Agent 页可以带一条启动命令：同一条命令的面板共用一个进程。 */
export function makeAgentPage(agent?: string): Page {
  const page = makeShellPage('agent');
  if (agent) page.agent = agent;
  return page;
}

export function makeResultPage(): Page {
  return makeShellPage('translation');
}

/** 文档页：帮助或更新日志，两块共用一个渲染器。 */
export function makeDocPage(doc: DocId): Page {
  return { ...makeShellPage('doc'), doc };
}

/** 欢迎页：什么目录都没定下来时的落地页，输入路径回车后这块面板换成目录页。 */
export function makeWelcomePage(): Page {
  return makeShellPage('welcome');
}

/** 便签页：全应用一张，没有路径与历史；类型决定高亮、可用动作与存盘扩展名。 */
export function makeScratchPage(type: ScratchType = 'md', mode: EditorMode = 'edit'): Page {
  return { ...makeShellPage('scratch'), scratchType: type, editorMode: mode };
}

/** Hosts 页：系统 hosts 的分组工具，全应用一张，没有路径、历史与文件操作。 */
export function makeHostsPage(): Page {
  return makeShellPage('hosts');
}

/** Shell 页：zsh / bash / fish 启动文件的诊断、管理块编辑与历史，全应用一张。 */
export function makeShellToolPage(): Page {
  return makeShellPage('shell');
}

/**
 * 编辑页：有路径、有当前态，但没有历史与选中——它不导航，也不参与文件操作。
 * `pinned` 是「把这块编辑器固定住」：pinPath = 固定时打开的那个文件，关掉再点回来还是它。
 */
export function makeEditorPage(path: string, mode: EditorMode, pinned = false): Page {
  return {
    ...makeShellPage('settings'),
    kind: 'editor',
    path,
    pinned,
    pinPath: pinned ? path : '',
    editorMode: mode,
  };
}

/**
 * 工具页（便签 / Hosts）落到当前面板区：全应用一张由调用方保证（跨工作区先切过去），这里只管本工作区。
 * 已在当前面板区就聚焦；在别的面板区就整页搬过来——先摘掉旧那块面板（旧区空了整区收掉），
 * 再按「没有时」的路径在当前面板区右侧分一块。搬的是同一个页面对象，正文与状态都跟着走。
 */
function presentToolPage(ws: Workspace, page: Page): void {
  const existing = groupIndexOf(ws, page.id);
  if (existing === ws.activeGroup) {
    activateGroup(ws, existing, page.id);
    return;
  }
  if (existing >= 0) takePane(ws, page.id);
  const current = focusedPage(ws);
  const group = ws.groups[ws.activeGroup];
  if (current && current.kind === 'dir') {
    group.node = L.balance(L.splitAt(group.node, current.id, 'row', page.id));
  } else {
    splitIntoGroup(ws, group, page);
  }
  setFocus(ws, page.id);
}

/** 开便签：全应用一张，打开总落在当前面板区（规则见 presentToolPage）。 */
export function openScratch(ws: Workspace, type: ScratchType, mode: EditorMode): { page: Page; created: boolean } {
  const existing = ws.pages.find((page) => page.kind === 'scratch');
  const page = existing ?? makeScratchPage(type, mode);
  if (!existing) ws.pages.push(page);
  presentToolPage(ws, page);
  return { page, created: !existing };
}

/** 开 Hosts：全应用一张，打开总落在当前面板区，和便签同一条路。 */
export function openHosts(ws: Workspace): { page: Page; created: boolean } {
  const existing = ws.pages.find((page) => page.kind === 'hosts');
  const page = existing ?? makeHostsPage();
  if (!existing) ws.pages.push(page);
  presentToolPage(ws, page);
  return { page, created: !existing };
}

/** 开 Shell：全应用一张，打开总落在当前面板区，规则同 Hosts。 */
export function openShell(ws: Workspace): { page: Page; created: boolean } {
  const existing = ws.pages.find((page) => page.kind === 'shell');
  const page = existing ?? makeShellToolPage();
  if (!existing) ws.pages.push(page);
  presentToolPage(ws, page);
  return { page, created: !existing };
}

/** 目录页是唯一有路径、历史、选中与文件操作的页面。类型谓词：判过之后就能按目录页用。 */
export type DirPage = Page & { kind: 'dir' };
export function isDirPage(page: Page | undefined): page is DirPage {
  return page?.kind === 'dir';
}

export function isSettingsPage(page: Page | undefined): boolean {
  return page?.kind === 'settings';
}

/** 打开时独占一个面板区的全局页：设置、会话、文档、欢迎。打开后仍可被用户拖进别的组组合。 */
export function isSoloPage(page: Page | undefined): boolean {
  return page?.kind === 'settings' || page?.kind === 'sessions' || page?.kind === 'doc' || page?.kind === 'welcome';
}

/** 非目录页的侧栏名：设置直接用 kind，Agent / 结果带上各自的标题。 */
export function shellPageName(page: Page): string {
  if (page.kind === 'settings') return t('设置');
  if (page.kind === 'sessions') return t('会话');
  // 帮助与更新日志是同一页：标签名不跟着停在哪一篇变，否则侧栏标签会自己改名。
  if (page.kind === 'doc') return t('帮助');
  if (page.kind === 'welcome') return t('欢迎');
  // 便签的名字固定：不跟着正文或类型变（它不是在编一个文件）。
  if (page.kind === 'scratch') return t('便签');
  if (page.kind === 'hosts') return 'Hosts';
  if (page.kind === 'shell') return 'Shell';
  if (page.kind === 'agent') return `Agent: ${page.title || t('新会话')}`;
  if (page.kind === 'translation') return t('译文: {name}', { name: page.title || t('译文') });
  if (page.kind === 'editor') return baseName(page.path);
  return '';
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
    groups: [{ color: PALETTE[0], node: { type: 'pane', page: pages[0].id } }],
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
  return ws.groups[ws.activeGroup].node;
}

export function groupCount(ws: Workspace): number {
  return ws.groups.length;
}

export function groupIndexOf(ws: Workspace, pageId: string): number {
  return ws.groups.findIndex((group) => L.paneIds(group.node).includes(pageId));
}

/** 页面所在面板区的颜色；不在任何面板区时为 null。 */
export function groupColor(ws: Workspace, pageId: string): SpaceColor | null {
  const group = ws.groups[groupIndexOf(ws, pageId)];
  return group ? group.color : null;
}

/**
 * 组号顺序（`⌘1`–`⌘9` 与侧栏行尾的 `⌘N` 共用）：侧栏按面板区顺序成块，组号就是块的位置。
 * 返回 `groups` 下标。
 */
export function groupOrder(ws: Workspace): number[] {
  return ws.groups.map((_, index) => index);
}

/** 下一个面板区颜色：先补没被其它区占用的，五色用完就按区数循环。 */
export function nextGroupColor(ws: Workspace): SpaceColor {
  const used = new Set(ws.groups.map((group) => group.color));
  return PALETTE.find((color) => !used.has(color)) ?? PALETTE[ws.groups.length % PALETTE.length];
}

/**
 * 读回面板区列表：新旧格式都认（旧文件是裸面板树，新文件是 `{ color, node }`）。
 * 页面必须合法且在整个工作区里只出现一次；单面板的切分折叠掉，空区丢弃，比例按叶子数重算。
 * 颜色按需补：优先沿用存下来的颜色，缺失或撞色就取下一个未用色；一个区都没有时退回只有 fallback 的单面板区。
 */
export function normalizeGroupList(raw: unknown, valid: Set<string>, fallback: string): GroupLayout[] {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const seen = new Set<string>();
  const used = new Set<SpaceColor>();
  const out: GroupLayout[] = [];
  for (const item of list) {
    const wrapper = (item && typeof item === 'object' && 'node' in item ? item : { node: item }) as Record<string, unknown>;
    const node = L.cleanLayoutNode(wrapper.node, valid, seen);
    if (!node) continue;
    const wanted = wrapper.color;
    const color: SpaceColor =
      typeof wanted === 'string' && (PALETTE as string[]).includes(wanted) && !used.has(wanted as SpaceColor)
        ? (wanted as SpaceColor)
        : PALETTE.find((entry) => !used.has(entry)) ?? PALETTE[out.length % PALETTE.length];
    used.add(color);
    out.push({ color, node });
  }
  return out.length ? out : [{ color: PALETTE[0], node: { type: 'pane', page: fallback } }];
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
  return ws.groups.flatMap((group) => L.paneIds(group.node));
}

/** 固定标签拖动排序：只重写 pages 里固定标签占的那几格，其余页面的位置不动。 */
export function movePinnedTo(ws: Workspace, pageId: string, index: number): boolean {
  const pinned = ws.pages.filter((page) => page.pinned);
  const from = pinned.findIndex((page) => page.id === pageId);
  if (from < 0 || index < 0 || index >= pinned.length || index === from) return false;
  const [page] = pinned.splice(from, 1);
  pinned.splice(index, 0, page);
  let at = 0;
  ws.pages = ws.pages.map((row) => (row.pinned ? pinned[at++] : row));
  return true;
}

/**
 * 面板区段拖动排序：把 from 那块面板区挪到 before 那块之前（before = null 表示挪到末尾）。
 * 没有固定标签的面板区里没标签的不显示，DOM 里的块序号和 groups 下标对不上，所以传的是目标那块自己在
 * groups 里的下标；当前面板区跟着它自己那块走，拖动不切区。
 */
export function moveGroupTo(ws: Workspace, from: number, before: number | null): boolean {
  if (from < 0 || from >= ws.groups.length) return false;
  if (before !== null && (before < 0 || before > ws.groups.length)) return false;
  const at = before === null ? ws.groups.length - 1 : before > from ? before - 1 : before;
  if (at === from) return false;
  const active = ws.groups[ws.activeGroup];
  const [group] = ws.groups.splice(from, 1);
  ws.groups.splice(at, 0, group);
  ws.activeGroup = ws.groups.indexOf(active);
  return true;
}

/**
 * 侧栏拖一个标签进另一个面板区（或同区内换位）：把它从原面板树摘掉，停靠到目标页的那一侧。
 * `before` 为 null 表示排在目标面板区最后。固定与临时标签走同一套。
 * 同区落在原位（源页前后）不动，免得只换了一次树结构、顺序却没变。
 */
export function movePageTo(ws: Workspace, pageId: string, targetGroup: number, before: string | null): boolean {
  const from = groupIndexOf(ws, pageId);
  if (from < 0 || targetGroup < 0 || targetGroup >= ws.groups.length) return false;
  if (from === targetGroup) {
    const ids = L.paneIds(ws.groups[from].node);
    const at = ids.indexOf(pageId);
    const to = before === null ? ids.length : ids.indexOf(before);
    if (at < 0 || to < 0 || to === at || to === at + 1) return false;
  }
  const source = ws.groups[from];
  const { node: rest } = L.removePane(source.node, pageId);
  let target = targetGroup;
  if (rest) source.node = L.balance(rest);
  else {
    ws.groups.splice(from, 1);
    if (from < target) target -= 1;
  }
  const group = ws.groups[target];
  if (!group) return false;
  const ids = L.paneIds(group.node);
  const anchor = before ?? ids[ids.length - 1];
  const moved = anchor
    ? L.dockPane(group.node, pageId, anchor, before === null ? 'right' : 'left')
    : ({ type: 'pane', page: pageId } as const);
  if (!moved) return false;
  group.node = L.balance(moved);
  ws.activeGroup = target;
  ws.focused = pageId;
  return true;
}

/**
 * 拖一枚关闭的固定标签：它不在面板树里，只改它在目标组里的锚页（`before` 之前 / 组末尾）。
 * 保持关闭，不打开面板；目标组必须至少有一个打开着的页面。
 */
export function moveClosedPageTo(ws: Workspace, pageId: string, target: number, before: string | null): boolean {
  const page = pageById(ws, pageId);
  if (!page?.pinned || groupIndexOf(ws, pageId) >= 0) return false;
  const group = ws.groups[target];
  if (!group) return false;
  const ids = L.paneIds(group.node);
  if (!ids.length) return false;
  if (before) {
    if (!ids.includes(before)) return false;
    if (page.closedBefore === before && page.closedAfter === undefined) return false;
    page.closedBefore = before;
    page.closedAfter = undefined;
  } else {
    const last = ids[ids.length - 1];
    if (page.closedAfter === last && page.closedBefore === undefined) return false;
    page.closedBefore = undefined;
    page.closedAfter = last;
  }
  return true;
}

/**
 * 侧栏拖标签到「新建面板区」入口：把它从原面板区摘出来，在列表末尾单独成一个面板区并切过去。
 * 原区只剩这一块面板时不动——单独成组等于没变；关闭的固定标签不在面板树里，也不接这个落点。
 */
export function movePageToNewGroup(ws: Workspace, pageId: string): boolean {
  const from = groupIndexOf(ws, pageId);
  if (from < 0) return false;
  if (L.paneIds(ws.groups[from].node).length <= 1) return false;
  const { node: rest } = L.removePane(ws.groups[from].node, pageId);
  if (!rest) return false;
  ws.groups[from].node = L.balance(rest);
  ws.groups.push({ color: nextGroupColor(ws), node: { type: 'pane', page: pageId } });
  ws.activeGroup = ws.groups.length - 1;
  ws.focused = pageId;
  return true;
}

/** 页面在任意一个面板区里。 */
export function isOpen(ws: Workspace, pageId: string): boolean {
  return groupIndexOf(ws, pageId) >= 0;
}

/** 拖拽分栏缝：改当前面板区里某一条切分的比例（结构不变，不动其它叶子）。 */
export function setGroupRatio(ws: Workspace, path: number[], ratio: number): void {
  const group = ws.groups[ws.activeGroup];
  group.node = L.setRatio(group.node, path, ratio);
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

/**
 * ⌃+Tab 的顺序：`recent` 按引用记「新的在前」，当前面板区永远排第一；
 * 其余按最近使用先后排，从没用过 / 不在当前工作区的再按组号顺序补在后面。
 * 返回 `groups` 的下标（每块只出现一次）。
 */
export function switcherOrder(ws: Workspace, recent: readonly GroupLayout[]): number[] {
  const order: number[] = [];
  const seen = new Set<number>();
  const add = (index: number): void => {
    if (index < 0 || index >= ws.groups.length || seen.has(index)) return;
    seen.add(index);
    order.push(index);
  };
  add(ws.activeGroup);
  for (const group of recent) add(ws.groups.indexOf(group));
  for (const index of groupOrder(ws)) add(index);
  return order;
}

/** F5/F6 的目标：当前面板区里焦点之外的某个面板，优先 prevFocus。 */
export function transferTarget(ws: Workspace): string | null {
  const others = displayedIds(ws).filter((id) => id !== ws.focused);
  if (!others.length) return null;
  return others.includes(ws.prevFocus) ? ws.prevFocus : others[0];
}

/** 分栏/复制出来的副本是临时标签：不继承固定路径与固定名称。 */
export function clonePage(page: Page): Page {
  return {
    ...page,
    id: uid('p'),
    hist: [...page.hist],
    sort: { ...page.sort },
    pinned: false,
    pinPath: '',
    pinName: undefined,
    origin: undefined,
  };
}

/** ⌘D / ⌘⇧D：在「当前面板区」内部切一块新面板，别的面板区不动。 */
export function splitFocused(ws: Workspace, dir: 'row' | 'col'): Page | null {
  const current = focusedPage(ws);
  if (!isDirPage(current)) return null;
  const copy = clonePage(current);
  ws.pages.splice(ws.pages.indexOf(current) + 1, 0, copy);
  const group = ws.groups[ws.activeGroup];
  group.node = L.balance(L.splitAt(group.node, current.id, dir, copy.id));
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
  const group = ws.groups[ws.activeGroup];
  // 欢迎页不与别的面板共存：它让位，这块面板直接换成要打开的目录页，不开分栏。
  if (welcomeGivesWay(ws, group, page)) return page;
  group.node = L.balance(L.splitAt(group.node, current.id, dir, page.id));
  ws.prevFocus = ws.focused;
  ws.focused = page.id;
  return page;
}

/**
 * 面板头拖动的落地：把 `page` 互换 / 停靠到 `target`。只改当前面板区这棵树；
 * 树不变或算出来几何没动都返回 false（那种落点在拖动时就已经不算落点了）。
 */
export function movePaneInGroup(ws: Workspace, page: string, target: string, drop: PaneDrop): boolean {
  const group = ws.groups[ws.activeGroup];
  const ids = L.paneIds(group.node);
  if (!ids.includes(page) || !ids.includes(target)) return false;
  const next = L.dockPane(group.node, page, target, drop);
  if (!next || !L.layoutMoved(group.node, next)) return false;
  group.node = next;
  ws.focused = page;
  return true;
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
  ws.groups.splice(ws.activeGroup + 1, 0, { color: nextGroupColor(ws), node: { type: 'pane', page: page.id } });
  activateGroup(ws, ws.activeGroup + 1, page.id);
  return page;
}

/**
 * 侧栏末尾的「+」/⌘T：新建一个只装 `page` 的面板区，插在当前面板区之后并切过去。
 * 装什么由调用方按设置里的模式决定（目录 / Agent / 欢迎页）；不再要求焦点在目录页——拿不到目录时调用方给欢迎页。
 */
export function newGroup(ws: Workspace, page: Page): Page {
  const current = focusedPage(ws);
  const source = current?.id ?? '';
  const at = current ? ws.pages.indexOf(current) + 1 : ws.pages.length;
  ws.pages.splice(at, 0, page);
  ws.groups.splice(ws.activeGroup + 1, 0, { color: nextGroupColor(ws), node: { type: 'pane', page: page.id } });
  activateGroup(ws, ws.activeGroup + 1, page.id);
  // Agent 页的拉起目录取 prevFocus：新面板区里只有它自己，得把来源页记回来（同 openAgent 的焦点顺序）。
  if (page.kind === 'agent' && source) ws.prevFocus = source;
  return page;
}

/** 整页替换：页面身份换掉、布局原位不动（欢迎页输入路径后变成目录页），焦点跟着新页。 */
export function replacePage(ws: Workspace, oldId: string, next: Page): void {
  const at = ws.pages.findIndex((p) => p.id === oldId);
  if (at < 0) return;
  ws.pages.splice(at, 1, next);
  const map: Record<string, string> = { [oldId]: next.id };
  for (const group of ws.groups) group.node = L.remap(group.node, map);
  if (ws.focused === oldId) ws.focused = next.id;
  if (ws.prevFocus === oldId) ws.prevFocus = next.id;
}

/**
 * 会自己往外分面板的页：打开一个文件 / 一份结果是在旁边分一块，目录也能被 `bay_open` 摆出来。
 * 这类标签一块面板就够——多出来的那几块是别人借位留下的，见 detachPins。
 */
function splitsOwnPanes(page: Page): boolean {
  return page.kind === 'dir' || page.kind === 'editor' || page.kind === 'translation';
}

/** 摘掉一枚标签的那块面板（不在任何面板区就什么都不做）：空出来的面板区整块收掉，复位交给调用方。 */
function takePane(ws: Workspace, pageId: string): void {
  const index = groupIndexOf(ws, pageId);
  if (index < 0) return;
  const { node } = L.removePane(ws.groups[index].node, pageId);
  if (node) {
    ws.groups[index].node = L.balance(node);
    return;
  }
  ws.groups.splice(index, 1);
  if (index < ws.activeGroup) ws.activeGroup -= 1;
  else if (index === ws.activeGroup) ws.activeGroup = Math.max(0, index - 1);
}

/**
 * 点侧栏标签：在当前面板区 = 只切焦点；在别的面板区 = 整块切过去；
 * 已关闭的标签（只剩固定标签会这样）= 新建一个只有它的面板区。
 * 固定标签多出来的面板在切区 / 切工作区时收掉（见 detachPins）。
 */
export function openTab(ws: Workspace, pageId: string): 'focus' | 'switch' | 'open' | null {
  const page = pageById(ws, pageId);
  if (!page) return null;
  // 已经显示着就只切焦点：同一块面板再点一次不能变成「分出一块」。
  if (ws.focused === pageId) return 'focus';
  if (splitsOwnPanes(page)) detachPins(ws);
  const index = groupIndexOf(ws, pageId);
  if (index === ws.activeGroup) {
    setFocus(ws, pageId);
    return 'focus';
  }
  if (index >= 0) {
    activateGroup(ws, index, pageId);
    return 'switch';
  }
  // 关闭的固定标签：有锚页就回到原分组、按组内位置打开一块面板；锚页不在了才新建独立组。
  const beforeId = page.closedBefore;
  const afterId = page.closedAfter;
  const anchor = beforeId ?? afterId;
  const target = anchor ? groupIndexOf(ws, anchor) : -1;
  page.closedBefore = undefined;
  page.closedAfter = undefined;
  if (target >= 0) {
    let insertBefore: string | null = beforeId ?? null;
    if (!beforeId && afterId) {
      const ids = L.paneIds(ws.groups[target].node);
      const at = ids.indexOf(afterId);
      insertBefore = at >= 0 ? ids[at + 1] ?? null : null;
    }
    insertPageTo(ws, pageId, target, insertBefore);
    activateGroup(ws, target, pageId);
    return 'open';
  }
  ws.groups.splice(ws.activeGroup + 1, 0, { color: nextGroupColor(ws), node: { type: 'pane', page: pageId } });
  activateGroup(ws, ws.activeGroup + 1, pageId);
  return 'open';
}

/**
 * 一个原子：一个标签一块面板。固定标签被换去开别的（拖到别区、`bay_open` 分栏、结果页顶进来）之后，
 * 同一枚标签会占着好几块面板；切区 / 切工作区 / 从高速路回来时把多出来的那几块收掉。
 * 返回被摘下来的那些固定标签（它们的页面已经复位到固定路径，视图缓存由调用方一起清）。
 */
export function detachPins(ws: Workspace): Page[] {
  const detached: Page[] = [];
  for (const page of ws.pages) {
    if (!page.pinned || !splitsOwnPanes(page)) continue;
    if (ws.groups.filter((group) => L.paneIds(group.node).includes(page.id)).length < 2) continue;
    takePane(ws, page.id);
    resetPinnedPage(page);
    detached.push(page);
  }
  return detached;
}

/** 面板区一个不剩：按侧栏顺序重开下一枚固定标签，都没有就打开 home。 */
function reopenAfterClose(ws: Workspace, removed: Page, tail: Page[], homePath: string): CloseResult {
  const nextPinned = tail.find((p) => p.pinned);
  const fallback = nextPinned ?? homePage(ws, homePath);
  ws.groups = [{ color: PALETTE[0], node: { type: 'pane', page: fallback.id } }];
  activateGroup(ws, 0);
  return { removedPage: removed, deletedPage: !removed.pinned, removedGroup: true, reopened: fallback, homeOpened: !nextPinned };
}

export type CloseResult = {
  removedPage: Page;
  /** 临时标签连页面一起删除；固定标签只从面板区移出，留在侧栏。 */
  deletedPage: boolean;
  /** 这个面板区被关空、整块消失了。 */
  removedGroup: boolean;
  /** 面板区一个不剩时顺延打开的页面（下一个固定标签，或 home）。 */
  reopened?: Page;
  /** reopened 是 home 兜底。 */
  homeOpened?: boolean;
};

/**
 * 固定标签失去它的面板就复位到固定路径：历史清成一项，视图缓存由调用方（main.ts）一起清。
 * 固定的编辑页一起复位到它固定时打开的那个文件（pinPath），下次点开还是它。
 */
function resetPinnedPage(page: Page): void {
  if (page.kind !== 'dir' && page.kind !== 'editor') return;
  page.path = page.pinPath;
  page.hist = [page.pinPath];
  page.idx = 0;
}

/** home 兜底：有同路径的目录页就复用，不制造重复页。 */
function homePage(ws: Workspace, homePath: string): Page {
  const existing = ws.pages.find((p) => p.kind === 'dir' && p.path === homePath);
  if (existing) return existing;
  const page = makePage(homePath, false);
  ws.pages.push(page);
  return page;
}

/**
 * 关标签（`⌘W` 与侧栏 ×）：从它所在面板区摘掉那块面板，临时标签连页面删除。
 * 焦点先落同面板区的相邻面板；这个面板区空了就整块消失、焦点回到它前面那个面板区
 * （新建面板区与设置页都插在当前面板区之后，关掉就回到进来的那一块）；
 * 一个面板区都不剩就按侧栏顺序重开下一个固定标签，都没有就打开 home。
 * 固定标签额外复位到固定路径（见 resetPinnedPage）。
 */
export function closePage(ws: Workspace, pageId: string, homePath: string): CloseResult | null {
  const page = pageById(ws, pageId);
  const index = groupIndexOf(ws, pageId);
  if (!page || index < 0) return null;

  const order = ws.pages.findIndex((p) => p.id === pageId);
  const tail = ws.pages.slice(order + 1);
  const inActive = index === ws.activeGroup;
  const wasFocused = ws.focused === pageId;
  // 关闭的固定标签要留在原分组里：记下它在组内的前后锚页，侧栏按这个位置插回去。
  const siblings = page.pinned ? L.paneIds(ws.groups[index].node) : [];
  const at = siblings.indexOf(pageId);
  const before = at >= 0 ? siblings[at + 1] : undefined;
  const after = at > 0 ? siblings[at - 1] : undefined;
  const { node, next } = L.removePane(ws.groups[index].node, pageId);
  if (page.pinned) {
    page.closedBefore = before;
    page.closedAfter = before ? undefined : after;
    resetPinnedPage(page);
  } else ws.pages = ws.pages.filter((p) => p.id !== pageId);
  // 焦点先还给同区相邻那块面板；面板区空了就整块消失，当前区往后顺延一块——
  // 除非它就是当前区又不在最前（关掉当前区回到它前面那块更顺），或者一块不剩（重开下一枚固定标签）。
  const keep = wasFocused && node ? (next ?? '') : '';
  if (node) ws.groups[index].node = L.balance(node);
  else {
    ws.groups.splice(index, 1);
    if (!ws.groups.length) return reopenAfterClose(ws, page, tail, homePath);
    if (inActive) activateGroup(ws, Math.max(0, index - 1));
    else if (index < ws.activeGroup) ws.activeGroup -= 1;
  }
  if (keep) setFocus(ws, keep);
  return { removedPage: page, deletedPage: !page.pinned, removedGroup: !node };
}

/** 「单栏」：只收敛当前面板区，其它面板区不动；被收掉的固定标签同样复位。 */
export function toSinglePanel(ws: Workspace): boolean {
  const ids = displayedIds(ws);
  if (ids.length <= 1) return false;
  const keep = ws.focused;
  const gone = new Set(ids.filter((id) => id !== keep && !pageById(ws, id)?.pinned));
  if (gone.size) ws.pages = ws.pages.filter((p) => !gone.has(p.id));
  for (const id of ids) {
    if (id === keep) continue;
    const page = pageById(ws, id);
    if (page?.pinned) {
      page.closedAfter = keep;
      resetPinnedPage(page);
    }
  }
  ws.groups[ws.activeGroup].node = { type: 'pane', page: keep };
  ws.prevFocus = keep;
  return true;
}

/** 默认固定标签的期望项：一个位置类入口，或一个挂载卷。 */
export type PlaceTab = { path: string; origin: PageOrigin };

/** 整页删掉：先从所有面板区里摘掉它的面板，再删页。焦点、空工作区由 ensureInvariants 收尾。 */
function dropPage(ws: Workspace, pageId: string): void {
  for (let i = ws.groups.length - 1; i >= 0; i--) {
    const { node } = L.removePane(ws.groups[i].node, pageId);
    if (node) ws.groups[i].node = L.balance(node);
    else ws.groups.splice(i, 1);
  }
  ws.pages = ws.pages.filter((page) => page.id !== pageId);
}

/**
 * 默认固定标签同步（每个工作区各一份）：把固定标签里带来源的标签对齐到期望列表。
 * - 期望里有、没有页的，补一个关着的固定标签，排在最后一个默认标签之后（还没有默认标签时排到固定标签末尾）；
 * - 期望里没有、带来源的，整页删掉（打开着的面板一起摘）；
 * - 旧数据里用户自己固定的同路径标签（如主目录）认领成默认标签，不重复；
 * - 已有标签的位置一律不动：固定标签的顺序可以被用户拖动改，这里只补和删，不按期望顺序重排。
 * 用户自己固定的其它标签不参与。返回是否改动了这个工作区。
 */
export function reconcilePlaceTabs(
  ws: Workspace,
  wanted: PlaceTab[],
  defaults: PageDefaults = DEFAULT_PAGE,
  fallbackPath = '/',
): boolean {
  const wantedByPath = new Map<string, PlaceTab>();
  for (const tab of wanted) if (!wantedByPath.has(tab.path)) wantedByPath.set(tab.path, tab);
  let changed = false;

  for (const page of ws.pages) {
    if (!page.pinned || page.kind !== 'dir' || page.origin) continue;
    const tab = wantedByPath.get(page.pinPath);
    if (!tab) continue;
    page.origin = tab.origin;
    changed = true;
  }

  const doomed = ws.pages.filter((page) => page.origin && !wantedByPath.has(page.pinPath));
  if (doomed.length) {
    for (const page of doomed) dropPage(ws, page.id);
    changed = true;
  }

  const have = new Set(ws.pages.filter((page) => page.origin).map((page) => page.pinPath));
  const missing = [...wantedByPath.values()].filter((tab) => !have.has(tab.path));
  if (missing.length) {
    const lastDefault = ws.pages.reduce((at, page, i) => (page.pinned && page.origin ? i : at), -1);
    const lastPinned = ws.pages.reduce((at, page, i) => (page.pinned ? i : at), -1);
    ws.pages.splice(
      (lastDefault >= 0 ? lastDefault : lastPinned) + 1,
      0,
      ...missing.map((tab) => {
        const page = makePage(tab.path, true, defaults);
        page.origin = tab.origin;
        return page;
      }),
    );
    changed = true;
  }

  if (changed) ensureInvariants(ws, fallbackPath);
  return changed;
}

/** 把一枚目录 / 文件页固定：固定路径 = 它此刻的路径，固定名称回默认。 */
export function pinPage(ws: Workspace, pageId: string): void {
  const page = pageById(ws, pageId);
  if (!page) return;
  page.pinned = true;
  page.pinPath = page.path;
  page.pinName = undefined;
}

/** 取消固定；固定路径与固定名称一起丢掉。不在任何面板区里的标签没有地方待，直接从侧栏移除（返回是否移除）。 */
export function unpinPage(ws: Workspace, pageId: string): boolean {
  const page = pageById(ws, pageId);
  if (!page) return false;
  page.pinned = false;
  page.pinPath = '';
  page.pinName = undefined;
  page.origin = undefined;
  if (isOpen(ws, pageId)) return false;
  ws.pages = ws.pages.filter((p) => p.id !== pageId);
  return true;
}

/**
 * 右键 / 拖进侧栏的「固定到侧边栏」：按固定路径去重，其次复用已打开的同路径临时标签，
 * 最后才新建一个未显示的固定标签。目录与文件同一套：`editor` 决定新建的是目录页还是编辑页。
 * 「路过」不算命中——某个固定标签只是此刻逛到了这个目录，不改变它自己的固定路径。
 */
export function pinPath(
  ws: Workspace,
  path: string,
  defaults: PageDefaults = DEFAULT_PAGE,
  editor?: EditorMode,
): Page {
  const existing = ws.pages.find((page) => page.pinned && page.pinPath === path);
  if (existing) return existing;
  const openTemp = ws.pages.find((page) => !page.pinned && page.path === path && isOpen(ws, page.id));
  if (openTemp) {
    openTemp.pinned = true;
    openTemp.pinPath = path;
    openTemp.pinName = undefined;
    return openTemp;
  }
  const page = editor ? makeEditorPage(path, editor, true) : makePage(path, true, defaults);
  ws.pages.push(page);
  return page;
}

/** 把一枚还不在任何面板区里的页面插进目标组：`before` 为 null 时排在末尾。 */
function insertPageTo(ws: Workspace, pageId: string, target: number, before: string | null): boolean {
  const group = ws.groups[target];
  if (!group) return false;
  const ids = L.paneIds(group.node);
  const anchor = before ?? ids[ids.length - 1];
  const moved = anchor
    ? L.dockPane(group.node, pageId, anchor, before === null ? 'right' : 'left')
    : ({ type: 'pane', page: pageId } as const);
  if (!moved) return false;
  group.node = L.balance(moved);
  ws.activeGroup = target;
  ws.focused = pageId;
  return true;
}

/**
 * 拖进侧栏的固定：按固定路径去重 / 复用已打开的临时标签，再把页面落到目标面板区的行间位置。
 * 已经在别的面板区就移过去；新建的关着标签则原地打开。
 */
export function pinPathTo(
  ws: Workspace,
  path: string,
  target: number,
  before: string | null,
  defaults: PageDefaults = DEFAULT_PAGE,
  editor?: EditorMode,
): Page | null {
  const page = pinPath(ws, path, defaults, editor);
  page.closedBefore = undefined;
  page.closedAfter = undefined;
  if (isOpen(ws, page.id)) movePageTo(ws, page.id, target, before);
  else insertPageTo(ws, page.id, target, before);
  return page;
}

export function duplicateWorkspace(ws: Workspace): Workspace {
  // 便签是全应用一张，不进副本：先把它的面板从树里摘掉，再按保留下来的页做映射。
  const dropped = new Set(ws.pages.filter((page) => page.kind === 'scratch').map((page) => page.id));
  const kept = ws.pages.filter((page) => !dropped.has(page.id));
  const pages = kept.map((page) => {
    const copy =
      page.kind === 'settings'
        ? makeSettingsPage()
        : page.kind === 'agent'
          ? makeAgentPage(page.agent)
          : page.kind === 'translation'
            ? makeResultPage()
            : page.kind === 'welcome'
              ? makeWelcomePage()
              : page.kind === 'editor'
                ? makeEditorPage(page.path, page.editorMode ?? 'edit')
                : page.kind === 'hosts'
                  ? makeHostsPage()
                  : page.kind === 'shell'
                    ? makeShellToolPage()
                    : makePage(page.path, page.pinned);
    copy.pinned = page.pinned;
    copy.pinPath = page.pinPath;
    copy.pinName = page.pinName;
    copy.mode = page.mode;
    copy.sort = { ...page.sort };
    copy.hist = [...page.hist];
    copy.idx = page.idx;
    return copy;
  });
  const map: Record<string, string> = {};
  kept.forEach((page, i) => {
    map[page.id] = pages[i].id;
  });
  const groups = ws.groups
    .map((group) => {
      let node: LayoutNode | null = group.node;
      for (const id of dropped) {
        if (!node) break;
        node = L.removePane(node, id).node;
      }
      return node ? { color: group.color, node: L.remap(node, map) } : null;
    })
    .filter((group): group is GroupLayout => Boolean(group));
  if (!pages.length) pages.push(makePage('/', false));
  if (!groups.length) {
    groups.push({ color: PALETTE[0], node: { type: 'pane', page: pages[0].id } });
  }
  const activeGroup = Math.min(ws.activeGroup, groups.length - 1);
  const first = L.paneIds(groups[activeGroup].node)[0] ?? pages[0].id;
  return {
    id: uid('ws'),
    name: `${ws.name} 副本`,
    color: PALETTE[(PALETTE.indexOf(ws.color) + 1) % PALETTE.length],
    pages,
    groups,
    activeGroup,
    focused: map[ws.focused] ?? first,
    prevFocus: map[ws.prevFocus] ?? first,
  };
}

/** 当前面板区里已经显示着的某一类页面。 */
function shownInActiveGroup(ws: Workspace, kind: PageKind): Page | null {
  for (const id of displayedIds(ws)) {
    const page = pageById(ws, id);
    if (page?.kind === kind) return page;
  }
  return null;
}

/**
 * 焦点面板是欢迎页时它先让位——欢迎页不与别的面板共存：删页、这块面板原地换成新页。
 * 它总是独占整个面板区，所以整棵树就是一个叶子；换页后焦点与 prevFocus 都落到新页。
 */
function welcomeGivesWay(ws: Workspace, group: GroupLayout, page: Page): boolean {
  const current = focusedPage(ws);
  if (current?.kind !== 'welcome') return false;
  ws.pages = ws.pages.filter((p) => p.id !== current.id);
  group.node = { type: 'pane', page: page.id };
  ws.focused = page.id;
  ws.prevFocus = page.id;
  return true;
}

/**
 * 非目录页也能往当前面板区里再分一块面板；欢迎页走让位（见 welcomeGivesWay），不开分栏。
 */
function splitIntoGroup(ws: Workspace, group: GroupLayout, page: Page): void {
  if (welcomeGivesWay(ws, group, page)) return;
  group.node = { type: 'split', dir: 'row', ratio: 0.5, a: group.node, b: { type: 'pane', page: page.id } };
  ws.prevFocus = ws.focused;
}

/**
 * 钉出结果面板：当前面板区里已经有一块就复用它，没有就在右侧分一块（或按设置单独起一个面板区）。
 * `focus` 为假时只把面板摆出来，焦点留在用户手上——自动打开不能把人从正在挑的文件上拽走。
 * 别处的结果面板不动——每个面板区各管自己那块。
 */
export function openResultPage(
  ws: Workspace,
  place: 'group' | 'ownGroup' = 'group',
  options: { focus?: boolean } = {},
): Page {
  const focus = options.focus ?? true;
  const reusable = place === 'group' ? shownInActiveGroup(ws, 'translation') : null;
  if (reusable) {
    if (focus) setFocus(ws, reusable.id);
    return reusable;
  }
  const page = makeResultPage();
  ws.pages.push(page);
  if (place === 'ownGroup') {
    ws.groups.splice(ws.activeGroup + 1, 0, { color: nextGroupColor(ws), node: { type: 'pane', page: page.id } });
    activateGroup(ws, ws.activeGroup + 1, page.id);
    return page;
  }
  const current = focusedPage(ws);
  const group = ws.groups[ws.activeGroup];
  if (current && isDirPage(current)) {
    group.node = L.balance(L.splitAt(group.node, current.id, 'row', page.id));
  } else {
    splitIntoGroup(ws, group, page);
  }
  if (focus) {
    ws.prevFocus = ws.focused;
    ws.focused = page.id;
  }
  return page;
}

/**
 * 把某个目录摆出来（MCP 的 `bay_open`）：`group` 在当前面板区右侧分栏、`ownGroup` 单开一个面板区。
 * 不抢键盘焦点——用户可能正在重命名或正在别处打字。
 */
export function openDirPage(
  ws: Workspace,
  path: string,
  place: 'group' | 'ownGroup' = 'group',
  defaults: PageDefaults = DEFAULT_PAGE,
): Page {
  const page = makePage(path, false, defaults);
  ws.pages.push(page);
  if (place === 'ownGroup') {
    ws.groups.splice(ws.activeGroup + 1, 0, { color: nextGroupColor(ws), node: { type: 'pane', page: page.id } });
    activateGroup(ws, ws.activeGroup + 1, page.id);
    return page;
  }
  const current = focusedPage(ws);
  const group = ws.groups[ws.activeGroup];
  if (current && isDirPage(current)) {
    group.node = L.balance(L.splitAt(group.node, current.id, 'row', page.id));
  } else {
    splitIntoGroup(ws, group, page);
  }
  return page;
}

/**
 * 打开 Agent 面板：只在当前面板区里找已有的那块，没有就在右侧新分一块。别处的 Agent 面板不动——
 * 每个面板区可以有自己的一块。
 * `focus` 为真时把焦点交给 Agent 面板（工具栏点进来的）；发起翻译时给假，焦点留在正在挑的文件上。
 */
export function openAgent(ws: Workspace, options: { focus?: boolean } = {}): { page: Page; created: boolean } {
  const shown = shownInActiveGroup(ws, 'agent');
  if (shown) {
    if (options.focus) setFocus(ws, shown.id);
    return { page: shown, created: false };
  }
  const page = makeAgentPage();
  ws.pages.push(page);
  const current = focusedPage(ws);
  const group = ws.groups[ws.activeGroup];
  if (current && current.kind === 'dir') {
    group.node = L.balance(L.splitAt(group.node, current.id, 'row', page.id));
    setFocus(ws, current.id);
  } else {
    splitIntoGroup(ws, group, page);
  }
  if (options.focus) setFocus(ws, page.id);
  return { page, created: true };
}

/**
 * Agent 页是「从哪个目录拉起来的」：焦点还在目录页就是它；焦点已经挪进 Agent 页，
 * 就取上一块（openAgent 把 Agent 页开在当前目录旁边，焦点让给 Agent 页后 prevFocus 正是它）；
 * 都不是（设置页、恢复出来的布局）给 home —— 交给 agent 的目录只能是用户看得见的那个。
 */
export function launchDirOf(ws: Workspace, home: string): string {
  const focused = focusedPage(ws);
  if (focused?.kind === 'dir') return focused.path;
  const prev = pageById(ws, ws.prevFocus);
  if (prev?.kind === 'dir') return prev.path;
  return home || '/';
}

/** 当前面板区里那块编辑页（没有就 undefined）：换文件之前先问它要不要补存。 */
export function shownEditor(ws: Workspace): Page | null {
  return shownInActiveGroup(ws, 'editor');
}

/**
 * 打开编辑页：换工作区里那一块临时编辑器的文件；没有就在当前面板区右侧分一块。
 * - 临时编辑器只换文件，不碰固定住的那块（它是另一枚标签，只开它自己那个文件）；
 * - 临时编辑器**不在当前面板区**（在别的区开着）：把它挪进当前区、接替焦点面板那块——一个文件只占一块面板，
 *   不为了它把当前面板区再拆一次；
 * - 它已被当前面板区里的固定编辑器（只开自己那个文件、永远不让位）挡着：`blocked` 交回调用方处理。
 */
export function openEditorPage(
  ws: Workspace,
  path: string,
  mode: EditorMode,
  options: { fresh?: boolean } = {},
): { page: Page; created: boolean; blocked?: boolean } {
  const temp = options.fresh ? undefined : ws.pages.find((page) => page.kind === 'editor' && !page.pinned);
  // 临时编辑器已经不占面板了（那块被借去装了别的页，见 detachPins）：新起一块，别把人家的面板换掉。
  if (temp && groupIndexOf(ws, temp.id) < 0) return openEditorPage(ws, path, mode, { fresh: true });
  if (temp) {
    const group = groupIndexOf(ws, temp.id);
    // 当前面板区里那块编辑页被固定住了：它是另一枚标签，不动作、不换焦点。
    if (group !== ws.activeGroup && focusedPage(ws)?.pinned) return { page: temp, created: false, blocked: true };
    temp.path = path;
    temp.editorMode = mode;
    if (group === ws.activeGroup) {
      setFocus(ws, temp.id);
      return { page: temp, created: false };
    }
    {
      // 在别的面板区里：摘掉那块面板（空了就整块收掉），让它接替当前焦点那块叶子。
      const { node } = L.removePane(ws.groups[group].node, temp.id);
      if (node) ws.groups[group].node = L.balance(node);
      else ws.groups.splice(group, 1);
      const active = ws.groups[ws.activeGroup];
      const host = active && L.paneIds(active.node).includes(ws.focused) ? ws.focused : active ? L.paneIds(active.node)[0] : '';
      if (host) active.node = L.replaceLeaf(active.node, host, temp.id);
      activateGroup(ws, ws.activeGroup, temp.id);
      return { page: temp, created: false };
    }
  }
  const page = makeEditorPage(path, mode);
  ws.pages.push(page);
  const current = focusedPage(ws);
  const group = ws.groups[ws.activeGroup];
  if (current && current.kind === 'dir') {
    group.node = L.balance(L.splitAt(group.node, current.id, 'row', page.id));
  } else {
    splitIntoGroup(ws, group, page);
  }
  ws.prevFocus = ws.focused;
  ws.focused = page.id;
  return { page, created: true };
}

/**
 * 打开一块全局页（设置 / 会话）：每个工作区至多一个，打开时独占一个面板区。
 * 已打开（任一面板区）就切过去并聚焦；否则新建一个只有它的面板区，插在当前面板区之后并切过去。
 * 打开之后用户可以把它拖进别的面板区组合，读回时不再强制拆开。
 */
function openSoloPage(ws: Workspace, match: (page: Page) => boolean, make: () => Page): { page: Page; created: boolean } {
  let page = ws.pages.find(match);
  const created = !page;
  if (!page) {
    page = make();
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
  ws.groups.splice(at, 0, { color: nextGroupColor(ws), node: { type: 'pane', page: page.id } });
  activateGroup(ws, at, page.id);
  return { page, created };
}

export function openSettings(ws: Workspace): { page: Page; created: boolean } {
  return openSoloPage(ws, (page) => page.kind === 'settings', makeSettingsPage);
}

export function openSessions(ws: Workspace): { page: Page; created: boolean } {
  return openSoloPage(ws, (page) => page.kind === 'sessions', makeSessionsPage);
}

/**
 * 帮助与更新日志是同一页的两篇：页至多一块（独占一个面板区），`doc` 只是「开出来落在哪一篇」。
 * 所以再开另一篇不是再开一块，而是把这一页换到那一篇——索引顶上的分段控件看的就是它。
 */
export function openDoc(ws: Workspace, doc: DocId): { page: Page; created: boolean } {
  let created = false;
  const page = openSoloPage(
    ws,
    (p) => p.kind === 'doc',
    () => {
      created = true;
      return makeDocPage(doc);
    },
  ).page;
  // 已经开着的那一页：只是换到另一篇。新建的那一页建出来就是这一篇，这里不写。
  if (!created) page.doc = doc;
  return { page, created };
}

/**
 * 修不变量：至少一个页面，面板区列表合法，焦点在当前面板区里。
 * 临时标签与面板 1:1：没有面板的临时页（旧 state 里未显示的临时标签）直接丢弃。
 * 固定标签的固定路径在旧数据里可能缺，补齐成它当前的路径。
 */
export function ensureInvariants(ws: Workspace, fallbackPath: string): void {
  if (!ws.pages.length) ws.pages.push(makePage(fallbackPath));
  for (const page of ws.pages) {
    if (page.pinned && (page.kind === 'dir' || page.kind === 'editor') && !page.pinPath) page.pinPath = page.path;
    if (page.pinned && groupIndexOf(ws, page.id) >= 0) {
      page.closedAfter = undefined;
      page.closedBefore = undefined;
    }
    if (!page.pinned && (page.pinPath || page.pinName)) {
      page.pinPath = '';
      page.pinName = undefined;
    }
    if (!page.pinned) {
      page.closedAfter = undefined;
      page.closedBefore = undefined;
    }
  }
  const ids = new Set(ws.pages.map((p) => p.id));
  ws.groups = normalizeGroupList(ws.groups, ids, ws.pages[0].id);
  const shown = new Set(ws.groups.flatMap((group) => L.paneIds(group.node)));
  ws.pages = ws.pages.filter((p) => p.pinned || shown.has(p.id));
  // 工作区里已经没有临时编辑器，却有固定编辑页被关掉了：它点开时没有着落（见 openEditorPage），
  // 在读回布局时先补一块面板，装的还是固定时那个文件——和点侧栏里那枚标签一模一样。
  if (!ws.pages.some((p) => p.kind === 'editor' && !p.pinned)) {
    const orphan = ws.pages.find((p) => p.kind === 'editor' && p.pinned && p.pinPath && !shown.has(p.id));
    if (orphan) {
      ws.groups.splice(ws.activeGroup + 1, 0, { color: nextGroupColor(ws), node: { type: 'pane', page: orphan.id } });
      activateGroup(ws, ws.activeGroup + 1, orphan.id);
    }
  }
  ws.activeGroup = Math.max(0, Math.min(Math.trunc(ws.activeGroup) || 0, ws.groups.length - 1));
  const displayed = displayedIds(ws);
  if (!displayed.includes(ws.focused)) ws.focused = displayed[0];
  if (!displayed.includes(ws.prevFocus)) ws.prevFocus = ws.focused;
}
