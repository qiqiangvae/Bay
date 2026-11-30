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
    expect(columns.columnDirs(page)).toEqual([
      '/Users/test/Projects',
      '/Users/test/Projects/Bay',
      '/Users/test/Projects/Bay/ui',
      '/Users/test/Projects/Bay/ui/src',
    ]);
  });

  it('根目录当起点时按段拼，不为空串多出一栏', () => {
    expect(columns.columnDirs(dirPage('/Users/test', ['/']))).toEqual(['/', '/Users', '/Users/test']);
  });

  it('历史里没有祖先（后退到别处）就只画一栏', () => {
    expect(columns.columnDirs(dirPage('/Users/test/Other', ['/Users/test/Projects']))).toEqual(['/Users/test/Other']);
  });

  it('历史里更早的祖先也上墙：栏链从最上层那一项开始长', () => {
    const page = dirPage('/Users/test/Projects/Bay', ['/Users/test', '/Users/test/Projects']);
    expect(columns.columnDirs(page)).toEqual(['/Users/test', '/Users/test/Projects', '/Users/test/Projects/Bay']);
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
    view.sel = new Set(['ui']);

    const html = columns.columnsHTML(page, view, { cut: new Set(), busy: () => null });
    // 两栏：上级 + 当前
    expect(html.match(/data-dir="/g)).toHaveLength(2);
    expect(html).toContain('data-dir="/Users/test/Projects"');
    expect(html).toContain('data-dir="/Users/test/Projects/Bay"');
    // 上级栏里 Bay 引出了当前栏；它不是「选中」
    expect(html).toMatch(/class="row link" data-name="Bay"/);
    expect(html).not.toMatch(/class="row sel" data-name="Bay"/);
    // 当前栏里 ui 是选中
    expect(html).toMatch(/class="row sel" data-name="ui"/);
  });

  it('还没拉到的祖先栏给一句读取中，不画空态', () => {
    const page = dirPage('/Users/test/Projects/Bay/ui', ['/Users/test/Projects']);
    const view = state.viewOf('p2');
    view.loaded = true;
    view.entries = [];
    const html = columns.columnsHTML(page, view, { cut: new Set(), busy: () => null });
    expect(html).toContain('正在读取…');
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
