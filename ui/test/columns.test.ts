import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Entry, Page } from '../src/types';

// columns.ts 经 state.ts 触达 ipc、主题与 DOM；在导入前垫一个最小宿主。
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', { documentElement: { dataset }, querySelectorAll: () => [] });

let columns: typeof import('../src/columns');
let state: typeof import('../src/state');

beforeAll(async () => {
  columns = await import('../src/columns');
  state = await import('../src/state');
  state.store.home = '/Users/test';
});

function entry(name: string, kind: Entry['kind'] = 'dir', path = `/Users/test/Projects/${name}`): Entry {
  return { name, path, kind, size: 0, mtimeMs: 1, bornMs: 1 };
}

function emptyView(id = 'p0'): ReturnType<typeof state.viewOf> {
  const view = state.viewOf(id);
  view.entries = [];
  view.sel = new Set();
  return view;
}

function dirPage(path: string, hist: string[]): Page {
  return {
    id: 'p1',
    kind: 'dir',
    path,
    pinned: false,
    pinPath: '',
    hist,
    idx: hist.length - 1,
    mode: 'columns',
    sort: { key: 'name', dir: 1 },
  };
}

describe('栏链', () => {
  it('从这页最早的祖先一路排到当前目录', () => {
    const page = dirPage('/Users/test/Projects/Bay/ui/src', ['/Users/test/Projects']);
    expect(columns.columnDirs(page, emptyView())).toEqual([
      '/Users/test/Projects',
      '/Users/test/Projects/Bay',
      '/Users/test/Projects/Bay/ui',
      '/Users/test/Projects/Bay/ui/src',
    ]);
  });

  it('根目录当起点时按段拼，不为空串多出一栏', () => {
    expect(columns.columnDirs(dirPage('/Users/test', ['/']), emptyView())).toEqual(['/', '/Users', '/Users/test']);
  });

  it('历史里没有祖先（后退到别处）就只画一栏', () => {
    expect(columns.columnDirs(dirPage('/Users/test/Other', ['/Users/test/Projects']), emptyView())).toEqual([
      '/Users/test/Other',
    ]);
  });

  it('历史里更早的祖先也上墙：栏链从最上层那一项开始长', () => {
    const page = dirPage('/Users/test/Projects/Bay', ['/Users/test', '/Users/test/Projects']);
    expect(columns.columnDirs(page, emptyView())).toEqual([
      '/Users/test',
      '/Users/test/Projects',
      '/Users/test/Projects/Bay',
    ]);
  });
});

describe('选中的目录', () => {
  it('当前栏选中一个目录就在右边捎一栏它的内容，选中的仍是那个目录', () => {
    const page = dirPage('/Users/test/Projects', ['/Users/test/Projects']);
    const view = emptyView('p_prev');
    view.entries = [entry('Bay'), entry('notes.md', 'file', '/Users/test/Projects/notes.md')];
    view.sel = new Set(['Bay']);
    expect(columns.columnDirs(page, view)).toEqual(['/Users/test/Projects', '/Users/test/Projects/Bay']);
    expect(columns.previewColumn(page, view)).toBe('/Users/test/Projects/Bay');
  });

  it('选中文件、多选、搜索态都不捎下一栏', () => {
    const page = dirPage('/Users/test/Projects', ['/Users/test/Projects']);
    const view = emptyView('p_prev2');
    view.entries = [entry('Bay'), entry('Code'), entry('notes.md', 'file', '/Users/test/Projects/notes.md')];
    view.sel = new Set(['notes.md']);
    expect(columns.previewColumn(page, view)).toBeNull();
    view.sel = new Set(['Bay', 'Code']);
    expect(columns.previewColumn(page, view)).toBeNull();
    view.sel = new Set(['Bay']);
    view.search = { query: 'a', running: false, expanded: false, results: [], skipped: [], skippedCount: 0, req: '1' };
    expect(columns.previewColumn(page, view)).toBeNull();
    view.search = undefined;
  });
});

describe('分栏渲染', () => {
  it('左栏照缓存画，引出下一栏的那一项打 link；当前栏才是选中', () => {
    const page = dirPage('/Users/test/Projects/Bay', ['/Users/test/Projects']);
    const view = state.viewOf('p1');
    view.entries = [entry('ui'), entry('docs'), entry('README.md', 'file', '/Users/test/Projects/Bay/README.md')];
    view.loaded = true;
    state.seedColumnListing('/Users/test/Projects', [
      entry('Bay'),
      entry('Lowcode'),
      entry('notes.md', 'file', '/Users/test/Projects/notes.md'),
    ]);
    view.sel = new Set(['README.md']);

    const html = columns.columnsHTML(page, view, { cut: new Set(), busy: () => null });
    // 两栏：上级 + 当前（选中的是文件，不再往下捎栏）
    expect(html.match(/data-dir="/g)).toHaveLength(2);
    expect(html).toContain('data-dir="/Users/test/Projects"');
    expect(html).toContain('data-dir="/Users/test/Projects/Bay"');
    // 上级栏里 Bay 引出了当前栏；它不是「选中」
    expect(html).toMatch(/class="row link" data-name="Bay"/);
    expect(html).not.toMatch(/class="row sel" data-name="Bay"/);
    // 当前栏里 README.md 是选中
    expect(html).toMatch(/class="row[^"]* sel" data-name="README\.md"/);
  });

  it('还没拉到的祖先栏给一句读取中，不画空态', () => {
    const page = dirPage('/Users/test/Projects/Bay/ui', ['/Users/test/Projects']);
    const view = state.viewOf('p2');
    view.loaded = true;
    view.entries = [];
    const html = columns.columnsHTML(page, view, { cut: new Set(), busy: () => null });
    expect(html).toContain('正在读取…');
  });

  it('当前栏与祖先栏都按栏内真实索引交替底色（与列表视图同一口径）', () => {
    const page = dirPage('/Users/test/Projects/Bay', ['/Users/test/Projects']);
    const view = state.viewOf('p1z');
    view.entries = [entry('ui'), entry('docs'), entry('README.md', 'file', '/Users/test/Projects/Bay/README.md')];
    view.loaded = true;
    state.seedColumnListing('/Users/test/Projects', [
      entry('Bay'),
      entry('Lowcode'),
      entry('notes.md', 'file', '/Users/test/Projects/notes.md'),
    ]);

    const html = columns.columnsHTML(page, view, { cut: new Set(), busy: () => null });
    // 祖先栏排序后是 Bay / Lowcode / notes.md：第二行带 zebra，Bay 仍是引出下一栏的那一条
    expect(html).toMatch(/class="row link" data-name="Bay"/);
    expect(html).toMatch(/class="row zebra" data-name="Lowcode"/);
    expect(html).not.toMatch(/class="row zebra[^"]*" data-name="Bay"/);
    // 当前栏默认不置顶、按名字混排，是 docs / README.md / ui：第二行带 zebra
    expect(html).toMatch(/class="row zebra" data-name="README\.md"/);
    expect(html).not.toMatch(/class="row zebra[^"]*" data-name="docs"/);
  });

  it('当前栏选中目录时右边多一栏，画的是那个目录的内容', () => {
    const page = dirPage('/Users/test/Projects', ['/Users/test/Projects']);
    const view = emptyView('p_prev3');
    view.entries = [entry('Bay'), entry('notes.md', 'file', '/Users/test/Projects/notes.md')];
    view.loaded = true;
    view.sel = new Set(['Bay']);
    state.seedColumnListing('/Users/test/Projects/Bay', [
      entry('ui', 'dir', '/Users/test/Projects/Bay/ui'),
      entry('Cargo.toml', 'file', '/Users/test/Projects/Bay/Cargo.toml'),
    ]);

    const html = columns.columnsHTML(page, view, { cut: new Set(), busy: () => null });
    expect(html.match(/data-dir="/g)).toHaveLength(2);
    // 当前栏仍是位于 Projects 的那一栏，Bay 在这里是「选中」
    expect(html).toMatch(/class="col cur" data-dir="\/Users\/test\/Projects"/);
    expect(html).toMatch(/class="row sel" data-name="Bay"/);
    // 捎出来的那一栏画的是 Bay 的内容，没有任何一项是「选中」
    expect(html).toContain('data-dir="/Users/test/Projects/Bay"');
    expect(html).toContain('data-name="Cargo.toml"');
    expect(html).not.toMatch(/class="row sel" data-name="Cargo.toml"/);
  });

  it('点左栏的项算出该跳到哪：目录进自己，文件进它所在的那一栏', () => {
    expect(columns.branchDir('/Users/test/Projects', entry('Bay', 'dir', '/Users/test/Projects/Bay'))).toBe(
      '/Users/test/Projects/Bay',
    );
    expect(columns.branchDir('/Users/test/Projects', entry('notes.md', 'file', '/Users/test/Projects/notes.md'))).toBe(
      '/Users/test/Projects',
    );
  });

  it('缓存里的条目能按名字查回来，过期路径查不到', () => {
    state.seedColumnListing('/Users/test/Other', [entry('a', 'dir', '/Users/test/Other/a')]);
    expect(columns.columnEntry('/Users/test/Other', 'a')?.path).toBe('/Users/test/Other/a');
    expect(columns.columnEntry('/Users/test/Nope', 'a')).toBeUndefined();
  });
});

describe('行的归属', () => {
  it('列表里就地展开的子行还是这块面板的行', () => {
    const page: Page = { ...dirPage('/Users/test/Projects', ['/Users/test/Projects']), mode: 'list' };
    expect(columns.ownRow(page, { dataset: { colDir: '/Users/test/Projects/Bay' } })).toBe(true);
    expect(columns.ownRow(page, { dataset: {} })).toBe(true);
  });

  it('分栏里祖先栏的行不是当前栏的行，当前栏自己的那栏才是', () => {
    const page = dirPage('/Users/test/Projects/Bay', ['/Users/test/Projects']);
    expect(columns.ownRow(page, { dataset: { colDir: '/Users/test/Projects' } })).toBe(false);
    expect(columns.ownRow(page, { dataset: { colDir: '/Users/test/Projects/Bay' } })).toBe(true);
  });
});
