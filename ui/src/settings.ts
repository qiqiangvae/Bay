import { ACCENT_PRESETS, cleanAccent, isPresetAccent } from './accent';
import { demoBgLabel, DEMO_BGS } from './appearance';
import { fontWarningText } from './fontpick';
import { esc, expand, pretty } from './format';
import { LOCALE_LABEL, LOCALE_PREFS, searchable, t, type LocalePref } from './i18n';
import { activeApp } from './apps';
import { agentLink } from './agent';
import {
  AGENT_PRESETS,
  agentProbeError,
  agentProbes,
  agentRowState,
  presetByCommand,
  type AgentPreset,
} from './agentpresets';
import { BAY_ENVIRONMENT } from './prompt';
import { LANG_LABEL, TRANSLATE_LANGS, TRANSLATE_RULES, type TranslateLang } from './translate';
import { EDIT_FAMILIES, EDIT_FAMILY_EXTS, EDIT_FAMILY_LABEL, isEditFamily } from './textfile';
import { I } from './icons';
import { ipc } from './ipc';
import { paneChromeHTML } from './panehead';
import { renderSidebar } from './sidebar';
import { hasReadyUpdate, resumeAutoDownload, setInstalledVersion, updateRowHTML } from './update';
import {
  APP_ICON_PALETTES,
  CAT_FLAVORS,
  CONFLICT_POLICIES,
  DEMO_FONT_SIZES,
  clampKeepDays,
  EDITOR_FONT_SIZES,
  EDITOR_MODES,
  FILE_ICON_LABEL,
  FILE_ICON_THEMES,
  GLASS_TIERS,
  LIST_DENSITIES,
  LIST_COLUMN_LABEL,
  LIST_COLUMNS,
  LIST_FONT_WEIGHTS,
  LIST_TEXT_SIZES,
  PIN_PATH_STYLES,
  SKIN_LABEL,
  SKINS,
  THEME_LABEL,
  THEME_MODES,
  UI_ICON_LABEL,
  UI_ICON_THEMES,
  VIEW_MODES,
  SORT_KEYS,
  SORT_LABEL,
  DEFAULT_SEARCH_IGNORE,
  MAX_PROMPT_CHARS,
  PANE_BARS,
  PANE_DIM_MAX,
  PANE_DIM_MIN,
  applyAppIcon,
  applyFileIcons,
  applyUiIcons,
  applySizes,
  applySkin,
  applyAccent,
  applyChrome,
  applyLocale,
  applyTheme,
  clampPaneDim,
  freezeSaves,
  hooks,
  isDark,
  isListColumn,
  listFontSize,
  listFontWeight,
  prefChanged,
  prefDefault,
  reloadListings,
  rowHeight,
  saveTrashPref,
  scheduleSave,
  setAlwaysShowHidden,
  showHiddenFiles,
  store,
  ws,
} from './state';
import type { PrefKey } from './state';
import type { PlaceFlag } from './state';
import type {
  AppIconPalette,
  AppInfo,
  CatFlavor,
  ConflictPolicy,
  DemoBg,
  ExternalAppKind,
  EditorMode,
  FileIconTheme,
  UiIconTheme,
  GlassTier,
  ListColumn,
  ListDensity,
  ListFontWeight,
  ListTextSize,
  NewGroupMode,
  PaneBar,
  PinPathStyle,
  Skin,
  SortKey,
  ThemeMode,
  ViewMode,
} from './types';

/**
 * 三档渐变配色各一张预览图，文件名 `<配色>.svg`，跟 Rust 侧 appicon.rs 的表同构。
 * 用 glob 而不是三行 import：加一档配色只需要丢一个文件进来，键是文件名本身。
 */
const ICON_SRC = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('./assets/appicons/*.svg', { eager: true, query: '?url', import: 'default' }),
  ).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.svg'.length), url]),
) as Record<AppIconPalette, string>;

const GLASS_LABEL: Record<GlassTier, string> = { regular: 'Regular', clear: 'Clear' };
const VIEW_LABEL: Record<ViewMode, string> = { list: '列表', icons: '图标', columns: '分栏' };
const CONFLICT_LABEL: Record<ConflictPolicy, string> = { ask: '每次询问', replace: '直接替换', skip: '直接跳过' };
const PIN_PATH_LABEL: Record<PinPathStyle, string> = { fold: '中间折叠', initial: '逐段首字母', ellipsis: '末尾省略' };
const PALETTE_LABEL: Record<AppIconPalette, string> = { new: '新的', graphite: '石墨', paper: '纸白' };
const CAT_FLAVOR_LABEL: Record<CatFlavor, string> = { auto: '跟随主题', latte: 'Latte', frappe: 'Frappé', macchiato: 'Macchiato', mocha: 'Mocha' };
/** 焦点指示条的两档文案：默认在下面。 */
const PANE_BAR_LABEL: Record<PaneBar, string> = { bottom: '下方', top: '上方' };
const DENSITY_LABEL: Record<ListDensity, string> = { ultra: '极致紧凑', compact: '紧凑', normal: '标准', comfy: '宽松' };
const TEXT_SIZE_LABEL: Record<ListTextSize, string> = { small: '小', normal: '标准', large: '大' };
const FONT_WEIGHT_LABEL: Record<ListFontWeight, string> = { fine: '细', regular: '常规', bold: '加粗' };
const EDITOR_MODE_LABEL: Record<EditorMode, string> = { edit: '编辑', preview: '预览', live: '实时' };

/** 新建面板区装什么：五行单选，顺序即设置里的顺序。 */
const NEW_GROUP_ROWS: { id: NewGroupMode; name: string; desc: string }[] = [
  { id: 'current', name: '从当前路径', desc: '复制焦点面板的目录；焦点不是目录页时打开欢迎页。' },
  { id: 'home', name: '主目录', desc: '每次从 <code>~</code> 开始。' },
  { id: 'agent', name: 'Agent', desc: '一块 Agent 面板，用焦点面板的目录拉起。' },
  { id: 'welcome', name: '欢迎页', desc: '大路径输入框、快捷键和小贴士，当空白页用。' },
  { id: 'path', name: '自定义路径', desc: '固定打开下面这个目录。' },
];

const newGroupRows = (): RowSpec[] =>
  NEW_GROUP_ROWS.map(({ id, name, desc }) => ({
    kind: 'pick',
    key: 'newGroupMode',
    value: id,
    title: t(name),
    desc: t(desc),
  }));

let appInfo: AppInfo = { version: '—', dataPath: '' };
/** 过滤框里的词：只活在这一次会话里，不进 state.json。 */
let query = '';
/** 当前所在模块：只在这一次会话里记——打开设置总落在「外观」。 */
let moduleId: ModuleId = 'appearance';
/** 环境说明展开态：只活在这一次会话里。 */
let envOpen = false;

export function setAppInfo(info: AppInfo): void {
  appInfo = info;
  setInstalledVersion(info.version);
}

/* ============================== 控件 ============================== */

const seg = (key: string, value: string, options: [string, string][]): string =>
  `<span class="seg">${options
    .map(
      ([option, label]) =>
        `<button data-set="${key}" data-value="${option}" aria-pressed="${value === option}" class="${value === option ? 'on' : ''}">${label}</button>`,
    )
    .join('')}</span>`;

/** 连续的数值项（0–20 这类）：一行滑块 + 右侧读数。拖动时 main.ts 的 input 事件直接调 applySetting。 */
const slider = (key: string, value: number, min: number, max: number, step: number, label: string): string =>
  `<span class="range"><input type="range" data-range="${key}" min="${min}" max="${max}" step="${step}" value="${value}"` +
  ` aria-label="${esc(label)}"><span class="val num" data-rangeval="${key}">${value}%</span></span>`;

/** 保留天数：一枚 −/+ 步进器（1–365），点一下写回设置。 */
const keepDaysControl = (): string =>
  `<span class="stepper"><button data-keepdays="-1" aria-label="${esc(t('少一天'))}">−</button>` +
  `<span class="val num" data-keepdaysval>${t('{n} 天', { n: store.trashKeepDays })}</span>` +
  `<button data-keepdays="1" aria-label="${esc(t('多一天'))}">+</button></span>`;

const switchButton = (key: string, on: boolean, label: string, disabled = false): string =>
  `<button class="switch${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(label)}"` +
  ` data-toggle="${key}"${disabled ? ' disabled' : ''}></button>`;

/** 应用图标：当前配色放大摆出来，三档渐变在托盘里挑。 */
const iconPicker = (): string =>
  `<span class="iconpick"><span class="iconnow"><img src="${ICON_SRC[store.iconPalette]}" alt="${esc(t(PALETTE_LABEL[store.iconPalette]))}"></span>` +
  `<span class="iconopts">${APP_ICON_PALETTES.map(
    (palette) =>
      `<button data-set="iconPalette" data-value="${palette}" title="${esc(t(PALETTE_LABEL[palette]))}" aria-pressed="${store.iconPalette === palette}"` +
      ` class="${store.iconPalette === palette ? 'on' : ''}"><img src="${ICON_SRC[palette]}" alt=""></button>`,
  ).join('')}</span></span>`;

/** 当前用的是取色器取来的色（不在色板里），取色器的色块要高亮。 */
const customAccent = (): boolean => !!store.accent && !isPresetAccent(store.accent);

/** 当前生效的强调色：自定义时是内联变量，没设时就是样式表里那一档（亮暗各一个）。取色器显示它。 */
const effectiveAccent = (): string =>
  getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1f8f81';

/** 强调色：预设色点一排挑，挑不到再用原生取色器；首枚是内置海青（亮暗双色），选它等于回到默认。 */
const accentPicker = (): string => {
  const swatch = (value: string, label: string): string =>
    `<button class="swatch${store.accent === value ? ' on' : ''}" data-set="accent" data-value="${value}"` +
    ` title="${label}" aria-label="${label}" aria-pressed="${store.accent === value}"` +
    (value ? ` style="background: ${value}"` : '') +
    `></button>`;
  return (
    `<span class="swatchrow">` +
    swatch('', t('海青（默认）')) +
    ACCENT_PRESETS.map((preset) => swatch(preset.hex, t(preset.label))).join('') +
    `<input type="color" class="colorwell${customAccent() ? ' on' : ''}" data-accentpick="1"` +
    ` value="${effectiveAccent()}" title="${esc(t('自定义强调色'))}" aria-label="${esc(t('自定义强调色'))}">` +
    `<span class="swatchhex">${store.accent || t('内置')}</span></span>`
  );
};

/** 演示纸面：几档纸色用色点挑；色值在样式表的 --demo-bg-* 上，名字按当前明暗各取一套。 */
const demoBgPicker = (): string =>
  `<span class="swatchrow">${DEMO_BGS.map((bg) => {
    const label = esc(t(demoBgLabel(bg, isDark())));
    return (
      `<button class="swatch${store.demoBg === bg ? ' on' : ''}" data-set="demoBg" data-value="${bg}"` +
      ` style="background: var(--demo-bg-${bg})" title="${label}" aria-label="${label}"` +
      ` aria-pressed="${store.demoBg === bg}"></button>`
    );
  }).join('')}</span>`;

/** 字体行：输入框可以手输，右边的箭头点名下拉；没装的族名照原样进 CSS，靠系统栈兜底。 */
const fontRow = (): string => {
  const warn = fontWarningText(store.fontFamily);
  return (
    `<span class="fontfield"><span class="fontbox"><input class="fontinput" value="${esc(store.fontFamily)}"` +
    ` placeholder="${esc(t('系统默认'))}" readonly aria-label="${esc(t('字体'))}" role="combobox" aria-expanded="false"` +
    ` aria-haspopup="listbox" aria-controls="fontpop" autocomplete="off" spellcheck="false">` +
    `<button type="button" class="fontcaret" title="${esc(t('选择字体'))}" aria-label="${esc(t('选择字体'))}">⌄</button></span>` +
    `<span class="fontwarn"${warn ? '' : ' hidden'}>${esc(warn)}</span></span>`
  );
};

const appValue = (kind: ExternalAppKind): string => {
  const app = activeApp(kind, kind === 'terminal' ? store.terminalApp : store.editorApp);
  return esc(app ? app.name : t('未检测到，点这里选一个'));
};

/** 一行设置：标题＋说明在左，控件在右；actions 行有点击语义，普通行只有控件本身响应。 */
const keysOf = (row: RowSpec): PrefKey[] => row.keys ?? (row.kind === 'pick' ? [row.key] : []);

const activeKeys = (mod: ModuleSpec): PrefKey[] =>
  mod.keys.filter((key) => {
    if (key === 'glass') return store.skin === 'glass';
    if (key === 'catFlavor') return store.fileIcons === 'catppuccin';
    if (key === 'newGroupPath') return store.newGroupMode === 'path';
    return true;
  });

/* ============================== 行模型 ============================== */

type ModuleId =
  | 'appearance'
  | 'list'
  | 'sidebar'
  | 'search'
  | 'agent'
  | 'translate'
  | 'editor'
  | 'apps'
  | 'data';

type RowBase = {
  title: string;
  /** 行说明：可以带 <code> / <kbd>，已经是 HTML。 */
  desc?: string;
  icon?: keyof typeof I;
  keys?: PrefKey[];
  mono?: boolean;
  attrs?: string;
  /** 快捷搜索空输入时默认露出的常用行；其余等打字后再进来。 */
  pinned?: boolean;
};

type RowSpec =
  | (RowBase & { kind: 'row'; control: () => string })
  | (RowBase & { kind: 'col'; control: () => string })
  | (RowBase & { kind: 'link'; value: () => string; danger?: boolean; arrow?: boolean })
  | (RowBase & { kind: 'pick'; key: PrefKey; value: string })
  | (RowBase & { kind: 'agent'; agent: AgentPreset })
  | (RowBase & { kind: 'agentcustom' })
  | (RowBase & { kind: 'env' })
  | (RowBase & { kind: 'raw'; html: () => string });

type GroupSpec = {
  title: string;
  desc?: string;
  rows: RowSpec[];
  /** 总开关的字段名：关掉时只把后面的分项变淡，开关自己仍可点。 */
  offKey?: PrefKey;
  banner?: () => string;
};

type ModuleSpec = {
  id: ModuleId;
  name: string;
  icon: keyof typeof I;
  blurb: string;
  keys: PrefKey[];
  groups: GroupSpec[];
  notes?: string[];
};

type IndexEntry = { module: ModuleSpec; group: GroupSpec; row: RowSpec };

/** 快捷搜索的「设置」组吃到的一条：模块 / 分组 / 行名，加一份用来匹配的可见文本。 */
export type SettingsHit = { module: ModuleId; moduleName: string; group: string; title: string; text: string; pinned: boolean };

/** 每一条可搜的设置：模块 › 分组 › 行。模块名和分组说明也参与匹配，且中英文都能搜。 */
function rowMatches(entry: IndexEntry, needle: string): boolean {
  const haystack = [
    entry.module.name,
    entry.group.title,
    stripTags(entry.group.desc ?? ''),
    entry.row.title,
    stripTags(entry.row.desc ?? ''),
    entry.row.kind === 'agent' ? entry.row.agent.note : '',
    entry.row.kind === 'env' ? BAY_ENVIRONMENT : '',
  ]
    .map(searchable)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

const stripTags = (value: string): string => value.replace(/<[^>]*>/g, '');

/**
 * 全量设置条目（不含 raw 行）：快捷搜索开浮层时取一次，之后在内存里过滤。
 * 文本口径与页内搜索的 rowMatches 一致，只是这里不拼 agent / env 那两段长文本。
 */
export function settingsHits(): SettingsHit[] {
  const out: SettingsHit[] = [];
  for (const mod of buildModules()) {
    for (const group of mod.groups) {
      for (const row of group.rows) {
        if (row.kind === 'raw') continue;
        const text = [mod.name, group.title, stripTags(group.desc ?? ''), row.title, stripTags(row.desc ?? '')]
          .map(searchable)
          .join(' ');
        out.push({ module: mod.id, moduleName: mod.name, group: group.title, title: row.title, text, pinned: !!row.pinned });
      }
    }
  }
  return out;
}

/** 从快捷搜索跳过来：切到那一页、清掉页内搜索，把那一行滚到眼前并闪一下。 */
export function revealSetting(mod: string, title: string): void {
  if (!isModuleId(mod)) return;
  moduleId = mod;
  query = '';
  refresh(true);
  const target = [...document.querySelectorAll<HTMLElement>('.setbody .setrow[data-title]')].find(
    (el) => el.dataset.title === title,
  );
  if (!target) return;
  target.scrollIntoView({ block: 'center' });
  target.classList.add('flash');
  window.setTimeout(() => target.classList.remove('flash'), 1400);
}

function hitCounts(index: IndexEntry[]): Map<ModuleId, number> {
  const counts = new Map<ModuleId, number>();
  const needle = query.trim().toLowerCase();
  if (!needle) return counts;
  for (const entry of index) {
    if (!rowMatches(entry, needle)) continue;
    counts.set(entry.module.id, (counts.get(entry.module.id) ?? 0) + 1);
  }
  return counts;
}

/* ============================== 可复用的行内容 ============================== */

const ruleFoot = (parts: string[]): string => `<span class="rulefoot">${parts.join('')}</span>`;

const rulesArea = (attrs: string, value: string, label: string, placeholder = ''): string =>
  `<textarea class="rulesarea" ${attrs} spellcheck="false" aria-label="${esc(label)}"` +
  (placeholder ? ` placeholder="${placeholder}"` : '') +
  `>${esc(value)}</textarea>`;

const countRules = (text: string): number =>
  text.split('\n').filter((line) => {
    const value = line.trim();
    return value && !value.startsWith('#');
  }).length;

const ignoreCountText = (text: string): string => {
  const n = countRules(text);
  return n ? t('{n} 条规则', { n }) : t('空规则：搜索不再过滤');
};

const alwaysCountText = (text: string): string => {
  const n = countRules(text);
  return n ? t('{n} 条规则', { n }) : t('空名单：没有例外');
};

const editCountText = (text: string): string => {
  const n = countRules(text);
  return n ? t('{n} 条规则', { n }) : t('没填就只按上面的类型');
};

const chips = (): string =>
  `<span class="langchips left">${TRANSLATE_LANGS.map((lang) => {
    const on = store.translateQuickLangs.includes(lang);
    return `<button class="langchip${on ? ' on' : ''}" data-quicklang="${lang}" aria-pressed="${on}">${t(LANG_LABEL[lang])}</button>`;
  }).join('')}</span>`;

/** 显示列：五枚胶囊按用户拖出来的顺序摆着，亮着的是列表里出现的列。 */
const columnChips = (): string =>
  `<span class="langchips colchips" data-cols>${store.listColumnOrder.map((id) => {
    const on = !store.listColumnHidden.includes(id);
    return `<button class="langchip${on ? ' on' : ''}" data-col="${id}" aria-pressed="${on}" title="${esc(
      on ? t('已显示：点一下关掉，按住拖换位置') : t('已隐藏：点一下打开，按住拖换位置'),
    )}">${t(LIST_COLUMN_LABEL[id])}</button>`;
  }).join('')}</span>`;

const editFamilyChips = (): string =>
  `<span class="langchips left">${EDIT_FAMILIES.map((family) => {
    const on = store.doubleClickEdit.includes(family);
    return `<button class="langchip${on ? ' on' : ''}" data-editfam="${family}" aria-pressed="${on}">${t(EDIT_FAMILY_LABEL[family])}</button>`;
  }).join('')}</span>`;

/** 类型族的别名清单：只列前几个，多的写「等」。 */
const editFamilyAliases = (): string =>
  EDIT_FAMILIES.map((family) => {
    const exts = EDIT_FAMILY_EXTS[family];
    const shown = exts
      .slice(0, 6)
      .map((ext) => `<code>${ext}</code>`)
      .join(' / ');
    return `${t(EDIT_FAMILY_LABEL[family])}＝${shown}${exts.length > 6 ? t(' 等') : ''}`;
  }).join('；');

const PLACE_FLAG_ICON: Record<PlaceFlag, keyof typeof I> = {
  locCloud: 'cloud',
  locHome: 'home',
  locApps: 'apps',
  locNetwork: 'globe',
  locVolumes: 'disk',
  locTrash: 'trash',
};

const placeRow = (key: PlaceFlag, title: string, desc: string): RowSpec => ({
  kind: 'row',
  keys: [key],
  title: t(title),
  desc: t(desc),
  icon: PLACE_FLAG_ICON[key],
  control: () => switchButton(key, store[key], t(title)),
});

/* ============================== 模块 ============================== */

function appearanceModule(): ModuleSpec {
  const glassRow: RowSpec = {
    kind: 'row',
    keys: ['glass'],
    title: t('玻璃档位'),
    desc: t('Clear 让壁纸颜色透进列表；Regular 更实。'),
    control: () => seg('glass', store.glass, GLASS_TIERS.map((tier) => [tier, GLASS_LABEL[tier]])),
  };
  const catFlavorRow: RowSpec = {
    kind: 'row',
    keys: ['catFlavor'],
    title: t('Catppuccin 风味'),
    desc: t('跟随明暗换：亮色 Latte，暗色 Mocha。'),
    control: () => seg('catFlavor', store.catFlavor, CAT_FLAVORS.map((flavor) => [flavor, t(CAT_FLAVOR_LABEL[flavor])])),
  };
  return {
    id: 'appearance',
    name: t('外观'),
    icon: 'sun',
    blurb: t('窗口的样子：材质、明暗、强调色、面板焦点与图标。'),
    keys: ['hideChrome', 'skin', 'glass', 'theme', 'accent', 'paneDim', 'paneBar', 'iconPalette', 'fileIcons', 'uiIcons', 'catFlavor', 'locale'],
    groups: [
      {
        title: t('窗口'),
        rows: [
          {
            kind: 'row',
            keys: ['hideChrome'],
            title: t('隐藏工具栏与状态栏'),
            desc: t('收起顶栏与底栏，把高度还给列表；侧栏右下角的按钮随时切回。'),
            control: () => switchButton('hideChrome', store.hideChrome, t('隐藏工具栏与状态栏')),
          },
        ],
      },
      {
        title: t('工具栏'),
        rows: [
          {
            kind: 'row',
            title: t('工具栏按钮'),
            desc: t('选择哪些工具出现在窗口工具栏上、按什么顺序；右键工具栏也能打开。'),
            control: () => `<button class="linkbtn" data-tbedit="1">${t('编辑…')}</button>`,
          },
        ],
      },
      {
        title: t('结构与材质'),
        rows: [
          {
            kind: 'row',
            keys: ['skin'],
            pinned: true,
            title: t('主题'),
            desc: t('先挑窗口结构，明暗另选。'),
            control: () => seg('skin', store.skin, SKINS.map((skin) => [skin, t(SKIN_LABEL[skin])])),
          },
          ...(store.skin === 'glass' ? [glassRow] : []),
          {
            kind: 'row',
            keys: ['theme'],
            pinned: true,
            title: t('明暗'),
            desc: t('跟随系统会跟着 macOS 的明暗切换。'),
            control: () => seg('theme', store.theme, THEME_MODES.map((mode) => [mode, t(THEME_LABEL[mode])])),
          },
          {
            kind: 'row',
            keys: ['accent'],
            pinned: true,
            title: t('强调色'),
            desc: t('选中、开关与拖动落点都用它。'),
            control: () => accentPicker(),
          },
          {
            kind: 'row',
            keys: ['paneDim'],
            title: t('非焦点面板压暗'),
            desc: t('分栏时，不是焦点的那一块整体压暗多少；0% 就不标焦点了。'),
            control: () => slider('paneDim', store.paneDim, PANE_DIM_MIN, PANE_DIM_MAX, 0.5, t('非焦点面板压暗')),
          },
          {
            kind: 'row',
            keys: ['paneBar'],
            title: t('焦点指示条位置'),
            desc: t('分栏时，焦点面板那条 2px 强调色画在上边缘还是下边缘。'),
            control: () =>
              seg(
                'paneBar',
                store.paneBar,
                PANE_BARS.map((bar) => [bar, t(PANE_BAR_LABEL[bar])]),
              ),
          },
        ],
      },
      {
        title: t('图标'),
        rows: [
          {
            kind: 'row',
            keys: ['iconPalette'],
            title: t('应用图标'),
            desc: t('Dock 里正在运行的 Bay 图标，三档渐变挑一个。'),
            control: () => iconPicker(),
          },
          {
            kind: 'row',
            keys: ['uiIcons'],
            title: t('界面图标'),
            desc: t('工具栏、菜单与设置里的操作图标。'),
            control: () => seg('uiIcons', store.uiIcons, UI_ICON_THEMES.map((theme) => [theme, t(UI_ICON_LABEL[theme])])),
          },
          {
            kind: 'row',
            keys: ['fileIcons'],
            pinned: true,
            title: t('文件图标'),
            desc: t('列表、侧栏与标签里的文件图标。'),
            control: () =>
              seg('fileIcons', store.fileIcons, FILE_ICON_THEMES.map((theme) => [theme, t(FILE_ICON_LABEL[theme])])),
          },
          ...(store.fileIcons === 'catppuccin' ? [catFlavorRow] : []),
        ],
      },
      {
        title: t('语言'),
        rows: [
          {
            kind: 'row',
            keys: ['locale'],
            title: t('界面语言'),
            desc: t('首次启动按 macOS 的语言；切换立刻生效，不用重启。'),
            control: () =>
              seg(
                'locale',
                store.locale,
                LOCALE_PREFS.map((pref) => [pref, pref === 'system' ? t(LOCALE_LABEL[pref]) : LOCALE_LABEL[pref]]),
              ),
          },
        ],
      },
    ],
  };
}

function listModule(): ModuleSpec {
  return {
    id: 'list',
    name: t('文件列表'),
    icon: 'list',
    blurb: t('每条目录页怎么排、怎么显示。'),
    keys: [
      'listDensity',
      'listTextSize',
      'listFontWeight',
      'listColumnOrder',
      'listColumnHidden',
      'fontFamily',
      'showHidden',
      'alwaysShowHidden',
      'defaultMode',
      'defaultSort',
    ],
    groups: [
      {
        title: t('列表'),
        rows: [
          {
            kind: 'row',
            keys: ['listDensity'],
            pinned: true,
            title: t('行间距'),
            desc: t('一行多高，决定一屏能看几条。'),
            control: () =>
              seg('listDensity', store.listDensity, LIST_DENSITIES.map((density) => [density, t(DENSITY_LABEL[density])])) +
              `<span class="val num">${rowHeight()}px</span>`,
          },
          {
            kind: 'row',
            keys: ['listTextSize'],
            title: t('文字大小'),
            desc: t('列表正文字号，表头跟着小 1px。'),
            control: () =>
              seg('listTextSize', store.listTextSize, LIST_TEXT_SIZES.map((size) => [size, t(TEXT_SIZE_LABEL[size])])) +
              `<span class="val num">${listFontSize()}px</span>`,
          },
          {
            kind: 'row',
            keys: ['fontFamily'],
            title: t('字体'),
            desc: t('选一个系统字体；没装时退回系统默认。'),
            control: () => fontRow(),
          },
          {
            kind: 'row',
            keys: ['listFontWeight'],
            title: t('字重'),
            desc: t('列表正文多粗；表头、图标名与重命名输入框一起变。'),
            control: () =>
              seg(
                'listFontWeight',
                store.listFontWeight,
                LIST_FONT_WEIGHTS.map((weight) => [weight, t(FONT_WEIGHT_LABEL[weight])]),
              ) +
              `<span class="val num">${listFontWeight()}</span>`,
          },
          {
            kind: 'col',
            keys: ['listColumnOrder', 'listColumnHidden'],
            title: t('显示列'),
            desc: t('名称列固定在最左，不能关；点一下开 / 关，按住拖一个到别的位置换先后。关掉的列位置还在，重新打开回到原处。'),
            control: () => columnChips(),
          },
          {
            kind: 'row',
            keys: ['showHidden'],
            pinned: true,
            title: t('显示隐藏文件'),
            desc: t('以点开头的文件与目录也显示；<kbd>⌘⇧.</kbd> 随时切换。'),
            control: () => switchButton('showHidden', store.showHidden, t('显示隐藏文件')),
          },
          {
            kind: 'col',
            keys: ['alwaysShowHidden'],
            title: t('始终显示的隐藏项'),
            desc: t('不打开上面的开关也让这些名字显示；一行一条，支持 <code>*</code> 与 <code>?</code>，不区分大小写。'),
            control: () =>
              `<span class="rulebox">` +
              rulesArea('data-alwaysshow="1"', store.alwaysShowHidden, t('始终显示的隐藏项'), '.env*\n.ssh\n.config') +
              ruleFoot([
                `<span class="ignorecount" data-alwayscount>${alwaysCountText(store.alwaysShowHidden)}</span>`,
                `<span class="rulenote">${t('· 匹配条目名 · 列表与搜索同时生效')}</span>`,
                '<span class="sp"></span>',
                `<button class="linkbtn" data-alwaysclear="1"${store.alwaysShowHidden.trim() ? '' : ' disabled'}>${t('清空')}</button>`,
              ]) +
              '</span>',
          },
        ],
      },
      {
        title: t('新开的目录页'),
        desc: t('只影响之后新开的目录页；已经打开的保持各自的视图与排序。'),
        rows: [
          {
            kind: 'row',
            keys: ['defaultMode'],
            pinned: true,
            title: t('默认视图'),
            control: () =>
              seg('defaultMode', store.defaultMode, VIEW_MODES.map((mode) => [mode, t(VIEW_LABEL[mode])])),
          },
          {
            kind: 'row',
            keys: ['defaultSort'],
            title: t('默认排序'),
            control: () => seg('defaultSort', store.defaultSort, SORT_KEYS.map((key) => [key, t(SORT_LABEL[key])])),
          },
        ],
      },
    ],
  };
}

function sidebarModule(): ModuleSpec {
  const pathRow: RowSpec = {
    kind: 'col',
    keys: ['newGroupPath'],
    title: t('文件夹'),
    desc: t('支持 <code>~</code>；留空或找不到时打开欢迎页。'),
    control: () =>
      `<input class="pathfield" data-newgrouppath="1" value="${esc(store.newGroupPath ? pretty(store.newGroupPath, store.home) : '')}"` +
      ` placeholder="/Users/you/Projects" aria-label="${esc(t('自定义路径'))}" autocomplete="off" spellcheck="false">`,
  };
  return {
    id: 'sidebar',
    name: t('侧栏与标签'),
    icon: 'sidebar',
    blurb: t('侧栏里有哪些标签，新建面板区装什么。'),
    keys: ['railStart', 'pinPathStyle', 'pinHideDriftName', 'newGroupMode', 'newGroupPath', 'locCloud', 'locHome', 'locApps', 'locNetwork', 'locVolumes', 'locTrash'],
    groups: [
      {
        title: t('侧栏'),
        rows: [
          {
            kind: 'row',
            keys: ['railStart'],
            title: t('启动时收起侧栏'),
            desc: t('启动时只留一条窄轨；⌘S 随时展开。'),
            control: () => switchButton('railStart', store.railStart, t('启动时收起侧栏')),
          },
          {
            kind: 'row',
            keys: ['pinPathStyle'],
            title: t('固定标签的路径'),
            desc: t('固定标签第二行怎么显示长路径。'),
            control: () =>
              seg('pinPathStyle', store.pinPathStyle, PIN_PATH_STYLES.map((style) => [style, t(PIN_PATH_LABEL[style])])),
          },
          {
            kind: 'row',
            keys: ['pinHideDriftName'],
            title: t('漂走后隐去固定名称'),
            desc: t('固定标签逛到别的目录时只显示当前路径，不再排「固定名称 | 路径」。'),
            control: () => switchButton('pinHideDriftName', store.pinHideDriftName, t('漂走后隐去固定名称')),
          },
        ],
      },
      {
        title: t('新建面板区'),
        desc: t('⌘T 与侧栏末尾的「＋」都按这里装内容；任何页面上都能新建。'),
        rows: [...newGroupRows(), ...(store.newGroupMode === 'path' ? [pathRow] : [])],
      },
      {
        title: t('默认固定标签'),
        desc: t('每个工作区都带这几枚标签；关掉即移除，打开补回一枚关着的。'),
        rows: [
          placeRow('locCloud', 'iCloud 云盘', '未开启时不会出现。'),
          placeRow('locHome', '主目录', '当前用户的 <code>~</code>。'),
          placeRow('locApps', '应用程序', '<code>/Applications</code>。'),
          placeRow('locNetwork', '网络', '已挂载的服务器与共享。'),
          placeRow('locVolumes', '硬盘与卷', '随卷插拔增删，不能取消固定。'),
          placeRow('locTrash', '废纸篓', '也是拖放的落点。'),
        ],
      },
    ],
  };
}

function searchModule(): ModuleSpec {
  return {
    id: 'search',
    name: t('搜索'),
    icon: 'search',
    blurb: t('递归搜索时跳过哪些目录与文件。'),
    keys: ['skipSearchNoise', 'searchIgnore'],
    notes: [t('在被搜索的目录里放一个 <code>.bayignore</code>，只对该目录及其子目录生效，与全局规则叠加。')],
    groups: [
      {
        title: t('过滤规则'),
        rows: [
          {
            kind: 'row',
            keys: ['skipSearchNoise'],
            title: t('搜索时应用过滤规则'),
            desc: t('关掉等于不跳过任何东西，全量递归。'),
            control: () => switchButton('skipSearchNoise', store.skipSearchNoise, t('搜索时应用过滤规则')),
          },
          {
            kind: 'col',
            keys: ['searchIgnore'],
            title: t('全局过滤规则'),
            desc: t('一行一条，语法同 <code>.gitignore</code>；命中目录就跳过，命中文件就不列出。'),
            control: () =>
              `<span class="rulebox">` +
              rulesArea('data-searchignore="1"', store.searchIgnore, t('全局过滤规则')) +
              ruleFoot([
                `<span class="ignorecount${countRules(store.searchIgnore) ? '' : ' warn'}" data-ignorecount>${ignoreCountText(store.searchIgnore)}</span>`,
                `<span class="rulenote">${t('· 不区分大小写 · 只作用于搜索')}</span>`,
                '<span class="sp"></span>',
                `<button class="linkbtn" data-ignore-reset="1">${t('恢复默认')}</button>`,
              ]) +
              '</span>',
          },
        ],
      },
    ],
  };
}

function agentRows(): RowSpec[] {
  const failed = agentProbeError();
  if (failed) {
    // 拿不到本机结果时不能假装「没装」：说清楚是探测没成，给一次重试。
    return [
      {
        kind: 'row',
        title: t('本机探测'),
        desc: `${esc(failed)}<br>${t('装完回来自动重探。')}`,
        control: () => `<button class="linkbtn" data-agentprobe="1">${t('再试一次')}</button>`,
      },
    ];
  }
  return [
    ...AGENT_PRESETS.map((preset) => ({ kind: 'agent' as const, agent: preset, title: preset.name, desc: preset.note })),
    { kind: 'agentcustom', title: t('自定义'), desc: t('填一个 ACP 启动命令，作为新面板的默认值。') },
  ];
}

function envRow(): RowSpec {
  return { kind: 'env', title: t('环境说明'), desc: t('固定不可改；建会话时追加到系统提示词。') };
}

const RESULT_VIEW_OPTIONS: [string, string][] = [
  ['src', '原文'],
  ['trans', '译文'],
  ['cmp', '对照'],
];

function translateModule(): ModuleSpec {
  return {
    id: 'translate',
    name: t('翻译与结果'),
    icon: 'translate',
    blurb: t('翻译发什么、结果面板怎么摆。'),
    keys: [
      'translateEnabled',
      'translateLang',
      'translateQuickLangs',
      'translateRules',
      'compareOpenPlace',
      'resultView',
      'compareLayout',
      'compareSyncScroll',
      'exportView',
      'cacheEnabled',
    ],
    groups: [
      {
        title: t('翻译设置'),
        desc: t('行右键、拖到 Agent 面板、输入框 <code>/translate</code> 都用它。'),
        offKey: 'translateEnabled',
        rows: [
          {
            kind: 'row',
            keys: ['translateEnabled'],
            title: t('启用翻译'),
            desc: t('关掉后这些动作从所有菜单和面板里消失。'),
            control: () => switchButton('translateEnabled', store.translateEnabled, t('启用翻译')),
          },
          {
            kind: 'link',
            keys: ['translateLang'],
            title: t('目标语言'),
            desc: t('「翻译」不带参数时用它。'),
            attrs: 'data-langmenu="1" aria-haspopup="menu"',
            value: () => esc(t(LANG_LABEL[store.translateLang])),
          },
          {
            kind: 'col',
            keys: ['translateQuickLangs'],
            title: t('「翻译为 ▸」的常用语言'),
            desc: t('最多三项；满了再点新的会顶掉最早那个。'),
            control: () => chips(),
          },
          {
            kind: 'col',
            keys: ['translateRules'],
            title: t('翻译规则'),
            desc: t('只写这条能力的交付规矩，跟在环境说明后面交给 agent。'),
            control: () =>
              `<span class="rulebox">` +
              rulesArea(
                `data-translateprompt="1" maxlength="${MAX_PROMPT_CHARS}"`,
                store.translateRules.trim() ? store.translateRules : TRANSLATE_RULES,
                t('翻译规则'),
              ) +
              ruleFoot([
                `<span class="promptstate" data-promptstate>${store.translateRules.trim() ? t('自定义') : t('内置默认')}</span>`,
                `<span class="rulenote">${t('· 空值＝内置那份 · 改完从下一场会话生效')}</span>`,
                '<span class="sp"></span>',
                `<button class="linkbtn" data-promptreset="1"${store.translateRules.trim() ? '' : ' disabled'}>${t('恢复默认')}</button>`,
              ]) +
              '</span>',
          },
          {
            kind: 'col',
            title: t('每轮发出去的用户消息'),
            desc: t('文件给路径，贴文本给原文；规则不进这条消息。'),
            control: () => {
              const preview = t('翻成{lang}：/Users/you/Documents/季度报告.pdf', {
                lang: t(LANG_LABEL[store.translateLang]),
              });
              return `<span class="msgpreview" title="${esc(preview)}">${esc(preview)}</span>`;
            },
          },
        ],
      },
      {
        title: t('结果面板'),
        desc: t('译文、原文与对照都在这块面板里看。'),
        rows: [
          {
            kind: 'row',
            keys: ['compareOpenPlace'],
            title: t('打开的位置'),
            control: () =>
              seg('compareOpenPlace', store.compareOpenPlace, [
                ['group', t('当前面板区右侧')],
                ['ownGroup', t('单独一个面板区')],
              ]),
          },
          {
            kind: 'row',
            keys: ['resultView'],
            title: t('默认视图'),
            desc: t('打开时落在哪一态；之后这块面板记住你切的。'),
            control: () =>
              seg('resultView', store.resultView, RESULT_VIEW_OPTIONS.map(([option, label]) => [option, t(label)])),
          },
          {
            kind: 'row',
            keys: ['compareLayout'],
            title: t('对照排布'),
            desc: t('左右并排还是上下两块；面板太窄时一律上下。'),
            control: () =>
              seg('compareLayout', store.compareLayout, [
                ['cols', t('左右')],
                ['rows', t('上下')],
              ]),
          },
          {
            kind: 'row',
            keys: ['compareSyncScroll'],
            title: t('对照同步滚动'),
            desc: t('上下两块按同一比例滚动，滚到底一起到底。'),
            control: () => switchButton('compareSyncScroll', store.compareSyncScroll, t('对照同步滚动')),
          },
          {
            kind: 'row',
            keys: ['exportView'],
            title: t('导出默认'),
            desc: t('「导出…」导出哪一份。'),
            control: () =>
              seg('exportView', store.exportView, [
                ['trans', t('译文')],
                ['cmp', t('对照')],
              ]),
          },
        ],
      },
      {
        title: t('缓存'),
        desc: t('省掉重复的重跑；只存在内存里，退出 Bay 即清空。'),
        rows: [
          {
            kind: 'row',
            keys: ['cacheEnabled'],
            title: t('复用上次结果'),
            desc: t('本次运行内复用译文；文件改过或换语言就重跑。'),
            control: () => switchButton('cacheEnabled', store.cacheEnabled, t('复用上次结果')),
          },
        ],
      },
    ],
  };
}

function editorModule(): ModuleSpec {
  return {
    id: 'editor',
    name: t('编辑器'),
    icon: 'doc',
    blurb: t('哪些文件双击就进编辑页，打开时落在哪一态。'),
    keys: ['editorMode', 'editorMaximize', 'editorFontSize', 'editorWrap', 'editorFocus', 'editorTypewriter', 'demoFontSize', 'demoBg', 'doubleClickEdit', 'doubleClickPatterns'],
    notes: [
      t('Markdown 才有预览与实时，其他文本只有源码编辑。外部编辑器在「应用与操作」里选，和这里互不影响。') +
        '<details class="extmore"><summary>' +
        t('各类型包含哪些扩展名') +
        '</summary><span class="extlist">' +
        editFamilyAliases() +
        '</span></details>',
    ],
    groups: [
      {
        title: t('内置编辑器'),
        rows: [
          {
            kind: 'row',
            keys: ['editorMode'],
            title: t('打开 Markdown 时的模式'),
            desc: t('新开编辑页的默认形态；之后在面板工具区切换只作用于那一块。'),
            control: () =>
              seg('editorMode', store.editorMode, EDITOR_MODES.map((mode) => [mode, t(EDITOR_MODE_LABEL[mode])])),
          },
          {
            kind: 'row',
            keys: ['editorMaximize'],
            title: t('打开编辑页时撑满面板区'),
            desc: t(
              '打开文本文件进编辑页时，自动把它所在的面板区撑满，同区其它面板先藏起来；面板头点「恢复分栏」或「已隐藏 N 块」随时恢复。',
            ),
            control: () => switchButton('editorMaximize', store.editorMaximize, t('打开编辑页时撑满面板区')),
          },
          {
            kind: 'row',
            keys: ['editorFontSize'],
            title: t('正文字号'),
            desc: t('源码与 Markdown 正文共用一个档位；等宽部分跟着小 1px。'),
            control: () =>
              seg('editorFontSize', String(store.editorFontSize), EDITOR_FONT_SIZES.map((size) => [String(size), String(size)])) +
              `<span class="val num">${store.editorFontSize}px</span>`,
          },
          {
            kind: 'row',
            keys: ['editorWrap'],
            title: t('长行自动折行'),
            desc: t('关掉之后源码按原样横向滚动，适合改配置与代码。'),
            control: () => switchButton('editorWrap', store.editorWrap, t('长行自动折行')),
          },
          {
            kind: 'row',
            keys: ['editorFocus'],
            title: t('专注模式'),
            desc: t('只亮光标所在段落，其余行压暗；按空行分段，长文写作时更清静。'),
            control: () => switchButton('editorFocus', store.editorFocus, t('专注模式')),
          },
          {
            kind: 'row',
            keys: ['editorTypewriter'],
            title: t('打字机模式'),
            desc: t('光标移动后把当前行滚到视口中央；输入法组字与指针拖选时不滚。'),
            control: () => switchButton('editorTypewriter', store.editorTypewriter, t('打字机模式')),
          },
          {
            kind: 'col',
            keys: ['doubleClickEdit'],
            title: t('双击直接编辑'),
            desc: t('选中的类型双击（或 ⌘↓ / ⌘O）直接进编辑页，其余交给系统默认应用。'),
            control: () => editFamilyChips(),
          },
          {
            kind: 'col',
            keys: ['doubleClickPatterns'],
            title: t('再补几条通配'),
            desc: t('一行一条，按文件名匹配；和上面的类型是「或」。'),
            control: () =>
              `<span class="rulebox">` +
              rulesArea(
                'data-editpats="1" placeholder="*.draft&#10;notes-*"',
                store.doubleClickPatterns,
                t('双击直接编辑的通配规则'),
              ) +
              ruleFoot([
                `<span class="editcount" data-editcount>${editCountText(store.doubleClickPatterns)}</span>`,
                `<span class="rulenote">${t('· 不区分大小写 · 只作用于双击 / ⌘↓ / ⌘O')}</span>`,
              ]) +
              '</span>',
          },
        ],
      },
      {
        title: t('演示模式'),
        desc: t('Markdown 面板铺满窗口、放大正文时用；演示中 ⌘+ / ⌘− 也能调，两边共用这个值。'),
        rows: [
          {
            kind: 'row',
            keys: ['demoFontSize'],
            title: t('演示模式字号'),
            desc: t('演示里正文的字号；标题、代码与表格按同一比例缩放。'),
            control: () =>
              seg('demoFontSize', String(store.demoFontSize), DEMO_FONT_SIZES.map((size) => [String(size), String(size)])) +
              `<span class="val num">${store.demoFontSize}px</span>`,
          },
          {
            kind: 'row',
            keys: ['demoBg'],
            title: t('演示背景'),
            desc: t('演示铺满窗口时的纸面颜色；演示浮条里还能临时换，退出即回这一档。'),
            control: () => demoBgPicker(),
          },
        ],
      },
    ],
  };
}

/** 「在访达中显示」的状态：写进系统设置不等于生效，系统读回来才算。 */
const finderBanner = (): string => {
  if (store.replaceFinder && store.folderIsBay) {
    return (
      `<div class="setbanner ok"><span class="tag">${t('已生效')}</span>` +
      `<span>${t('第三方应用的「在访达中显示」现在会打开 Bay，并选中对应文件。')}</span></div>`
    );
  }
  if (store.replaceFinder) {
    return (
      `<div class="setbanner warn"><span class="tag">${t('待重启')}</span>` +
      `<span>${t('已写入系统设置：文件夹默认应用 = Bay。重启系统后才生效，第三方应用也要重启一次。')}</span></div>`
    );
  }
  if (store.folderIsBay) {
    return (
      `<div class="setbanner warn"><span class="tag">${t('待重启')}</span>` +
      `<span>${t('已改回访达。重启系统后，「在访达中显示」才彻底交还给访达。')}</span></div>`
    );
  }
  return (
    `<div class="setbanner ok"><span class="tag">${t('当前')}</span>` +
    `<span>${t('「在访达中显示」由访达处理；改成 Bay 会写进系统设置，重启后生效。')}</span></div>`
  );
};

function appsModule(): ModuleSpec {
  return {
    id: 'apps',
    name: t('应用与操作'),
    icon: 'terminal',
    blurb: t('终端、编辑器、访达与同名文件的处理。'),
    keys: ['terminalApp', 'editorApp', 'conflict'],
    groups: [
      {
        title: t('外部应用'),
        desc: t('窗口工具栏「打开」组用它们打开当前目录。'),
        rows: [
          {
            kind: 'link',
            keys: ['terminalApp'],
            title: t('默认终端'),
            attrs: 'data-appmenu="terminal" aria-haspopup="menu"',
            value: () => appValue('terminal'),
          },
          {
            kind: 'link',
            keys: ['editorApp'],
            pinned: true,
            title: t('默认编辑器'),
            attrs: 'data-appmenu="editor" aria-haspopup="menu"',
            value: () => appValue('editor'),
          },
        ],
      },
      {
        title: t('访达'),
        rows: [
          {
            kind: 'link',
            title: t('「在访达中显示」使用'),
            desc: t('第三方应用里调用「在访达中显示」时，交给访达还是 Bay。'),
            attrs: 'data-findermenu="1" aria-haspopup="menu"',
            value: () => (store.replaceFinder ? 'Bay' : t('访达')),
          },
        ],
        banner: finderBanner,
      },
      {
        title: t('文件操作'),
        rows: [
          {
            kind: 'row',
            keys: ['conflict'],
            title: t('冲突处理'),
            desc: t('复制或移动遇到同名文件时。'),
            control: () =>
              seg('conflict', store.conflict, CONFLICT_POLICIES.map((policy) => [policy, t(CONFLICT_LABEL[policy])])),
          },
        ],
      },
    ],
  };
}

function dataModule(): ModuleSpec {
  const dataPath = appInfo.dataPath ? pretty(appInfo.dataPath, store.home) : t('加载中…');
  return {
    id: 'data',
    name: t('数据与关于'),
    icon: 'info',
    blurb: t('设置存在哪、怎么重置，以及版本与更新。'),
    keys: ['updateAutoDownload', 'autoCleanTrash', 'trashKeepDays'],
    groups: [
      {
        title: t('数据'),
        rows: [
          {
            kind: 'link',
            title: t('数据位置'),
            desc: esc(dataPath),
            mono: true,
            attrs: 'data-reveal-state="1"',
            arrow: false,
            value: () => t('在 Finder 中显示 ›'),
          },
          {
            kind: 'link',
            title: t('重置所有设置'),
            desc: t('清空全部设置，重启后回到默认；工作区、访问记录与磁盘上的文件都不受影响。'),
            attrs: 'data-reset-state="1"',
            arrow: false,
            danger: true,
            value: () => t('重置…'),
          },
        ],
      },
      {
        title: t('废纸篓'),
        desc: t('自动清掉放得太久的东西；只认系统废纸篓 <code>~/.Trash</code>。'),
        offKey: 'autoCleanTrash',
        rows: [
          {
            kind: 'row',
            keys: ['autoCleanTrash'],
            title: t('自动清理'),
            desc: t('每隔一段时间把超过保留天数的条目永久删除，删完废纸篓页会自动重列。'),
            control: () => switchButton('autoCleanTrash', store.autoCleanTrash, t('自动清理')),
          },
          {
            kind: 'row',
            keys: ['trashKeepDays'],
            title: t('保留'),
            desc: t('按条目自己的修改时间算，不是删进来那天。'),
            control: () => keepDaysControl(),
          },
        ],
      },
      {
        title: t('关于'),
        rows: [
          {
            kind: 'row',
            title: t('版本'),
            desc: t('更新来自 GitHub 上的 Release，与 Homebrew 是同一个包。'),
            control: () =>
              `<span class="val num">${esc(appInfo.version)}</span>` +
              `<button class="linkbtn" data-updateact="check">${t('检查更新')}</button>`,
          },
          {
            kind: 'row',
            keys: ['updateAutoDownload'],
            title: t('静默下载更新'),
            desc: t(
              '启动时查一次（每天最多一次），查到就在后台下好，点「安装」不用再等。关掉就每次手动点「检查更新」与「下载 dmg」。',
            ),
            attrs: 'data-update-anchor',
            control: () => switchButton('updateAutoDownload', store.updateAutoDownload, t('静默下载更新')),
          },
          { kind: 'raw', title: '更新状态', html: updateRowHTML },
          {
            kind: 'link',
            title: t('帮助与快捷键'),
            desc: t('全部快捷键、区域划分与分栏规则；在面板里打开，可以一直留着。'),
            attrs: 'data-help="1"',
            arrow: false,
            value: () => '›',
          },
        ],
      },
    ],
  };
}

const MODULE_BUILDERS: (() => ModuleSpec)[] = [
  appearanceModule,
  listModule,
  sidebarModule,
  searchModule,
  translateModule,
  agentModule,
  editorModule,
  appsModule,
  dataModule,
];

function agentModule(): ModuleSpec {
  return {
    id: 'agent',
    name: 'Agent',
    icon: 'spark',
    blurb: t('新开的 Agent 面板默认用哪个 agent；每块面板可以各自换。'),
    keys: ['agentCommand'],
    groups: [
      {
        title: 'Agent',
        desc: t('这里选的是新面板的默认值；每块 Agent 面板在它自己的面板头里换。'),
        rows: agentRows(),
      },
      {
        title: t('环境说明'),
        desc: t('所有能力共用，固定不可改；建会话时追加到系统提示词。'),
        rows: [envRow()],
      },
    ],
  };
}

const NAV_GROUPS: { name: string; ids: ModuleId[] }[] = [
  { name: '显示', ids: ['appearance', 'list'] },
  { name: '行为', ids: ['sidebar', 'search', 'editor'] },
  { name: '能力', ids: ['agent', 'translate'] },
  { name: '系统', ids: ['apps', 'data'] },
];

const buildModules = (): ModuleSpec[] => MODULE_BUILDERS.map((build) => build());

const isModuleId = (value: string): value is ModuleId => NAV_GROUPS.some((group) => group.ids.includes(value as ModuleId));

/* ============================== 渲染 ============================== */

function rowHTML(row: RowSpec, crumb = ''): string {
  if (row.kind === 'raw') return row.html();
  const keys = keysOf(row);
  const changed = keys.some(prefChanged);
  const dot = keys.length ? `<i class="modot"${changed ? '' : ' hidden'}></i>` : '';
  const crumbHTML = crumb ? `<span class="crumb">${esc(crumb)}</span>` : '';
  const title =
    `<span class="rowt">` +
    (row.icon ? `<span class="seticon">${I[row.icon]}</span>` : '') +
    `<b>${esc(row.title)}</b>${dot}</span>`;
  const desc = row.desc ? `<span class="desc${row.mono ? ' mono' : ''}">${row.desc}</span>` : '';
  const label = `<span class="lbl">${crumbHTML}${title}${desc}</span>`;
  const prefs = keys.length ? ` data-prefkeys="${keys.join(',')}"` : '';
  const attrs = row.attrs ? ` ${row.attrs}` : '';
  const dataTitle = ` data-title="${esc(row.title)}"`;

  if (row.kind === 'agent') return agentRowHTML(row.agent, crumb);
  if (row.kind === 'agentcustom') return agentCustomHTML(crumb);
  if (row.kind === 'env') {
    const body = envOpen ? BAY_ENVIRONMENT : BAY_ENVIRONMENT.split('\n').slice(0, 4).join('\n');
    return (
      `<div class="setrow col envrow"${dataTitle}>${crumbHTML}` +
      `<pre class="envnote">${esc(body)}</pre>` +
      ruleFoot([
        `<span class="rulenote">${t('只读')}</span>`,
        '<span class="sp"></span>',
        `<button class="linkbtn" data-envmore="1" aria-expanded="${envOpen}">${t(envOpen ? '收起' : '展开全文')}</button>`,
      ]) +
      '</div>'
    );
  }
  if (row.kind === 'pick') {
    const on = store[row.key] === row.value;
    return (
      `<button class="setrow pick${on ? ' on' : ''}" role="radio" aria-checked="${on}"` +
      ` data-set="${row.key}" data-value="${esc(row.value)}"${prefs}${dataTitle}>` +
      `${label}<span class="mark">${I.check}</span></button>`
    );
  }
  if (row.kind === 'link') {
    return (
      `<button class="setrow linkrow"${attrs}${prefs}${dataTitle}>${label}` +
      `<span class="val${row.danger ? ' danger' : ''}">${row.value()}${row.arrow === false ? '' : I.chevD}</span></button>`
    );
  }
  if (row.kind === 'col') {
    return `<div class="setrow col"${attrs}${prefs}${dataTitle}>${label}<span class="ctlcol">${row.control()}</span></div>`;
  }
  return `<div class="setrow"${attrs}${prefs}${dataTitle}>${label}<span class="ctl">${row.control()}</span></div>`;
}

/** 设置页自己的 Agent 行：名称 / 说明在左，状态与证据在右；不和面板空态的四列表混用。 */
function agentRowHTML(preset: AgentPreset, crumb: string): string {
  const current = store.agentCommand === preset.command;
  const row = agentRowState(preset.command, current, agentLink(), agentProbes());
  const copy = (text: string | undefined, label: string): string =>
    text ? `<button class="linkbtn" data-agentcopy="${esc(text)}">${label}</button>` : '';
  let action = '';
  if (row.err) action = `<button class="linkbtn" data-agentretry="1">${t('重试')}</button>`;
  else if (row.word === '需登录') action = copy(preset.login, t('登录命令'));
  else if (row.locked) action = copy(preset.install, t('安装命令'));
  const detail = row.detail ? esc(row.detail) : '';
  const evidence = action || (detail ? `<span class="ev" title="${detail}">${detail}</span>` : '');
  return (
    `<div class="setagent${current ? ' on' : ''}" data-title="${esc(preset.name)}">` +
    `<span class="lbl">${crumb ? `<span class="crumb">${esc(crumb)}</span>` : ''}` +
    `<span class="rowt"><b>${esc(preset.name)}</b></span><span class="desc">${esc(t(preset.note))}</span></span>` +
    `<span class="ast"><span class="st"><span class="adot ${row.mark}"></span>${esc(t(row.word))}</span>${evidence}</span>` +
    `<button class="switch${current ? ' on' : ''}" role="switch" aria-checked="${current}"` +
    ` aria-label="${esc(t('用 {name}', { name: preset.name }))}" data-agentswitch="${preset.id}"${row.locked ? ' disabled' : ''}></button>` +
    '</div>'
  );
}

function agentCustomHTML(crumb: string): string {
  const custom = store.agentCommand !== '' && !presetByCommand(store.agentCommand);
  const presetOn = presetByCommand(store.agentCommand) !== undefined;
  const word = custom ? '默认' : presetOn ? '未选中' : '未配置';
  return (
    `<div class="setagent custom" data-title="${esc(t('自定义'))}">` +
    `<span class="lbl">${crumb ? `<span class="crumb">${esc(crumb)}</span>` : ''}` +
    `<span class="rowt"><b>${t('自定义')}</b></span><span class="desc">${t('填一个 ACP 启动命令，作为新面板的默认值。')}</span></span>` +
    `<input class="cmdinput" data-agentcmd="1" value="${esc(custom ? store.agentCommand : '')}"` +
    ` placeholder="${esc(t('例如 npx -y qwen-acp'))}" aria-label="${esc(t('自定义启动命令'))}" autocomplete="off" spellcheck="false">` +
    `<span class="ast"><span class="st"><span class="adot ${custom ? 'warn' : 'off'}"></span>${esc(t(word))}</span></span></div>`
  );
}

function pageEditHTML(mod: ModuleSpec): string {
  const count = activeKeys(mod).filter(prefChanged).length;
  return (
    `<span class="pageedit" data-setedit${count ? '' : ' hidden'}><i class="dot"></i>` +
    `<span data-setcount>${t('{n} 项已改动', { n: count })}</span>` +
    `<button class="ghostbtn" data-setreset="${mod.id}">${t('恢复本页')}</button></span>`
  );
}

function groupHTML(group: GroupSpec): string {
  const rows = group.rows.map((row) => rowHTML(row)).join('');
  const head =
    `<div class="grphead"><h3 class="grptitle">${group.title}</h3>` +
    (group.desc ? `<p class="grpdesc">${group.desc}</p>` : '') +
    '</div>';
  const off = group.offKey ? !store[group.offKey] : false;
  return (
    `<section class="setgroup">${head}<div class="setrows${off ? ' off' : ''}"` +
    (group.offKey ? ` data-setoff="${group.offKey}"` : '') +
    `>${rows}</div>${group.banner ? group.banner() : ''}</section>`
  );
}

function moduleHTML(mod: ModuleSpec, index: IndexEntry[]): string {
  const groups = mod.groups
    .map((group) => {
      for (const row of group.rows) {
        if (row.kind !== 'raw') index.push({ module: mod, group, row });
      }
      return groupHTML(group);
    })
    .join('');
  const notes = (mod.notes ?? []).map((note) => `<p class="modnote">${note}</p>`).join('');
  return (
    `<div class="setinner" data-mod="${mod.id}">` +
    `<header class="pagehead"><span class="phtext"><h2>${mod.name}</h2><p>${mod.blurb}</p></span>${pageEditHTML(mod)}</header>` +
    groups +
    notes +
    '</div>'
  );
}

function emptyResultsHTML(): string {
  return (
    '<div class="emptysearch">' +
    I.search +
    `<b>${esc(t('没有找到「{query}」', { query: query.trim() }))}</b><p>${t('换个词试试：')}</p><div class="suggests">` +
    ['强调色', '终端', '过滤', '更新', '字体']
      .map((word) => `<button data-setsuggest="${esc(t(word))}">${t(word)}</button>`)
      .join('') +
    '</div></div>'
  );
}

function resultsHTML(index: IndexEntry[]): string {
  const needle = query.trim().toLowerCase();
  const hits = needle ? index.filter((entry) => rowMatches(entry, needle)) : [];
  const modules = new Set(hits.map((entry) => entry.module.id));
  const head =
    `<header class="pagehead"><span class="phtext"><h2>${t('搜索结果')}</h2>` +
    `<p aria-live="polite">${esc(t('「{query}」· {n} 项 · {m} 个页面', { query: query.trim(), n: hits.length, m: modules.size }))}</p></span>` +
    `<button class="ghostbtn" data-setclear>${t('清除搜索')}</button></header>`;
  if (!hits.length) return `<div class="setinner">${head}${emptyResultsHTML()}</div>`;
  const rows = hits
    .map((entry, i) => {
      const prev = hits[i - 1];
      const sameGroup = prev && prev.module.id === entry.module.id && prev.group === entry.group;
      return rowHTML(entry.row, sameGroup ? '' : `${entry.module.name} › ${entry.group.title}`);
    })
    .join('');
  return `<div class="setinner">${head}<div class="setrows searchrows">${rows}</div></div>`;
}

type Built = { mods: ModuleSpec[]; index: IndexEntry[]; pages: Map<ModuleId, string> };

function build(): Built {
  const mods = buildModules();
  const index: IndexEntry[] = [];
  const pages = new Map<ModuleId, string>();
  for (const mod of mods) pages.set(mod.id, moduleHTML(mod, index));
  return { mods, index, pages };
}

function bodyHTML(built: Built): string {
  if (query.trim()) return resultsHTML(built.index);
  return built.pages.get(moduleId) ?? '';
}

const searchBoxHTML = (kind: 'nav' | 'head'): string =>
  `<span class="${kind === 'nav' ? 'navsearch' : 'headsearch'}">${I.search}` +
  `<input class="settingsq" data-setfilter="1" value="${esc(query)}" placeholder="${esc(t('搜索设置'))}"` +
  ` autocomplete="off" spellcheck="false" aria-label="${esc(t('搜索设置'))}">` +
  `<kbd data-setkbd${query ? ' hidden' : ''}>⌘F</kbd>` +
  `<button class="setclear" data-setclear aria-label="${esc(t('清除搜索'))}"${query ? '' : ' hidden'}>${I.close}</button></span>`;

function navHTML(mods: ModuleSpec[], counts: Map<ModuleId, number>): string {
  const needle = query.trim();
  return NAV_GROUPS.map((group) => {
    const buttons = group.ids
      .map((id) => {
        const mod = mods.find((item) => item.id === id);
        if (!mod) return '';
        const hits = counts.get(id) ?? 0;
        const current = !needle && id === moduleId;
        // 「数据与关于」里有下好待安装的包：带一枚小点，进来才看得到「安装」在哪。
        // 元素常驻、只切 hidden：更新状态变了不必重画整块索引。
        const dot =
          id === 'data'
            ? `<i class="modot navready" data-update-ready-dot${hasReadyUpdate() ? '' : ' hidden'}></i>`
            : '';
        return (
          `<button class="navbtn" data-setmod="${id}" title="${esc(mod.name)}"${current ? ' aria-current="page"' : ''}` +
          `${needle && !hits ? ' data-dim="1"' : ''}>${I[mod.icon]}<span class="nm">${mod.name}</span>` +
          dot +
          (needle && hits ? `<span class="navhits">${hits}</span>` : '') +
          '</button>'
        );
      })
      .join('');
    return `<div class="navcap">${t(group.name)}</div>${buttons}`;
  }).join('');
}

function syncSearchInputs(): void {
  for (const input of document.querySelectorAll<HTMLInputElement>('[data-setfilter]')) {
    if (input.value !== query) input.value = query;
  }
  for (const button of document.querySelectorAll<HTMLElement>('[data-setclear]')) {
    button.hidden = !query;
  }
  for (const kbd of document.querySelectorAll<HTMLElement>('[data-setkbd]')) {
    kbd.hidden = !!query;
  }
}

/** 只换内容与索引列表：搜索框本身留在原地，输入时不会丢焦点。 */
function refresh(resetScroll: boolean): void {
  const body = document.querySelector<HTMLElement>('.setbody');
  const top = body?.scrollTop ?? 0;
  const built = build();
  if (body) {
    body.innerHTML = bodyHTML(built);
    body.scrollTop = resetScroll ? 0 : top;
  }
  const nav = document.querySelector<HTMLElement>('[data-setnavlist]');
  if (nav) nav.innerHTML = navHTML(built.mods, hitCounts(built.index));
  syncSearchInputs();
}

/* ============================== 页面 ============================== */

/** 设置面板：极简头部 + 分组索引（搜索在索引顶部）+ 当前模块内容，没有路径栏与列表。 */
export function settingsPaneHTML(pageId: string): string {
  const focused = ws().focused === pageId;
  const built = build();
  const counts = hitCounts(built.index);
  return `<section class="pane${focused ? ' focused' : ''}" data-pane="${pageId}">
      <div class="sethead">
        <span class="ttl">${I.gear}${t('设置')}</span>
        <span class="sp"></span>
        ${searchBoxHTML('head')}
        ${paneChromeHTML(pageId)}
      </div>
      <div class="setwrap">
        <nav class="setnav" aria-label="${esc(t('设置模块'))}">${searchBoxHTML('nav')}<div class="navscroll" data-setnavlist>${navHTML(built.mods, counts)}</div></nav>
        <div class="setbody">${bodyHTML(built)}</div>
      </div>
    </section>`;
}

/** 换模块：清掉过滤框与滚动位置，内容从顶部开始。 */
export function setSettingsModule(id: string): void {
  if (!isModuleId(id)) return;
  moduleId = id;
  query = '';
  refresh(true);
  // 索引列表被换掉了，把焦点还给刚点的那一项，键盘用户不会掉回 body。
  document.querySelector<HTMLElement>(`[data-setmod="${id}"]`)?.focus();
}

/** 过滤：命中时换成结果页；行控件就地可改，不用先跳过去。 */
export function setSettingsFilter(value: string): void {
  query = value;
  refresh(true);
}

/** ⌘F：聚焦当前可见的那个搜索框（宽面板在索引里，窄面板在页头）。 */
export function focusSettingsSearch(): void {
  const inputs = [...document.querySelectorAll<HTMLInputElement>('[data-setfilter]')];
  const input = inputs.find((item) => item.offsetParent !== null) ?? inputs[0];
  if (!input) return;
  input.focus();
  input.select();
}

/** ↓ / ↵ 从搜索框直接进第一条结果。 */
export function focusFirstSettingsResult(): void {
  document.querySelector<HTMLElement>('.searchrows button, .searchrows input, .searchrows textarea')?.focus();
}

/** 环境说明展开 / 收起；内容在行里，不另存状态。 */
export function toggleSettingsEnv(): void {
  envOpen = !envOpen;
  refresh(false);
  document.querySelector<HTMLElement>('[data-envmore]')?.focus();
}

/* ============================== 改动标记 ============================== */

/** 只同步控件的选中态、总开关的变淡与「已改动」标记，避免整页重绘。 */
export function paintSettingsControls(): void {
  document.querySelectorAll<HTMLElement>('.setbody .seg').forEach((segEl) => {
    const key = segEl.querySelector<HTMLElement>('button')?.dataset.set ?? '';
    const current = String(settingValue(key));
    segEl.querySelectorAll<HTMLElement>('button').forEach((button) => {
      const on = button.dataset.value === current;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    });
  });
  document.querySelectorAll<HTMLElement>('.setbody .swatchrow').forEach((pick) => {
    pick.querySelectorAll<HTMLElement>('.swatch').forEach((button) => {
      const on = (button.dataset.value ?? '') === store.accent;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    });
    const well = pick.querySelector<HTMLInputElement>('.colorwell');
    if (well) {
      well.value = effectiveAccent();
      well.classList.toggle('on', customAccent());
    }
    const hex = pick.querySelector<HTMLElement>('.swatchhex');
    if (hex) hex.textContent = store.accent || t('内置');
  });
  document.querySelectorAll<HTMLInputElement>('.setbody [data-range]').forEach((input) => {
    const key = input.dataset.range as PrefKey;
    const value = Number(settingValue(key));
    if (input.value !== String(value)) input.value = String(value);
    const out = document.querySelector<HTMLElement>(`[data-rangeval="${key}"]`);
    if (out) out.textContent = `${value}%`;
  });
  document.querySelectorAll<HTMLButtonElement>('.setbody .switch').forEach((button) => {
    // Agent 行的开关是「用谁」，由 agent 运行态决定；别在这里按空 key 把它抹掉。
    const key = button.dataset.toggle;
    if (!key) return;
    const on = settingValue(key) === true;
    button.classList.toggle('on', on);
    button.setAttribute('aria-checked', String(on));
  });
  document.querySelectorAll<HTMLElement>('.setbody [data-setoff]').forEach((rows) => {
    const key = rows.dataset.setoff as PrefKey;
    rows.classList.toggle('off', !store[key]);
  });
  paintChanged();
}

function paintChanged(): void {
  const body = document.querySelector<HTMLElement>('.setbody');
  if (!body) return;
  for (const el of body.querySelectorAll<HTMLElement>('[data-prefkeys]')) {
    const keys = (el.dataset.prefkeys ?? '').split(',').filter(Boolean) as PrefKey[];
    const dot = el.querySelector<HTMLElement>('.modot');
    if (dot) dot.hidden = !keys.some(prefChanged);
  }
  const edit = body.querySelector<HTMLElement>('[data-setedit]');
  if (!edit) return;
  const mod = buildModules().find((item) => item.id === moduleId);
  const count = mod ? activeKeys(mod).filter(prefChanged).length : 0;
  edit.hidden = count === 0;
  const label = edit.querySelector<HTMLElement>('[data-setcount]');
  if (label) label.textContent = t('{n} 项已改动', { n: count });
}

/** 恢复当前模块的所有偏好；返回模块名，调用方负责整窗重画与地点标签同步。 */
export function resetSettingsModule(id: string): string | null {
  const mod = buildModules().find((item) => item.id === id);
  if (!mod) return null;
  const beforeHidden = store.showHidden;
  const beforeAlways = store.alwaysShowHidden;
  for (const key of mod.keys) {
    (store as unknown as Record<string, unknown>)[key] = prefDefault(key);
  }
  applyTheme();
  applyAccent();
  applySkin();
  applyAppIcon();
  applyFileIcons();
  applyUiIcons();
  applySizes();
  applyChrome();
  applyLocale();
  hooks.fileIconsChanged();
  hooks.editorSettingsChanged();
  renderSidebar();
  // 显示过滤变了才重列：其它模块恢复默认不该顺手刷一遍所有目录页。
  if (beforeHidden !== store.showHidden || beforeAlways !== store.alwaysShowHidden) reloadListings();
  scheduleSave();
  return mod.name;
}

/* ============================== 值 ============================== */

function settingValue(key: string): string | number | boolean {
  const value = (store as unknown as Record<string, unknown>)[key];
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : '';
}

/** 应用一个设置；返回 true 表示需要整体重绘。 */
export function applySetting(key: string, value: string): boolean {
  let rebuild = false;
  switch (key) {
    // 界面语言：换字典、换原生菜单，整窗重绘由调用方负责。
    case 'locale':
      store.locale = value as LocalePref;
      applyLocale();
      rebuild = true;
      break;
    case 'theme':
      store.theme = value as ThemeMode;
      applyTheme();
      // 明暗换了，跟着主题走的 Catppuccin 风味要重画。
      if (applyFileIcons()) hooks.fileIconsChanged();
      break;
    // 非焦点面板的压暗：只换两个 CSS 变量，拖动时不能重画页面（会把滑块本身换掉）。
    case 'paneDim':
      store.paneDim = clampPaneDim(Number(value));
      applySizes();
      break;
    case 'paneBar':
      if (PANE_BARS.includes(value as PaneBar)) store.paneBar = value as PaneBar;
      applySizes();
      break;
    // 强调色只换三个 CSS 变量，不重画页面（空串＝回到内置海青）。
    case 'accent':
      store.accent = cleanAccent(value);
      applyAccent();
      break;
    // 主题换了，玻璃档位那一行要跟着出现 / 消失，所以整页重绘。
    case 'skin':
      store.skin = value as Skin;
      applySkin();
      rebuild = true;
      break;
    case 'glass':
      store.glass = value as GlassTier;
      applySkin();
      break;
    // 配色换的是缩略图与放大图，整页重绘最省事。
    case 'iconPalette':
      store.iconPalette = value as AppIconPalette;
      applyAppIcon();
      rebuild = true;
      break;
    // 文件图标换了，行里存的图标要重画；换到 Catppuccin 时还多出一行风味，所以整页重绘。
    case 'fileIcons':
      store.fileIcons = value as FileIconTheme;
      applyFileIcons();
      rebuild = true;
      break;
    // 图标表整个换了一套，所有画出去的行、菜单、工具栏都得重画。
    case 'uiIcons':
      store.uiIcons = value as UiIconTheme;
      applyUiIcons();
      rebuild = true;
      break;
    case 'catFlavor':
      store.catFlavor = value as CatFlavor;
      applyFileIcons();
      rebuild = true;
      break;
    case 'showHidden':
      showHiddenFiles(value === 'true');
      break;
    case 'defaultMode':
      store.defaultMode = value as ViewMode;
      break;
    case 'defaultSort':
      store.defaultSort = value as SortKey;
      break;
    // 只影响之后新开的编辑页；已经开着的那块保持自己的形态。
    case 'editorMode':
      if (EDITOR_MODES.includes(value as EditorMode)) store.editorMode = value as EditorMode;
      break;
    // 切到「自定义路径」要露出路径行，整页重绘。
    case 'newGroupMode':
      if (NEW_GROUP_ROWS.some((row) => row.id === value)) store.newGroupMode = value as NewGroupMode;
      rebuild = true;
      break;
    case 'pinPathStyle':
      if (PIN_PATH_STYLES.includes(value as PinPathStyle)) store.pinPathStyle = value as PinPathStyle;
      renderSidebar();
      break;
    case 'railStart':
      store.railStart = value === 'true';
      break;
    case 'conflict':
      store.conflict = value as ConflictPolicy;
      break;
    case 'translateLang':
      if ((TRANSLATE_LANGS as readonly string[]).includes(value)) store.translateLang = value as TranslateLang;
      break;
    case 'compareOpenPlace':
      store.compareOpenPlace = value === 'ownGroup' ? 'ownGroup' : 'group';
      break;
    case 'resultView':
      store.resultView = value === 'src' || value === 'cmp' ? value : 'trans';
      break;
    case 'compareLayout':
      store.compareLayout = value === 'rows' ? 'rows' : 'cols';
      break;
    case 'exportView':
      store.exportView = value === 'cmp' ? 'cmp' : 'trans';
      break;
    case 'listDensity':
      if (LIST_DENSITIES.includes(value as ListDensity)) store.listDensity = value as ListDensity;
      applySizes();
      // 行的绝对定位与 .rows 高度是按旧行高算的，重画一次。
      rebuild = true;
      break;
    case 'listTextSize':
      if (LIST_TEXT_SIZES.includes(value as ListTextSize)) store.listTextSize = value as ListTextSize;
      applySizes();
      // 说明里的「当前 N px」也要跟着变。
      rebuild = true;
      break;
    case 'listFontWeight':
      if (LIST_FONT_WEIGHTS.includes(value as ListFontWeight)) store.listFontWeight = value as ListFontWeight;
      applySizes();
      // 行尾的 400/500/600 也要跟着变。
      rebuild = true;
      break;
    case 'editorFontSize': {
      const size = Number(value);
      if (EDITOR_FONT_SIZES.includes(size)) store.editorFontSize = size;
      applySizes();
      rebuild = true;
      break;
    }
    case 'demoFontSize': {
      const size = Number(value);
      if (DEMO_FONT_SIZES.includes(size)) store.demoFontSize = size;
      applySizes();
      rebuild = true;
      break;
    }
    case 'demoBg':
      if (DEMO_BGS.includes(value as DemoBg)) store.demoBg = value as DemoBg;
      break;
    default:
      return false;
  }
  scheduleSave();
  paintSettingsControls();
  return rebuild;
}

export function toggleSetting(key: string): void {
  if (key === 'showHidden') {
    showHiddenFiles(!store.showHidden);
  } else if (key === 'railStart') {
    store.railStart = !store.railStart;
    scheduleSave();
  } else if (key === 'pinHideDriftName') {
    store.pinHideDriftName = !store.pinHideDriftName;
    renderSidebar();
    scheduleSave();
  } else if (key === 'skipSearchNoise') {
    store.skipSearchNoise = !store.skipSearchNoise;
    scheduleSave();
  } else if (key === 'translateEnabled') {
    store.translateEnabled = !store.translateEnabled;
    scheduleSave();
  } else if (key === 'compareSyncScroll') {
    store.compareSyncScroll = !store.compareSyncScroll;
    scheduleSave();
  } else if (key === 'autoCleanTrash') {
    store.autoCleanTrash = !store.autoCleanTrash;
    scheduleSave();
    // 后端也记一份这份偏好，并在开关打开时立刻按新值跑一次。
    saveTrashPref();
  } else if (key === 'cacheEnabled') {
    store.cacheEnabled = !store.cacheEnabled;
    scheduleSave();
  } else if (key === 'updateAutoDownload') {
    store.updateAutoDownload = !store.updateAutoDownload;
    scheduleSave();
    // 刚打开：已经查到却没下的补下，什么都没查过就立刻查一次——开关要立刻有反应。
    if (store.updateAutoDownload) resumeAutoDownload();
  } else if (key === 'editorWrap') {
    store.editorWrap = !store.editorWrap;
    hooks.editorSettingsChanged();
    scheduleSave();
  } else if (key === 'editorFocus') {
    store.editorFocus = !store.editorFocus;
    scheduleSave();
  } else if (key === 'editorTypewriter') {
    store.editorTypewriter = !store.editorTypewriter;
    scheduleSave();
  } else if (key === 'editorMaximize') {
    store.editorMaximize = !store.editorMaximize;
    scheduleSave();
  } else if (key === 'hideChrome') {
    store.hideChrome = !store.hideChrome;
    applyChrome();
    renderSidebar();
    scheduleSave();
  }
  paintSettingsControls();
}

/** 废纸篓的「保留 N 天」步进器：按一下 ±1 天，夹在 1–365，写回并让后端立刻按新值跑一次。 */
export function stepKeepDays(delta: number): void {
  store.trashKeepDays = clampKeepDays(store.trashKeepDays + delta);
  scheduleSave();
  saveTrashPref();
  paintSettingsControls();
}

/* ============================== 编辑入口 ============================== */

/** 自定义路径提交：只存展开后的绝对路径，输入阶段不查存在性（用的时候再查、查不到落欢迎页）。 */
export function commitNewGroupPath(raw: string): void {
  const path = raw.trim() ? expand(raw.trim(), store.home) : '';
  if (path && !path.startsWith('/')) return;
  store.newGroupPath = path;
  scheduleSave();
  paintChanged();
}

export function editSearchIgnore(value: string): void {
  store.searchIgnore = value.replace(/\r\n?/g, '\n');
  scheduleSave();
  paintRules();
}

/** 「始终显示的隐藏项」：边打边存，停下后重列已显示的目录页。 */
export function editAlwaysShowHidden(value: string): void {
  setAlwaysShowHidden(value);
  paintRules();
}

/** 清空名单：没有例外后，隐藏项回到默认的过滤。 */
export function clearAlwaysShowHidden(): void {
  setAlwaysShowHidden('');
  for (const area of document.querySelectorAll<HTMLTextAreaElement>('[data-alwaysshow]')) {
    area.value = '';
  }
  paintRules();
}

/** 「恢复默认」写回内置那 7 项；不重跑正在进行的搜索。 */
export function resetSearchIgnore(): void {
  store.searchIgnore = DEFAULT_SEARCH_IGNORE;
  for (const area of document.querySelectorAll<HTMLTextAreaElement>('[data-searchignore]')) {
    area.value = DEFAULT_SEARCH_IGNORE;
  }
  scheduleSave();
  paintRules();
}

/** 翻译规则：边打边存；空串＝回落到内置那份。 */
export function editTranslateRules(value: string): void {
  store.translateRules = value.length > MAX_PROMPT_CHARS ? value.slice(0, MAX_PROMPT_CHARS) : value;
  scheduleSave();
  paintRules();
}

/** 「恢复默认」清掉自定义，写回内置那份。 */
export function resetTranslateRules(): void {
  store.translateRules = '';
  for (const area of document.querySelectorAll<HTMLTextAreaElement>('[data-translateprompt]')) {
    area.value = TRANSLATE_RULES;
  }
  scheduleSave();
  paintRules();
}

/** 规则框只换行尾的状态字与计数：整块重画会把正在编辑的光标位置弄丢。 */
function paintRules(): void {
  const ignore = ignoreCountText(store.searchIgnore);
  for (const el of document.querySelectorAll<HTMLElement>('[data-ignorecount]')) {
    el.textContent = ignore;
    el.classList.toggle('warn', countRules(store.searchIgnore) === 0);
  }
  const always = alwaysCountText(store.alwaysShowHidden);
  for (const el of document.querySelectorAll<HTMLElement>('[data-alwayscount]')) {
    el.textContent = always;
  }
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-alwaysclear]')) {
    el.disabled = !store.alwaysShowHidden.trim();
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-editcount]')) {
    el.textContent = editCountText(store.doubleClickPatterns);
  }
  const custom = store.translateRules.trim() !== '';
  for (const el of document.querySelectorAll<HTMLElement>('[data-promptstate]')) {
    el.textContent = custom ? t('自定义') : t('内置默认');
  }
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-promptreset]')) {
    el.disabled = !custom;
  }
  paintChanged();
}

/** 隐藏的列不留在排序键上：按它排的页面回落到名称升序，否则列表按一个看不见的列排着。 */
function fallbackHiddenSort(column: SortKey): void {
  for (const space of store.workspaces) {
    for (const page of space.pages) if (page.sort.key === column) page.sort = { key: 'name', dir: 1 };
  }
}

/** 显示列开关：点一下开 / 关。关掉正在排序的那一列时，那一页回落到名称升序。 */
export function toggleListColumn(id: string): void {
  if (!isListColumn(id)) return;
  store.listColumnHidden = store.listColumnHidden.includes(id)
    ? store.listColumnHidden.filter((item) => item !== id)
    : [...store.listColumnHidden, id];
  if (store.listColumnHidden.includes(id)) fallbackHiddenSort(id);
  scheduleSave();
}

/** 拖动换先后：只认这五个 id、去重、缺的补到末尾——顺序永远是完整的一份。 */
export function reorderListColumns(order: string[]): void {
  const next: ListColumn[] = [];
  for (const id of order) if (isListColumn(id) && !next.includes(id)) next.push(id);
  for (const id of LIST_COLUMNS) if (!next.includes(id)) next.push(id);
  if (next.join('\n') === store.listColumnOrder.join('\n')) return;
  store.listColumnOrder = next;
  scheduleSave();
}

/** 双击直接编辑：点一下类型族，加入 / 取消。 */
export function toggleEditFamily(family: string): void {
  if (!isEditFamily(family)) return;
  const current = store.doubleClickEdit;
  store.doubleClickEdit = current.includes(family) ? current.filter((item) => item !== family) : [...current, family];
  scheduleSave();
}

/** 通配规则：边打边存，只影响下一次双击打开。 */
export function editOpenPatterns(value: string): void {
  store.doubleClickPatterns = value.replace(/\r\n?/g, '\n');
  scheduleSave();
  paintRules();
}

/** 「翻译为 ▸」的常用语言：点一下加入 / 取消；满三项时再加会顶掉最早那个。 */
export function toggleQuickLang(lang: TranslateLang): void {
  const current = store.translateQuickLangs;
  store.translateQuickLangs = current.includes(lang) ? current.filter((item) => item !== lang) : [...current, lang].slice(-3);
  scheduleSave();
}

/** 启动命令：空串就是未配置，动作照常出现、点了给引导。 */
export function setAgentCommand(value: string): void {
  const command = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (command === store.agentCommand) return;
  store.agentCommand = command;
  scheduleSave();
}

/** 数据位置：在 Finder 中显示数据目录（prefs / hosts / notes / agent / drafts 都在这一层下）。 */
export function revealStateFile(): void {
  if (appInfo.dataPath) void ipc.reveal(appInfo.dataPath).catch(() => {});
}

/** 重置：删掉偏好那份并停止本次会话的写回，重启后回到默认设置；布局与访问记录不动。 */
export async function resetAll(): Promise<boolean> {
  try {
    await ipc.resetState();
    freezeSaves();
    return true;
  } catch {
    return false;
  }
}

/** 翻译实际用的规则：没改过就是内置那份。 */
export const effectiveTranslateRules = (): string => store.translateRules.trim() || TRANSLATE_RULES;
