import { esc } from './format';
import { I } from './icons';
import type { Page } from './types';

/**
 * 动作表：窗口工具栏与右键菜单共用的一份定义——动作长什么样（文案、快捷键、勾选）、什么时候可用。
 * 场景顺序与子菜单在 menu.ts；执行集中在 main.ts 的 runAction / runMenu，动作实现要摸状态与 IPC，不适合塞进表里。
 */
export type ActionId =
  /* 窗口工具栏 */
  | 'copyPath'
  | 'newFolder'
  | 'rename'
  | 'trash'
  | 'copyTo'
  | 'moveTo'
  | 'splitRow'
  | 'splitCol'
  | 'view'
  | 'sort'
  | 'hidden'
  /* 右键菜单里的文件与面板动作 */
  | 'open'
  | 'openNewGroup'
  | 'openSplitRow'
  | 'openSplitCol'
  | 'copyName'
  | 'pinPath'
  | 'pinPage'
  | 'unpinPage'
  | 'openTab'
  | 'closeTab'
  | 'single'
  | 'newGroup'
  | 'reveal'
  | 'terminal'
  | 'help'
  | 'viewChoice'
  | 'sortChoice';

/** 可用性只看这几个事实，全部由 main.ts 从当前状态里算出来传进来。设置页没有目录与条目，目录类动作一律不可用。 */
export type ActionCtx = {
  page: Page;
  /** 已选条目数（行菜单是右键时选中的那一批）。 */
  sel: number;
  /** 有没有另一个面板可以接收复制/移动。 */
  hasTarget: boolean;
  showHidden: boolean;
  /* 面板与标签 */
  panes: number;
  /** 该页面是否在某个面板区里（标签菜单的「关闭标签」与固定项）。 */
  open: boolean;
  /** 右键点中的条目是目录（包与指向目录的符号链接也算）；面板与标签场景按页面本身算。 */
  leadIsDir: boolean;
};

type ActionDef = {
  label: (c: ActionCtx) => string;
  /** 菜单里的文案（缺省用 label）：工具栏要写清对象，菜单可以更短、带数量。 */
  menuLabel?: (c: ActionCtx) => string;
  hint?: string;
  icon?: (c: ActionCtx) => string;
  /** 窗口收窄时从工具栏上撤掉，只留在 ⋯ 菜单里。 */
  lowSignal?: boolean;
  /** 勾选项（菜单里显示 ✓）。 */
  check?: (c: ActionCtx) => boolean;
  enabled: (c: ActionCtx) => boolean;
};

const always = () => true;
const onDir = (c: ActionCtx) => c.page.kind === 'dir';
const oneSelected = (c: ActionCtx) => c.sel === 1;
const plural = (count: number, one: string, many: string): string => (count > 1 ? many : one);

export const ACTIONS: Record<ActionId, ActionDef> = {
  copyPath: {
    label: () => '复制路径',
    menuLabel: (c) => plural(c.sel, '复制路径', `复制 ${c.sel} 条路径`),
    hint: '⌘⇧C',
    icon: () => I.link,
    lowSignal: true,
    enabled: onDir,
  },
  newFolder: { label: () => '新建文件夹', hint: '⌘⇧N', icon: () => I.folderPlus, enabled: onDir },
  rename: {
    label: () => '重命名',
    hint: 'F2',
    icon: () => I.pencil,
    // 行内重命名一次只认一个名字，多选时整项不出现。
    enabled: (c) => onDir(c) && oneSelected(c),
  },
  trash: {
    label: () => '移到废纸篓',
    menuLabel: (c) => plural(c.sel, '移到废纸篓', `将 ${c.sel} 项移到废纸篓`),
    hint: '⌘⌫',
    icon: () => I.trash,
    enabled: (c) => onDir(c) && c.sel > 0,
  },
  copyTo: {
    label: () => '复制到另一个面板',
    menuLabel: () => '复制到',
    hint: 'F5',
    icon: () => I.copy,
    enabled: (c) => onDir(c) && c.sel > 0 && c.hasTarget,
  },
  moveTo: {
    label: () => '移动到另一个面板',
    menuLabel: () => '移动到',
    hint: 'F6',
    icon: () => I.cut,
    enabled: (c) => onDir(c) && c.sel > 0 && c.hasTarget,
  },
  splitRow: { label: () => '右侧分栏', hint: '⌘D', icon: () => I.split, enabled: onDir },
  splitCol: { label: () => '下方分栏', hint: '⌘⇧D', icon: () => I.down, enabled: onDir },
  view: {
    label: () => '切换视图',
    icon: (c) => (c.page.mode === 'list' ? I.grid : I.list),
    enabled: onDir,
  },
  sort: { label: () => '排序', icon: () => I.sort, enabled: onDir },
  hidden: {
    label: (c) => (c.showHidden ? '隐藏隐藏文件' : '显示隐藏文件'),
    menuLabel: () => '显示隐藏文件',
    hint: '⌘⇧.',
    icon: () => I.eye,
    check: (c) => c.showHidden,
    enabled: always,
  },

  // 多选时没有「一次打开多个」的实现，宁可不给这项，也不只打开其中一个。
  open: { label: () => '打开', hint: '↵', enabled: (c) => onDir(c) && oneSelected(c) },
  openNewGroup: {
    label: () => '在新面板区中打开',
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir,
  },
  openSplitRow: {
    label: () => '在右侧分栏中打开',
    hint: '⌘D',
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir,
  },
  openSplitCol: {
    label: () => '在下方分栏中打开',
    hint: '⌘⇧D',
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir,
  },
  copyName: {
    label: () => '复制名称',
    menuLabel: (c) => plural(c.sel, '复制名称', `复制 ${c.sel} 个名称`),
    enabled: (c) => onDir(c) && c.sel > 0,
  },
  pinPath: { label: () => '固定到侧边栏', enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir },
  pinPage: { label: () => '固定到侧边栏', enabled: (c) => !c.page.pinned },
  unpinPage: { label: () => '取消固定', enabled: (c) => c.page.pinned },
  openTab: { label: (c) => (c.open ? '切换到这个标签' : '在新面板区打开'), enabled: always },
  closeTab: { label: () => '关闭标签', hint: '⌘W', enabled: (c) => c.open },
  single: { label: () => '单栏', enabled: (c) => c.panes > 1 },
  newGroup: { label: () => '新建面板区', enabled: onDir },
  reveal: { label: () => '在 Finder 中显示', enabled: (c) => onDir(c) },
  terminal: { label: () => '在终端中打开', enabled: (c) => onDir(c) && c.leadIsDir },
  help: { label: () => '快捷键与说明', enabled: always },
  viewChoice: { label: () => '显示方式', enabled: onDir },
  sortChoice: { label: () => '排序方式', enabled: onDir },
};

/** 分组之间画一道竖线；顺序就是工具栏上的顺序。 */
export const TOOLBAR_GROUPS: ActionId[][] = [
  ['copyPath'],
  ['newFolder', 'rename', 'trash'],
  ['copyTo', 'moveTo'],
  ['splitRow', 'splitCol'],
  ['view', 'sort', 'hidden'],
];

export const TOOLBAR_ACTIONS: ActionId[] = TOOLBAR_GROUPS.flat();

export function actionLabel(id: ActionId, c: ActionCtx): string {
  return ACTIONS[id].label(c);
}

/** 菜单里的文案：优先 menuLabel。 */
export function menuLabel(id: ActionId, c: ActionCtx): string {
  const action = ACTIONS[id];
  return (action.menuLabel ?? action.label)(c);
}

export function actionTitle(id: ActionId, c: ActionCtx): string {
  const action = ACTIONS[id];
  const label = action.label(c);
  return action.hint ? `${label} ${action.hint}` : label;
}

export function toolbarHTML(c: ActionCtx): string {
  const button = (id: ActionId) => {
    const action = ACTIONS[id];
    const disabled = action.enabled(c) ? '' : ' disabled';
    const low = action.lowSignal ? ' low' : '';
    return `<button class="wt${low}" data-wact="${id}" title="${esc(actionTitle(id, c))}"${disabled}>${action.icon?.(c) ?? ''}</button>`;
  };
  const groups = TOOLBAR_GROUPS.map((group) => group.map(button).join('')).join('<span class="wsep"></span>');
  return `${groups}<span class="wgap"></span><button class="wt" data-wact="more" title="全部操作">${I.more}</button>`;
}
