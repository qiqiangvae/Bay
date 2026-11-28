import { ACCENT_PRESETS, cleanAccent, isPresetAccent } from './accent';
import { fontWarningText } from './fontpick';
import { esc, pretty } from './format';
import { activeApp } from './apps';
import { agentRuntime } from './agent';
import { agentCommandLabel, agentDisplayName } from './agentpresets';
import { LANG_LABEL, TRANSLATE_LANGS, type TranslateLang } from './translate';
import { I, PLACE_ICON } from './icons';
import { ipc } from './ipc';
import { renderSidebar } from './sidebar';
import {
  APP_ICON_STYLES,
  CAT_FLAVORS,
  CONFLICT_POLICIES,
  FILE_ICON_THEMES,
  GLASS_TIERS,
  LIST_DENSITIES,
  LIST_TEXT_SIZES,
  PIN_PATH_STYLES,
  PLACE_FLAGS,
  SKIN_LABEL,
  SKINS,
  THEME_LABEL,
  THEME_MODES,
  VIEW_MODES,
  SORT_KEYS,
  DEFAULT_SEARCH_IGNORE,
  applyAppIcon,
  applyFileIcons,
  applySizes,
  applySkin,
  applyAccent,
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
  AppIconStyle,
  AppInfo,
  CatFlavor,
  ConflictPolicy,
  ExternalAppKind,
  FileIconTheme,
  GlassTier,
  ListDensity,
  ListTextSize,
  PinPathStyle,
  Skin,
  SortKey,
  ThemeMode,
  ViewMode,
} from './types';
import iconBay from './assets/appicons/bay.svg?url';
import iconBlinds from './assets/appicons/blinds.svg?url';
import iconLeaf from './assets/appicons/leaf.svg?url';
import iconCove from './assets/appicons/cove.svg?url';

const GLASS_LABEL: Record<GlassTier, string> = { regular: 'Regular', clear: 'Clear' };
const VIEW_LABEL: Record<ViewMode, string> = { list: '列表', icons: '图标' };
const SORT_LABEL: Record<SortKey, string> = { name: '名称', mtime: '修改日期', size: '大小', kind: '种类' };
const CONFLICT_LABEL: Record<ConflictPolicy, string> = { ask: '每次询问', replace: '直接替换', skip: '直接跳过' };
const PIN_PATH_LABEL: Record<PinPathStyle, string> = { fold: '中间折叠', initial: '逐段首字母', ellipsis: '末尾省略' };
const ICON_LABEL: Record<AppIconStyle, string> = { bay: '窗里是海', blinds: '百叶窗', leaf: '月桂叶', cove: '括号湾' };
const FILE_ICON_LABEL: Record<FileIconTheme, string> = { bay: 'Bay 内置', material: 'Material', catppuccin: 'Catppuccin' };
const CAT_FLAVOR_LABEL: Record<CatFlavor, string> = { auto: '跟随主题', latte: 'Latte', frappe: 'Frappé', macchiato: 'Macchiato', mocha: 'Mocha' };
const DENSITY_LABEL: Record<ListDensity, string> = { compact: '紧凑', normal: '标准', comfy: '宽松' };
const TEXT_SIZE_LABEL: Record<ListTextSize, string> = { small: '小', normal: '标准', large: '大' };
const ICON_SRC: Record<AppIconStyle, string> = { bay: iconBay, blinds: iconBlinds, leaf: iconLeaf, cove: iconCove };

let appInfo: AppInfo = { version: '—', statePath: '' };
/** 过滤框里的词：只活在这一次会话里，不进 state.json。 */
let query = '';

export function setAppInfo(info: AppInfo): void {
  appInfo = info;
}

const seg = (key: string, value: string, options: [string, string][]): string =>
  `<span class="seg">${options
    .map(
      ([option, label]) =>
        `<button data-set="${key}" data-value="${option}" aria-pressed="${value === option}" class="${value === option ? 'on' : ''}">${label}</button>`,
    )
    .join('')}</span>`;

/** 一行设置：左边标题＋说明（可带一枚图标），右边控件。 */
const row = (title: string, desc: string, control: string, icon = '', sub = false): string =>
  `<div class="setrow${sub ? ' sub' : ''}"><span class="lbl">` +
  (icon ? `<span class="rowhead">${icon}<b>${title}</b></span>` : `<b>${title}</b>`) +
  (desc ? `<span class="desc">${desc}</span>` : '') +
  `</span>${control}</div>`;

const switchButton = (key: string, on: boolean, label: string, disabled = false): string =>
  `<button class="switch${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(label)}"` +
  ` data-toggle="${key}"${disabled ? ' disabled' : ''}></button>`;

/** 应用图标：当前样式放大摆出来，四种样式在托盘里挑。 */
const iconPicker = (): string =>
  `<span class="iconpick"><span class="iconnow"><img src="${ICON_SRC[store.icon]}" alt="${ICON_LABEL[store.icon]}"></span>` +
  `<span class="iconopts">${APP_ICON_STYLES.map(
    (style) =>
      `<button data-set="icon" data-value="${style}" title="${ICON_LABEL[style]}" aria-pressed="${store.icon === style}"` +
      ` class="${store.icon === style ? 'on' : ''}"><img src="${ICON_SRC[style]}" alt=""></button>`,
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

const group = (title: string, rows: string): string =>
  `<div class="setgroup"><h3>${title}</h3><div class="setrows">${rows}</div></div>`;

/** 带说明的分组：说明写在标题那一层，卡片里只有分项。 */
const groupWithDesc = (title: string, desc: string, rows: string): string =>
  `<div class="setgroup"><div class="grphead"><span class="lbl"><b>${title}</b><span class="desc">${desc}</span></span></div>` +
  `<div class="setrows">${rows}</div></div>`;

/** 分项图标与侧栏里的默认标签同源：设置项和它控制的东西长得一样。 */
const PLACE_FLAG_ICON: Record<PlaceFlag, string> = {
  locCloud: PLACE_ICON.cloud,
  locHome: PLACE_ICON.home,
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
  return `<button class="setrow linkrow" data-appmenu="${kind}" aria-haspopup="menu">` +
    `<span class="lbl"><b>${title}</b><span class="desc">工具栏的按钮用这个应用打开当前目录。</span></span>` +
    `<span class="val">${esc(app ? app.name : '未检测到，点这里选一个')}${I.chevD}</span></button>`;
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

/** Agent 状态：未配置 / 未启动 / 可用。连接不是使用前提，用的时候才起进程。 */
function agentStatusText(): string {
  const runtime = agentRuntime();
  if (!store.agentCommand) return '未配置';
  if (!runtime.connected) return '未启动 · 用到时才起';
  return `${agentDisplayName(runtime.name) || 'Agent'} · 可用`;
}

const agentCommandInput = (): string =>
  `<input class="cmdinput" data-agentcmd="1" value="${esc(store.agentCommand)}" placeholder="例如 npx -y qwen-acp"` +
  ` aria-label="启动命令" autocomplete="off" spellcheck="false">`;

/** 常用语言：最多三个 chip，点一下加入 / 取消；满了再点新的会顶掉最早那个。 */
const quickLangChips = (): string =>
  `<span class="langchips">${TRANSLATE_LANGS.map((lang) => {
    const on = store.translateQuickLangs.includes(lang);
    return `<button class="langchip${on ? ' on' : ''}" data-quicklang="${lang}" aria-pressed="${on}">${LANG_LABEL[lang]}</button>`;
  }).join('')}</span>`;

/** 设置面板：极简头部 + 过滤框 + 分组行，没有路径栏与列表。 */
export function settingsPaneHTML(pageId: string): string {
  const focused = ws().focused === pageId;
  const statePath = appInfo.statePath ? pretty(appInfo.statePath, store.home) : '加载中…';
  return `<section class="pane${focused ? ' focused' : ''}" data-pane="${pageId}">
      <div class="sethead">
        <span class="ttl">${I.gear}设置</span>
        <div class="searchbox">${I.search}<input class="search" data-setfilter="1" value="${esc(query)}" placeholder="过滤设置" autocomplete="off" spellcheck="false"></div>
        <button class="setclose" data-closepane="${pageId}" title="关闭标签 ⌘W">×</button>
      </div>
      <div class="setbody"><div class="setinner">
        ${group(
          '外观',
          row('主题', '结构与材质一起换，不影响明暗。', seg('skin', store.skin, SKINS.map((sk) => [sk, SKIN_LABEL[sk]]))) +
            (store.skin === 'glass'
              ? row('玻璃档位', 'Regular 内容更实；Clear 更透，壁纸颜色会透进列表。', seg('glass', store.glass, GLASS_TIERS.map((t) => [t, GLASS_LABEL[t]])))
              : '') +
            row('明暗', '跟随系统时随 macOS 切换。', seg('theme', store.theme, THEME_MODES.map((m) => [m, THEME_LABEL[m]]))) +
            row('强调色', '选中、焦点描边、开关与进度都用它；默认是取自应用图标的海青。', accentPicker()) +
            row('应用图标', '只改 Dock 里的图标。', iconPicker()) +
            row('文件图标', '内置手绘、Material、Catppuccin 三选一。', seg('fileIcons', store.fileIcons, FILE_ICON_THEMES.map((theme) => [theme, FILE_ICON_LABEL[theme]]))) +
            (store.fileIcons === 'catppuccin'
              ? row('Catppuccin 风味', '跟随主题时亮色用 Latte、暗色用 Mocha。', seg('catFlavor', store.catFlavor, CAT_FLAVORS.map((flavor) => [flavor, CAT_FLAVOR_LABEL[flavor]])))
              : ''),
        )}
        ${group(
          '文件列表',
          row('行间距', `当前 <b>${rowHeight()}px</b>。列表每一行的高度，一屏能看几条由它决定。`, seg('listDensity', store.listDensity, LIST_DENSITIES.map((d) => [d, DENSITY_LABEL[d]]))) +
            row('文字大小', `当前 <b>${listFontSize()}px</b>。文件名与各列的字号，表头比正文小 1px。`, seg('listTextSize', store.listTextSize, LIST_TEXT_SIZES.map((s) => [s, TEXT_SIZE_LABEL[s]]))) +
            fontRow(),
        )}
        ${groupWithDesc(
          '默认固定标签',
          '每个工作区都带这几枚固定标签：关掉即从固定区移除（打开着的面板一起关），打开即加回一个关着的标签。',
          placeRow('locCloud', 'iCloud 云盘', '未开启时自动不出现。') +
            placeRow('locHome', '主目录', '就是当前用户的 <code>~</code>。') +
            placeRow('locNetwork', '网络', '已挂载的服务器与共享。') +
            placeRow('locVolumes', '硬盘与卷', '每个已挂载的卷一个标签，随卷插拔增删。') +
            placeRow('locTrash', '废纸篓', '也是拖放的落点。'),
        )}
        ${group(
          'Agent',
          `<button class="setrow linkrow" data-agentmenu="1" aria-haspopup="menu"><span class="lbl"><b>Agent</b>` +
            `<span class="desc">通过 ACP 接入。Bay 不含模型，也不保存 API key；换 agent 只是换这条命令。</span></span>` +
            `<span class="val">${esc(agentCommandLabel(store.agentCommand))}${I.chevD}</span></button>` +
            `<button class="setrow linkrow" data-agentverify="1"><span class="lbl"><b>验证连接</b>` +
            `<span class="desc">不是使用前提：用到时 Bay 自己起进程。点一下＝起子进程做一次握手，验证命令配得对。</span></span>` +
            `<span class="val">${esc(agentStatusText())}</span></button>` +
            row('启动命令', '内置项会写在这里。从 DMG / 访达启动时 PATH 里没有 nvm、homebrew；找不到命令就填绝对路径。', agentCommandInput()),
        )}
        ${groupWithDesc(
          '能力',
          '关掉＝这些动作从所有菜单和面板里消失。',
          row('翻译', '行右键「翻译」、拖进 Agent 面板的「翻译」落点、输入框里的 <code>/translate</code>。关掉＝这些动作从所有菜单和面板里消失。', switchButton('translateEnabled', store.translateEnabled, '翻译')) +
            row('目标语言', '「翻译」不带参数时用它。', seg('translateLang', store.translateLang, TRANSLATE_LANGS.map((lang): [string, string] => [lang, LANG_LABEL[lang]])), '', true) +
            row('「翻译为 ▸」的常用语言', '最多三项，再点第四个会顶掉最早那个。点选中的取消；一个都不选时菜单里不出现这条子菜单。', quickLangChips(), '', true),
        )}
        ${groupWithDesc(
          '结果面板',
          '译文、原文与对照都在这块面板里看。',
          row('完成后自动打开', '只在固定入口发起的请求结束时触发；对话里问一句不弹。已经开着就复用那一块，不抢焦点。', switchButton('autoOpenCompare', store.autoOpenCompare, '完成后自动打开'), '', false) +
            row('打开的位置', '当前面板区右侧，或单独一个面板区。', seg('compareOpenPlace', store.compareOpenPlace, [['group', '当前面板区右侧'], ['ownGroup', '单独一个面板区']]), '', true) +
            row('默认视图', '打开时落在哪个视图：原文、译文，还是上下对照。之后这块面板记住你切的那一个。', seg('resultView', store.resultView, [['src', '原文'], ['trans', '译文'], ['cmp', '对照']]), '', true) +
            row('对照同步滚动', '上下两块按相同比例滚动：滚到底一起到底。关掉就各滚各的。', switchButton('compareSyncScroll', store.compareSyncScroll, '对照同步滚动'), '', true) +
            row('导出默认', '「导出…」导出哪一份：只要译文，还是原文与译文对照的 markdown。', seg('exportView', store.exportView, [['trans', '译文'], ['cmp', '对照']]), '', true),
        )}
        ${groupWithDesc(
          '缓存',
          '复用上次结果，别再花钱重跑一遍。',
          row('复用上次结果', '命中就秒出并标「缓存 · 文件未改动」。键是路径 + 大小 + 修改时间 + 语言 + agent，任一变化即失效；只在本次运行内有效，不落盘。', switchButton('cacheEnabled', store.cacheEnabled, '复用上次结果')),
        )}
        ${group(
          '浏览',
          row('显示隐藏文件', '<kbd>⌘⇧.</kbd>', switchButton('showHidden', store.showHidden, '显示隐藏文件')) +
            row('新目录页默认视图', '新开的目录页用这个视图。', seg('defaultMode', store.defaultMode, VIEW_MODES.map((m) => [m, VIEW_LABEL[m]]))) +
            row('新目录页默认排序', '已有目录页保持自己的排序。', seg('defaultSort', store.defaultSort, SORT_KEYS.map((k) => [k, SORT_LABEL[k]]))) +
            row('启动时收起侧栏', '<kbd>⌘\\</kbd>', switchButton('railStart', store.railStart, '启动时收起侧栏')) +
            row('固定标签的路径', '只影响固定标签的第二行（实际路径）。', seg('pinPathStyle', store.pinPathStyle, PIN_PATH_STYLES.map((style) => [style, PIN_PATH_LABEL[style]]))),
        )}
        ${group(
          '外部应用',
          appRow('terminal') + appRow('editor'),
        )}
        ${group(
          '搜索',
          row(
            '搜索时应用过滤规则',
            '关掉后递归进全部子目录，与清空规则等价；只想这一次不过滤，用结果底部的「显示这些目录」。',
            switchButton('skipSearchNoise', store.skipSearchNoise, '搜索时应用过滤规则'),
          ) +
            ignoreRow() +
            row(
              '目录自己的 .bayignore',
              '在被搜索的目录里放一个 <code>.bayignore</code>，只对它及其子目录生效，与全局规则叠加；全局规则先剪，<code>!</code> 救不回来。',
              '',
            ),
        )}
        ${group(
          '文件操作',
          row('冲突处理', '复制或移动遇到同名文件时。', seg('conflict', store.conflict, CONFLICT_POLICIES.map((p) => [p, CONFLICT_LABEL[p]]))),
        )}
        ${group(
          '数据与关于',
          `<button class="setrow linkrow" data-reveal-state="1"><span class="lbl"><b>数据位置</b><span class="desc mono">${esc(statePath)}</span></span>` +
            `<span class="val">在 Finder 中显示 ›</span></button>` +
            `<div class="setrow"><span class="lbl"><b>版本</b></span><span class="val">${esc(appInfo.version)}</span></div>` +
            linkRow('重置所有设置', '清空全部设置；磁盘上的文件不动。', '重置…', 'data-reset-state="1"', true),
        )}
        ${group('帮助', linkRow('快捷键与说明', '全部快捷键与分栏规则。', '›', 'data-help="1"'))}
        <p class="setempty hide">没有匹配的设置项</p>
      </div></div>
    </section>`;
}

/** 规则文本框输入：边打边存，只对下一次搜索生效。 */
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

/** 过滤：命中行标题与说明；组头文字命中时整组保留。 */
export function setSettingsFilter(value: string): void {
  query = value;
  applyFilter();
}

function applyFilter(): void {
  const q = query.trim().toLowerCase();
  let any = false;
  document.querySelectorAll<HTMLElement>('.setbody .setgroup').forEach((groupEl) => {
    const head = groupEl.querySelector<HTMLElement>('.grphead');
    const headHit = !!head && head.textContent!.toLowerCase().includes(q);
    let shown = 0;
    groupEl.querySelectorAll<HTMLElement>('.setrow').forEach((rowEl) => {
      // 只匹配标题与说明：规则文本框里的内容不该让这一行被搜出来。
      const label = rowEl.querySelector<HTMLElement>('.lbl')?.textContent ?? '';
      const hit = !q || headHit || label.toLowerCase().includes(q);
      rowEl.classList.toggle('hide', !hit);
      if (hit) shown++;
    });
    groupEl.classList.toggle('hide', shown === 0);
    if (shown) any = true;
  });
  document.querySelector('.setbody .setempty')?.classList.toggle('hide', any || !q);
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
  document.querySelectorAll<HTMLElement>('.setbody .iconpick').forEach((pick) => {
    const now = pick.querySelector<HTMLImageElement>('.iconnow img');
    if (now) now.src = ICON_SRC[store.icon];
    pick.querySelectorAll<HTMLElement>('.iconopts button').forEach((button) => {
      const on = button.dataset.value === store.icon;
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
    case 'fileIcons':
      return store.fileIcons;
    case 'catFlavor':
      return store.catFlavor;
    case 'showHidden':
      return store.showHidden;
    case 'skipSearchNoise':
      return store.skipSearchNoise;
    case 'defaultMode':
      return store.defaultMode;
    case 'defaultSort':
      return store.defaultSort;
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
    case 'translateEnabled':
      return store.translateEnabled;
    case 'autoOpenCompare':
      return store.autoOpenCompare;
    case 'resultView':
      return store.resultView;
    case 'exportView':
      return store.exportView;
    case 'listDensity':
      return store.listDensity;
    case 'listTextSize':
      return store.listTextSize;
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
  } else if (key === 'autoOpenCompare') {
    store.autoOpenCompare = !store.autoOpenCompare;
    scheduleSave();
  } else if (key === 'compareSyncScroll') {
    store.compareSyncScroll = !store.compareSyncScroll;
    scheduleSave();
  } else if (key === 'cacheEnabled') {
    store.cacheEnabled = !store.cacheEnabled;
    scheduleSave();
  }
  paintSettingsControls();
}

/** 「翻译为 ▸」的常用语言：点一下加入 / 取消；满三项时再加会顶掉最早那个。 */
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
