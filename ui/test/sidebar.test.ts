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

const nav = () => nodes.sbnav.innerHTML;

beforeAll(async () => {
  sidebar = await import('../src/sidebar');
  state = await import('../src/state');
  ({ makeWorkspace, openTab } = await import('../src/workspace'));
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

describe('sidebar 位置区', () => {
  it('按云盘 → 主目录 → 网络 → 卷 → 废纸篓的顺序排', () => {
    state.store.showLocations = true;
    state.store.locCloud = state.store.locHome = state.store.locNetwork = true;
    state.store.locVolumes = state.store.locTrash = true;
    sidebar.renderSidebar();

    const html = nav();
    expect(html).toContain('位置');
    const order = [
      'data-loc="/Users/test/Library/Mobile Documents/com~apple~CloudDocs"',
      'data-loc="/Users/test"',
      'data-loc="/Network"',
      'data-volume="/"',
      'data-loc="/Users/test/.Trash"',
    ].map((marker) => html.indexOf(marker));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('新建面板区是临时区最后一行，带 ⌘T', () => {
    state.store.showLocations = false;
    sidebar.renderSidebar();

    const html = nav();
    expect(html).toContain('class="page-add" data-newgroup="1"');
    expect(html).toContain('<kbd>⌘T</kbd>');
    // 顺序：临时区标签 → 新建入口（入口永远在最后）。
    expect(html.lastIndexOf('data-newgroup')).toBeGreaterThan(html.lastIndexOf('class="page-item'));
  });

  it('总开关关掉时整块「位置」都不出现', () => {
    state.store.showLocations = false;
    sidebar.renderSidebar();

    const html = nav();
    expect(html).not.toContain('位置');
    expect(html).not.toContain('Macintosh HD');
  });

  it('分项开关只影响自己那一行', () => {
    state.store.showLocations = true;
    state.store.locVolumes = false;
    sidebar.renderSidebar();
    let html = nav();
    expect(html).toContain('iCloud 云盘');
    expect(html).not.toContain('Macintosh HD');
    expect(html).toContain('废纸篓');

    state.store.locVolumes = true;
    state.store.locCloud = false;
    sidebar.renderSidebar();
    html = nav();
    expect(html).not.toContain('iCloud 云盘');
    expect(html).toContain('Macintosh HD');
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
