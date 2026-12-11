import { beforeAll, describe, expect, it, vi } from 'vitest';

// sidebar.ts 只往这几个容器写 innerHTML，垫最小 DOM 即可断言渲染结果。
// sbnav 另外要认「选中底的流动层」：查询选中行、把层插到列表最前（这里没有真行，查询结果为空）。
type Node = { innerHTML: string; querySelectorAll?: () => unknown[]; insertBefore?: () => void };
const nodes: Record<string, Node> = {
  wsbar: { innerHTML: '' },
  sbnav: { innerHTML: '', querySelectorAll: () => [], insertBefore: () => {} },
  sbrail: { innerHTML: '' },
  wsswitch: { innerHTML: '' },
  wsdotsrow: { innerHTML: '' },
  wsdots: { innerHTML: '' },
  sbpeekscroll: { innerHTML: '' },
  stage: { innerHTML: '' },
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
let agent: typeof import('../src/agent');
let state: typeof import('../src/state');
let makeAgentPage: typeof import('../src/workspace').makeAgentPage;
let makeWorkspace: typeof import('../src/workspace').makeWorkspace;
let openTab: typeof import('../src/workspace').openTab;
let closePage: typeof import('../src/workspace').closePage;
let splitFocused: typeof import('../src/workspace').splitFocused;
let reconcilePlaceTabs: typeof import('../src/workspace').reconcilePlaceTabs;
let clonePage: typeof import('../src/workspace').clonePage;
let focusedPage: typeof import('../src/workspace').focusedPage;
let newGroup: typeof import('../src/workspace').newGroup;
let pinPage: typeof import('../src/workspace').pinPage;

const nav = () => nodes.sbnav.innerHTML;
/** 一枚固定住的编辑页：侧栏按固定行排，名字取固定路径的末段。 */
function pinnedEditor(ws: Parameters<typeof pinPage>[0], path: string): string {
  const page = { ...ws.pages[0], id: 'e_probe', kind: 'editor' as const, path, pinned: true, pinPath: path, pinName: undefined };
  ws.pages.push(page);
  return page.id;
}
/** 造第二个面板区：复制焦点页（＝「从当前路径」模式的产物）。 */
const newCopyGroup = (ws: Parameters<typeof newGroup>[0]) => newGroup(ws, clonePage(focusedPage(ws)!));

beforeAll(async () => {
  sidebar = await import('../src/sidebar');
  agent = await import('../src/agent');
  state = await import('../src/state');
  ({ clonePage, closePage, focusedPage, makeAgentPage, makeWorkspace, newGroup, openTab, pinPage, reconcilePlaceTabs, splitFocused } = await import('../src/workspace'));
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

const TABS = [
  { path: '/Users/test/Library/Mobile Documents/com~apple~CloudDocs', origin: 'place' as const },
  { path: '/Users/test', origin: 'place' as const },
  { path: '/Network', origin: 'place' as const },
  { path: '/', origin: 'volume' as const },
  { path: '/Users/test/.Trash', origin: 'place' as const },
];

/** 五个默认固定标签（主目录开着，其余关着）当底子。 */
function placeFixture(): void {
  const workspace = makeWorkspace('测试', 'blue', ['/Users/test']);
  reconcilePlaceTabs(workspace, TABS, undefined, '/Users/test');
  state.store.workspaces = [workspace];
  state.store.wsIndex = 0;
}

describe('sidebar 标签列表', () => {
  it('默认固定标签按固定先后排，都是标签行', () => {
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

  it('固定行都带图钉（开 / 关一样），临时行没有', () => {
    placeFixture();
    const workspace = state.store.workspaces[0];
    newCopyGroup(workspace);
    sidebar.renderSidebar();

    const html = nav();
    const pinned = workspace.pages.filter((page) => page.pinned).length;
    expect(html.match(/class="pinmark"/g)).toHaveLength(pinned);
    const tempPage = workspace.pages.find((page) => !page.pinned)!;
    const row = html.slice(html.indexOf(`data-page="${tempPage.id}"`));
    expect(row.slice(0, row.indexOf('</div>'))).not.toContain('pinmark');
  });

  it('面板区按块渲染：一块一组，data-group 就是区下标，块间有分割线', () => {
    placeFixture();
    const workspace = state.store.workspaces[0];
    newCopyGroup(workspace);
    sidebar.renderSidebar();

    const html = nav();
    expect(html).toContain('class="tabblock" data-group="0"');
    expect(html).toContain('class="tabblock" data-group="1"');
    expect(html).toContain('class="tabsep"');
  });

  it('新建面板区是列表最后一行，带 ⌘T', () => {
    placeFixture();
    sidebar.renderSidebar();

    const html = nav();
    expect(html).toContain('class="page-add" data-newgroup="1"');
    expect(html).toContain('<kbd>⌘T</kbd>');
    // 顺序：面板区标签 → 新建入口（入口永远在最后）。
    expect(html.lastIndexOf('data-newgroup')).toBeGreaterThan(html.lastIndexOf('class="page-item'));
  });

  it('每个面板区上方都有自己的分割线（含第一组），最后不画尾线', () => {
    placeFixture();
    const workspace = state.store.workspaces[0];
    newCopyGroup(workspace);
    sidebar.renderSidebar();

    const html = nav();
    // 第一组上方也有一条；分割线带 data-grouphandle，就是它下面那组的整组拖动手柄。
    expect(html.startsWith('<div class="tabsep" data-grouphandle="0"')).toBe(true);
    expect(html).toContain('<div class="tabsep" data-grouphandle="1"');
    expect(html.indexOf('data-grouphandle="0"')).toBeLessThan(html.indexOf('class="tabblock" data-group="0"'));
    expect(html.indexOf('data-grouphandle="1"')).toBeLessThan(html.indexOf('class="tabblock" data-group="1"'));
    // 最后一块下面不再有尾线：所有分割线都在某一块之前。
    expect(html.lastIndexOf('class="tabsep"')).toBeLessThan(html.lastIndexOf('class="tabblock'));
  });
});


/** 侧栏里某一面板区那一块：从它的 tabblock 起到下一块之前。 */
function blockAt(index: number): string {
  const html = nav();
  const start = html.indexOf(`class="tabblock" data-group="${index}"`);
  if (start < 0) return '';
  const end = html.indexOf('<div class="tabblock', start + 1);
  return html.slice(start, end < 0 ? html.length : end);
}

describe('面板区组号（每组只标一次）', () => {
  it('每个面板区只标一次组号，同组标签都在同一块里', () => {
    placeFixture();
    const workspace = state.store.workspaces[0];
    const copy = splitFocused(workspace, 'row')!;
    newCopyGroup(workspace);
    sidebar.renderSidebar();

    const html = nav();
    expect(html.match(/class="gkey"/g)).toHaveLength(2);
    // 主目录（第 1 组）拿 ⌘1；分栏副本和它在同一块里。
    expect(blockAt(0)).toContain('<kbd class="gkey">⌘1</kbd>');
    expect(blockAt(0)).toContain(`data-page="${copy.id}"`);
    // 另一个临时面板区是第二块，从 ⌘2 接着。
    expect(blockAt(1)).toContain('<kbd class="gkey">⌘2</kbd>');
    expect(blockAt(1)).not.toContain('<kbd class="gkey">⌘1</kbd>');
  });

  it('只有一块面板区时不挂组号（⌘1 无对象可切）', () => {
    placeFixture();
    sidebar.renderSidebar();
    expect(nav()).not.toContain('class="gkey"');
  });

  it('打开的固定标签各自成块，组号按块顺序', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/other']);
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    // 打开第二枚固定标签：它自己独占一块面板区。
    openTab(workspace, workspace.pages[1].id);
    sidebar.renderSidebar();

    const html = nav();
    expect(html.match(/class="gkey"/g)).toHaveLength(2);
    expect(html).toContain('<kbd class="gkey">⌘1</kbd>');
    expect(html).toContain('<kbd class="gkey">⌘2</kbd>');
  });

  it('同一组里两枚固定标签同块，组号只标块首一次', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test'], ['/Users/test/Downloads']);
    const home = workspace.pages[0];
    const temp = workspace.pages[1];
    // 把临时页并进第一组再固定：同一组两枚固定行。
    workspace.groups[0].node = {
      type: 'split',
      dir: 'row',
      ratio: 0.5,
      a: { type: 'pane', page: home.id },
      b: { type: 'pane', page: temp.id },
    };
    pinPage(workspace, temp.id);
    newCopyGroup(workspace);
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    sidebar.renderSidebar();

    const first = blockAt(0);
    expect(first.match(/class="gkey"/g)).toHaveLength(1);
    expect(first).toContain('<kbd class="gkey">⌘1</kbd>');
    expect(first).toContain(`data-page="${home.id}"`);
    expect(first).toContain(`data-page="${temp.id}"`);
    expect(blockAt(1)).toContain('<kbd class="gkey">⌘2</kbd>');
  });

  it('关掉的固定标签留在它所属的组块里，不并到列表末尾', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test'], ['/Users/test/Downloads']);
    const home = workspace.pages[0];
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    const copy = newCopyGroup(workspace)!;
    openTab(workspace, home.id);
    closePage(workspace, home.id, '/Users/test');
    sidebar.renderSidebar();

    const html = nav();
    expect(blockAt(0)).toContain(`data-page="${home.id}"`);
    expect(blockAt(0)).toContain('is-closed');
    expect(blockAt(1)).toContain(`data-page="${copy.id}"`);
    // 关着的固定标签不再另起末尾的独立关闭块。
    expect(html).not.toContain('tabblock closed');
  });

  it('第 10 块及以后没有 ⌘ 提示（快捷键只到 ⌘9）', () => {
    // 每块都有临时标签，10 块都出块：只有前 9 块挂得上 ⌘N。
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test'], ['/Users/test/Downloads']);
    const temp = workspace.pages.find((page) => !page.pinned)!;
    workspace.groups[0].node = { type: 'pane', page: temp.id };
    workspace.focused = temp.id;
    workspace.prevFocus = temp.id;
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    for (let i = 1; i < 10; i += 1) newCopyGroup(workspace);
    sidebar.renderSidebar();

    const html = nav();
    expect(html).toContain('<kbd class="gkey">⌘9</kbd>');
    expect(html.match(/class="gkey"/g)).toHaveLength(9);
  });

  it('组号按面板区顺序排：从上往下读是 ⌘1、⌘2', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/other'], ['/Users/test/Downloads']);
    const [home, other, temp] = workspace.pages;
    // 面板区顺序故意反着来：other 在第 1 块，home 和它的临时标签在第 2 块。
    workspace.groups = [
      { id: 'g3', color: 'blue', node: { type: 'pane', page: other.id } },
      {
        id: 'g2',
        color: 'purple',
        node: { type: 'split', dir: 'row', ratio: 0.5, a: { type: 'pane', page: home.id }, b: { type: 'pane', page: temp.id } },
      },
    ];
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    sidebar.renderSidebar();

    const html = nav();
    // other 那块拿 ⌘1，home 那块拿 ⌘2。
    expect(blockAt(0)).toContain(`data-page="${other.id}"`);
    expect(blockAt(0)).toContain('<kbd class="gkey">⌘1</kbd>');
    expect(blockAt(1)).toContain(`data-page="${home.id}"`);
    expect(blockAt(1)).toContain(`data-page="${temp.id}"`);
    expect(blockAt(1)).toContain('<kbd class="gkey">⌘2</kbd>');
    expect(html.match(/class="gkey"/g)).toHaveLength(2);
  });
});

describe('工作区切换点', () => {
  const switchHTML = () => nodes.wsswitch.innerHTML;
  const dotboxHTML = () => nodes.wsdots.innerHTML;
  const rowHTML = () => nodes.wsdotsrow.innerHTML;

  function twoWorkspaces(): void {
    state.store.workspaces = [makeWorkspace('第一', 'blue', ['/Users/test']), makeWorkspace('第二', 'purple', ['/Users/test'])];
    state.store.wsIndex = 0;
  }

  it('底栏窗口控件里，工具箱夹在明暗切换与收放状态栏之间', () => {
    twoWorkspaces();
    sidebar.renderSidebar();
    const html = switchHTML();
    expect(html).toMatch(/^<span class="ws-side gear-side">/);
    const theme = html.indexOf('data-wact="toggleDark"');
    const toolbox = html.indexOf('data-act="toolbox"');
    const chrome = html.indexOf('data-act="chrome"');
    expect(theme).toBeGreaterThanOrEqual(0);
    expect(toolbox).toBeGreaterThan(theme);
    expect(chrome).toBeGreaterThan(toolbox);
    expect(html).not.toContain('space-dot');
    expect(html).not.toContain('ws-dots');
  });

  it('工作区少时色点并进标题行，不占独立行', () => {
    twoWorkspaces();
    sidebar.renderSidebar();
    // 标题行里有一排内联色点，当前项带 on，两侧按距离给低透明度。
    expect(nodes.wsbar.innerHTML).toContain('class="ws-inline" id="wsdots"');
    expect(dotboxHTML().match(/class="space-dot/g)?.length).toBe(2);
    expect(dotboxHTML()).toContain('class="space-dot on"');
    expect(dotboxHTML()).toContain('opacity:0.5');
    // 独立行留空（CSS 用 :empty 收掉）。
    expect(rowHTML()).toBe('');
  });

  it('工作区多于 4 个时才在标题行下面排一行跑马灯', () => {
    state.store.workspaces = Array.from({ length: 6 }, (_, i) => makeWorkspace(`工作区 ${i + 1}`, 'blue', ['/Users/test']));
    state.store.wsIndex = 0;
    sidebar.renderSidebar();
    expect(nodes.wsbar.innerHTML).not.toContain('ws-inline');
    expect(rowHTML()).toContain('class="ws-dots-viewport"');
    expect(rowHTML().match(/class="space-dot/g)?.length).toBe(6);
    expect(rowHTML()).toContain('class="space-dot on"');
  });

  it('只剩一个工作区时两边都不画', () => {
    state.store.workspaces = [makeWorkspace('测试', 'blue', ['/Users/test'])];
    state.store.wsIndex = 0;
    sidebar.renderSidebar();
    expect(nodes.wsbar.innerHTML).not.toContain('ws-inline');
    expect(dotboxHTML()).toBe('');
    expect(rowHTML()).toBe('');
  });

  it('右下角一撮窗口控件：主题快捷、收放上下栏、帮助与设置，收起态跟着状态走', () => {
    twoWorkspaces();
    state.store.theme = 'light';
    sidebar.renderSidebar();
    const html = switchHTML();
    // 底栏不再挂外观下拉：主题只留点一下切明暗的主键。
    expect(html).toContain('data-wact="toggleDark"');
    expect(html).not.toContain('data-wact="appearanceMenu"');
    expect(html).toContain('data-act="settings"');
    expect(html).toContain('data-act="chrome"');
    // 帮助是常驻入口，就在设置在左边。
    expect(html).toContain('data-act="help"');
    // 明暗主键的文案跟着当前观感：亮色时说「切到暗色」。
    expect(html).toContain('data-tip="切换到暗色"');
    expect(html).toMatch(/data-act="chrome"[^>]*aria-pressed="false"/);
    // 设置是这一撮里最后一枚（最右）。
    const cluster = html.slice(html.indexOf('gear-side'));
    expect(cluster.lastIndexOf('data-act="settings"')).toBeGreaterThan(cluster.lastIndexOf('data-act="chrome"'));

    state.store.hideChrome = true;
    sidebar.renderSidebar();
    expect(switchHTML()).toMatch(/data-act="chrome"[^>]*aria-pressed="true"/);
    expect(switchHTML()).toContain('data-tip="显示工具栏与状态栏"');
    state.store.hideChrome = false;
    state.store.theme = 'system';
  });

  it('色点提示写 Ctrl+序号，第 9 个之后不写快捷键', () => {
    state.store.workspaces = Array.from({ length: 10 }, (_, i) => makeWorkspace(`工作区 ${i + 1}`, 'blue', ['/Users/test']));
    state.store.wsIndex = 0;
    sidebar.renderSidebar();
    expect(rowHTML()).toContain('title="工作区 1（Ctrl+1）"');
    expect(rowHTML()).toContain('title="工作区 9（Ctrl+9）"');
    expect(rowHTML()).toContain('title="工作区 10"');
    expect(rowHTML()).not.toContain('Ctrl+10');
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
    // 两个面板区各成一块，焦点行只有一段着重段
    expect(html).toContain('class="tabblock" data-group="0"');
    expect(html).toContain('class="tabblock" data-group="1"');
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

  it('打开「漂走后隐去固定名称」：漂移行只剩当前路径，固定名称与竖线都不画', () => {
    const w = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/test/Projects']);
    state.store.workspaces = [w];
    state.store.wsIndex = 0;
    state.store.pinHideDriftName = true;
    const projects = w.pages[1];
    projects.pinName = '工作';
    openTab(w, projects.id);
    projects.path = '/Users/test/Projects/merchant-site/2026-q4/design';
    sidebar.renderSidebar();
    const html = nav();
    const row = html.slice(html.indexOf(`data-page="${projects.id}"`));
    const projectRow = row.slice(0, row.indexOf('</div>'));
    expect(projectRow).not.toContain('class="pn"');
    expect(projectRow).not.toContain('class="psep');
    expect(projectRow).toContain('class="pa">~/…/2026-q4/design');
    // 提示里照旧写全固定名称与固定路径。
    expect(projectRow).toContain('工作 — ~/Projects');
    // 停在固定路径的行照常显示名字。
    const homeRow = html.slice(html.indexOf(`data-page="${w.pages[0].id}"`));
    expect(homeRow.slice(0, homeRow.indexOf('</div>'))).toContain('class="pn"');
  });

  it('关闭的固定标签淡显、没有关闭按钮，只剩固定名称', () => {
    const w = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/test/Projects']);
    state.store.workspaces = [w];
    state.store.wsIndex = 0;
    const projects = w.pages[1];
    sidebar.renderSidebar();
    const html = nav();
    const at = html.indexOf(`data-page="${projects.id}"`);
    const projectRow = html.slice(html.lastIndexOf('<div', at), html.indexOf('</div>', at) + 6);
    expect(projectRow).toContain('is-closed');
    expect(projectRow).not.toContain('data-closepage');
    expect(projectRow).toContain('Projects');
  });

  it('关闭的固定标签留在组内一行，不单独成块', () => {
    const w = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/test/Projects']);
    state.store.workspaces = [w];
    state.store.wsIndex = 0;
    const [home, projects] = w.pages;
    projects.closedAfter = home.id;
    sidebar.renderSidebar();

    const html = nav();
    const first = blockAt(0);
    expect(first).toContain(`data-page="${home.id}"`);
    expect(first).toContain(`data-page="${projects.id}"`);
    expect(first).toContain('is-closed');
    expect(html).not.toContain('class="tabblock closed"');
  });
});

describe('收起态图标轨', () => {
  const rail = () => nodes.sbrail.innerHTML;
  const tiles = (html: string) => html.match(/class="page-item rtile/g)?.length ?? 0;

  it('固定标签每枚一张方块：选中的整块吃组色、关着的不上色，轨尾是新建入口', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/test/Projects']);
    workspace.pages[1].pinName = '工作';
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    sidebar.renderSidebar();

    const html = rail();
    // 两枚固定标签 + 新建入口
    expect(tiles(html)).toBe(3);
    expect(html).toContain('class="page-item rtile focused"');
    // 关着的固定标签在轨上就是一枚淡显的方块，不冒充「在面板区里」
    const work = html.match(/<button[^>]*aria-label="工作[^"]*"[^>]*>/)?.[0] ?? '';
    expect(work).toContain('aria-label="工作 — ~/Projects · 点击打开"');
    expect(work).toContain('is-closed');
    expect(html).toContain('data-tip="新建面板区"');
    expect(html.lastIndexOf('data-newgroup')).toBeGreaterThan(html.lastIndexOf('class="page-item rtile'));
  });

  it('同一面板区的图块套一块无底色的块，块间一条细线', () => {
    placeFixture();
    const workspace = state.store.workspaces[0];
    splitFocused(workspace, 'row');
    splitFocused(workspace, 'row');
    sidebar.renderSidebar();

    const html = rail();
    expect(html).toContain('<div class="rblock">');
    const group = html.slice(html.indexOf('class="rblock"'));
    // 主目录 + 两次分栏出来的临时标签 + 四枚关着的默认固定标签：都归到同一个组，套在同一个块里。
    expect(tiles(group.slice(0, group.indexOf('</div>')))).toBe(7);
    // 只有一个组时没有块间细线；关着的固定标签不再另起末尾块。
    expect(html).not.toContain('class="rsep"');
    // 悬浮气泡的第二行：关闭的固定标签说一句怎么点开
    expect(html).toContain('data-sub="/Network · 点击打开"');
  });

  it('漂走的固定标签带一粒点，气泡里写清固定路径与现在的路径', () => {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test', '/Users/test/Projects']);
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    const projects = workspace.pages[1];
    openTab(workspace, projects.id);
    projects.path = '/Users/test/Projects/site/2026-q4';
    sidebar.renderSidebar();

    const html = rail();
    expect(html).toMatch(/class="page-item rtile[^"]*drift"/);
    expect(html).toContain('data-sub="固定 ~/Projects → 现在 ~/Projects/site/2026-q4"');
  });

  it('悬停浮层吃同一份行：标签与新建入口都在，顺序与展开列表一致', () => {
    placeFixture();
    const workspace = state.store.workspaces[0];
    splitFocused(workspace, 'row');
    sidebar.renderSidebar();

    const pagesIn = (html: string) => [...html.matchAll(/data-page="([^"]+)"/g)].map((m) => m[1]);
    const peek = nodes.sbpeekscroll.innerHTML;
    // 行要压在对应的图标块上，少一行、错一行都会串位，所以顺序必须与展开列表一模一样。
    expect(pagesIn(peek)).toEqual(pagesIn(nav()));
    expect(pagesIn(peek)).toEqual(pagesIn(rail()));
    expect(peek).toContain('data-newgroup="1"');
  });
});

describe('Agent 回完的提醒点', () => {
  const rail = () => nodes.sbrail.innerHTML;
  /** 从整份 HTML 里切出某一枚标签自己那一段（标签行里不套 div，图标轨那枚是 button）。 */
  const pieceOf = (html: string, pageId: string, close: string): string => {
    const at = html.indexOf(`data-page="${pageId}"`);
    return at < 0 ? '' : html.slice(html.lastIndexOf('<', at), html.indexOf(close, at) + close.length);
  };
  const rowOf = (pageId: string) => pieceOf(nav(), pageId, '</div>');
  const tileOf = (pageId: string) => pieceOf(rail(), pageId, '</button>');

  /** 目录页在左、Agent 面板在右并排，焦点落在目录页上。 */
  function splitWithAgent(): { workspace: ReturnType<typeof makeWorkspace>; agentPage: ReturnType<typeof makeAgentPage> } {
    const workspace = makeWorkspace('测试', 'blue', ['/Users/test']);
    state.store.workspaces = [workspace];
    state.store.wsIndex = 0;
    const agentPage = makeAgentPage();
    const dir = workspace.pages[0];
    workspace.pages.push(agentPage);
    workspace.groups[0].node = {
      type: 'split',
      dir: 'row',
      ratio: 0.5,
      a: { type: 'pane', page: dir.id },
      b: { type: 'pane', page: agentPage.id },
    };
    workspace.focused = dir.id;
    return { workspace, agentPage };
  }

  it('回完的标签不是焦点面板：行尾一枚点、气泡里说一句，宽窄两态都有', () => {
    const { agentPage } = splitWithAgent();
    agent.markAttention(agentPage.id);
    sidebar.renderSidebar();

    const row = rowOf(agentPage.id);
    expect(row).toContain('class="attn"');
    // 点在行尾：× 之前、名字那一段之后。
    expect(row.indexOf('class="attn"')).toBeGreaterThan(row.indexOf('class="nm"'));
    expect(row).toContain('有新回复');
    expect(tileOf(agentPage.id)).toContain('rtile attn');
    expect(tileOf(agentPage.id)).toContain('有新回复');
  });

  it('切到那枚标签，重画一次就把点清掉', () => {
    const { workspace, agentPage } = splitWithAgent();
    agent.markAttention(agentPage.id);
    sidebar.renderSidebar();
    expect(rowOf(agentPage.id)).toContain('class="attn"');

    workspace.focused = agentPage.id;
    sidebar.renderSidebar();

    expect(agent.hasAttention(agentPage.id)).toBe(false);
    expect(rowOf(agentPage.id)).not.toContain('class="attn"');
    expect(tileOf(agentPage.id)).not.toContain('rtile attn');
  });

  it('关掉标签连点一起走：不留在没人认领的 id 上', () => {
    const { agentPage } = splitWithAgent();
    agent.markAttention(agentPage.id);
    agent.forgetConversation(agentPage.id);
    expect(agent.hasAttention(agentPage.id)).toBe(false);
  });
});

describe('侧栏里的固定文件（固定住的编辑页）', () => {
  it('关着也占一行：文件图标 + 文件名 + 图钉，名字不靠点开猜', () => {
    state.store.workspaces = [state.defaultWorkspaces()[0]];
    const ws = state.store.workspaces[0];
    state.store.wsIndex = 0;
    const id = pinnedEditor(ws, '/Users/test/notes/todo.md');
    sidebar.renderSidebar();
    const html = nav();
    expect(html).toContain(`data-page="${id}"`);
    expect(html).toContain('todo.md');
    // 固定行都带图钉
    expect(html).toContain('pinmark');
    // 没有「名称 | 路径」第二块：编辑页没有当前目录
    expect(html).not.toContain('class="pa"');
  });

  it('正在改名的那一枚把输入框画回去（原文优先于已存的名字）', () => {
    state.store.workspaces = [state.defaultWorkspaces()[0]];
    const ws = state.store.workspaces[0];
    state.store.wsIndex = 0;
    const id = pinnedEditor(ws, '/Users/test/notes/todo.md');
    state.hooks.pinRename = (pageId: string) => (pageId === id ? '半截名字' : undefined);
    sidebar.renderSidebar();
    const html = nav();
    expect(html).toContain(`data-renpin="${id}"`);
    expect(html).toContain('value="半截名字"');
    state.hooks.pinRename = () => undefined;
  });
});

describe('暂存区', () => {
  it('空的时候只有一行入口与提示，不画列表', () => {
    state.store.staged = [];
    state.store.stageOpen = false;
    sidebar.renderStage();
    const html = nodes.stage.innerHTML;
    expect(html).toContain('data-stagetoggle');
    expect(html).toContain('拖文件到这里');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('data-stage-path');
  });

  it('有条目又展开时：条数、每条路径、三枚批量按钮与拖出说明', () => {
    state.store.staged = [
      { path: '/Users/test/报告.html', dir: false },
      { path: '/Users/test/素材', dir: true },
    ];
    state.store.stageOpen = true;
    sidebar.renderStage();
    const html = nodes.stage.innerHTML;
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('data-stage-path="/Users/test/报告.html"');
    expect(html).toContain('data-stage-path="/Users/test/素材"');
    expect(html).toContain('data-stageact="copy"');
    expect(html).toContain('data-stageact="move"');
    expect(html).toContain('data-stageact="clear"');
    expect(html).toContain('拖出＝移动');
    // 收尾：别把暂存区留给后面的用例
    state.store.staged = [];
    state.store.stageOpen = false;
  });

  it('拖动中空着也能展开：空态卡片与引导带都在，入口换字', () => {
    state.store.staged = [];
    state.store.stageOpen = true;
    sidebar.renderStage(true);
    const html = nodes.stage.innerHTML;
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('stage-shelf open');
    expect(html).toContain('drop-band');
    expect(html).toContain('拖到这里暂存');
    expect(html).toContain('松开＝存入暂存区');
    // 收尾：不带着展开态离开
    state.store.stageOpen = false;
    sidebar.renderStage();
  });
});

describe('设置齿轮的更新小点', () => {
  const readyUpdate = {
    version: '0.2.2',
    name: 'Bay_0.2.2_universal.dmg',
    url: 'https://github.com/qiqiangvae/Bay/releases/download/v0.2.2/Bay_0.2.2_universal.dmg',
    sha256: 'a'.repeat(64),
    size: 1,
    path: '/Users/test/Downloads/Bay_0.2.2_universal.dmg',
  };

  it('有待安装的包才画小点，气泡里说明可以装', () => {
    state.store.updateReady = null;
    sidebar.renderSidebar();
    expect(nodes.wsswitch.innerHTML).toContain('data-update-ready-dot hidden');
    expect(nodes.wsswitch.innerHTML).not.toContain('有更新可安装');

    state.store.updateReady = readyUpdate;
    sidebar.renderSidebar();
    expect(nodes.wsswitch.innerHTML).toContain('data-update-ready-dot></span>');
    expect(nodes.wsswitch.innerHTML).toContain('有更新可安装');
    state.store.updateReady = null;
  });
});
