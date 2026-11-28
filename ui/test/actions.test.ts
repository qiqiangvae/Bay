import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  MORE_ACTIONS,
  TOOLBAR_GROUPS,
  actionLabel,
  menuLabel,
  toolbarHTML,
  type ActionCtx,
  type ToolbarCtx,
} from '../src/actions';
import type { Page } from '../src/types';

function page(mode: Page['mode'] = 'list', kind: Page['kind'] = 'dir'): Page {
  return {
    id: 'p1',
    kind,
    path: kind === 'settings' ? '' : '/Users/ada/Desktop',
    pinned: false,
    pinPath: '',
    hist: kind === 'settings' ? [] : ['/Users/ada/Desktop'],
    idx: 0,
    mode,
    sort: { key: 'name', dir: 1 },
  };
}

function ctx(over: Partial<ActionCtx> = {}): ActionCtx {
  return {
    page: page(),
    sel: 0,
    clip: 0,
    hasTarget: false,
    showHidden: false,
  inspector: false,
    panes: 1,
    open: true,
    leadIsDir: true,
    translateEnabled: true,
    translatable: 0,
    terminal: '',
    editor: '',
    dark: false,
    ...over,
  };
}

const enabled = (id: keyof typeof ACTIONS, c: ActionCtx) => ACTIONS[id].enabled(c);

describe('动作可用性', () => {
  it('重命名只认一个名字，删除选中即可用', () => {
    expect(enabled('rename', ctx())).toBe(false);
    expect(enabled('rename', ctx({ sel: 1 }))).toBe(true);
    // 行内重命名一次只改一个名字，多选时不给假入口。
    expect(enabled('rename', ctx({ sel: 2 }))).toBe(false);
    expect(enabled('trash', ctx())).toBe(false);
    expect(enabled('trash', ctx({ sel: 2 }))).toBe(true);
  });

  it('复制/移动既要选中又要另一个面板', () => {
    expect(enabled('copyTo', ctx({ sel: 1 }))).toBe(false);
    expect(enabled('copyTo', ctx({ sel: 1, hasTarget: true }))).toBe(true);
    expect(enabled('moveTo', ctx({ hasTarget: true }))).toBe(false);
    expect(enabled('moveTo', ctx({ sel: 1, hasTarget: true }))).toBe(true);
  });

  it('分栏不限面板数，设置页不能分栏', () => {
    expect(enabled('splitRow', ctx())).toBe(true);
    expect(enabled('splitCol', ctx())).toBe(true);
    expect(enabled('splitRow', ctx({ page: page('list', 'settings') }))).toBe(false);
    expect(enabled('splitCol', ctx({ page: page('list', 'settings') }))).toBe(false);
  });

  it('设置页上目录类动作全部不可用，只剩窗口级动作', () => {
    const c = ctx({ page: page('list', 'settings'), sel: 3, hasTarget: true });
    for (const id of [
      'copyPath',
      'newFolder',
      'rename',
      'trash',
      'copyTo',
      'moveTo',
      'splitRow',
      'splitCol',
      'sort',
      'filter',
      'open',
      'openNewGroup',
      'openSplitRow',
      'openSplitCol',
      'copyName',
      'pinPath',
      'reveal',
      'terminal',
      'viewChoice',
      'sortChoice',
    ] as const) {
      expect(enabled(id, c)).toBe(false);
    }
    expect(enabled('hidden', c)).toBe(true);
    expect(enabled('help', c)).toBe(true);
  });

  it('标签菜单：打开/关闭两种状态的文案与开关', () => {
    expect(enabled('closeTab', ctx())).toBe(true);
    expect(enabled('closeTab', ctx({ open: false }))).toBe(false);
    expect(menuLabel('openTab', ctx())).toBe('切换到这个标签');
    expect(menuLabel('openTab', ctx({ open: false }))).toBe('在新面板区打开');
    expect(enabled('pinPage', ctx())).toBe(true);
    expect(enabled('pinPage', ctx({ page: { ...page(), pinned: true } }))).toBe(false);
    expect(enabled('unpinPage', ctx({ page: { ...page(), pinned: true } }))).toBe(true);
    expect(enabled('renamePin', ctx())).toBe(false);
    expect(enabled('renamePin', ctx({ page: { ...page(), pinned: true, pinPath: '/Users/ada/Desktop' } }))).toBe(true);
    expect(enabled('renamePin', ctx({ page: page('list', 'settings') }))).toBe(false);
  });

  it('只有一个面板时没有「单栏」', () => {
    expect(enabled('single', ctx())).toBe(false);
    expect(enabled('single', ctx({ panes: 2 }))).toBe(true);
  });
});

describe('菜单文案', () => {
  it('多选时带数量', () => {
    expect(menuLabel('trash', ctx({ sel: 3 }))).toBe('将 3 项移到废纸篓');
    expect(menuLabel('copyName', ctx({ sel: 2 }))).toBe('复制 2 个名称');
    expect(menuLabel('copyPath', ctx({ sel: 2 }))).toBe('复制 2 条路径');
  });

  it('隐藏文件是勾选项：菜单文案固定，勾选跟状态走', () => {
    expect(menuLabel('hidden', ctx())).toBe('显示隐藏文件');
    expect(ACTIONS.hidden.check?.(ctx())).toBe(false);
    expect(ACTIONS.hidden.check?.(ctx({ showHidden: true }))).toBe(true);
    // 工具栏按钮的 tooltip 仍然写明这一次点下去做什么。
    expect(actionLabel('hidden', ctx())).toBe('显示隐藏文件');
    expect(actionLabel('hidden', ctx({ showHidden: true }))).toBe('隐藏隐藏文件');
  });

  it('复制/移动到：工具栏写清对象，菜单里可以更短', () => {
    expect(actionLabel('copyTo', ctx())).toBe('复制到另一个面板');
    expect(menuLabel('copyTo', ctx({ sel: 1, hasTarget: true }))).toBe('复制到');
    expect(actionLabel('moveTo', ctx())).toBe('移动到另一个面板');
    expect(menuLabel('moveTo', ctx({ sel: 1, hasTarget: true }))).toBe('移动到');
  });
});

function toolbarCtx(over: Partial<ToolbarCtx> = {}): ToolbarCtx {
  return { ...ctx(), targets: [], defaultTarget: null, ...over };
}

describe('窗口工具栏', () => {
  it('焦点在非目录页上时只留窗口级动作，标题按页面种类给', () => {
    const agent = toolbarHTML(toolbarCtx({ page: page('list', 'agent') }));
    expect(agent).toContain('Agent');
    expect(agent).not.toContain('新建文件夹');
    const result = toolbarHTML(toolbarCtx({ page: page('list', 'result') }));
    expect(result).toContain('结果');
  });

  const toolbar = TOOLBAR_GROUPS.flat();

  it('五组：文件、搬运、分栏、打开、显示；⋯ 只放栏外动作', () => {
    for (const id of toolbar) expect(Object.keys(ACTIONS)).toContain(id);
    expect(toolbar).toEqual([
      'newFolder', 'rename', 'trash', 'copyPath',
      'copyTo', 'moveTo',
      'splitRow', 'splitCol',
      'openTerminal', 'openEditor', 'openAgent',
      'sort', 'hidden',
    ]);
    expect(MORE_ACTIONS).toEqual(['filter']);
    // 工具栏与 ⋯ 不重复：一个动作只有一个入口。
    for (const id of MORE_ACTIONS) expect(toolbar).not.toContain(id);
  });

  it('渲染出来的按钮都有图标；只在菜单里的动作不需要图标', () => {
    for (const id of [
      'newFolder', 'rename', 'trash', 'copyPath', 'copyTo', 'splitRow', 'splitCol',
      'openTerminal', 'openEditor', 'openAgent', 'toggleDark', 'sort', 'hidden',
    ] as const) {
      expect(ACTIONS[id].icon).toBeTypeOf('function');
    }
    expect(ACTIONS.open.icon).toBeUndefined();
    expect(ACTIONS.moveTo.icon).toBeUndefined();
    expect(ACTIONS.filter.icon).toBeUndefined();
  });

  it('打开组用当前选中的应用，没装编辑器时置灰', () => {
    const named = toolbarHTML(toolbarCtx({ terminal: 'iTerm2', editor: 'Visual Studio Code' }));
    expect(named).toContain('data-wact="openTerminal"');
    expect(named).toContain('title="在「iTerm2」中打开"');
    expect(named).toContain('data-wact="openEditor"');
    expect(named).toContain('title="在「Visual Studio Code」中打开"');
    expect(named).not.toMatch(/data-wact="openEditor"[^>]*disabled/);

    const noEditor = toolbarHTML(toolbarCtx({ terminal: 'Terminal' }));
    expect(noEditor).toMatch(/data-wact="openEditor"[^>]*disabled/);
    // 作用对象是当前目录，没有选中也能用。
    expect(noEditor).not.toMatch(/data-wact="openTerminal"[^>]*disabled/);
  });

  it('外观是主键切明暗 + 下拉菜单，图标跟着当前观感换', () => {
    const light = toolbarHTML(toolbarCtx());
    expect(light).toContain('data-wact="toggleDark"');
    expect(light).toContain('title="切换到暗色"');
    expect(light).toContain('data-wact="appearanceMenu"');
    const dark = toolbarHTML(toolbarCtx({ dark: true }));
    expect(dark).toContain('title="切换到亮色"');
  });

  it('搬运是一个带默认目标的控件，复制路径在文件组里', () => {
    const html = toolbarHTML(toolbarCtx({
      sel: 1,
      hasTarget: true,
      targets: [{ pageId: 'p2', label: '「Docs」' }],
      defaultTarget: 'p2',
    }));
    expect(html).toContain('data-wact="copyTo"');
    expect(html).toContain('data-wtarget="p2"');
    expect(html).toContain('title="复制到「Docs」 F5"');
    expect(html).toContain('data-wact="transfer"');
    expect(html).toContain('data-wact="copyPath"');
    expect(html).not.toContain('data-wact="filter"');
  });

  it('显示方式可读、排序带当前键与方向、隐藏文件是开关', () => {
    const html = toolbarHTML(toolbarCtx());
    expect(html).toContain('data-wview="list" aria-label="列表" title="列表" aria-pressed="true"');
    expect(html).toContain('data-wview="icons"');
    expect(html).toContain('title="排序：名称 ↑"');
    expect(html).toMatch(/data-wact="hidden"[^>]*aria-pressed="false"/);
    const on = toolbarHTML(toolbarCtx({ showHidden: true }));
    expect(on).toMatch(/data-wact="hidden"[^>]*aria-pressed="true"/);
    expect(on).toContain('title="隐藏隐藏文件 ⌘⇧."');
  });

  it('设置页只留隐藏文件、外观与 ⋯，不铺灰按钮', () => {
    const html = toolbarHTML(toolbarCtx({ page: page('list', 'settings') }));
    expect(html).toContain('设置页');
    expect(html).toContain('data-wact="hidden"');
    expect(html).toContain('data-wact="toggleDark"');
    expect(html).toContain('data-wact="appearanceMenu"');
    expect(html).toContain('data-wact="more"');
    expect(html).not.toContain('data-wact="newFolder"');
    expect(html).not.toContain('data-wact="splitRow"');
    expect(html).not.toContain('data-wact="copyPath"');
    expect(html).not.toContain('data-wact="openTerminal"');
  });

  it('工具栏自带分组竖线与 ⋯，禁用态落在按钮上', () => {
    const html = toolbarHTML(toolbarCtx());
    expect(html.split('class="wsep"')).toHaveLength(TOOLBAR_GROUPS.length);
    expect(html).toContain('data-wact="more"');
    expect(html).toMatch(/data-wact="rename"[^>]*title="重命名 ↵"[^>]*disabled/);
  });
});

describe('文件剪贴板', () => {
  it('没有选中就没有复制/剪切，剪贴板空就没有粘贴', () => {
    expect(ACTIONS.copyFiles.enabled(ctx({ sel: 0 }))).toBe(false);
    expect(ACTIONS.cutFiles.enabled(ctx({ sel: 0 }))).toBe(false);
    expect(ACTIONS.copyFiles.enabled(ctx({ sel: 2 }))).toBe(true);
    expect(ACTIONS.cutFiles.enabled(ctx({ sel: 2 }))).toBe(true);
    expect(ACTIONS.paste.enabled(ctx({ clip: 0 }))).toBe(false);
    expect(ACTIONS.paste.enabled(ctx({ clip: 1, sel: 0 }))).toBe(true);
  });

  it('设置页上三个动作都不可用，多选时文案带数量', () => {
    const settings = ctx({ page: page('list', 'settings'), sel: 3, clip: 2 });
    expect(ACTIONS.copyFiles.enabled(settings)).toBe(false);
    expect(ACTIONS.cutFiles.enabled(settings)).toBe(false);
    expect(ACTIONS.paste.enabled(settings)).toBe(false);
    expect(menuLabel('copyFiles', ctx({ sel: 3 }))).toBe('复制 3 项');
    expect(menuLabel('cutFiles', ctx({ sel: 1 }))).toBe('剪切');
    expect(menuLabel('paste', ctx({ clip: 4 }))).toBe('粘贴 4 项');
  });

  it('剪贴板动作不进工具栏', () => {
    const ids = TOOLBAR_GROUPS.flat();
    expect(ids).not.toContain('copyFiles');
    expect(ids).not.toContain('cutFiles');
    expect(ids).not.toContain('paste');
  });
});

describe('翻译入口的可用性', () => {
  it('要选中、要有能翻的文件、还要能力开着', () => {
    expect(enabled('translate', ctx({ sel: 1, translatable: 1 }))).toBe(true);
    expect(enabled('translate', ctx({ sel: 0, translatable: 0 }))).toBe(false);
    // 选中的是压缩包之类：白名单没命中，入口不出现。
    expect(enabled('translate', ctx({ sel: 1, translatable: 0 }))).toBe(false);
    expect(enabled('translate', ctx({ sel: 1, translatable: 1, translateEnabled: false }))).toBe(false);
    // 设置页与搜索态：页面本身就不是目录。
    expect(enabled('translate', ctx({ page: page('list', 'settings'), sel: 1, translatable: 1 }))).toBe(false);
  });
});
