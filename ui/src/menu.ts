import { ACTIONS, menuLabel, type ActionCtx, type ActionId } from './actions';
import { isArchiveName } from './format';
import { t } from './i18n';
import { I } from './icons';
import { isDirEntry } from './list';
import { SORT_KEYS, SORT_LABEL } from './state';
import type { Entry, Page, SortKey, SpaceColor, ThemeMode } from './types';
import { LANG_LABEL, type TranslateLang } from './translate';
import { COLOR_HEX, COLOR_NAME, PALETTE } from './workspace';

/**
 * 场景表：每个场景只列「哪些动作、什么顺序、哪些收进子菜单」。
 * 文案、快捷键、可用性来自动作表（actions.ts）；不可用的动作在这里就不出现——菜单里没有禁用项。
 * 执行在 main.ts 的 runMenu：动作要摸状态与 IPC，菜单只管描述。
 */

/** 复制/移动到的候选面板：同目录已排除，同路径只留一条。 */
export type MenuTarget = { pageId: string; label: string; path: string };

export type MenuContext = {
  page: Page;
  /** 焦点面板看的是废纸篓：删除那一组换成还原 / 立即删除。 */
  trash: boolean;
  /** 已选条目数（行菜单是右键时的那一批）。 */
  sel: number;
  /** 剪贴板里的条目数。 */
  clip: number;
  /** 这个页面是否在某个面板区里。 */
  open: boolean;
  /** 当前路径是否已被某枚固定标签固定（固定按路径去重）。 */
  pinTaken: boolean;
  panes: number;
  showHidden: boolean;
  /** 简介抽屉是否开着（菜单文案与按下态用它）。 */
  inspector: boolean;
  /** 当前默认终端 / 编辑器的显示名；菜单文案用它。 */
  terminal: string;
  editor: string;
  dark: boolean;
  theme: ThemeMode;
  /** 焦点页自己的正文（便签用）：空纸时那几条专属动作不列。 */
  pageText?: string;
  /** 行菜单：右键点中的条目；面板/标签场景没有。 */
  lead?: Entry;
  /** 右键那一条的绝对路径（文件夹与文件的固定都按它去重）。 */
  leadPath?: string;
  /** 行菜单：这条算不算「能进 Bay 编辑」——文本类白名单，加上设置放行的类型族 / 通配。 */
  leadEdits: boolean;
  /** 这块面板在搜索态：行是结果条目（身份是完整路径）。 */
  search: boolean;
  /** 「能力 · 翻译」开着没有，以及选中项里能翻的有几个。 */
  translateEnabled: boolean;
  translatable: number;
  /** 「翻译为 ▸」列哪几个语言。 */
  quickLangs: TranslateLang[];
  targets: MenuTarget[];
};

export type MenuRun =
  | ActionId
  | 'setView'
  | 'setSortKey'
  | 'setSortDir'
  | 'setSkin'
  | 'setThemeMode'
  | 'setFileIcons'
  | 'setColor'
  | 'palette'
  | 'workspaceRename'
  | 'workspaceDuplicate'
  | 'workspaceNew'
  | 'workspaceDelete'
  | 'sessionsList'
  | 'scratchSave'
  | 'scratchFresh'
  | 'scratchCopy'
  | 'translateTo';

export type MenuNode =
  | { sep: true }
  | {
      run: MenuRun;
      /** 动作参数：目标路径、目标面板 id、排序键、方向、视图、颜色。 */
      arg?: string;
      label: string;
      hint?: string;
      check?: boolean;
      /** 行首图标 HTML（16px）：动作项取动作表那一枚，视图 / 排序 / 语言这类选项项单独给。 */
      icon?: string;
      sub?: MenuNode[];
    };

type Override = { label?: string; hint?: string; check?: boolean; arg?: string; sub?: MenuNode[] };

function actx(c: MenuContext): ActionCtx {
  return {
    page: c.page,
    trash: c.trash,
    sel: c.sel,
    clip: c.clip,
    hasTarget: c.targets.length > 0,
    showHidden: c.showHidden,
    inspector: c.inspector,
    panes: c.panes,
    open: c.open,
    pinTaken: c.pinTaken,
    leadIsDir: c.lead ? isDirEntry(c.lead) : c.page.kind === 'dir',
    leadIsText: c.leadEdits,
    leadName: c.lead?.name,
    leadIsArchive: c.lead ? isArchiveName(c.lead.name) : false,
    search: c.search,
    translateEnabled: c.translateEnabled,
    translatable: c.translatable,
    terminal: c.terminal,
    editor: c.editor,
    dark: c.dark,
    theme: c.theme,
  };
}

function item(id: ActionId, c: MenuContext, over: Override = {}): MenuNode | null {
  const action = ACTIONS[id];
  const ctx = actx(c);
  if (!action.enabled(ctx)) return null;
  const node: MenuNode = { run: id, label: over.label ?? menuLabel(id, ctx) };
  const icon = action.icon?.(ctx);
  if (icon) node.icon = icon;
  const hint = over.hint ?? action.hint;
  if (hint) node.hint = hint;
  const check = over.check ?? action.check?.(ctx);
  if (check !== undefined) node.check = check;
  if (over.arg !== undefined) node.arg = over.arg;
  if (over.sub) node.sub = over.sub;
  return node;
}

/**
 * 快捷搜索浮层的「命令」组：同一份动作表、同一套文案与可用性判断。
 * 不可用的动作在这里就不出现——和菜单的口径一致。
 */
export function commandNodes(c: MenuContext, ids: ActionId[]): { id: ActionId; label: string; hint?: string }[] {
  const out: { id: ActionId; label: string; hint?: string }[] = [];
  for (const id of ids) {
    const node = item(id, c);
    if (!node || 'sep' in node) continue;
    out.push({ id, label: node.label, ...(node.hint ? { hint: node.hint } : {}) });
  }
  return out;
}

/** 分组之间画分隔线；整组都没有可用项时连分隔线一起省掉。 */
function groups(...rows: (MenuNode | null)[][]): MenuNode[] {
  const out: MenuNode[] = [];
  for (const row of rows) {
    const items = row.filter((node): node is MenuNode => node !== null);
    if (!items.length) continue;
    if (out.length) out.push({ sep: true });
    out.push(...items);
  }
  return out;
}

/** 复制/移动到：只有一个目标时折叠成「复制到「X」」，多个目标才展开子菜单。 */
/** 「翻译为 ▸」：只列设置里那三个常用语言，选中的只管这一次。 */
function translateToSub(c: MenuContext): MenuNode | null {
  if (!ACTIONS.translate.enabled(actx(c))) return null;
  // 常用语言全被取消时不摆一条空壳子菜单。
  if (!c.quickLangs.length) return null;
  return {
    run: 'translateTo',
    label: t('翻译为'),
    icon: I.translate,
    sub: c.quickLangs.map((lang) => ({ run: 'translateTo', arg: lang, label: t(LANG_LABEL[lang]), icon: I.lang })),
  };
}

function transferNodes(c: MenuContext): MenuNode[] {
  if (!ACTIONS.copyTo.enabled(actx(c))) return [];
  const make = (id: 'copyTo' | 'moveTo'): MenuNode => {
    const label = menuLabel(id, actx(c));
    const hint = ACTIONS[id].hint;
    const single = c.targets.length === 1 ? c.targets[0] : null;
    if (single) {
      const full = id === 'copyTo' ? t('复制到{target}', { target: single.label }) : t('移动到{target}', { target: single.label });
      const node: MenuNode = { run: id, arg: single.pageId, label: full };
      if (hint) node.hint = hint;
      return node;
    }
    const node: MenuNode = {
      run: id,
      label,
      sub: c.targets.map((target) => ({ run: id, arg: target.pageId, label: target.label })),
    };
    if (hint) node.hint = hint;
    return node;
  };
  return [make('copyTo'), make('moveTo')];
}

/**
 * 工具栏搬运控件的下拉：每个目标一条，复制与移动各一组。
 * 与行菜单的「复制/移动到」不同——这里始终展开目标名，因为主键已经承担了默认目标。
 */
export function transferMenu(c: MenuContext): MenuNode[] {
  return groups(
    c.targets.map((target) => item('copyTo', c, { arg: target.pageId, label: t('复制到{target}', { target: target.label }) })),
    c.targets.map((target) => item('moveTo', c, { arg: target.pageId, label: t('移动到{target}', { target: target.label }) })),
  );
}

export function viewItems(page: Page): MenuNode[] {
  return [
    { run: 'setView', arg: 'list', label: t('列表'), check: page.mode === 'list', icon: I.list },
    { run: 'setView', arg: 'icons', label: t('图标'), check: page.mode === 'icons', icon: I.grid },
    { run: 'setView', arg: 'columns', label: t('分栏'), check: page.mode === 'columns', icon: I.columns },
  ];
}

/** 排序键各一枚图标：名称认 A–Z、日期认钟与日历、大小认双向箭头、种类认形状、扩展名认标签。 */
const SORT_ICON: Record<SortKey, string> = {
  name: I.sortName,
  mtime: I.sortMtime,
  ctime: I.sortCtime,
  size: I.sortSize,
  kind: I.sortKind,
  ext: I.sortExt,
};

export function sortItems(page: Page): MenuNode[] {
  const key = (value: SortKey, label: string): MenuNode => ({
    run: 'setSortKey',
    arg: value,
    label,
    check: page.sort.key === value,
    icon: SORT_ICON[value],
  });
  const way = (value: 1 | -1, label: string): MenuNode => ({
    run: 'setSortDir',
    arg: String(value),
    label,
    check: page.sort.dir === value,
    icon: value === 1 ? I.sortAsc : I.sortDesc,
  });
  return [...SORT_KEYS.map((value) => key(value, t(SORT_LABEL[value]))), { sep: true }, way(1, t('升序')), way(-1, t('降序'))];
}


/** 配色子菜单：每项一枚色点 + 名称，当前项打勾；色值就是侧栏圆球那五色。 */
function colorItems(color: SpaceColor): MenuNode[] {
  return PALETTE.map((entry) => ({
    run: 'setColor',
    arg: entry,
    label: t(COLOR_NAME[entry]),
    check: color === entry,
    icon: `<i class="swatch" style="--c:${COLOR_HEX[entry]}"></i>`,
  }));
}

/** 右键那一条的绝对路径：条目自带 path，不用再和面板目录拼。 */
function leadPath(c: MenuContext): string {
  return c.lead ? c.lead.path : c.page.path;
}

/** 行（文件/目录）：打开（含选应用） → 剪贴板 → 搬运 → 改名与复制 → 定位 → 危险。 */
export function rowMenu(c: MenuContext): MenuNode[] {
  const path = leadPath(c);
  return groups(
    [
      item('open', c, { arg: path }),
      item('editText', c, { arg: path }),
      item('openWith', c, { arg: path }),
      item('openNewGroup', c, { arg: path }),
      item('openSplitRow', c, { arg: path }),
      item('openSplitCol', c, { arg: path }),
    ],
    [item('copyFiles', c), item('cutFiles', c), item('stageFiles', c)],
    transferNodes(c),
    [item('compress', c, { arg: path }), item('extract', c, { arg: path })],
    [item('rename', c), item('copyName', c), item('copyPath', c), item('inspector', c)],
    [item('translate', c), translateToSub(c)],
    [item('pinLead', c, { arg: path }), item('reveal', c, { arg: path }), item('terminal', c, { arg: path })],
    // 废纸篓里这一组是「放回去 / 彻底删掉」；别的目录照旧只有「移到废纸篓」。
    c.trash ? [item('restore', c), item('deleteNow', c)] : [item('trash', c)],
  );
}

/** 面板空白：新建 → 切分 → 显示 → 定位 → 关闭。非目录页只留面板级动作。 */
export function paneMenu(c: MenuContext): MenuNode[] {
  // 非目录页：新建面板区与单栏、关闭标签、快捷键——新建不再依赖目录页，别只留给目录页。
  if (c.page.kind !== 'dir') {
    // Agent 面板多一条「所有会话…」：从这里进会话页，比先想起侧栏底栏那枚按钮容易。
    const sessions: MenuNode[] =
      c.page.kind === 'agent' ? [{ run: 'sessionsList', label: t('所有会话…'), hint: '⌘⇧A', icon: I.convo }] : [];
    // 编辑页（Markdown）多一条「演示模式…」：工具区那枚按钮的菜单版。
    const demo = c.page.kind === 'editor' ? item('demoMode', c) : null;
    // 便签的专属动作：存成文件、换一张（工具区那两枚键的菜单版）与复制全文。
    // 空纸时三样都没意义：不列出来，而不是点下去才 toast 一句。
    const idle = c.page.kind === 'scratch' && !c.pageText?.trim();
    const scratch =
      c.page.kind === 'scratch' && !idle
        ? [
            { run: 'scratchSave' as const, label: t('存为文件'), icon: I.down },
            { run: 'scratchFresh' as const, label: t('换一张新便签'), icon: I.filePlus },
            { run: 'scratchCopy' as const, label: t('复制全文'), icon: I.copy },
          ]
        : [];
    // 格式化（Markdown / JSON）：改的是正文，所以与演示 / 字号分开一组。便签也有这一组。
    const editable = c.page.kind === 'editor' || c.page.kind === 'scratch';
    const format = editable ? item('formatDoc', c) : null;
    // 字号三项对整块编辑面板（三态都算），单独一组。
    const zoom = editable
      ? [item('zoomIn', c), item('zoomOut', c), item('zoomReset', c)].filter((node): node is MenuNode => !!node)
      : [];
    return groups(
      [demo, ...sessions, item('newGroup', c), item('single', c)],
      scratch,
      [item('insertImage', c), item('insertTable', c)],
      format ? [format] : [],
      zoom,
      [item('closeTab', c)],
      [item('help', c), item('changelog', c)],
    );
  }
  const path = c.page.path;
  return groups(
    [item('paste', c)],
    [item('newFile', c), item('newFolder', c), item('newGroup', c)],
    [item('splitRow', c), item('splitCol', c), item('single', c)],
    [
      item('refresh', c),
      item('viewChoice', c, { sub: viewItems(c.page) }),
      item('sortChoice', c, { sub: sortItems(c.page) }),
      item('filter', c),
      item('hidden', c),
    ],
    [
      item('emptyTrash', c),
      item('inspector', c),
      item('pinPage', c),
      item('unpinPage', c),
      item('reveal', c, { arg: path }),
      item('terminal', c, { arg: path }),
    ],
    [item('closeTab', c)],
  );
}

/** 侧栏标签：打开/切换 → 身份（含固定标签重命名）→ 定位。两种身份都给 Finder 与终端入口。 */
export function tabMenu(c: MenuContext): MenuNode[] {
  return groups(
    [item('openTab', c)],
    [
      // 未固定的目录 / 编辑页标签：在这里钉住。已固定的行由动作自身的可用条件挡掉。
      item('pinPage', c),
      item('renamePin', c),
      // 固定标签漂到别处后，把当前路径另存成一枚固定标签；这枚自己的固定路径不动。
      item('pinCurrent', c),
      // 临时标签看到「固定到侧边栏」，固定标签看到「取消固定」（两者的 enabled 互斥）；
      // 卷标签跟着卷走：取消固定留不住（下次挂载还会回来），不给这一项。
      ...(c.page.origin === 'volume' ? [] : [item('unpinPage', c)]),
      item('closeTab', c),
    ],
    [item('reveal', c, { arg: c.page.path }), item('terminal', c, { arg: c.page.path })],
  );
}

/** 工作区名：管理 → 配色子菜单 → 危险。只剩一个工作区时不给删除。 */
export function workspaceMenu(color: SpaceColor, canDelete: boolean): MenuNode[] {
  const out: MenuNode[] = [
    { run: 'workspaceRename', label: t('重命名工作区'), icon: I.pencil },
    { run: 'workspaceDuplicate', label: t('复制工作区'), icon: I.copy },
    { run: 'workspaceNew', label: t('新建工作区'), icon: I.plus },
    { sep: true },
    { run: 'palette', label: t('配色'), icon: I.palette, sub: colorItems(color) },
  ];
  if (canDelete) out.push({ sep: true }, { run: 'workspaceDelete', label: t('删除工作区'), icon: I.trash });
  return out;
}
