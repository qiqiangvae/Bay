import { beforeEach, describe, expect, it } from 'vitest';
import type { Workspace } from '../src/types';
import { activateGroup, makeWorkspace } from '../src/workspace';

// state.ts 模块级要读 window.matchMedia（跟随系统明暗）。这个测试只碰面板区的撑满状态，给它一个最小壳。
(globalThis as unknown as { window: unknown }).window = {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
};

const { store } = await import('../src/state');
const { clearMaximize, ensureMaximized, maximizedPane, moveMaximize, paneChromeHTML, toggleMaximize } =
  await import('../src/panehead');

const pane = (page: string) => ({ type: 'pane', page }) as const;

/** 两个目录、一个面板区（两块面板并排）、外加一块在别处的面板区。 */
function setup(twoPanes = true, extraGroup = false): Workspace {
  const ws = makeWorkspace('测试', 'blue', ['/a', '/b', '/c']);
  const [a, b, c] = ws.pages.map((page) => page.id);
  ws.groups = [
    {
      id: 'g1',
      color: 'blue',
      node: twoPanes ? { type: 'split', dir: 'row', ratio: 0.5, a: pane(a), b: pane(b) } : pane(a),
    },
  ];
  if (extraGroup) ws.groups.push({ id: 'g4', color: 'purple', node: pane(c) });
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

  it('打开编辑页时撑满：每次调用都保证在那块，不会把自己收回去', () => {
    const [a, b] = store.workspaces[0].pages.map((page) => page.id);
    ensureMaximized(a);
    expect(maximizedPane()).toBe(a);
    // 第二次打开同一个文件 / 另一条路再走一次：已经在撑满，就不再 toggle
    ensureMaximized(a);
    expect(maximizedPane()).toBe(a);
    // 撑满着的时候打开另一块的编辑页：撑满跟过去
    ensureMaximized(b);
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
    expect(paneChromeHTML(a)).toContain('data-pact="maximize"');
    expect(paneChromeHTML(a)).toContain('data-pact="close"');
    expect(paneChromeHTML(a)).toContain('撑满面板区');
    toggleMaximize(a);
    expect(paneChromeHTML(a)).toContain('恢复分栏');
    setup(false);
    const solo = store.workspaces[0].pages[0].id;
    expect(paneChromeHTML(solo)).not.toContain('data-pact="maximize"');
    expect(paneChromeHTML(solo)).toContain('data-pact="close"');
  });

  it('指引就在撑满那块的头部里：说清藏了几块，点它恢复', () => {
    const ws = store.workspaces[0];
    const a = ws.pages[0].id;
    // 没撑满时头部里没有指引
    expect(paneChromeHTML(a)).not.toContain('maxchip');
    toggleMaximize(a);
    const chrome = paneChromeHTML(a);
    expect(chrome).toContain('class="maxchip"');
    expect(chrome).toContain('已隐藏 1 块');
    expect(chrome).toContain('data-restore-panes="1"');
    // 被藏的名字进 tooltip，不占一行
    expect(chrome).toContain('title="已隐藏 1 块面板：');
    // 藏起来的那些面板自己的头部不带指引
    expect(paneChromeHTML(ws.pages[1].id)).not.toContain('maxchip');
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
