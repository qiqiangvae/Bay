import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ipc } from '../src/ipc';
import { resetTasks, taskList } from '../src/tasks';
import { emptyHTML, visibleEntries } from '../src/list';

// 切面板区（main.ts 的 ensureListings）与外部改动都走 scheduleReload → refreshPage：重列一块已经显示过的
// 面板时，列表不能先变成空态「正在读取…」。state.ts 经 ipc 触达 @tauri-apps/api、经主题触达 window/document。

const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms),
  clearTimeout: (id: number) => clearTimeout(id),
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', { documentElement: { dataset }, querySelectorAll: () => [] });

let state: typeof import('../src/state');

beforeAll(async () => {
  state = await import('../src/state');
  state.store.home = '/Users/test';
});

beforeEach(() => {
  vi.useFakeTimers();
  expect(
    state.restoreWorkspaces({
      version: 1,
      workspaces: [
        {
          id: 'ws_reload',
          name: '重列',
          color: 'blue',
          activeGroup: 0,
          focused: 'p1',
          prevFocus: 'p1',
          groups: [
            { id: 'g1', color: 'blue', node: { type: 'pane', page: 'p1' } },
            { id: 'g2', color: 'purple', node: { type: 'pane', page: 'p2' } },
          ],
          pages: [
            { id: 'p1', kind: 'dir', path: '/tmp/demo', pinned: false, hist: ['/tmp/demo'], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 } },
            { id: 'p2', kind: 'dir', path: '/tmp/other', pinned: false, hist: ['/tmp/other'], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 } },
          ],
        },
      ],
    }),
  ).toBe(true);
  // 页面视图挂在模块级的 store 上，换一份 state 不会跟着清：每个用例自己从空开始。
  state.resetPageView('p1');
  state.resetPageView('p2');
  resetTasks();
  // 第一次列目录已经跑完：面板里有三行内容。
  state.applyDirChunk('p1', [entry('a.txt'), entry('b.txt'), entry('c.txt')]);
  state.applyDirEnd('p1', 3);
  expect(paneShows('p1')).toBe('3 行');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  state.store.showHidden = false;
  state.hooks.listingChanged = () => {};
});

function entry(name: string): import('../src/types').Entry {
  return {
    name,
    path: `/tmp/demo/${name}`,
    kind: 'file',
    size: 1,
    mtimeMs: 1,
    bornMs: 1,
    ext: null,
    isHidden: false,
    isBundle: false,
    symlinkTarget: null,
    targetIsDir: false,
    readonly: false,
  };
}

/** 面板此刻画出来的东西：有行就是行，没行才落到空态（「正在读取…」就在空态里）。 */
function paneShows(pageId: string): string {
  const view = state.viewOf(pageId);
  const page = state.ws().pages.find((p) => p.id === pageId)!;
  const items = visibleEntries(page, view);
  return items.length ? `${items.length} 行` : emptyHTML(view);
}

/** 记下每一次重画时面板长什么样，等于 main.ts 的 onListingChanged → paintRows。 */
function recordPaints(pageId: string): string[] {
  const paints: string[] = [];
  state.hooks.listingChanged = (id) => {
    if (id === pageId) paints.push(paneShows(id));
  };
  return paints;
}

function stubListing(): void {
  vi.spyOn(ipc, 'listDir').mockResolvedValue(undefined);
  vi.spyOn(ipc, 'cancelListing').mockResolvedValue(undefined);
}

describe('重列已经显示过的目录', () => {
  it('切面板区后重列：不先清空成「正在读取…」，列完整块换成新内容', () => {
    const paints = recordPaints('p1');
    stubListing();

    state.scheduleReload('p1');
    vi.advanceTimersByTime(120);
    expect(ipc.listDir).toHaveBeenCalled();
    expect(paints.filter((paint) => paint.includes('正在读取'))).toEqual([]);
    // 重列途中旧内容照旧在，行不会先少一截。
    expect(paneShows('p1')).toBe('3 行');

    state.applyDirChunk('p1', [entry('a.txt'), entry('b.txt')]);
    expect(paneShows('p1')).toBe('3 行');
    state.applyDirEnd('p1', 2);
    expect(paneShows('p1')).toBe('2 行');
  });

  it('重列失败：留着能看的旧内容，不换成一句报错', () => {
    stubListing();
    state.refreshPage('p1');
    state.applyDirEnd('p1', 0, { code: 'permissionDenied', message: '没有权限', path: '/tmp/demo' });
    expect(paneShows('p1')).toBe('3 行');
    // 失败之后还能再列一次，不卡在重列态。
    stubListing();
    state.refreshPage('p1');
    state.applyDirChunk('p1', [entry('z.txt')]);
    state.applyDirEnd('p1', 1);
    expect(paneShows('p1')).toBe('1 行');
  });

  it('换目录还是清空重来：没加载过的页面走完整列目录，「正在读取…」该出来就出来', () => {
    stubListing();
    state.refreshPage('p2');
    expect(state.viewOf('p2').loading).toBe(true);
    expect(paneShows('p2')).toContain('正在读取');
  });
});

describe('显示隐藏文件动了，搜索态跟着重跑', () => {
  it('搜索页按当前 showHidden 重跑同一条搜索', () => {
    stubListing();
    const search = vi.spyOn(ipc, 'search').mockResolvedValue(undefined);
    state.startSearch('p1', 'env', true);
    expect(search).toHaveBeenCalledTimes(1);

    state.showHiddenFiles(true);
    expect(search).toHaveBeenCalledTimes(2);
    const rerun = search.mock.calls[1];
    expect(rerun[1]).toBe('env');
    expect(rerun[2]).toBe(true);
    expect(rerun[4]).toBe(''); // expanded 还是 true，搜索规则不跟着过滤开关变
    expect(state.viewOf('p1').search?.query).toBe('env');
    expect(state.viewOf('p1').search?.expanded).toBe(true);
  });

  it('普通目录页照旧重列', () => {
    stubListing();
    state.showHiddenFiles(true);
    expect(ipc.listDir).toHaveBeenCalledWith('/tmp/demo', true, state.store.alwaysShowHidden, expect.any(String));
  });

  it('连续两次重跑：旧搜索迟到的一批与收尾都丢掉，列表只剩最后一次的结果', () => {
    stubListing();
    const search = vi.spyOn(ipc, 'search').mockResolvedValue(undefined);
    const cancel = vi.spyOn(ipc, 'cancelListing').mockResolvedValue(undefined);
    const shown = (): string[] => {
      const page = state.ws().pages.find((p) => p.id === 'p1')!;
      return visibleEntries(page, state.viewOf('p1')).map((e) => e.name);
    };
    state.startSearch('p1', 'env', false);
    state.showHiddenFiles(true);
    state.showHiddenFiles(false);
    expect(search.mock.calls.map((call) => call[2])).toEqual([false, true, false]);
    const [first, second, third] = search.mock.calls.map((call) => call[5]);
    expect(cancel).toHaveBeenCalledWith(first);
    expect(cancel).toHaveBeenCalledWith(second);

    state.applySearchChunk('p1', first, [entry('.env')]);
    state.applySearchEnd('p1', first, [], 0);
    state.applySearchChunk('p1', second, [entry('.gitignore')]);
    expect(shown()).toEqual([]);
    expect(state.viewOf('p1').search?.running).toBe(true);

    state.applySearchChunk('p1', third, [entry('env.txt')]);
    state.applySearchEnd('p1', third, [], 0);
    expect(shown()).toEqual(['env.txt']);
    expect(state.viewOf('p1').search?.running).toBe(false);
  });
});

describe('关闭正在搜索的页面', () => {
  const searches = () => taskList().filter((task) => task.source === 'search');

  /** 起一条搜索，返回它的 requestId（ipc.search 的第 6 个参数）。 */
  function start(): string {
    const search = vi.spyOn(ipc, 'search').mockResolvedValue(undefined);
    state.startSearch('p1', 'env', false);
    return search.mock.calls[search.mock.calls.length - 1][5];
  }

  /** 等同于 closeTab / 关面板区 / 删工作区把页面摘掉，然后走 prunePages 的收口。 */
  function closePage(pageId: string): void {
    const workspace = state.ws();
    workspace.pages = workspace.pages.filter((page) => page.id !== pageId);
  }

  beforeEach(() => stubListing());

  it('搜索中关掉页面：取消在飞的请求，任务当场摘掉', () => {
    const cancel = vi.spyOn(ipc, 'cancelListing').mockResolvedValue(undefined);
    const req = start();
    expect(searches()).toHaveLength(1);

    closePage('p1');
    state.pruneDeadListings();
    expect(cancel).toHaveBeenCalledWith(req);
    expect(searches()).toEqual([]);
  });

  it('页面先没了、回包才到：不抛错，也不把视图重建回来', () => {
    const req = start();
    closePage('p1');
    state.pruneDeadListings();

    expect(() => {
      state.applySearchChunk('p1', req, [entry('env.txt')]);
      state.applySearchEnd('p1', req, [], 0);
    }).not.toThrow();
    expect(state.store.views.has('p1')).toBe(false);
  });

  it('视图已被提前清掉：只凭任务里的 pageId 也能摘掉', () => {
    start();
    closePage('p1');
    state.pruneViews();
    expect(state.store.views.has('p1')).toBe(false);

    state.pruneDeadListings();
    expect(searches()).toEqual([]);
  });

  it('固定标签关闭后页面还活着：复位视图同样把它收掉', () => {
    const cancel = vi.spyOn(ipc, 'cancelListing').mockResolvedValue(undefined);
    const req = start();

    state.resetPageView('p1');
    expect(cancel).toHaveBeenCalledWith(req);
    expect(searches()).toEqual([]);
  });
});

describe('搜索重跑时摘掉旧的那条任务', () => {
  const searches = () => taskList().filter((task) => task.source === 'search');

  /** 起一条搜索，返回它的 requestId（ipc.search 的第 6 个参数）。 */
  function start(query: string, expanded: boolean): string {
    const search = vi.spyOn(ipc, 'search').mockResolvedValue(undefined);
    state.startSearch('p1', query, expanded);
    return search.mock.calls[search.mock.calls.length - 1][5];
  }

  beforeEach(() => stubListing());

  it('改词重搜：旧条目当场摘掉，迟到的 chunk 与 end 不把它带回来', () => {
    const search = vi.spyOn(ipc, 'search').mockResolvedValue(undefined);
    state.startSearch('p1', 'env', false);
    const first = search.mock.calls[0][5];
    expect(searches()).toHaveLength(1);

    state.startSearch('p1', 'git', false);
    const second = search.mock.calls[1][5];
    expect(searches().map((task) => task.id)).toEqual([`search:${second}`]);

    state.applySearchChunk('p1', first, [entry('.env')]);
    state.applySearchEnd('p1', first, [], 0);
    expect(searches().map((task) => task.id)).toEqual([`search:${second}`]);
  });

  it('搜索态按 ⌘R 重跑同一条搜索：连按两次也只有一条', () => {
    // main.ts 的 refresh 分支就是拿 view.search 原样再调一次 startSearch。
    state.startSearch('p1', 'env', true);
    state.startSearch('p1', 'env', true);
    state.startSearch('p1', 'env', true);
    expect(searches()).toHaveLength(1);
  });

  it('搜索态拨显示隐藏文件：重跑后只剩一条', () => {
    state.startSearch('p1', 'env', true);
    state.showHiddenFiles(true);
    state.showHiddenFiles(false);
    expect(searches()).toHaveLength(1);
  });

  it('旧任务已正常收尾再重跑：重复 drop 不抛错、不误删新任务', () => {
    const first = start('env', false);
    state.applySearchEnd('p1', first, [], 0);
    expect(searches()).toEqual([]);

    const second = start('env', false);
    expect(searches().map((task) => task.id)).toEqual([`search:${second}`]);
  });

  it('正常跑完仍摘掉任务；退出搜索也一次清干净', () => {
    const first = start('env', false);
    state.applySearchEnd('p1', first, [], 0);
    expect(searches()).toEqual([]);

    start('env', false);
    state.exitSearch('p1');
    expect(searches()).toEqual([]);
  });
});
