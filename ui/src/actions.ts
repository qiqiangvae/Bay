import { docIcon } from './doc';
import { baseName, esc } from './format';
import { t } from './i18n';
import { I } from './icons';
import { SORT_LABEL } from './state';
import { scratchMarkdown, scratchMeta } from './scratch';
import { isFormattable, isJsonName, isMarkdownName } from './textfile';
import type { EditorMode, Page, PageKind, ScratchType, ThemeMode } from './types';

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
    enabled: onDir,
  },
  newFolder: {
    label: () => t('新建文件夹'),
    hint: '⌘⇧N',
    icon: () => I.folderPlus,
    enabled: (c) => onDir(c) && !c.search,
  },
  newFile: {
    label: () => t('新建文件'),
    hint: '⌘N',
    icon: () => I.filePlus,
    enabled: (c) => onDir(c) && !c.search,
  },
  rename: {
    label: () => t('重命名'),
    hint: '↵',
    icon: () => I.pencil,
    // 行内重命名一次只认一个名字，多选时整项不出现；
    // 搜索态里改目录名会让它下面所有结果行的路径一起失效，目录结果不给这项。
    enabled: (c) => onDir(c) && oneSelected(c) && !(c.search && c.leadIsDir),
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
    enabled: (c) => onDir(c) && c.sel > 0,
  },
  extract: {
    icon: () => I.extract,
    label: () => t('解压到此处'),
    enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsArchive === true,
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
    enabled: (c) => onDir(c) && c.clip > 0 && !c.search,
  },
  copyName: {
    icon: () => I.copyName,
    label: () => t('复制名称'),
    menuLabel: (c) =>
      plural(c.sel, t('复制名称'), t('复制 {n} 个名称', { n: c.sel })),
    enabled: (c) => onDir(c) && c.sel > 0,
  },
  pinPath: { icon: () => I.pin, label: () => t('固定到侧边栏'), enabled: (c) => onDir(c) && oneSelected(c) && c.leadIsDir },
  pinPage: { icon: () => I.pin, label: () => t('固定到侧边栏'), enabled: (c) => !c.page.pinned },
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
  welcome: () => ({ icon: I.compass, label: t('欢迎页') }),
};

/** 目录页没有身份（工具栏铺五组、状态区写路径、侧栏标签按固定路径取）：返回 null，由调用方自己分。 */
export function pageIdentity(page: Page): { icon: string; label: string } | null {
  if (page.kind === 'dir') return null;
  return PAGE_IDENTITY[page.kind](page);
}

/** 每组外面那层 .tg 就是胶囊：组内 2px 间距，组间 12px 留白；皮肤只用改 .tg 的样子。 */
const toolbarGroup = (name: string, ...parts: string[]): string =>
  `<div class="tg" data-g="${name}">${parts.join('')}</div>`;

/**
 * 编辑页在工具栏上的两组：改内容（保存 / 格式化）→ 怎么看（编辑 / 预览 / 实时、大纲、演示）。
 * 只在读得进来时出现（`c.editorTools` 由调用方按加载态给）；每一项都是一枚图标键，与目录页同一套形态，
 * 名字与快捷键走 aria-label / data-tip（悬停 120ms 出）。data-g 是窄窗退场的钩子，路径见 style.css。
 */
function editorToolsHTML(c: ToolbarCtx): string {
  const ed = c.editorTools;
  if (!ed) return '';
  const name = baseName(c.page.path);
  const md = isMarkdownName(name);
  const save = `<button class="wt" data-wact="ed-save" aria-label="${esc(t('保存'))}" data-tip="${esc(t('保存 ⌘S'))}"${ed.dirty ? '' : ' disabled'}>${I.save}</button>`;
  // 预览态禁用而不隐藏：键在不在会左右后面的键位置，切模式时整条工具栏就抖。
  const formatTip = '格式化';
  const format = isFormattable(name)
    ? `<button class="wt" data-g="ed-format" data-wact="ed-format" aria-label="${esc(formatTip)}" data-tip="${esc(formatTip)}"${ed.mode === 'preview' ? ' disabled' : ''}>${I.wrap}</button>`
    : '';
  const modeButton = (mode: EditorMode, icon: string, label: string): string =>
    `<button data-wact="ed-mode" data-mode="${mode}"${ed.mode === mode ? ' class="on"' : ''} aria-label="${esc(label)}" data-tip="${esc(label)}" aria-pressed="${ed.mode === mode}">${icon}</button>`;
  // 三态 / 大纲 / 演示都只对 Markdown 有意义：JSON 与纯文本只有上面的保存与格式化。
  const view = md
    ? toolbarGroup(
        'ed-view',
        `<div class="seg inbar" role="group" aria-label="${esc(t('编辑方式'))}">${modeButton('edit', I.pencil, t('编辑'))}${modeButton('preview', I.eye, t('预览'))}${modeButton('live', I.bolt, t('实时'))}</div>`,
        `<button class="wt" data-g="ed-extra" data-wact="ed-outline" aria-label="${esc(t('大纲'))}" data-tip="${esc(t('大纲'))}" aria-pressed="${ed.outline}">${I.outline}</button>`,
        `<button class="wt" data-g="ed-extra" data-wact="ed-demo" aria-label="${esc(t('演示'))}" data-tip="${esc(t('演示模式 ⌘⇧P'))}">${I.present}</button>`,
      )
    : '';
  return toolbarGroup('ed-file', save, format) + view;
}

/**
 * 便签在工具栏上的组：改内容（存为文件 / 换一张 / 格式化）→ 怎么看（三态 / 大纲）。
 * 存为文件与换一张是便签专属；格式化与三态复用编辑页那两枚键（同一个 `ed-` 动作名，执行在 main 里分流）。
 */
function scratchToolsHTML(c: ToolbarCtx): string {
  const ed = c.editorTools;
  if (!ed) return '';
  const type = c.page.scratchType ?? 'md';
  const meta = scratchMeta(type);
  const md = scratchMarkdown(type);
  const saveTip = t('存为文件');
  const freshTip = t('换一张新便签');
  const save = `<button class="wt" data-wact="scratch-save" aria-label="${esc(t('存为文件'))}" data-tip="${esc(saveTip)}">${I.down}</button>`;
  const fresh = `<button class="wt" data-wact="scratch-fresh" aria-label="${esc(freshTip)}" data-tip="${esc(freshTip)}">${I.filePlus}</button>`;
  const format = meta.format
    ? `<button class="wt" data-wact="ed-format" aria-label="${esc(t('格式化'))}" data-tip="${esc(t('格式化'))}"${ed.mode === 'preview' ? ' disabled' : ''}>${I.wrap}</button>`
    : '';
  const modeButton = (mode: EditorMode, icon: string, label: string): string =>
    `<button data-wact="ed-mode" data-mode="${mode}"${ed.mode === mode ? ' class="on"' : ''} aria-label="${esc(label)}" data-tip="${esc(label)}" aria-pressed="${ed.mode === mode}">${icon}</button>`;
  // 三态 / 大纲只对 Markdown 有意义，与编辑页同一套判断。
  const view = md
    ? toolbarGroup(
        'ed-view',
        `<div class="seg inbar" role="group" aria-label="${esc(t('编辑方式'))}">${modeButton('edit', I.pencil, t('编辑'))}${modeButton('preview', I.eye, t('预览'))}${modeButton('live', I.bolt, t('实时'))}</div>`,
        `<button class="wt" data-g="ed-extra" data-wact="ed-outline" aria-label="${esc(t('大纲'))}" data-tip="${esc(t('大纲'))}" aria-pressed="${ed.outline}">${I.outline}</button>`,
      )
    : '';
  return toolbarGroup('scratch-file', save, fresh) + (format ? toolbarGroup('ed-file', format) : '') + view;
}

/**
 * 焦点面板自己的那组工具：作用对象是这块面板里的东西，换焦点就整组换。
 * 目录页的五组在 toolbarHTML 里拼（它们共用动作表），这里只有非目录页的几种专属动作。
 */
function panelToolsHTML(c: ToolbarCtx): string {
  if (c.page.kind === 'scratch') return scratchToolsHTML(c);
  if (c.page.kind === 'editor') return editorToolsHTML(c);
  if (c.page.kind === 'agent') {
    const tip = t('刷新对话 · 清空记录并开新会话');
    return toolbarGroup(
      'agent',
      `<button class="wt" data-wact="agentnew" aria-label="${esc(tip)}" data-tip="${esc(tip)}"${c.agentEmpty ? ' disabled' : ''}>${I.rotate}</button>`,
    );
  }
  if (c.page.kind === 'translation') {
    const exportTip = t('导出当前这一份（⌘S）');
    return toolbarGroup(
      'result',
      `<button class="wt" data-wact="result-export" aria-label="${esc(exportTip)}" data-tip="${esc(exportTip)}">${I.down}</button>`,
      `<button class="wt" data-wact="result-copy" aria-label="${esc(t('复制全文'))}" data-tip="${esc(t('复制全文'))}">${I.copy}</button>`,
      `<button class="wt" data-wact="result-reveal" aria-label="${esc(t('在 Finder 中显示源文件'))}" data-tip="${esc(t('在 Finder 中显示源文件'))}">${I.folder}</button>`,
    );
  }
  if (c.page.kind === 'sessions') {
    return toolbarGroup(
      'sessions',
      `<button class="wt" data-wact="sessnew" aria-label="${esc(t('新会话'))}" data-tip="${esc(t('新会话'))}">${I.plus}</button>`,
    );
  }
  return '';
}

/**
 * 窗口工具栏分两段：**全局**（收起态最左的收放、最右紧挨搜索的打开 Agent）与**焦点面板的工具**（中间整段，换焦点就换组）。
 * 目录页铺五组——文件 → 搬运 → 分栏 → 打开（终端 / 编辑器）→ 显示；非目录页铺这一页自己的动作（编辑 / Agent / 结果 / 会话），
 * 没有专属动作的页面（设置 / 文档 / 欢迎）只剩身份。
 * 组间不再画竖线，只靠留白分开：组身是一枚描边胶囊，三套皮肤位置与组内顺序一致，只有组身的样子跟着皮肤换。
 * 搬运组和显示组都不是「一个动作一个按钮」（带目标菜单的控件、分段控件、开关），所以在这里单独拼，不 map 动作表。
 * 窗口级的外观控件在侧栏底部（设置齿轮那排），这里只管焦点面板；气泡一律走 data-tip（悬停 120ms 就出）。
 * 窗口变窄时整组退场（CSS 的 container query，阈值在 style.css 里），这里只负责给每组挂 data-g 当钩子。
 */
export function toolbarHTML(c: ToolbarCtx): string {
  // 收起态顶栏最左那枚：那颗按钮原本在侧栏顶部，收起后侧栏只剩图标列，展开入口跟着顶栏走。
  // 展开态它也在 DOM 里，只是 CSS 不显示——同一个开关两个落点，不靠 JS 换图标。
  const railTip = t('展开侧栏 ⌘S');
  const railButton = `<button class="wt tbrail" data-act="rail" aria-label="${esc(railTip)}" data-tip="${esc(railTip)}">${I.railToggle}</button>`;
  // 搜索收到最右一格：跟各组装一样套一枚胶囊，靠 margin-left:auto 贴住窗口右缘。
  // 它不参与窄窗让位——藏的是组，搜索一直在（⇧⇧ 只是指路，按钮本身就是完整入口）。
  // 搜索不给气泡：图标 + 「搜索」+ ⇧⇧ 已经说清点了干什么、快捷键是什么，再浮一层字只是重复。
  const search = `<div class="tg"><button class="wt tbsearch" data-act="search" aria-label="${esc(
    t('搜索 ⇧⇧'),
  )}">${I.search}<span class="tx">${esc(t('搜索'))}</span><kbd>⇧⇧</kbd></button></div>`;
  // 右端三枚窗口级入口：便签、打开 Agent、搜索。不看目录与选中项，所以常驻、不参与窄窗让位。
  // 目录页「打开」组里的终端 / 编辑器要拿焦点面板的当前目录 / 选中项，仍是面板专属。
  // 便签与 Agent 同属「窗口级入口」，共用一个胶囊（多占一枚键 + 组内 2px 缝）；搜索仍单独一个。
  const scratchTip = t('便签 ⌥⌘N');
  const scratchButton = `<button class="wt" data-wact="openScratch" aria-label="${esc(scratchTip)}" data-tip="${esc(scratchTip)}">${I.sticky}</button>`;
  const agentTip = t('打开 Agent 面板');
  const agentButton = `<button class="wt" data-wact="openAgent" aria-label="${esc(agentTip)}" data-tip="${esc(agentTip)}">${I.spark}</button>`;
  const rightCluster = `<div class="tb-right">${toolbarGroup('window', scratchButton, agentButton)}${search}</div>`;
  // 非目录页：身份 + 这一页自己的工具组 + 全局的打开 Agent / 搜索。设置 / 文档 / 欢迎没有专属动作，只剩身份与全局。
  const identity = pageIdentity(c.page);
  if (identity) {
    return `${railButton}<span class="tb-ctx">${identity.icon}<span class="nm">${esc(identity.label)}</span></span>${panelToolsHTML(c)}${rightCluster}`;
  }

  const button = (id: ActionId) => {
    const action = ACTIONS[id];
    const title = actionTitle(id, c);
    const disabled = action.enabled(c) ? '' : ' disabled';
    return `<button class="wt" data-wact="${id}" aria-label="${esc(title)}" data-tip="${esc(title)}"${disabled}>${action.icon?.(c) ?? ''}</button>`;
  };

  const target = c.targets.find((t) => t.pageId === c.defaultTarget) ?? c.targets[0];
  const canTransfer = ACTIONS.copyTo.enabled(c);
  const transferTitle = target ? t('复制到{target} F5', { target: target.label }) : t('复制到另一个面板 F5');
  const chevTitle = target
    ? t('选择复制或移动的目标：{targets}', { targets: c.targets.map((item) => item.label).join('、') })
    : t('复制或移动到另一个面板');
  const transfer = `<span class="wtsplit">
    <button class="wt" data-wact="copyTo"${target ? ` data-wtarget="${target.pageId}"` : ''} aria-label="${esc(transferTitle)}" data-tip="${esc(transferTitle)}"${canTransfer ? '' : ' disabled'}>${ACTIONS.copyTo.icon?.(c) ?? ''}</button>
    <button class="wt chev" data-wact="transfer" aria-label="${esc(chevTitle)}" data-tip="${esc(chevTitle)}" aria-haspopup="menu"${canTransfer ? '' : ' disabled'}>${I.chevD}</button>
  </span>`;

  // 显示方式用三段控件：当前模式直接可读，不再靠按钮换自己的图标。
  // 选中态和 .seg 的其它用法一样，靠 class="on" 亮；aria-pressed 只给读屏。
  const viewButton = (mode: 'list' | 'icons' | 'columns', label: string, icon: string) => {
    const on = c.page.mode === mode;
    return `<button data-wview="${mode}" aria-label="${label}" data-tip="${label}" aria-pressed="${on}" class="${on ? 'on' : ''}">${icon}</button>`;
  };
  const view = `<div class="seg inbar" role="group" aria-label="${esc(t('显示方式'))}">
    ${viewButton('list', t('列表'), I.list)}
    ${viewButton('icons', t('图标'), I.grid)}
    ${viewButton('columns', t('分栏'), I.columns)}
  </div>`;

  const sortTitle = t('排序：{sort} {arrow}', {
    sort: t(SORT_LABEL[c.page.sort.key]),
    arrow: c.page.sort.dir === 1 ? '↑' : '↓',
  });
  const sort = `<button class="wt chev" data-wact="sort" aria-label="${esc(sortTitle)}" data-tip="${esc(sortTitle)}" aria-haspopup="menu">${ACTIONS.sort.icon?.(c) ?? ''}${I.chevD}</button>`;

  // 显示组：刷新、视图、排序、隐藏文件、简介。作用对象都是焦点面板的列表，不是窗口级开关。
  // 刷新放最前：先重读列表，再看怎么显示。
  const hidden = `<button class="wt" data-wact="hidden" aria-label="${esc(actionTitle('hidden', c))}" data-tip="${esc(actionTitle('hidden', c))}" aria-pressed="${c.showHidden}">${ACTIONS.hidden.icon?.(c) ?? ''}</button>`;
  const inspTitle = actionTitle('inspector', c);
  const insp = `<button class="wt" data-wact="inspector" aria-label="${esc(inspTitle)}" data-tip="${esc(inspTitle)}" aria-pressed="${c.inspector}">${I.info}</button>`;

  // 废纸篓页的文件组整组换掉：新建 / 重命名在废纸篓里没有意义，删除是「放回」与「彻底删掉」。
  // 清空是全页动作、不看选中项，所以不跟选中态走，只在废纸篓为空时置灰。
  const fileGroup = c.trash
    ? toolbarGroup(
        'file',
        button('restore'),
        button('deleteNow'),
        `<button class="wt" data-wact="emptyTrash" aria-label="${esc(actionTitle('emptyTrash', c))}" data-tip="${esc(actionTitle('emptyTrash', c))}"${c.empty ? ' disabled' : ''}>${ACTIONS.emptyTrash.icon?.(c) ?? ''}</button>`,
      )
    : toolbarGroup('file', button('newFolder'), button('newFile'), button('rename'), button('trash'), button('copyPath'));

  return [
    railButton,
    fileGroup,
    toolbarGroup('move', transfer),
    toolbarGroup('split', button('splitRow'), button('splitCol')),
    toolbarGroup('open', button('openTerminal'), button('openEditor')),
    toolbarGroup('view', button('refresh'), view, sort, hidden, insp),
    rightCluster,
  ].join('');
}
