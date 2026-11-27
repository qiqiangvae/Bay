import { describe, expect, it } from 'vitest';
import { paneIds } from '../src/layout';
import type { Workspace } from '../src/types';
import {
  closePage,
  closePane,
  duplicateWorkspace,
  ensureInvariants,
  focusedPage,
  isDisplayed,
  makeWorkspace,
  newPageWithPath,
  paneCount,
  pinPage,
  pinPath,
  showPage,
  setFocus,
  splitFocused,
  splitToPage,
  toSinglePane,
  transferTarget,
  unpinPage,
} from '../src/workspace';

function fixture(): Workspace {
  return makeWorkspace('测试', 'blue', ['/Users/test/Desktop', '/Users/test/Projects'], ['/Users/test/Downloads']);
}

function temp(): Workspace {
  return makeWorkspace('测试', 'blue', ['/Users/test/Desktop'], ['/Users/test/Downloads']);
}

describe('workspace tabs and panes', () => {
  it('starts with one pane and the first page focused', () => {
    const ws = fixture();
    expect(paneCount(ws)).toBe(1);
    expect(ws.focused).toBe(ws.pages[0].id);
    expect(ws.prevFocus).toBe(ws.pages[0].id);
    expect(ws.pages).toHaveLength(3);
  });

  it('splits by copying the focused page and moves focus to the copy', () => {
    const ws = fixture();
    const before = ws.pages[0];
    const copy = splitFocused(ws, 'row', 4);
    expect(copy).not.toBeNull();
    expect(copy!.path).toBe(before.path);
    expect(copy!.id).not.toBe(before.id);
    expect(paneIds(ws.layout)).toEqual([before.id, copy!.id]);
    expect(ws.focused).toBe(copy!.id);
    expect(ws.prevFocus).toBe(before.id);
    expect(ws.pages).toHaveLength(4);
  });

  it('refuses to split beyond the pane limit', () => {
    const ws = fixture();
    expect(splitFocused(ws, 'row', 2)).not.toBeNull();
    expect(splitFocused(ws, 'col', 2)).toBeNull();
    expect(paneCount(ws)).toBe(2);
  });

  it('closing a pane showing a pinned page keeps the tab', () => {
    const ws = fixture();
    const pinned = ws.pages[0];
    splitFocused(ws, 'row', 4);
    setFocus(ws, pinned.id);
    const result = closePane(ws, pinned.id);
    expect(result?.deletedPage).toBe(false);
    expect(ws.pages.some((p) => p.id === pinned.id)).toBe(true);
    expect(paneIds(ws.layout)).toHaveLength(1);
  });

  it('closing a temp page deletes the page with the pane', () => {
    const ws = temp();
    showPage(ws, ws.pages[1].id);
    splitFocused(ws, 'row', 4);
    const copy = focusedPage(ws)!;
    const result = closePane(ws, copy.id);
    expect(result?.deletedPage).toBe(true);
    expect(ws.pages.some((p) => p.id === copy.id)).toBe(false);
    expect(paneCount(ws)).toBe(1);
  });

  it('refuses to close the last pane', () => {
    const ws = fixture();
    expect(closePane(ws, ws.focused)).toBeNull();
    expect(paneCount(ws)).toBe(1);
  });

  it('falls back focus to prevFocus after closing a pane', () => {
    const ws = fixture();
    const first = ws.focused;
    splitFocused(ws, 'row', 4);
    const second = ws.focused;
    closePane(ws, second);
    expect(ws.focused).toBe(first);
    expect(paneIds(ws.layout)).toContain(ws.focused);
  });

  it('closing a temp tab removes it from pages and fixes the layout', () => {
    const ws = temp();
    showPage(ws, ws.pages[1].id);
    splitFocused(ws, 'row', 4);
    const copy = focusedPage(ws)!;
    expect(closePage(ws, copy.id)).toBe(true);
    expect(ws.pages.some((p) => p.id === copy.id)).toBe(false);
    expect(paneIds(ws.layout)).toHaveLength(1);
  });

  it('never closes a pinned tab and keeps at least one page', () => {
    const ws = fixture();
    expect(closePage(ws, ws.pages[0].id)).toBe(false);
    const single = makeWorkspace('单个', 'blue', [], ['/tmp']);
    expect(closePage(single, single.pages[0].id)).toBe(false);
  });

  it('closing the shown temp tab of a single pane falls back to another page', () => {
    const ws = temp();
    const tempPage = ws.pages[1];
    showPage(ws, tempPage.id);
    expect(paneIds(ws.layout)).toEqual([tempPage.id]);
    expect(closePage(ws, tempPage.id)).toBe(true);
    expect(ws.pages.some((p) => p.id === tempPage.id)).toBe(false);
    expect(paneCount(ws)).toBe(1);
  });

  it('the split copy is a temp tab, so ⌘W removes it with the pane', () => {
    const ws = fixture();
    const copy = splitFocused(ws, 'row', 4)!;
    expect(copy.pinned).toBe(false);
    expect(closePane(ws, copy.id)?.deletedPage).toBe(true);
    expect(ws.pages.some((p) => p.id === copy.id)).toBe(false);
    expect(ws.pages.some((p) => p.pinned)).toBe(true);
  });

  it('pinning and unpinning only moves the tag between sections', () => {
    const ws = fixture();
    const pinned = ws.pages[0];
    unpinPage(ws, pinned.id);
    expect(ws.pages.find((p) => p.id === pinned.id)?.pinned).toBe(false);
    pinPage(ws, pinned.id);
    expect(ws.pages.find((p) => p.id === pinned.id)?.pinned).toBe(true);
    expect(ws.pages).toHaveLength(3);
  });

  it('pinPath marks an existing page or appends a hidden tag', () => {
    const ws = fixture();
    pinPath(ws, '/Users/test/Downloads');
    const downloads = ws.pages.find((p) => p.path === '/Users/test/Downloads')!;
    expect(downloads.pinned).toBe(true);
    expect(isDisplayed(ws, downloads.id)).toBe(false);
    pinPath(ws, '/Users/test/Movies');
    expect(ws.pages.some((p) => p.path === '/Users/test/Movies' && p.pinned)).toBe(true);
  });

  it('shows a hidden tab by replacing the focused pane page', () => {
    const ws = fixture();
    const hidden = ws.pages.find((p) => !p.pinned)!;
    const before = ws.focused;
    expect(showPage(ws, hidden.id)).toBe(true);
    expect(paneIds(ws.layout)).toEqual([hidden.id]);
    expect(ws.prevFocus).toBe(before);
    expect(ws.pages.some((p) => p.id === before)).toBe(true);
  });

  it('splits to an existing page and to a new path', () => {
    const ws = fixture();
    const hidden = ws.pages.find((p) => !p.pinned)!;
    expect(splitToPage(ws, hidden.id, 4)).toBe(true);
    expect(isDisplayed(ws, hidden.id)).toBe(true);
    const beforeCount = ws.pages.length;
    const created = newPageWithPath(ws, '/Users/test/Movies');
    expect(created).not.toBeNull();
    expect(ws.pages).toHaveLength(beforeCount + 1);
    expect(isDisplayed(ws, created!.id)).toBe(true);
  });

  it('transfer target prefers prevFocus and needs two panes', () => {
    const ws = fixture();
    expect(transferTarget(ws)).toBeNull();
    const first = ws.focused;
    splitFocused(ws, 'row', 4);
    expect(transferTarget(ws)).toBe(first);
  });

  it('collapses back to a single pane without dropping pages', () => {
    const ws = fixture();
    splitFocused(ws, 'row', 4);
    const pages = ws.pages.length;
    expect(toSinglePane(ws)).toBe(true);
    expect(paneCount(ws)).toBe(1);
    expect(ws.pages).toHaveLength(pages);
    expect(paneIds(ws.layout)).toEqual([ws.focused]);
  });

  it('duplicates a workspace with independent trees and pages', () => {
    const ws = fixture();
    splitFocused(ws, 'row', 4);
    const copy = duplicateWorkspace(ws);
    expect(copy.pages).toHaveLength(ws.pages.length);
    expect(copy.pages.map((p) => p.id)).not.toEqual(ws.pages.map((p) => p.id));
    expect(paneIds(copy.layout)).toHaveLength(paneIds(ws.layout).length);
    expect(copy.focused).not.toBe(ws.focused);
    for (const page of copy.pages) expect(ws.pages.some((p) => p.id === page.id)).toBe(false);
    expect(copy.name).toBe('测试 副本');
  });

  it('repairs broken invariants', () => {
    const ws = fixture();
    ws.focused = 'missing';
    ws.prevFocus = 'missing';
    ws.layout = { type: 'pane', page: 'missing' };
    ensureInvariants(ws, 4, '/tmp');
    expect(paneIds(ws.layout)).toHaveLength(1);
    expect(paneIds(ws.layout)).toContain(ws.focused);
    expect(ws.prevFocus).toBe(ws.focused);
  });
});
