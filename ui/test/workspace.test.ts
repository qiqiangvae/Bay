import { describe, expect, it } from 'vitest';
import { balance, paneIds, removePane, splitAt } from '../src/layout';
import type { GroupLayout, Page, Workspace } from '../src/types';
import {
  activateGroup,
  clonePage,
  closePage,
  detachPins,
  curGroup,
  displayedIds,
  duplicateWorkspace,
  ensureInvariants,
  focusedPage,
  makeEditorPage,
  groupIndexOf,
  groupOrder,
  isDirPage,
  isDisplayed,
  isSoloPage,
  isOpen,
  launchDirOf,
  makeAgentPage,
  makeDocPage,
  makeHostsPage,
  makePage,
  makeScratchPage,
  makeSessionsPage,
  makeShellToolPage,
  makeResultPage,
  makeSettingsPage,
  makeWelcomePage,
  makeWorkspace,
  moveClosedPageTo,
  moveGroupTo,
  movePageTo,
  movePageToNewGroup,
  movePinnedTo,
  newGroup,
  openAgent,
  openDirPage,
  openEditorPage,
  openResultPage,
  openDoc,
  openSessions,
  openPathInNewGroup,
  openSettings,
  openTab,
  paneCount,
  pinPage,
  pinPath,
  pinPathTo,
  replacePage,
  reconcilePlaceTabs,
  reopenClosedTab,
  splitFocused,
  splitToPath,
  setFocus,
  switcherOrder,
  tabOrderIds,
  toSinglePanel,
  transferTarget,
  unpinPage,
} from '../src/workspace';

/** 造第二个面板区：复制焦点页（＝「从当前路径」模式的产物）。结构测试只需要「多一块面板区」。 */
const newCopyGroup = (ws: Workspace) => newGroup(ws, clonePage(focusedPage(ws)!));

const HOME = '/Users/test/home';

function fixture(): Workspace {
  return makeWorkspace('测试', 'blue', [HOME, '/Users/test/Projects'], ['/Users/test/Downloads']);
}

function homeOnly(): Workspace {
  return makeWorkspace('测试', 'blue', [HOME]);
}

describe('面板区与标签', () => {
  it('starts with one panel area holding one panel', () => {
    const ws = fixture();
    expect(ws.groups).toHaveLength(1);
    expect(ws.activeGroup).toBe(0);
    expect(paneCount(ws)).toBe(1);
    expect(ws.focused).toBe(ws.pages[0].id);
    expect(ws.prevFocus).toBe(ws.pages[0].id);
  });

  it('⌘D copies the focused page inside the current panel area only', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    // 先造一个独立的面板区，⌘D 不该碰它。
    newCopyGroup(ws);
    const otherGroup = paneIds(ws.groups[1].node);
    openTab(ws, home.id);
    expect(ws.activeGroup).toBe(0);
    const copy = splitFocused(ws, 'col')!;
    expect(copy.path).toBe(home.path);
    expect(paneIds(curGroup(ws))).toEqual([home.id, copy.id]);
    expect(paneIds(ws.groups[1].node)).toEqual(otherGroup);
    expect(ws.focused).toBe(copy.id);
    expect(ws.prevFocus).toBe(home.id);
  });

  it('the split copy is a temp tab, so closing the tab removes the page', () => {
    const ws = homeOnly();
    const copy = splitFocused(ws, 'row')!;
    expect(copy.pinned).toBe(false);
    const result = closePage(ws, copy.id, HOME);
    expect(result?.deletedPage).toBe(true);
    expect(ws.pages.some((p) => p.id === copy.id)).toBe(false);
    expect(paneCount(ws)).toBe(1);
  });

  it('the sidebar + opens the given page in a new panel area right after it', () => {
    const ws = homeOnly();
    splitFocused(ws, 'row');
    const page = clonePage(focusedPage(ws)!);
    const created = newGroup(ws, page);
    expect(ws.groups).toHaveLength(2);
    expect(ws.activeGroup).toBe(1);
    expect(paneIds(ws.groups[1].node)).toEqual([created.id]);
    expect(ws.focused).toBe(created.id);
    expect(created.path).toBe(ws.pages[0].path);
  });

  it('refuses to split the settings page', () => {
    const ws = homeOnly();
    const settings = openSettings(ws)!.page;
    expect(ws.focused).toBe(settings.id);
    expect(splitFocused(ws, 'row')).toBeNull();
    expect(paneCount(ws)).toBe(1);
  });

  it('opens a path in a new panel area right after the current one', () => {
    const ws = homeOnly();
    const page = openPathInNewGroup(ws, '/Users/test/Documents', { mode: 'list', sort: { key: 'size', dir: -1 } })!;
    expect(ws.groups).toHaveLength(2);
    expect(ws.activeGroup).toBe(1);
    expect(paneIds(ws.groups[1].node)).toEqual([page.id]);
    expect(ws.focused).toBe(page.id);
    expect(page.sort.key).toBe('size');
  });

  it('splits to a new path in the current panel area', () => {
    const ws = homeOnly();
    const page = splitToPath(ws, '/Users/test/Movies', { mode: 'icons', sort: { key: 'mtime', dir: -1 } })!;
    expect(paneIds(curGroup(ws))).toContain(page.id);
    expect(page.mode).toBe('icons');
    expect(ws.pages).toHaveLength(2);
  });

  it('clicking a tab: focus in the same area, switch area for another, new area for a closed one', () => {
    const ws = fixture();
    const home = ws.pages[0];
    const projects = ws.pages.find((p) => p.pinned && p.id !== home.id)!;

    expect(openTab(ws, home.id)).toBe('focus');
    expect(ws.focused).toBe(home.id);

    // 已关闭的固定标签：新建一个只有它的面板区。
    expect(openTab(ws, projects.id)).toBe('open');
    expect(ws.groups).toHaveLength(2);
    expect(ws.activeGroup).toBe(1);
    expect(paneIds(curGroup(ws))).toEqual([projects.id]);

    // 点另一面板区里的标签：整块切过去，焦点落在它那块面板上，不搬内容。
    expect(openTab(ws, home.id)).toBe('switch');
    expect(ws.activeGroup).toBe(0);
    expect(ws.focused).toBe(home.id);
    expect(ws.groups).toHaveLength(2);
  });
});

describe('关标签的焦点顺延', () => {
  it('lands on the next panel in pre-order, else the previous one', () => {
    const ws = homeOnly();
    const a = ws.pages[0].id;
    const b = splitFocused(ws, 'row')!.id;
    const c = splitFocused(ws, 'col')!.id;
    expect(paneIds(curGroup(ws))).toEqual([a, b, c]);
    closePage(ws, c, HOME);
    expect(ws.focused).toBe(b);
    closePage(ws, b, HOME);
    expect(ws.focused).toBe(a);
    expect(ws.groups).toHaveLength(1);
  });

  it('removes an emptied panel area and goes back to the panel area it came from', () => {
    const ws = homeOnly();
    newCopyGroup(ws);
    const copy = ws.focused;
    expect(ws.groups).toHaveLength(2);
    const result = closePage(ws, copy, HOME);
    expect(result?.removedGroup).toBe(true);
    expect(ws.groups).toHaveLength(1);
    expect(ws.activeGroup).toBe(0);
    expect(ws.focused).toBe(displayedIds(ws)[0]);
  });

  it('falls forward to the previous panel area when the last one empties', () => {
    const ws = homeOnly();
    const first = ws.focused;
    newCopyGroup(ws);
    const copy = ws.focused;
    // 切回第一个面板区，关掉它唯一的面板。固定标签留在本组，这一组不消失。
    openTab(ws, first);
    expect(ws.activeGroup).toBe(0);
    closePage(ws, first, HOME);
    expect(ws.groups).toHaveLength(2);
    expect(ws.activeGroup).toBe(1);
    expect(ws.focused).toBe(copy);
    expect(ws.pages.find((p) => p.id === first)?.closedGroup).toBe(ws.groups[0].id);
  });

  it('reopens the next pinned tab when no panel is open anywhere', () => {
    const ws = fixture();
    const home = ws.pages[0];
    const projects = ws.pages.find((p) => p.pinned && p.id !== home.id)!;
    const result = closePage(ws, home.id, HOME);
    expect(result?.removedGroup).toBe(false);
    expect(result?.deletedPage).toBe(false);
    expect(result?.homeOpened).toBe(false);
    expect(result?.reopened?.id).toBe(projects.id);
    expect(paneIds(curGroup(ws))).toEqual([projects.id]);
    expect(ws.focused).toBe(projects.id);
    // home 仍是本组的关闭成员，组保持原位。
    expect(ws.groups).toHaveLength(1);
    expect(home.closedGroup).toBe(ws.groups[0].id);
  });

  it('opens home when no tab is left, reusing an existing home page', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const result = closePage(ws, home.id, HOME);
    expect(result?.homeOpened).toBe(true);
    expect(result?.reopened?.path).toBe(HOME);
    expect(ws.pages).toHaveLength(1);
    expect(paneIds(curGroup(ws))).toEqual([home.id]);
  });

  it('keeps a fixed tab in the sidebar when its panel goes away', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const copy = splitFocused(ws, 'row')!;
    const result = closePage(ws, home.id, HOME);
    expect(result?.deletedPage).toBe(false);
    expect(result?.removedGroup).toBe(false);
    expect(ws.pages.some((p) => p.id === home.id)).toBe(true);
    expect(isOpen(ws, home.id)).toBe(false);
    expect(isDisplayed(ws, home.id)).toBe(false);
    expect(ws.focused).toBe(copy.id);
  });

  it('deletes a temp tab with its panel', () => {
    const ws = fixture();
    const temp = ws.pages.find((p) => !p.pinned)!;
    openTab(ws, temp.id);
    expect(isOpen(ws, temp.id)).toBe(true);
    const result = closePage(ws, temp.id, HOME);
    expect(result?.deletedPage).toBe(true);
    expect(ws.pages.some((p) => p.id === temp.id)).toBe(false);
  });

  it('ignores a tab that is not in any panel area', () => {
    const ws = fixture();
    const closed = ws.pages.find((p) => p.pinned && !isOpen(ws, p.id))!;
    expect(closePage(ws, closed.id, HOME)).toBeNull();
  });
});

describe('工作区与设置页', () => {
  it('pins, clamps focus and repairs a broken workspace', () => {
    const ws = fixture();
    ws.activeGroup = 9;
    ws.focused = 'missing';
    ws.prevFocus = 'missing';
    ws.groups = [{ id: 'g7', color: 'blue', node: { type: 'pane', page: 'missing' } }];
    ensureInvariants(ws, HOME);
    expect(ws.activeGroup).toBe(0);
    expect(ws.groups).toHaveLength(1);
    expect(displayedIds(ws)).toContain(ws.focused);
    expect(ws.prevFocus).toBe(ws.focused);
  });

  it('opens the settings page in its own panel area', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const first = openSettings(ws)!;
    expect(first.created).toBe(true);
    expect(first.page.kind).toBe('settings');
    // 设置页独占一块面板区：插在当前面板区之后，目录面板原样不动。
    expect(ws.groups).toHaveLength(2);
    expect(ws.activeGroup).toBe(1);
    expect(paneIds(ws.groups[0].node)).toEqual([home.id]);
    expect(paneIds(ws.groups[1].node)).toEqual([first.page.id]);
    expect(paneCount(ws)).toBe(1);
    expect(ws.focused).toBe(first.page.id);

    const again = openSettings(ws)!;
    expect(again.created).toBe(false);
    expect(ws.groups).toHaveLength(2);
    expect(ws.pages.filter((p) => p.kind === 'settings')).toHaveLength(1);
  });

  it('帮助与更新日志是同一页的两篇：至多一块，换篇不开第二块', () => {
    const ws = homeOnly();
    const help = openDoc(ws, 'help');
    expect(help.created).toBe(true);
    expect(help.page.kind).toBe('doc');
    expect(help.page.doc).toBe('help');
    expect(isSoloPage(help.page)).toBe(true);
    // 没开过：再开另一篇是换到那一篇，不是再开一块。
    const changelog = openDoc(ws, 'changelog');
    expect(changelog.created).toBe(false);
    expect(changelog.page.id).toBe(help.page.id);
    expect(changelog.page.doc).toBe('changelog');
    expect(openDoc(ws, 'help').page.doc).toBe('help');
    expect(ws.groups).toHaveLength(2);
    expect(ws.pages.filter((p) => p.kind === 'doc')).toHaveLength(1);
  });

  it('closes the settings panel area and lands back on the previous one', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const settings = openSettings(ws)!.page;
    expect(ws.activeGroup).toBe(1);

    const result = closePage(ws, settings.id, HOME);
    expect(result?.removedGroup).toBe(true);
    expect(ws.groups).toHaveLength(1);
    expect(ws.activeGroup).toBe(0);
    expect(ws.focused).toBe(home.id);
    expect(ws.pages.some((p) => p.kind === 'settings')).toBe(false);
  });

  it('switches back to the settings panel area when it is already open elsewhere', () => {
    const ws = homeOnly();
    const settings = openSettings(ws)!.page;
    activateGroup(ws, 0);
    newCopyGroup(ws);
    expect(ws.activeGroup).toBe(1);
    const again = openSettings(ws)!;
    expect(again.created).toBe(false);
    expect(ws.activeGroup).toBe(2);
    expect(ws.focused).toBe(settings.id);
  });

  it('collapses only the current panel area to a single panel', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const copy = splitFocused(ws, 'row')!;
    newCopyGroup(ws);
    const otherGroup = paneIds(ws.groups[1].node);
    openTab(ws, copy.id);
    expect(ws.activeGroup).toBe(0);
    expect(paneCount(ws)).toBe(2);
    expect(toSinglePanel(ws)).toBe(true);
    expect(paneCount(ws)).toBe(1);
    expect(ws.focused).toBe(copy.id);
    expect(ws.pages.some((p) => p.id === home.id)).toBe(true);
    expect(ws.groups).toHaveLength(2);
    expect(paneIds(ws.groups[1].node)).toEqual(otherGroup);
  });

  it('duplicates a workspace with independent trees, pages and active panel area', () => {
    const ws = homeOnly();
    newCopyGroup(ws);
    openSettings(ws);
    const copy = duplicateWorkspace(ws);
    expect(copy.groups).toHaveLength(ws.groups.length);
    expect(copy.activeGroup).toBe(ws.activeGroup);
    expect(copy.pages).toHaveLength(ws.pages.length);
    for (const group of copy.groups) for (const id of paneIds(group.node)) expect(copy.pages.some((p) => p.id === id)).toBe(true);
    expect(copy.pages.filter((p) => p.kind === 'settings')).toHaveLength(1);
    for (const page of copy.pages) expect(ws.pages.some((p) => p.id === page.id)).toBe(false);
    expect(copy.name).toBe('测试 副本');
  });

  it('transfer target stays inside the current panel area', () => {
    const ws = homeOnly();
    expect(transferTarget(ws)).toBeNull();
    newCopyGroup(ws);
    expect(transferTarget(ws)).toBeNull();
    splitFocused(ws, 'row');
    expect(transferTarget(ws)).toBe(ws.prevFocus);
  });

  it('transfer target skips the Trash pane', () => {
    const isTrash = (page: Page): boolean => page.path === '/Users/test/.Trash';
    const onlyTrash = homeOnly();
    const home = onlyTrash.pages[0];
    const trash = splitFocused(onlyTrash, 'row')!;
    trash.path = '/Users/test/.Trash';
    setFocus(onlyTrash, home.id);
    expect(transferTarget(onlyTrash)).toBe(trash.id);
    expect(transferTarget(onlyTrash, isTrash)).toBeNull();

    const ws = homeOnly();
    const first = ws.pages[0];
    const normal = splitFocused(ws, 'row')!;
    normal.path = '/Users/test/Projects';
    const extraTrash = splitFocused(ws, 'row')!;
    extraTrash.path = '/Users/test/.Trash';
    setFocus(ws, first.id);
    expect(ws.prevFocus).toBe(extraTrash.id);
    expect(transferTarget(ws, isTrash)).toBe(normal.id);
  });

  it('pinning and unpinning only moves the tag between sections', () => {
    const ws = fixture();
    const pinned = ws.pages[0];
    expect(unpinPage(ws, pinned.id)).toBe(false);
    expect(ws.pages.find((p) => p.id === pinned.id)?.pinned).toBe(false);
    pinPage(ws, pinned.id);
    expect(ws.pages.find((p) => p.id === pinned.id)?.pinned).toBe(true);
    expect(ws.pages).toHaveLength(3);
  });

  it('unpinning a closed fixed tag removes it from the sidebar', () => {
    const ws = fixture();
    const closed = ws.pages.find((p) => p.pinned && !isOpen(ws, p.id))!;
    expect(unpinPage(ws, closed.id)).toBe(true);
    expect(ws.pages.some((p) => p.id === closed.id)).toBe(false);
  });

  it('pinPath appends a closed fixed tag and dedupes by fixed path', () => {
    const ws = fixture();
    pinPath(ws, '/Users/test/Downloads');
    const downloads = ws.pages.find((p) => p.pinned && p.path === '/Users/test/Downloads')!;
    expect(downloads.pinned).toBe(true);
    expect(downloads.pinPath).toBe('/Users/test/Downloads');
    expect(isOpen(ws, downloads.id)).toBe(false);
    pinPath(ws, '/Users/test/Movies');
    const movies = ws.pages.find((p) => p.pinned && p.path === '/Users/test/Movies')!;
    expect(groupIndexOf(ws, movies.id)).toBe(-1);
    const count = ws.pages.length;
    pinPath(ws, '/Users/test/Movies');
    expect(ws.pages.length).toBe(count);
  });
});

describe('侧栏顺序', () => {
  it('stays put when the active panel area changes', () => {
    const ws = homeOnly();
    const first = newCopyGroup(ws)!;
    const third = newCopyGroup(ws)!;
    expect(ws.groups).toHaveLength(3);
    const orderBefore = tabOrderIds(ws);
    expect(orderBefore).toEqual([ws.pages[0].id, first.id, third.id]);

    openTab(ws, first.id);
    expect(ws.activeGroup).toBe(1);
    openTab(ws, third.id);
    expect(ws.activeGroup).toBe(2);
    expect(tabOrderIds(ws)).toEqual(orderBefore);

    // ⌘D 只改当前面板区内部的面板树，别的面板区的标签跟着它保持相邻。
    splitFocused(ws, 'row');
    const orderAfter = tabOrderIds(ws);
    expect(orderAfter.slice(0, 2)).toEqual(orderBefore.slice(0, 2));
    expect(orderAfter[2]).toBe(third.id);
    expect(orderAfter).toHaveLength(4);
  });
});

describe('拖动排序', () => {
  it('固定标签：只重排固定标签占的那几格，临时标签的位置不动', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME, '/Users/test/Projects']);
    const copy = newCopyGroup(ws)!;
    expect(ws.pages.map((page) => page.id)).toEqual([ws.pages[0].id, copy.id, ws.pages[2].id]);
    const projects = ws.pages[2];
    const orderBefore = tabOrderIds(ws);

    expect(movePinnedTo(ws, projects.id, 0)).toBe(true);
    expect(ws.pages.filter((page) => page.pinned).map((page) => page.path)).toEqual(['/Users/test/Projects', HOME]);
    expect(ws.pages[1].id).toBe(copy.id);
    expect(tabOrderIds(ws)).toEqual(orderBefore);

    expect(movePinnedTo(ws, projects.id, 0)).toBe(false);
    expect(movePinnedTo(ws, 'missing', 0)).toBe(false);
  });

  it('面板区段：整块面板区换位置，当前面板区跟着自己那块走', () => {
    const ws = homeOnly();
    const home = ws.pages[0].id;
    const second = newCopyGroup(ws)!;
    const third = newCopyGroup(ws)!;
    expect(ws.groups).toHaveLength(3);
    expect(ws.activeGroup).toBe(2);

    expect(moveGroupTo(ws, 2, 0)).toBe(true);
    expect(tabOrderIds(ws)).toEqual([third.id, home, second.id]);
    expect(ws.activeGroup).toBe(0);
    expect(ws.focused).toBe(third.id);
    expect(ws.pages).toHaveLength(3);

    expect(moveGroupTo(ws, 0, 0)).toBe(false);
    expect(moveGroupTo(ws, 3, 0)).toBe(false);
    // 落到最后：before = null；当前面板区跟着自己那块走。
    expect(moveGroupTo(ws, 0, null)).toBe(true);
    expect(tabOrderIds(ws)).toEqual([home, second.id, third.id]);
    expect(ws.activeGroup).toBe(2);
    // 挪到自己原来的位置不算改动。
    expect(moveGroupTo(ws, 1, 2)).toBe(false);
  });

  it('拖到「新建面板区」：从多标签组摘出来，末尾单独成组并切过去', () => {
    const ws = homeOnly();
    const home = ws.pages[0].id;
    const copy = splitFocused(ws, 'row')!;
    const other = newCopyGroup(ws)!;

    expect(movePageToNewGroup(ws, copy.id)).toBe(true);
    expect(tabOrderIds(ws)).toEqual([home, other.id, copy.id]);
    expect(ws.activeGroup).toBe(2);
    expect(ws.focused).toBe(copy.id);
    expect(groupIndexOf(ws, copy.id)).toBe(2);
    // 原组还在，只是少了一枚标签。
    expect(paneIds(ws.groups[0].node)).toEqual([home]);
  });

  it('拖到「新建面板区」：原组只剩这一枚 / 关闭的固定标签 / 不存在的页都不动', () => {
    const ws = fixture();
    // 单面板组：单独成组等于没变。
    expect(movePageToNewGroup(ws, ws.pages[0].id)).toBe(false);
    // 关闭的固定标签不在面板树里。
    const closed = ws.pages.find((page) => page.pinned && groupIndexOf(ws, page.id) < 0)!;
    expect(movePageToNewGroup(ws, closed.id)).toBe(false);
    expect(movePageToNewGroup(ws, 'missing')).toBe(false);
    expect(ws.groups).toHaveLength(1);
  });

  it('非整组拖动只增删组，不改变已有标签组的先后', () => {
    const ws = homeOnly();
    const home = ws.pages[0].id;
    const second = newCopyGroup(ws)!;
    const third = newCopyGroup(ws)!;
    const refs = ws.groups.slice();
    const existingOrder = () => ws.groups.filter((group) => refs.includes(group));

    // 点标签、切面板区
    openTab(ws, home);
    activateGroup(ws, 2);
    expect(existingOrder()).toEqual(refs);

    // 组内换位、跨组拖动单枚标签
    const temp = splitFocused(ws, 'row')!;
    expect(movePageTo(ws, temp.id, 2, third.id)).toBe(true);
    expect(movePageTo(ws, temp.id, 1, second.id)).toBe(true);
    expect(existingOrder()).toEqual(refs);

    // 新建面板区：在当前位置插入一组
    newCopyGroup(ws);
    expect(existingOrder()).toEqual(refs);

    // 关闭标签：只减组内标签，不动组顺序
    closePage(ws, temp.id, HOME);
    expect(existingOrder()).toEqual(refs);
  });

  it('拖到「新建面板区」只在末尾追加组，不改变已有组的先后', () => {
    const ws = homeOnly();
    const home = ws.pages[0].id;
    const copy = newCopyGroup(ws)!;
    const second = splitFocused(ws, 'row')!;
    const refs = ws.groups.slice();

    expect(movePageToNewGroup(ws, copy.id)).toBe(true);
    expect(ws.groups).toHaveLength(3);
    expect(ws.groups.filter((group) => refs.includes(group))).toEqual(refs);
    expect(tabOrderIds(ws)).toEqual([home, second.id, copy.id]);
  });
});

describe('不变量修复', () => {
  it('keeps a settings page that shares a panel area with a directory — 拖进去的组合不再被拆开', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const settings = makeSettingsPage();
    ws.pages.push(settings);
    // 用户把设置页拖成和目录并排的一块面板：读回时保持组合。
    ws.groups = [
      { id: 'g8', color: 'blue', node: { type: 'split', dir: 'row', ratio: 0.5, a: { type: 'pane', page: home.id }, b: { type: 'pane', page: settings.id } } },
    ];
    ws.activeGroup = 0;
    ws.focused = settings.id;
    ws.prevFocus = home.id;

    ensureInvariants(ws, HOME);
    expect(ws.groups).toHaveLength(1);
    expect(paneIds(ws.groups[0].node)).toEqual([home.id, settings.id]);
    expect(ws.focused).toBe(settings.id);
  });

  it('drops temp pages that have no panel anymore, keeps fixed tags', () => {
    const ws = fixture();
    const temp = ws.pages.find((p) => !p.pinned)!;
    expect(isOpen(ws, temp.id)).toBe(false);
    ensureInvariants(ws, HOME);
    expect(ws.pages.some((p) => p.id === temp.id)).toBe(false);
    expect(ws.pages.filter((p) => p.pinned)).toHaveLength(2);
  });
});


describe('固定路径与面板区颜色', () => {
  it('关闭固定标签：复位到固定路径、历史清空、留在原位', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME, '/Users/test/Projects']);
    const home = ws.pages[0];
    const other = ws.pages[1];
    home.path = '/Users/test/elsewhere';
    home.hist = [HOME, '/Users/test/elsewhere'];
    home.idx = 1;
    closePage(ws, home.id, HOME);
    expect(home.pinned).toBe(true);
    expect(isOpen(ws, home.id)).toBe(false);
    expect(home.path).toBe(HOME);
    expect(home.hist).toEqual([HOME]);
    expect(home.idx).toBe(0);
    expect(ws.focused).toBe(other.id);
  });

  it('组里最后一个打开标签关掉后，组保留原位、只显示关闭行', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    newCopyGroup(ws);
    openTab(ws, home.id);
    closePage(ws, home.id, HOME);

    expect(ws.groups).toHaveLength(2);
    expect(ws.groups[0].node).toBeNull();
    expect(home.closedGroup).toBe(ws.groups[0].id);
    expect(ws.activeGroup).toBe(1);
  });

  it('点关闭的固定标签回它所属的组；组里没有面板时把面板放回该组', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    newCopyGroup(ws);
    openTab(ws, home.id);
    closePage(ws, home.id, HOME);

    expect(openTab(ws, home.id)).toBe('open');
    expect(ws.activeGroup).toBe(0);
    expect(paneIds(curGroup(ws))).toEqual([home.id]);
    expect(home.closedGroup).toBeUndefined();
    expect(ws.groups[0].node).not.toBeNull();
  });

  it('旧数据：关闭的固定标签按锚页归组；没有成员的组被移除', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const copy = splitFocused(ws, 'row')!;
    const groupId = ws.groups[0].id;
    // 模拟旧文件：home 已关闭但没有 closedGroup，只留组内锚页。
    ws.groups[0].node = removePane(ws.groups[0].node!, home.id).node;
    home.closedGroup = undefined;
    home.closedBefore = copy.id;
    ws.groups.push({ id: 'g_empty', color: 'purple', node: null });
    ensureInvariants(ws, HOME);

    expect(home.closedGroup).toBe(groupId);
    expect(ws.groups.some((group) => group.id === 'g_empty')).toBe(false);
    expect(ws.groups).toHaveLength(1);
  });

  it('拖关闭的固定标签换组：归属跟着改，原组空了整组移除', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    newCopyGroup(ws);
    openTab(ws, home.id);
    closePage(ws, home.id, HOME);
    expect(home.closedGroup).toBe(ws.groups[0].id);

    expect(moveClosedPageTo(ws, home.id, 1, null)).toBe(true);
    expect(ws.groups).toHaveLength(1);
    expect(home.closedGroup).toBe(ws.groups[0].id);
  });

  it('关闭分栏里的固定标签：只复位它，临时副本留在面板区里', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    home.path = '/Users/test/elsewhere';
    const copy = splitFocused(ws, 'col')!;
    closePage(ws, home.id, HOME);
    expect(home.path).toBe(HOME);
    expect(isOpen(ws, home.id)).toBe(false);
    expect(isOpen(ws, copy.id)).toBe(true);
    expect(ws.focused).toBe(copy.id);
  });

  it('关掉临时标签不动固定路径', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const copy = splitFocused(ws, 'row')!;
    closePage(ws, copy.id, HOME);
    expect(home.path).toBe(HOME);
    expect(home.pinPath).toBe(HOME);
  });

  it('固定沿用当前路径，取消固定清掉固定路径与固定名称', () => {
    const ws = makeWorkspace('测试', 'blue', [], ['/Users/test/Downloads']);
    const temp = ws.pages[0];
    pinPage(ws, temp.id);
    expect(temp.pinned).toBe(true);
    expect(temp.pinPath).toBe('/Users/test/Downloads');
    temp.pinName = '下载';
    expect(unpinPage(ws, temp.id)).toBe(false);
    expect(temp.pinned).toBe(false);
    expect(temp.pinPath).toBe('');
    expect(temp.pinName).toBeUndefined();
  });

  it('固定目录按固定路径去重，优先复用已打开的临时标签', () => {
    const ws = fixture();
    const temp = ws.pages.find((p) => !p.pinned)!;
    openTab(ws, temp.id);
    pinPath(ws, temp.path);
    expect(temp.pinned).toBe(true);
    expect(temp.pinPath).toBe(temp.path);
    const count = ws.pages.length;
    pinPath(ws, temp.path);
    expect(ws.pages.length).toBe(count);
  });

  it('新建面板区取第一个没用过的颜色', () => {
    const ws = homeOnly();
    expect(ws.groups[0].color).toBe('blue');
    newCopyGroup(ws);
    expect(ws.groups[1].color).toBe('purple');
    openPathInNewGroup(ws, '/Users/test/Projects');
    expect(ws.groups[2].color).toBe('orange');
  });

  it('单栏收掉固定标签的面板时同样复位', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    home.path = '/Users/test/elsewhere';
    home.hist = [HOME, '/Users/test/elsewhere'];
    home.idx = 1;
    splitFocused(ws, 'row');
    expect(toSinglePanel(ws)).toBe(true);
    expect(isOpen(ws, home.id)).toBe(false);
    expect(home.path).toBe(HOME);
    expect(home.hist).toEqual([HOME]);
  });
});

describe('默认固定标签同步', () => {
  const TABS = [
    { path: '/Users/test/cloud', origin: 'place' as const },
    { path: HOME, origin: 'place' as const },
    { path: '/Network', origin: 'place' as const },
    { path: '/', origin: 'volume' as const },
    { path: '/Users/test/.Trash', origin: 'place' as const },
  ];

  it('补齐缺的默认标签，已固定的主目录被认领、不重复', () => {
    const ws = homeOnly();
    expect(reconcilePlaceTabs(ws, TABS, undefined, HOME)).toBe(true);
    const pinned = ws.pages.filter((page) => page.pinned).map((page) => page.pinPath);
    // 主目录认领成默认标签，缺的接在它后面；已有标签的位置不动。
    expect(pinned).toEqual([HOME, '/Users/test/cloud', '/Network', '/', '/Users/test/.Trash']);
    expect(ws.pages.filter((page) => page.pinPath === HOME)).toHaveLength(1);
    // 补齐的都是关着的固定标签：面板区不变。
    expect(displayedIds(ws).map((id) => ws.pages.find((page) => page.id === id)?.path)).toEqual([HOME]);
  });

  it('补缺的默认标签接在最后一个默认标签之后；再跑一次不再改动', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME, '/Users/test/Projects']);
    reconcilePlaceTabs(ws, TABS, undefined, HOME);
    expect(ws.pages.filter((page) => page.pinned).map((page) => page.pinPath)).toEqual([
      HOME,
      '/Users/test/cloud',
      '/Network',
      '/',
      '/Users/test/.Trash',
      '/Users/test/Projects',
    ]);
    expect(reconcilePlaceTabs(ws, TABS, undefined, HOME)).toBe(false);
  });

  it('同步不按规范顺序重排：用户拖过的固定标签顺序保持原样', () => {
    const ws = homeOnly();
    reconcilePlaceTabs(ws, TABS, undefined, HOME);
    const trash = ws.pages.find((page) => page.pinPath === '/Users/test/.Trash')!;
    expect(movePinnedTo(ws, trash.id, 0)).toBe(true);
    expect(ws.pages.filter((page) => page.pinned).map((page) => page.pinPath)).toEqual([
      '/Users/test/.Trash',
      HOME,
      '/Users/test/cloud',
      '/Network',
      '/',
    ]);
    expect(reconcilePlaceTabs(ws, TABS, undefined, HOME)).toBe(false);
    expect(ws.pages.filter((page) => page.pinned).map((page) => page.pinPath)).toEqual([
      '/Users/test/.Trash',
      HOME,
      '/Users/test/cloud',
      '/Network',
      '/',
    ]);
  });

  it('关掉的开关对应标签整页删掉，打开着的面板一起摘', () => {
    const ws = homeOnly();
    reconcilePlaceTabs(ws, TABS, undefined, HOME);
    const volume = ws.pages.find((page) => page.pinPath === '/')!;
    openTab(ws, volume.id);
    expect(isOpen(ws, volume.id)).toBe(true);

    expect(reconcilePlaceTabs(ws, TABS.filter((tab) => tab.origin !== 'volume'), undefined, HOME)).toBe(true);
    expect(ws.pages.some((page) => page.id === volume.id)).toBe(false);
    expect(isOpen(ws, volume.id)).toBe(false);
    expect(ws.groups.length).toBeGreaterThan(0);
    expect(ws.groups.every((group) => paneIds(group.node).every((id) => id !== volume.id))).toBe(true);
  });
});

describe('非目录页（Agent / 结果）', () => {
  it('两种非目录页都没有路径、历史与固定身份', () => {
    const agent = makeAgentPage();
    const result = makeResultPage();
    expect(agent.kind).toBe('agent');
    expect(result.kind).toBe('translation');
    for (const page of [agent, result]) {
      expect(page.path).toBe('');
      expect(page.hist).toEqual([]);
      expect(page.pinned).toBe(false);
      expect(isDirPage(page)).toBe(false);
    }
  });

  it('焦点是非目录页时不再复制页面：分栏与新建面板区都拒绝', () => {
    const ws = fixture();
    const agent = makeAgentPage();
    ws.pages.push(agent);
    ws.groups[0].node = balance(splitAt(ws.groups[0].node!, ws.focused, 'row', agent.id));
    ws.focused = agent.id;
    expect(splitFocused(ws, 'row')).toBeNull();
  });

  it('Agent 页可以和目录页并排，不像设置页那样被拆成独立面板区', () => {
    const ws = homeOnly();
    const dir = ws.pages[0].id;
    const agent = makeAgentPage();
    ws.pages.push(agent);
    ws.groups[0].node = balance(splitAt(ws.groups[0].node!, dir, 'row', agent.id));

    ensureInvariants(ws, HOME);
    expect(ws.groups).toHaveLength(1);
    expect(paneIds(ws.groups[0].node)).toEqual([dir, agent.id]);
  });

  it('不在任何面板区里的临时非目录页会被丢掉', () => {
    const ws = fixture();
    ws.pages.push(makeAgentPage(), makeResultPage());
    ensureInvariants(ws, HOME);
    expect(ws.pages.some((page) => page.kind === 'agent' || page.kind === 'translation')).toBe(false);
  });

  it('复制工作区时保留页面种类，不把 Agent 页当成目录页复制', () => {
    const ws = homeOnly();
    const agent = makeAgentPage();
    ws.pages.push(agent);
    ws.groups[0].node = balance(splitAt(ws.groups[0].node!, ws.pages[0].id, 'col', agent.id));

    const copy = duplicateWorkspace(ws);
    expect(copy.pages.some((page) => page.kind === 'agent')).toBe(true);
    expect(copy.pages.filter((page) => page.kind === 'agent')).toHaveLength(1);
  });
});

describe('复制工作区按页面种类复制', () => {
  it('复制后每个页面种类与关键字段都保持，且没有空路径目录页', () => {
    const ws = homeOnly();
    const dir = ws.pages[0];
    dir.mode = 'icons';
    dir.sort = { key: 'mtime', dir: -1 };
    dir.hist = [HOME, '/Users/test/Projects'];
    dir.idx = 1;
    dir.pinName = '主目录';

    const editor = makeEditorPage('/Users/test/home/a.md', 'live', true);
    editor.pinName = '笔记';
    const agent = makeAgentPage('npx -y codex');
    const doc = makeDocPage('changelog');
    const settings = makeSettingsPage();
    const sessions = makeSessionsPage();
    const result = makeResultPage();
    const welcome = makeWelcomePage();
    const hosts = makeHostsPage();
    const shell = makeShellToolPage();
    const scratch = makeScratchPage('md', 'edit');
    ws.pages.push(editor, agent, doc, settings, sessions, result, welcome, hosts, shell, scratch);

    const copy = duplicateWorkspace(ws);
    // 便签全应用一张，不进副本。
    expect(copy.pages).toHaveLength(ws.pages.length - 1);
    expect(copy.pages.some((p) => p.kind === 'scratch')).toBe(false);
    expect(copy.pages.some((p) => p.kind === 'dir' && p.path === '')).toBe(false);
    for (const src of ws.pages) {
      if (src.kind === 'scratch') continue;
      const dst = copy.pages.find((p) => p.kind === src.kind);
      expect(dst, src.kind).toBeDefined();
      expect(dst!.id).not.toBe(src.id);
      expect(dst!.pinned).toBe(src.pinned);
      expect(dst!.pinPath).toBe(src.pinPath);
      expect(dst!.pinName).toBe(src.pinName);
      expect(dst!.hist).toEqual(src.hist);
      expect(dst!.idx).toBe(src.idx);
      expect(dst!.mode).toBe(src.mode);
      expect(dst!.sort).toEqual(src.sort);
    }
    expect(copy.pages.find((p) => p.kind === 'dir')!.path).toBe(HOME);
    const copiedEditor = copy.pages.find((p) => p.kind === 'editor')!;
    expect(copiedEditor.path).toBe('/Users/test/home/a.md');
    expect(copiedEditor.editorMode).toBe('live');
    expect(copy.pages.find((p) => p.kind === 'agent')!.agent).toBe('npx -y codex');
    expect(copy.pages.find((p) => p.kind === 'doc')!.doc).toBe('changelog');
  });

  it('开着会话页或帮助 / 更新日志复制：副本那块面板仍是同类页面', () => {
    const openers: [string, (ws: Workspace) => Page][] = [
      ['sessions', (ws) => openSessions(ws).page],
      ['help', (ws) => openDoc(ws, 'help').page],
      ['changelog', (ws) => openDoc(ws, 'changelog').page],
    ];
    for (const [name, open] of openers) {
      const ws = homeOnly();
      const original = open(ws);
      const copy = duplicateWorkspace(ws);
      expect(copy.pages.some((p) => p.kind === 'dir' && p.path === ''), name).toBe(false);
      const copied = copy.pages.find((p) => p.id !== copy.pages[0].id && p.kind === original.kind);
      expect(copied, name).toBeDefined();
      expect(copied!.id).not.toBe(original.id);
      if (original.kind === 'doc') expect(copied!.doc).toBe(original.doc);
      const shown = copy.groups.flatMap((g) => paneIds(g.node));
      expect(shown, name).toContain(copied!.id);
    }
  });
});

describe('Agent 面板的打开方式', () => {
  it('在右侧分一块，焦点留在原来那个目录面板', () => {
    const ws = homeOnly();
    const dir = ws.pages[0].id;
    const { page, created } = openAgent(ws);
    expect(created).toBe(true);
    expect(page.kind).toBe('agent');
    expect(paneIds(ws.groups[0].node)).toEqual([dir, page.id]);
    expect(ws.focused).toBe(dir);
  });

  it('再发起一次复用同一块面板，不再多长一块', () => {
    const ws = homeOnly();
    const first = openAgent(ws);
    const again = openAgent(ws);
    expect(again.created).toBe(false);
    expect(again.page.id).toBe(first.page.id);
    expect(ws.pages.filter((page) => page.kind === 'agent')).toHaveLength(1);
    expect(paneIds(ws.groups[0].node)).toHaveLength(2);
  });

  it('别的面板区有 Agent 时不切过去，在当前面板区另开一块', () => {
    const ws = homeOnly();
    const { page } = openAgent(ws);
    // 把 Agent 页挪到另一个面板区
    ws.groups[0].node = { type: 'pane', page: ws.pages[0].id };
    ws.groups.push({ id: 'g9', color: 'purple', node: { type: 'pane', page: page.id } });
    ws.activeGroup = 0;
    ws.focused = ws.pages[0].id;

    const reopened = openAgent(ws);
    expect(reopened.created).toBe(true);
    expect(reopened.page.id).not.toBe(page.id);
    expect(ws.activeGroup).toBe(0);
    expect(paneIds(ws.groups[0].node)).toEqual([ws.pages[0].id, reopened.page.id]);
    // 原来那块的 Agent 面板没被动过
    expect(paneIds(ws.groups[1].node)).toEqual([page.id]);
  });

  it('工具栏点进来时焦点交给 Agent 面板；发起翻译时留在文件上', () => {
    const ws = homeOnly();
    const created = openAgent(ws, { focus: true });
    expect(ws.focused).toBe(created.page.id);

    const ws2 = homeOnly();
    const first = openAgent(ws2);
    ws2.focused = ws2.pages[0].id;
    const again = openAgent(ws2, { focus: true });
    expect(again.page.id).toBe(first.page.id);
    expect(ws2.focused).toBe(first.page.id);
  });
});

describe('结果面板的打开方式', () => {
  it('在当前面板区右侧分一块并接走焦点，一次只有一个结果页', () => {
    const ws = homeOnly();
    const dir = ws.pages[0].id;
    const page = openResultPage(ws);
    expect(page.kind).toBe('translation');
    expect(paneIds(ws.groups[0].node)).toEqual([dir, page.id]);
    expect(ws.focused).toBe(page.id);

    const again = openResultPage(ws);
    expect(again.id).toBe(page.id);
    expect(ws.pages.filter((item) => item.kind === 'translation')).toHaveLength(1);
  });

  it('别的面板区的结果面板不搬：当前面板区各有一块', () => {
    const ws = homeOnly();
    const first = openResultPage(ws);
    ws.groups.push({ id: 'g10', color: 'purple', node: { type: 'pane', page: ws.pages[0].id } });
    ws.activeGroup = 1;
    ws.focused = ws.pages[0].id;

    const second = openResultPage(ws);
    expect(second.id).not.toBe(first.id);
    expect(ws.activeGroup).toBe(1);
    expect(paneIds(ws.groups[1].node)).toEqual([ws.pages[0].id, second.id]);
  });

  it('按设置可以单独起一个面板区', () => {
    const ws = homeOnly();
    const page = openResultPage(ws, 'ownGroup');
    expect(ws.groups).toHaveLength(2);
    expect(paneIds(ws.groups[1].node)).toEqual([page.id]);
    expect(ws.activeGroup).toBe(1);
  });
});

describe('⌃Tab 最近面板区顺序', () => {
  it('当前面板区最前，其余按最近使用，没用过的按组号顺序补在后面；旧工作区的组跳过', () => {
    const ws = homeOnly();
    newCopyGroup(ws);
    newCopyGroup(ws);
    const [first, second] = ws.groups;

    // 当前在 first、最近用过第三块：当前打头，最近的那块跟上，没用过的第二块按组号顺序补尾。
    activateGroup(ws, 0);
    expect(switcherOrder(ws, [first, ws.groups[2]])).toEqual([0, 2, 1]);

    // 当前在 second、最近顺序里 first 在前：当前永远第一，first 跟在后面。
    activateGroup(ws, 1);
    expect(switcherOrder(ws, [second, first])).toEqual([1, 0, 2]);

    // 每块只出现一次；不属于这个工作区的组直接跳过。
    const stray: GroupLayout = { id: 'g11', color: 'blue', node: { type: 'pane', page: 'gone' } };
    expect(switcherOrder(ws, [second, stray, first, second])).toEqual([1, 0, 2]);

    // 只有一块：顺序就是它自己（浮层按长度 < 2 不打开）。
    const solo = homeOnly();
    expect(switcherOrder(solo, [solo.groups[0]])).toEqual([0]);
  });
});

describe('组号顺序（按面板区排列）', () => {
  it('组号就是面板区在 groups 里的顺序，跟固定标签无关', () => {
    const ws = makeWorkspace(
      '测试',
      'blue',
      [HOME, '/Users/test/Photos', '/Users/test/Projects'],
      ['/Users/test/Downloads', '/Users/test/Temp'],
    );
    const [home, , projects, downloads, temp] = ws.pages;
    // 面板区顺序故意打乱：projects、downloads、temp 各一块，home 在最后一块。
    ws.groups = [
      { id: 'g12', color: 'blue', node: { type: 'pane', page: projects.id } },
      { id: 'g13', color: 'purple', node: { type: 'pane', page: downloads.id } },
      { id: 'g14', color: 'green', node: { type: 'pane', page: temp.id } },
      { id: 'g15', color: 'orange', node: { type: 'pane', page: home.id } },
    ];
    expect(groupOrder(ws)).toEqual([0, 1, 2, 3]);
  });
});

describe('跨面板区拖动标签', () => {
  it('把页面拖进另一块：从原树摘掉，停靠在目标页前', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME, '/Users/test/Photos'], ['/Users/test/Downloads']);
    const [home, photos, downloads] = ws.pages;
    ws.groups = [
      {
        id: 'g1',
        color: 'blue',
        node: {
          type: 'split',
          dir: 'row',
          ratio: 0.5,
          a: { type: 'pane', page: home.id },
          b: { type: 'pane', page: downloads.id },
        },
      },
      { id: 'g16', color: 'purple', node: { type: 'pane', page: photos.id } },
    ];
    ws.activeGroup = 0;
    ws.focused = home.id;

    expect(movePageTo(ws, downloads.id, 1, photos.id)).toBe(true);
    expect(paneIds(ws.groups[0].node)).toEqual([home.id]);
    expect(paneIds(ws.groups[1].node)).toEqual([downloads.id, photos.id]);
    expect(ws.activeGroup).toBe(1);
    expect(ws.focused).toBe(downloads.id);
  });

  it('拖回同组原位不算动', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME], ['/Users/test/Downloads']);
    const [home, downloads] = ws.pages;
    ws.groups[0].node = {
      type: 'split',
      dir: 'row',
      ratio: 0.5,
      a: { type: 'pane', page: home.id },
      b: { type: 'pane', page: downloads.id },
    };
    // downloads 已经在组末尾，再落到末尾是空操作。
    expect(movePageTo(ws, downloads.id, 0, null)).toBe(false);
  });
});

describe('关闭的固定标签', () => {
  it('关闭时记下组内锚页，重开回到原分组并清掉位置', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME, '/Users/test/Photos']);
    const [home, photos] = ws.pages;
    ws.groups[0].node = {
      type: 'split',
      dir: 'row',
      ratio: 0.5,
      a: { type: 'pane', page: home.id },
      b: { type: 'pane', page: photos.id },
    };
    ws.activeGroup = 0;
    ws.focused = home.id;

    closePage(ws, photos.id, HOME);
    // 没删页，只从面板区移出；排在同组 home 之后。
    expect(photos.pinned).toBe(true);
    expect(photos.closedBefore).toBeUndefined();
    expect(photos.closedAfter).toBe(home.id);
    expect(groupIndexOf(ws, photos.id)).toBe(-1);

    openTab(ws, photos.id);
    expect(photos.closedBefore).toBeUndefined();
    expect(photos.closedAfter).toBeUndefined();
    // 回到原来的分组，排在 home 之后。
    expect(groupIndexOf(ws, photos.id)).toBe(0);
    expect(paneIds(ws.groups[0].node)).toEqual([home.id, photos.id]);
  });
});

describe('拖动关闭的固定标签', () => {
  it('拖到另一组只改锚页，保持关闭、不打开面板', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME, '/Users/test/Photos'], ['/Users/test/Downloads']);
    const [home, photos, downloads] = ws.pages;
    ws.groups = [
      { id: 'g17', color: 'blue', node: { type: 'pane', page: home.id } },
      { id: 'g18', color: 'purple', node: { type: 'pane', page: downloads.id } },
    ];
    // photos 关闭在组 0，排在 home 之后。
    photos.closedAfter = home.id;

    expect(moveClosedPageTo(ws, photos.id, 1, downloads.id)).toBe(true);
    expect(photos.closedBefore).toBe(downloads.id);
    expect(photos.closedAfter).toBeUndefined();
    expect(groupIndexOf(ws, photos.id)).toBe(-1);
  });
});

describe('拖目录进侧栏固定', () => {
  it('新建的固定标签落到目标行的位置', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME]);
    const [home] = ws.pages;
    ws.groups[0].node = { type: 'pane', page: home.id };

    const page = pinPathTo(ws, '/Users/test/NewDir', 0, home.id);
    expect(page?.pinned).toBe(true);
    expect(paneIds(ws.groups[0].node)).toEqual([page!.id, home.id]);
    expect(ws.focused).toBe(page!.id);
  });

  it('复用已打开的临时标签并移到落点', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME], ['/Users/test/Temp']);
    const [home, temp] = ws.pages;
    ws.groups[0].node = {
      type: 'split',
      dir: 'row',
      ratio: 0.5,
      a: { type: 'pane', page: home.id },
      b: { type: 'pane', page: temp.id },
    };
    ws.activeGroup = 0;

    const page = pinPathTo(ws, '/Users/test/Temp', 0, home.id);
    expect(page).toBe(temp);
    expect(temp.pinned).toBe(true);
    expect(paneIds(ws.groups[0].node)).toEqual([temp.id, home.id]);
  });

  it('关闭的固定标签拖到落点会打开并清掉关闭位置', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME, '/Users/test/Photos']);
    const [home, photos] = ws.pages;
    photos.closedAfter = home.id;
    ws.groups[0].node = { type: 'pane', page: home.id };

    const page = pinPathTo(ws, '/Users/test/Photos', 0, home.id);
    expect(page).toBe(photos);
    expect(photos.closedAfter).toBeUndefined();
    expect(paneIds(ws.groups[0].node)).toEqual([photos.id, home.id]);
  });

  it('同路径已固定就复用它，不新增页面', () => {
    const ws = makeWorkspace('测试', 'blue', [HOME]);
    const [home] = ws.pages;
    const before = ws.pages.length;

    const page = pinPathTo(ws, HOME, 0, null);
    expect(page).toBe(home);
    expect(ws.pages.length).toBe(before);
  });
});

describe('Agent 从哪个目录拉起来', () => {
  it('焦点在目录页就用它；焦点让给 Agent 页就用旁边那块；都没有目录页交 home', () => {
    const ws = makeWorkspace('测试', 'blue', ['/Users/test/Downloads']);
    expect(launchDirOf(ws, HOME)).toBe('/Users/test/Downloads');

    // 开 Agent 页时焦点让给它，落点仍是它旁边那块目录页。
    const agent = openAgent(ws, { focus: true }).page;
    expect(ws.focused).toBe(agent.id);
    expect(launchDirOf(ws, HOME)).toBe('/Users/test/Downloads');

    // 焦点与上一块都不是目录页（从设置页拉起的）：交 home。
    const settings = makeSettingsPage();
    ws.pages.push(settings);
    ws.focused = settings.id;
    ws.prevFocus = settings.id;
    expect(launchDirOf(ws, HOME)).toBe(HOME);
    expect(launchDirOf(ws, '')).toBe('/');
  });
});

describe('欢迎页', () => {
  it('＋ 把欢迎页放进自己的新面板区，并切过去', () => {
    const ws = homeOnly();
    const page = makeWelcomePage();
    newGroup(ws, page);
    expect(ws.groups).toHaveLength(2);
    expect(ws.activeGroup).toBe(1);
    expect(paneIds(ws.groups[1].node)).toEqual([page.id]);
    expect(ws.focused).toBe(page.id);
  });

  it('面板区里进来第二块面板时，欢迎页自动关闭', () => {
    const ws = homeOnly();
    const welcome = makeWelcomePage();
    newGroup(ws, welcome);
    expect(displayedIds(ws)).toEqual([welcome.id]);
    // 模拟 MCP bay_open 选「当前分组」：在欢迎页那块面板里再分一块。
    const dir = openDirPage(ws, '/Users/test/Projects', 'group');
    expect(ws.pages.some((p) => p.id === welcome.id)).toBe(false);
    expect(displayedIds(ws)).toEqual([dir.id]);
    expect(paneCount(ws)).toBe(1);
    expect(ws.focused).toBe(dir.id);
  });

  it('在欢迎页上「在分栏中打开」也不共存', () => {
    const ws = homeOnly();
    const welcome = makeWelcomePage();
    newGroup(ws, welcome);
    const dir = splitToPath(ws, '/Users/test/Projects')!;
    expect(ws.pages.some((p) => p.id === welcome.id)).toBe(false);
    expect(displayedIds(ws)).toEqual([dir.id]);
    expect(paneCount(ws)).toBe(1);
    expect(ws.focused).toBe(dir.id);
  });

  it('Agent 面板走同一条让位规则', () => {
    const ws = homeOnly();
    const welcome = makeWelcomePage();
    newGroup(ws, welcome);
    const { page } = openAgent(ws, { focus: false });
    expect(ws.pages.some((p) => p.id === welcome.id)).toBe(false);
    expect(displayedIds(ws)).toEqual([page.id]);
    expect(ws.focused).toBe(page.id);
  });

  it('replacePage 原位换页：旧页从 pages 里消失，布局与焦点指向新页', () => {
    const ws = homeOnly();
    const welcome = makeWelcomePage();
    newGroup(ws, welcome);
    const next = makePage('/Users/test/Projects');
    replacePage(ws, welcome.id, next);
    expect(ws.pages.some((p) => p.id === welcome.id)).toBe(false);
    expect(paneIds(curGroup(ws))).toEqual([next.id]);
    expect(ws.focused).toBe(next.id);
    expect(ws.prevFocus).toBe(next.id);
  });

  it('复制工作区：欢迎页复制成新的欢迎页', () => {
    const ws = homeOnly();
    const welcome = makeWelcomePage();
    newGroup(ws, welcome);
    const copy = duplicateWorkspace(ws);
    const page = copy.pages.find((p) => p.kind === 'welcome');
    expect(page).toBeDefined();
    expect(page!.id).not.toBe(welcome.id);
    expect(paneIds(copy.groups[1].node)).toEqual([page!.id]);
  });
});

describe('固定文件（固定住的编辑页）', () => {
  it('固定一个文件：新增一枚关着的编辑页，固定路径就是那个文件', () => {
    const ws = homeOnly();
    pinPath(ws, '/Users/test/home/a.md', undefined, 'edit');
    const page = ws.pages.find((p) => p.kind === 'editor');
    expect(page).toBeDefined();
    expect(page!.pinned).toBe(true);
    expect(page!.path).toBe('/Users/test/home/a.md');
    expect(page!.pinPath).toBe('/Users/test/home/a.md');
    // 关着的标签没有面板，但留在侧栏。
    expect(isOpen(ws, page!.id)).toBe(false);
  });

  it('按固定路径去重：同一条再固定一次不新增，目录与文件不互相顶掉', () => {
    const ws = homeOnly();
    pinPath(ws, '/Users/test/home/a.md', undefined, 'edit');
    pinPath(ws, '/Users/test/home/a.md', undefined, 'edit');
    pinPath(ws, HOME);
    expect(ws.pages.filter((p) => p.pinned && p.pinPath === '/Users/test/home/a.md')).toHaveLength(1);
    expect(ws.pages.some((p) => p.kind === 'dir' && p.pinPath === HOME)).toBe(true);
  });

  it('已打开的同路径临时编辑页就地变成固定，不再多开一枚', () => {
    const ws = homeOnly();
    const editor = makeEditorPage('/Users/test/home/a.md', 'edit');
    ws.pages.push(editor);
    const group = ws.groups[0];
    group.node = splitAt(group.node!, ws.pages[0].id, 'row', editor.id);
    pinPath(ws, '/Users/test/home/a.md', undefined, 'edit');
    expect(ws.pages.filter((p) => p.path === '/Users/test/home/a.md')).toHaveLength(1);
    expect(editor.pinned).toBe(true);
    expect(editor.pinPath).toBe('/Users/test/home/a.md');
  });

  it('关掉固定文件 = 摘面板留标签，关掉就复位回它固定的那个文件', () => {
    const ws = homeOnly();
    pinPath(ws, '/Users/test/home/a.md', undefined, 'edit');
    const page = ws.pages.find((p) => p.kind === 'editor')!;
    // 给它一块面板（守卫的常态）。
    ws.groups[0].node = splitAt(ws.groups[0].node!, ws.pages[0].id, 'row', page.id);
    expect(isOpen(ws, page.id)).toBe(true);
    const closed = closePage(ws, page.id, HOME)!;
    expect(closed.deletedPage).toBe(false);
    expect(ws.pages.some((p) => p.id === page.id)).toBe(true);
    expect(page.path).toBe(page.pinPath);
    // 关着的固定编辑页：点侧栏就是新建一个只有它的面板区。
    expect(openTab(ws, page.id)).toBe('open');
    // 开着的时候取消固定：留面板，只丢身份。
    expect(unpinPage(ws, page.id)).toBe(false);
    expect(page.pinned).toBe(false);
    expect(page.pinPath).toBe('');
  });

  it('临时编辑器只换文件；固定住的那块不动，没有临时编辑器时才另起一块', () => {
    const ws = homeOnly();
    pinPath(ws, '/Users/test/home/a.md', undefined, 'edit');
    const pinned = ws.pages.find((p) => p.kind === 'editor')!;
    ws.groups[0].node = splitAt(ws.groups[0].node!, ws.pages[0].id, 'row', pinned.id);
    // 固定那块不动：没有临时编辑器时另起一块装新文件，焦点给新那块。
    const blocked = openEditorPage(ws, '/Users/test/home/b.md', 'edit');
    expect(blocked.created).toBe(true);
    expect(blocked.page.id).not.toBe(pinned.id);
    expect(ws.focused).toBe(blocked.page.id);
    expect(pinned.path).toBe('/Users/test/home/a.md');
    // 从此换文件都在这块临时编辑器里，固定那块不再被碰。
    const againBlocked = openEditorPage(ws, '/Users/test/home/c.md', 'edit');
    expect(againBlocked.page.id).toBe(blocked.page.id);
    expect(pinned.pinPath).toBe('/Users/test/home/a.md');
  });
});

describe('一个原子：一个标签一块面板', () => {
  function pinnedEditor(ws: Workspace) {
    pinPath(ws, '/Users/test/home/a.md', undefined, 'edit');
    const page = ws.pages.find((p) => p.kind === 'editor')!;
    ws.groups[0].node = splitAt(ws.groups[0].node!, ws.pages[0].id, 'row', page.id);
    return page;
  }

  it('点已显示的那枚标签不再分一块出来', () => {
    const ws = homeOnly();
    const home = ws.pages[0].id;
    const copy = splitFocused(ws, 'row')!.id;
    activateGroup(ws, 0, copy);
    expect(paneCount(ws)).toBe(2);
    expect(openTab(ws, copy)).toBe('focus');
    expect(paneCount(ws)).toBe(2);
    expect(ws.focused).toBe(copy);
    expect(home).not.toBe(copy);
  });

  it('同一枚固定标签占到两块面板时，切区顺手收掉多出来的那块', () => {
    const ws = homeOnly();
    const page = pinnedEditor(ws);
    // 借位：固定编辑页被换去开别的文件之后，别处那块面板也是它。
    ws.groups.push({ id: 'g19', color: 'green', node: { type: 'pane', page: page.id } });
    activateGroup(ws, 0, ws.pages[0].id);
    page.path = '/Users/test/home/other.md';
    const detached = detachPins(ws);
    expect(detached).toHaveLength(1);
    expect(ws.groups.filter((g) => paneIds(g.node).includes(page.id))).toHaveLength(1);
    expect(page.path).toBe(page.pinPath);
  });

  it('临时编辑器被借位占着时另起一块，不往别人的面板里塞文件', () => {
    const ws = homeOnly();
    const temp = openEditorPage(ws, '/Users/test/home/x.md', 'edit').page;
    // 临时编辑器那块面板被别的页借去了（它还在 pages 里，但不再占着面板）。
    const owner = ws.pages.find((p) => p.id !== temp.id)!;
    ws.groups[0].node = { type: 'pane', page: owner.id };
    const opened = openEditorPage(ws, '/Users/test/home/y.md', 'edit');
    expect(opened.page.id).not.toBe(temp.id);
    expect(opened.page.path).toBe('/Users/test/home/y.md');
    expect(paneIds(curGroup(ws))).toContain(opened.page.id);
  });

  it('读回布局时：固定编辑页关着、又没有临时编辑器，就给它补一块面板装它自己', () => {
    const ws = homeOnly();
    pinPath(ws, '/Users/test/home/a.md', undefined, 'edit');
    const page = ws.pages.find((p) => p.kind === 'editor')!;
    // 关掉它（收起面板，标签留在侧栏），再把布局过一遍。
    ensureInvariants(ws, HOME);
    expect(isOpen(ws, page.id)).toBe(true);
    expect(page.path).toBe('/Users/test/home/a.md');
  });
});

describe('⌘⇧T 恢复刚关掉的标签', () => {
  it('按原路径、原组、原位置把非固定标签恢复回来', () => {
    const ws = homeOnly();
    const home = ws.pages[0].id;
    const first = splitFocused(ws, 'row')!;
    first.path = '/Users/test/first';
    const last = splitFocused(ws, 'row')!;
    last.path = '/Users/test/last';
    const before = paneIds(curGroup(ws));
    expect(before[0]).toBe(home);
    closePage(ws, first.id, HOME);
    const back = reopenClosedTab(ws)!;
    expect(back.id).not.toBe(first.id);
    expect(back.path).toBe(first.path);
    expect(back.pinned).toBe(false);
    expect(paneIds(curGroup(ws))).toEqual([home, back.id, last.id]);
    expect(ws.focused).toBe(back.id);
  });

  it('恢复目录页时带回历史位置、视图模式与排序', () => {
    const ws = homeOnly();
    const page = openDirPage(ws, '/Users/test/a/b');
    page.hist = ['/Users/test', '/Users/test/a', '/Users/test/a/b'];
    page.idx = 1;
    page.mode = 'columns';
    page.sort = { key: 'mtime', dir: -1 };
    closePage(ws, page.id, HOME);
    const back = reopenClosedTab(ws)!;
    expect(back.hist).toEqual(['/Users/test', '/Users/test/a', '/Users/test/a/b']);
    expect(back.idx).toBe(1);
    expect(back.mode).toBe('columns');
    expect(back.sort).toEqual({ key: 'mtime', dir: -1 });
  });

  it('连关 3 个按 3 次，按逆序回来', () => {
    const ws = homeOnly();
    const a = splitFocused(ws, 'row')!;
    a.path = '/Users/test/a';
    const b = splitFocused(ws, 'row')!;
    b.path = '/Users/test/b';
    const c = splitFocused(ws, 'row')!;
    c.path = '/Users/test/c';
    closePage(ws, a.id, HOME);
    closePage(ws, b.id, HOME);
    closePage(ws, c.id, HOME);
    expect(ws.closedTabs.map((t) => t.path)).toEqual(['/Users/test/a', '/Users/test/b', '/Users/test/c']);
    expect(reopenClosedTab(ws)!.path).toBe('/Users/test/c');
    expect(reopenClosedTab(ws)!.path).toBe('/Users/test/b');
    expect(reopenClosedTab(ws)!.path).toBe('/Users/test/a');
    expect(reopenClosedTab(ws)).toBeNull();
  });

  it('agent / 结果页关闭不入栈，⌘⇧T 跳过它们', () => {
    const ws = homeOnly();
    const dir = splitFocused(ws, 'row')!;
    const agent = newGroup(ws, makeAgentPage());
    closePage(ws, agent.id, HOME);
    const result = newGroup(ws, makeResultPage());
    closePage(ws, result.id, HOME);
    expect(ws.closedTabs).toHaveLength(0);
    closePage(ws, dir.id, HOME);
    expect(ws.closedTabs).toHaveLength(1);
    expect(reopenClosedTab(ws)!.path).toBe(dir.path);
  });

  it('固定标签关闭不入栈（仍走侧栏自己回来）', () => {
    const ws = fixture();
    const home = ws.pages[0];
    closePage(ws, home.id, HOME);
    expect(ws.closedTabs).toHaveLength(0);
    expect(reopenClosedTab(ws)).toBeNull();
  });

  it('同身份的页已经开着就聚焦它，不再造重复页', () => {
    const ws = homeOnly();
    const temp = openDirPage(ws, '/Users/test/target');
    closePage(ws, temp.id, HOME);
    const reopened = openDirPage(ws, '/Users/test/target');
    const count = ws.pages.length;
    const back = reopenClosedTab(ws)!;
    expect(back.id).toBe(reopened.id);
    expect(ws.pages).toHaveLength(count);
    expect(ws.closedTabs).toHaveLength(0);
  });

  it('原组已不在时落到当前面板区末尾', () => {
    const ws = homeOnly();
    const home = ws.pages[0].id;
    const temp = clonePage(focusedPage(ws)!);
    temp.pinned = false;
    temp.path = '/Users/test/other';
    newGroup(ws, temp);
    expect(ws.groups).toHaveLength(2);
    closePage(ws, temp.id, HOME);
    expect(ws.groups).toHaveLength(1);
    const back = reopenClosedTab(ws)!;
    expect(back.path).toBe(temp.path);
    expect(paneIds(curGroup(ws))).toEqual([home, back.id]);
  });

  it('栈上限 20 条，满了丢最旧；同一页重复关闭只留最新一条', () => {
    const ws = homeOnly();
    for (let i = 0; i < 21; i++) {
      const page = openDirPage(ws, `/Users/test/d${i}`);
      closePage(ws, page.id, HOME);
    }
    expect(ws.closedTabs).toHaveLength(20);
    expect(ws.closedTabs[0].path).toBe('/Users/test/d1');
    const again = openDirPage(ws, '/Users/test/d5');
    closePage(ws, again.id, HOME);
    expect(ws.closedTabs).toHaveLength(20);
    expect(ws.closedTabs[ws.closedTabs.length - 1].path).toBe('/Users/test/d5');
    expect(ws.closedTabs.filter((t) => t.path === '/Users/test/d5')).toHaveLength(1);
    expect(ws.closedTabs[0].path).toBe('/Users/test/d1');
  });

  it('编辑页 / 便签 / 文档页按关闭时的身份恢复', () => {
    const ws = homeOnly();
    const editor = openEditorPage(ws, '/Users/test/home/x.md', 'preview').page;
    closePage(ws, editor.id, HOME);
    const doc = openDoc(ws, 'changelog').page;
    closePage(ws, doc.id, HOME);
    const backDoc = reopenClosedTab(ws)!;
    expect(backDoc.kind).toBe('doc');
    expect(backDoc.doc).toBe('changelog');
    const backEditor = reopenClosedTab(ws)!;
    expect(backEditor.kind).toBe('editor');
    expect(backEditor.path).toBe('/Users/test/home/x.md');
    expect(backEditor.editorMode).toBe('preview');
  });
});

describe('⌘⇧T 的边界', () => {
  it('空栈按 ⌘⇧T 什么都不做', () => {
    const ws = homeOnly();
    const before = paneIds(curGroup(ws));
    expect(reopenClosedTab(ws)).toBeNull();
    expect(paneIds(curGroup(ws))).toEqual(before);
  });

  it('关掉最后一个标签触发的兜底页不入栈，也不重复新建', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    unpinPage(ws, home.id);
    closePage(ws, home.id, HOME);
    expect(ws.closedTabs.map((t) => t.path)).toEqual([home.path]);
    const fallback = ws.pages.find((p) => p.path === home.path)!;
    expect(reopenClosedTab(ws)!.id).toBe(fallback.id);
    expect(reopenClosedTab(ws)).toBeNull();
    expect(ws.closedTabs).toHaveLength(0);
  });

  it('文档页同 kind 同 path 已开着就聚焦已有那页，不新建第二个', () => {
    const ws = homeOnly();
    const doc = openDoc(ws, 'changelog').page;
    closePage(ws, doc.id, HOME);
    const help = openDoc(ws, 'help').page;
    const count = ws.pages.length;
    expect(reopenClosedTab(ws)!.id).toBe(help.id);
    expect(ws.pages.filter((p) => p.kind === 'doc')).toHaveLength(1);
    expect(ws.pages).toHaveLength(count);
  });
});
