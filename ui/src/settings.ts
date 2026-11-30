import { ACCENT_PRESETS, cleanAccent, isPresetAccent } from './accent';
import { fontWarningText } from './fontpick';
import { esc, expand, pretty } from './format';
import { activeApp } from './apps';
import { agentLink } from './agent';
import {
  AGENT_PRESETS,
  agentProbeError,
  agentProbes,
  agentRowHTML,
  agentRowState,
  presetByCommand,
} from './agentpresets';
import { BAY_ENVIRONMENT } from './prompt';
import { LANG_LABEL, TRANSLATE_LANGS, TRANSLATE_RULES, type TranslateLang } from './translate';
import { EDIT_FAMILIES, EDIT_FAMILY_EXTS, EDIT_FAMILY_LABEL, isEditFamily } from './textfile';
import { I, PLACE_ICON } from './icons';
import { ipc } from './ipc';
import { paneButtonsHTML } from './panehead';
import { renderSidebar } from './sidebar';
import { setInstalledVersion, updateRowHTML } from './update';
import {
  APP_ICON_PALETTES,
  APP_ICON_STYLES,
  CAT_FLAVORS,
  CONFLICT_POLICIES,
  EDITOR_MODES,
  FILE_ICON_LABEL,
  FILE_ICON_THEMES,
  GLASS_TIERS,
  LIST_DENSITIES,
  LIST_TEXT_SIZES,
  MAX_HINTS,
  PIN_PATH_STYLES,
  PLACE_FLAGS,
  SKIN_LABEL,
  SKINS,
  THEME_LABEL,
  THEME_MODES,
  VIEW_MODES,
  SORT_KEYS,
  DEFAULT_SEARCH_IGNORE,
  MAX_PROMPT_CHARS,
  applyAppIcon,
  applyFileIcons,
  applySizes,
  applySkin,
  applyAccent,
  applyChrome,
  applyTheme,
  freezeSaves,
  hooks,
  listFontSize,
  rowHeight,
  scheduleSave,
  showHiddenFiles,
  store,
  ws,
} from './state';
import type { PlaceFlag } from './state';
import type {
  AppIconPalette,
  AppIconStyle,
  AppInfo,
  CatFlavor,
  ConflictPolicy,
  ExternalAppKind,
  EditorMode,
  FileIconTheme,
  GlassTier,
  ListDensity,
  ListTextSize,
  MaxHint,
  NewGroupMode,
  PinPathStyle,
  Skin,
  SortKey,
  ThemeMode,
  ViewMode,
} from './types';

/**
 * 形状 × 配色 = 20 张预览图，文件名 `<形状>-<配色>.svg`，跟 Rust 侧 appicon.rs 的表同构。
 * 用 glob 而不是 20 行 import：加一档配色只需要丢一个文件进来，键是文件名本身。
 */
type IconKey = `${AppIconStyle}-${AppIconPalette}`;
const iconKey = (shape: AppIconStyle, palette: AppIconPalette): IconKey => `${shape}-${palette}`;
const ICON_SRC = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('./assets/appicons/*.svg', { eager: true, query: '?url', import: 'default' }),
  ).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.svg'.length), url]),
) as Record<IconKey, string>;

const GLASS_LABEL: Record<GlassTier, string> = { regular: 'Regular', clear: 'Clear' };
const VIEW_LABEL: Record<ViewMode, string> = { list: '列表', icons: '图标' };
const SORT_LABEL: Record<SortKey, string> = { name: '名称', mtime: '修改日期', size: '大小', kind: '种类' };
const CONFLICT_LABEL: Record<ConflictPolicy, string> = { ask: '每次询问', replace: '直接替换', skip: '直接跳过' };
const PIN_PATH_LABEL: Record<PinPathStyle, string> = { fold: '中间折叠', initial: '逐段首字母', ellipsis: '末尾省略' };
const MAX_HINT_LABEL: Record<MaxHint, string> = { top: '顶部提示条', foot: '底部条', pill: '悬浮药丸' };
const ICON_LABEL: Record<AppIconStyle, string> = { bay: '窗外海', blinds: '百叶窗', leaf: '月桂叶', cove: '括号湾' };
const PALETTE_LABEL: Record<AppIconPalette, string> = { graphite: '石墨', paper: '纸白', peach: '蜜桃', mint: '薄荷', teal: '海玻璃' };
const CAT_FLAVOR_LABEL: Record<CatFlavor, string> = { auto: '跟随主题', latte: 'Latte', frappe: 'Frappé', macchiato: 'Macchiato', mocha: 'Mocha' };
const DENSITY_LABEL: Record<ListDensity, string> = { compact: '紧凑', normal: '标准', comfy: '宽松' };
const TEXT_SIZE_LABEL: Record<ListTextSize, string> = { small: '小', normal: '标准', large: '大' };
const EDITOR_MODE_LABEL: Record<EditorMode, string> = { edit: '编辑', preview: '预览', live: '实时' };

/** 新建面板区装什么：五行单选，顺序即设置里的顺序。 */
const NEW_GROUP_ROWS: { id: NewGroupMode; name: string; desc: string }[] = [
  { id: 'current', name: '从当前路径', desc: '复制焦点面板的目录；焦点不是目录页时打开欢迎页。' },
  { id: 'home', name: '主目录（Home）', desc: '每次新建都从 <code>~</code> 开始。' },
  { id: 'agent', name: 'Agent', desc: '直接装一块 Agent 面板，用来源面板的目录拉起。' },
  { id: 'welcome', name: '欢迎页', desc: '大路径输入框 + 快捷键 + 小贴士，当空白页用。' },
  { id: 'path', name: '自定义路径', desc: '固定打开下面这个目录；为空或用不了时打开欢迎页。' },
];

/** 单选行带 setrow：设置页的过滤与模块命中数都按它计数。 */
const newGroupRows = (): string =>
  NEW_GROUP_ROWS.map(({ id, name, desc }) => {
    const on = store.newGroupMode === id;
    return (
      `<button class="setrow pick${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-set="newGroupMode" data-value="${id}">` +
      `<span class="lbl"><b>${name}</b><span class="desc">${desc}</span></span><span class="mark">${I.check}</span></button>`
    );
  }).join('') +
  (store.newGroupMode === 'path'
    ? `<div class="setrow col"><span class="lbl"><b>目录</b><span class="desc">支持 <code>~</code> 开头。留空或找不到这个目录时，新建面板区打开欢迎页。</span></span>` +
      `<input class="pathfield" data-newgrouppath="1" value="${esc(store.newGroupPath ? pretty(store.newGroupPath, store.home) : '')}" placeholder="/Users/you/Projects" aria-label="自定义路径" autocomplete="off" spellcheck="false"></div>`
    : '');

/** 自定义路径提交：只存展开后的绝对路径，输入阶段不查存在性（用的时候再查、查不到落欢迎页）。 */
export function commitNewGroupPath(raw: string): void {
  const path = raw.trim() ? expand(raw.trim(), store.home) : '';
  if (path && !path.startsWith('/')) return;
  store.newGroupPath = path;
  scheduleSave();
}

let appInfo: AppInfo = { version: '—', statePath: '' };
/** 过滤框里的词：只活在这一次会话里，不进 state.json。 */
let query = '';

export function setAppInfo(info: AppInfo): void {
  appInfo = info;
  setInstalledVersion(info.version);
}

const seg = (key: string, value: string, options: [string, string][]): string =>
  `<span class="seg">${options
    .map(
      ([option, label]) =>
        `<button data-set="${key}" data-value="${option}" aria-pressed="${value === option}" class="${value === option ? 'on' : ''}">${label}</button>`,
    )
    .join('')}</span>`;

/** 一行设置：左边标题＋说明（可带一枚图标），右边控件。 */
const row = (title: string, desc: string, control: string, icon = ''): string =>
  `<div class="setrow"><span class="lbl">` +
  (icon ? `<span class="rowhead">${icon}<b>${title}</b></span>` : `<b>${title}</b>`) +
  (desc ? `<span class="desc">${desc}</span>` : '') +
  `</span>${control}</div>`;

const switchButton = (key: string, on: boolean, label: string, disabled = false): string =>
  `<button class="switch${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(label)}"` +
  ` data-toggle="${key}"${disabled ? ' disabled' : ''}></button>`;

/** 应用图标：当前组合放大摆出来，形状在托盘里挑（缩略图都用当前配色）。 */
const iconPicker = (): string => {
  const now = iconKey(store.icon, store.iconPalette);
  return (
    `<span class="iconpick"><span class="iconnow"><img src="${ICON_SRC[now]}" alt="${ICON_LABEL[store.icon]}"></span>` +
    `<span class="iconopts">${APP_ICON_STYLES.map(
      (shape) =>
        `<button data-set="icon" data-value="${shape}" title="${ICON_LABEL[shape]}" aria-pressed="${store.icon === shape}"` +
        ` class="${store.icon === shape ? 'on' : ''}"><img src="${ICON_SRC[iconKey(shape, store.iconPalette)]}" alt=""></button>`,
    ).join('')}</span></span>`
  );
};

/** 配色：五档底色一排，缩略图都用当前形状——挑的是这个形状在这档底色下的样子。 */
const palettePicker = (): string =>
  `<span class="iconopts" data-palettes="1">${APP_ICON_PALETTES.map(
    (palette) =>
      `<button data-set="iconPalette" data-value="${palette}" title="${PALETTE_LABEL[palette]}" aria-pressed="${store.iconPalette === palette}"` +
      ` class="${store.iconPalette === palette ? 'on' : ''}"><img src="${ICON_SRC[iconKey(store.icon, palette)]}" alt=""></button>`,
  ).join('')}</span>`;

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
    swatch('', '海青（默认）') +
    ACCENT_PRESETS.map((preset) => swatch(preset.hex, preset.label)).join('') +
    `<input type="color" class="colorwell${customAccent() ? ' on' : ''}" data-accentpick="1"` +
    ` value="${effectiveAccent()}" title="自定义强调色" aria-label="自定义强调色">` +
    `<span class="swatchhex">${store.accent || '内置'}</span></span>`
  );
};

/** 字体行：输入框可以手输，右边的箭头点名下拉；没装的族名照原样进 CSS，靠系统栈兜底。 */
const fontRow = (): string => {
  const warn = fontWarningText(store.fontFamily);
  return row(
    '字体',
    '点开用上方的搜索框过滤；检测不到的名字也能用，选中「使用…」即可，没装的会退回系统默认。',
    `<span class="fontfield"><span class="fontbox"><input class="fontinput" value="${esc(store.fontFamily)}"` +
      ` placeholder="系统默认" readonly aria-label="字体" role="combobox" aria-expanded="false"` +
      ` aria-haspopup="listbox" aria-controls="fontpop" autocomplete="off" spellcheck="false">` +
      `<button type="button" class="fontcaret" title="选择字体" aria-label="选择字体">⌄</button></span>` +
      `<span class="fontwarn"${warn ? '' : ' hidden'}>${esc(warn)}</span></span>`,
  );
};

/** 点一行就执行的行（数据位置 / 重置 / 快捷键）：用 button，键盘也能到。 */
const linkRow = (title: string, desc: string, value: string, attrs: string, danger = false): string =>
  `<button class="setrow linkrow" ${attrs}><span class="lbl"><b>${title}</b>${desc ? `<span class="desc">${desc}</span>` : ''}</span>` +
  `<span class="val${danger ? ' danger' : ''}">${value}</span></button>`;

/**
 * 「一行」的两种写法：普通设置行 `.setrow`，Agent 表那种四列行 `.agentrow`。
 * 分组过滤与导航命中数都按它计数——少认一种，那一组就会被当成空组整块藏起来。
 */
const ROW_SEL = '.setrow, .agentrow';

const group = (title: string, rows: string): string =>
  `<div class="setgroup"><h3>${title}</h3><div class="setrows">${rows}</div></div>`;

/** 带说明的分组：说明写在标题那一层，卡片里只有分项；总开关落在说明右侧，关掉时子项变淡。 */
const groupWithDesc = (title: string, desc: string, rows: string, control = '', off = false): string =>
  `<div class="setgroup"><div class="grphead"><span class="lbl"><b>${title}</b><span class="desc">${desc}</span></span>${control}</div>` +
  `<div class="setrows${off ? ' subrows off' : ''}">${rows}</div></div>`;

/** 分项图标与侧栏里的默认标签同源：设置项和它控制的东西长得一样。 */
const PLACE_FLAG_ICON: Record<PlaceFlag, string> = {
  locCloud: PLACE_ICON.cloud,
  locHome: PLACE_ICON.home,
  locApps: PLACE_ICON.apps,
  locNetwork: PLACE_ICON.network,
  locVolumes: I.disk,
  locTrash: PLACE_ICON.trash,
};

const isPlaceFlag = (key: string): key is PlaceFlag => (PLACE_FLAGS as readonly string[]).includes(key);

const placeRow = (key: PlaceFlag, title: string, desc: string): string =>
  row(title, desc, switchButton(key, store[key], title), `<span class="seticon">${PLACE_FLAG_ICON[key]}</span>`);

/** 外部应用：点开菜单选探测到的应用，末尾「选择其他应用…」走系统面板挑任意 .app。 */
const appRow = (kind: ExternalAppKind): string => {
  const app = activeApp(kind, kind === 'terminal' ? store.terminalApp : store.editorApp);
  const title = kind === 'terminal' ? '默认终端' : '默认编辑器';
  return linkRow(title, '', `${esc(app ? app.name : '未检测到，点这里选一个')}${I.chevD}`, `data-appmenu="${kind}" aria-haspopup="menu"`);
};

const ignoreRuleCount = (): number =>
  store.searchIgnore.split('\n').filter((line) => {
    const text = line.trim();
    return text && !text.startsWith('#');
  }).length;

const ignoreCountText = (): string => {
  const n = ignoreRuleCount();
  return n ? `${n} 条规则` : '空规则：搜索不再过滤';
};

function paintIgnoreCount(): void {
  const count = document.querySelector<HTMLElement>('.setbody .ignorecount');
  if (!count) return;
  const n = ignoreRuleCount();
  count.textContent = ignoreCountText();
  count.classList.toggle('warn', n === 0);
}

/** 全局过滤规则：多行文本，边打边存；只影响下一次搜索。 */
const ignoreRow = (): string =>
  `<div class="setrow col"><span class="lbl"><b>全局过滤规则</b><span class="desc">一行一条，语法同 <code>.gitignore</code>：目录名、<code>*.log</code> 这类通配、<code>/</code> 开头锚定到搜索根、<code>!</code> 写例外。命中目录就不进去，命中文件就不出现在结果里。</span></span>` +
  `<span class="ignorebox"><textarea class="ignorerules" data-searchignore="1" spellcheck="false" aria-label="全局过滤规则">${esc(store.searchIgnore)}</textarea>` +
  `<span class="rulefoot"><span class="ignorecount${ignoreRuleCount() ? '' : ' warn'}">${ignoreCountText()}</span>` +
  `<span class="rulenote">· 不区分大小写 · 只作用于搜索</span><span class="sp"></span>` +
  `<button class="linkbtn" data-ignore-reset="1">恢复默认</button></span></span></div>`;

/**
 * 环境说明：所有能力共用，写死在代码里，只展示不给改。
 * 它是 Bay 与 agent 的约定（你在我这儿、手上有哪几个工具、边界在哪），不是个人偏好。
 */
const environmentRow = (): string =>
  `<div class="setrow col"><pre class="envnote">${esc(BAY_ENVIRONMENT)}</pre></div>`;

/** 这一轮翻译实际用的规则：没改过就是内置那份。 */
export const effectiveTranslateRules = (): string => store.translateRules.trim() || TRANSLATE_RULES;

const translateRulesRow = (): string => {
  const custom = store.translateRules.trim() !== '';
  return (
    `<div class="setrow col"><span class="lbl"><b>翻译规则</b><span class="desc">只写这一条能力的交付规矩，跟在「环境说明」后面一起交给 agent。改完从下一场会话生效——点面板头的刷新对话，或重启 Bay。agent 不支持系统提示词时，自动拼在每条翻译消息前面。</span></span>` +
    `<span class="promptbox"><textarea class="promptrules" data-translateprompt="1" spellcheck="false" maxlength="${MAX_PROMPT_CHARS}" aria-label="翻译规则">${esc(store.translateRules.trim() ? store.translateRules : TRANSLATE_RULES)}</textarea>` +
    `<span class="rulefoot"><span class="promptstate">${custom ? '自定义' : '内置默认'}</span>` +
    `<span class="rulenote">· 空值＝内置那份 · 改完从下一场会话生效</span><span class="sp"></span>` +
    `<button class="linkbtn" data-promptreset="1"${custom ? '' : ' disabled'}>恢复默认</button></span></span></div>`
  );
};

/** 这条能力每轮发出去的用户消息长什么样：文件只给路径与语言，规则在系统提示词里。 */
const turnMessageRow = (): string => {
  const sample = `翻成${LANG_LABEL[store.translateLang]}：/Users/you/Documents/季度报告.pdf`;
  return row(
    '每轮发出去的用户消息',
    '文件 → 路径；贴文本 → 原文本身。规则不在这条消息里。',
    `<span class="msgpreview" title="${esc(sample)}">${esc(sample)}</span>`,
  );
};

/**
 * Agent 表：四个内置项各一行 + 自定义一行。
 * 探测自动（进这一页就探一次），开关就是「用它」——打开就连一次，关掉就断开。
 */
function agentTable(): string {
  const failed = agentProbeError();
  if (failed) {
    // 拿不到本机结果时不能假装「没装」：说清楚是探测没成，给一次重试。
    return (
      `<div class="agentrow"><span class="nm">本机探测</span>` +
      `<span class="ev err" title="${esc(failed)}"><span class="t">${esc(failed)}</span>` +
      `<button class="linkbtn" data-agentprobe="1">再试一次</button></span>` +
      `<span class="stcol"><span class="st"><span class="adot bad"></span>没拿到</span></span>` +
      `<span class="switch" aria-hidden="true" disabled></span></div>`
    );
  }
  const current = presetByCommand(store.agentCommand)?.id;
  const link = agentLink();
  return (
    AGENT_PRESETS.map((preset) => agentRowHTML(preset, current === preset.id, link)).join('') +
    agentCustomRow()
  );
}

/** 自定义命令：输入框就是开关——填了它，四个内置项的开关自然都灭。 */
function agentCustomRow(): string {
  const custom = store.agentCommand !== '' && !presetByCommand(store.agentCommand);
  const state = custom ? agentRowState(store.agentCommand, true, agentLink(), agentProbes()) : null;
  const word = state
    ? `<span class="st"><span class="adot ${state.mark}"></span>${esc(state.word)}</span>`
    : '';
  const detail = state?.detail ? ` title="${esc(state.detail)}"` : '';
  return (
    `<div class="agentrow custom${custom ? ' on' : ''}"${detail}>` +
    `<span class="nm">自定义</span>` +
    `<input class="cmdinput" data-agentcmd="1" value="${esc(custom ? store.agentCommand : '')}"` +
    ` placeholder="例如 npx -y qwen-acp" aria-label="自定义启动命令" autocomplete="off" spellcheck="false">` +
    `<span class="stcol">${word}</span></div>`
  );
}

/** 常用语言：最多三个 chip，点一下加入 / 取消；满了再点新的会顶掉最早那个。 */
const quickLangChips = (): string =>
  `<span class="langchips">${TRANSLATE_LANGS.map((lang) => {
    const on = store.translateQuickLangs.includes(lang);
    return `<button class="langchip${on ? ' on' : ''}" data-quicklang="${lang}" aria-pressed="${on}">${LANG_LABEL[lang]}</button>`;
  }).join('')}</span>`;

/** 设置页的模块：导航一项就是一页，顺序即导航顺序；id 同时写进 data-setmod / data-mod。 */
const MODULES = [
  { id: 'appearance', name: '外观', icon: I.sun },
  { id: 'list', name: '文件列表', icon: I.list },
  { id: 'sidebar', name: '侧栏与标签', icon: I.sidebar },
  { id: 'search', name: '搜索', icon: I.search },
  { id: 'agents', name: 'Agents 与能力', icon: I.spark },
  { id: 'editor', name: '编辑器', icon: I.doc },
  { id: 'apps', name: '应用与操作', icon: I.terminal },
  { id: 'data', name: '数据与关于', icon: I.info },
] as const;

type ModuleId = (typeof MODULES)[number]['id'];

const isModuleId = (value: string): value is ModuleId => MODULES.some((mod) => mod.id === value);

/** 当前所在模块：只在这一次会话里记，不进 state.json——打开设置总落在「外观」。 */
let moduleId: ModuleId = 'appearance';

const appearanceGroup = (): string =>
  group(
    '窗口',
    row(
      '隐藏工具栏与状态栏',
      '窗口更清爽、列表更高；侧栏右下角那颗按钮随时收回。',
      switchButton('hideChrome', store.hideChrome, '隐藏工具栏与状态栏'),
    ),
  ) +
  group(
    '结构与材质',
    row('主题', '结构与材质一起换，明暗另选。', seg('skin', store.skin, SKINS.map((sk) => [sk, SKIN_LABEL[sk]]))) +
      (store.skin === 'glass'
        ? row('玻璃档位', 'Clear 会把壁纸颜色透进列表。', seg('glass', store.glass, GLASS_TIERS.map((t) => [t, GLASS_LABEL[t]])))
        : '') +
      row('明暗', '跟随系统时随 macOS 切换。', seg('theme', store.theme, THEME_MODES.map((m) => [m, THEME_LABEL[m]]))) +
      row('强调色', '选中、焦点描边与开关都用它。', accentPicker()),
  ) +
  group(
    '图标',
    row('图标配色', '同一种形状的底色，五档挑一个。', palettePicker()) +
      row('应用图标', '只改 Dock 里运行中的图标。', iconPicker()) +
      row('文件图标', '内置手绘、Material、Catppuccin 三选一。', seg('fileIcons', store.fileIcons, FILE_ICON_THEMES.map((theme) => [theme, FILE_ICON_LABEL[theme]]))) +
      (store.fileIcons === 'catppuccin'
        ? row('Catppuccin 风味', '跟随主题时亮色用 Latte、暗色用 Mocha。', seg('catFlavor', store.catFlavor, CAT_FLAVORS.map((flavor) => [flavor, CAT_FLAVOR_LABEL[flavor]])))
        : ''),
  );

const listGroup = (): string =>
  group(
    '列表',
    row('行间距', '一屏能看几条由它决定。', seg('listDensity', store.listDensity, LIST_DENSITIES.map((d) => [d, DENSITY_LABEL[d]])) + `<span class="val num">${rowHeight()}px</span>`) +
      row('文字大小', '表头比正文小 1px。', seg('listTextSize', store.listTextSize, LIST_TEXT_SIZES.map((s) => [s, TEXT_SIZE_LABEL[s]])) + `<span class="val num">${listFontSize()}px</span>`) +
      fontRow() +
      row('显示隐藏文件', '<kbd>⌘⇧.</kbd>', switchButton('showHidden', store.showHidden, '显示隐藏文件')),
  ) +
  group(
    '新开的目录页',
    row('默认视图', '已有目录页保持自己的视图。', seg('defaultMode', store.defaultMode, VIEW_MODES.map((m) => [m, VIEW_LABEL[m]]))) +
      row('默认排序', '已有目录页保持自己的排序。', seg('defaultSort', store.defaultSort, SORT_KEYS.map((k) => [k, SORT_LABEL[k]]))),
  );

const sidebarGroup = (): string =>
  group(
    '侧栏',
    row('启动时收起侧栏', '<kbd>⌘S</kbd> 仍可随时展开。', switchButton('railStart', store.railStart, '启动时收起侧栏')) +
      row('固定标签的路径', '只影响固定标签的第二行。', seg('pinPathStyle', store.pinPathStyle, PIN_PATH_STYLES.map((style) => [style, PIN_PATH_LABEL[style]]))),
  ) +
  groupWithDesc(
    '新建面板区',
    '侧栏临时区末尾的「新建面板区」与 ⌘T 都按这里的行为执行；任何页面上都能新建。',
    newGroupRows(),
  ) +
  groupWithDesc(
    '默认固定标签',
    '每个工作区都带这几枚标签：关掉即移除，打开即加回一个关着的标签。',
    placeRow('locCloud', 'iCloud 云盘', '未开启时自动不出现。') +
      placeRow('locHome', '主目录', '就是当前用户的 <code>~</code>。') +
      placeRow('locApps', '应用程序', '就是 <code>/Applications</code>。') +
      placeRow('locNetwork', '网络', '已挂载的服务器与共享。') +
      placeRow('locVolumes', '硬盘与卷', '每个已挂载的卷一个标签，随卷插拔增删。') +
      placeRow('locTrash', '废纸篓', '也是拖放的落点。'),
  ) +
  groupWithDesc(
    '面板区',
    '一块面板可以临时撑满它所在的面板区，其它面板先藏起来（不进布局、不丢内容）。',
    row('最大化后的提示', '藏起来的面板只能用这条提示叫回来，所以总得显眼一点。', seg('maxHint', store.maxHint, MAX_HINTS.map((hint) => [hint, MAX_HINT_LABEL[hint]]))),
  );

const searchGroup = (): string =>
  group(
    '过滤规则',
    row('搜索时应用过滤规则', '关掉等于清空规则，递归进全部子目录。', switchButton('skipSearchNoise', store.skipSearchNoise, '搜索时应用过滤规则')) +
      ignoreRow(),
  ) +
  // 只解释、不可操作的事不摆成一行设置：放在卡片外面。
  `<p class="modnote">在被搜索的目录里放一个 <code>.bayignore</code>，只对它及其子目录生效，与全局规则叠加；按目录各自维护，不占一条设置。</p>`;

const agentsGroup = (): string =>
  groupWithDesc(
    'Agent',
    '进这一页探一次本机装了什么。开关＝当前用谁：打开就连一次，关掉就断开。装完回来自动重探。',
    agentTable(),
  ) +
  groupWithDesc(
    '环境说明',
    '所有能力共用，固定不可改：Bay 是什么、给你哪几个工具、边界在哪。跟能力规则一起，建会话时作为系统提示词交给 agent（append，不覆盖它自己的指令）。',
    environmentRow(),
  ) +
  groupWithDesc(
    '翻译',
    '行右键、Agent 面板的落点、输入框里的 <code>/translate</code> 都用它。关掉＝这些动作从所有菜单和面板里消失。',
    row('目标语言', '「翻译」不带参数时用它。', seg('translateLang', store.translateLang, TRANSLATE_LANGS.map((lang): [string, string] => [lang, LANG_LABEL[lang]]))) +
      row('「翻译为 ▸」的常用语言', '最多三项，点选中的取消。', quickLangChips()) +
      translateRulesRow() +
      turnMessageRow(),
    switchButton('translateEnabled', store.translateEnabled, '翻译'),
    !store.translateEnabled,
  ) +
  groupWithDesc(
    '结果面板',
    '译文、原文与对照都在这块面板里看。',
    row('打开的位置', '当前面板区右侧，或单独一个面板区。', seg('compareOpenPlace', store.compareOpenPlace, [['group', '当前面板区右侧'], ['ownGroup', '单独一个面板区']])) +
      row('默认视图', '打开时落在哪个视图：原文、译文，还是上下对照。之后这块面板记住你切的那一个。', seg('resultView', store.resultView, [['src', '原文'], ['trans', '译文'], ['cmp', '对照']])) +
      row('对照同步滚动', '上下两块按相同比例滚动：滚到底一起到底。关掉就各滚各的。', switchButton('compareSyncScroll', store.compareSyncScroll, '对照同步滚动')) +
      row('导出默认', '「导出…」导出哪一份：只要译文，还是原文与译文对照的 markdown。', seg('exportView', store.exportView, [['trans', '译文'], ['cmp', '对照']])),
  ) +
  groupWithDesc(
    '缓存',
    '复用上次结果，别再花钱重跑一遍。',
    row('复用上次结果', '命中就秒出并标「缓存 · 文件未改动」。键是路径 + 大小 + 修改时间 + 语言 + agent，任一变化即失效；只在本次运行内有效，不落盘。', switchButton('cacheEnabled', store.cacheEnabled, '复用上次结果')),
  );

/** 「在访达中显示」的状态：写进系统设置不等于生效，系统读回来才算。 */
const finderBanner = (): string => {
  if (store.replaceFinder && store.folderIsBay) {
    return `<div class="setbanner ok"><span class="tag">已生效</span><span>第三方应用的「在访达中显示」现在会打开 Bay，并选中对应文件。</span></div>`;
  }
  if (store.replaceFinder) {
    return `<div class="setbanner warn"><span class="tag">待重启</span><span>已写入系统设置：文件夹默认应用 = Bay。重启系统后才生效，第三方应用也要重启一次。</span></div>`;
  }
  if (store.folderIsBay) {
    return `<div class="setbanner warn"><span class="tag">待重启</span><span>已改回访达。重启系统后，「在访达中显示」才彻底交还给访达。</span></div>`;
  }
  return `<div class="setbanner ok"><span class="tag">当前</span><span>「在访达中显示」由访达处理。选 Bay 后这一行会写进系统设置，重启后生效。</span></div>`;
};

const finderGroup = (): string =>
  `<div class="setgroup"><h3>访达</h3><div class="setrows">` +
  linkRow(
    '「在访达中显示」使用',
    '选 Bay 后，第三方应用里调用「在访达中显示」时由 Bay 打开所在目录并选中文件。改的是系统默认应用，要重启系统才生效，第三方应用本身也要重启。',
    `${store.replaceFinder ? 'Bay' : '访达'}${I.chevD}`,
    'data-findermenu="1" aria-haspopup="menu"',
  ) +
  `</div>${finderBanner()}</div>`;

/** 「双击直接编辑」的类型族：点一下加入 / 取消；一个都不选＝双击照旧交给系统默认应用。 */
const editFamilyChips = (): string =>
  `<span class="langchips">${EDIT_FAMILIES.map((family) => {
    const on = store.doubleClickEdit.includes(family);
    return `<button class="langchip${on ? ' on' : ''}" data-editfam="${family}" aria-pressed="${on}">${EDIT_FAMILY_LABEL[family]}</button>`;
  }).join('')}</span>`;

const openPatternCount = (): number => store.doubleClickPatterns.split('\n').filter((line) => line.trim()).length;

const openPatternCountText = (): string => (openPatternCount() ? `${openPatternCount()} 条规则` : '没填就只按上面的类型');

function paintOpenPatternCount(): void {
  const count = document.querySelector<HTMLElement>('.setbody .editcount');
  if (count) count.textContent = openPatternCountText();
}

/** 通配规则：一行一条、匹配文件名；与上面的类型族是「或」。 */
const openPatternRow = (): string =>
  `<div class="setrow col"><span class="lbl"><b>再补几条通配</b><span class="desc">一行一条，匹配文件名（不含目录）：<code>*</code> 任意串、<code>?</code> 一个字符，不区分大小写；命中的照样进编辑页。</span></span>` +
  `<span class="ignorebox"><textarea class="ignorerules" data-editpats="1" spellcheck="false" aria-label="双击直接编辑的通配规则" placeholder="*.draft&#10;notes-*">${esc(store.doubleClickPatterns)}</textarea>` +
  `<span class="rulefoot"><span class="editcount">${openPatternCountText()}</span>` +
  `<span class="rulenote">· 与类型是「或」 · 只作用于双击 / ⌘↓ / ⌘O</span></span></span></div>`;

/** 类型族的别名清单：只列前几个，多的写「等」。 */
const editFamilyAliases = (): string =>
  EDIT_FAMILIES.map((family) => {
    const exts = EDIT_FAMILY_EXTS[family];
    const shown = exts
      .slice(0, 6)
      .map((ext) => `<code>${ext}</code>`)
      .join(' / ');
    return `${EDIT_FAMILY_LABEL[family]}＝${shown}${exts.length > 6 ? ' 等' : ''}`;
  }).join('；');

const editorGroup = (): string =>
  group(
    '内置编辑器',
    row(
      '打开 Markdown 时的模式',
      '编辑只给源码、预览只读、实时边看边改。这里定的是默认值：之后在面板工具区里切换，只影响那块面板。',
      seg('editorMode', store.editorMode, EDITOR_MODES.map((mode) => [mode, EDITOR_MODE_LABEL[mode]])),
    ) +
      row(
        '双击直接编辑',
        '双击（或 ⌘↓ / ⌘O）就在右侧编辑页打开；没选中的类型照旧交给系统默认应用。默认一个都不选。',
        editFamilyChips(),
      ) +
      openPatternRow(),
  ) +
  `<p class="modnote">系统默认是<strong>${EDITOR_MODE_LABEL.edit}</strong>：打开就落在源码上，改字不看渲染。外部编辑器（工具栏那枚按钮用的那个）仍在「应用与操作」里选，两者互不影响。<br>类型的别名：${editFamilyAliases()}。</p>`;

const appsGroup = (): string =>
  groupWithDesc('外部应用', '工具栏的按钮用这个应用打开当前目录。', appRow('terminal') + appRow('editor')) +
  finderGroup() +
  group(
    '文件操作',
    row('冲突处理', '复制或移动遇到同名文件时。', seg('conflict', store.conflict, CONFLICT_POLICIES.map((p) => [p, CONFLICT_LABEL[p]]))),
  );

const dataGroup = (): string => {
  const statePath = appInfo.statePath ? pretty(appInfo.statePath, store.home) : '加载中…';
  return group(
    '数据',
    `<button class="setrow linkrow" data-reveal-state="1"><span class="lbl"><b>数据位置</b>` +
      `<span class="desc mono">${esc(statePath)}</span></span>` +
      `<span class="val">在 Finder 中显示 ›</span></button>` +
      linkRow('重置所有设置', '清空全部设置；磁盘上的文件不动。', '重置…', 'data-reset-state="1"', true),
  ) +
  group(
    '关于',
    `<div class="setrow"><span class="lbl"><b>版本</b>` +
      `<span class="desc">检查更新走 GitHub 上的最新 Release，与 Homebrew 指向同一个包。</span></span>` +
      `<span class="val num">${esc(appInfo.version)}</span>` +
      `<button class="linkbtn" data-updateact="check">检查更新</button></div>` +
      `<div class="setrow" data-update-anchor><span class="lbl"><b>静默下载更新</b>` +
      `<span class="desc">检查到新版本就在后台先下好，之后点「安装」不用再等下载。关掉就要每次手动点「下载 dmg」。</span></span>` +
      switchButton('updateAutoDownload', store.updateAutoDownload, '静默下载更新') +
      `</div>` +
      updateRowHTML() +
      linkRow('快捷键与说明', '全部快捷键与分栏规则。', '›', 'data-help="1"'),
  );
};

const MODULE_BODY: Record<ModuleId, () => string> = {
  appearance: appearanceGroup,
  list: listGroup,
  sidebar: sidebarGroup,
  search: searchGroup,
  agents: agentsGroup,
  editor: editorGroup,
  apps: appsGroup,
  data: dataGroup,
};

const moduleSection = (mod: (typeof MODULES)[number]): string =>
  `<section class="mod${mod.id === moduleId ? '' : ' hide'}" data-mod="${mod.id}">` +
  `<header class="modhead"><h2>${mod.name}</h2></header>${MODULE_BODY[mod.id]()}</section>`;

/** 设置面板：极简头部 + 模块导航 + 当前模块的内容，没有路径栏与列表。 */
export function settingsPaneHTML(pageId: string): string {
  const focused = ws().focused === pageId;
  return `<section class="pane${focused ? ' focused' : ''}" data-pane="${pageId}">
      <div class="sethead">
        <span class="ttl">${I.gear}设置</span>
        <div class="searchbox">${I.search}<input class="search" data-setfilter="1" value="${esc(query)}" placeholder="过滤设置" autocomplete="off" spellcheck="false"></div>
        ${paneButtonsHTML(pageId)}
      </div>
      <div class="setwrap">
        <nav class="setnav" aria-label="设置模块">${MODULES.map(
          (mod) =>
            `<button data-setmod="${mod.id}" title="${mod.name}"${mod.id === moduleId ? ' aria-current="page"' : ''}>` +
            `${mod.icon}<span class="nm">${mod.name}</span><span class="navhits"></span></button>`,
        ).join('')}</nav>
        <div class="setbody"><div class="setinner">
          ${MODULES.map(moduleSection).join('')}
          <p class="setempty hide">没有匹配的设置项</p>
        </div></div>
      </div>
    </section>`;
}

/** 换模块：清掉过滤框，内容从顶部开始。 */
export function setSettingsModule(id: string): void {
  if (!isModuleId(id)) return;
  moduleId = id;
  query = '';
  const input = document.querySelector<HTMLInputElement>('.sethead [data-setfilter]');
  if (input) input.value = '';
  applyFilter();
  document.querySelector<HTMLElement>('.setbody')?.scrollTo({ top: 0 });
}

export function editSearchIgnore(value: string): void {
  store.searchIgnore = value.replace(/\r\n?/g, '\n');
  scheduleSave();
  paintIgnoreCount();
}

/** 「恢复默认」写回内置那 7 项；不重跑正在进行的搜索。 */
export function resetSearchIgnore(): void {
  store.searchIgnore = DEFAULT_SEARCH_IGNORE;
  const textarea = document.querySelector<HTMLTextAreaElement>('.setbody .ignorerules');
  if (textarea) textarea.value = DEFAULT_SEARCH_IGNORE;
  scheduleSave();
  paintIgnoreCount();
}

/** 翻译规则：边打边存；空串＝回落到内置那份。 */
export function editTranslateRules(value: string): void {
  store.translateRules = value.length > MAX_PROMPT_CHARS ? value.slice(0, MAX_PROMPT_CHARS) : value;
  scheduleSave();
  paintPromptState();
}

/** 「恢复默认」清掉自定义，写回内置那份。 */
export function resetTranslateRules(): void {
  store.translateRules = '';
  const textarea = document.querySelector<HTMLTextAreaElement>('.setbody .promptrules');
  if (textarea) textarea.value = TRANSLATE_RULES;
  scheduleSave();
  paintPromptState();
}

/** 只换那一行状态字与按钮可用性：整块重画会把正在编辑的光标位置弄丢。 */
function paintPromptState(): void {
  const custom = store.translateRules.trim() !== '';
  const state = document.querySelector<HTMLElement>('.setbody .promptstate');
  const reset = document.querySelector<HTMLButtonElement>('.setbody [data-promptreset]');
  if (state) state.textContent = custom ? '自定义' : '内置默认';
  if (reset) reset.disabled = !custom;
}

/** 过滤：命中行标题与说明；模块名或组头文字命中时整块保留。 */
export function setSettingsFilter(value: string): void {
  query = value;
  applyFilter();
}

function applyFilter(): void {
  const q = query.trim().toLowerCase();
  let any = false;
  document.querySelectorAll<HTMLElement>('.setbody .mod').forEach((section) => {
    const title = section.querySelector('h2')?.textContent ?? '';
    const titleHit = !!q && title.toLowerCase().includes(q);
    let shown = 0;
    section.querySelectorAll<HTMLElement>('.setgroup').forEach((groupEl) => {
      const head = groupEl.querySelector<HTMLElement>('.grphead');
      const headHit = !!q && (head?.textContent ?? '').toLowerCase().includes(q);
      let rows = 0;
      groupEl.querySelectorAll<HTMLElement>(ROW_SEL).forEach((rowEl) => {
        // 只匹配标题与说明：规则文本框里的内容不该让这一行被搜出来。
        const label = rowEl.querySelector<HTMLElement>('.lbl')?.textContent ?? '';
        const hit = !q || titleHit || headHit || label.toLowerCase().includes(q);
        rowEl.classList.toggle('hide', !hit);
        if (hit) rows++;
      });
      groupEl.classList.toggle('hide', rows === 0);
      shown += rows;
    });
    // 卡片外的说明段：不是设置项，自己算命中。
    section.querySelectorAll<HTMLElement>('.modnote').forEach((note) => {
      const hit = titleHit || (!!q && (note.textContent ?? '').toLowerCase().includes(q));
      note.classList.toggle('hide', !hit);
    });
    // 有过滤时按命中开页，没有过滤时只开当前模块。
    section.classList.toggle('hide', q ? shown === 0 : section.dataset.mod !== moduleId);
    if (shown) any = true;
  });
  document.querySelectorAll<HTMLElement>('.setbody .setempty').forEach((empty) => empty.classList.toggle('hide', any || !q));
  paintNav();
}

/** 导航：过滤中没有「当前模块」，改成每个模块的命中数，没命中的变淡。 */
function paintNav(): void {
  const q = query.trim().toLowerCase();
  document.querySelectorAll<HTMLElement>('.setnav [data-setmod]').forEach((button) => {
    const id = button.dataset.setmod ?? '';
    const section = document.querySelector<HTMLElement>(`.setbody .mod[data-mod="${id}"]`);
    const rows = section ? section.querySelectorAll(`${ROW_SEL}:not(.hide)`).length : 0;
    const hits = button.querySelector<HTMLElement>('.navhits');
    if (hits) hits.textContent = q && rows ? String(rows) : '';
    button.classList.toggle('dim', !!q && rows === 0);
    const current = !q && id === moduleId;
    if (current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

/** 只同步控件的选中态，避免整页重绘。 */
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
    if (hex) hex.textContent = store.accent || '内置';
  });
  document.querySelectorAll<HTMLButtonElement>('.setbody .switch').forEach((button) => {
    const key = button.dataset.toggle ?? '';
    const on = settingValue(key) === true;
    button.classList.toggle('on', on);
    button.setAttribute('aria-checked', String(on));
  });
  applyFilter();
}

function settingValue(key: string): string | number | boolean {
  if (isPlaceFlag(key)) return store[key];
  switch (key) {
    case 'theme':
      return store.theme;
    case 'accent':
      return store.accent;
    case 'skin':
      return store.skin;
    case 'glass':
      return store.glass;
    case 'icon':
      return store.icon;
    case 'iconPalette':
      return store.iconPalette;
    case 'fileIcons':
      return store.fileIcons;
    case 'catFlavor':
      return store.catFlavor;
    case 'showHidden':
      return store.showHidden;
    case 'hideChrome':
      return store.hideChrome;
    case 'skipSearchNoise':
      return store.skipSearchNoise;
    case 'defaultMode':
      return store.defaultMode;
    case 'defaultSort':
      return store.defaultSort;
    case 'editorMode':
      return store.editorMode;
    case 'newGroupMode':
      return store.newGroupMode;
    case 'pinPathStyle':
      return store.pinPathStyle;
    case 'railStart':
      return store.railStart;
    case 'conflict':
      return store.conflict;
    case 'translateLang':
      return store.translateLang;
    case 'compareOpenPlace':
      return store.compareOpenPlace;
    case 'maxHint':
      return store.maxHint;
    case 'translateEnabled':
      return store.translateEnabled;
    case 'resultView':
      return store.resultView;
    case 'exportView':
      return store.exportView;
    case 'listDensity':
      return store.listDensity;
    case 'listTextSize':
      return store.listTextSize;
    case 'updateAutoDownload':
      return store.updateAutoDownload;
    default:
      return '';
  }
}

/** 应用一个设置；返回 true 表示需要整体重绘。 */
export function applySetting(key: string, value: string): boolean {
  let rebuild = false;
  switch (key) {
    case 'theme':
      store.theme = value as ThemeMode;
      applyTheme();
      // 明暗换了，跟着主题走的 Catppuccin 风味要重画。
      if (applyFileIcons()) hooks.fileIconsChanged();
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
    case 'icon':
      store.icon = value as AppIconStyle;
      applyAppIcon();
      rebuild = true;
      break;
    // 配色换的是每张缩略图的 src，两行互相引用，整页重绘最省事。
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
    // 提示条只画在撑满着的那个面板区里；设置页独占自己的面板区，看的时候本来就看不到，不重绘。
    case 'maxHint':
      if (MAX_HINTS.includes(value as MaxHint)) store.maxHint = value as MaxHint;
      break;
    case 'resultView':
      store.resultView = value === 'src' || value === 'cmp' ? value : 'trans';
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
  } else if (key === 'skipSearchNoise') {
    store.skipSearchNoise = !store.skipSearchNoise;
    scheduleSave();
  } else if (key === 'translateEnabled') {
    store.translateEnabled = !store.translateEnabled;
    scheduleSave();
  } else if (key === 'compareSyncScroll') {
    store.compareSyncScroll = !store.compareSyncScroll;
    scheduleSave();
  } else if (key === 'cacheEnabled') {
    store.cacheEnabled = !store.cacheEnabled;
    scheduleSave();
  } else if (key === 'updateAutoDownload') {
    store.updateAutoDownload = !store.updateAutoDownload;
    scheduleSave();
  } else if (key === 'hideChrome') {
    store.hideChrome = !store.hideChrome;
    applyChrome();
    renderSidebar();
    scheduleSave();
  }
  paintSettingsControls();
}

/** 「翻译为 ▸」的常用语言：点一下加入 / 取消；满三项时再加会顶掉最早那个。 */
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
  paintOpenPatternCount();
}

export function toggleQuickLang(lang: TranslateLang): void {
  const current = store.translateQuickLangs;
  store.translateQuickLangs = current.includes(lang)
    ? current.filter((item) => item !== lang)
    : [...current, lang].slice(-3);
  scheduleSave();
}

/** 启动命令：空串就是未配置，动作照常出现、点了给引导。 */
export function setAgentCommand(value: string): void {
  const command = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (command === store.agentCommand) return;
  store.agentCommand = command;
  scheduleSave();
}

/** 数据位置：在 Finder 中显示 state.json。 */
export function revealStateFile(): void {
  if (appInfo.statePath) void ipc.reveal(appInfo.statePath).catch(() => {});
}

/** 重置：删掉 state.json 并停止本次会话的写回，重启后回到默认状态。 */
export async function resetAll(): Promise<boolean> {
  try {
    await ipc.resetState();
    freezeSaves();
    return true;
  } catch {
    return false;
  }
}
