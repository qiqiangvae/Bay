import { ipc } from './ipc';
import * as log from './log';
import { dropTask, patchTask, taskList, upsertTask } from './tasks';
import { LOCALE_PREFS, resolveLocale, setLocale, t, uiLang, type LocalePref } from './i18n';
import * as L from './layout';
import { accentVars, cleanAccent } from './accent';
import { applyFileIconTheme } from './fileicons';
import { applyUiIconTheme } from './icons';
import type {
  AppIconPalette,
  CatFlavor,
  Clipboard,
  ColWidths,
  CompareOpenPlace,
  ConflictPolicy,
  FileIconTheme,
  UiIconTheme,
  Entry,
  EditorMode,
  DemoBg,
  FsError,
  GlassTier,
  ListColumn,
  ListDensity,
  ListFontWeight,
  ListTextSize,
  NewGroupMode,
  Page,
  PageDefaults,
  PageView,
  PaneBar,
  PinPathStyle,
  PlaceInfo,
  ScrollAnchor,
  Skin,
  SortKey,
  SpaceColor,
  ThemeMode,
  ViewMode,
  VolumeInfo,
  Workspace,
} from './types';
import type { SystemClip } from './clip';
import { expand, parentOf, pretty, samePath } from './format';
import { isScratchType } from './scratch';
import { TRANSLATE_LANGS, type TranslateLang } from './translate';
import type { CompareLayout, ResultView } from './result';
import { DEMO_BGS, FILE_ICON_THEMES, SKINS, THEME_MODES, UI_ICON_THEMES } from './appearance';
import { isEditFamily, type EditFamily } from './textfile';
import { cleanToolbarPrefs, type ToolbarPrefs } from './toolbarlayout';
import { displayedIds, ensureInvariants, isDirPage, makeWorkspace, normalizeGroupList, PALETTE, pageById, reconcilePlaceTabs } from './workspace';
import type { PlaceTab } from './workspace';

export {
  FILE_ICON_LABEL,
  FILE_ICON_THEMES,
  SKIN_LABEL,
  SKINS,
  THEME_LABEL,
  THEME_MODES,
  UI_ICON_LABEL,
  UI_ICON_THEMES,
} from './appearance';

export const SORT_KEYS: SortKey[] = ['name', 'mtime', 'ctime', 'size', 'kind', 'ext'];
/** 排序菜单与「默认排序」共用的文案；键与 SortKey 同名。 */
export const SORT_LABEL: Record<SortKey, string> = {
  name: '名称',
  mtime: '修改日期',
  ctime: '创建日期',
  size: '大小',
  kind: '种类',
  ext: '扩展名',
};
/** 列表里可开关、可拖动换位的五列：这个顺序只是默认顺序，用户拖过的以 state.json 为准。 */
export const LIST_COLUMNS: ListColumn[] = ['mtime', 'ctime', 'size', 'kind', 'ext'];
export const LIST_COLUMN_LABEL: Record<ListColumn, string> = {
  mtime: '修改日期',
  ctime: '创建日期',
  size: '大小',
  kind: '种类',
  ext: '扩展名',
};
export const CONFLICT_POLICIES: ConflictPolicy[] = ['ask', 'replace', 'skip'];
export const GLASS_TIERS: GlassTier[] = ['regular', 'clear'];
export const APP_ICON_PALETTES: AppIconPalette[] = ['new', 'graphite', 'paper'];
export const CAT_FLAVORS: CatFlavor[] = ['auto', 'latte', 'frappe', 'macchiato', 'mocha'];
export const VIEW_MODES: ViewMode[] = ['list', 'icons', 'columns'];
export const EDITOR_MODES: EditorMode[] = ['edit', 'preview', 'live'];
export const PIN_PATH_STYLES: PinPathStyle[] = ['fold', 'initial', 'ellipsis'];
export const LIST_DENSITIES: ListDensity[] = ['ultra', 'compact', 'normal', 'comfy'];
export const LIST_TEXT_SIZES: ListTextSize[] = ['small', 'normal', 'large'];
export const LIST_FONT_WEIGHTS: ListFontWeight[] = ['fine', 'regular', 'bold'];
/** 焦点指示条的两档：设置里的顺序，默认在下面。 */
export const PANE_BARS: PaneBar[] = ['bottom', 'top'];
/** 新建面板区的五种模式：顺序即设置里的顺序。 */
export const NEW_GROUP_MODES: NewGroupMode[] = ['current', 'home', 'agent', 'welcome', 'path'];
/** 侧栏 ＋ 的悬停气泡只用短名，别把「主目录（Home）」这类长名拼进去。 */
export const NEW_GROUP_MODE_LABEL: Record<NewGroupMode, string> = {
  current: '从当前路径',
  home: '主目录',
  agent: 'Agent',
  welcome: '欢迎页',
  path: '自定义路径',
};
/** 四档行高（px）：列表每一行的高度，也决定一屏看得到几条。 */
export const ROW_HEIGHT: Record<ListDensity, number> = { ultra: 20, compact: 24, normal: 28, comfy: 34 };
/** 三档字号（px）：列表正文；表头比它小 1px。 */
export const LIST_FONT_SIZE: Record<ListTextSize, number> = { small: 12, normal: 12.5, large: 14 };
/**
 * 三档字重，按 SF 的真实档位取：400 Regular / 500 Medium / 600 Semibold。
 * 系统正文是 Regular——HIG 的十一个文字样式全部以 Regular 起手，只有 Headline 是 Semibold，
 * 所以「常规」对应 400 而不是 500。500 单独留一档叫「中等」。
 */
export const LIST_FONT_WEIGHT_VALUE: Record<ListFontWeight, number> = { fine: 400, regular: 500, bold: 600 };
/** 演示模式的五档正文字号（px）：设置页与演示浮条的 ± 共用这一份。 */
export const DEMO_FONT_SIZES: number[] = [16, 18, 20, 22, 24];

/** 编辑页正文字号：与「演示模式字号」分开——一个是日常改文件，一个是投屏讲稿。 */
export const EDITOR_FONT_SIZES: number[] = [12, 13, 15, 17];
export const EDITOR_FONT_DEFAULT = 13;
export const DEMO_FONT_DEFAULT = 18;

/** state.json 里的值只认这五档：坏值 / 旧版缺字段都落到最近的一档。 */
export function clampDemoFontSize(size: unknown): number {
  const value = typeof size === 'number' && Number.isFinite(size) ? size : DEMO_FONT_DEFAULT;
  return DEMO_FONT_SIZES.reduce((best, size) => (Math.abs(size - value) < Math.abs(best - value) ? size : best), DEMO_FONT_DEFAULT);
}

/** 分栏时非焦点面板压暗多少（百分比）：默认 5.5%，范围 0–20。 */
export const PANE_DIM_DEFAULT = 5.5;
export const PANE_DIM_MIN = 0;
export const PANE_DIM_MAX = 20;
/** 暗色下要压得更狠才看得出差：同一档观感实测是亮色的 3.6 倍 alpha（亮 5.5% ↔ 暗 20%）。 */
export const PANE_DIM_DARK_RATIO = 3.6;

/** state.json 里的非焦点压暗：坏值落默认，越界夹回 0–20。 */
export function clampPaneDim(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return PANE_DIM_DEFAULT;
  return Math.min(PANE_DIM_MAX, Math.max(PANE_DIM_MIN, value));
}

/** 演示里 ⌘+ / ⌘−：沿五档走一格，到头就停。 */
export function stepDemoFontSize(size: number, delta: number): number {
  const at = DEMO_FONT_SIZES.indexOf(size);
  if (at < 0) return clampDemoFontSize(size);
  return DEMO_FONT_SIZES[Math.min(DEMO_FONT_SIZES.length - 1, Math.max(0, at + delta))];
}

/** 没指定字体时的栈；指定了字体时排第一、它兜底。 */
export const DEFAULT_LIST_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif';
/** 每种排序键的默认方向：名称/种类正序，时间/大小倒序。 */
export const SORT_DIR: Record<SortKey, 1 | -1> = { name: 1, mtime: -1, ctime: -1, size: -1, kind: 1, ext: 1 };

/** 搜索的默认过滤规则：原来那 7 个内置目录名，现在只是这份规则文本的默认值。 */
export const DEFAULT_SEARCH_IGNORE = [
  'node_modules/',
  '.git/',
  'target/',
  'dist/',
  'build/',
  '.next/',
  '.venv/',
].join('\n');

/** 侧栏拖宽的范围；246 是 ⌘\ 展开的默认宽度，92 是窄轨（CSS 固定）。 */
export const SIDEBAR_WIDTH = { def: 246, min: 200, max: 420 };
/** 名称列的下限，与 CSS 里 --cols 的 minmax(170px, 1fr) 是同一个数。 */
export const NAME_COL_MIN = 170;
/** 列表里可拖的三列：各自的下限、上限与默认宽度。 */
export const COL_WIDTH: Record<keyof ColWidths, { min: number; max: number; def: number }> = {
  mtime: { min: 80, max: 320, def: 118 },
  ctime: { min: 80, max: 320, def: 118 },
  size: { min: 56, max: 220, def: 76 },
  kind: { min: 64, max: 260, def: 96 },
  ext: { min: 48, max: 160, def: 64 },
};
/** 搜索态「位置」那一列：固定宽，不给拖（表头里没有它的手柄）。 */
export const LOC_WIDTH = 170;

export type Store = {
  home: string;
  workspaces: Workspace[];
  wsIndex: number;
  showHidden: boolean;
  /** 按名称排序时文件夹置顶（默认关）：开了只有按名称排时文件夹在前，其余键文件夹跟文件混排。 */
  foldersOnTop: boolean;
  /** 「始终显示的隐藏项」名单：一行一条按条目名匹配，`*` / `?` 通配；空串＝没有例外。 */
  alwaysShowHidden: string;
  /** 搜索时是否应用过滤规则；结果底部的「显示这些目录」只管这一次。 */
  skipSearchNoise: boolean;
  /** 全局过滤规则（一行一条，gitignore 语法）；空串＝不过滤。 */
  searchIgnore: string;
  rail: boolean;
  /** 隐藏工具栏与状态栏：窗口只剩侧栏与面板，退出即记住。 */
  hideChrome: boolean;
  /** 明暗模式：只换颜色语义，不动结构。 */
  theme: ThemeMode;
  /** 强调色（#rrggbb）；空串＝内置海青，亮暗两档由样式表给。 */
  accent: string;
  /** 主题：结构与材质打包的预设。 */
  skin: Skin;
  /** 液态玻璃的浓度档；只在 skin 是 glass 时有意义。 */
  glass: GlassTier;
  /** 应用图标配色：一款窗外海，三档渐变。只作用于运行中的 Dock 与关于页。 */
  iconPalette: AppIconPalette;
  /** 文件类型图标来源；bay 是内置手绘那套。 */
  fileIcons: FileIconTheme;
  /** 界面操作图标的主题：两套按角色上色的开源轮廓，或原来的线条。 */
  uiIcons: UiIconTheme;
  /** Catppuccin 的风味；auto 跟随亮暗，只在 fileIcons 是 catppuccin 时有意义。 */
  catFlavor: CatFlavor;
  /** 界面语言偏好：system 按 macOS 的语言，其余两档锁定。 */
  locale: LocalePref;
  /** 启动时读到的系统首选语言（运行期字段，不持久化）；`system` 档解析用它。 */
  systemLang: string;
  /** 默认外部应用：bundle id，空串表示自动取第一个可用项。 */
  terminalApp: string;
  editorApp: string;
  defaultMode: ViewMode;
  defaultSort: SortKey;
  /** 编辑页打开 Markdown 时默认落在哪一态；只影响新开的编辑页，面板里切过的不回写。 */
  editorMode: EditorMode;
  editorFontSize: number;
  editorWrap: boolean;
  /** 专注模式：只亮光标所在段落；打字机模式：光标行保持在视口中央。 */
  editorFocus: boolean;
  editorTypewriter: boolean;
  /** 打开编辑页时自动撑满所在面板区；只作用于打开动作，撑满本身仍是运行态、不落盘。 */
  editorMaximize: boolean;
  /** 演示模式的正文字号（px）；设置页与演示里的 ⌘+ / ⌘− 共用。 */
  demoFontSize: number;
  /** 演示模式铺满窗口的纸面颜色；设置页定默认，演示浮条里换的只影响那一次。 */
  demoBg: DemoBg;
  /** 分栏时非焦点面板整体压暗的百分比（0–20）；暗色下按 PANE_DIM_DARK_RATIO 放大。 */
  paneDim: number;
  /** 新建面板区装什么；拿不到目录（焦点不是目录页 / 自定义路径不可用）时落欢迎页。 */
  newGroupMode: NewGroupMode;
  /** 「自定义路径」模式用的目录；空串＝打开欢迎页。 */
  newGroupPath: string;
  /** 双击 / ⌘↓ / ⌘O 默认用 Bay 编辑的类型族；空数组＝照旧交给系统默认应用。 */
  doubleClickEdit: EditFamily[];
  /** 上面那条的补充：一行一条通配，只匹配文件名；与类型族是「或」。 */
  doubleClickPatterns: string;
  /** 启动时是否收起侧栏；不受运行期 ⌘\ 影响。 */
  railStart: boolean;
  /** 侧栏展开宽度（px）；⌘\ 收起成固定窄轨，展开回到这个值。 */
  sidebarWidth: number;
  /** 列表行高、字号与字重的档位；字体是系统字体族名，空串=系统默认栈。 */
  listDensity: ListDensity;
  listTextSize: ListTextSize;
  listFontWeight: ListFontWeight;
  /** 焦点面板底部那条 2px 强调色画在上面还是下面；默认下面。 */
  paneBar: PaneBar;
  /** 列表列项的顺序（含关掉的列）；名称列固定在最左，不在此列。 */
  listColumnOrder: ListColumn[];
  /** 关掉的列：顺序还在上面那份里，重新打开时回到原处。 */
  listColumnHidden: ListColumn[];
  /** 工具栏布局的差量：按页面存组顺序、组内顺序与收起集合；缺省跟随代码里的默认布局。 */
  toolbar: ToolbarPrefs;
  fontFamily: string;
  /** 固定标签第二块（当前路径）的缩写方式。 */
  pinPathStyle: PinPathStyle;
  /** 固定标签漂走后隐去固定名称：漂移行只留当前路径，不排「名称 | 路径」。 */
  pinHideDriftName: boolean;
  conflict: ConflictPolicy;
  /** Agent 的启动命令；空串＝未配置。从 DMG / 访达启动时 PATH 里没有 nvm / homebrew，所以可以填绝对路径。 */
  agentCommand: string;
  /** 翻译的默认目标语言；「翻译为 ▸」只临时覆盖一次，不改这里。 */
  translateLang: TranslateLang;
  /** 「翻译为 ▸」里的常用语言，最多三项；一个都不留时这条子菜单不出现。 */
  translateQuickLangs: TranslateLang[];
  /** 能力 · 翻译的总开关：关掉＝相关动作从所有菜单里消失。 */
  translateEnabled: boolean;
  /** 翻译这条能力的规则（空 = 用内置那份）；建会话时随系统提示词交给 agent。 */
  translateRules: string;
  /** 结果面板新开时放哪：当前面板区右侧，还是单独一个面板区。 */
  compareOpenPlace: CompareOpenPlace;
  /** 结果面板打开时落在哪个视图：原文 / 译文 / 对照。 */
  resultView: ResultView;
  /** 对照里两块默认怎么摆：左右并排还是上下；面板太窄时自动上下。 */
  compareLayout: CompareLayout;
  /** 对照里上下两块是否按相同比例同步滚动。 */
  compareSyncScroll: boolean;
  /** 命中缓存就直接复用上次结果；关掉＝每次都重新请求。 */
  cacheEnabled: boolean;
  /** 检查到新版本就在后台先把 dmg 下好，点「安装」时不用等下载。 */
  updateAutoDownload: boolean;
  /** 导出默认导出哪一份：译文，或原文/译文对照的 markdown。 */
  exportView: 'trans' | 'cmp';
  /** 「在访达中显示」交给谁：false=访达，true=Bay（写系统默认应用，重启后生效）。 */
  replaceFinder: boolean;
  /** 系统现在给文件夹用的默认应用是不是 Bay（运行期读，不持久化）。 */
  folderIsBay: boolean;
  /** 默认固定标签的逐项开关，与 state.json 字段同名。 */
  locCloud: boolean;
  locHome: boolean;
  locApps: boolean;
  locNetwork: boolean;
  locVolumes: boolean;
  locTrash: boolean;
  /** 废纸篓自动清理：超过 `trashKeepDays` 天的条目在启动时与之后每 6 小时删掉。默认关。 */
  autoCleanTrash: boolean;
  /** 自动清理留几天（1–365）。 */
  trashKeepDays: number;
  volumes: VolumeInfo[];
  /** 快捷位置，启动时探测一次（不存在的不会被返回）；卷插拔时会重取。 */
  places: PlaceInfo[];
  views: Map<string, PageView>;
  /** 去过的目录（快捷搜索的 z 式记忆）：每次导航落一条，上限 VISITED_LIMIT。 */
  visited: VisitedDir[];
  /** 上次启动时的版本：启动时跟当前版本比，变了就自动把更新日志开出来。空串＝首次安装。 */
  lastVersion: string;
  /** 上次检查更新的时间（毫秒）；0＝这次装好之后还没查过。启动那次静默检查按它做一天一次。 */
  updateCheckedAt: number;
  /** 已经下好、还没装的那一版；null＝没有。落盘是为了退出再进来不用重查重下。 */
  updateReady: UpdateReady | null;
  /** 文件剪贴板；不持久化，退出即失效。 */
  clipboard: Clipboard | null;
  /** 系统剪贴板里现在有哪些文件（后台轮询推送）；不持久化。 */
  systemClip: SystemClip;
  /** 暂存区：只记路径引用（外加画图标用的目录标记）；不持久化，退出即空。 */
  staged: StagedRef[];
  /** 暂存区的浮层卡片展开着没有；运行期状态，不持久化。 */
  stageOpen: boolean;
};

/** 暂存区里的一条：路径，加上「是不是目录」——只用来挑图标，不参与任何文件操作。 */
export type StagedRef = { path: string; dir: boolean };

/** 下好待装的那一版：Release 的字段加上 dmg 落点，够重启后直接把「安装」摆出来。 */
export type UpdateReady = {
  version: string;
  name: string;
  url: string;
  sha256: string;
  size: number;
  path: string;
};

/** 记忆目录：hits 是去过几次，at 是最近一次（毫秒）。 */
export type VisitedDir = { path: string; hits: number; at: number };

/** 记忆目录的上限：再多也只是给候选列表添噪声。 */
export const VISITED_LIMIT = 500;

/** 设置页能改、也能「恢复本页」的偏好；工作区与运行期字段不在里面。 */
export const PREF_DEFAULTS = {
  showHidden: false,
  foldersOnTop: false,
  alwaysShowHidden: '',
  skipSearchNoise: true,
  searchIgnore: DEFAULT_SEARCH_IGNORE,
  hideChrome: false,
  theme: 'system',
  accent: '',
  skin: 'native',
  glass: 'regular',
  iconPalette: 'new',
  fileIcons: 'bay',
  uiIcons: 'lucide',
  catFlavor: 'auto',
  locale: 'system',
  terminalApp: '',
  editorApp: '',
  defaultMode: 'list',
  defaultSort: 'name',
  editorMode: 'edit',
  editorFontSize: EDITOR_FONT_DEFAULT,
  editorWrap: true,
  editorFocus: false,
  editorTypewriter: false,
  editorMaximize: false,
  demoFontSize: DEMO_FONT_DEFAULT,
  demoBg: 'paper',
  paneDim: PANE_DIM_DEFAULT,
  newGroupMode: 'current',
  newGroupPath: '',
  doubleClickEdit: [],
  doubleClickPatterns: '',
  railStart: false,
  listDensity: 'normal',
  listTextSize: 'normal',
  listFontWeight: 'fine',
  paneBar: 'bottom',
  listColumnOrder: LIST_COLUMNS,
  listColumnHidden: ['ctime', 'ext'],
  fontFamily: '',
  pinPathStyle: 'fold',
  pinHideDriftName: false,
  conflict: 'ask',
  agentCommand: '',
  translateLang: 'zh-Hans',
  translateQuickLangs: ['zh-Hans', 'en', 'ja'],
  translateEnabled: true,
  translateRules: '',
  compareOpenPlace: 'group',
  resultView: 'trans',
  compareLayout: 'cols',
  compareSyncScroll: true,
  cacheEnabled: true,
  updateAutoDownload: true,
  exportView: 'trans',
  replaceFinder: false,
  locCloud: true,
  locHome: true,
  locApps: true,
  locNetwork: true,
  locVolumes: true,
  locTrash: true,
  autoCleanTrash: false,
  trashKeepDays: 30,
} satisfies Partial<Store>;

export type PrefKey = keyof typeof PREF_DEFAULTS;

/** 新装一份偏好值：数组要复制，别让 store 与默认值共用同一个引用。 */
export function freshPrefs(): Pick<Store, PrefKey> {
  return {
    ...PREF_DEFAULTS,
    doubleClickEdit: [...PREF_DEFAULTS.doubleClickEdit],
    translateQuickLangs: [...PREF_DEFAULTS.translateQuickLangs],
    listColumnOrder: [...PREF_DEFAULTS.listColumnOrder],
    listColumnHidden: [...PREF_DEFAULTS.listColumnHidden],
  };
}

/** 取一份可写回的默认值；数组已经复制过。 */
export function prefDefault<K extends PrefKey>(key: K): Store[K] {
  const value = PREF_DEFAULTS[key];
  return (Array.isArray(value) ? [...value] : value) as Store[K];
}

/** 当前值与默认值是否不同；设置页的「已改动」与「恢复本页」都按它判断。 */
export function prefChanged(key: PrefKey): boolean {
  return JSON.stringify(store[key]) !== JSON.stringify(PREF_DEFAULTS[key]);
}

export const store: Store = {
  ...freshPrefs(),
  toolbar: {},
  home: '',
  workspaces: [],
  wsIndex: 0,
  rail: false,
  sidebarWidth: SIDEBAR_WIDTH.def,
  systemLang: '',
  folderIsBay: false,
  volumes: [],
  places: [],
  views: new Map(),
  visited: [],
  lastVersion: '',
  updateCheckedAt: 0,
  updateReady: null,
  clipboard: null,
  systemClip: null,
  staged: [],
  stageOpen: false,
};

/** 加进暂存区：同路径只留第一条，顺序按添加先后；返回新列表与真正加进去的那些。 */
export function stageAdd(list: StagedRef[], add: StagedRef[]): { list: StagedRef[]; added: StagedRef[] } {
  const seen = new Set(list.map((item) => item.path));
  const added: StagedRef[] = [];
  for (const item of add) {
    if (seen.has(item.path)) continue;
    seen.add(item.path);
    added.push(item);
  }
  return { list: added.length ? [...list, ...added] : list, added };
}

/** 从暂存区删掉这些路径；不在列表里的直接忽略。 */
export function stageRemove(list: StagedRef[], paths: string[]): StagedRef[] {
  const drop = new Set(paths);
  return drop.size ? list.filter((item) => !drop.has(item.path)) : list;
}

/**
 * 记一次访问：同一目录只留一条，次数 +1、时间刷新；满了就按「次数 × 新近」丢掉尾部。
 * 目录页的每次导航（含后退前进、侧栏、快捷搜索）都落一条——这是 z 式候选的全部数据来源。
 */
export function noteVisit(path: string): void {
  if (!path.startsWith('/')) return;
  const at = Date.now();
  const hit = store.visited.find((item) => item.path === path);
  if (hit) {
    hit.hits += 1;
    hit.at = at;
    return;
  }
  store.visited.push({ path, hits: 1, at });
  if (store.visited.length > VISITED_LIMIT) store.visited = rankVisitedSample(store.visited, at).slice(0, VISITED_LIMIT);
}

/** 超额时先按「次数 + 30 天衰减的新近」排一遍，尾部就是最不值得留的。 */
function rankVisitedSample(items: VisitedDir[], now: number): VisitedDir[] {
  const score = (item: VisitedDir): number => item.hits + 2 ** -(Math.max(0, now - item.at) / (30 * 86400000));
  return [...items].sort((a, b) => score(b) - score(a));
}

/** DOM 层的回调，避免 state 直接依赖渲染模块。 */
export const hooks = {
  listingChanged: (_pageId: string) => {},
  /** 系统亮暗变了、Catppuccin 又跟着主题走：旧行还挂着上一套的风味，要重绘。 */
  fileIconsChanged: () => {},
  /** 简介抽屉开合变了：工具栏上那枚 ⓘ 的按下态与文案要跟着重画。 */
  inspectorChanged: () => {},
  /** 编辑页在状态栏那一行（类型 / 编码 / 行数 / 存盘状态）；侧栏不该为此依赖编辑器模块。 */
  editorLine: (_pageId: string): string => '',
  /** 编辑页的存盘状态（ok / dirty / bad）：底栏那枚状态点读它，空串表示不画点。 */
  editorTone: (_pageId: string): string => '',
  /** 字号 / 软换行改了：开着的编辑页要就地重装那份扩展。 */
  editorSettingsChanged: () => {},
  /** 设置项绕过 applySetting 改了值（字体选择器）：设置页要刷新「已改动」标记。 */
  settingsChanged: () => {},
  /** 分栏视图的祖先栏列表到货了：把画着栏链的目录面板重画一次。 */
  columnsChanged: () => {},
  /** 选中变了：分栏预览栏跟着换目录，监听集合要重新对一次（只对分栏视图有意义）。 */
  selectionChanged: () => {},
  /** 某份文档的内容变了（查到新的 Release 说明）：显示着它的文档面板要重画正文。 */
  docChanged: (_doc: string) => {},
  /** Hosts 页的结构 / 状态变了：侧栏、面板、工具栏与状态区一起重画。 */
  hostsChanged: () => {},
  /** Hosts 页只在正文里改了几个字：面板里的编辑区不动，只刷工具栏 / 侧栏 / 状态区。 */
  hostsStatusChanged: () => {},
  /** Shell 页的结构 / 扫描结果 / 历史变了：侧栏、面板、工具栏与状态区一起重画。 */
  shellChanged: () => {},
  /** Shell 页只在正文里改了几个字：编辑区不动，只刷工具栏 / 侧栏 / 状态区。 */
  shellStatusChanged: () => {},
  /** 界面语言换了：静态 HTML 的文案、原生菜单勾选缓存要跟着重来。 */
  localeChanged: () => {},
  /** 这枚固定标签正在就地改名：返回输入框里的原文，不在改名时返回 undefined（侧栏据此把输入框画回去）。 */
  pinRename: (_pageId: string): string | undefined => undefined,
};

/** 新开目录页采用的视图与排序。 */
export function pageDefaults(): PageDefaults {
  return { mode: store.defaultMode, sort: { key: store.defaultSort, dir: SORT_DIR[store.defaultSort] } };
}

export function ws(): Workspace {
  return store.workspaces[store.wsIndex];
}

/** 这块面板要用的 agent 启动命令：自己绑了的用它，没绑用设置里那条默认值。 */
export function pageAgent(page: Page): string {
  return page.agent || store.agentCommand;
}

export function viewOf(pageId: string): PageView {
  let view = store.views.get(pageId);
  if (!view) {
    view = {
      entries: [],
      filtered: [],
      loading: false,
      loaded: false,
      total: 0,
      sel: new Set<string>(),
      query: '',
      scroll: 0,
      pendingReq: 0,
    };
    store.views.set(pageId, view);
  }
  return view;
}

/** 还开着的页面 id（各工作区 pages 的并集）：目录缓存与对话 / 结果内容都只该活在这些页面里。 */
export function alivePageIds(): Set<string> {
  const alive = new Set<string>();
  for (const w of store.workspaces) for (const p of w.pages) alive.add(p.id);
  return alive;
}

export function pruneViews(): void {
  const alive = alivePageIds();
  for (const id of [...store.views.keys()]) {
    if (!alive.has(id)) store.views.delete(id);
  }
}

/**
 * 页面消失时给它收尾：取消在飞的目录列表与搜索，摘掉挂在它名下的任务。
 * view 可能已被提前清掉，那时只能靠 task.pageId 找任务；三步都幂等。
 */
function teardownPageListing(pageId: string): void {
  const view = store.views.get(pageId);
  if (view?.search?.running) void ipc.cancelListing(view.search.req).catch(() => {});
  if (view?.pendingReq) {
    void ipc.cancelListing(String(view.pendingReq)).catch(() => {});
    forgetRequest(String(view.pendingReq));
  }
  for (const task of taskList()) {
    if (task.pageId === pageId) dropTask(task.id);
  }
}

/**
 * 结构性改动之后清一次视图缓存：先给刚消失的页面收尾，再删视图。
 * 死页 id 从视图与任务两侧收集：视图可能已被提前删掉，此时只剩任务里的 pageId 可查。
 */
export function pruneDeadListings(): void {
  const alive = alivePageIds();
  const gone = new Set<string>();
  for (const id of store.views.keys()) if (!alive.has(id)) gone.add(id);
  for (const task of taskList()) if (task.pageId && !alive.has(task.pageId)) gone.add(task.pageId);
  for (const id of gone) teardownPageListing(id);
  pruneViews();
}

// 单测跑在 node 环境里，没有 window；拿不到就当天亮着，主题照常由 store 决定。
const darkQuery = typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-color-scheme: dark)');

/** 当前是不是暗色：显式主题优先，system 跟着 macOS。 */
export function isDark(): boolean {
  return store.theme === 'dark' || (store.theme === 'system' && (darkQuery?.matches ?? false));
}

/**
 * 主题：system 跟随 macOS，显式选择时用 data-theme 覆盖。
 * 窗口材质（玻璃那层）是原生画的，按 NSApp 外观取亮/暗变体，不认 data-theme；
 * 不同步的话「系统亮 + 应用暗」时面板缝里会露出一块白色玻璃板。
 */
export function applyTheme(): void {
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  void ipc
    .setWindowTheme(store.theme === 'system' ? null : dark ? 'dark' : 'light')
    .catch((err) => console.error('设置窗口外观失败', err));
  applyAccent();
}

/** 工具栏与状态栏的收放只切窗口上的一个类，布局自己让位。 */
export function applyChrome(): void {
  document.getElementById('win')?.classList.toggle('nochrome', store.hideChrome);
}

/**
 * 界面语言：偏好解析成实际语言，换字典并告诉 Rust（原生菜单与后端文案跟着它）。
 * 整窗重画由调用方负责——这里只管语言本身。
 */
export function applyLocale(): void {
  setLocale(resolveLocale(store.locale, store.systemLang));
  void ipc.setUiLanguage(uiLang()).catch((err) => console.error('设置界面语言失败', err));
  hooks.localeChanged();
}

/**
 * 强调色：自定义时把三个变量写到 :root（选中底色与淡底从它派生），
 * 没设就摘掉内联变量，回到样式表里那对海青。淡底的透明档跟明暗走，所以换明暗也要重算。
 */
export function applyAccent(): void {
  const root = document.documentElement.style;
  if (!store.accent) {
    root.removeProperty('--accent');
    root.removeProperty('--accent-sel');
    root.removeProperty('--accent-soft');
    return;
  }
  const vars = accentVars(store.accent, isDark());
  root.setProperty('--accent', vars.accent);
  root.setProperty('--accent-sel', vars.sel);
  root.setProperty('--accent-soft', vars.soft);
}

/**
 * 窗口材质只在该有时才下发：玻璃皮肤，且系统没有要求「减少透明度」。
 * 减少透明度时 CSS 整窗退回实色，原生材质被完全盖住；继续留着只是白占一块 GPU 表面。
 * 其它主题一律清空：它们的窗口内容本来就是不透明的，系统材质只会白渲染一层。
 */
function applyWindowEffect(): void {
  const glass = store.skin === 'glass' && !document.documentElement.hasAttribute('data-reduce-transparency') ? store.glass : null;
  void ipc.setWindowEffect(glass).catch((err) => console.error('设置窗口材质失败', err));
}

/** 主题：结构与材质一起换。写 data-skin / data-glass 让样式表接管结构，窗口材质单独换。 */
export function applySkin(): void {
  const root = document.documentElement;
  root.dataset.skin = store.skin;
  root.dataset.glass = store.glass;
  applyWindowEffect();
}

/**
 * 系统「减少透明度」：玻璃主题据此退回不透明实色。
 * Safari / WKWebView 不认 prefers-reduced-transparency，这个状态只能问系统要；
 * 系统设置里改完要切回窗口才读得到，所以每次窗口获得焦点都重问一遍。
 */
export async function syncReduceTransparency(): Promise<void> {
  const reduce = await ipc.reduceTransparency().catch(() => false);
  const root = document.documentElement;
  const changed = root.hasAttribute('data-reduce-transparency') !== reduce;
  root.toggleAttribute('data-reduce-transparency', reduce);
  if (changed) applyWindowEffect();
}

darkQuery?.addEventListener('change', () => {
  if (store.theme !== 'system') return;
  applyTheme();
  if (applyFileIcons()) hooks.fileIconsChanged();
});

/**
 * 侧栏宽度、行高、字号、字体写到 CSS 变量上：拖动时只改变量，不重建列表。
 * 侧栏宽度写在侧栏元素自己身上——写到 :root 上，拖动的每一帧都会把全文档的样式重算一遍（只有 .sidebar 用它）。
 * 表头三列宽度不在这里——它只属于拖过的那块面板，由 panes.ts 落到面板元素上。
 */
export function applySizes(): void {
  const root = document.documentElement.style;
  document.documentElement.dataset.paneBar = store.paneBar;
  // 外壳还没起来时退回 :root，别让宽度丢一次。
  const side = document.querySelector<HTMLElement>('.sidebar');
  (side?.style ?? root).setProperty('--sb-w', `${store.sidebarWidth}px`);
  root.setProperty('--row-h', `${rowHeight()}px`);
  root.setProperty('--list-fs', `${listFontSize()}px`);
  root.setProperty('--list-fw', `${listFontWeight()}`);
  root.setProperty('--list-ff', listFontStack());
  root.setProperty('--demo-fs', `${store.demoFontSize}px`);
  // 非焦点面板压一档：亮色直接用百分比，暗色乘一个系数（同样观感要更大的 alpha）。
  root.setProperty('--pane-dim', (store.paneDim / 100).toFixed(3));
  root.setProperty('--pane-dim-dark', ((store.paneDim / 100) * PANE_DIM_DARK_RATIO).toFixed(3));
  root.setProperty('--ed-fs', `${store.editorFontSize}px`);
}

/** 列表行高（px）；虚拟滚动与滚动定位都按它算。 */
export function rowHeight(): number {
  return ROW_HEIGHT[store.listDensity];
}

/** 列表正文字号（px）；表头用字号减 1。 */
export function listFontSize(): number {
  return LIST_FONT_SIZE[store.listTextSize];
}

/** 列表正文字重（CSS font-weight 数值）。 */
export function listFontWeight(): number {
  return LIST_FONT_WEIGHT_VALUE[store.listFontWeight];
}

/** 用户输入只当 family 名用：去掉会破坏 CSS 的引号/反斜杠/控制字符，限长。 */
export function cleanFontFamily(raw: string): string {
  return raw.replace(/["'\\\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
}

/** 列表的 font-family：用户选的族名在前，系统栈兜底（名字不存在时自动落到默认）。 */
export function listFontStack(): string {
  const family = cleanFontFamily(store.fontFamily);
  return family ? `"${family}", ${DEFAULT_LIST_FONT}` : DEFAULT_LIST_FONT;
}

/**
 * 文件图标：启动时、切来源/风味时各调一次。返回 true 说明图标真的换了，
 * 调用方得重绘列表（行里存的是图标本身）。
 */
export function applyFileIcons(): boolean {
  return applyFileIconTheme(store.fileIcons, store.catFlavor, isDark());
}

/** 界面操作图标：启动时与换档时各调一次。返回 true 说明图标换了，调用方得整窗重绘。 */
export function applyUiIcons(): boolean {
  return applyUiIconTheme(store.uiIcons);
}

/** 应用图标：启动时与切配色时各调一次，只影响运行中的 Dock。 */
export function applyAppIcon(): void {
  void ipc.setAppIcon(store.iconPalette).catch((err) => console.error('设置应用图标失败', err));
}

/* ============================ 持久化 ============================ */

function serializePage(page: Page) {
  const pin = page.pinPath ? { pinPath: pretty(page.pinPath, store.home) } : {};
  const pinName = page.pinName ? { pinName: page.pinName } : {};
  const closed =
    page.pinned && (page.closedGroup || page.closedBefore || page.closedAfter)
      ? {
          ...(page.closedGroup ? { closedGroup: page.closedGroup } : {}),
          ...(page.closedBefore ? { closedBefore: page.closedBefore } : {}),
          ...(page.closedAfter ? { closedAfter: page.closedAfter } : {}),
        }
      : {};
  const origin = page.origin ? { origin: page.origin } : {};
  // 编辑页只有一个身份：改的是哪个文件、现在是什么态。它没有历史，也不导航。
  // 被固定的编辑页多一块固定（pinned / pinPath / pinName），读回来还是同一枚侧栏标签。
  if (page.kind === 'editor') {
    return {
      id: page.id,
      kind: 'editor',
      path: pretty(page.path, store.home),
      editorMode: page.editorMode ?? 'edit',
      ...(page.pinned ? { pinned: true, ...pin, ...pinName, ...closed } : {}),
    };
  }
  // 便签：没有路径与固定，只有类型与当前形态；正文另存在数据目录的 scratch.json。
  if (page.kind === 'scratch') {
    return {
      id: page.id,
      kind: 'scratch',
      editorMode: page.editorMode ?? 'edit',
      scratchType: page.scratchType ?? 'md',
    };
  }
  // 非目录页（设置 / 会话 / Agent / 结果）没有路径与历史，只存身份；读回时按 kind 补齐。
  if (page.kind !== 'dir') {
    const agent = page.kind === 'agent' && page.agent ? { agent: page.agent } : {};
    const doc = page.kind === 'doc' ? { doc: page.doc ?? 'help' } : {};
    return { id: page.id, kind: page.kind, pinned: page.pinned, ...pin, ...pinName, ...closed, ...agent, ...doc };
  }
  const scroll = page.mode === 'list' ? store.views.get(page.id)?.scrollAnchor : undefined;
  return {
    id: page.id,
    kind: page.kind,
    path: pretty(page.path, store.home),
    pinned: page.pinned,
    ...pin,
    ...pinName,
    ...closed,
    ...origin,
    hist: page.hist.map((h) => pretty(h, store.home)),
    idx: page.idx,
    mode: page.mode,
    sort: page.sort,
    ...(scroll ? { scroll } : {}),
  };
}

export function serializeState() {
  return {
    version: 1,
    showHidden: store.showHidden,
    foldersOnTop: store.foldersOnTop,
    alwaysShowHidden: store.alwaysShowHidden,
    skipSearchNoise: store.skipSearchNoise,
    searchIgnore: store.searchIgnore,
    theme: store.theme,
    accent: store.accent,
    skin: store.skin,
    glass: store.glass,
    iconPalette: store.iconPalette,
    fileIcons: store.fileIcons,
    uiIcons: store.uiIcons,
    catFlavor: store.catFlavor,
    locale: store.locale,
    terminalApp: store.terminalApp,
    editorApp: store.editorApp,
    defaultMode: store.defaultMode,
    defaultSort: store.defaultSort,
    editorMode: store.editorMode,
    editorFontSize: store.editorFontSize,
    editorWrap: store.editorWrap,
    editorFocus: store.editorFocus,
    editorTypewriter: store.editorTypewriter,
    editorMaximize: store.editorMaximize,
    demoFontSize: store.demoFontSize,
    demoBg: store.demoBg,
    paneDim: store.paneDim,
    newGroupMode: store.newGroupMode,
    newGroupPath: pretty(store.newGroupPath, store.home),
    doubleClickEdit: store.doubleClickEdit,
    doubleClickPatterns: store.doubleClickPatterns,
    railStart: store.railStart,
    hideChrome: store.hideChrome,
    sidebarWidth: store.sidebarWidth,
    listDensity: store.listDensity,
    listTextSize: store.listTextSize,
    listFontWeight: store.listFontWeight,
    paneBar: store.paneBar,
    listColumnOrder: store.listColumnOrder,
    listColumnHidden: store.listColumnHidden,
    toolbar: store.toolbar,
    fontFamily: store.fontFamily,
    pinPathStyle: store.pinPathStyle,
    pinHideDriftName: store.pinHideDriftName,
    conflict: store.conflict,
    agentCommand: store.agentCommand,
    translateLang: store.translateLang,
    translateQuickLangs: store.translateQuickLangs,
    translateEnabled: store.translateEnabled,
    translateRules: store.translateRules,
    compareOpenPlace: store.compareOpenPlace,
    resultView: store.resultView,
    compareLayout: store.compareLayout,
    compareSyncScroll: store.compareSyncScroll,
    cacheEnabled: store.cacheEnabled,
    updateAutoDownload: store.updateAutoDownload,
    exportView: store.exportView,
    replaceFinder: store.replaceFinder,
    locCloud: store.locCloud,
    locHome: store.locHome,
    locApps: store.locApps,
    locNetwork: store.locNetwork,
    locVolumes: store.locVolumes,
    locTrash: store.locTrash,
    autoCleanTrash: store.autoCleanTrash,
    trashKeepDays: store.trashKeepDays,
    lastVersion: store.lastVersion,
    updateCheckedAt: store.updateCheckedAt,
    updateReady: store.updateReady,
  };
}

/** 布局：工作区 / 面板区 / 标签与历史。每次导航都会变，所以单独一份文件。 */
export function serializeWorkspaces() {
  return {
    version: 1,
    activeWorkspaceId: ws()?.id ?? null,
    workspaces: store.workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      color: w.color,
      focused: w.focused,
      prevFocus: w.prevFocus,
      groups: w.groups,
      activeGroup: w.activeGroup,
      pages: w.pages.map(serializePage),
    })),
  };
}

/** 记忆目录：快捷搜索的 z 式候选，自动累积、可以整份丢掉。 */
export function serializeVisited() {
  return { version: 1, visited: store.visited.slice(0, VISITED_LIMIT) };
}

let saveTimer: number | undefined;
let saveFrozen = false;
/** 上一次写回的内容：没变的那份不重写，「浏览目录」不该碰偏好那份文件。 */
const lastSaved = { prefs: '', layout: '', visited: '' };
/**
 * 每一份文件各自串行写：后一份要等前一份落盘。
 *
 * 后端是「整份 JSON 覆盖写」，两条写同时在路上时到达顺序不定，先发的可能后到，
 * 于是刚存的布局被更早的那一份盖掉（重启后少一次拖动）。所以每份文件一条链，
 * 写失败也不打断后面那条链。
 */
const writing: Record<keyof typeof lastSaved, Promise<void>> = {
  prefs: Promise.resolve(),
  layout: Promise.resolve(),
  visited: Promise.resolve(),
};

export function freezeSaves(): void {
  saveFrozen = true;
  if (saveTimer !== undefined) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
}

function persist(slot: keyof typeof lastSaved, value: unknown, send: (value: unknown) => Promise<void>): void {
  const json = JSON.stringify(value);
  if (json === lastSaved[slot]) return;
  lastSaved[slot] = json;
  // 失败只记日志，并让链继续：一次写盘失败不该把后面的保存全堵死。
  writing[slot] = writing[slot]
    .then(() => send(value))
    .catch((err) => {
      console.error('保存状态失败', err);
    })
    .then(() => undefined);
}

function flushSaves(): void {
  if (saveFrozen) return;
  persist('prefs', serializeState(), (value) => ipc.saveState(value));
  persist('layout', serializeWorkspaces(), (value) => ipc.saveWorkspaces(value));
  persist('visited', serializeVisited(), (value) => ipc.saveVisited(value));
}

export function scheduleSave(): void {
  // 重置设置后不再写回，否则重启前又把偏好那份写回来了。
  if (saveFrozen) return;
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = undefined;
    flushSaves();
  }, 400);
}

/** 非目录页读回时的空壳：只有身份，没有路径与历史。 */
function shellPage(
  id: string,
  kind: 'settings' | 'sessions' | 'agent' | 'translation' | 'welcome' | 'doc' | 'scratch' | 'hosts' | 'shell',
  pinned: boolean,
): Page {
  return { id, kind, path: '', pinned, pinPath: '', pinName: undefined, hist: [], idx: 0, mode: 'list', sort: { key: 'name', dir: 1 } };
}

/** 滚动锚点读回：名字与序号都得像样，缺了或坏了就当没存过（回顶部）。 */
function parseScrollAnchor(raw: unknown): ScrollAnchor | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  if (typeof value.name !== 'string' || !value.name) return undefined;
  if (typeof value.index !== 'number' || !Number.isFinite(value.index)) return undefined;
  const offset = typeof value.offset === 'number' && Number.isFinite(value.offset) ? value.offset : 0;
  return { name: value.name, index: Math.max(0, Math.trunc(value.index)), offset };
}

function parsePage(raw: unknown, home: string): Page | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const id = typeof value.id === 'string' ? value.id : '';
  if (!id) return null;
  const pinned = value.pinned === true;
  const closedAfter = pinned && typeof value.closedAfter === 'string' && value.closedAfter ? value.closedAfter : undefined;
  const closedBefore = pinned && typeof value.closedBefore === 'string' && value.closedBefore ? value.closedBefore : undefined;
  const closedGroup = pinned && typeof value.closedGroup === 'string' && value.closedGroup ? value.closedGroup : undefined;
  // 旧文件没有 kind，一律按目录页读入；未知 kind 同样退回目录页。
  if (value.kind === 'settings') return { ...shellPage(id, 'settings', pinned), closedGroup, closedAfter, closedBefore };
  if (value.kind === 'sessions') return { ...shellPage(id, 'sessions', pinned), closedGroup, closedAfter, closedBefore };
  if (value.kind === 'welcome') return { ...shellPage(id, 'welcome', pinned), closedGroup, closedAfter, closedBefore };
  if (value.kind === 'agent') {
    // 老布局的 Agent 页没有 agent：留空，按设置里那条默认值算。
    return { ...shellPage(id, 'agent', pinned), agent: cleanCommand(value.agent) || undefined, closedGroup, closedAfter, closedBefore };
  }
  if (value.kind === 'translation') return { ...shellPage(id, 'translation', pinned), closedGroup, closedAfter, closedBefore };
  // 便签：类型读不回来按 Markdown；它从来不可固定。
  if (value.kind === 'scratch') {
    const scratchType = isScratchType(value.scratchType) ? value.scratchType : 'md';
    const mode = EDITOR_MODES.includes(value.editorMode as EditorMode) ? (value.editorMode as EditorMode) : 'edit';
    return { ...shellPage(id, 'scratch', false), kind: 'scratch', scratchType, editorMode: mode };
  }
  // 文档页只有两页，未知的一律当帮助。
  if (value.kind === 'doc') {
    return { ...shellPage(id, 'doc', pinned), doc: value.doc === 'changelog' ? 'changelog' : 'help', closedGroup, closedAfter, closedBefore };
  }
  // Hosts 页全应用一张，不可固定；读回来就是空壳，分组数据在 hosts.json。
  if (value.kind === 'hosts') return shellPage(id, 'hosts', false);
  // Shell 页同样全应用一张、不可固定；扫描结果与历史都在运行时读。
  if (value.kind === 'shell') return shellPage(id, 'shell', false);
  // 编辑页：路径读不回来就当这个标签不存在——它没法退化成目录页。
  // 固定的那些连同固定路径与固定名称一起读回；固定路径缺了按它打开的文件补（同目录页的旧数据）。
  if (value.kind === 'editor') {
    const path = typeof value.path === 'string' ? expand(value.path, home) : '';
    if (!path.startsWith('/')) return null;
    const mode = EDITOR_MODES.includes(value.editorMode as EditorMode) ? (value.editorMode as EditorMode) : 'edit';
    const page = { ...shellPage(id, 'settings', false), kind: 'editor' as const, path, editorMode: mode };
    if (!pinned) return page;
    const rawPin = typeof value.pinPath === 'string' ? expand(value.pinPath, home) : '';
    return {
      ...page,
      pinned: true,
      pinPath: rawPin.startsWith('/') ? rawPin : path,
      pinName: typeof value.pinName === 'string' && value.pinName.trim() ? value.pinName.trim() : undefined,
      closedGroup,
      closedAfter,
      closedBefore,
    };
  }
  const path = typeof value.path === 'string' ? expand(value.path, home) : '';
  if (!path.startsWith('/')) return null;
  const hist = Array.isArray(value.hist)
    ? value.hist.filter((h): h is string => typeof h === 'string').map((h) => expand(h, home))
    : [];
  const safeHist = hist.length ? hist : [path];
  const idxRaw = typeof value.idx === 'number' ? value.idx : safeHist.length - 1;
  const idx = Math.min(Math.max(0, Math.round(idxRaw)), safeHist.length - 1);
  const sortRaw = (value.sort ?? {}) as Record<string, unknown>;
  const key = SORT_KEYS.includes(sortRaw.key as SortKey) ? (sortRaw.key as SortKey) : 'name';
  const dir = sortRaw.dir === -1 ? -1 : 1;
  // 旧文件没有 pinPath 的固定标签：用当前路径当固定路径（唯一无损解释）。
  const rawPin = typeof value.pinPath === 'string' ? expand(value.pinPath, home) : '';
  const pinPath = pinned ? (rawPin.startsWith('/') ? rawPin : path) : '';
  const pinName =
    pinned && typeof value.pinName === 'string' && value.pinName.trim() ? value.pinName.trim() : undefined;
  // 来源只对固定标签有意义；临时标签读回也不认。
  const origin = pinned ? (value.origin === 'volume' ? 'volume' : value.origin === 'place' ? 'place' : undefined) : undefined;
  return {
    id,
    kind: 'dir',
    path,
    pinned,
    pinPath,
    pinName,
    closedGroup,
    closedAfter,
    closedBefore,
    origin,
    hist: safeHist,
    idx,
    mode: VIEW_MODES.includes(value.mode as ViewMode) ? (value.mode as ViewMode) : 'list',
    sort: { key, dir },
  };
}

const COLORS = PALETTE as string[];

/** 宽度字段的读回：不是有限数字就回默认，超范围夹到边界。 */
function clampWidth(raw: unknown, range: { min: number; max: number; def: number }): number {
  const px = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : range.def;
  return Math.max(range.min, Math.min(range.max, px));
}

/** 自动清理的保留天数：只认 1–365 的整数，乱填回 30。 */
export function clampKeepDays(raw: unknown): number {
  const days = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 30;
  return Math.max(1, Math.min(365, days));
}

export function clampSidebarWidth(px: number): number {
  return clampWidth(px, SIDEBAR_WIDTH);
}

/** 读回 state.json；任何结构不合法的部分都降级而不是整体失败。 */
/** 启动命令：去掉控制字符、压掉多余空白、限长 400。 */
function cleanCommand(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
}

/** 自定义提示词：统一换行、去首尾空白、限长。超长截断而不是报错——它只是段文字。 */
export const MAX_PROMPT_CHARS = 8000;
function cleanPrompt(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').trim().slice(0, MAX_PROMPT_CHARS);
}

/** 常用语言：只留合法值、去重、最多三项。一个都不留是允许的（菜单里就不出现这个子菜单）。 */
function cleanQuickLangs(raw: unknown): TranslateLang[] {
  // 字段缺失＝老版本存档，用默认那三个；写成了空数组就是真的都不要。
  if (!Array.isArray(raw)) return ['zh-Hans', 'en', 'ja'];
  const out: TranslateLang[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if (!(TRANSLATE_LANGS as readonly string[]).includes(item)) continue;
    if (out.includes(item as TranslateLang)) continue;
    out.push(item as TranslateLang);
    if (out.length === 3) break;
  }
  return out;
}

/** 记忆目录只认绝对路径与有限数字；坏条目单条丢掉，整份不因此作废。 */
function parseVisited(raw: unknown): VisitedDir[] {
  if (!Array.isArray(raw)) return [];
  const out: VisitedDir[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const value = item as Record<string, unknown>;
    const path = typeof value.path === 'string' ? expand(value.path, store.home) : '';
    if (!path.startsWith('/')) continue;
    if (out.some((entry) => entry.path === path)) continue;
    const hits = typeof value.hits === 'number' && Number.isFinite(value.hits) ? Math.max(1, Math.round(value.hits)) : 1;
    const at = typeof value.at === 'number' && Number.isFinite(value.at) ? Math.round(value.at) : 0;
    out.push({ path, hits, at });
    if (out.length >= VISITED_LIMIT) break;
  }
  return out;
}

/** 下好待装的那一份：六个字段缺一个就当没有——半份数据装不了，别把「安装」摆出来骗人。 */
function cleanUpdateReady(raw: unknown): UpdateReady | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const text = (item: unknown) => (typeof item === 'string' ? item.trim() : '');
  const version = text(value.version);
  const name = text(value.name);
  const url = text(value.url);
  const sha256 = text(value.sha256);
  const path = text(value.path);
  const size = value.size;
  if (!version || !name || !url || !sha256 || !path.startsWith('/')) return null;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return null;
  return { version, name, url, sha256, size: Math.round(size), path };
}

export function isListColumn(value: unknown): value is ListColumn {
  return typeof value === 'string' && (LIST_COLUMNS as string[]).includes(value);
}

/**
 * 列顺序：只认这五个 id，去重，缺的按默认顺序补到末尾——手改 state.json 少写一列，
 * 也不能让列表少一格。空数组不补：那是「全都关掉、只剩名称」，是合法状态。
 */
function cleanColumnOrder(raw: unknown): ListColumn[] {
  const seen = new Set<ListColumn>();
  const out: ListColumn[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (isListColumn(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  for (const id of LIST_COLUMNS) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** 关掉的列：只认这五个 id，去重；字段缺失按默认那一组。 */
function cleanColumnHidden(raw: unknown): ListColumn[] {
  if (!Array.isArray(raw)) return [...PREF_DEFAULTS.listColumnHidden];
  const out: ListColumn[] = [];
  for (const item of raw) if (isListColumn(item) && !out.includes(item)) out.push(item);
  return out;
}

/** 读回偏好（state.json）；版本不认识时返回 false，调用方按默认值启动。 */
export function restorePrefs(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const data = raw as Record<string, unknown>;
  if (data.version !== 1) return false;

  const pick = <T extends string>(all: T[], raw: unknown, fallback: T): T =>
    all.includes(raw as T) ? (raw as T) : fallback;
  store.showHidden = data.showHidden === true;
  // 默认关：字段缺失按关处理。
  store.foldersOnTop = data.foldersOnTop === true;
  store.alwaysShowHidden =
    typeof data.alwaysShowHidden === 'string' ? data.alwaysShowHidden.replace(/\r\n?/g, '\n') : '';
  // 默认开：字段缺失按开处理。
  store.skipSearchNoise = data.skipSearchNoise !== false;
  // 规则缺失时：开关开着（或没写过）用默认那 7 项，开关关着则迁移成空规则。
  store.searchIgnore =
    typeof data.searchIgnore === 'string'
      ? data.searchIgnore.replace(/\r\n?/g, '\n')
      : data.skipSearchNoise === false
        ? ''
        : DEFAULT_SEARCH_IGNORE;
  store.theme = pick(THEME_MODES, data.theme, 'system');
  store.accent = cleanAccent(data.accent);
  store.skin = pick(SKINS, data.skin, 'native');
  store.glass = pick(GLASS_TIERS, data.glass, 'regular');
  store.iconPalette = pick(APP_ICON_PALETTES, data.iconPalette, 'new');
  store.fileIcons = pick(FILE_ICON_THEMES, data.fileIcons, 'bay');
  store.uiIcons = pick(UI_ICON_THEMES, data.uiIcons, 'lucide');
  store.catFlavor = pick(CAT_FLAVORS, data.catFlavor, 'auto');
  // 老 state.json 没有这个字段：缺省跟随系统。
  store.locale = pick([...LOCALE_PREFS], data.locale, 'system');
  // 外部应用只记 bundle id；探测不到（卸载、换机）时由前端回退到第一个可用项。
  store.terminalApp = typeof data.terminalApp === 'string' ? data.terminalApp : '';
  store.editorApp = typeof data.editorApp === 'string' ? data.editorApp : '';
  store.defaultMode = pick(VIEW_MODES, data.defaultMode, 'list');
  store.defaultSort = pick(SORT_KEYS, data.defaultSort, 'name');
  store.editorMode = pick(EDITOR_MODES, data.editorMode, 'edit');
  store.editorFontSize = EDITOR_FONT_SIZES.includes(Number(data.editorFontSize))
    ? Number(data.editorFontSize)
    : EDITOR_FONT_DEFAULT;
  // 老 state.json 没有这个字段：缺省是「开」，与默认值一致。
  store.editorWrap = data.editorWrap !== false;
  store.editorFocus = data.editorFocus === true;
  store.editorTypewriter = data.editorTypewriter === true;
  // 同上：缺省是「关」，保持并排打开的老习惯。
  store.editorMaximize = data.editorMaximize === true;
  store.demoFontSize = clampDemoFontSize(data.demoFontSize);
  store.demoBg = pick(DEMO_BGS, data.demoBg, 'paper');
  store.paneDim = clampPaneDim(data.paneDim);
  store.newGroupMode = pick(NEW_GROUP_MODES, data.newGroupMode, 'current');
  store.newGroupPath = typeof data.newGroupPath === 'string' ? expand(data.newGroupPath, store.home) : '';
  if (!store.newGroupPath.startsWith('/')) store.newGroupPath = '';
  store.doubleClickEdit = Array.isArray(data.doubleClickEdit)
    ? data.doubleClickEdit.filter((value): value is EditFamily => typeof value === 'string' && isEditFamily(value))
    : [];
  store.doubleClickPatterns = typeof data.doubleClickPatterns === 'string' ? data.doubleClickPatterns.replace(/\r\n?/g, '\n') : '';
  store.railStart = data.railStart === true;
  store.hideChrome = data.hideChrome === true;
  store.sidebarWidth = clampWidth(data.sidebarWidth, SIDEBAR_WIDTH);
  store.listDensity = pick(LIST_DENSITIES, data.listDensity, 'normal');
  store.listTextSize = pick(LIST_TEXT_SIZES, data.listTextSize, 'normal');
  // 旧版把「常规」记成 regular=500；那本来就是默认值，照着搬过来等于谁都没动过。
  // 所以旧 regular 一律并到 fine（400），只有明确选过「加粗」的保住 600。
  const legacyWeight: Record<string, ListFontWeight> = { fine: 'fine', regular: 'fine', bold: 'bold' };
  store.listFontWeight = pick(
    LIST_FONT_WEIGHTS,
    legacyWeight[String(data.listFontWeight)] ?? data.listFontWeight,
    'fine',
  );
  store.paneBar = pick(PANE_BARS, data.paneBar, 'bottom');
  store.listColumnOrder = cleanColumnOrder(data.listColumnOrder);
  store.listColumnHidden = cleanColumnHidden(data.listColumnHidden);
  store.toolbar = cleanToolbarPrefs(data.toolbar);
  store.fontFamily = typeof data.fontFamily === 'string' ? cleanFontFamily(data.fontFamily) : '';
  store.pinPathStyle = pick(PIN_PATH_STYLES, data.pinPathStyle, 'fold');
  store.pinHideDriftName = data.pinHideDriftName === true;
  store.conflict = pick(CONFLICT_POLICIES, data.conflict, 'ask');
  store.agentCommand = cleanCommand(data.agentCommand);
  store.visited = parseVisited(data.visited);
  store.lastVersion = typeof data.lastVersion === 'string' ? data.lastVersion : '';
  store.translateLang = pick([...TRANSLATE_LANGS], data.translateLang, 'zh-Hans' as TranslateLang);
  store.translateQuickLangs = cleanQuickLangs(data.translateQuickLangs);
  // 默认开：字段缺失按开处理。
  store.translateEnabled = data.translateEnabled !== false;
  store.translateRules = cleanPrompt(data.translateRules);
  store.compareOpenPlace = data.compareOpenPlace === 'ownGroup' ? 'ownGroup' : 'group';
  store.resultView = data.resultView === 'src' || data.resultView === 'cmp' ? data.resultView : 'trans';
  store.compareLayout = data.compareLayout === 'rows' ? 'rows' : 'cols';
  // 默认开：字段缺失按开处理。
  store.compareSyncScroll = data.compareSyncScroll !== false;
  store.cacheEnabled = data.cacheEnabled !== false;
  // 默认开：字段缺失按开处理。
  store.updateAutoDownload = data.updateAutoDownload !== false;
  store.exportView = data.exportView === 'cmp' ? 'cmp' : 'trans';
  store.replaceFinder = data.replaceFinder === true;
  // folderIsBay 是运行期读回来的，不进 state.json。
  // 默认固定标签的开关默认全开：字段缺失按开处理，只有明确写了 false 才算关。
  // 旧版「位置」总开关关掉的，迁移成这套默认标签全关——那时光看总开关，分项本来就没生效。
  const legacyHidden = data.showLocations === false;
  store.locCloud = !legacyHidden && data.locCloud !== false;
  store.locHome = !legacyHidden && data.locHome !== false;
  store.locApps = !legacyHidden && data.locApps !== false;
  store.locNetwork = !legacyHidden && data.locNetwork !== false;
  store.locVolumes = !legacyHidden && data.locVolumes !== false;
  store.locTrash = !legacyHidden && data.locTrash !== false;
  // 自动清理默认关：字段缺失按关处理，老用户不会因为升级就被删文件。
  store.autoCleanTrash = data.autoCleanTrash === true;
  store.trashKeepDays = clampKeepDays(data.trashKeepDays);
  store.updateCheckedAt =
    typeof data.updateCheckedAt === 'number' && Number.isFinite(data.updateCheckedAt) && data.updateCheckedAt > 0
      ? Math.round(data.updateCheckedAt)
      : 0;
  store.updateReady = cleanUpdateReady(data.updateReady);
  return true;
}

/** 读回工作区布局（workspaces.json）；一个合法工作区都没有时返回 false，调用方装默认工作区。 */
export function restoreWorkspaces(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const data = raw as Record<string, unknown>;
  if (data.version !== 1) return false;
  const list = Array.isArray(data.workspaces) ? data.workspaces : [];
  const workspaces: Workspace[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const pages: Page[] = [];
    const rawPages = Array.isArray(raw.pages) ? raw.pages : [];
    for (const rawPage of rawPages) {
      const page = parsePage(rawPage, store.home);
      if (!page || pages.some((p) => p.id === page.id)) continue;
      pages.push(page);
      // 滚动位置挂在页面视图上，不占 Page 的字段：列表到货后由渲染那层落成 scrollTop。
      if (page.kind === 'dir') {
        const scroll = parseScrollAnchor((rawPage as Record<string, unknown>).scroll);
        if (scroll) viewOf(page.id).restoreScroll = scroll;
      }
    }
    if (!pages.length) continue;
    const color: SpaceColor = COLORS.includes(raw.color as string) ? (raw.color as SpaceColor) : 'blue';
    const ids = new Set(pages.map((page) => page.id));
    // 旧格式只有一棵 layout：包成单面板区。
    const groups = normalizeGroupList(Array.isArray(raw.groups) ? raw.groups : raw.layout, ids, pages[0].id);
    const rawActive = typeof raw.activeGroup === 'number' && Number.isFinite(raw.activeGroup) ? Math.trunc(raw.activeGroup) : 0;
    const activeGroup = Math.max(0, Math.min(rawActive, groups.length - 1));
    const displayed = L.paneIds(groups[activeGroup].node);
    const focused = typeof raw.focused === 'string' && displayed.includes(raw.focused) ? raw.focused : displayed[0];
    const prevFocus = typeof raw.prevFocus === 'string' && displayed.includes(raw.prevFocus) ? raw.prevFocus : focused;
    workspaces.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : `ws_${workspaces.length}`,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : t('工作区 {n}', { n: workspaces.length + 1 }),
      color,
      pages,
      groups,
      activeGroup,
      focused,
      prevFocus,
      closedTabs: [],
    });
  }

  if (!workspaces.length) return false;
  store.workspaces = workspaces;
  const activeId = typeof data.activeWorkspaceId === 'string' ? data.activeWorkspaceId : '';
  const index = workspaces.findIndex((w) => w.id === activeId);
  store.wsIndex = index >= 0 ? index : 0;
  for (const w of store.workspaces) ensureInvariants(w, store.home);
  return true;
}

/** 读回记忆目录（visited.json）；坏条目单条丢掉，整份不因此作废。 */
export function restoreVisited(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  store.visited = parseVisited((raw as Record<string, unknown>).visited);
}

/** 首次启动的默认工作区：家目录一个固定标签，单面板。标签与面板 1:1，不留没有面板的临时页。 */
export function defaultWorkspaces(): Workspace[] {
  const home = store.home || '/';
  return [makeWorkspace('Bay', 'blue', [home], [], pageDefaults())];
}

/* ========================= 默认固定标签 ========================= */

/** 默认固定标签的开关字段。 */
export type PlaceFlag = 'locCloud' | 'locHome' | 'locApps' | 'locNetwork' | 'locVolumes' | 'locTrash';

/** 开关顺序：设置页里那几行的先后，与侧栏里默认标签当前的顺序无关。 */
export const PLACE_FLAGS: PlaceFlag[] = ['locCloud', 'locHome', 'locApps', 'locNetwork', 'locVolumes', 'locTrash'];

/** 快捷位置的 key → 对应的开关字段。 */
const PLACE_FLAG: Record<string, PlaceFlag> = {
  cloud: 'locCloud',
  home: 'locHome',
  apps: 'locApps',
  network: 'locNetwork',
  trash: 'locTrash',
};

/** 开启的默认固定标签，规范顺序：iCloud 云盘 → 主目录 → 应用程序 → 网络 → 挂载卷 → 废纸篓；侧栏里实际怎么排由拖动决定。 */
export function defaultPlaceTabs(): PlaceTab[] {
  const place = (key: string) => store.places.find((item) => item.key === key);
  const tabs: PlaceTab[] = [];
  for (const key of ['cloud', 'home', 'apps', 'network'] as const) {
    const info = place(key);
    if (info && store[PLACE_FLAG[key]]) tabs.push({ path: info.path, origin: 'place' });
  }
  if (store.locVolumes) for (const volume of store.volumes) tabs.push({ path: volume.path, origin: 'volume' });
  const trash = place('trash');
  if (trash && store.locTrash) tabs.push({ path: trash.path, origin: 'place' });
  return tabs;
}

/**
 * 列一个目录：普通目录走 `list_dir`（流式，大目录边扫边出），废纸篓走 `trash_list`——
 * 原路径只在废纸篓里有，而且这份清单本来就是整批给的，不走流式事件，直接当一批 + 收尾交上去。
 */
async function dirListing(path: string, requestId: string): Promise<void> {
  if (!isTrashPath(path)) return ipc.listDir(path, store.showHidden, store.alwaysShowHidden, requestId);
  const entries = await ipc.trashList();
  // 期间换了目录 / 面板顺序变了：这一批已经没人要，丢掉。
  const pageId = pageForRequest(requestId);
  if (!pageId) return;
  applyDirChunk(pageId, entries);
  forgetRequest(requestId);
  applyDirEnd(pageId, entries.length);
}

/** 这块面板看的是不是废纸篓：按页面路径与「位置」里的废纸篓一致认，不新增页面种类。 */
export function isTrashPath(path: string): boolean {
  const trash = store.places.find((item) => item.key === 'trash');
  return !!trash && samePath(trash.path, path);
}

/** 自动清理的两项偏好：改了就写回 `state.json`，并让后端立刻按新值跑一次。 */
export function saveTrashPref(): void {
  void ipc.saveTrashPref(store.autoCleanTrash, store.trashKeepDays).catch(() => {});
}

/** 路径对应哪个默认固定标签的开关；不是快捷位置就返回 null（卷没有逐项开关）。 */
export function placeFlagFor(path: string): PlaceFlag | null {
  const info = store.places.find((item) => samePath(item.path, path));
  return info ? PLACE_FLAG[info.key] ?? null : null;
}

/** 让所有工作区的默认固定标签与开关 / 已挂载的卷对齐（启动、改开关、卷插拔各跑一次）。 */
export function syncPlaceTabs(): boolean {
  const tabs = defaultPlaceTabs();
  let changed = false;
  for (const workspace of store.workspaces) {
    if (reconcilePlaceTabs(workspace, tabs, pageDefaults(), store.home)) changed = true;
  }
  return changed;
}

/* ============================ 目录数据 ============================ */

let reqSeq = 0;
const reqOwner = new Map<number, string>();

export function requestIdFor(pageId: string): string {
  reqSeq += 1;
  reqOwner.set(reqSeq, pageId);
  return String(reqSeq);
}

export function pageForRequest(requestId: string): string | undefined {
  return reqOwner.get(Number(requestId));
}

export function forgetRequest(requestId: string): void {
  reqOwner.delete(Number(requestId));
}

export function loadPage(pageId: string): void {
  const page = pageById(ws(), pageId);
  if (!isDirPage(page)) return;
  const view = viewOf(pageId);
  // 上一次还没跑完就撤掉：否则旧扫描继续跑，批次全丢，请求映射也只增不减。
  if (view.pendingReq) {
    void ipc.cancelListing(String(view.pendingReq)).catch(() => {});
    forgetRequest(String(view.pendingReq));
  }
  const requestId = requestIdFor(pageId);
  view.pendingReq = Number(requestId);
  view.staging = undefined;
  view.entries = [];
  view.filtered = [];
  // 换目录 / 重列：旧锚点属于上一份内容，别让它在列表到货前被存到新目录名下。
  view.scrollAnchor = undefined;
  view.total = 0;
  view.loading = true;
  view.loaded = false;
  view.error = undefined;
  hooks.listingChanged(pageId);
  void dirListing(page.path, requestId).catch((err) => {
    view.loading = false;
    view.error = toFsError(err, page.path);
    hooks.listingChanged(pageId);
  });
}

export function applyDirChunk(pageId: string, entries: Entry[]): void {
  const view = viewOf(pageId);
  // 重列途中来的批次先进 staging：已经显示的行不必跟着少一截、多一截。
  if (view.staging) {
    view.staging.push(...entries);
    return;
  }
  view.entries.push(...entries);
  hooks.listingChanged(pageId);
}

export function applyDirEnd(pageId: string, total: number, error?: FsError): void {
  const view = viewOf(pageId);
  const staged = view.staging;
  view.staging = undefined;
  if (staged) {
    // 重列收尾：列成功才整块换上去；列失败就留着旧内容，别把能看的东西换成一句报错。
    if (!error) {
      view.entries = staged;
      view.total = total;
      view.error = undefined;
    }
  } else {
    view.total = error ? 0 : total;
    view.error = error;
  }
  view.loading = false;
  view.loaded = true;
  hooks.listingChanged(pageId);
}

/**
 * 原地重列一块已经显示过的面板（切面板区、目录被外部改动、文件操作完成都会走这里）：
 * 不清空 entries、不进 loading，「正在读取…」不会先闪一下，列完再整块换。
 */
export function refreshPage(pageId: string): void {
  const view = viewOf(pageId);
  if (!view.loaded) {
    loadPage(pageId);
    return;
  }
  const page = pageById(ws(), pageId);
  if (!isDirPage(page)) return;
  if (view.pendingReq) {
    void ipc.cancelListing(String(view.pendingReq)).catch(() => {});
    forgetRequest(String(view.pendingReq));
  }
  const requestId = requestIdFor(pageId);
  view.pendingReq = Number(requestId);
  view.staging = [];
  void dirListing(page.path, requestId).catch((err) => {
    view.staging = undefined;
    view.error = toFsError(err, page.path);
    hooks.listingChanged(pageId);
  });
}


/* -------------------------- 分栏视图的祖先栏列表 -------------------------- */

/**
 * 分栏视图里，当前目录左边那几栏的目录内容。
 * 栏链本身由 columns.ts 从页面路径推出（不落盘），这里只负责「这一级目录里有什么」：
 * 页面自己的目录走 view.entries，祖先目录各自按路径缓存一份，别两套混着用。
 */
export type ColumnListing = { entries: Entry[]; loading: boolean; error?: FsError; used: number };

const columnListings = new Map<string, ColumnListing>();
/** 祖先栏的请求 → 目录路径；页面列表的请求走 reqOwner，两份映射不能混。 */
const columnPending = new Map<string, string>();
let columnSeq = 0;
let columnTick = 0;
const COLUMN_CACHE_MAX = 64;

export function columnListing(path: string): ColumnListing | undefined {
  return columnListings.get(path);
}

/**
 * 拿一栏的列表：没拉过就发一次请求，拉过的顺带记一笔使用时间（淘汰用）。
 * `retry` 是「用户又点了一次展开」：上一次读失败（丢权限、目录刚建好）不该一直算数，得再试一次。
 */
export function ensureColumnListing(path: string, retry = false): void {
  columnTick += 1;
  const hit = columnListings.get(path);
  if (hit && !(retry && hit.error)) {
    hit.used = columnTick;
    return;
  }
  // 只在真发请求时记一笔：命中缓存的问法每帧都有，记下来只把日志刷满。
  log.info('ui.list.column', '去拉一栏', [['hit', hit ? 'yes' : 'no'], ['retry', String(retry)]]);
  // 重试时旧内容留着、只把错误清掉：行先照旧连着，别在等请求的那一下整段消失。
  columnListings.set(path, { entries: hit?.entries ?? [], loading: true, used: columnTick });
  columnSeq += 1;
  const requestId = `col-${columnSeq}`;
  columnPending.set(requestId, path);
  void ipc.listDir(path, store.showHidden, store.alwaysShowHidden, requestId).catch((err) => {
    if (!columnPending.delete(requestId)) return;
    finishColumn(path, toFsError(err, path));
  });
  evictColumns();
}

/**
 * 就地展开的那一份子目录列表：和分栏共用同一个缓存。
 * 缓存里躺着空内容、又不在拉取中，只有两种来路：拉完了是空目录，或读失败（`error`）。
 * 前者照常交出去——不然空目录永远展不开；后者装作没拉过，下一次展开再试。
 */
export function liveColumnListing(path: string): ColumnListing | undefined {
  const hit = columnListings.get(path);
  return hit && !hit.loading && !hit.error ? hit : undefined;
}

/** 刚从这一级目录出去（正是它的列表还在手上）：先塞进缓存，父栏就不用再拉一次、不会闪「正在读取」。 */
export function seedColumnListing(path: string, entries: Entry[]): void {
  columnTick += 1;
  const hit = columnListings.get(path);
  if (hit) {
    if (hit.entries.length) return;
    hit.entries = entries.slice();
    hit.loading = false;
    hit.error = undefined;
    return;
  }
  columnListings.set(path, { entries: entries.slice(), loading: false, used: columnTick });
}

function finishColumn(path: string, error?: FsError): void {
  const item = columnListings.get(path);
  if (item) {
    item.loading = false;
    item.error = error;
  }
  hooks.columnsChanged();
}

/** 祖先栏的一批目录项；不是祖先栏的请求返回 false，交回页面的那套逻辑。 */
export function applyColumnChunk(requestId: string, entries: Entry[]): boolean {
  const path = columnPending.get(requestId);
  if (!path) return false;
  const item = columnListings.get(path);
  if (!item) return true;
  item.entries.push(...entries);
  hooks.columnsChanged();
  return true;
}

export function applyColumnEnd(requestId: string, error?: FsError): boolean {
  const path = columnPending.get(requestId);
  if (!path) return false;
  columnPending.delete(requestId);
  finishColumn(path, error);
  return true;
}

/** 丢掉缓存的栏：不传路径就全丢（换隐藏文件档位、手动刷新）。 */
export function invalidateColumns(path?: string): void {
  if (path) columnListings.delete(path);
  else columnListings.clear();
}

function evictColumns(): void {
  if (columnListings.size <= COLUMN_CACHE_MAX) return;
  let oldest = '';
  let mark = Infinity;
  for (const [path, item] of columnListings) {
    if (item.loading) continue;
    if (item.used < mark) {
      mark = item.used;
      oldest = path;
    }
  }
  if (oldest) columnListings.delete(oldest);
}

/** 这一次搜索带不带规则：本次点「显示这些目录」或总开关关掉时一律不带。 */
export function searchRules(expanded: boolean): string {
  return expanded || !store.skipSearchNoise ? '' : store.searchIgnore;
}

/** 进入/重开搜索态：先放掉上一条还没跑完的请求，结果边到达边进列表。 */
export function startSearch(pageId: string, query: string, expanded: boolean): void {
  const page = pageById(ws(), pageId);
  if (!page || page.kind !== 'dir') return;
  const trimmed = query.trim();
  if (!trimmed) return;
  const view = viewOf(pageId);
  const previous = view.search;
  if (previous) {
    if (previous.running) void ipc.cancelListing(previous.req).catch(() => {});
    // 换新 req 之后，旧搜索的 chunk/end 会被 req 比对挡掉，它自己的 dropTask 也就跑不到：这里当场摘。
    dropTask(`search:${previous.req}`);
  }
  const requestId = requestIdFor(pageId);
  view.search = {
    query: trimmed,
    running: true,
    expanded,
    results: [],
    skipped: [],
    skippedCount: 0,
    req: requestId,
  };
  view.sel.clear();
  view.anchor = undefined;
  view.scroll = 0;
  hooks.listingChanged(pageId);
  upsertTask({
    id: `search:${requestId}`,
    source: 'search',
    icon: 'search',
    title: t('搜索 “{query}”', { query: trimmed }),
    sub: t('正在遍历目录'),
    done: 0,
    total: 0,
    unit: 'hits',
    startedAt: Date.now(),
    pageId,
    cancel: () => void ipc.cancelListing(requestId).catch(() => {}),
  });
  void ipc
    .search(page.path, trimmed, store.showHidden, store.alwaysShowHidden, searchRules(expanded), requestId)
    .catch((err) => {
      const state = view.search;
      if (!state || state.req !== requestId) return;
      state.running = false;
      state.error = toFsError(err, page.path);
      dropTask(`search:${requestId}`);
      hooks.listingChanged(pageId);
    });
}

export function applySearchChunk(pageId: string, requestId: string, entries: Entry[]): void {
  // 不创建视图：页面已经被关掉时，这里静默丢掉，别把死页的视图又塞回 store。
  const state = store.views.get(pageId)?.search;
  if (!state || state.req !== requestId) return;
  state.results.push(...entries);
  patchTask(`search:${requestId}`, { done: state.results.length });
  hooks.listingChanged(pageId);
}

export function applySearchEnd(
  pageId: string,
  requestId: string,
  skipped: string[],
  skippedCount: number,
  error?: FsError,
): void {
  const state = store.views.get(pageId)?.search;
  if (!state || state.req !== requestId) return;
  state.running = false;
  state.skipped = skipped;
  state.skippedCount = skippedCount;
  state.error = error;
  dropTask(`search:${requestId}`);
  hooks.listingChanged(pageId);
}

/** 退出搜索态：面板回到原来的目录列表（目录内容一直还在，不用重列）。 */
export function exitSearch(pageId: string): void {
  const view = viewOf(pageId);
  const state = view.search;
  if (!state) return;
  if (state.running) void ipc.cancelListing(state.req).catch(() => {});
  dropTask(`search:${state.req}`);
  view.search = undefined;
  view.sel.clear();
  view.anchor = undefined;
  view.scroll = 0;
  hooks.listingChanged(pageId);
}

export type NavStep =
  | { kind: 'up' }
  | { kind: 'back' }
  | { kind: 'forward' }
  | { kind: 'path'; path: string; force?: boolean };

export type NavOutcome =
  | { kind: 'none' }
  | { kind: 'same' }
  | { kind: 'exited' }
  | { kind: 'moved'; exitedSearch: boolean };

/**
 * 目录导航的唯一状态落点：搜索态先退出搜索（退出本身不写 hist），再按这条导航原本的语义走。
 * 窗口、面包屑、快捷搜索、搜索结果的目录都经过这里，page.path / hist / idx 不会在搜索态下被悄悄改掉。
 */
export function navigateDir(pageId: string, step: NavStep): NavOutcome {
  const page = pageById(ws(), pageId);
  if (!isDirPage(page)) return { kind: 'none' };
  const view = viewOf(pageId);
  const exitedSearch = Boolean(view.search);
  if (exitedSearch) exitSearch(pageId);
  if (step.kind === 'back' || step.kind === 'forward') {
    const next = step.kind === 'back' ? page.idx - 1 : page.idx + 1;
    if (next < 0 || next >= page.hist.length) return exitedSearch ? { kind: 'exited' } : { kind: 'none' };
    page.idx = next;
    page.path = page.hist[next];
    noteVisit(page.path);
  } else {
    const path = step.kind === 'up' ? parentOf(page.path) : step.path;
    if (page.path === path && !(step.kind === 'path' && step.force)) {
      if (exitedSearch) return { kind: 'exited' };
      view.sel.clear();
      return { kind: 'same' };
    }
    // 分栏视图里，刚离开的这一级马上会变成左边一栏：手上的列表直接塞进缓存，别让它先闪一下「正在读取」。
    if (page.mode === 'columns' && view.loaded && !view.loading) seedColumnListing(page.path, view.entries);
    page.path = path;
    noteVisit(path);
    page.hist = page.hist.slice(0, page.idx + 1);
    page.hist.push(path);
    page.idx = page.hist.length - 1;
  }
  view.sel.clear();
  view.anchor = undefined;
  view.query = '';
  view.scroll = 0;
  // 就地展开只属于原来那个目录：换了目录就全收起来（连同接好的顺序与过滤缓冲）。
  view.expanded = undefined;
  view.nested = undefined;
  view.nestTyping = false;
  return { kind: 'moved', exitedSearch };
}

const reloadTimers = new Map<string, number>();

/** 目录被外部改动或操作完成后合并刷新。 */
export function scheduleReload(pageId: string): void {
  const pending = reloadTimers.get(pageId);
  if (pending !== undefined) window.clearTimeout(pending);
  reloadTimers.set(
    pageId,
    window.setTimeout(() => {
      reloadTimers.delete(pageId);
      if (pageById(ws(), pageId)) refreshPage(pageId);
    }, 120),
  );
}

export function reloadMatching(dirs: string[]): void {
  if (!dirs.length) return;
  const keys = new Set(dirs.map((d) => d.normalize('NFC').toLowerCase()));
  const displayed = new Set(displayedIds(ws()));
  for (const page of ws().pages) {
    if (!displayed.has(page.id)) continue;
    if (keys.has(page.path.normalize('NFC').toLowerCase())) scheduleReload(page.id);
  }
}

/** 剪贴板是「剪切」时，这些路径在任何面板里都要淡一档。 */
export function cutPaths(): Set<string> {
  return store.clipboard?.mode === 'cut' ? new Set(store.clipboard.paths) : new Set();
}

let alwaysShowTimer: number | undefined;

/** 隐藏过滤相关的偏好变了：列缓存按旧过滤建的，全部作废，界面上每个目录页重列。 */
export function reloadListings(): void {
  if (alwaysShowTimer !== undefined) {
    window.clearTimeout(alwaysShowTimer);
    alwaysShowTimer = undefined;
  }
  invalidateColumns();
  for (const pageId of displayedIds(ws())) {
    // 搜索态里那块列表是搜索结果：按当前过滤偏好重跑同一条搜索，而不是退回目录列表。
    const search = viewOf(pageId).search;
    if (search) startSearch(pageId, search.query, search.expanded);
    else loadPage(pageId);
  }
}

export function showHiddenFiles(value: boolean): void {
  if (store.showHidden === value) return;
  store.showHidden = value;
  reloadListings();
  scheduleSave();
}

/** 文件夹置顶只改顺序、不用重列：清掉各视图的排序缓存，让还显示着的面板重画一遍。 */
export function setFoldersOnTop(value: boolean): void {
  if (store.foldersOnTop === value) return;
  store.foldersOnTop = value;
  for (const view of store.views.values()) view.sorted = undefined;
  invalidateColumns();
  for (const pageId of displayedIds(ws())) hooks.listingChanged(pageId);
  scheduleSave();
}

/** 名单边打边存；停下 250ms 再重列，别每敲一个字都重扫一遍目录。 */
export function setAlwaysShowHidden(rules: string): void {
  const next = rules.replace(/\r\n?/g, '\n');
  if (store.alwaysShowHidden === next) return;
  store.alwaysShowHidden = next;
  scheduleSave();
  if (alwaysShowTimer !== undefined) window.clearTimeout(alwaysShowTimer);
  alwaysShowTimer = window.setTimeout(() => {
    alwaysShowTimer = undefined;
    reloadListings();
  }, 250);
}

/** 固定标签关闭复位时清掉目录缓存：重新打开要按固定路径重新列，选择/过滤/滚动也不该跨复位保留。 */
export function resetPageView(pageId: string): void {
  // 固定标签关闭后页面还活着，不进 pruneDeadListings：在飞的搜索 / 列表请求也在这里收尾。
  teardownPageListing(pageId);
  const view = viewOf(pageId);
  view.entries = [];
  view.filtered = [];
  view.loading = false;
  view.loaded = false;
  view.total = 0;
  view.error = undefined;
  view.sel.clear();
  view.anchor = undefined;
  view.query = '';
  view.scroll = 0;
  view.pendingReq = 0;
  view.staging = undefined;
  view.search = undefined;
  // 就地展开与它的缓存也是这份视图的状态：复位就得一起收掉，否则新内容还按旧展开集接。
  view.expanded = undefined;
  view.nested = undefined;
  view.nestTyping = false;
  view.sorted = undefined;
}

/**
 * 就地展开 / 收起一个目录（连同它下面展开过的几级）。只在目录页的列表视图里生效。
 * 新挂上的那一级先挂请求（和分栏共用一份缓存），到货后 `hooks.columnsChanged` 会把面板重画一遍。
 */
export function toggleExpand(pageId: string, path: string): void {
  const page = pageById(ws(), pageId);
  log.info('ui.list.expand', '点了展开箭头', [
    ['dir', String(isDirPage(page))],
    ['view', page?.mode ?? ''],
  ]);
  if (!path || !isDirPage(page) || page.mode !== 'list') return;
  const view = viewOf(pageId);
  const expanded = view.expanded ?? (view.expanded = new Set<string>());
  if (expanded.has(path)) {
    // 在同一个 Set 上删：接好的那份顺序按对象记住展开集，换一份内容一样的 Set 看不出变化。
    for (const item of [...expanded]) if (item === path || item.startsWith(`${path}/`)) expanded.delete(item);
    if (!expanded.size) view.expanded = undefined;
  } else {
    expanded.add(path);
    ensureColumnListing(path, true);
  }
}

export function toFsError(err: unknown, path?: string): FsError {
  if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
    return err as FsError;
  }
  return { code: 'io', message: String(err), path };
}

