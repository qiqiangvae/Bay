import { beforeAll, describe, expect, it, vi } from 'vitest';

// sidebar.ts 只往三个容器写 innerHTML，垫最小 DOM 即可断言渲染结果。
const nodes: Record<string, { innerHTML: string }> = {
  wsbar: { innerHTML: '' },
  sbnav: { innerHTML: '' },
  wsswitch: { innerHTML: '' },
};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
});
vi.stubGlobal('document', {
  documentElement: { dataset: {} },
  getElementById: (id: string) => nodes[id] ?? null,
  querySelectorAll: () => [],
});

let sidebar: typeof import('../src/sidebar');
let state: typeof import('../src/state');
let makeWorkspace: typeof import('../src/workspace').makeWorkspace;
let openTab: typeof import('../src/workspace').openTab;
let reconcilePlaceTabs: typeof import('../src/workspace').reconcilePlaceTabs;
let newGroup: typeof import('../src/workspace').newGroup;

const nav = () => nodes.sbnav.innerHTML;

beforeAll(async () => {
  sidebar = await import('../src/sidebar');
  state = await import('../src/state');
  ({ makeWorkspace, newGroup, openTab, reconcilePlaceTabs } = await import('../src/workspace'));
  state.store.home = '/Users/test';
  state.store.workspaces = [makeWorkspace('测试', 'blue', ['/Users/test'])];
  state.store.wsIndex = 0;
  state.store.places = [
    { key: 'cloud', name: 'iCloud 云盘', path: '/Users/test/Library/Mobile Documents/com~apple~CloudDocs' },
    { key: 'home', name: 'test', path: '/Users/test' },
    { key: 'network', name: '网络', path: '/Network' },
    { key: 'trash', name: '废纸篓', path: '/Users/test/.Trash' },
  ];
  state.store.volumes = [{ name: 'Macintosh HD', path: '/', available: 100, total: 200 }];
});

describe('sidebar 固定区', () => {
  const TABS = [
    { path: '/Users/test/Library/Mobile Documents/com~apple~CloudDocs', origin: 'place' as const },
    { path: '/Users/test', origin: 'place' as const },
    { path: '/Network', origin: 'place' as const },
    { path: '/', origin: 'volume' as const },
    { path: '/Users/test/.Trash', origin: 'place' as const },
  ];

  function placeFixture(): void {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test']);
    reconcilePlaceTabs(workspace, TABS, undefined, '/Users/test');
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
  }

  it('默认固定标签按固定区顺序排，都是标签行', () => {
    placeFixture();
    sidebar.renderSidebar();

    const html = nav();
    // 没有「位置」标题，也没有只用来导航的 nav 行：这些入口就是固定标签。
    expect(html).not.toContain('位置');
    expect(html).not.toContain('nav-item');
    // 工作区本来就固定着主目录，它认领成默认标签后留在第一位，其余按补入顺序跟在后面。
    const order = ['test', 'iCloud 云盘', '网络', 'Macintosh HD', '废纸篓'].map((name) => html.indexOf(name));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('废纸篓标签关着也是拖放落点', () => {
    placeFixture();
    sidebar.renderSidebar();

    expect(nav()).toContain('data-drop data-drop-trash="1"');
  });

  it('临时区按面板区成块渲染：一块一组，拖动排序认的 data-group 就是区下标', () => {
    placeFixture();
    const workspace = state.store.workspaces[0];
    newGroup(workspace);
    sidebar.renderSidebar();

    const html = nav();
    expect(html).toContain('class="tabzone" data-zone="pin"');
    expect(html).toContain('class="tabzone" data-zone="temp"');
    // 新面板区是第二块，块里只有它的临时标签。
    expect(html).toContain('class="tabgroup" data-group="1"');
  });

  it('新建面板区是临时区最后一行，带 ⌘T', () => {
    placeFixture();
    sidebar.renderSidebar();

    const html = nav();
    expect(html).toContain('class="page-add" data-newgroup="1"');
    expect(html).toContain('<kbd>⌘T</kbd>');
    // 顺序：临时区标签 → 新建入口（入口永远在最后）。
    expect(html.lastIndexOf('data-newgroup')).toBeGreaterThan(html.lastIndexOf('class="page-item'));
  });
});


describe('侧栏固定标签文案', () => {
  it('停在固定路径只有固定名称；漂移后出现 | 与缩写后的当前路径', () => {
    const w = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/test/Projects']);
    state.store.workspaces = [w];
    state.store.wsIndex = 0;
    const [home, projects] = w.pages;
    projects.pinName = '工作';
    openTab(w, projects.id);
    projects.path = '/Users/test/Projects/merchant-site/2026-q4/design';
    sidebar.renderSidebar();
    const html = nav();
    // 两个面板区各自上色，焦点行只有一段着重段
    expect(html).toContain('data-gc="blue"');
    expect(html).toContain('data-gc="purple"');
    expect(html).toContain(`class="page-item focused"`);
    // 固定名称与缩写后的当前路径分两块，中间是低透明度竖线
    expect(html).toContain('class="psep">|');
    expect(html).toContain('工作');
    const pa = html.match(/class="pa">([^<]*)</);
    expect(pa?.[1]).toBe('~/…/2026-q4/design');
    // 停在固定路径的那一行只有一块
    const homeRow = html.slice(html.indexOf(`data-page="${home.id}"`));
    expect(homeRow.slice(0, homeRow.indexOf('</div>'))).not.toContain('class="psep');
  });

  it('关闭的固定标签不上色、没有关闭按钮，只剩固定名称', () => {
    const w = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/test/Projects']);
    state.store.workspaces = [w];
    state.store.wsIndex = 0;
    const projects = w.pages[1];
    sidebar.renderSidebar();
    const html = nav();
    const row = html.slice(html.indexOf(`data-page="${projects.id}"`));
    const projectRow = row.slice(0, row.indexOf('</div>'));
    expect(projectRow).not.toContain('data-gc');
    expect(projectRow).not.toContain('data-closepage');
    expect(projectRow).toContain('Projects');
  });
});
