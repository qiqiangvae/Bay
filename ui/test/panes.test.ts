import { beforeAll, describe, expect, it, vi } from 'vitest';

// panes.ts 的模块层只有引用；给一个最小 DOM，面板元素查不到时写 CSS 变量是空操作。
const dataset: Record<string, string> = {};
// 一块面板要的四个元素：能查到就真写 innerHTML，断言才有东西可看。
const rowsEl = { innerHTML: '', className: '', style: {} as Record<string, string>, clientHeight: 600, scrollTop: 0 };
// 列宽与 --cols 都写在这块面板元素的 style 上：记下来断言到底写了什么。
const cssVars: Record<string, string> = {};
const listEl = {
  scrollTop: 0,
  clientHeight: 600,
  style: { setProperty: (name: string, value: string) => { cssVars[name] = value; } } as Record<string, unknown>,
};

// 列目录的请求号：`toggleExpand` 真去拉子目录时才会有人问，用例据此把到货推进来。
let lastListing = '';
const invoke = async (cmd: string, args?: { requestId?: string }) => {
  if (cmd === 'list_dir' && args?.requestId) lastListing = args.requestId;
  return undefined;
};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke },
});
vi.stubGlobal('document', {
  documentElement: { dataset, style: { setProperty() {} } },
  // 面板里的两个元素：`.rows` 是行容器，其余（`.list[data-list=…]`）是滚动容器。
  querySelector: (sel: string) => (sel.endsWith(' .rows') ? rowsEl : listEl),
  querySelectorAll: () => [],
  addEventListener() {},
});

let panes: typeof import('../src/panes');
let state: typeof import('../src/state');
let makeWorkspace: typeof import('../src/workspace').makeWorkspace;

beforeAll(async () => {
  panes = await import('../src/panes');
  state = await import('../src/state');
  ({ makeWorkspace } = await import('../src/workspace'));
});

describe('表头列宽', () => {
  it('拖一块面板只改那一块，其余面板还是默认值', () => {
    const def = { mtime: 118, ctime: 118, size: 76, kind: 96, ext: 64 };
    expect(panes.paneColWidthsOf('p1')).toEqual(def);
    panes.setPaneColWidth('p1', 'mtime', 150);
    expect(panes.paneColWidthsOf('p1')).toEqual({ ...def, mtime: 150 });
    expect(panes.paneColWidthsOf('p2')).toEqual(def);
    // 拖动只写这块面板自己的变量，以及按列项拼出来的 --cols（默认只开三列）。
    expect(cssVars['--c-mtime']).toBe('150px');
    expect(cssVars['--cols']).toBe('minmax(170px, 1fr) var(--c-mtime) var(--c-size) var(--c-kind)');
    expect(cssVars['--c-loc']).toBe('170px');
  });
});

describe('过滤框', () => {
  it('没词只留 icon 的收起态，有词转强调色并挂提示词', () => {
    for (const empty of ['', '   ']) {
      const html = panes.filterBoxHTML('p1', empty);
      expect(html).toContain('class="fbox"');
      expect(html).toContain('title="过滤 /"');
    }
    const on = panes.filterBoxHTML('p1', 'ts');
    expect(on).toContain('class="fbox on"');
    expect(on).toContain('title="过滤：ts"');
    expect(on).toContain('value="ts"');
    // 展开是点击/焦点加的临时态，渲染出来的永远是收起态
    expect(on).not.toContain('fbox on open');
    // 词里带引号也不能把属性撑破
    expect(panes.filterBoxHTML('p1', 'a"b')).toContain('value="a&quot;b"');
  });
});

describe('进行中的落点', () => {
  const zip = '/Users/test/报表.zip';
  const entry = {
    name: '报表.zip',
    path: zip,
    kind: 'file' as const,
    size: 12,
    mtimeMs: 0,
    bornMs: 0,
    ext: 'zip',
    isHidden: false,
    isBundle: false,
    symlinkTarget: null,
    targetIsDir: false,
    readonly: false,
  };

  it('记下落点之后那一行立刻画成进行中，清掉就复原', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test']);
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    const pageId = workspace.pages[0].id;
    workspace.pages[0].path = '/Users/test';
    const view = state.viewOf(pageId);
    view.entries = [entry];

    panes.markBusy(zip, '压缩中');
    expect(rowsEl.innerHTML).toContain(' busy');
    expect(rowsEl.innerHTML).toContain('压缩中');
    // 图标换成转圈，大小列不再写旧尺寸
    expect(rowsEl.innerHTML).toContain('class="spin"');

    panes.markBusy(zip, null);
    expect(rowsEl.innerHTML).not.toContain('busy');
    expect(rowsEl.innerHTML).toContain('12 字节');
  });
});

describe('就地展开的拉取', () => {
  const path = '/Users/test/Bay';
  // 子目录里那一条：到货时推进来的就是它。
  const kids = () => ({
    name: 'main.ts',
    path: `${path}/main.ts`,
    kind: 'file' as const,
    size: 0,
    mtimeMs: 0,
    bornMs: 0,
    isHidden: false,
    isBundle: false,
    symlinkTarget: null,
    targetIsDir: false,
    readonly: false,
  });
  // 根上那一条目录：每回新建，别让外面的列缓存按引用撞上它。
  const parent = () => ({
    name: 'Bay',
    path,
    kind: 'dir' as const,
    size: 0,
    mtimeMs: 0,
    bornMs: 0,
    isHidden: false,
    isBundle: false,
    symlinkTarget: null,
    targetIsDir: false,
    readonly: false,
  });

  it('刚展开那一拍就去拉它这一层：子项还没接进顺序，不能等画出来才拉', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test']);
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    const pageId = workspace.pages[0].id;
    workspace.pages[0].path = '/Users/test';
    const view = state.viewOf(pageId);
    view.entries = [parent()];
    view.expanded = new Set([path]);
    state.invalidateColumns(path);

    panes.paintRows(pageId);
    expect(state.columnListing(path)?.loading).toBe(true);
  });

  it('点箭头 → 子目录到货 → 行真的画出来（不用再点第二次）', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test']);
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    const pageId = workspace.pages[0].id;
    workspace.pages[0].path = '/Users/test';
    workspace.pages[0].mode = 'list';
    const view = state.viewOf(pageId);
    view.entries = [parent()];
    view.loaded = true;
    state.invalidateColumns(path);
    // main.ts 里 columnsChanged 就是这么接的：列表页有展开就重画。
    state.hooks.columnsChanged = () => panes.paintRows(pageId);

    state.toggleExpand(pageId, path);
    panes.paintRows(pageId);
    // 这一下子目录还在拉，行上只有父目录。
    expect(rowsEl.innerHTML).not.toContain('main.ts');

    state.applyColumnChunk(lastListing, [kids()]);
    state.applyColumnEnd(lastListing);
    // 到货后的那次重画必须把子行接上来。
    expect(rowsEl.innerHTML).toContain('main.ts');
  });

  it('读失败的那一层不算读过：再展开一次会重新拉', async () => {
    const bad = '/Users/test/Bad';
    state.invalidateColumns(bad);
    state.ensureColumnListing(bad);
    await Promise.resolve();
    expect(state.columnListing(bad)?.loading).toBe(true);
    // 失败收尾：记在缓存里，但下一次展开得再试一次。
    expect(state.applyColumnEnd(lastListing, { code: 'permissionDenied', message: '拒绝访问' })).toBe(true);
    expect(state.liveColumnListing(bad)).toBeUndefined();

    // 上一次读失败：再点一次展开得真的再发一次请求，不是拿着 error 缓存直接返回。
    state.ensureColumnListing(bad, true);
    await Promise.resolve();
    expect(state.columnListing(bad)?.loading).toBe(true);
    expect(state.columnListing(bad)?.error).toBeUndefined();
  });

  it('拉完了就是空了：拉完就认，再展开不必重拉', async () => {
    const empty = '/Users/test/Empty';
    state.invalidateColumns(empty);
    state.ensureColumnListing(empty);
    await Promise.resolve();
    expect(state.applyColumnEnd(lastListing)).toBe(true);
    expect(state.liveColumnListing(empty)?.entries).toEqual([]);
  });
});
