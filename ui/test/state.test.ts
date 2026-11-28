import { beforeAll, describe, expect, it, vi } from 'vitest';
import { paneIds } from '../src/layout';

// state.ts 经 ipc 触达 @tauri-apps/api、经主题触达 window/document；在导入前垫好最小 DOM。
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  // 主题会换窗口材质（@tauri-apps/api 的 setEffects），给它一个最小的宿主
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', { documentElement: { dataset }, querySelectorAll: () => [] });

let state: typeof import('../src/state');

beforeAll(async () => {
  state = await import('../src/state');
  state.store.home = '/Users/test';
});

const pages = [
  { id: 'p1', kind: 'dir', path: '~/Desktop', pinned: true, hist: ['~/Desktop'], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 } },
  { id: 'p2', kind: 'dir', path: '~/Downloads', pinned: false, hist: ['~/Downloads'], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 } },
  { id: 'p3', kind: 'settings', pinned: false },
];

describe('state.json', () => {
  it('wraps a legacy single layout into one panel area', () => {
    const ok = state.restoreState({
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
    const ok = state.restoreState({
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

  it('persists groups + activeGroup instead of the old layout field', () => {
    state.restoreState({
      version: 1,
      workspaces: [{ id: 'ws_save', name: '存盘', color: 'blue', activeGroup: 0, focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0], pages[1]] }],
    });
    const saved = state.serializeState() as Record<string, unknown>;
    const workspace = (saved.workspaces as Record<string, unknown>[])[0];
    expect(workspace.groups).toEqual([{ color: 'blue', node: { type: 'pane', page: 'p1' } }]);
    expect(workspace.activeGroup).toBe(0);
    expect('layout' in workspace).toBe(false);
    expect(saved.version).toBe(1);
  });

  it('reads the dragged widths and clamps out-of-range values', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_size', name: '尺寸', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(state.restoreState({ ...base, sidebarWidth: 900, colWidths: { date: 10, size: 999, kind: 'x' } })).toBe(true);
    expect(state.store.sidebarWidth).toBe(420);
    expect(state.store.colWidths).toEqual({ date: 80, size: 220, kind: 96 });
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.sidebarWidth).toBe(420);
    expect(saved.colWidths).toEqual({ date: 80, size: 220, kind: 96 });
  });

  it('keeps 明暗 in theme and stores the theme preset separately', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_skin', name: '主题', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(state.restoreState(base)).toBe(true);
    expect(state.store.theme).toBe('system');
    expect(state.store.skin).toBe('native');
    expect(state.store.glass).toBe('regular');

    expect(state.restoreState({ ...base, theme: 'dark', skin: 'glass', glass: 'clear' })).toBe(true);
    expect(state.store.theme).toBe('dark');
    expect(state.store.skin).toBe('glass');
    expect(state.store.glass).toBe('clear');
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.skin).toBe('glass');
    expect(saved.glass).toBe('clear');

    // 未知值回落默认主题与默认档位，不连带重置明暗
    expect(state.restoreState({ ...base, theme: 'dark', skin: 'nope', glass: 'nope' })).toBe(true);
    expect(state.store.theme).toBe('dark');
    expect(state.store.skin).toBe('native');
    expect(state.store.glass).toBe('regular');
  });

  it('falls back to the default widths when the fields are missing', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_size', name: '尺寸', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] }],
    };
    expect(state.restoreState(base)).toBe(true);
    expect(state.store.sidebarWidth).toBe(246);
    expect(state.store.colWidths).toEqual({ date: 118, size: 76, kind: 96 });
  });

  it('默认搜索时跳过噪音目录，并跟着 state.json 存回', () => {
    const base = {
      version: 1,
      workspaces: [
        { id: 'ws_search', name: '搜索', color: 'blue', focused: 'p1', prevFocus: 'p1', groups: [{ type: 'pane', page: 'p1' }], pages: [pages[0]] },
      ],
    };
    // 老文件没有这个字段：按开处理。
    expect(state.restoreState(base)).toBe(true);
    expect(state.store.skipSearchNoise).toBe(true);
    expect(state.restoreState({ ...base, skipSearchNoise: false })).toBe(true);
    expect(state.store.skipSearchNoise).toBe(false);
    expect((state.serializeState() as Record<string, unknown>).skipSearchNoise).toBe(false);
  });

  it('reads the icon style, falling back to the default', () => {
    const base = {
      version: 1,
      workspaces: [{ id: 'ws_icon', name: '图标', color: 'blue', focused: 'p1', prevFocus: 'p1', pages: [pages[0]] }],
    };
    expect(state.restoreState({ ...base, icon: 'leaf' })).toBe(true);
    expect(state.store.icon).toBe('leaf');
    // 老文件没有这个字段、或者写了不认识的样式，都回到默认
    expect(state.restoreState({ ...base, icon: 'nope' })).toBe(true);
    expect(state.store.icon).toBe('bay');
  });
});


describe('固定标签的持久化', () => {
  it('keeps fixed path and name, and drops them on temp pages', () => {
    const ok = state.restoreState({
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
    const saved = state.serializeState() as Record<string, unknown>;
    const savedWorkspace = (saved.workspaces as Record<string, unknown>[])[0];
    const savedPages = savedWorkspace.pages as Record<string, unknown>[];
    expect(savedPages.find((p) => p.id === 'p1')?.pinPath).toBe('~/Desktop');
    expect(savedPages.find((p) => p.id === 'p1')?.pinName).toBe('桌面');
    expect(savedPages.find((p) => p.id === 'p2')?.pinPath).toBeUndefined();
  });

  it('falls back to the current path for old fixed tags', () => {
    const ok = state.restoreState({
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
    expect(state.restoreState(base)).toBe(true);
    expect(state.store.pinPathStyle).toBe('fold');
    expect(state.restoreState({ ...base, pinPathStyle: 'initial' })).toBe(true);
    expect(state.store.pinPathStyle).toBe('initial');
    const saved = state.serializeState() as Record<string, unknown>;
    expect(saved.pinPathStyle).toBe('initial');
    expect(state.restoreState({ ...base, pinPathStyle: 'nope' })).toBe(true);
    expect(state.store.pinPathStyle).toBe('fold');
  });
});
