import { docIcon } from './doc';
import { baseName, esc } from './format';
import { t } from './i18n';
import { I } from './icons';
import { SORT_LABEL, store } from './state';
import { scratchMarkdown, scratchMeta } from './scratch';
import { isFormattable, isJsonName, isMarkdownName } from './textfile';
import { TOOLBAR_ITEMS, toolbarLayoutFor, toolbarScopeOf, type ToolbarEnv } from './toolbarlayout';
import type { EditorMode, HostsView, Page, PageKind, ScratchType, ShellMode, ThemeMode } from './types';

/**
 * 动作表：窗口工具栏与右键菜单共用的一份定义——动作长什么样（文案、快捷键、勾选）、什么时候可用。
 * 场景顺序与子菜单在 menu.ts；执行集中在 main.ts 的 runAction / runMenu，动作实现要摸状态与 IPC，不适合塞进表里。
 */
export type ActionId =
  /* 窗口工具栏 */
  | 'copyPath'
  | 'translate'
  | 'inspector'
  | 'newFolder'
  | 'newFile'
  | 'rename'
  | 'trash'
  | 'restore'
  | 'deleteNow'
  | 'emptyTrash'
  | 'copyTo'
  | 'moveTo'
  | 'splitRow'
  | 'splitCol'
  | 'openTerminal'
  | 'openEditor'
  | 'openAgent'
  | 'toggleDark'
  | 'sort'
  | 'filter'
  | 'hidden'
  | 'refresh'
  /* 右键菜单里的文件与面板动作 */
  | 'open'
  | 'openWith'
  | 'editText'
  | 'copyFiles'
  | 'cutFiles'
  | 'stageFiles'
  | 'paste'
  | 'compress'
  | 'extract'
  | 'openNewGroup'
  | 'openSplitRow'
  | 'openSplitCol'
  | 'copyName'
  | 'pinPath'
  | 'pinPage'
  | 'pinLead'
  | 'unpinPage'
  | 'renamePin'
  | 'pinCurrent'
  | 'openTab'
  | 'closeTab'
  | 'single'
  | 'newGroup'
  | 'reveal'
  | 'terminal'
  | 'help'
  | 'changelog'
  | 'viewChoice'
  | 'sortChoice'
  | 'demoMode'
  | 'insertImage'
  | 'insertTable'
  | 'formatDoc'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset';

/** 可用性只看这几个事实，全部由 main.ts 从当前状态里算出来传进来。设置页没有目录与条目，目录类动作一律不可用。 */
export type ActionCtx = {
  page: Page;
  /** 焦点面板看的是废纸篓：文件组换成「还原 / 立即删除 / 清空」，删除类动作按不同含义可用。 */
  trash: boolean;
  /** 已选条目数（行菜单是右键时选中的那一批）。 */
  sel: number;
  /** 有没有另一个面板可以接收复制/移动。 */
  hasTarget: boolean;
  /** 剪贴板里的条目数；0 表示空，粘贴因此不可用。 */
  clip: number;
  showHidden: boolean;
  /** 简介抽屉是否开着（工具栏按钮的按下态与文案都看它）。 */
  inspector: boolean;
  /** 当前默认终端 / 编辑器的显示名；空串表示没探测到（编辑器可能一个都没装）。 */
  terminal: string;
  editor: string;
  /** 当前观感是不是暗色：外观按钮的图标与文案看它。 */
  dark: boolean;
  /** 明暗档位：跟随系统时主键图标换成对半圆那枚 auto。 */
  theme: ThemeMode;
  /* 面板与标签 */
  panes: number;
  /** 该页面是否在某个面板区里（标签菜单的「关闭标签」与固定项）。 */
  open: boolean;
  /** 当前路径已经被某枚固定标签固定：固定按路径去重，再固定一次是空操作。 */
  pinTaken: boolean;
  /** 右键点中的条目是目录（包与指向目录的符号链接也算）；面板与标签场景按页面本身算。 */
  leadIsDir: boolean;
  /** 右键点中的那条是不是文本类（扩展名白名单）；工具栏场景没有行，填 false。 */
  leadIsText: boolean;
  /** 右键点中的那条叫什么、是不是压缩包；工具栏场景没有行，不填。 */
  leadName?: string;
  leadIsArchive?: boolean;
  /** 这块面板在搜索态：行是结果条目（身份是完整路径），个别动作因此不同。 */
  search: boolean;
  /** 「能力 · 翻译」开着没有。 */
  translateEnabled: boolean;
  /** 选中项里有几个能翻（白名单命中的文件数）。 */
  translatable: number;
};

type ActionDef = {
  label: (c: ActionCtx) => string;
  /** 菜单里的文案（缺省用 label）：工具栏要写清对象，菜单可以更短、带数量。 */
  menuLabel?: (c: ActionCtx) => string;
  hint?: string;
  icon?: (c: ActionCtx) => string;
  /** 勾选项（菜单里显示 ✓）。 */
  check?: (c: ActionCtx) => boolean;
  enabled: (c: ActionCtx) => boolean;
};

const always = () => true;
const onDir = (c: ActionCtx) => c.page.kind === 'dir';

/**
 * 搜索态里不给目录结果改名：改目录名会让它下面所有结果行的路径一起失效。
 * 菜单看的是上下文 lead、键盘看的是当前条目，两边各自传值，别互相借。
 */
export const renameBlockedInSearch = (search: boolean, entryIsDir: boolean): boolean => search && entryIsDir;
const oneSelected = (c: ActionCtx) => c.sel === 1;
const plural = (count: number, one: string, many: string): string => (count > 1 ? many : one);

/**
 * 外观主键的文案与图标：跟随系统时太阳/月亮看不出自己是 auto，图标换成对半圆；
 * 气泡是唯一能读出档位的地方，所以文案里补上当前观感与这一下会切到哪。
 * 面板工具栏与侧栏底部用的是同一份，两个入口的说法不能分叉。
 */
export function darkLabel(dark: boolean, theme: ThemeMode): string {
  if (theme !== 'system') return dark ? t('切换到亮色') : t('切换到暗色');
  return dark ? t('跟随系统（当前暗色）· 点击切到亮色') : t('跟随系统（当前亮色）· 点击切到暗色');
}

export function darkIcon(dark: boolean, theme: ThemeMode): string {
  return theme === 'system' ? I.auto : dark ? I.moon : I.sun;
}

export const ACTIONS: Record<ActionId, ActionDef> = {
  translate: {
    icon: () => I.translate,
    label: () => t('翻译'),
    menuLabel: (c) =>
      plural(c.translatable, t('翻译'), t('翻译 {n} 个文件', { n: c.translatable })),
    enabled: (c) => onDir(c) && c.sel > 0 && c.translatable > 0 && c.translateEnabled,
  },
  copyPath: {
    label: () => t('复制路径'),
    menuLabel: (c) => plural(c.sel, t('复制路径'), t('复制 {n} 条路径', { n: c.sel })),
    hint: '⌘⇧C',
    icon: () => I.copyPath,
    // 编辑页这类页面也有自己的路径（打开的那个文件），只有设置 / 便签 / Agent 等没有。
    enabled: (c) => onDir(c) || Boolean(c.page.path),
  },
  newFolder: {
    label: () => t('新建文件夹'),
    hint: '⌘⇧N',
    icon: () => I.folderPlus,
    enabled: (c) => onDir(c) && !c.search && !c.trash,
  },
  newFile: {
    label: () => t('新建文件'),
    hint: '⌘N',
    icon: () => I.filePlus,
    enabled: (c) => onDir(c) && !c.search && !c.trash,
  },
  rename: {
    label: () => t('重命名'),
    hint: '↵',
    icon: () => I.pencil,
    // 行内重命名一次只认一个名字，多选时整项不出现。
    enabled: (c) => onDir(c) && oneSelected(c) && !c.trash && !renameBlockedInSearch(c.search, c.leadIsDir),
  },
  // 废纸篓页不给这一项：已经在那里的东西再删进去只是套一层。
  trash: {
    label: () => t('移到废纸篓'),
    menuLabel: (c) =>
      plural(c.sel, t('移到废纸篓'), t('将 {n} 项移到废纸篓', { n: c.sel })),
    hint: '⌘⌫',
    icon: () => I.trash,
    enabled: (c) => onDir(c) && c.sel > 0 && !c.trash,
  },
  // ⌘⌫ 在废纸篓里是「放回原处」，和 Finder 里是同一个意思。
  restore: {
    label: () => t('还原'),
    menuLabel: (c) => plural(c.sel, t('还原'), t('还原 {n} 项')),
    hint: '⌘⌫',
    icon: () => I.undo,
    enabled: (c) => onDir(c) && c.trash && c.sel > 0,
  },
  deleteNow: {
    label: () => t('立即删除'),
    menuLabel: (c) => plural(c.sel, t('立即删除'), t('立即删除 {n} 项')),
    hint: '⌥⌘⌫',
    icon: () => I.x,
    enabled: (c) => onDir(c) && c.trash && c.sel > 0,
  },
  // 清空不看选中项：它就是「把这一页清掉」。
  emptyTrash: {
    label: () => t('清空废纸篓'),
    icon: () => I.trash,
    enabled: (c) => onDir(c) && c.trash,
  },
  copyTo: {
    label: () => t('复制到另一个面板'),
    menuLabel: () => t('复制到'),
    hint: 'F5',
    icon: () => I.transfer,
    enabled: (c) => onDir(c) && c.sel > 0 && c.hasTarget,
  },
  moveTo: {
    icon: () => I.moveTo,
    label: () => t('移动到另一个面板'),
    menuLabel: () => t('移动到'),
    hint: 'F6',
    enabled: (c) => onDir(c) && c.sel > 0 && c.hasTarget,
  },
  // 压缩 / 解压只走右键菜单，不进工具栏（低频动作）；落点与重名规则在 Rust 侧统一算。
  compress: {
    icon: () => I.compress,
    label: () => t('压缩'),
    menuLabel: (c) =>
      c.sel === 1 && c.leadName
        ? t('压缩「{name}」', { name: c.leadName })
        : t('压缩 {n} 项', { n: c.sel }),
    enabled: (c) => onDir(c) && c.sel > 0 && !c.trash,
  },
  extract: {
    icon: () => I.extract,
    label: () => t('解压到此处'),
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsArchive === true && !c.trash,
  },
  splitRow: { label: () => t('右侧分栏'), hint: '⌘D', icon: () => I.splitR, enabled: onDir },
  splitCol: { label: () => t('下方分栏'), hint: '⌘⇧D', icon: () => I.splitD, enabled: onDir },
  // 打开组：作用对象是焦点面板的当前目录，与选中项无关，所以不要求有选中。
  openTerminal: {
    label: (c) => (c.terminal ? t('在「{app}」中打开', { app: c.terminal }) : t('在终端中打开')),
    menuLabel: (c) => (c.terminal ? t('在「{app}」中打开', { app: c.terminal }) : t('在终端中打开')),
    icon: () => I.terminal,
    enabled: (c) => onDir(c) && !!c.terminal,
  },
  openAgent: { label: () => t('打开 Agent 面板'), icon: () => I.spark, enabled: () => true },
  openEditor: {
    label: (c) =>
      c.editor
        ? t('在「{app}」中打开', { app: c.editor })
        : t('在编辑器中打开：没有检测到编辑器，去设置里选一个'),
    menuLabel: (c) => (c.editor ? t('在「{app}」中打开', { app: c.editor }) : t('在编辑器中打开')),
    icon: () => I.editor,
    enabled: (c) => onDir(c) && !!c.editor,
  },
  toggleDark: { label: (c) => darkLabel(c.dark, c.theme), icon: (c) => darkIcon(c.dark, c.theme), enabled: always },
  sort: { label: () => t('排序'), icon: () => I.sort, enabled: onDir },
  filter: { icon: () => I.filter, label: () => t('过滤'), hint: '/', enabled: (c) => onDir(c) && !c.search },
  inspector: {
    label: (c) => (c.inspector ? t('收起简介') : t('显示简介')),
    hint: '⌘I',
    icon: () => I.info,
    enabled: onDir,
  },
  hidden: {
    label: (c) => (c.showHidden ? t('隐藏隐藏文件') : t('显示隐藏文件')),
    menuLabel: () => t('显示隐藏文件'),
    hint: '⌘⇧.',
    icon: () => I.eye,
    check: (c) => c.showHidden,
    enabled: always,
  },
  // 手动重读面板列表：外部改动本来有 120ms 合并的自动重列，这一项是「立刻重读」的强制入口。
  refresh: { label: () => t('刷新'), hint: '⌘R', icon: () => I.rotate, enabled: onDir },

  // 多选时没有「一次打开多个」的实现，宁可不给这项，也不只打开其中一个。
  open: { icon: () => I.open, label: () => t('打开'), hint: '⌘↓', enabled: (c) => onDir(c) && oneSelected(c) },
  // 内置编辑面板：一次只开一个文件，目录与非文本类不给这一项。
  editText: {
    label: () => t('用 Bay 编辑'),
    hint: '⌘↵',
    icon: () => I.doc,
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsText,
  },
  // 多选也能用：同一个应用依次打开每一条。
  openWith: { icon: () => I.apps, label: () => t('打开方式'), enabled: (c) => onDir(c) && c.sel > 0 },
  openNewGroup: {
    icon: () => I.panelPlus,
    label: () => t('在新面板区中打开'),
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir,
  },
  openSplitRow: {
    icon: () => I.splitR,
    label: () => t('在右侧分栏中打开'),
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir,
  },
  openSplitCol: {
    icon: () => I.splitD,
    label: () => t('在下方分栏中打开'),
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir,
  },
  copyFiles: {
    icon: () => I.copy,
    label: () => t('复制'),
    menuLabel: (c) => plural(c.sel, t('复制'), t('复制 {n} 项', { n: c.sel })),
    hint: '⌘C',
    enabled: (c) => onDir(c) && c.sel > 0,
  },
  cutFiles: {
    icon: () => I.cut,
    label: () => t('剪切'),
    menuLabel: (c) => plural(c.sel, t('剪切'), t('剪切 {n} 项', { n: c.sel })),
    hint: '⌘X',
    enabled: (c) => onDir(c) && c.sel > 0,
  },
  // 暂存区：只记路径，不搬文件；不做快捷键，入口是右键菜单与拖进去。
  stageFiles: {
    icon: () => I.stage,
    label: () => t('存储到暂存区'),
    menuLabel: (c) => plural(c.sel, t('存储到暂存区'), t('存储 {n} 项到暂存区', { n: c.sel })),
    enabled: (c) => onDir(c) && c.sel > 0,
  },
  // 搜索态不是某个目录的视图：粘贴与新建的落点目录不明确，两项都不出现。
  paste: {
    icon: () => I.paste,
    label: () => t('粘贴'),
    menuLabel: (c) => plural(c.clip, t('粘贴'), t('粘贴 {n} 项', { n: c.clip })),
    hint: '⌘V',
    enabled: (c) => onDir(c) && c.clip > 0 && !c.search && !c.trash,
  },
  copyName: {
    icon: () => I.copyName,
    label: () => t('复制名称'),
    menuLabel: (c) =>
      plural(c.sel, t('复制名称'), t('复制 {n} 个名称', { n: c.sel })),
    enabled: (c) => onDir(c) && c.sel > 0,
  },
  pinPath: { icon: () => I.pin, label: () => t('固定到侧边栏'), enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir },
  pinPage: { icon: () => I.pin, label: () => t('固定到侧边栏'), enabled: (c) => !c.page.pinned && (c.page.kind === 'dir' || c.page.kind === 'editor') },
  // 行菜单固定的是右键那一条：文件夹固定成目录页，文本文件固定成它自己的编辑器；路径已被固定过就不重复给。
  pinLead: {
    icon: () => I.pin,
    label: () => t('固定到侧边栏'),
    enabled: (c) => oneSelected(c) && (c.leadIsDir || c.leadIsText) && !c.pinTaken,
  },
  unpinPage: { icon: () => I.pinOff, label: () => t('取消固定'), enabled: (c) => c.page.pinned },
  renamePin: { icon: () => I.pencil, label: () => t('重命名'), enabled: (c) => c.page.pinned && (c.page.kind === 'dir' || c.page.kind === 'editor') },
  // 漂移中的固定标签：当前路径另固定成一枚新标签，这枚自己的身份 / 名称 / 位置都不动。
  // 默认固定标签也一样能用——新建出来的标签不带 origin，不参与默认标签的开关 / 卷同步。
  pinCurrent: {
    icon: () => I.pin,
    label: () => t('将此路径固定'),
    enabled: (c) => c.page.pinned && onDir(c) && c.page.path !== c.page.pinPath && !c.pinTaken,
  },
  openTab: { icon: () => I.openTab, label: (c) => (c.open ? t('切换到这个标签') : t('在新面板区打开')), enabled: always },
  closeTab: { icon: () => I.closeTab, label: () => t('关闭标签'), hint: '⌘W', enabled: (c) => c.open },
  single: { icon: () => I.single, label: () => t('单栏'), enabled: (c) => c.panes > 1 },
  // 内容不再依赖目录：拿不到目录时落欢迎页，所以任何页面上都能新建。
  newGroup: { icon: () => I.panelPlus, label: () => t('新建面板区'), enabled: always },
  reveal: { icon: () => I.reveal, label: () => t('在 Finder 中显示'), enabled: (c) => onDir(c) },
  // 右键菜单里的终端入口：和工具栏的打开组用同一个默认终端。
  terminal: {
    icon: () => I.terminal,
    label: (c) => (c.terminal ? t('在「{app}」中打开', { app: c.terminal }) : t('在终端中打开')),
    enabled: (c) => onDir(c) && c.leadIsDir,
  },
  help: { icon: () => I.help, label: () => t('帮助与快捷键'), enabled: always },
  changelog: { icon: () => I.sheet, label: () => t('更新日志'), enabled: always },
  // 格式化：Markdown 整理空白与表格，JSON 重排缩进；工具区那枚键两者都有，菜单里按类型叫名字。
  // 预览态是只读的，不给。
  formatDoc: {
    icon: () => I.wrap,
    label: () => t('格式化'),
    menuLabel: (c) =>
      c.page.kind === 'scratch'
        ? scratchMeta(c.page.scratchType ?? 'md').format === 'json'
          ? t('格式化 JSON')
          : t('格式化 Markdown')
        : isJsonName(c.page.path)
          ? t('格式化 JSON')
          : t('格式化 Markdown'),
    enabled: (c) =>
      c.page.kind === 'editor'
        ? isFormattable(c.page.path) && c.page.editorMode !== 'preview'
        : c.page.kind === 'scratch'
          ? scratchMeta(c.page.scratchType ?? 'md').format !== null && c.page.editorMode !== 'preview'
          : false,
  },
  // 面板内字号：编辑 / 预览 / 实时三态共用一个值，只改这一块面板（不写盘）。
  zoomIn: {
    icon: () => I.zoomIn,
    label: () => t('加大字号'),
    menuLabel: () => t('加大字号'),
    hint: '⌘+',
    enabled: (c) => c.page.kind === 'editor' || c.page.kind === 'scratch',
  },
  zoomOut: {
    icon: () => I.zoomOut,
    label: () => t('减小字号'),
    menuLabel: () => t('减小字号'),
    hint: '⌘-',
    enabled: (c) => c.page.kind === 'editor' || c.page.kind === 'scratch',
  },
  zoomReset: {
    icon: () => I.zoomReset,
    label: () => t('字号跟随设置'),
    menuLabel: () => t('字号跟随设置'),
    hint: '⌘0',
    enabled: (c) => c.page.kind === 'editor' || c.page.kind === 'scratch',
  },
  // 演示只对 Markdown 编辑页有意义：铺满 + 放大 + 笔，见 demo.ts。
  demoMode: {
    icon: () => I.present,
    label: () => t('演示模式'),
    menuLabel: () => t('演示模式…'),
    hint: '⌘⇧P',
    enabled: (c) => c.page.kind === 'editor' && isMarkdownName(c.page.path),
  },
  // 插入图片 / 表格：只给 Markdown 且不是预览态的面板。图片要有落盘目录（便签没有），
  // 表格是纯文本，便签也能插。
  insertImage: {
    icon: () => I.image,
    label: () => t('插入图片…'),
    menuLabel: () => t('插入图片…'),
    enabled: (c) => c.page.kind === 'editor' && isMarkdownName(c.page.path) && c.page.editorMode !== 'preview',
  },
  insertTable: {
    icon: () => I.table,
    label: () => t('插入表格'),
    menuLabel: () => t('插入表格'),
    enabled: (c) =>
      c.page.editorMode !== 'preview' &&
      ((c.page.kind === 'editor' && isMarkdownName(c.page.path)) ||
        (c.page.kind === 'scratch' && scratchMarkdown(c.page.scratchType ?? 'md'))),
  },
  viewChoice: { icon: () => I.viewChoice, label: () => t('显示方式'), enabled: onDir },
  sortChoice: { icon: () => I.sort, label: () => t('排序方式'), enabled: onDir },
};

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

export type ToolbarCtx = ActionCtx & {
  /** 当前面板区里能接收复制的目录面板；与右键菜单、行菜单用同一份来源。 */
  targets: { pageId: string; label: string }[];
  /** 复制键的默认目标；不在 targets 里时退到第一个。 */
  defaultTarget: string | null;
  /** 焦点面板是 Agent 页、对话里还什么都没有：刷新按钮按它置灰（与原来面板头上的判断同源）。 */
  agentEmpty: boolean;
  /** 焦点面板是编辑页且读得进来：工具栏给这一页配的编辑工具；还在读 / 读不进来时没有这一组。 */
  editorTools?: { mode: EditorMode; dirty: boolean; outline: boolean; scratchType?: ScratchType };
  /** 焦点面板是 Hosts 页：应用、列表 / 源码、系统内容与最终预览这组键读它。 */
  hosts?: { loaded: boolean; pending: boolean; view: HostsView; system: boolean; final: boolean; applying: boolean };
  /** 焦点面板是 Shell 页：编辑方式、插入与保存这组键读它。 */
  shell?: { mode: ShellMode; dirty: boolean; busy: boolean; canInsert: boolean };
  /** 废纸篓页当前是空的：清空那枚按钮据此置灰（它不看选中项，只看有没有东西可清）。 */
  empty: boolean;
};

/**
 * 非目录页的身份：图标 + 页名，按页面种类取。窗口工具栏的身份标签、状态区与侧栏标签的图标共用这一份。
 * 三处以前各写一遍 ternary，末尾都落一个「其余算设置页」——编辑页 / 文档页 / 会话页
 * 就这么顶着设置页的齿轮。表按 PageKind 补齐，以后新加页面种类漏了 TypeScript 会报缺项。
 * 页名说的是「这是哪种页」；状态区与侧栏标签改用 shellPageName（说的是「哪一份」）。
 */
const PAGE_IDENTITY: Record<
  Exclude<PageKind, 'dir'>,
  (page: Page) => { icon: string; label: string }
> = {
  settings: () => ({ icon: I.gear, label: t('设置页') }),
  sessions: () => ({ icon: I.convo, label: t('会话') }),
  // 帮助与更新日志是一页的两篇：身份按页认（不跟着当前停在哪一篇变），图标取帮助那枚。
  doc: () => ({ icon: docIcon('help'), label: t('帮助') }),
  agent: () => ({ icon: I.spark, label: 'Agent' }),
  translation: () => ({ icon: I.sheet, label: t('结果') }),
  // 编辑页认文件名：与侧栏标签、状态区同一个名字。
  editor: (page) => ({ icon: I.doc, label: baseName(page.path) }),
  // 便签认「便签」不认正文：名字固定，类型是它自己的属性。
  scratch: () => ({ icon: I.sticky, label: t('便签') }),
  // Hosts 是工具名的专名，不翻译；图标是四角节点连到中心。
  hosts: () => ({ icon: I.hosts, label: 'Hosts' }),
  // Shell 同样是专名；终端图标和目录页「在终端中打开」共用一枚。
  shell: () => ({ icon: I.terminal, label: 'Shell' }),
  welcome: () => ({ icon: I.compass, label: t('欢迎页') }),
};

/** 目录页没有身份（工具栏铺五组、状态区写路径、侧栏标签按固定路径取）：返回 null，由调用方自己分。 */
export function pageIdentity(page: Page): { icon: string; label: string } | null {
  if (page.kind === 'dir') return null;
  return PAGE_IDENTITY[page.kind](page);
}

/** 窗口级 ⌘S 按焦点页分流：编辑页存盘、结果页导出、Hosts / Shell 保存，其余页面（含便签）收起侧栏。 */
export type SaveKeyTarget = 'save' | 'export' | 'hosts' | 'shell' | 'rail';

export function saveKeyTarget(kind: PageKind | undefined): SaveKeyTarget {
  if (kind === 'editor') return 'save';
  if (kind === 'translation') return 'export';
  if (kind === 'hosts') return 'hosts';
  if (kind === 'shell') return 'shell';
  return 'rail';
}

/** 每组外面那层 .tg 就是胶囊：组内 2px 间距，组间 12px 留白；皮肤只用改 .tg 的样子。 */
const toolbarGroup = (name: string, ...parts: string[]): string =>
  `<div class="tg" data-g="${name}">${parts.join('')}</div>`;

/** 焦点页给布局层的事实：只回答「这一项适不适用」，不碰动作可不可用。 */
function toolbarEnv(c: ToolbarCtx): ToolbarEnv {
  const page = c.page;
  const name = baseName(page.path);
  const scratchType = page.scratchType ?? 'md';
  return {
    scope: toolbarScopeOf(page),
    trash: c.trash,
    loaded: Boolean(c.editorTools),
    markdown:
      page.kind === 'editor'
        ? isMarkdownName(name)
        : page.kind === 'scratch'
          ? scratchMarkdown(scratchType)
          : false,
    formattable:
      page.kind === 'editor'
        ? isFormattable(name)
        : page.kind === 'scratch'
          ? scratchMeta(scratchType).format !== null
          : false,
    hosts: c.hosts,
    shell: c.shell,
  };
}

/** 每一项都挂 data-item / data-retire：窄窗让位按 retire 从低到高逐项收起。 */
function retireAttrs(id: string): string {
  return ` data-item="${id}" data-retire="${TOOLBAR_ITEMS[id]?.retire ?? 0}"`;
}

/** 动作表里能直接映射成按钮的项。 */
function actionButton(id: ActionId, c: ToolbarCtx, opts: { pressed?: boolean; disabled?: boolean } = {}): string {
  const action = ACTIONS[id];
  const title = actionTitle(id, c);
  const disabled = (opts.disabled ?? !action.enabled(c)) ? ' disabled' : '';
  const pressed = opts.pressed === undefined ? '' : ` aria-pressed="${opts.pressed}"`;
  return `<button class="wt"${retireAttrs(id)} data-wact="${id}" aria-label="${esc(title)}" data-tip="${esc(title)}"${pressed}${disabled}>${action.icon?.(c) ?? ''}</button>`;
}

/**
 * 工具栏的一项。普通按钮走动作表；搬运、视图分段、三态分段、编辑页 / 便签 / Agent / 结果 / 会话
 * 的专属键在这里单独拼。每一项都带 data-item / data-retire，窄窗让位只认这两个钩子。
 */
function toolbarItemHTML(id: string, c: ToolbarCtx): string {
  const ed = c.editorTools;
  const mode = ed?.mode ?? 'edit';

  switch (id) {
    case 'newFolder':
    case 'newFile':
    case 'rename':
    case 'trash':
    case 'copyPath':
    case 'restore':
    case 'deleteNow':
    case 'splitRow':
    case 'splitCol':
    case 'openTerminal':
    case 'openEditor':
    case 'refresh':
      return actionButton(id as ActionId, c);
    case 'emptyTrash':
      return actionButton('emptyTrash', c, { disabled: c.empty });
    case 'hidden':
      return actionButton('hidden', c, { pressed: c.showHidden });
    case 'inspector':
      return actionButton('inspector', c, { pressed: c.inspector });

    // 搬运：主键复制到默认目标 + 下拉选目标。作用对象是焦点面板的选中项。
    case 'transfer': {
      const target = c.targets.find((item) => item.pageId === c.defaultTarget) ?? c.targets[0];
      const canTransfer = ACTIONS.copyTo.enabled(c);
      const transferTitle = target ? t('复制到{target} F5', { target: target.label }) : t('复制到另一个面板 F5');
      const chevTitle = target
        ? t('选择复制或移动的目标：{targets}', { targets: c.targets.map((item) => item.label).join('、') })
        : t('复制或移动到另一个面板');
      return `<span class="wtsplit"${retireAttrs('transfer')}>
        <button class="wt" data-wact="copyTo"${target ? ` data-wtarget="${target.pageId}"` : ''} aria-label="${esc(transferTitle)}" data-tip="${esc(transferTitle)}"${canTransfer ? '' : ' disabled'}>${ACTIONS.copyTo.icon?.(c) ?? ''}</button>
        <button class="wt chev" data-wact="transfer" aria-label="${esc(chevTitle)}" data-tip="${esc(chevTitle)}" aria-haspopup="menu"${canTransfer ? '' : ' disabled'}>${I.chevD}</button>
      </span>`;
    }

    // 显示方式用三段控件：当前模式直接可读，不再靠按钮换自己的图标。
    case 'viewSeg': {
      const viewButton = (value: 'list' | 'icons' | 'columns', label: string, icon: string): string => {
        const on = c.page.mode === value;
        return `<button data-wview="${value}" aria-label="${label}" data-tip="${label}" aria-pressed="${on}" class="${on ? 'on' : ''}">${icon}</button>`;
      };
      return `<div class="seg inbar" role="group" aria-label="${esc(t('显示方式'))}"${retireAttrs('viewSeg')}>
        ${viewButton('list', t('列表'), I.list)}
        ${viewButton('icons', t('图标'), I.grid)}
        ${viewButton('columns', t('分栏'), I.columns)}
      </div>`;
    }

    // 排序：按钮上带当前键与方向，点开菜单。
    case 'sort': {
      const title = t('排序：{sort} {arrow}', {
        sort: t(SORT_LABEL[c.page.sort.key]),
        arrow: c.page.sort.dir === 1 ? '↑' : '↓',
      });
      return `<button class="wt chev"${retireAttrs('sort')} data-wact="sort" aria-label="${esc(title)}" data-tip="${esc(title)}" aria-haspopup="menu">${ACTIONS.sort.icon?.(c) ?? ''}${I.chevD}</button>`;
    }

    // 编辑页：改内容（保存 / 格式化）→ 怎么看（三态 / 大纲 / 演示）。
    // 预览态禁用而不隐藏：键在不在会左右后面的键位置，切模式时整条工具栏就抖。
    case 'ed-save':
      return `<button class="wt"${retireAttrs(id)} data-wact="ed-save" aria-label="${esc(t('保存'))}" data-tip="${esc(t('保存 ⌘S'))}"${ed?.dirty ? '' : ' disabled'}>${I.save}</button>`;
    case 'ed-format':
      return `<button class="wt"${retireAttrs(id)} data-wact="ed-format" aria-label="${esc(t('格式化'))}" data-tip="${esc(t('格式化'))}"${mode === 'preview' ? ' disabled' : ''}>${I.wrap}</button>`;
    case 'edMode': {
      const modeButton = (value: EditorMode, icon: string, label: string): string =>
        `<button data-wact="ed-mode" data-mode="${value}"${mode === value ? ' class="on"' : ''} aria-label="${esc(label)}" data-tip="${esc(label)}" aria-pressed="${mode === value}">${icon}</button>`;
      return `<div class="seg inbar" role="group" aria-label="${esc(t('编辑方式'))}"${retireAttrs('edMode')}>${modeButton('edit', I.pencil, t('编辑'))}${modeButton('preview', I.eye, t('预览'))}${modeButton('live', I.bolt, t('实时'))}</div>`;
    }
    case 'ed-outline':
      return `<button class="wt"${retireAttrs(id)} data-wact="ed-outline" aria-label="${esc(t('大纲'))}" data-tip="${esc(t('大纲'))}" aria-pressed="${ed?.outline ?? false}">${I.outline}</button>`;
    case 'ed-demo':
      return `<button class="wt"${retireAttrs(id)} data-wact="ed-demo" aria-label="${esc(t('演示'))}" data-tip="${esc(t('演示模式 ⌘⇧P'))}">${I.present}</button>`;

    // 便签：存为文件 / 换一张；格式化与三态复用编辑页那两枚键（同一个 `ed-` 动作名，执行在 main 里分流）。
    case 'scratch-save':
      return `<button class="wt"${retireAttrs(id)} data-wact="scratch-save" aria-label="${esc(t('存为文件'))}" data-tip="${esc(t('存为文件'))}">${I.down}</button>`;
    case 'scratch-fresh':
      return `<button class="wt"${retireAttrs(id)} data-wact="scratch-fresh" aria-label="${esc(t('换一张新便签'))}" data-tip="${esc(t('换一张新便签'))}">${I.filePlus}</button>`;

    // Hosts：刷新 / 列表・源码 / 系统内容 / 最终预览。保存按分组走，工具栏没有全局应用键。
    case 'hosts-refresh':
      return `<button class="wt"${retireAttrs(id)} data-wact="hosts-refresh" aria-label="${esc(t('刷新'))}" data-tip="${esc(t('刷新'))}">${I.rotate}</button>`;
    case 'hosts-viewSeg': {
      const view = c.hosts?.view ?? 'list';
      // 工具栏不随视图换键：停在系统内容 / 最终预览时列表 / 源码仍留在原位，只置灰。
      const locked = Boolean(c.hosts?.system || c.hosts?.final);
      const viewButton = (value: HostsView, icon: string, label: string): string =>
        `<button data-wact="hosts-view" data-hview="${value}" class="${view === value ? 'on' : ''}" aria-label="${esc(label)}" data-tip="${esc(label)}" aria-pressed="${view === value}"${locked ? ' disabled' : ''}>${icon}</button>`;
      return `<div class="seg inbar" role="group" aria-label="${esc(t('Hosts 编辑方式'))}"${retireAttrs(id)}>${viewButton('list', I.list, t('列表'))}${viewButton('source', I.editor, t('源码'))}</div>`;
    }
    case 'hosts-system': {
      const on = Boolean(c.hosts?.system);
      const tip = t('系统内容');
      return `<button class="wt"${retireAttrs(id)} data-wact="hosts-system" aria-label="${esc(tip)}" data-tip="${esc(tip)}" aria-pressed="${on}">${I.lock}</button>`;
    }
    case 'hosts-final': {
      const on = Boolean(c.hosts?.final);
      const tip = t('最终预览');
      return `<button class="wt"${retireAttrs(id)} data-wact="hosts-final" aria-label="${esc(tip)}" data-tip="${esc(tip)}" aria-pressed="${on}">${I.eye}</button>`;
    }

    // Shell：编辑方式 / 插入 / 保存，再是刷新与历史。保存按当前文件走。
    case 'shell-mode': {
      const mode = c.shell?.mode ?? 'live';
      const modeButton = (value: ShellMode, icon: string, label: string): string =>
        `<button data-wact="shell-mode" data-mode="${value}"${mode === value ? ' class="on"' : ''} aria-label="${esc(label)}" data-tip="${esc(label)}" aria-pressed="${mode === value}">${icon}</button>`;
      return `<div class="seg inbar" role="group" aria-label="${esc(t('Shell 编辑方式'))}"${retireAttrs(id)}>${modeButton('edit', I.pencil, t('编辑'))}${modeButton('preview', I.eye, t('预览'))}${modeButton('live', I.bolt, t('实时'))}</div>`;
    }
    case 'shell-insert':
      return `<button class="wt"${retireAttrs(id)} data-wact="shell-insert" aria-label="${esc(t('插入条目'))}" data-tip="${esc(t('插入条目'))}"${c.shell?.canInsert ? '' : ' disabled'}>${I.plus}</button>`;
    case 'shell-save':
      return `<button class="wt"${retireAttrs(id)} data-wact="shell-save" aria-label="${esc(t('保存'))}" data-tip="${esc(t('保存 ⌘S'))}"${c.shell?.dirty && !c.shell?.busy ? '' : ' disabled'}>${I.save}</button>`;
    case 'shell-refresh':
      return `<button class="wt"${retireAttrs(id)} data-wact="shell-refresh" aria-label="${esc(t('刷新扫描'))}" data-tip="${esc(t('刷新扫描'))}">${I.rotate}</button>`;
    case 'shell-history':
      return `<button class="wt"${retireAttrs(id)} data-wact="shell-history" aria-label="${esc(t('历史版本'))}" data-tip="${esc(t('历史版本'))}">${I.sortMtime}</button>`;

    // 其它页的专属键。
    case 'agentnew': {
      const tip = t('刷新对话 · 清空记录并开新会话');
      return `<button class="wt"${retireAttrs(id)} data-wact="agentnew" aria-label="${esc(tip)}" data-tip="${esc(tip)}"${c.agentEmpty ? ' disabled' : ''}>${I.rotate}</button>`;
    }
    case 'result-export': {
      const tip = t('导出当前这一份（⌘S）');
      return `<button class="wt"${retireAttrs(id)} data-wact="result-export" aria-label="${esc(tip)}" data-tip="${esc(tip)}">${I.down}</button>`;
    }
    case 'result-copy':
      return `<button class="wt"${retireAttrs(id)} data-wact="result-copy" aria-label="${esc(t('复制全文'))}" data-tip="${esc(t('复制全文'))}">${I.copy}</button>`;
    case 'result-reveal':
      return `<button class="wt"${retireAttrs(id)} data-wact="result-reveal" aria-label="${esc(t('在 Finder 中显示源文件'))}" data-tip="${esc(t('在 Finder 中显示源文件'))}">${I.folder}</button>`;
    case 'sessnew':
      return `<button class="wt"${retireAttrs(id)} data-wact="sessnew" aria-label="${esc(t('新会话'))}" data-tip="${esc(t('新会话'))}">${I.plus}</button>`;

    default:
      return '';
  }
}

/**
 * 窗口工具栏分两段：**全局**（收起态最左的收放、最右的便签 / Agent / 搜索）与**焦点面板的工具**（中间整段，换焦点就换组）。
 * 面板工具不再在这里手拼：按页面取 toolbarLayoutFor(store.toolbar, scope)，逐组渲染 TOOLBAR_ITEMS。
 * 组是动作的语义分类，用户只改组序 / 组内序 / 收起；组里一项都不剩时整组不画。
 * 设置 / 文档 / 欢迎页没有面板工具，只剩身份与全局。
 * 气泡一律走 data-tip（悬停 120ms 就出）；data-item / data-retire 是窄窗运行时让位的钩子（panes.ts）。
 */
export function toolbarHTML(c: ToolbarCtx): string {
  // 收起态顶栏最左那枚：那颗按钮原本在侧栏顶部，收起后侧栏只剩图标列，展开入口跟着顶栏走。
  // 展开态它也在 DOM 里，只是 CSS 不显示——同一个开关两个落点，不靠 JS 换图标。
  const railTip = t('展开侧栏 ⌘S');
  const railButton = `<button class="wt tbrail" data-act="rail" aria-label="${esc(railTip)}" data-tip="${esc(railTip)}">${I.railToggle}</button>`;
  // 搜索收到最右一格：跟各组装一样套一枚胶囊，靠 margin-left:auto 贴住窗口右缘。
  // 它不参与窄窗让位——藏的是面板组，搜索一直在（⇧⇧ 只是指路，按钮本身就是完整入口）。
  // 搜索不给气泡：图标 + 「搜索」+ ⇧⇧ 已经说清点了干什么、快捷键是什么，再浮一层字只是重复。
  const search = `<div class="tg"><button class="wt tbsearch" data-act="search" aria-label="${esc(
    t('搜索 ⇧⇧'),
  )}">${I.search}<span class="tx">${esc(t('搜索'))}</span><kbd>⇧⇧</kbd></button></div>`;
  // 右端三枚窗口级入口：便签、打开 Agent、搜索。不看目录与选中项，所以常驻、不参与窄窗让位。
  // 便签与 Agent 同属「窗口级入口」，共用一个胶囊（多占一枚键 + 组内 2px 缝）；搜索仍单独一个。
  const scratchTip = t('便签 ⌥⌘N');
  const scratchButton = `<button class="wt" data-wact="openScratch" aria-label="${esc(scratchTip)}" data-tip="${esc(scratchTip)}">${I.sticky}</button>`;
  const agentTip = t('打开 Agent 面板');
  const agentButton = `<button class="wt" data-wact="openAgent" aria-label="${esc(agentTip)}" data-tip="${esc(agentTip)}">${I.spark}</button>`;
  const rightCluster = `<div class="tb-right">${toolbarGroup('window', scratchButton, agentButton)}${search}</div>`;

  const scope = toolbarScopeOf(c.page);
  const env = toolbarEnv(c);
  const layout = scope ? toolbarLayoutFor(store.toolbar, scope) : null;
  let groups = '';
  let any = false;
  if (layout) {
    for (const gid of layout.groups) {
      const ids = layout.order[gid] ?? [];
      const parts = ids
        .filter((id) => !layout.hidden.includes(id) && TOOLBAR_ITEMS[id]?.applies(env))
        .map((id) => toolbarItemHTML(id, c));
      if (!parts.length) continue;
      any = true;
      groups += toolbarGroup(gid, ...parts);
    }
  }

  // 非目录页：身份 + 这一页的工具组 + 全局的便签 / Agent / 搜索。设置 / 文档 / 欢迎没有专属动作，只剩身份与全局。
  const identity = pageIdentity(c.page);
  const identityHTML = identity
    ? `<span class="tb-ctx" data-retire="10">${identity.icon}<span class="nm">${esc(identity.label)}</span></span>`
    : '';
  // 用户把这一页的工具全收起：留一枚可点的空态，别让中间变成一块无法解释的空白。
  const empty =
    scope && !any
      ? `<button class="tb-empty" data-act="edit" data-retire="11" aria-label="${esc(t('面板工具已全部收起 · 编辑'))}">${esc(t('面板工具已全部收起 · 编辑'))}</button>`
      : '';

  return `${railButton}${identityHTML}${groups}${empty}${rightCluster}`;
}
