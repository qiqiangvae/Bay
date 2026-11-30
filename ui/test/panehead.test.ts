import { beforeEach, describe, expect, it } from 'vitest';
import type { Workspace } from '../src/types';
import { activateGroup, makeWorkspace } from '../src/workspace';

// state.ts 模块级要读 window.matchMedia（跟随系统明暗）。这个测试只碰面板区的撑满状态，给它一个最小壳。
(globalThis as unknown as { window: unknown }).window = {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
};

const { store } = await import('../src/state');
const { clearMaximize, maximizedHTML, maximizedPane, moveMaximize, paneButtonsHTML, toggleMaximize } =
  await import('../src/panehead');

const pane = (page: string) => ({ type: 'pane', page }) as const;

/** 两个目录、一个面板区（两块面板并排）、外加一块在别处的面板区。 */
function setup(twoPanes = true, extraGroup = false): Workspace {
  const ws = makeWorkspace('测试', 'blue', ['/a', '/b', '/c']);
  const [a, b, c] = ws.pages.map((page) => page.id);
  ws.groups = [
    {
      color: 'blue',
      node: twoPanes ? { type: 'split', dir: 'row', ratio: 0.5, a: pane(a), b: pane(b) } : pane(a),
    },
  ];
  if (extraGroup) ws.groups.push({ color: 'purple', node: pane(c) });
  ws.activeGroup = 0;
  ws.focused = a;
  ws.prevFocus = b;
  store.workspaces = [ws];
  store.wsIndex = 0;
  return ws;
}

describe('面板区撑满', () => {
  beforeEach(() => {
    clearMaximize();
    setup();
  });

  it('撑满一块、再点一次恢复', () => {
    const id = store.workspaces[0].pages[0].id;
    expect(maximizedPane()).toBeNull();
    toggleMaximize(id);
    expect(maximizedPane()).toBe(id);
    toggleMaximize(id);
    expect(maximizedPane()).toBeNull();
  });

  it('撑满跟着焦点换到同区另一块', () => {
    const [a, b] = store.workspaces[0].pages.map((page) => page.id);
    toggleMaximize(a);
    expect(moveMaximize(b)).toBe(true);
    expect(maximizedPane()).toBe(b);
    // 已经是这一块了：不动
    expect(moveMaximize(b)).toBe(false);
    expect(maximizedPane()).toBe(b);
  });

  it('面板区里加一块 / 少一块就自动结束：新面板不该一出生就被藏起来', () => {
    const ws = store.workspaces[0];
    const [a, b, c] = ws.pages.map((page) => page.id);
    toggleMaximize(a);
    expect(maximizedPane()).toBe(a);
    // 多一块（分栏 / 开 Agent / 开结果面板都长这样）
    ws.groups[0].node = { type: 'split', dir: 'row', ratio: 0.5, a: pane(a), b: { type: 'split', dir: 'col', ratio: 0.5, a: pane(b), b: pane(c) } };
    expect(maximizedPane()).toBeNull();
  });

  it('只有一块面板的面板区撑不满', () => {
    setup(false);
    toggleMaximize(store.workspaces[0].pages[0].id);
    expect(maximizedPane()).toBeNull();
  });

  it('表头按钮：可撑满的面板给两枚，单面板区只给关闭', () => {
    const ws = store.workspaces[0];
    const a = ws.pages[0].id;
    expect(paneButtonsHTML(a)).toContain('data-pact="maximize"');
    expect(paneButtonsHTML(a)).toContain('data-pact="close"');
    expect(paneButtonsHTML(a)).toContain('撑满面板区');
    toggleMaximize(a);
    expect(paneButtonsHTML(a)).toContain('恢复分栏');
    setup(false);
    const solo = store.workspaces[0].pages[0].id;
    expect(paneButtonsHTML(solo)).not.toContain('data-pact="maximize"');
    expect(paneButtonsHTML(solo)).toContain('data-pact="close"');
  });

  it('指引条按设置换形态，底部条落在面板下面', () => {
    const hidden = [store.workspaces[0].pages[1]];
    store.maxHint = 'top';
    const top = maximizedHTML('<p/>', hidden);
    expect(top.startsWith('<div class="maxhint">')).toBe(true);
    expect(top).toContain('已隐藏 1 块面板');
    expect(top).toContain('data-restore-panes="1"');
    store.maxHint = 'foot';
    expect(maximizedHTML('<p/>', hidden).endsWith('</div>')).toBe(true);
    expect(maximizedHTML('<p/>', hidden).startsWith('<p/>')).toBe(true);
    store.maxHint = 'pill';
    expect(maximizedHTML('<p/>', hidden).startsWith('<div class="maxpill">')).toBe(true);
    store.maxHint = 'top';
  });

  it('切到别的面板区不算结束，切回来还是撑满的那一块', () => {
    setup(true, true);
    const ws = store.workspaces[0];
    const a = ws.pages[0].id;
    toggleMaximize(a);
    activateGroup(ws, 1);
    expect(maximizedPane()).toBeNull();
    activateGroup(ws, 0);
    expect(maximizedPane()).toBe(a);
  });
});
