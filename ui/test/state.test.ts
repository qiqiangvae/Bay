import { beforeAll, describe, expect, it, vi } from 'vitest';
import { paneIds } from '../src/layout';
import { ipc } from '../src/ipc';
import { duplicateWorkspace, makeWorkspace, openDoc, openSessions } from '../src/workspace';
import type { Page } from '../src/types';

// state.ts 经 ipc 触达 @tauri-apps/api、经主题触达 window/document；在导入前垫好最小 DOM。
const dataset: Record<string, string> = {};
const attrs = new Set<string>();
const toggleAttribute = vi.fn((name: string, on?: boolean) => {
  if (on) attrs.add(name);
  else attrs.delete(name);
});
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  // 主题会换窗口材质（@tauri-apps/api 的 setEffects），给它一个最小的宿主
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', {
  documentElement: { dataset, toggleAttribute, hasAttribute: (name: string) => attrs.has(name) },
  querySelectorAll: () => [],
});

let state: typeof import('../src/state');

beforeAll(async () => {
  state = await import('../src/state');
  state.store.home = '/Users/test';
});

/** 老版 state.json 一份装三样：测试也按那个形态喂，与启动时的迁移路径一致。 */
function restore(raw: Record<string, unknown>): boolean {
  state.restorePrefs(raw);
  state.restoreVisited(raw);
  return state.restoreWorkspaces(raw);
}

const pages = [
  { id: 'p1', kind: 'dir', path: '~/Desktop', pinned: true, hist: ['~/Desktop'], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 } },
  { id: 'p2', kind: 'dir', path: '~/Downloads', pinned: false, hist: ['~/Downloads'], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 } },
  { id: 'p3', kind: 'settings', pinned: false },
];

describe('减少透明度', () => {
  it('系统开着就挂标记，关掉就撤掉', async () => {
    const spy = vi.spyOn(ipc, 'reduceTransparency').mockResolvedValue(true);
    await state.syncReduceTransparency();
    expect(toggleAttribute).toHaveBeenCalledWith('data-reduce-transparency', true);
    spy.mockResolvedValue(false);
    await state.syncReduceTransparency();
    expect(toggleAttribute).toHaveBeenCalledWith('data-reduce-transparency', false);
    spy.mockRestore();
  });
});

describe('state.json', () => {
  it('wraps a legacy single layout into one panel area', () => {
    const ok = restore({
      version: 1,
      activeWorkspaceId: 'ws_old',
      workspaces: [
        {
          id: 'ws_old',
          name: '旧的',
          color: 'blue',
          focused: 'p2',
          prevFocus: 'p1',
          layout: { type: 'split', dir: 'row', ratio: 0.5, a: { type: 'pane', page: 'p1' }, b: { type: 'pane', page: 'p2' } },
          pages,
        },
      ],
    });
    expect(ok).toBe(true);
    const w = state.store.workspaces[0];
    expect(w.groups).toHaveLength(1);
    expect(w.activeGroup).toBe(0);
    expect(paneIds(w.groups[0].node)).toEqual(['p1', 'p2']);
    expect(w.focused).toBe('p2');
    // 设置页没有面板（旧数据里它也未显示）：临时页没有面板可待，读回时丢弃。
    expect(w.pages.some((p) => p.id === 'p3')).toBe(false);
  });

  it('reads groups + activeGroup and clamps a bad activeGroup', () => {
    const ok = restore({
      version: 1,
      workspaces: [
        {
          id: 'ws_new',
          name: '新的',
          color: 'purple',
          activeGroup: 9,
          focused: 'p1',
          prevFocus: 'p1',
          groups: [{ type: 'pane', page: 'p1' }, { type: 'split', dir: 'col', ratio: 0.5, a: { type: 'pane', page: 'p2' }, b: { type: 'pane', page: 'p3' } }],
          pages: [{ ...pages[0], kind: 'dir' }, { ...pages[1], pinned: true }, { ...pages[2], kind: 'dir', path: '~/Movies', hist: ['~/Movies'] }],
        },
      ],
    });
    expect(ok).toBe(true);
    const w = state.store.workspaces[0];
    expect(w.groups).toHaveLength(2);
    expect(w.activeGroup).toBe(1);
    expect(paneIds(w.groups[1].node)).toEqual(['p2', 'p3']);
    expect(w.focused).toBe('p2');
  });

  it('默认标签的来源随 state.json 往返，旧版「位置」总开关关掉时迁移成全关', () => {
    const ok = restore({
      version: 1,
      showLocations: false,
      workspaces: [
        {
          id: 'ws_places',
          name: '标签',
          color: 'blue',
          focused: 'p1',
          prevFocus: 'p1',
          groups: [{ type: 'pane', page: 'p1' }],
          pages: [{ ...pages[0], origin: 'place', pinName: '主目录' }],
        },
      ],
    });
    expect(ok).toBe(true);
    expect(state.store.locCloud).toBe(false);
    expect(state.store.locHome).toBe(false);
    const page = state.store.workspaces[0].pages[0];
    expect(page.origin).toBe('place');
    expect(page.pinName).toBe('主目录');
    const saved = state.serializeWorkspaces() as { workspaces: { pages: Record<string, unknown>[] }[] };
    expect(saved.workspaces[0].pages[0].origin).toBe('place');
  });

  it('默认固定标签按开关同步到每个工作区，关掉卷时卷标签一起消失', () => {
    state.store.home = '/Users/test';
    state.store.places = [
      { key: 'cloud', name: 'iCloud 云盘', path: '/Users/test/Cloud' },
      { key: 'home', name: 'test', path: '/Users/test' },
      { key: 'apps', name: '应用程序', path: '/Applications' },
      { key: 'network', name: '网络', path: '/Network' },
      { key: 'trash', name: '废纸篓', path: '/Users/test/.Trash' },
    ];
    state.store.volumes = [{ name: 'Macintosh HD', path: '/', available: 1, total: 2 }];
    for (const flag of state.PLACE_FLAGS) state.store[flag] = true;
    const workspace = makeWorkspace('同步', 'blue', ['/Users/test']);
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;

    expect(state.syncPlaceTabs()).toBe(true);
    // 工作区已有的固定标签留在原位（主目录认领成默认标签），缺的默认标签接在它后面。
    expect(workspace.pages.filter((page) => page.pinned).map((page) => page.pinPath)).toEqual([
      '/Users/test',
      '/Users/test/Cloud',
      '/Applications',
      '/Network',
      '/',
      '/Users/test/.Trash',
    ]);

    state.store.locVolumes = false;
    expect(state.syncPlaceTabs()).toBe(true);
    expect(workspace.pages.some((page) => page.pinPath === '/')).toBe(false);
  });

  it('persists groups + activeGroup instead of the old layout field', () => {
    restore({
      version: 1,
      workspaces: [{ id: 'ws_save', name: '存盘', color: 'blue', activeGroup: 0, focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0], pages[1]] }],
    });
    const saved = state.serializeWorkspaces() as Record<string, unknown>;
    const workspace = (saved.workspaces as Record<string, unknown>[])[0];
    expect(workspace.groups).toEqual([{ id: expect.any(String), color: 'blue', node: { type: 'pane', page: 'p1' } }]);
    expect(workspace.activeGroup).toBe(0);
    expect('layout' in workspace).toBe(false);
    expect(saved.version).toBe(1);
  });

  it('关闭的固定标签的组归属跟着 state.json 往返，只剩关闭行的组保留', () => {
    const ok = restore({
      version: 1,
      workspaces: [
        {
          id: 'ws_closed',
          name: '关闭',
          color: 'blue',
          activeGroup: 1,
          focused: 'p2',
          prevFocus: 'p2',
          groups: [
            { id: 'g_closed', color: 'blue', node: null },
            { id: 'g_open', color: 'purple', node: { type: 'pane', page: 'p2' } },
          ],
          pages: [{ ...pages[0], pinPath: '~/Desktop', closedGroup: 'g_closed' }, pages[1]],
        },
      ],
    });
    expect(ok).toBe(true);
    const workspace = state.store.workspaces[0];
    expect(workspace.groups.map((group) => group.id)).toEqual(['g_closed', 'g_open']);
    expect(workspace.groups[0].node).toBeNull();
    expect(workspace.pages.find((page) => page.id === 'p1')?.closedGroup).toBe('g_closed');

    const saved = state.serializeWorkspaces() as Record<string, unknown>;
    const savedWs = (saved.workspaces as Record<string, unknown>[])[0] as Record<string, unknown>;
    expect((savedWs.groups as Record<string, unknown>[])[0]).toEqual({ id: 'g_closed', color: 'blue', node: null });
    const savedPages = savedWs.pages as Record<string, unknown>[];
    expect(savedPages.find((page) => page.id === 'p1')?.closedGroup).toBe('g_closed');
  });

  it('reads the dragged sidebar width and clamps out-of-range values', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_size', name: '尺寸', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(restore({ ...base, sidebarWidth: 900, colWidths: { date: 10, size: 999, kind: 'x' } })).toBe(true);
    expect(state.store.sidebarWidth).toBe(420);
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.sidebarWidth).toBe(420);
    // 列宽只属于面板、不写盘：旧文件里留着也不读回、不再写出去。
    expect('colWidths' in saved).toBe(false);
  });

  // 这条只防「帮助与序列化字段脱节」，不是运行行为护栏：真加列宽持久化时，
  // 改帮助与 GLOSSARY 是先行条件，所以让它在这里拦住。
  it('表头列宽不进布局：帮助说它只活这一趟运行', () => {
    expect(
      restore({
        version: 1,
        workspaces: [{ id: 'ws_cols', name: '列宽', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
      }),
    ).toBe(true);
    const saved = state.serializeWorkspaces() as { workspaces: { pages: Record<string, unknown>[] }[] };
    const page = saved.workspaces[0].pages.find((one) => one.id === 'p1') ?? {};
    expect(page.id, '序列化里没有那块目录页，这条断言会白过').toBe('p1');
    expect(Object.keys(page).filter((key) => /width|col/i.test(key)), '列宽已持久化，请同步改帮助与 GLOSSARY').toEqual([]);
  });

  it('双击直接编辑：非法类型族丢弃，通配统一成 \\n', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_edit', name: '编辑', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(restore({ ...base, doubleClickEdit: ['md', 'bogus', 3], doubleClickPatterns: '*.draft\r\nnotes-*\r' })).toBe(true);
    expect(state.store.doubleClickEdit).toEqual(['md']);
    expect(state.store.doubleClickPatterns).toBe('*.draft\nnotes-*\n');
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.doubleClickEdit).toEqual(['md']);
    expect(saved.doubleClickPatterns).toBe('*.draft\nnotes-*\n');

    // 没写这两个字段：类型族空数组、通配空串，双击照旧交给系统。
    expect(restore(base)).toBe(true);
    expect(state.store.doubleClickEdit).toEqual([]);
    expect(state.store.doubleClickPatterns).toBe('');
  });

  it('打开编辑页时撑满面板区：读写与老存档兜底', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_max', name: '撑满', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(restore({ ...base, editorMaximize: true })).toBe(true);
    expect(state.store.editorMaximize).toBe(true);
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.editorMaximize).toBe(true);

    // 老存档没有这个字段：按「关」，保持并排打开的老习惯。
    expect(restore(base)).toBe(true);
    expect(state.store.editorMaximize).toBe(false);
  });

  it('新建面板区：模式与自定义路径读写、非法值兜底', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_ng', name: '新建', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(restore({ ...base, newGroupMode: 'path', newGroupPath: '~/Projects/Aurora' })).toBe(true);
    expect(state.store.newGroupMode).toBe('path');
    expect(state.store.newGroupPath).toBe('/Users/test/Projects/Aurora');
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.newGroupMode).toBe('path');
    expect(saved.newGroupPath).toBe('~/Projects/Aurora');

    // 缺字段 / 非法值：模式回「从当前路径」，不是绝对路径的自定义路径丢掉。
    expect(restore({ ...base, newGroupMode: 'bogus', newGroupPath: 'relative/path' })).toBe(true);
    expect(state.store.newGroupMode).toBe('current');
    expect(state.store.newGroupPath).toBe('');
  });

  it('欢迎页按壳页读回', () => {
    const ok = restore({
      version: 1,
      workspaces: [{ id: 'ws_w', name: '欢迎', color: 'blue', focused: 'w1', prevFocus: 'w1', groups: [{ type: 'pane', page: 'w1' }], pages: [{ id: 'w1', kind: 'welcome', pinned: false }] }],
    });
    expect(ok).toBe(true);
    expect(state.store.workspaces[0].pages[0].kind).toBe('welcome');
    const saved = state.serializeWorkspaces() as { workspaces: { pages: Record<string, unknown>[] }[] };
    expect(saved.workspaces[0].pages[0]).toMatchObject({ id: 'w1', kind: 'welcome' });
  });

  it('便签页读回类型与形态，非法类型回 Markdown', () => {
    const ok = restore({
      version: 1,
      workspaces: [{ id: 'ws_s', name: '便签', color: 'blue', focused: 's1', prevFocus: 's1', groups: [{ type: 'pane', page: 's1' }], pages: [{ id: 's1', kind: 'scratch', scratchType: 'json', editorMode: 'preview' }] }],
    });
    expect(ok).toBe(true);
    const page = state.store.workspaces[0].pages[0];
    expect(page).toMatchObject({ kind: 'scratch', scratchType: 'json', editorMode: 'preview' });
    const saved = state.serializeWorkspaces() as { workspaces: { pages: Record<string, unknown>[] }[] };
    expect(saved.workspaces[0].pages[0]).toMatchObject({ id: 's1', kind: 'scratch', scratchType: 'json', editorMode: 'preview' });

    restore({
      version: 1,
      workspaces: [{ id: 'ws_s2', name: '便签', color: 'blue', focused: 's2', prevFocus: 's2', groups: [{ type: 'pane', page: 's2' }], pages: [{ id: 's2', kind: 'scratch', scratchType: 'brainfuck' }] }],
    });
    expect(state.store.workspaces[0].pages[0]).toMatchObject({ kind: 'scratch', scratchType: 'md', editorMode: 'edit' });
  });

  it('换目录前先撤掉上一次还没跑完的列目录请求', () => {
    restore({
      version: 1,
      workspaces: [{ id: 'ws_load', name: '列目录', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    });
    state.viewOf('p1').pendingReq = 41;

    const cancel = vi.spyOn(ipc, 'cancelListing').mockResolvedValue(undefined);
    const list = vi.spyOn(ipc, 'listDir').mockResolvedValue(undefined);
    try {
      state.loadPage('p1');
      expect(cancel).toHaveBeenCalledWith('41');
      expect(list).toHaveBeenCalled();
    } finally {
      cancel.mockRestore();
      list.mockRestore();
    }
  });

  it('refuses an unknown version so the caller can back it up first', () => {
    expect(restore({ version: 2, workspaces: [] })).toBe(false);
  });

  it('keeps settings when every workspace fails to validate', () => {
    // 布局整个坏掉时只降级工作区：主题与侧栏宽度是用户偏好，不能跟着回默认。
    const ok = restore({
      version: 1,
      theme: 'dark',
      sidebarWidth: 300,
      listDensity: 'comfy',
      workspaces: [{ id: 'ws_bad', name: '坏', color: 'blue', pages: [], groups: [] }],
    });
    expect(ok).toBe(false);
    expect(state.store.theme).toBe('dark');
    expect(state.store.sidebarWidth).toBe(300);
    expect(state.store.listDensity).toBe('comfy');
  });

  it('列项：顺序去重补齐、关掉的是子集，跟着偏好一起存盘', () => {
    restore({ version: 1, listColumnOrder: ['size', 'size', 'kind', 'nope'], listColumnHidden: ['ext', 'ext', 'nope'], workspaces: [] });
    // 认得的去重、缺的按默认顺序补到末尾——手改 state.json 少写一列也不能让列表少一格。
    expect(state.store.listColumnOrder).toEqual(['size', 'kind', 'mtime', 'ctime', 'ext']);
    expect(state.store.listColumnHidden).toEqual(['ext']);
    expect(state.serializeState()).toMatchObject({
      listColumnOrder: ['size', 'kind', 'mtime', 'ctime', 'ext'],
      listColumnHidden: ['ext'],
    });
  });

  it('列项字段缺失时按默认：修改日期 / 大小 / 种类开着', () => {
    restore({ version: 1, workspaces: [] });
    expect(state.store.listColumnOrder).toEqual(['mtime', 'ctime', 'size', 'kind', 'ext']);
    expect(state.store.listColumnHidden).toEqual(['ctime', 'ext']);
  });

  it('创建日期与扩展名也能当默认排序读回来', () => {
    restore({ version: 1, defaultSort: 'ext', workspaces: [] });
    expect(state.store.defaultSort).toBe('ext');
  });

  it('工具栏与状态栏的收放状态跟着设置一起读写', () => {
    // 字段缺失＝没藏过（默认显示两栏）。
    restore({ version: 1, workspaces: [] });
    expect(state.store.hideChrome).toBe(false);
    restore({ version: 1, hideChrome: true, workspaces: [] });
    expect(state.store.hideChrome).toBe(true);
    expect(state.serializeState()).toMatchObject({ hideChrome: true });
  });

  it('keeps 明暗 in theme and stores the theme preset separately', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_skin', name: '主题', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(restore(base)).toBe(true);
    expect(state.store.theme).toBe('system');
    expect(state.store.skin).toBe('native');
    expect(state.store.glass).toBe('regular');

    expect(restore({ ...base, theme: 'dark', skin: 'glass', glass: 'clear' })).toBe(true);
    expect(state.store.theme).toBe('dark');
    expect(state.store.skin).toBe('glass');
    expect(state.store.glass).toBe('clear');
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.skin).toBe('glass');
    expect(saved.glass).toBe('clear');

    // 未知值回落默认主题与默认档位，不连带重置明暗
    expect(restore({ ...base, theme: 'dark', skin: 'nope', glass: 'nope' })).toBe(true);
    expect(state.store.theme).toBe('dark');
    expect(state.store.skin).toBe('native');
    expect(state.store.glass).toBe('regular');
  });

  it('stores the chosen terminal and editor as bundle ids', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_apps', name: '应用', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(restore(base)).toBe(true);
    // 没选过：空串表示自动取第一个可用项。
    expect(state.store.terminalApp).toBe('');
    expect(state.store.editorApp).toBe('');

    expect(restore({ ...base, terminalApp: 'com.googlecode.iterm2', editorApp: 'dev.zed.Zed' })).toBe(true);
    expect(state.store.terminalApp).toBe('com.googlecode.iterm2');
    expect(state.store.editorApp).toBe('dev.zed.Zed');
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.terminalApp).toBe('com.googlecode.iterm2');
    expect(saved.editorApp).toBe('dev.zed.Zed');

    // 坏值回空串，交给回退逻辑，不把整份状态判为损坏。
    expect(restore({ ...base, terminalApp: 42 })).toBe(true);
    expect(state.store.terminalApp).toBe('');
  });

  it('falls back to the default sidebar width when the field is missing', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_size', name: '尺寸', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(restore(base)).toBe(true);
    expect(state.store.sidebarWidth).toBe(246);
  });

  it('默认搜索时跳过噪音目录，并跟着 state.json 存回', () => {
    const base = {
      version: 1,
      workspaces: [
        { id: 'ws_search', name: '搜索', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] },
      ],
    };
    // 老文件没有这个字段：按开处理，规则用默认那 7 项。
    expect(restore(base)).toBe(true);
    expect(state.store.skipSearchNoise).toBe(true);
    expect(state.store.searchIgnore).toBe(state.DEFAULT_SEARCH_IGNORE);
    // 老文件开关关着、又没有规则：迁移成空规则（不过滤）。
    expect(restore({ ...base, skipSearchNoise: false })).toBe(true);
    expect(state.store.skipSearchNoise).toBe(false);
    expect(state.store.searchIgnore).toBe('');
    expect((state.serializeState() as Record<string, unknown>).skipSearchNoise).toBe(false);
    // 有规则就用规则：换行统一成 \n，原样写回。
    expect(restore({ ...base, searchIgnore: '*.log\r\nBUILD/' })).toBe(true);
    expect(state.store.searchIgnore).toBe('*.log\nBUILD/');
    expect((state.serializeState() as Record<string, unknown>).searchIgnore).toBe('*.log\nBUILD/');
  });

  it('始终显示的隐藏项名单跟着 state.json 存回', () => {
    const base = {
      version: 1,
      workspaces: [
        { id: 'ws_always', name: '隐藏项', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] },
      ],
    };
    // 老文件没有这个字段：空串＝没有例外。
    expect(restore(base)).toBe(true);
    expect(state.store.alwaysShowHidden).toBe('');
    // 有名单就用名单：换行统一成 \n，原样写回。
    expect(restore({ ...base, alwaysShowHidden: '.env*\r\n.SSH' })).toBe(true);
    expect(state.store.alwaysShowHidden).toBe('.env*\n.SSH');
    expect((state.serializeState() as Record<string, unknown>).alwaysShowHidden).toBe('.env*\n.SSH');
  });

  it('reads the icon palette, falling back to the default', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_palette', name: '配色', color: 'blue', focused: 'p1', prevFocus: 'p1', pages: [pages[0]] }],
    };
    expect(restore({ ...base, iconPalette: 'graphite' })).toBe(true);
    expect(state.store.iconPalette).toBe('graphite');
    expect((state.serializeState() as Record<string, unknown>).iconPalette).toBe('graphite');
    // 没写这个字段、旧版本的五档配色、或者写了不认识的值，都回到默认的「新的」
    expect(restore({ ...base })).toBe(true);
    expect(state.store.iconPalette).toBe('new');
    expect(restore({ ...base, iconPalette: 'peach' })).toBe(true);
    expect(state.store.iconPalette).toBe('new');
    expect(restore({ ...base, iconPalette: 'nope' })).toBe(true);
    expect(state.store.iconPalette).toBe('new');
  });
});


describe('暂存区', () => {
  it('加：同路径只留一条，顺序按添加先后', () => {
    const first = state.stageAdd([], [
      { path: '/a', dir: false },
      { path: '/b', dir: true },
    ]);
    expect(first.list).toEqual([
      { path: '/a', dir: false },
      { path: '/b', dir: true },
    ]);
    const again = state.stageAdd(first.list, [
      { path: '/a', dir: false },
      { path: '/c', dir: false },
    ]);
    expect(again.list.map((item) => item.path)).toEqual(['/a', '/b', '/c']);
    expect(again.added).toEqual([{ path: '/c', dir: false }]);
    // 一条都没进去就返回原数组：调用方据此知道不用重画。
    expect(state.stageAdd(first.list, [{ path: '/a', dir: false }]).list).toBe(first.list);
  });

  it('删：不存在的忽略；空清单原样返回', () => {
    const list = [
      { path: '/a', dir: false },
      { path: '/b', dir: true },
    ];
    expect(state.stageRemove(list, ['/b', '/zzz'])).toEqual([{ path: '/a', dir: false }]);
    expect(state.stageRemove(list, [])).toBe(list);
    expect(state.stageRemove(list, ['/a', '/b'])).toEqual([]);
  });
});

describe('固定标签的持久化', () => {
  it('keeps fixed path and name, and drops them on temp pages', () => {
    const ok = restore({
      version: 1,
      workspaces: [
        {
          id: 'ws_pin',
          name: '固定',
          color: 'blue',
          focused: 'p1',
          prevFocus: 'p1',
          groups: [
            {
              color: 'blue',
              node: { type: 'split', dir: 'row', ratio: 0.5, a: { type: 'pane', page: 'p1' }, b: { type: 'pane', page: 'p2' } },
            },
          ],
          pages: [
            { ...pages[0], pinPath: '~/Desktop', pinName: '桌面' },
            { ...pages[1] },
          ],
        },
      ],
    });
    expect(ok).toBe(true);
    const w = state.store.workspaces[0];
    expect(w.groups[0].color).toBe('blue');
    expect(w.pages.find((p) => p.id === 'p1')?.pinPath).toBe('/Users/test/Desktop');
    expect(w.pages.find((p) => p.id === 'p1')?.pinName).toBe('桌面');
    expect(w.pages.find((p) => p.id === 'p2')?.pinPath).toBe('');
    const saved = state.serializeWorkspaces() as Record<string, unknown>;
    const savedWorkspace = (saved.workspaces as Record<string, unknown>[])[0];
    const savedPages = savedWorkspace.pages as Record<string, unknown>[];
    expect(savedPages.find((p) => p.id === 'p1')?.pinPath).toBe('~/Desktop');
    expect(savedPages.find((p) => p.id === 'p1')?.pinName).toBe('桌面');
    expect(savedPages.find((p) => p.id === 'p2')?.pinPath).toBeUndefined();
  });

  it('falls back to the current path for old fixed tags', () => {
    const ok = restore({
      version: 1,
      workspaces: [
        {
          id: 'ws_old_pin',
          name: '旧固定',
          color: 'blue',
          focused: 'p1',
          prevFocus: 'p1',
          groups: [{ type: 'pane', page: 'p1' }],
          pages: [{ ...pages[0] }],
        },
      ],
    });
    expect(ok).toBe(true);
    const w = state.store.workspaces[0];
    expect(w.groups[0].color).toBe('blue');
    expect(w.pages[0].pinPath).toBe('/Users/test/Desktop');
    expect(w.pages[0].pinName).toBeUndefined();
  });

  it('reads and saves the abbreviation style, falling back to fold', () => {
    const base = {
      version: 1,
      workspaces: [
        {
          id: 'ws_style',
          name: '缩写',
          color: 'blue',
          focused: 'p1',
          prevFocus: 'p1',
          groups: [{ type: 'pane', page: 'p1' }],
          pages: [{ ...pages[0] }],
        },
      ],
    };
    expect(restore(base)).toBe(true);
    expect(state.store.pinPathStyle).toBe('fold');
    expect(restore({ ...base, pinPathStyle: 'initial' })).toBe(true);
    expect(state.store.pinPathStyle).toBe('initial');
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.pinPathStyle).toBe('initial');
    expect(restore({ ...base, pinPathStyle: 'nope' })).toBe(true);
    expect(state.store.pinPathStyle).toBe('fold');
    // 缺字段＝关；写 true 才算开。
    expect(state.store.pinHideDriftName).toBe(false);
    expect(restore({ ...base, pinHideDriftName: true })).toBe(true);
    expect(state.store.pinHideDriftName).toBe(true);
    expect((state.serializeState() as Record<string, unknown>).pinHideDriftName).toBe(true);
  });

  it('旧版存下的字重并到新档位', () => {
    const base = {
      version: 1,
      activeWorkspaceId: 'ws_old',
      workspaces: [{ id: 'ws_old', name: '旧的', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ id: 'g6', color: 'blue', node: { type: 'pane', page: 'p1' } }], activeGroup: 0, pages }],
    };
    // 旧 regular 是 500、正好是当时的默认值，等于谁都没调过：并到 fine(400)。
    expect(restore({ ...base, listFontWeight: 'regular' })).toBe(true);
    expect(state.store.listFontWeight).toBe('fine');
    expect(state.listFontWeight()).toBe(400);
    // 明确选过加粗的保住 600。
    expect(restore({ ...base, listFontWeight: 'bold' })).toBe(true);
    expect(state.listFontWeight()).toBe(600);
    // 旧 fine 本来就是 400，原样留在 fine。
    expect(restore({ ...base, listFontWeight: 'fine' })).toBe(true);
    expect(state.listFontWeight()).toBe(400);
  });

  it('restores list appearance with defaults and clamps', () => {
    const base = {
      version: 1,
      activeWorkspaceId: 'ws_old',
      workspaces: [{ id: 'ws_old', name: '旧的', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ id: 'g6', color: 'blue', node: { type: 'pane', page: 'p1' } }], activeGroup: 0, pages }],
    };
    expect(restore(base)).toBe(true);
    expect(state.store.listDensity).toBe('normal');
    expect(state.store.listTextSize).toBe('normal');
    expect(state.store.listFontWeight).toBe('fine');
    expect(state.store.fontFamily).toBe('');
    expect(state.rowHeight()).toBe(28);
    expect(state.listFontSize()).toBe(12.5);
    // 常规就是系统正文的 Regular（常规 400 / 中等 500 / 加粗 600）。
    expect(state.listFontWeight()).toBe(400);

    expect(restore({ ...base, listDensity: 'comfy', listTextSize: 'nope', listFontWeight: 'bold', fontFamily: ' "Songti SC" ' })).toBe(true);
    expect(state.store.listDensity).toBe('comfy');
    expect(state.store.listTextSize).toBe('normal');
    expect(state.store.listFontWeight).toBe('bold');
    expect(state.store.fontFamily).toBe('Songti SC');
    expect(state.rowHeight()).toBe(34);
    expect(state.listFontWeight()).toBe(600);
    expect(state.serializeState()).toMatchObject({
      listDensity: 'comfy',
      listTextSize: 'normal',
      listFontWeight: 'bold',
      fontFamily: 'Songti SC',
    });
    expect(restore({ ...base, listFontWeight: 'nope' })).toBe(true);
    expect(state.store.listFontWeight).toBe('fine');
    expect(state.listFontWeight()).toBe(400);
  });

  it('builds the list font stack with the system stack as fallback', () => {
    state.store.fontFamily = '';
    expect(state.listFontStack()).toBe(state.DEFAULT_LIST_FONT);
    state.store.fontFamily = 'Menlo';
    expect(state.listFontStack().startsWith('"Menlo", -apple-system')).toBe(true);
    // 能破坏 CSS 的引号 / 反斜杠 / 控制字符不进 family
    expect(state.cleanFontFamily(' "A\\B"\nC ')).toBe('ABC');
    state.store.fontFamily = 'Arial';
    state.store.fontFamily = state.cleanFontFamily(state.store.fontFamily);
    state.store.fontFamily = '';
  });
});

describe('非目录页读回', () => {
  it('Agent 页与结果页保留种类，不补路径与历史', () => {
    const ok = restore({
      version: 1,
      activeWorkspaceId: 'ws_a',
      workspaces: [
        {
          id: 'ws_a',
          name: 'A',
          color: 'blue',
          focused: 'a1',
          prevFocus: 'a1',
          activeGroup: 0,
          groups: [
            {
              type: 'split', dir: 'row', ratio: 0.5,
              a: { type: 'pane', page: 'p1' },
              b: { type: 'split', dir: 'col', ratio: 0.5, a: { type: 'pane', page: 'a1' }, b: { type: 'pane', page: 'r1' } },
            },
          ],
          pages: [
            pages[0],
            { id: 'a1', kind: 'agent', pinned: false },
            { id: 'r1', kind: 'translation', pinned: false },
          ],
        },
      ],
    });
    expect(ok).toBe(true);
    const agent = state.ws().pages.find((page) => page.id === 'a1')!;
    const result = state.ws().pages.find((page) => page.id === 'r1')!;
    expect(agent.kind).toBe('agent');
    expect(agent.path).toBe('');
    expect(agent.hist).toEqual([]);
    expect(result.kind).toBe('translation');
    expect(result.path).toBe('');
  });
});

describe('复制工作区的页面读回', () => {
  it('路径为空的旧坏目录页整页丢弃，会话页与文档页照常读回', () => {
    const ok = restore({
      version: 1,
      activeWorkspaceId: 'ws_bad',
      workspaces: [
        {
          id: 'ws_bad',
          name: '副本',
          color: 'blue',
          focused: 'p1',
          prevFocus: 'p1',
          activeGroup: 0,
          groups: [
            { type: 'pane', page: 'p1' },
            { type: 'split', dir: 'row', ratio: 0.5, a: { type: 'pane', page: 's1' }, b: { type: 'pane', page: 'd1' } },
            { type: 'pane', page: 'b1' },
          ],
          pages: [
            pages[0],
            { id: 's1', kind: 'sessions', pinned: false },
            { id: 'd1', kind: 'doc', doc: 'changelog', pinned: false },
            { id: 'b1', kind: 'dir', path: '', pinned: false, hist: [''], idx: 0 },
          ],
        },
      ],
    });
    expect(ok).toBe(true);
    const w = state.ws();
    expect(w.pages.map((p) => p.id)).not.toContain('b1');
    expect(w.pages.some((p) => p.kind === 'dir' && p.path === '')).toBe(false);
    expect(w.pages.find((p) => p.id === 's1')!.kind).toBe('sessions');
    const doc = w.pages.find((p) => p.id === 'd1')!;
    expect(doc.kind).toBe('doc');
    expect(doc.doc).toBe('changelog');
    expect(paneIds(w.groups[1].node)).toEqual(['s1', 'd1']);
  });

  it('复制工作区里的会话页与文档页落盘再读回都还在', () => {
    const source = makeWorkspace('源', 'blue', ['/Users/test/home']);
    openSessions(source);
    openDoc(source, 'changelog');
    const copy = duplicateWorkspace(source);
    state.store.workspaces = [copy];
    state.store.wsIndex = 0;
    expect(restore(state.serializeWorkspaces() as unknown as Record<string, unknown>)).toBe(true);
    const w = state.ws();
    expect(w.pages.some((p) => p.kind === 'sessions')).toBe(true);
    const doc = w.pages.find((p) => p.kind === 'doc')!;
    expect(doc.doc).toBe('changelog');
    expect(w.pages.some((p) => p.kind === 'dir' && p.path === '')).toBe(false);
  });
});

describe('Agent 与翻译设置的读回', () => {
  it('缺字段按默认值，非法值各回默认', () => {
    const ok = restore({
      version: 1,
      workspaces: [{ id: 'ws_x', name: 'X', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    });
    expect(ok).toBe(true);
    expect(state.store.agentCommand).toBe('');
    expect(state.store.translateLang).toBe('zh-Hans');
    expect(state.store.translateQuickLangs).toEqual(['zh-Hans', 'en', 'ja']);
    expect(state.store.translateEnabled).toBe(true);
    expect(state.store.translateRules).toBe('');
    expect(state.store.compareOpenPlace).toBe('group');
  });

  it('常用语言去重留三项、允许清空，启动命令被清洗', () => {
    const ok = restore({
      version: 1,
      agentCommand: '  npx\u0000 -y  agent ',
      translateLang: 'ko',
      translateQuickLangs: ['ko', 'ko', 'nope', 'en'],
      translateEnabled: false,
      translateRules: '  术语按 GLOSSARY 统一\r\n',
      compareOpenPlace: 'ownGroup',
      workspaces: [{ id: 'ws_y', name: 'Y', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    });
    expect(ok).toBe(true);
    expect(state.store.agentCommand).toBe('npx -y agent');
    expect(state.store.translateLang).toBe('ko');
    expect(state.store.translateQuickLangs).toEqual(['ko', 'en']);
    expect(state.store.translateEnabled).toBe(false);
    // 自定义规则统一换行、去首尾空白
    expect(state.store.translateRules).toBe('术语按 GLOSSARY 统一');
    expect(state.store.compareOpenPlace).toBe('ownGroup');

    const empty = restore({
      version: 1,
      translateQuickLangs: [],
      workspaces: [{ id: 'ws_z', name: 'Z', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    });
    expect(empty).toBe(true);
    expect(state.store.translateQuickLangs).toEqual([]);
  });
});

describe('Agent 页的面板绑定', () => {
  const codex = 'npx -y @agentclientprotocol/codex-acp';

  it('agent 随 state.json 往返；空的省略', () => {
    const ok = restore({
      version: 1,
      workspaces: [
        {
          id: 'ws_bind',
          name: 'B',
          color: 'blue',
          focused: 'a1',
          prevFocus: 'a1',
          groups: [{ type: 'split', dir: 'row', ratio: 0.5, a: { type: 'pane', page: 'a1' }, b: { type: 'pane', page: 'a2' } }],
          pages: [pages[0], { id: 'a1', kind: 'agent', pinned: false, agent: codex }, { id: 'a2', kind: 'agent', pinned: false }],
        },
      ],
    });
    expect(ok).toBe(true);
    const bound = state.ws().pages.find((page) => page.id === 'a1')!;
    const loose = state.ws().pages.find((page) => page.id === 'a2')!;
    expect(bound.agent).toBe(codex);
    expect(loose.agent).toBeUndefined();

    const saved = state.serializeWorkspaces() as { workspaces: { pages: Record<string, unknown>[] }[] };
    const savedPages = saved.workspaces[0].pages;
    expect(savedPages.find((page) => page.id === 'a1')?.agent).toBe(codex);
    expect('agent' in (savedPages.find((page) => page.id === 'a2') ?? {})).toBe(false);
  });

  it('pageAgent：绑过用绑的，没绑用设置里的默认值', () => {
    const agentPage = (agent?: string): Page => ({ kind: 'agent', agent, path: '', pinned: false, pinPath: '', hist: [], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 }, id: 'p' });
    state.store.agentCommand = 'dsh acp';
    expect(state.pageAgent(agentPage(codex))).toBe(codex);
    expect(state.pageAgent(agentPage())).toBe('dsh acp');
  });
});

describe('演示字号', () => {
  it('只认五档，坏值落到最近的一档', () => {
    expect(state.clampDemoFontSize(18)).toBe(18);
    expect(state.clampDemoFontSize(15)).toBe(16);
    expect(state.clampDemoFontSize(19)).toBe(18);
    // 23 与 22 / 24 同距：按靠下的一档收，别在五档之间造出第六档。
    expect(state.clampDemoFontSize(23)).toBe(22);
    expect(state.clampDemoFontSize(23.5)).toBe(24);
    expect(state.clampDemoFontSize(99)).toBe(24);
    expect(state.clampDemoFontSize(undefined)).toBe(state.DEMO_FONT_DEFAULT);
    expect(state.clampDemoFontSize('20')).toBe(state.DEMO_FONT_DEFAULT);
  });

  it('± 沿五档走一格，到头就停', () => {
    expect(state.stepDemoFontSize(16, -1)).toBe(16);
    expect(state.stepDemoFontSize(16, 1)).toBe(18);
    expect(state.stepDemoFontSize(20, 1)).toBe(22);
    expect(state.stepDemoFontSize(24, 1)).toBe(24);
    expect(state.stepDemoFontSize(19, 1)).toBe(18);
  });

  it('固定住的编辑页读回还是那一枚：固定路径与固定名称都在', () => {
    restore({
      version: 1,
      workspaces: [
        {
          id: 'ws_file',
          name: '文件',
          color: 'blue',
          focused: 'p1',
          prevFocus: 'p1',
          groups: [{ type: 'pane', page: 'p1' }],
          pages: [
            { ...pages[0] },
            { id: 'f1', kind: 'editor', path: '~/notes/todo.md', pinned: true, pinPath: '~/notes/todo.md', pinName: '待办', editorMode: 'live' },
          ],
        },
      ],
    });
    const saved = state.serializeWorkspaces() as { workspaces: { pages: Record<string, unknown>[] }[] };
    const raw = saved.workspaces[0].pages.find((page) => page.id === 'f1')!;
    expect(raw.kind).toBe('editor');
    expect(raw.pinned).toBe(true);
    expect(raw.pinPath).toBe('~/notes/todo.md');
    expect(raw).not.toHaveProperty('hist');
    // 再读回一次：关着的固定编辑页还在侧栏，路径按 home 展开。
    state.restoreWorkspaces({ version: 1, activeWorkspaceId: 'ws_file', workspaces: saved.workspaces.map((ws) => ({ ...ws, groups: [{ type: 'pane', page: 'p1' }] })) });
    const page = state.store.workspaces[0].pages.find((p) => p.id === 'f1') as Page;
    expect(page.pinned).toBe(true);
    expect(page.pinPath).toBe('/Users/test/notes/todo.md');
    expect(page.pinName).toBe('待办');
    expect(page.editorMode).toBe('live');
  });

  it('三份文件各管一段：偏好那份不再带布局与访问记录', () => {
    restore({
      version: 1,
      workspaces: [{ id: 'ws_split', name: '拆', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
      visited: [{ path: '/Users/test/Go', hits: 2, at: 1 }],
    });
    const prefs = state.serializeState() as Record<string, unknown>;
    expect('workspaces' in prefs).toBe(false);
    expect('visited' in prefs).toBe(false);
    expect('activeWorkspaceId' in prefs).toBe(false);
    const layout = state.serializeWorkspaces() as Record<string, unknown>;
    expect('visited' in layout).toBe(false);
    expect('showHidden' in layout).toBe(false);
    expect(layout.activeWorkspaceId).toBe('ws_split');
    const visited = state.serializeVisited() as Record<string, unknown>;
    expect('workspaces' in visited).toBe(false);
    expect(visited.visited).toHaveLength(1);

    // 记忆文件自己读回：相对路径与坏条目丢掉，重复路径去重。
    state.restoreVisited({ version: 1, visited: [{ path: 'relative', hits: 9, at: 2 }, { path: '/Users/test/A', hits: 3, at: 2 }, { path: '/Users/test/A', hits: 1, at: 1 }] });
    expect(state.store.visited).toEqual([{ path: '/Users/test/A', hits: 3, at: 2 }]);
  });
});

describe('工具栏偏好', () => {
  it('差量随偏好写回；读回时丢未知 id，跨页项整份丢掉', () => {
    const ok = state.restorePrefs({
      version: 1,
      toolbar: {
        dir: {
          groups: ['view', 'file'],
          order: { view: ['inspector', 'refresh'], file: ['copyPath', 'ghost'] },
          hidden: ['refresh', 'ghost'],
        },
        editor: { hidden: ['newFolder'] },
      },
    });
    expect(ok).toBe(true);
    expect(state.store.toolbar.dir?.groups).toEqual(['view', 'file']);
    expect(state.store.toolbar.dir?.order?.view).toEqual(['inspector', 'refresh']);
    expect(state.store.toolbar.dir?.order?.file).toEqual(['copyPath']);
    expect(state.store.toolbar.dir?.hidden).toEqual(['refresh']);
    // 编辑页没有 newFolder：整份差量丢掉。
    expect(state.store.toolbar.editor).toBeUndefined();
    const prefs = state.serializeState() as Record<string, unknown>;
    expect(prefs.toolbar).toEqual(state.store.toolbar);
    state.store.toolbar = {};
  });
});

describe('写回顺序', () => {
  /**
   * 每份文件一条链：后发的必须等前一条落盘。后端是整份覆盖写，
   * 两条同时在路上时到达顺序不定，先发的后到就会把新改动盖掉。
   */
  it('同一份文件的后一次写要等前一次落盘', async () => {
    vi.useFakeTimers();
    // `scheduleSave` 走的是 `window.setTimeout`，测试里那个 window 是桩：一起换成假计时器。
    const stubWindow = globalThis.window as unknown as Record<string, unknown>;
    stubWindow.setTimeout = setTimeout;
    stubWindow.clearTimeout = clearTimeout;
    const order: string[] = [];
    let releaseFirst: () => void = () => {};
    const firstLanded = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const sent: unknown[] = [];
    const spy = vi.spyOn(ipc, 'saveWorkspaces').mockImplementation(async (value: unknown) => {
      sent.push(value);
      if (sent.length === 1) {
        order.push('first-start');
        await firstLanded;
        order.push('first-done');
        return;
      }
      order.push('second-start');
    });

    state.store.workspaces[0].name = '第一次';
    state.scheduleSave();
    await vi.advanceTimersByTimeAsync(500);
    expect(order).toEqual(['first-start']);

    // 第一份还在路上，第二份必须先等着。
    state.store.workspaces[0].name = '第二次';
    state.scheduleSave();
    await vi.advanceTimersByTimeAsync(500);
    expect(order).toEqual(['first-start']);

    releaseFirst();
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(['first-start', 'first-done', 'second-start']);

    spy.mockRestore();
    vi.useRealTimers();
  });
});

describe('更新状态', () => {
  it('记下检查时间与下好待装的包，读回后原样还原', () => {
    const ok = state.restorePrefs({
      version: 1,
      updateCheckedAt: 1797000000000,
      updateReady: {
        version: '0.2.2',
        name: 'Bay_0.2.2_universal.dmg',
        url: 'https://github.com/qiqiangvae/Bay/releases/download/v0.2.2/Bay_0.2.2_universal.dmg',
        sha256: 'a'.repeat(64),
        size: 17911730,
        path: '/Users/test/Downloads/Bay_0.2.2_universal.dmg',
      },
    });
    expect(ok).toBe(true);
    expect(state.store.updateCheckedAt).toBe(1797000000000);
    expect(state.store.updateReady?.version).toBe('0.2.2');
    const prefs = state.serializeState() as Record<string, unknown>;
    expect(prefs.updateCheckedAt).toBe(1797000000000);
    expect(prefs.updateReady).toEqual(state.store.updateReady);

    // 半份数据（缺 url、路径不是绝对路径）不算数；坏时间戳退回 0。
    state.restorePrefs({
      version: 1,
      updateCheckedAt: -5,
      updateReady: { version: '0.2.2', name: 'a.dmg', path: 'relative' },
    });
    expect(state.store.updateCheckedAt).toBe(0);
    expect(state.store.updateReady).toBeNull();
  });
});

describe('列表滚动位置', () => {
  const layout = (extra: Record<string, unknown> = {}) => ({
    version: 1,
    workspaces: [
      {
        id: 'ws_scroll',
        name: '滚动',
        color: 'blue',
        focused: 'p1',
        prevFocus: 'p1',
        groups: [{ type: 'pane', page: 'p1' }],
        pages: [{ ...pages[0], ...extra }],
      },
    ],
  });

  it('滚动锚点随布局往返，读回后挂着等列表到货', () => {
    state.store.views.clear();
    expect(state.restoreWorkspaces(layout())).toBe(true);
    state.viewOf('p1').scrollAnchor = { name: 'zeta.txt', index: 7, offset: -6 };

    const saved = state.serializeWorkspaces() as { workspaces: { pages: Record<string, unknown>[] }[] };
    expect(saved.workspaces[0].pages[0].scroll).toEqual({ name: 'zeta.txt', index: 7, offset: -6 });

    state.store.views.clear();
    expect(state.restoreWorkspaces(saved)).toBe(true);
    expect(state.viewOf('p1').restoreScroll).toEqual({ name: 'zeta.txt', index: 7, offset: -6 });
  });

  it('老状态缺滚动字段时不崩，也没有要回的位置', () => {
    state.store.views.clear();
    expect(state.restoreWorkspaces(layout())).toBe(true);
    expect(state.viewOf('p1').restoreScroll).toBeUndefined();
    const saved = state.serializeWorkspaces() as { workspaces: { pages: Record<string, unknown>[] }[] };
    expect('scroll' in saved.workspaces[0].pages[0]).toBe(false);
  });

  it('坏锚点整条丢掉', () => {
    state.store.views.clear();
    expect(state.restoreWorkspaces(layout({ scroll: { name: 7, index: 'x' } }))).toBe(true);
    expect(state.viewOf('p1').restoreScroll).toBeUndefined();
  });
});
