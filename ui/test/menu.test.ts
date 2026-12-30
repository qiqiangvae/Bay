import { describe, expect, it } from 'vitest';
import {
  commandNodes,
  paneMenu,
  rowMenu,
  sortItems,
  tabMenu,
  transferMenu,
  viewItems,
  workspaceMenu,
  type MenuContext,
  type MenuNode,
  type MenuTarget,
} from '../src/menu';
import { isTextName } from '../src/textfile';
import type { Entry, Page } from '../src/types';

function page(over: Partial<Page> = {}): Page {
  return {
    id: 'p1',
    kind: 'dir',
    path: '/Users/ada/Desktop',
    pinned: false,
    pinPath: '',
    hist: ['/Users/ada/Desktop'],
    idx: 0,
    mode: 'list',
    sort: { key: 'name', dir: 1 },
    ...over,
  };
}

function entry(name: string, kind: Entry['kind'] = 'file'): Entry {
  return {
    name,
    path: `/Users/ada/Desktop/${name}`,
    kind,
    size: 0,
    mtimeMs: 0,
  bornMs: 0,
    ext: null,
    isHidden: false,
    isBundle: false,
    symlinkTarget: null,
    targetIsDir: false,
    readonly: false,
  };
}

function target(label: string, pageId: string): MenuTarget {
  return { pageId, label: `「${label}」`, path: `/tmp/${label}` };
}

function ctx(over: Partial<MenuContext> = {}): MenuContext {
  return {
    page: page(),
    trash: false,
    sel: 1,
    clip: 0,
    open: true,
    pinTaken: false,
    panes: 1,
    showHidden: false,
  inspector: false,
    terminal: '',
    editor: '',
    dark: false,
    theme: 'light',
    targets: [],
    search: false,
    translateEnabled: true,
    translatable: 0,
    quickLangs: ['zh-Hans', 'en', 'ja'],
    // 菜单只看这个布尔值；测试里按老的文本白名单口径算，免得每条都写一遍。
    leadEdits: over.lead ? isTextName(over.lead.name) : false,
    ...over,
  };
}

function labels(nodes: MenuNode[]): string[] {
  return nodes.map((node) => ('sep' in node ? '—' : node.label));
}

function submenu(nodes: MenuNode[], label: string): MenuNode[] {
  const node = nodes.find((item) => !('sep' in item) && item.label === label);
  if (!node || 'sep' in node || !node.sub) return [];
  return node.sub;
}

describe('废纸篓', () => {
  it('行菜单换成 还原 / 立即删除，不给「移到废纸篓」', () => {
    const nodes = rowMenu(ctx({ trash: true, lead: entry('a.txt') }));
    const names = nodes.map((node) => ('sep' in node ? '—' : node.label));
    expect(names).toContain('还原');
    expect(names).toContain('立即删除');
    expect(names).not.toContain('移到废纸篓');
  });

  it('别的目录的行菜单照旧只有「移到废纸篓」', () => {
    const nodes = rowMenu(ctx({ lead: entry('a.txt') }));
    const names = nodes.map((node) => ('sep' in node ? '—' : node.label));
    expect(names).toContain('移到废纸篓');
    expect(names).not.toContain('还原');
  });

  it('面板菜单给「清空废纸篓」，别的目录没有', () => {
    const inTrash = paneMenu(ctx({ trash: true })).map((node) => ('sep' in node ? '—' : node.label));
    expect(inTrash).toContain('清空废纸篓');
    const plain = paneMenu(ctx()).map((node) => ('sep' in node ? '—' : node.label));
    expect(plain).not.toContain('清空废纸篓');
  });

  it('废纸篓页的菜单与命令表都藏掉新建 / 重命名 / 粘贴', () => {
    const c = ctx({ trash: true, sel: 1, clip: 2 });
    const pane = labels(paneMenu(c));
    expect(pane).not.toContain('粘贴');
    expect(pane).not.toContain('粘贴 2 项');
    expect(pane).not.toContain('新建文件');
    expect(pane).not.toContain('新建文件夹');
    expect(labels(rowMenu(ctx({ trash: true, sel: 1, clip: 2, lead: entry('a.txt') })))).not.toContain('重命名');
    expect(commandNodes(c, ['newFile', 'newFolder', 'rename', 'paste'])).toEqual([]);
    // 别的目录照旧有这些入口。
    expect(commandNodes(ctx({ clip: 2 }), ['newFile', 'newFolder', 'rename', 'paste']).map((node) => node.id)).toEqual([
      'newFile',
      'newFolder',
      'rename',
      'paste',
    ]);
  });

  it('废纸篓页的菜单与命令表都藏掉压缩 / 解压', () => {
    const lead = entry('a.zip');
    const inTrash = labels(rowMenu(ctx({ trash: true, sel: 1, lead })));
    expect(inTrash).not.toContain('压缩「a.zip」');
    expect(inTrash).not.toContain('解压到此处');
    expect(commandNodes(ctx({ trash: true, sel: 1, lead }), ['compress', 'extract'])).toEqual([]);
    const plain = labels(rowMenu(ctx({ sel: 1, lead })));
    expect(plain).toContain('压缩「a.zip」');
    expect(plain).toContain('解压到此处');
  });
});

describe('行菜单', () => {
  it('选中项能整批存进暂存区；非目录页不给', () => {
    expect(labels(rowMenu(ctx({ lead: entry('a.txt') })))).toContain('存储到暂存区');
    expect(labels(rowMenu(ctx({ lead: entry('a.txt'), sel: 3 })))).toContain('存储 3 项到暂存区');
    expect(labels(rowMenu(ctx({ lead: entry('a.txt'), page: page({ kind: 'settings' }) })))).not.toContain('存储到暂存区');
  });

  it('只有一个面板时没有复制/移动，末组是废纸篓', () => {
    const text = labels(rowMenu(ctx({ lead: entry('a.txt') })));
    expect(text[0]).toBe('打开');
    expect(text).not.toContain('复制到');
    expect(text).not.toContain('移动到');
    expect(text).toContain('重命名');
    expect(text).toContain('复制名称');
    expect(text).toContain('复制路径');
    expect(text).toContain('在 Finder 中显示');
    expect(text[text.length - 1]).toBe('移到废纸篓');
    // 危险动作单独一组。
    expect(text[text.length - 2]).toBe('—');
  });

  it('文件行没有分栏打开与终端；文本类可以固定，二进制不行', () => {
    const fileText = labels(rowMenu(ctx({ lead: entry('a.txt') })));
    expect(fileText).not.toContain('在新面板区中打开');
    expect(fileText).not.toContain('在右侧分栏中打开');
    // 固定文件与固定文件夹同一个入口：只有文本类能被固定（写进的是编辑面板）。
    expect(fileText).toContain('固定到侧边栏');
    expect(labels(rowMenu(ctx({ lead: entry('a.zip') })))).not.toContain('固定到侧边栏');
    expect(fileText).not.toContain('在终端中打开');
    expect(fileText).toContain('打开');
    const dirText = labels(rowMenu(ctx({ lead: entry('src', 'dir') })));
    expect(dirText).toContain('在新面板区中打开');
    expect(dirText).toContain('在右侧分栏中打开');
    expect(dirText).toContain('固定到侧边栏');
    // 没探测到终端时退回通用文案；选过终端就写清是哪一个。
    expect(dirText).toContain('在终端中打开');
    expect(labels(rowMenu(ctx({ lead: entry('src', 'dir'), terminal: 'iTerm2' })))).toContain('在「iTerm2」中打开');
  });

  it('打开与打开方式之间只夹着文本类的「用 Bay 编辑」', () => {
    const text = labels(rowMenu(ctx({ lead: entry('a.txt') })));
    expect(text[text.indexOf('打开') + 1]).toBe('用 Bay 编辑');
    expect(text[text.indexOf('打开') + 2]).toBe('打开方式');
    // 目录与二进制文件没有编辑这一项：菜单里不该出现它。
    expect(labels(rowMenu(ctx({ lead: entry('a.zip') })))).not.toContain('用 Bay 编辑');
    // 打开只认单选，打开方式可以一次交给应用多个条目。
    expect(labels(rowMenu(ctx({ lead: entry('a.txt'), sel: 3 })))).toContain('打开方式');
  });

  it('压缩进菜单；解压只对单个压缩包出现', () => {
    const plain = labels(rowMenu(ctx({ lead: entry('a.txt') })));
    expect(plain).toContain('压缩「a.txt」');
    expect(plain).not.toContain('解压到此处');
    const zip = labels(rowMenu(ctx({ lead: entry('设计稿.zip') })));
    expect(zip).toContain('压缩「设计稿.zip」');
    expect(zip).toContain('解压到此处');
    const multi = labels(rowMenu(ctx({ lead: entry('设计稿.zip'), sel: 2 })));
    expect(multi).toContain('压缩 2 项');
    expect(multi).not.toContain('解压到此处');
  });

  it('设置页没有行菜单动作，打开方式也不出现', () => {
    const text = labels(rowMenu(ctx({ page: page({ kind: 'settings' }), lead: entry('a.txt') })));
    expect(text).not.toContain('打开方式');
  });

  it('多选时没有单目标动作，只剩批量动作', () => {
    const text = labels(rowMenu(ctx({ lead: entry('a.txt'), sel: 3 })));
    expect(text).not.toContain('打开');
    expect(text).not.toContain('在右侧分栏中打开');
    expect(text).toContain('复制 3 个名称');
    expect(text).toContain('将 3 项移到废纸篓');
  });

  it('一个目标折叠成一步，多个目标展开子菜单', () => {
    const one = labels(rowMenu(ctx({ lead: entry('a.txt'), targets: [target('Docs', 'p2')] })));
    expect(one).toContain('复制到「Docs」');
    expect(one).toContain('移动到「Docs」');

    const many = rowMenu(
      ctx({ lead: entry('a.txt'), targets: [target('Docs', 'p2'), target('Desk', 'p3')] }),
    );
    expect(labels(many)).toContain('复制到');
    expect(labels(submenu(many, '复制到'))).toEqual(['「Docs」', '「Desk」']);
    expect(labels(submenu(many, '移动到'))).toEqual(['「Docs」', '「Desk」']);
  });

  it('多选时没有重命名，删除与复制名称带数量', () => {
    const text = labels(rowMenu(ctx({ lead: entry('a.txt'), sel: 3 })));
    expect(text).not.toContain('重命名');
    expect(text).toContain('复制 3 个名称');
    expect(text).toContain('将 3 项移到废纸篓');
  });

  it('搜索态的行菜单照常出现，目录结果没有重命名', () => {
    const file = labels(rowMenu(ctx({ search: true, lead: entry('a.txt') })));
    expect(file).toContain('打开');
    expect(file).toContain('复制');
    expect(file).toContain('重命名');
    expect(file).toContain('复制路径');
    expect(file[file.length - 1]).toBe('移到废纸篓');
    const dir = labels(rowMenu(ctx({ search: true, lead: entry('src', 'dir') })));
    expect(dir).not.toContain('重命名');
    expect(dir).toContain('在右侧分栏中打开');
    expect(dir).toContain('固定到侧边栏');
  });

  it('搜索结果来自别的目录时，菜单参数用条目自己的路径', () => {
    const deep: Entry = { ...entry('b.txt'), path: '/Users/ada/Desktop/sub/b.txt' };
    const nodes = rowMenu(ctx({ search: true, lead: deep }));
    const reveal = nodes.find((node) => !('sep' in node) && node.label === '在 Finder 中显示');
    expect(reveal && !('sep' in reveal) ? reveal.arg : null).toBe('/Users/ada/Desktop/sub/b.txt');
  });

  it('搜索态的面板空白没有粘贴与新建', () => {
    const text = labels(paneMenu(ctx({ search: true, clip: 2 })));
    expect(text).not.toContain('粘贴');
    expect(text).not.toContain('新建文件夹');
    expect(text).not.toContain('新建文件');
    expect(text).toContain('显示方式');
    expect(text).toContain('在 Finder 中显示');
  });

  it('新建文件紧挨在新建文件夹上面，⌘N 与 ⌘⇧N 各挂一条', () => {
    const nodes = paneMenu(ctx());
    const text = labels(nodes);
    expect(text.indexOf('新建文件')).toBe(text.indexOf('新建文件夹') - 1);
    const item = nodes.find((node) => !('sep' in node) && node.label === '新建文件');
    expect(item && !('sep' in item) && item.hint).toBe('⌘N');
  });

  it('菜单项带着绝对路径参数，执行方不用再拼目录', () => {
    const nodes = rowMenu(ctx({ lead: entry('src', 'dir') }));
    const reveal = nodes.find((node) => !('sep' in node) && node.label === '在 Finder 中显示');
    expect(reveal && !('sep' in reveal) ? reveal.arg : null).toBe('/Users/ada/Desktop/src');
    const split = nodes.find((node) => !('sep' in node) && node.label === '在右侧分栏中打开');
    expect(split && !('sep' in split) ? split.arg : null).toBe('/Users/ada/Desktop/src');
  });
});

describe('面板菜单', () => {
  it('刷新在视图组最前，带 ⌘R；行菜单与标签菜单不给这一项', () => {
    const nodes = paneMenu(ctx());
    const text = labels(nodes);
    expect(text).toContain('刷新');
    const refresh = nodes.find((node) => !('sep' in node) && node.label === '刷新');
    expect(refresh && !('sep' in refresh) && refresh.hint).toBe('⌘R');
    // 刷新是视图组第一项，紧跟显示方式。
    expect(text[text.indexOf('刷新') + 1]).toBe('显示方式');
    // 搜索态同样给刷新：重跑同一条搜索。
    expect(labels(paneMenu(ctx({ search: true })))).toContain('刷新');
    // 刷新的对象是「这块列表」：行菜单与标签菜单不给。
    expect(labels(rowMenu(ctx({ lead: entry('a.txt') })))).not.toContain('刷新');
    expect(labels(tabMenu(ctx()))).not.toContain('刷新');
  });

  it('单面板没有单栏，但有排序/显示子菜单与隐藏文件勾选', () => {
    const nodes = paneMenu(ctx({ panes: 1 }));
    const text = labels(nodes);
    expect(text).not.toContain('单栏');
    expect(text).toContain('显示方式');
    expect(text).toContain('排序方式');
    expect(text).toContain('显示隐藏文件');
    expect(labels(submenu(nodes, '显示方式'))).toEqual(['列表', '图标', '分栏']);
    expect(labels(submenu(nodes, '排序方式'))).toEqual([
      '名称',
      '修改日期',
      '创建日期',
      '大小',
      '种类',
      '扩展名',
      '—',
      '升序',
      '降序',
    ]);
  });

  it('非目录页只留面板级动作（新建面板区不再要求目录页）', () => {
    const text = labels(paneMenu(ctx({ page: page({ kind: 'settings', path: '' }), open: true, panes: 2 })));
    expect(text).toEqual(['新建面板区', '单栏', '—', '关闭标签', '—', '帮助与快捷键', '更新日志']);
    // Agent 页多一条「所有会话…」，其余与同一条规则一致：只留面板级动作，不出现目录类动作。
    const agentText = labels(paneMenu(ctx({ page: page({ kind: 'agent', path: '', hist: [] }), open: true, panes: 2 })));
    expect(agentText).toEqual(['所有会话…', '新建面板区', '单栏', '—', '关闭标签', '—', '帮助与快捷键', '更新日志']);
    expect(agentText).not.toContain('粘贴');
    const resultText = labels(paneMenu(ctx({ page: page({ kind: 'translation', path: '', hist: [] }), open: true, panes: 2 })));
    expect(resultText).not.toContain('显示方式');
  });

  it('编辑页的格式化为 Markdown 与 JSON 各叫各的名字，预览态与纯文本不给', () => {
    const editor = (path: string, editorMode: Page['editorMode'] = 'edit') =>
      labels(paneMenu(ctx({ page: page({ kind: 'editor', path, editorMode }), open: true })));
    expect(editor('/Users/ada/notes.md')).toContain('格式化 Markdown');
    expect(editor('/Users/ada/a.json')).toContain('格式化 JSON');
    expect(editor('/Users/ada/a.json')).not.toContain('格式化 Markdown');
    // 预览态是只读的；纯文本没有格式化。
    expect(editor('/Users/ada/notes.md', 'preview')).not.toContain('格式化 Markdown');
    expect(editor('/Users/ada/a.txt')).not.toContain('格式化');
  });
});

describe('工具栏搬运下拉', () => {
  it('每个目标一条：复制一组、移动一组，文案带目标名', () => {
    const nodes = transferMenu(ctx({ targets: [target('Docs', 'p2'), target('Desk', 'p3')] }));
    expect(labels(nodes)).toEqual([
      '复制到「Docs」',
      '复制到「Desk」',
      '—',
      '移动到「Docs」',
      '移动到「Desk」',
    ]);
  });

  it('没有选中项时为空（主键与下拉都禁用）', () => {
    expect(transferMenu(ctx({ sel: 0, targets: [target('Docs', 'p2')] }))).toEqual([]);
  });
});

describe('标签菜单', () => {
  it('关闭的标签文案是「在新面板区打开」且没有关闭项', () => {
    const text = labels(tabMenu(ctx({ open: false })));
    expect(text).toContain('在新面板区打开');
    expect(text).not.toContain('关闭标签');
    expect(text).not.toContain('取消固定');
  });

  it('未固定的普通标签：多一项「固定到侧边栏」，排在关闭标签之前', () => {
    const text = labels(tabMenu(ctx({ open: true })));
    expect(text).toContain('固定到侧边栏');
    expect(text.indexOf('固定到侧边栏')).toBeLessThan(text.indexOf('关闭标签'));
  });

  it('未固定的编辑页标签也能固定（固定成它自己的编辑器）', () => {
    const file = page({ kind: 'editor', path: '/Users/ada/todo.md' });
    expect(labels(tabMenu(ctx({ page: file })))).toContain('固定到侧边栏');
  });

  it('打开的固定标签：切换 + 重命名 + 取消固定 + 关闭标签', () => {
    const text = labels(tabMenu(ctx({ open: true, page: page({ pinned: true, pinPath: '/Users/ada/Desktop' }) })));
    expect(text).toContain('切换到这个标签');
    expect(text).toContain('重命名');
    expect(text).toContain('取消固定');
    expect(text).toContain('关闭标签');
    expect(text).not.toContain('固定到侧边栏');
  });

  it('固定住的编辑页同样有重命名与取消固定（它就是一块编辑器）', () => {
    const file = page({ kind: 'editor', pinned: true, path: '/Users/ada/todo.md', pinPath: '/Users/ada/todo.md' });
    const text = labels(tabMenu(ctx({ page: file })));
    expect(text).toContain('重命名');
    expect(text).toContain('取消固定');
    expect(text).toContain('关闭标签');
  });

  it('行菜单：路径已被固定过时不再给固定项', () => {
    const text = labels(rowMenu(ctx({ lead: entry('a.txt'), pinTaken: true })));
    expect(text).not.toContain('固定到侧边栏');
  });

  it('临时标签没有重命名固定标签的入口', () => {
    expect(labels(tabMenu(ctx({ open: true })))).not.toContain('重命名');
  });

  it('漂移中的固定标签多一项「将此路径固定」，排在重命名之后', () => {
    const drifted = page({ pinned: true, pinPath: '/Users/ada/Desktop', path: '/Users/ada/Desktop/docs' });
    const text = labels(tabMenu(ctx({ page: drifted })));
    expect(text).toContain('将此路径固定');
    expect(text.indexOf('将此路径固定')).toBeGreaterThan(text.indexOf('重命名'));
    expect(text.indexOf('将此路径固定')).toBeLessThan(text.indexOf('取消固定'));
  });

  it('停在固定路径 / 路径已被固定：都不给「将此路径固定」', () => {
    const same = page({ pinned: true, pinPath: '/Users/ada/Desktop' });
    expect(labels(tabMenu(ctx({ page: same })))).not.toContain('将此路径固定');
    const drifted = page({ pinned: true, pinPath: '/Users/ada/Desktop', path: '/Users/ada/Desktop/docs' });
    expect(labels(tabMenu(ctx({ page: drifted, pinTaken: true })))).not.toContain('将此路径固定');
  });

  it('默认固定标签漂到别处也给「将此路径固定」（新建的是普通固定标签）', () => {
    const place = page({ pinned: true, pinPath: '/Users/ada/Desktop', path: '/Users/ada/Desktop/docs', origin: 'place' });
    expect(labels(tabMenu(ctx({ page: place })))).toContain('将此路径固定');
  });

  it('卷标签没有取消固定（取消固定留不住，下次挂载还会回来）', () => {
    const volume = page({ pinned: true, path: '/Volumes/备份盘', pinPath: '/Volumes/备份盘', origin: 'volume' });
    const text = labels(tabMenu(ctx({ open: true, page: volume })));
    expect(text).toContain('重命名');
    expect(text).not.toContain('取消固定');
  });
});

describe('其它场景', () => {
  it('排序项分键与方向两个单选组，勾选跟着页面走', () => {
    const nodes = sortItems(page({ sort: { key: 'mtime', dir: -1 } }));
    const checked = nodes
      .filter((node) => !('sep' in node) && node.check)
      .map((node) => ('sep' in node ? '' : node.label));
    expect(checked).toEqual(['修改日期', '降序']);
    expect(viewItems(page({ mode: 'icons' }))[1]).toMatchObject({ label: '图标', check: true });
  });

  it('工作区菜单只有一个工作区时没有删除', () => {
    expect(labels(workspaceMenu('blue', false))).not.toContain('删除工作区');
    expect(labels(workspaceMenu('blue', true))).toContain('删除工作区');
    expect(labels(submenu(workspaceMenu('blue', true), '配色'))).toHaveLength(5);
  });

  it('配色子菜单每项都带色点，只有当前项打勾', () => {
    const items = submenu(workspaceMenu('purple', true), '配色');
    const rows = items.filter((node): node is Exclude<MenuNode, { sep: true }> => !('sep' in node));
    expect(rows).toHaveLength(5);
    // 色点是行首图标，色值走 --c，和侧栏圆球同一份表。
    expect(rows.every((node) => node.icon?.includes('class="swatch"') && node.icon.includes('--c:'))).toBe(true);
    expect(rows.filter((node) => node.check).map((node) => node.label)).toEqual(['紫']);
  });
});

describe('文件剪贴板与粘贴', () => {
  it('行菜单里复制/剪切紧跟着打开那一组，多选时带数量', () => {
    const text = labels(rowMenu(ctx({ lead: entry('a.txt') })));
    expect(text.indexOf('复制')).toBeGreaterThan(text.indexOf('打开'));
    expect(text.indexOf('剪切')).toBeLessThan(text.indexOf('重命名'));
    const many = labels(rowMenu(ctx({ lead: entry('a.txt'), sel: 2 })));
    expect(many).toContain('复制 2 项');
    expect(many).toContain('剪切 2 项');
  });

  it('面板菜单的粘贴只在剪贴板非空时出现，且排在最前', () => {
    expect(labels(paneMenu(ctx()))).not.toContain('粘贴');
    const text = labels(paneMenu(ctx({ clip: 3 })));
    expect(text[0]).toBe('粘贴 3 项');
  });

  it('设置面板没有粘贴', () => {
    const settings = ctx({ page: page({ kind: 'settings', path: '', hist: [] }), clip: 2 });
    expect(labels(paneMenu(settings))).not.toContain('粘贴 2 项');
  });
});

describe('行菜单里的翻译', () => {
  it('选中能翻的文件时给出「翻译」与「翻译为 ▸」三个常用语言', () => {
    const nodes = rowMenu(ctx({ sel: 1, translatable: 1 }));
    expect(labels(nodes)).toContain('翻译');
    expect(labels(nodes)).toContain('翻译为');
    expect(labels(submenu(nodes, '翻译为'))).toEqual(['简体中文', '英语', '日语']);
  });

  it('没有能翻的文件时不出现', () => {
    const nodes = rowMenu(ctx({ sel: 1, translatable: 0 }));
    expect(labels(nodes)).not.toContain('翻译');
  });

  it('常用语言全取消时只留「翻译」，不摆空壳子菜单', () => {
    const nodes = rowMenu(ctx({ sel: 1, translatable: 1, quickLangs: [] }));
    expect(labels(nodes)).toContain('翻译');
    expect(labels(nodes)).not.toContain('翻译为');
  });

  it('能力关掉后整组消失', () => {
    const nodes = rowMenu(ctx({ sel: 1, translatable: 1, translateEnabled: false }));
    expect(labels(nodes)).not.toContain('翻译为');
  });
});

describe('编辑页面板菜单', () => {
  const editorPage = (over: Partial<Page> = {}) =>
    ctx({ page: page({ kind: 'editor', path: '/Users/ada/notes/a.md', editorMode: 'edit', ...over }) });

  it('Markdown 编辑页给「格式化 Markdown」与三项字号', () => {
    const list = paneMenu(editorPage());
    const text = labels(list);
    expect(text).toContain('格式化 Markdown');
    expect(text).toContain('加大字号');
    expect(text).toContain('减小字号');
    expect(text).toContain('字号跟随设置');
  });

  it('预览态没有格式化（只读），但字号仍可调', () => {
    const text = labels(paneMenu(editorPage({ editorMode: 'preview' })));
    expect(text).not.toContain('格式化 Markdown');
    expect(text).toContain('加大字号');
  });

  it('非 Markdown 编辑页没有格式化，字号照旧', () => {
    const text = labels(paneMenu(editorPage({ path: '/Users/ada/notes/a.json' })));
    expect(text).not.toContain('格式化 Markdown');
    expect(text).toContain('加大字号');
  });
});

describe('菜单图标', () => {
  /** 收集没有行首图标的项（含子菜单）：菜单是整列带图标的，缺一枚就一边有一边没有。 */
  function missing(nodes: MenuNode[], where: string, out: string[] = []): string[] {
    for (const node of nodes) {
      if ('sep' in node) continue;
      if (!node.icon) out.push(`${where}·${node.label}`);
      if (node.sub) missing(node.sub, where, out);
    }
    return out;
  }

  it('行 / 面板 / 标签 / 工作区菜单每一项都有行首图标', () => {
    const dir = ctx({ lead: entry('src', 'dir') });
    const file = ctx({ lead: entry('a.txt'), translatable: 1 });
    const misses = [
      ...missing(rowMenu(dir), '行'),
      ...missing(rowMenu(file), '行'),
      ...missing(paneMenu(dir), '面板'),
      ...missing(tabMenu(dir), '标签'),
      ...missing(workspaceMenu('blue', true), '工作区'),
    ];
    expect(misses).toEqual([]);
  });

  it('显示方式与排序的每个选项也各有一枚', () => {
    const bits = [...viewItems(page()), ...sortItems(page())];
    expect(missing(bits, '选项')).toEqual([]);
  });
});
