import { esc } from './format';
import { I } from './icons';
import type { Page } from './types';

/**
 * 动作表：窗口工具栏、面板 ⋯ 菜单、右键菜单都从这里取「动作长什么样、什么时候可用」。
 * 执行留在 main.ts 的 runAction：动作实现要摸状态和 IPC，不适合塞进这张表。
 */
export type ActionId =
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
  | 'hidden';

/** 可用性只看这几个事实，全部由 main.ts 从当前状态里算出来传进来。设置页没有目录与条目，目录类动作一律不可用。 */
export type ActionCtx = {
  page: Page;
  /** 焦点面板已选条目数。 */
  sel: number;
  /** 当前面板数。 */
  panes: number;
  maxPanes: number;
  /** 有没有另一个面板可以接收复制/移动。 */
  hasTarget: boolean;
  showHidden: boolean;
};

type ActionDef = {
  label: (c: ActionCtx) => string;
  hint?: string;
  icon: (c: ActionCtx) => string;
  /** 窗口收窄时从工具栏上撤掉，只留在 ⋯ 菜单里。 */
  lowSignal?: boolean;
  enabled: (c: ActionCtx) => boolean;
};

const always = () => true;
const onDir = (c: ActionCtx) => c.page.kind === 'dir';

export const ACTIONS: Record<ActionId, ActionDef> = {
  copyPath: {
    label: () => '复制路径',
    hint: '⌘⇧C',
    icon: () => I.link,
    lowSignal: true,
    enabled: onDir,
  },
  newFolder: { label: () => '新建文件夹', hint: '⌘⇧N', icon: () => I.folderPlus, enabled: onDir },
  rename: { label: () => '重命名', hint: 'F2', icon: () => I.pencil, enabled: (c) => onDir(c) && c.sel > 0 },
  trash: { label: () => '移到废纸篓', hint: '⌘⌫', icon: () => I.trash, enabled: (c) => onDir(c) && c.sel > 0 },
  copyTo: {
    label: () => '复制到另一个面板',
    hint: 'F5',
    icon: () => I.copy,
    enabled: (c) => onDir(c) && c.sel > 0 && c.hasTarget,
  },
  moveTo: {
    label: () => '移动到另一个面板',
    hint: 'F6',
    icon: () => I.cut,
    enabled: (c) => onDir(c) && c.sel > 0 && c.hasTarget,
  },
  splitRow: { label: () => '右侧分栏', hint: '⌘D', icon: () => I.split, enabled: (c) => onDir(c) && c.panes < c.maxPanes },
  splitCol: { label: () => '下方分栏', hint: '⌘⇧D', icon: () => I.down, enabled: (c) => onDir(c) && c.panes < c.maxPanes },
  view: {
    label: () => '切换视图',
    icon: (c) => (c.page.mode === 'list' ? I.grid : I.list),
    enabled: onDir,
  },
  sort: { label: () => '排序', icon: () => I.sort, enabled: onDir },
  hidden: {
    label: (c) => (c.showHidden ? '隐藏隐藏文件' : '显示隐藏文件'),
    hint: '⌘⇧.',
    icon: () => I.eye,
    enabled: always,
  },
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
    return `<button class="wt${low}" data-wact="${id}" title="${esc(actionTitle(id, c))}"${disabled}>${action.icon(c)}</button>`;
  };
  const groups = TOOLBAR_GROUPS.map((group) => group.map(button).join('')).join('<span class="wsep"></span>');
  return `${groups}<span class="wgap"></span><button class="wt" data-wact="more" title="全部操作">${I.more}</button>`;
}
