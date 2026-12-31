import { afterEach, describe, expect, it } from 'vitest';
import {
  ACTIONS,
  actionLabel,
  darkIcon,
  darkLabel,
  menuLabel,
  renameBlockedInSearch,
  saveKeyTarget,
  toolbarHTML,
  type ActionCtx,
  type ToolbarCtx,
} from '../src/actions';
import { I } from '../src/icons';
import { store } from '../src/state';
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
    trash: false,
    sel: 0,
    clip: 0,
    hasTarget: false,
    showHidden: false,
  inspector: false,
    panes: 1,
    open: true,
    pinTaken: false,
    leadIsDir: true,
    leadIsText: false,
    search: false,
    translateEnabled: true,
    translatable: 0,
    terminal: '',
    editor: '',
    dark: false,
    theme: 'light',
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
    expect(enabled('compress', ctx({ sel: 1 }))).toBe(true);
    expect(enabled('extract', ctx({ sel: 1, leadIsArchive: true }))).toBe(true);
  });

  it('搜索态只挡目录结果的改名，文件结果照旧', () => {
    expect(renameBlockedInSearch(false, false)).toBe(false);
    expect(renameBlockedInSearch(false, true)).toBe(false);
    expect(renameBlockedInSearch(true, false)).toBe(false);
    expect(renameBlockedInSearch(true, true)).toBe(true);
  });

  it('键盘按当前条目、菜单按上下文 lead，两边各传自己的值', () => {
    // 搜索里 lead 是文件、当前条目是文件夹：键盘按条目挡，不被 lead 带偏；
    // 菜单仍按 lead 给出「重命名」，两者不是同一行时各管各的。
    expect(renameBlockedInSearch(true, true)).toBe(true);
    expect(enabled('rename', ctx({ sel: 1, search: true, leadIsDir: false }))).toBe(true);
    // 反过来：lead 是文件夹、当前条目是文件，菜单收起这项，键盘照改不误。
    expect(renameBlockedInSearch(true, false)).toBe(false);
    expect(enabled('rename', ctx({ sel: 1, search: true, leadIsDir: true }))).toBe(false);
  });

  it('废纸篓页不能新建、重命名、粘贴，只留还原 / 删除 / 清空', () => {
    const trash = ctx({ trash: true, sel: 1, clip: 2, hasTarget: true });
    expect(enabled('newFolder', trash)).toBe(false);
    expect(enabled('newFile', trash)).toBe(false);
    expect(enabled('rename', trash)).toBe(false);
    expect(enabled('paste', trash)).toBe(false);
    expect(enabled('compress', trash)).toBe(false);
    expect(enabled('extract', { ...trash, leadIsArchive: true })).toBe(false);
    expect(enabled('trash', trash)).toBe(false);
    expect(enabled('restore', trash)).toBe(true);
    expect(enabled('deleteNow', trash)).toBe(true);
    expect(enabled('emptyTrash', trash)).toBe(true);
    // 搬运仍按有没有可用目标判：目标列表里不会有废纸篓面板。
    expect(enabled('copyTo', trash)).toBe(true);
    expect(enabled('moveTo', trash)).toBe(true);
    expect(enabled('copyTo', { ...trash, hasTarget: false })).toBe(false);
    expect(enabled('moveTo', { ...trash, hasTarget: false })).toBe(false);
  });

  it('搜索态下按选中条目恢复文件动作，目录结果没有重命名', () => {
    const file = ctx({ search: true, sel: 1, leadIsDir: false });
    expect(enabled('rename', file)).toBe(true);
    expect(enabled('trash', file)).toBe(true);
    expect(enabled('copyFiles', file)).toBe(true);
    expect(enabled('cutFiles', file)).toBe(true);
    expect(enabled('copyTo', { ...file, hasTarget: true })).toBe(true);
    expect(enabled('copyPath', ctx({ search: true }))).toBe(true);
    // 编辑页有自己的路径，复制路径同样可用；没有路径的页面（便签 / 设置）不可用。
    expect(enabled('copyPath', ctx({ page: { ...page(), kind: 'editor', path: '/Users/ada/notes.md' } }))).toBe(true);
    expect(enabled('copyPath', ctx({ page: { ...page(), kind: 'scratch', path: '' } }))).toBe(false);
    expect(enabled('open', file)).toBe(true);
    // 目录结果能分栏、进终端，但改目录名会让它下面的结果行一起失效。
    const dir = ctx({ search: true, sel: 1, leadIsDir: true });
    expect(enabled('rename', dir)).toBe(false);
    expect(enabled('openSplitRow', dir)).toBe(true);
    // 以面板目录为目标的动作在搜索态不出现。
    expect(enabled('paste', ctx({ search: true, clip: 2 }))).toBe(false);
    expect(enabled('newFolder', ctx({ search: true }))).toBe(false);
    expect(enabled('newFile', ctx({ search: true }))).toBe(false);
    expect(enabled('filter', ctx({ search: true }))).toBe(false);
    // 空选中：依赖选中项的动作都不可用。
    const empty = ctx({ search: true });
    expect(enabled('trash', empty)).toBe(false);
    expect(enabled('copyFiles', empty)).toBe(false);
  });

  it('刷新只在目录页可用：不依赖选中项，搜索态也能重读', () => {
    expect(enabled('refresh', ctx())).toBe(true);
    expect(enabled('refresh', ctx({ sel: 3 }))).toBe(true);
    expect(enabled('refresh', ctx({ search: true }))).toBe(true);
    expect(enabled('refresh', ctx({ page: page('list', 'settings') }))).toBe(false);
    expect(enabled('refresh', ctx({ page: page('list', 'agent') }))).toBe(false);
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
      'newFile',
      'rename',
      'trash',
      'copyTo',
      'moveTo',
      'splitRow',
      'splitCol',
      'sort',
      'filter',
      'refresh',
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
    // 便签 / Hosts 这类工具页不可固定：固定路径是空的，重启也读不回来。
    expect(enabled('pinPage', ctx({ page: page('list', 'scratch') }))).toBe(false);
    expect(enabled('pinPage', ctx({ page: page('list', 'hosts') }))).toBe(false);
    expect(enabled('unpinPage', ctx({ page: { ...page(), pinned: true } }))).toBe(true);
    expect(enabled('renamePin', ctx())).toBe(false);
    expect(enabled('renamePin', ctx({ page: { ...page(), pinned: true, pinPath: '/Users/ada/Desktop' } }))).toBe(true);
    expect(enabled('renamePin', ctx({ page: page('list', 'settings') }))).toBe(false);
  });

  it('「将此路径固定」只认漂移中的目录固定标签', () => {
    const drifted = { ...page(), pinned: true, pinPath: '/Users/ada/Desktop', path: '/Users/ada/Desktop/docs' };
    expect(menuLabel('pinCurrent', ctx({ page: drifted }))).toBe('将此路径固定');
    expect(enabled('pinCurrent', ctx({ page: drifted }))).toBe(true);
    // 停在自己的固定路径：再固定是空操作。
    expect(enabled('pinCurrent', ctx({ page: { ...drifted, path: '/Users/ada/Desktop' } }))).toBe(false);
    // 该路径已被别的固定标签固定。
    expect(enabled('pinCurrent', ctx({ page: drifted, pinTaken: true }))).toBe(false);
    // 默认固定标签漂到别处照样能用：新建的是不带 origin 的普通固定标签，原标签不动。
    expect(enabled('pinCurrent', ctx({ page: { ...drifted, origin: 'place' } }))).toBe(true);
    expect(enabled('pinCurrent', ctx({ page: { ...drifted, origin: 'volume' } }))).toBe(true);
    // 临时标签走「固定到侧边栏」，不是这一项。
    expect(enabled('pinCurrent', ctx())).toBe(false);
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
  return { ...ctx(), targets: [], defaultTarget: null, agentEmpty: false, empty: false, ...over };
}

/** 工具栏上 data-wact 的顺序，就是眼睛看到的顺序。 */
function wacts(html: string): string[] {
  return [...html.matchAll(/data-wact="([A-Za-z-]+)"/g)].map((match) => match[1]);
}

// 目录页的五组 + 右端全局的「便签」「打开 Agent」；搜索不挂 data-wact。
const DIR_ORDER = [
  'newFolder', 'newFile', 'rename', 'trash', 'copyPath',
  'copyTo', 'transfer',
  'splitRow', 'splitCol',
  'openTerminal', 'openEditor',
  'refresh', 'sort', 'hidden', 'inspector',
  'openScratch', 'openAgent',
];

describe('废纸篓页的工具栏', () => {
  it('文件组换成 还原 / 立即删除 / 清空，新建与「移到废纸篓」都不出现', () => {
    const html = toolbarHTML(toolbarCtx({ trash: true, sel: 2 }));
    const order = wacts(html);
    expect(order.slice(0, 3)).toEqual(['restore', 'deleteNow', 'emptyTrash']);
    expect(order).not.toContain('newFolder');
    expect(order).not.toContain('newFile');
    expect(order).not.toContain('rename');
    expect(order).not.toContain('trash');
    expect(html).not.toMatch(/data-wact="(restore|deleteNow)"[^>]*disabled/);
  });

  it('没有选中项时还原与立即删除灰着；废纸篓空时清空也灰着', () => {
    const empty = toolbarHTML(toolbarCtx({ trash: true, sel: 0, empty: true }));
    for (const id of ['restore', 'deleteNow', 'emptyTrash']) {
      expect(empty).toMatch(new RegExp(`data-wact="${id}"[^>]*disabled`));
    }
  });

  it('别的目录页照旧是 新建 / 重命名 / 移到废纸篓 / 复制路径', () => {
    expect(wacts(toolbarHTML(toolbarCtx())).slice(0, 5)).toEqual([
      'newFolder',
      'newFile',
      'rename',
      'trash',
      'copyPath',
    ]);
  });
});

describe('窗口工具栏', () => {
  it('设置 / 文档 / 欢迎页没有专属动作：只剩身份与全局的便签 + 打开 Agent', () => {
    for (const kind of ['settings', 'doc', 'welcome'] as const) {
      const html = toolbarHTML(toolbarCtx({ page: page('list', kind) }));
      // 全局只剩「便签 + 打开 Agent」；文件类动作一个都不出现。
      expect(wacts(html)).toEqual(['openScratch', 'openAgent']);
      expect(html).not.toContain('data-wact="hidden"');
      expect(html).not.toContain('data-wact="inspector"');
      expect(html).not.toContain('新建文件夹');
    }
    expect(toolbarHTML(toolbarCtx({ page: page('list', 'agent') }))).toContain('Agent');
    expect(toolbarHTML(toolbarCtx({ page: page('list', 'translation') }))).toContain('结果');
    expect(toolbarHTML(toolbarCtx({ page: page('list', 'settings') }))).toContain('设置页');
  });

  it('非目录页按焦点给这一页自己的工具组：Agent / 结果 / 会话', () => {
    // Agent：刷新对话；对话里一条都没有时灰着（与原来面板头的判断同源）。
    const agent = toolbarHTML(toolbarCtx({ page: page('list', 'agent'), agentEmpty: true }));
    expect(wacts(agent)).toEqual(['agentnew', 'openScratch', 'openAgent']);
    expect(agent).toMatch(/data-wact="agentnew"[^>]*disabled/);
    expect(toolbarHTML(toolbarCtx({ page: page('list', 'agent') }))).not.toMatch(/data-wact="agentnew"[^>]*disabled/);
    // 结果：导出 / 复制全文 / 在 Finder 中显示。
    expect(wacts(toolbarHTML(toolbarCtx({ page: page('list', 'translation') })))).toEqual([
      'result-export',
      'result-copy',
      'result-reveal',
      'openScratch',
      'openAgent',
    ]);
    // 会话：新会话。
    expect(wacts(toolbarHTML(toolbarCtx({ page: page('list', 'sessions') })))).toEqual(['sessnew', 'openScratch', 'openAgent']);
  });

  it('编辑页的工具组按文件类型与状态给键：读不进来就不摆', () => {
    const editorPage = (path: string) => ({ ...page('list', 'editor'), path });
    const tools = { mode: 'edit' as const, dirty: true, outline: false };
    const md = toolbarHTML(toolbarCtx({ page: editorPage('/Users/ada/notes.md'), editorTools: tools }));
    // 保存 / 格式化 | 三态 ×3 / 大纲 / 演示，最后是全局的便签 + 打开 Agent。
    expect(wacts(md)).toEqual([
      'ed-save', 'ed-format', 'ed-mode', 'ed-mode', 'ed-mode', 'ed-outline', 'ed-demo', 'openScratch', 'openAgent',
    ]);
    expect(md).not.toMatch(/data-wact="ed-save"[^>]*disabled/);
    // 正文没改动：保存灰着。
    const saved = toolbarHTML(toolbarCtx({ page: editorPage('/Users/ada/notes.md'), editorTools: { ...tools, dirty: false } }));
    expect(saved).toMatch(/data-wact="ed-save"[^>]*disabled/);
    // 预览态是只读的：格式化还在原位，只是灰着（藏起来会让后面的键挪位、整条工具栏抖）。
    const preview = toolbarHTML(toolbarCtx({ page: editorPage('/Users/ada/notes.md'), editorTools: { ...tools, mode: 'preview', outline: true } }));
    expect(wacts(preview)).toEqual(wacts(md));
    expect(preview).toMatch(/data-wact="ed-format"[^>]*disabled/);
    expect(preview).toMatch(/data-wact="ed-outline"[^>]*aria-pressed="true"/);
    // 纯文本只有保存；JSON 有格式化，但没有三态 / 大纲 / 演示。
    expect(wacts(toolbarHTML(toolbarCtx({ page: editorPage('/Users/ada/a.txt'), editorTools: tools })))).toEqual(['ed-save', 'openScratch', 'openAgent']);
    expect(wacts(toolbarHTML(toolbarCtx({ page: editorPage('/Users/ada/a.json'), editorTools: tools })))).toEqual(['ed-save', 'ed-format', 'openScratch', 'openAgent']);
    // 还在读 / 读不进来：只剩全局那两枚。
    expect(wacts(toolbarHTML(toolbarCtx({ page: editorPage('/Users/ada/notes.md') })))).toEqual(['openScratch', 'openAgent']);
  });

  it('非目录页的身份按页面种类取，不落到「设置页」兜底', () => {
    const identity = (over: Partial<Page>) => {
      const html = toolbarHTML(toolbarCtx({ page: { ...page(), ...over } }));
      return /<span class="tb-ctx"[^>]*>(.+?)<\/span>/.exec(html)?.[1] ?? '';
    };
    // 编辑页认文件名，与状态区、侧栏标签同一个名字。
    expect(identity({ kind: 'editor', path: '/Users/ada/notes.md' })).toContain('notes.md');
    expect(identity({ kind: 'editor', path: '/Users/ada/notes.md' })).not.toContain('设置页');
    // 文档页按页认（帮助与更新日志是一页的两篇，名字不跟着当前那一篇变），会话页认自己。
    expect(identity({ kind: 'doc', doc: 'help' })).toContain('帮助');
    expect(identity({ kind: 'doc', doc: 'changelog' })).toContain('帮助');
    expect(identity({ kind: 'sessions' })).toContain('会话');
    for (const kind of ['editor', 'doc', 'sessions'] as const) {
      expect(identity({ kind })).not.toContain('设置页');
    }
  });

  it('目录页五组：文件、搬运、分栏、打开、显示；简介在显示组尾部，栏尾不再有窗口级按钮', () => {
    const html = toolbarHTML(toolbarCtx());
    expect(wacts(html)).toEqual(DIR_ORDER);
    for (const id of DIR_ORDER) {
      if (id === 'transfer' || id === 'openScratch') continue;
      expect(Object.keys(ACTIONS)).toContain(id);
    }
    // 刷新在显示组最前，简介在最后：刷新 → 视图 → 排序 → 隐藏文件 → 简介；打开 Agent 在右端全局簇里。
    const ids = wacts(html);
    expect(ids.indexOf('inspector')).toBe(ids.indexOf('hidden') + 1);
    expect(ids.at(-1)).toBe('openAgent');
    // ⋯ 与外观都从栏尾撤了：过滤走 / 与列表头，明暗走侧栏底部。
    expect(html).not.toContain('data-wact="more"');
    expect(html).not.toContain('data-wact="toggleDark"');
    expect(html).not.toContain('data-wact="appearanceMenu"');
  });


  it('每个动作都有图标：工具栏按钮与右键菜单行取同一枚', () => {
    // 右键菜单整列画行首图标，动作表漏一枚就是菜单里一行有一行没有。
    const bare = Object.keys(ACTIONS).filter((id) => !ACTIONS[id as keyof typeof ACTIONS].icon);
    expect(bare).toEqual([]);
  });

  it('打开组用当前选中的应用，没装编辑器时置灰', () => {
    const named = toolbarHTML(toolbarCtx({ terminal: 'iTerm2', editor: 'Visual Studio Code' }));
    expect(named).toContain('data-wact="openTerminal"');
    expect(named).toContain('data-tip="在「iTerm2」中打开"');
    expect(named).toContain('data-wact="openEditor"');
    expect(named).toContain('data-tip="在「Visual Studio Code」中打开"');
    expect(named).not.toMatch(/data-wact="openEditor"[^>]*disabled/);

    const noEditor = toolbarHTML(toolbarCtx({ terminal: 'Terminal' }));
    expect(noEditor).toMatch(/data-wact="openEditor"[^>]*disabled/);
    // 作用对象是当前目录，没有选中也能用。
    expect(noEditor).not.toMatch(/data-wact="openTerminal"[^>]*disabled/);
  });

  it('跟随系统时主键换对半圆，tooltip 写明当前观感与这一下切到哪', () => {
    // 外观控件在侧栏底部，文案与图标由 darkLabel / darkIcon 出，工具栏与侧栏共用这一份。
    // 只靠太阳/月亮看不出自己是 auto，图标必须换；两档自己的图标不变。
    expect(darkIcon(true, 'system')).toBe(I.auto);
    expect(darkIcon(false, 'system')).toBe(I.auto);
    expect(darkIcon(false, 'light')).toBe(I.sun);
    expect(darkIcon(true, 'dark')).toBe(I.moon);
    expect(darkLabel(true, 'system')).toBe('跟随系统（当前暗色）· 点击切到亮色');
    expect(darkLabel(false, 'system')).toBe('跟随系统（当前亮色）· 点击切到暗色');
    expect(darkLabel(true, 'dark')).toBe('切换到亮色');
    expect(darkLabel(false, 'light')).toBe('切换到暗色');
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
    expect(html).toContain('data-tip="复制到「Docs」 F5"');
    expect(html).toContain('data-wact="transfer"');
    expect(html).toContain('data-wact="copyPath"');
    expect(html).not.toContain('data-wact="filter"');
  });

  it('显示方式可读、排序带当前键与方向、隐藏文件是开关', () => {
    const html = toolbarHTML(toolbarCtx());
    expect(html).toContain('data-wview="list" aria-label="列表" data-tip="列表" aria-pressed="true"');
    expect(html).toContain('data-wview="icons"');
    // 两段里恰好一枚亮着：.seg 的选中态只认 class="on"，漏了就像两个都按着。
    expect(html.match(/class="on"/g)).toHaveLength(1);
    const icons = toolbarHTML(toolbarCtx({ page: page('icons') }));
    expect(icons).toMatch(/data-wview="icons"[^>]*class="on"/);
    expect(icons).toMatch(/data-wview="list"[^>]*aria-pressed="false"/);
    expect(html).toContain('data-tip="排序：名称 ↑"');
    expect(html).toMatch(/data-wact="hidden"[^>]*aria-pressed="false"/);
    const on = toolbarHTML(toolbarCtx({ showHidden: true }));
    expect(on).toMatch(/data-wact="hidden"[^>]*aria-pressed="true"/);
    expect(on).toContain('data-tip="隐藏隐藏文件 ⌘⇧."');
  });

  it('目录页才出现简介开关，按下态跟抽屉走', () => {
    const off = toolbarHTML(toolbarCtx());
    expect(off).toMatch(/data-wact="inspector"[^>]*aria-pressed="false"/);
    expect(off).toContain('data-tip="显示简介 ⌘I"');
    const on = toolbarHTML(toolbarCtx({ inspector: true }));
    expect(on).toMatch(/data-wact="inspector"[^>]*aria-pressed="true"/);
    expect(on).toContain('data-tip="收起简介 ⌘I"');
  });

  it('工具栏五组 + 右端「便签 + Agent」一个胶囊 + 搜索，最左是展开按钮', () => {
    const html = toolbarHTML(toolbarCtx());
    // 分隔不再靠 1px 竖线：组身由 .tg 胶囊负责，组里只装自己的按钮。
    expect(html).not.toContain('wsep');
    // 收起态的展开按钮排在所有组之前（展开态靠 CSS 藏起它，DOM 里一直在）。
    expect(html.startsWith('<button class="wt tbrail" data-act="rail"')).toBe(true);
    const groups = html.split('<div class="tg').slice(1);
    // 五组 + 便签/Agent + 末尾那枚搜索胶囊。
    expect(groups).toHaveLength(7);
    // 文件(5) / 搬运(2) / 分栏(2) / 打开(2：终端、编辑器) / 显示(4；显示方式在 .seg 里，不算 wact) / 便签+Agent(2) / 搜索(0)。
    expect(groups.map((g) => (g.match(/data-wact=/g) ?? []).length)).toEqual([5, 2, 2, 2, 4, 2, 0]);
    // 窄窗让位的钩子：整组按 data-g 退场；右端那组叫 window，没有任何容器查询按它退场，搜索不挂 data-g。
    expect(groups.map((g) => (/data-g="([a-z]+)"/.exec(g) ?? [])[1])).toEqual(['file', 'move', 'split', 'open', 'view', 'window', undefined]);
    // 最右一簇是「便签 + Agent」再靠一枚搜索：靠 .tb-right 的 margin-left:auto 贴右缘。
    expect(html).toContain('<div class="tb-right">');
    expect(groups[5]).toContain('data-wact="openScratch"');
    expect(groups[5]).toContain('data-wact="openAgent"');
    expect(groups[6]).toContain('data-act="search"');
    expect(groups[6]).toContain('<kbd>⇧⇧</kbd>');
    expect(html).toMatch(/data-wact="rename"[^>]*data-tip="重命名 ↵"[^>]*disabled/);
    // 气泡一律走 data-tip：留 title 会跟系统那一秒多的原生提示打架。
    expect(html).not.toContain(' title="');
  });

  it('非目录页也保留展开按钮、便签、打开 Agent 与搜索', () => {
    const html = toolbarHTML(toolbarCtx({ page: page('list', 'settings') }));
    expect(html).toContain('class="tb-ctx"');
    expect(html).toContain('data-act="rail"');
    expect(html).toContain('data-act="search"');
    expect(wacts(html)).toEqual(['openScratch', 'openAgent']);
  });
});

describe('工具栏自定义', () => {
  afterEach(() => {
    store.toolbar = {};
  });

  it('组顺序与组内顺序按差量生效；一项不剩的组整组不画', () => {
    store.toolbar = {
      dir: {
        groups: ['view', 'file', 'move', 'split', 'open'],
        order: { view: ['inspector', 'refresh', 'viewSeg', 'sort', 'hidden'] },
        hidden: ['refresh', 'sort', 'hidden', 'inspector', 'viewSeg'],
      },
    };
    const html = toolbarHTML(toolbarCtx());
    const groups = [...html.matchAll(/data-g="([a-z]+)"/g)].map((match) => match[1]);
    expect(groups).toEqual(['file', 'move', 'split', 'open', 'window']);
    expect(html).not.toContain('data-wact="inspector"');
  });

  it('收起某一页全部工具：留一枚可点的空态入口', () => {
    store.toolbar = {
      dir: {
        hidden: [
          'newFolder', 'newFile', 'rename', 'trash', 'copyPath',
          'transfer',
          'splitRow', 'splitCol',
          'openTerminal', 'openEditor',
          'refresh', 'viewSeg', 'sort', 'hidden', 'inspector',
        ],
      },
    };
    const html = toolbarHTML(toolbarCtx());
    expect(html).toContain('data-act="edit"');
    expect(wacts(html)).toEqual(['openScratch', 'openAgent']);
  });

  it('编辑页收起演示，其他编辑键照旧', () => {
    store.toolbar = { editor: { hidden: ['ed-demo'] } };
    const tools = { mode: 'edit' as const, dirty: true, outline: false };
    const html = toolbarHTML(
      toolbarCtx({ page: { ...page('list', 'editor'), path: '/Users/ada/notes.md' }, editorTools: tools }),
    );
    expect(wacts(html)).not.toContain('ed-demo');
    expect(wacts(html)).toContain('ed-outline');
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
    const ids = DIR_ORDER;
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

describe('⌘S 按焦点页分流', () => {
  it('编辑页存盘、结果页导出、Hosts / Shell 保存，其余（含便签与目录页）收起侧栏', () => {
    expect(saveKeyTarget('editor')).toBe('save');
    expect(saveKeyTarget('translation')).toBe('export');
    expect(saveKeyTarget('hosts')).toBe('hosts');
    expect(saveKeyTarget('shell')).toBe('shell');
    for (const kind of ['dir', 'settings', 'sessions', 'agent', 'doc', 'welcome', 'scratch', undefined] as const) {
      expect(saveKeyTarget(kind)).toBe('rail');
    }
  });
});
