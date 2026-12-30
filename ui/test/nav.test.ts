import { beforeAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// state.ts 经 ipc 触达 @tauri-apps/api、经任务 / 主题触达 window/document；在导入前垫好最小宿主。
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', { documentElement: { dataset }, querySelectorAll: () => [] });

let state: typeof import('../src/state');

beforeAll(async () => {
  state = await import('../src/state');
  state.store.home = '/Users/test';
});

beforeEach(() => {
  state.hooks.listingChanged = () => {};
});

afterEach(() => {
  state.hooks.listingChanged = () => {};
});

/** 造一块目录页；hist 的最后一项就是当前路径。 */
function setup(path: string, hist: string[], idx = hist.length - 1): void {
  expect(
    state.restoreWorkspaces({
      version: 1,
      workspaces: [
        {
          id: 'ws_nav',
          name: '导航',
          color: 'blue',
          activeGroup: 0,
          focused: 'p1',
          prevFocus: 'p1',
          groups: [{ id: 'g1', color: 'blue', node: { type: 'pane', page: 'p1' } }],
          pages: [
            {
              id: 'p1',
              kind: 'dir',
              path,
              pinned: false,
              hist,
              idx,
              mode: 'list',
              sort: { key: 'name', dir: 1 },
            },
          ],
        },
      ],
    }),
  ).toBe(true);
  state.resetPageView('p1');
  state.viewOf('p1').loaded = true;
}

function inSearch(): void {
  const view = state.viewOf('p1');
  view.search = {
    query: 'bay',
    running: false,
    expanded: false,
    results: [],
    skipped: [],
    skippedCount: 0,
    req: '999',
  };
  view.sel = new Set(['/tmp/hit']);
  view.anchor = '/tmp/hit';
  view.query = 'bay';
  view.scroll = 120;
  view.expanded = new Set(['/tmp/sub']);
  view.nestTyping = true;
}

function page() {
  return state.ws().pages[0];
}

describe('搜索态里的导航', () => {
  it('⌘↑：先退出搜索，再进上一级，历史按导航本身追加', () => {
    setup('/Users/test/Projects/Bay', ['/Users/test', '/Users/test/Projects', '/Users/test/Projects/Bay']);
    inSearch();

    const outcome = state.navigateDir('p1', { kind: 'up' });

    expect(outcome).toEqual({ kind: 'moved', exitedSearch: true });
    expect(state.viewOf('p1').search).toBeUndefined();
    expect(page().path).toBe('/Users/test/Projects');
    expect(page().hist).toEqual([
      '/Users/test',
      '/Users/test/Projects',
      '/Users/test/Projects/Bay',
      '/Users/test/Projects',
    ]);
    expect(page().idx).toBe(3);
    // 过滤词、就地展开与滚动都跟着目录收起来。
    const view = state.viewOf('p1');
    expect(view.query).toBe('');
    expect(view.expanded).toBeUndefined();
    expect(view.scroll).toBe(0);
    expect(view.nestTyping).toBe(false);
  });

  it('⌘[：先退出搜索再后退，历史不变、不把搜索态写进历史', () => {
    setup('/Users/test/Projects', ['/Users/test', '/Users/test/Projects']);
    inSearch();

    const outcome = state.navigateDir('p1', { kind: 'back' });

    expect(outcome).toEqual({ kind: 'moved', exitedSearch: true });
    expect(state.viewOf('p1').search).toBeUndefined();
    expect(page().path).toBe('/Users/test');
    expect(page().hist).toEqual(['/Users/test', '/Users/test/Projects']);
    expect(page().idx).toBe(0);
  });

  it('⌘]：先退出搜索再前进，历史不变', () => {
    setup('/Users/test', ['/Users/test', '/Users/test/Projects'], 0);
    inSearch();

    const outcome = state.navigateDir('p1', { kind: 'forward' });

    expect(outcome).toEqual({ kind: 'moved', exitedSearch: true });
    expect(state.viewOf('p1').search).toBeUndefined();
    expect(page().path).toBe('/Users/test/Projects');
    expect(page().hist).toEqual(['/Users/test', '/Users/test/Projects']);
    expect(page().idx).toBe(1);
  });

  it('直接 navigate：先退出搜索，再换路径，只多这一条导航历史', () => {
    setup('/Users/test/Projects', ['/Users/test', '/Users/test/Projects']);
    inSearch();

    const outcome = state.navigateDir('p1', { kind: 'path', path: '/tmp/demo' });

    expect(outcome).toEqual({ kind: 'moved', exitedSearch: true });
    expect(state.viewOf('p1').search).toBeUndefined();
    expect(page().path).toBe('/tmp/demo');
    expect(page().hist).toEqual(['/Users/test', '/Users/test/Projects', '/tmp/demo']);
    expect(page().idx).toBe(2);
  });

  it('搜索态下历史已到头时只退出搜索，不换目录也不写历史', () => {
    setup('/Users/test', ['/Users/test'], 0);
    inSearch();

    expect(state.navigateDir('p1', { kind: 'back' })).toEqual({ kind: 'exited' });
    expect(state.viewOf('p1').search).toBeUndefined();
    expect(page().path).toBe('/Users/test');
    expect(page().hist).toEqual(['/Users/test']);
    expect(page().idx).toBe(0);
    // 只退出搜索（和 Esc 一样）：过滤词与原目录列表保留。
    expect(state.viewOf('p1').query).toBe('bay');
    expect(state.viewOf('p1').expanded).toEqual(new Set(['/tmp/sub']));
  });

  it('搜索态下导航到当前目录只退出搜索，不重复写历史', () => {
    setup('/Users/test', ['/Users/test'], 0);
    inSearch();

    expect(state.navigateDir('p1', { kind: 'path', path: '/Users/test' })).toEqual({ kind: 'exited' });
    expect(state.viewOf('p1').search).toBeUndefined();
    expect(page().hist).toEqual(['/Users/test']);
    expect(page().idx).toBe(0);
  });
});

describe('非搜索态的导航', () => {
  it('后退 / 前进按原语义走，到头不动作', () => {
    setup('/Users/test/Projects', ['/Users/test', '/Users/test/Projects']);
    expect(state.navigateDir('p1', { kind: 'back' })).toEqual({ kind: 'moved', exitedSearch: false });
    expect(page().path).toBe('/Users/test');
    expect(page().idx).toBe(0);
    expect(state.navigateDir('p1', { kind: 'back' })).toEqual({ kind: 'none' });
    expect(state.navigateDir('p1', { kind: 'forward' })).toEqual({ kind: 'moved', exitedSearch: false });
    expect(page().path).toBe('/Users/test/Projects');
    expect(page().idx).toBe(1);
    expect(state.navigateDir('p1', { kind: 'forward' })).toEqual({ kind: 'none' });
  });

  it('navigate 同路径只清选中、不动历史；换路径才追加历史', () => {
    setup('/Users/test', ['/Users/test']);
    state.viewOf('p1').sel = new Set(['a.txt']);
    expect(state.navigateDir('p1', { kind: 'path', path: '/Users/test' })).toEqual({ kind: 'same' });
    expect(state.viewOf('p1').sel.size).toBe(0);
    expect(page().hist).toEqual(['/Users/test']);
    expect(page().idx).toBe(0);

    expect(state.navigateDir('p1', { kind: 'path', path: '/tmp' })).toEqual({ kind: 'moved', exitedSearch: false });
    expect(page().path).toBe('/tmp');
    expect(page().hist).toEqual(['/Users/test', '/tmp']);
    expect(page().idx).toBe(1);
  });
});
