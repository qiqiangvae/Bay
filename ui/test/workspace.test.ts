import { describe, expect, it } from 'vitest';
import { paneIds } from '../src/layout';
import type { Workspace } from '../src/types';
import {
  activateGroup,
  closePage,
  curGroup,
  displayedIds,
  duplicateWorkspace,
  ensureInvariants,
  groupIndexOf,
  isDisplayed,
  isOpen,
  makeSettingsPage,
  makeWorkspace,
  newGroup,
  openPathInNewGroup,
  openSettings,
  openTab,
  paneCount,
  pinPage,
  pinPath,
  splitFocused,
  splitToPath,
  tabOrderIds,
  toSinglePanel,
  transferTarget,
  unpinPage,
} from '../src/workspace';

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
    newGroup(ws);
    const otherGroup = paneIds(ws.groups[1]);
    openTab(ws, home.id);
    expect(ws.activeGroup).toBe(0);
    const copy = splitFocused(ws, 'col')!;
    expect(copy.path).toBe(home.path);
    expect(paneIds(curGroup(ws))).toEqual([home.id, copy.id]);
    expect(paneIds(ws.groups[1])).toEqual(otherGroup);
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

  it('the sidebar + copies the focused directory into a new panel area right after it', () => {
    const ws = homeOnly();
    splitFocused(ws, 'row');
    const created = newGroup(ws)!;
    expect(ws.groups).toHaveLength(2);
    expect(ws.activeGroup).toBe(1);
    expect(paneIds(ws.groups[1])).toEqual([created.id]);
    expect(ws.focused).toBe(created.id);
    expect(created.path).toBe(ws.pages[0].path);
  });

  it('refuses to split or duplicate the settings page', () => {
    const ws = homeOnly();
    const settings = openSettings(ws)!.page;
    expect(ws.focused).toBe(settings.id);
    expect(splitFocused(ws, 'row')).toBeNull();
    expect(newGroup(ws)).toBeNull();
    expect(paneCount(ws)).toBe(1);
  });

  it('opens a path in a new panel area right after the current one', () => {
    const ws = homeOnly();
    const page = openPathInNewGroup(ws, '/Users/test/Documents', { mode: 'list', sort: { key: 'size', dir: -1 } })!;
    expect(ws.groups).toHaveLength(2);
    expect(ws.activeGroup).toBe(1);
    expect(paneIds(ws.groups[1])).toEqual([page.id]);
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
    newGroup(ws);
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
    newGroup(ws);
    const copy = ws.focused;
    // 切回第一个面板区，关掉它唯一的面板。
    openTab(ws, first);
    expect(ws.activeGroup).toBe(0);
    closePage(ws, first, HOME);
    expect(ws.groups).toHaveLength(1);
    expect(ws.activeGroup).toBe(0);
    expect(ws.focused).toBe(copy);
  });

  it('reopens the next pinned tab when the last panel area empties', () => {
    const ws = fixture();
    const home = ws.pages[0];
    const projects = ws.pages.find((p) => p.pinned && p.id !== home.id)!;
    const result = closePage(ws, home.id, HOME);
    expect(result?.removedGroup).toBe(true);
    expect(result?.deletedPage).toBe(false);
    expect(result?.homeOpened).toBe(false);
    expect(result?.reopened?.id).toBe(projects.id);
    expect(paneIds(curGroup(ws))).toEqual([projects.id]);
    expect(ws.focused).toBe(projects.id);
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
    ws.groups = [{ type: 'pane', page: 'missing' }];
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
    expect(paneIds(ws.groups[0])).toEqual([home.id]);
    expect(paneIds(ws.groups[1])).toEqual([first.page.id]);
    expect(paneCount(ws)).toBe(1);
    expect(ws.focused).toBe(first.page.id);

    const again = openSettings(ws)!;
    expect(again.created).toBe(false);
    expect(ws.groups).toHaveLength(2);
    expect(ws.pages.filter((p) => p.kind === 'settings')).toHaveLength(1);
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
    newGroup(ws);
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
    newGroup(ws);
    const otherGroup = paneIds(ws.groups[1]);
    openTab(ws, copy.id);
    expect(ws.activeGroup).toBe(0);
    expect(paneCount(ws)).toBe(2);
    expect(toSinglePanel(ws)).toBe(true);
    expect(paneCount(ws)).toBe(1);
    expect(ws.focused).toBe(copy.id);
    expect(ws.pages.some((p) => p.id === home.id)).toBe(true);
    expect(ws.groups).toHaveLength(2);
    expect(paneIds(ws.groups[1])).toEqual(otherGroup);
  });

  it('duplicates a workspace with independent trees, pages and active panel area', () => {
    const ws = homeOnly();
    newGroup(ws);
    openSettings(ws);
    const copy = duplicateWorkspace(ws);
    expect(copy.groups).toHaveLength(ws.groups.length);
    expect(copy.activeGroup).toBe(ws.activeGroup);
    expect(copy.pages).toHaveLength(ws.pages.length);
    for (const group of copy.groups) for (const id of paneIds(group)) expect(copy.pages.some((p) => p.id === id)).toBe(true);
    expect(copy.pages.filter((p) => p.kind === 'settings')).toHaveLength(1);
    for (const page of copy.pages) expect(ws.pages.some((p) => p.id === page.id)).toBe(false);
    expect(copy.name).toBe('测试 副本');
  });

  it('transfer target stays inside the current panel area', () => {
    const ws = homeOnly();
    expect(transferTarget(ws)).toBeNull();
    newGroup(ws);
    expect(transferTarget(ws)).toBeNull();
    splitFocused(ws, 'row');
    expect(transferTarget(ws)).toBe(ws.prevFocus);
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

  it('pinPath marks an existing page or appends a closed fixed tag', () => {
    const ws = fixture();
    pinPath(ws, '/Users/test/Downloads');
    const downloads = ws.pages.find((p) => p.path === '/Users/test/Downloads')!;
    expect(downloads.pinned).toBe(true);
    expect(isOpen(ws, downloads.id)).toBe(false);
    pinPath(ws, '/Users/test/Movies');
    expect(ws.pages.some((p) => p.path === '/Users/test/Movies' && p.pinned)).toBe(true);
    expect(groupIndexOf(ws, ws.pages.find((p) => p.path === '/Users/test/Movies')!.id)).toBe(-1);
  });
});

describe('侧栏顺序', () => {
  it('stays put when the active panel area changes', () => {
    const ws = homeOnly();
    const first = newGroup(ws)!;
    const third = newGroup(ws)!;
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

describe('不变量修复', () => {
  it('pulls a settings page that shared a panel area with a directory out on its own', () => {
    const ws = homeOnly();
    const home = ws.pages[0];
    const settings = makeSettingsPage();
    ws.pages.push(settings);
    // 旧 state：设置页作为第二块面板和目录并排
    ws.groups = [
      { type: 'split', dir: 'row', ratio: 0.5, a: { type: 'pane', page: home.id }, b: { type: 'pane', page: settings.id } },
    ];
    ws.activeGroup = 0;
    ws.focused = settings.id;
    ws.prevFocus = home.id;

    ensureInvariants(ws, HOME);
    expect(ws.groups).toHaveLength(2);
    expect(paneIds(ws.groups[0])).toEqual([home.id]);
    expect(paneIds(ws.groups[1])).toEqual([settings.id]);
    // 焦点原本在设置页上，就跟着它进新面板区
    expect(ws.activeGroup).toBe(1);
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
