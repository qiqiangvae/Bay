import type { HostsView, Page, ShellMode } from './types';

/**
 * 工具栏的「布局」：哪些工具上栏、每组里怎么排、组与组怎么排。
 *
 * 组是动作的语义分类（文件 / 搬运 / 切分 / 打开 / 显示），不是用户容器：
 * 用户能收起单项、换组内顺序、换组顺序，但不能把一项拖到别的组，也不能新建组。
 * 每一项的 `retire` 是窄窗退场等级（1 最先退，0 永不自动收起），由运行时量宽使用。
 *
 * 这里只放纯数据与合并逻辑：渲染在 actions.ts，编辑面板在 toolbaredit.ts。
 */

export type ToolbarScope = 'dir' | 'editor' | 'scratch' | 'agent' | 'result' | 'sessions' | 'hosts' | 'shell';

/** 当前页给工具栏的轻量事实：只回答「这一项适不适用」，不碰动作可不可用。 */
export type ToolbarEnv = {
  scope: ToolbarScope | null;
  /** 废纸篓页：文件组换成还原 / 立即删除 / 清空。 */
  trash: boolean;
  /** 编辑页 / 便签页的正文已经读进来。 */
  loaded: boolean;
  /** 编辑页 / 便签页是不是 Markdown（三态、大纲、演示）。 */
  markdown: boolean;
  /** 编辑页 / 便签页能不能格式化。 */
  formattable: boolean;
  /** Hosts 页的运行期状态：有没有待应用改动、当前列表 / 源码、是不是停在系统内容 / 最终预览上。 */
  hosts?: { loaded: boolean; pending: boolean; view: HostsView; system: boolean; final: boolean; applying: boolean };
  /** Shell 页的运行期状态：当前用哪种看法、有没有未保存改动、能不能插入。 */
  shell?: { mode: ShellMode; dirty: boolean; busy: boolean; canInsert: boolean };
};

export type ToolbarItemDef = {
  /** icons.ts 里那一枚；编辑面板的预览与托盘用它。 */
  icon: string;
  /** 编辑面板里的文案（i18n 源文案）。 */
  label: string;
  /** 窄窗退场等级：1 最先退，0 永不自动收起。 */
  retire: number;
  /** 这一项在哪些页、哪些文件类型下出现。 */
  applies: (env: ToolbarEnv) => boolean;
};

export type ToolbarGroupDef = {
  id: string;
  /** 编辑面板里的组名（i18n 源文案）。 */
  name: string;
  /** 默认的组内顺序。 */
  items: string[];
};

export type ToolbarLayout = {
  /** 组顺序。 */
  groups: string[];
  /** 每组里项的完整顺序（含收起的项，收起不丢位置）。 */
  order: Record<string, string[]>;
  /** 用户收起的项；不写盘到「适用性」那一层。 */
  hidden: string[];
};

/** 存进 state.json 的差量：只记用户动过的部分，新版本加进来的项按默认位置补回。 */
export type ToolbarOverride = Partial<ToolbarLayout>;
export type ToolbarPrefs = Partial<Record<ToolbarScope, ToolbarOverride>>;

const onDir = (env: ToolbarEnv) => env.scope === 'dir';
const onEditor = (env: ToolbarEnv) => env.scope === 'editor';
const onScratch = (env: ToolbarEnv) => env.scope === 'scratch';
const onEditPage = (env: ToolbarEnv) => env.scope === 'editor' || env.scope === 'scratch';
const onHosts = (env: ToolbarEnv) => env.scope === 'hosts';
const onShell = (env: ToolbarEnv) => env.scope === 'shell';

/**
 * 工具栏项。id 是稳定身份，不是 ActionId：搬运、视图分段、三态分段这些特殊控件也各算一项。
 * 图标只给编辑面板用；真工具栏的按钮文案、快捷键与置灰仍由 ACTIONS 现算。
 */
export const TOOLBAR_ITEMS: Record<string, ToolbarItemDef> = {
  // 目录页：文件
  newFolder: { icon: 'folderPlus', label: '新建文件夹', retire: 6, applies: (e) => onDir(e) && !e.trash },
  newFile: { icon: 'filePlus', label: '新建文件', retire: 6, applies: (e) => onDir(e) && !e.trash },
  rename: { icon: 'pencil', label: '重命名', retire: 6, applies: (e) => onDir(e) && !e.trash },
  trash: { icon: 'trash', label: '移到废纸篓', retire: 6, applies: (e) => onDir(e) && !e.trash },
  copyPath: { icon: 'copy', label: '复制路径', retire: 6, applies: (e) => onDir(e) && !e.trash },
  restore: { icon: 'undo', label: '还原', retire: 6, applies: (e) => onDir(e) && e.trash },
  deleteNow: { icon: 'x', label: '立即删除', retire: 6, applies: (e) => onDir(e) && e.trash },
  emptyTrash: { icon: 'trash', label: '清空废纸篓', retire: 6, applies: (e) => onDir(e) && e.trash },
  // 目录页：搬运 / 切分 / 打开 / 显示
  transfer: { icon: 'transfer', label: '复制到', retire: 2, applies: onDir },
  splitRow: { icon: 'splitR', label: '向右分栏', retire: 1, applies: onDir },
  splitCol: { icon: 'splitD', label: '向下分栏', retire: 1, applies: onDir },
  openTerminal: { icon: 'terminal', label: '在终端中打开', retire: 3, applies: onDir },
  openEditor: { icon: 'editor', label: '在编辑器中打开', retire: 3, applies: onDir },
  refresh: { icon: 'rotate', label: '刷新', retire: 0, applies: onDir },
  viewSeg: { icon: 'viewChoice', label: '显示方式', retire: 5, applies: onDir },
  sort: { icon: 'sort', label: '排序', retire: 4, applies: onDir },
  hidden: { icon: 'eye', label: '显示隐藏文件', retire: 4, applies: onDir },
  inspector: { icon: 'info', label: '显示简介', retire: 4, applies: onDir },
  // 编辑页 / 便签页
  'ed-save': { icon: 'save', label: '保存', retire: 0, applies: (e) => onEditor(e) && e.loaded },
  'ed-format': { icon: 'wrap', label: '格式化', retire: 2, applies: (e) => onEditPage(e) && e.loaded && e.formattable },
  edMode: { icon: 'pencil', label: '编辑方式', retire: 3, applies: (e) => onEditPage(e) && e.loaded && e.markdown },
  'ed-outline': { icon: 'outline', label: '大纲', retire: 1, applies: (e) => onEditPage(e) && e.loaded && e.markdown },
  'ed-demo': { icon: 'present', label: '演示', retire: 1, applies: (e) => onEditor(e) && e.loaded && e.markdown },
  'scratch-save': { icon: 'down', label: '存为文件', retire: 0, applies: (e) => onScratch(e) && e.loaded },
  'scratch-fresh': { icon: 'filePlus', label: '换一张新便签', retire: 2, applies: (e) => onScratch(e) && e.loaded },
  // Hosts 页：刷新 → 怎么看。保存按分组走（开关 / ⌘S），工具栏不放全局应用键。
  'hosts-refresh': { icon: 'rotate', label: '刷新', retire: 1, applies: onHosts },
  'hosts-viewSeg': { icon: 'viewChoice', label: '列表 / 源码', retire: 2, applies: onHosts },
  'hosts-system': { icon: 'lock', label: '系统内容', retire: 2, applies: onHosts },
  'hosts-final': { icon: 'eye', label: '最终预览', retire: 2, applies: onHosts },
  // Shell 页：编辑方式、插入、保存，再是刷新与历史。保存按当前文件走。
  'shell-mode': { icon: 'pencil', label: '编辑方式', retire: 3, applies: onShell },
  'shell-insert': { icon: 'plus', label: '插入条目', retire: 2, applies: onShell },
  'shell-save': { icon: 'save', label: '保存', retire: 0, applies: onShell },
  'shell-refresh': { icon: 'rotate', label: '刷新', retire: 1, applies: onShell },
  'shell-history': { icon: 'sortMtime', label: '历史', retire: 2, applies: onShell },
  // 其它页
  agentnew: { icon: 'rotate', label: '刷新对话', retire: 0, applies: (e) => e.scope === 'agent' },
  'result-export': { icon: 'down', label: '导出…', retire: 2, applies: (e) => e.scope === 'result' },
  'result-copy': { icon: 'copy', label: '复制全文', retire: 2, applies: (e) => e.scope === 'result' },
  'result-reveal': { icon: 'folder', label: '在 Finder 中显示源文件', retire: 2, applies: (e) => e.scope === 'result' },
  sessnew: { icon: 'plus', label: '新会话', retire: 0, applies: (e) => e.scope === 'sessions' },
};

/**
 * 每个页面的组与默认顺序。组顺序就是默认的组序；
 * 同一组 id 在不同页面里可以装不同的项（编辑页与便签页都有 ed-file，但一个是保存 + 格式化，一个只有格式化）。
 */
export const TOOLBAR_GROUPS: Record<ToolbarScope, ToolbarGroupDef[]> = {
  dir: [
    {
      id: 'file',
      name: '文件',
      items: ['newFolder', 'newFile', 'rename', 'trash', 'copyPath', 'restore', 'deleteNow', 'emptyTrash'],
    },
    { id: 'move', name: '搬运', items: ['transfer'] },
    { id: 'split', name: '切分', items: ['splitRow', 'splitCol'] },
    { id: 'open', name: '打开', items: ['openTerminal', 'openEditor'] },
    { id: 'view', name: '显示', items: ['refresh', 'viewSeg', 'sort', 'hidden', 'inspector'] },
  ],
  editor: [
    { id: 'ed-file', name: '文件', items: ['ed-save', 'ed-format'] },
    { id: 'ed-view', name: '查看', items: ['edMode', 'ed-outline', 'ed-demo'] },
  ],
  scratch: [
    { id: 'scratch-file', name: '便签', items: ['scratch-save', 'scratch-fresh'] },
    { id: 'ed-file', name: '格式', items: ['ed-format'] },
    { id: 'ed-view', name: '查看', items: ['edMode', 'ed-outline'] },
  ],
  agent: [{ id: 'agent', name: '对话', items: ['agentnew'] }],
  result: [{ id: 'result', name: '结果', items: ['result-export', 'result-copy', 'result-reveal'] }],
  sessions: [{ id: 'sessions', name: '会话', items: ['sessnew'] }],
  hosts: [
    { id: 'hosts-write', name: '刷新', items: ['hosts-refresh'] },
    { id: 'hosts-view', name: '查看', items: ['hosts-viewSeg', 'hosts-system', 'hosts-final'] },
  ],
  shell: [
    { id: 'shell-edit', name: '编辑', items: ['shell-mode', 'shell-insert', 'shell-save'] },
    { id: 'shell-view', name: '查看', items: ['shell-refresh', 'shell-history'] },
  ],
};

export const TOOLBAR_SCOPES: ToolbarScope[] = ['dir', 'editor', 'scratch', 'agent', 'result', 'sessions', 'hosts', 'shell'];

/** 当前页属于哪一份工具栏；设置 / 文档 / 欢迎页没有面板工具，返回 null。 */
export function toolbarScopeOf(page: Page): ToolbarScope | null {
  switch (page.kind) {
    case 'dir':
      return 'dir';
    case 'editor':
      return 'editor';
    case 'scratch':
      return 'scratch';
    case 'agent':
      return 'agent';
    case 'translation':
      return 'result';
    case 'sessions':
      return 'sessions';
    case 'hosts':
      return 'hosts';
    case 'shell':
      return 'shell';
    default:
      return null;
  }
}

/** 编辑面板的预览用一个「这一页所有工具都适用」的环境：布局编辑器不跟着当前文件类型变。 */
export function staticToolbarEnv(scope: ToolbarScope, trash = false): ToolbarEnv {
  return {
    scope,
    trash,
    loaded: true,
    markdown: scope === 'editor' || scope === 'scratch',
    formattable: scope === 'editor' || scope === 'scratch',
    hosts: scope === 'hosts' ? { loaded: true, pending: true, view: 'list', system: false, final: false, applying: false } : undefined,
    shell: scope === 'shell' ? { mode: 'live', dirty: false, busy: false, canInsert: true } : undefined,
  };
}

export function defaultToolbarLayout(scope: ToolbarScope): ToolbarLayout {
  const groups = TOOLBAR_GROUPS[scope];
  return {
    groups: groups.map((group) => group.id),
    order: Object.fromEntries(groups.map((group) => [group.id, [...group.items]])),
    hidden: [],
  };
}

/**
 * 把用户差量并到默认布局上：
 * - 组顺序只认这一页已知的组，缺的默认组按原顺序补在后面；
 * - 组内顺序只认这一组默认认识的项，缺的默认项补在末尾——新版本加的工具因此会自己出现；
 * - 收起集合只认这一页确实有的项。
 */
export function toolbarLayoutFor(prefs: ToolbarPrefs, scope: ToolbarScope): ToolbarLayout {
  const def = defaultToolbarLayout(scope);
  const over = prefs[scope];
  if (!over) return def;

  const knownGroups = new Set(def.groups);
  const groups: string[] = [];
  for (const id of over.groups ?? []) {
    if (knownGroups.has(id) && !groups.includes(id)) groups.push(id);
  }
  for (const id of def.groups) if (!groups.includes(id)) groups.push(id);

  const order: Record<string, string[]> = {};
  for (const gid of groups) {
    const defItems = TOOLBAR_GROUPS[scope].find((group) => group.id === gid)?.items ?? [];
    const knownItems = new Set(defItems);
    const ids: string[] = [];
    for (const id of over.order?.[gid] ?? []) {
      if (knownItems.has(id) && !ids.includes(id)) ids.push(id);
    }
    for (const id of defItems) if (!ids.includes(id)) ids.push(id);
    order[gid] = ids;
  }

  const known = new Set(Object.values(order).flat());
  const hidden = [...new Set((over.hidden ?? []).filter((id) => known.has(id)))];
  return { groups, order, hidden };
}

/** 读回 state.json 的工具栏差量：坏值 / 旧 id 一律丢掉，不整体失败。 */
export function cleanToolbarPrefs(raw: unknown): ToolbarPrefs {
  const out: ToolbarPrefs = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const scope of TOOLBAR_SCOPES) {
    const value = (raw as Record<string, unknown>)[scope];
    if (!value || typeof value !== 'object') continue;
    const data = value as Record<string, unknown>;
    const groupsById = new Map(TOOLBAR_GROUPS[scope].map((group) => [group.id, group]));
    const override: ToolbarOverride = {};

    if (Array.isArray(data.groups)) {
      const groups: string[] = [];
      for (const id of data.groups) {
        if (typeof id === 'string' && groupsById.has(id) && !groups.includes(id)) groups.push(id);
      }
      if (groups.length) override.groups = groups;
    }

    if (data.order && typeof data.order === 'object') {
      const order: Record<string, string[]> = {};
      for (const [gid, list] of Object.entries(data.order as Record<string, unknown>)) {
        const group = groupsById.get(gid);
        if (!group || !Array.isArray(list)) continue;
        const known = new Set(group.items);
        const ids: string[] = [];
        for (const id of list) {
          if (typeof id === 'string' && known.has(id) && !ids.includes(id)) ids.push(id);
        }
        if (ids.length) order[gid] = ids;
      }
      if (Object.keys(order).length) override.order = order;
    }

    if (Array.isArray(data.hidden)) {
      const known = new Set(TOOLBAR_GROUPS[scope].flatMap((group) => group.items));
      const hidden: string[] = [];
      for (const id of data.hidden) {
        if (typeof id === 'string' && known.has(id) && !hidden.includes(id)) hidden.push(id);
      }
      if (hidden.length) override.hidden = hidden;
    }

    if (override.groups || override.order || override.hidden) out[scope] = override;
  }
  return out;
}
