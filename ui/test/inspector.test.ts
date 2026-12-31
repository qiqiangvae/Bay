import { beforeAll, describe, expect, it, vi } from 'vitest';
import { kindSummary, sizeKey, totalSize, type SizeInfo } from '../src/size';
import type { Entry, Page } from '../src/types';

// inspector.ts 经 state.ts 触达 ipc 与 DOM：在导入前垫一个最小宿主（与 list-nest.test.ts 同一套）。
const tree = new Map<string, Entry[]>();
const pending = new Map<string, string>();
/** state 是导入之后才有的：假后端在调用那一刻再取。 */
let stateOf = (): typeof import('../src/state') => {
  throw new Error('state 还没导入');
};
const invoke = (cmd: string, args: { path?: string; requestId?: string }) => {
  if (cmd !== 'list_dir' || !args.path) return Promise.resolve(undefined);
  pending.set(args.requestId!, args.path);
  queueMicrotask(() => {
    const path = pending.get(args.requestId!);
    if (!path) return;
    pending.delete(args.requestId!);
    const state = stateOf();
    state.applyColumnChunk(args.requestId!, tree.get(path) ?? []);
    state.applyColumnEnd(args.requestId!);
  });
  return Promise.resolve(undefined);
};
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ onDragDropEvent: async () => () => {} }) }));
vi.mock('@tauri-apps/api/window', () => ({
  Effect: {},
  EffectState: {},
  getCurrentWindow: () => ({ onDragDropEvent: async () => () => {}, onThemeChanged: async () => () => {}, theme: async () => 'light' }),
}));
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke },
});
vi.stubGlobal('document', { documentElement: { dataset }, querySelectorAll: () => [] });

let inspector: typeof import('../src/inspector');
let list: typeof import('../src/list');
let state: typeof import('../src/state');

beforeAll(async () => {
  inspector = await import('../src/inspector');
  list = await import('../src/list');
  state = await import('../src/state');
  stateOf = () => state;
  state.store.home = '/Users/test';
});

const entry = (name: string, kind: Entry['kind'], size = 0, mtimeMs = 0): Entry => ({
  name,
  path: `/Users/ada/下载/${name}`,
  kind,
  size,
  mtimeMs,
  bornMs: 0,
  ext: null,
  isHidden: false,
  isBundle: false,
  symlinkTarget: null,
  targetIsDir: false,
  readonly: false,
});

const none = (): SizeInfo => ({ bytes: 0, files: 0, dirs: 0 });

describe('简介：目录大小的缓存键', () => {
  it('目录自己变了（mtime 变了）就换一个键', () => {
    expect(sizeKey(entry('a', 'dir', 0, 100))).toContain('100');
    expect(sizeKey(entry('a', 'dir', 0, 100))).not.toBe(sizeKey(entry('a', 'dir', 0, 200)));
  });
});

describe('简介：合计', () => {
  it('文件直接相加，目录取缓存，没算到的算未完成', () => {
    const entries = [entry('a.txt', 'file', 1000), entry('b', 'dir', 0, 5)];
    const sizes = new Map<string, SizeInfo>();
    const pending = totalSize(entries, sizes, none());
    expect(pending.size.bytes).toBe(1000);
    expect(pending.pending).toBe(true);

    sizes.set(sizeKey(entries[1]), { bytes: 5000, files: 3, dirs: 2 });
    const done = totalSize(entries, sizes, none());
    expect(done.size).toEqual({ bytes: 6000, files: 4, dirs: 2 });
    expect(done.pending).toBe(false);
  });

  it('正在算的那一段也算进合计，但仍标未完成', () => {
    const entries = [entry('a.txt', 'file', 1000), entry('b', 'dir', 0, 5)];
    const partial: SizeInfo = { bytes: 250, files: 1, dirs: 1 };
    const result = totalSize(entries, new Map(), partial);
    expect(result.size.bytes).toBe(1250);
    expect(result.size.files).toBe(2);
    expect(result.size.dirs).toBe(1);
    expect(result.pending).toBe(true);
  });

  it('没有目录时没有未完成态', () => {
    const result = totalSize([entry('a', 'file', 7), entry('b', 'symlink')], new Map(), none());
    expect(result.size).toEqual({ bytes: 7, files: 2, dirs: 0 });
    expect(result.pending).toBe(false);
  });
});

describe('简介：种类摘要', () => {
  it('分文件与文件夹两种数', () => {
    expect(kindSummary([entry('a', 'file'), entry('b', 'dir'), entry('c', 'symlink')])).toBe('2 个文件、1 个文件夹');
    expect(kindSummary([entry('a', 'file')])).toBe('1 个文件');
    expect(kindSummary([entry('b', 'dir'), entry('c', 'dir')])).toBe('2 个文件夹');
  });
});

/* ======================= 抽屉认哪一条：就地展开的子行 ======================= */

const ROOT = '/Users/test/Projects';

/** 面板页：id 要与视图的 id 对上，`singleHTML` 靠它取渲染快照。 */
function pageFor(id: string): Page {
  return {
    id,
    kind: 'dir',
    path: ROOT,
    pinned: false,
    pinPath: '',
    hist: [ROOT],
    idx: 0,
    mode: 'list',
    sort: { key: 'name', dir: 1 },
  } as Page;
}

const dirPage = pageFor('p1');

function node(name: string, path: string, kind: Entry['kind'] = 'file', size = 0): Entry {
  return {
    name,
    path,
    kind,
    size,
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

/** 假后端按路径回这一层的子项。 */
function seed(path: string, kids: Entry[]): void {
  tree.set(path, kids);
  state.invalidateColumns();
}

/** 每个用例一块新面板：展开集与缓存都跟着视图走，不复位就会接着上一份。 */
function newView(id: string, entries: Entry[]) {
  state.resetPageView(id);
  const view = state.viewOf(id);
  view.entries = entries;
  return view;
}

/** 点开箭头那一趟是异步：拉回来之后这一层才接得上。 */
async function expandKids(view: ReturnType<typeof state.viewOf>, path: string): Promise<void> {
  view.expanded = new Set([path]);
  state.ensureColumnListing(path);
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
  list.visibleEntries(dirPage, view);
}

const bay = node('Bay', `${ROOT}/Bay`, 'dir');
const notes = node('notes.md', `${ROOT}/notes.md`);

/** 展开 Bay 并选中里面 a.md 的那块面板。 */
async function selectedNested(id: string) {
  seed(bay.path, [node('a.md', `${ROOT}/Bay/a.md`, 'file', 1234)]);
  const view = newView(id, [bay, notes]);
  await expandKids(view, bay.path);
  const child = list.visibleEntries(dirPage, view).find((item) => item.name === 'a.md')!;
  view.sel = new Set([list.entrySelectKey(view, child)]);
  return { view, child };
}

describe('简介：选中口径', () => {
  it('展开后选中子行：抽屉显示子行本身，位置是它自己的父目录', async () => {
    const { view, child } = await selectedNested('d1');
    const sel = inspector.selectionOf(dirPage, view);
    expect(sel.missing).toBe(false);
    expect(sel.entries.map((item) => item.path)).toEqual([child.path]);

    const html = inspector.singleHTML(pageFor('d1'), child);
    expect(html).toContain('<div class="name">a.md</div>');
    // 外层目录是 ROOT，子行在 Bay 里：位置要写 Bay，而不是面板那个目录。
    expect(html).toContain('<span class="mono">~/Projects/Bay</span>');
    expect(html).not.toContain('<span class="mono">~/Projects</span>');
  });

  it('混选顶层与子行：两条都算进合计', async () => {
    const { view, child } = await selectedNested('d2');
    view.sel = new Set([list.entrySelectKey(view, bay), list.entrySelectKey(view, child)]);
    const sel = inspector.selectionOf(dirPage, view);
    expect(sel.entries.map((item) => item.name)).toEqual(['Bay', 'a.md']);
    const { size } = totalSize(sel.entries, new Map(), none());
    expect(size.files).toBe(1);
    expect(size.bytes).toBe(1234);
  });

  it('折叠父行后不残留：选中还在，但抽屉给降级态而不是外层目录', async () => {
    const { view } = await selectedNested('d3');
    view.expanded = undefined;
    const sel = inspector.selectionOf(dirPage, view);
    expect(sel.entries).toEqual([]);
    expect(sel.missing).toBe(true);
  });

  it('搜索态不变：行身份是完整路径', () => {
    const hit = node('a.md', '/Users/test/别处/a.md');
    const view = newView('d4', [notes]);
    view.search = { query: 'a', running: false, expanded: false, results: [hit], skipped: [], skippedCount: 0, req: '1' };
    view.sel = new Set([hit.path]);
    const sel = inspector.selectionOf(dirPage, view);
    expect(sel.entries.map((item) => item.path)).toEqual([hit.path]);
    expect(sel.missing).toBe(false);
  });

  it('分栏态不变：选中按名字认，仍取得到那一条', () => {
    const view = newView('d5', [bay, notes]);
    view.sel = new Set(['notes.md']);
    const sel = inspector.selectionOf({ ...dirPage, mode: 'columns' } as Page, view);
    expect(sel.entries.map((item) => item.name)).toEqual(['notes.md']);
    expect(sel.missing).toBe(false);
  });
});
