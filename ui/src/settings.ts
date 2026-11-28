import { esc, pretty } from './format';
import { I, PLACE_ICON } from './icons';
import { ipc } from './ipc';
import { renderSidebar } from './sidebar';
import {
  APP_ICON_STYLES,
  CAT_FLAVORS,
  CONFLICT_POLICIES,
  FILE_ICON_THEMES,
  GLASS_TIERS,
  PIN_PATH_STYLES,
  SKINS,
  THEME_MODES,
  VIEW_MODES,
  SORT_KEYS,
  applyAppIcon,
  applyFileIcons,
  applySkin,
  applyTheme,
  freezeSaves,
  scheduleSave,
  showHiddenFiles,
  store,
  ws,
} from './state';
import type {
  AppIconStyle,
  AppInfo,
  CatFlavor,
  ConflictPolicy,
  FileIconTheme,
  GlassTier,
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

const THEME_LABEL: Record<ThemeMode, string> = { system: '跟随系统', light: '亮色', dark: '暗色' };
const SKIN_LABEL: Record<Skin, string> = { native: '原生', glass: '液态玻璃', islands: 'Islands' };
const GLASS_LABEL: Record<GlassTier, string> = { regular: 'Regular', clear: 'Clear' };
const VIEW_LABEL: Record<ViewMode, string> = { list: '列表', icons: '图标' };
const SORT_LABEL: Record<SortKey, string> = { name: '名称', mtime: '修改日期', size: '大小', kind: '种类' };
const CONFLICT_LABEL: Record<ConflictPolicy, string> = { ask: '每次询问', replace: '直接替换', skip: '直接跳过' };
const PIN_PATH_LABEL: Record<PinPathStyle, string> = { fold: '中间折叠', initial: '逐段首字母', ellipsis: '末尾省略' };
const ICON_LABEL: Record<AppIconStyle, string> = { bay: '窗里是海', blinds: '百叶窗', leaf: '月桂叶', cove: '括号湾' };
const FILE_ICON_LABEL: Record<FileIconTheme, string> = { bay: 'Bay 内置', material: 'Material', catppuccin: 'Catppuccin' };
const CAT_FLAVOR_LABEL: Record<CatFlavor, string> = { auto: '跟随主题', latte: 'Latte', frappe: 'Frappé', macchiato: 'Macchiato', mocha: 'Mocha' };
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
const row = (title: string, desc: string, control: string, icon = ''): string =>
  `<div class="setrow"><span class="lbl">` +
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

/** 点一行就执行的行（数据位置 / 重置 / 快捷键）：用 button，键盘也能到。 */
const linkRow = (title: string, desc: string, value: string, attrs: string, danger = false): string =>
  `<button class="setrow linkrow" ${attrs}><span class="lbl"><b>${title}</b>${desc ? `<span class="desc">${desc}</span>` : ''}</span>` +
  `<span class="val${danger ? ' danger' : ''}">${value}</span></button>`;

const group = (title: string, rows: string): string =>
  `<div class="setgroup"><h3>${title}</h3><div class="setrows">${rows}</div></div>`;

/** 带总开关的分组：总开关占标题那一行，分项在下面的卡片里。 */
const groupWithMaster = (title: string, desc: string, control: string, rows: string): string =>
  `<div class="setgroup"><div class="grphead"><span class="lbl"><b>${title}</b><span class="desc">${desc}</span></span>${control}</div>` +
  `<div class="setrows subrows${store.showLocations ? '' : ' off'}">${rows}</div></div>`;

/** 「位置」区的开关：总开关 + 分项，键名与 state.json 字段一致。 */
const LOCATION_KEYS = ['showLocations', 'locCloud', 'locHome', 'locNetwork', 'locVolumes', 'locTrash'] as const;
type LocationKey = (typeof LOCATION_KEYS)[number];
const isLocationKey = (key: string): key is LocationKey => (LOCATION_KEYS as readonly string[]).includes(key);

/** 分项图标与侧栏「位置」同源：设置项和它控制的东西长得一样。 */
const LOCATION_ICON: Record<Exclude<LocationKey, 'showLocations'>, string> = {
  locCloud: PLACE_ICON.cloud,
  locHome: PLACE_ICON.home,
  locNetwork: PLACE_ICON.network,
  locVolumes: I.disk,
  locTrash: PLACE_ICON.trash,
};

/** 分项行：总开关关掉时开关置灰，但各自状态保留。 */
const placeRow = (key: Exclude<LocationKey, 'showLocations'>, title: string, desc: string): string =>
  row(title, desc, switchButton(key, store[key], title, !store.showLocations), `<span class="seticon">${LOCATION_ICON[key]}</span>`);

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
            row('应用图标', '只改 Dock 里的图标。', iconPicker()) +
            row('文件图标', '内置手绘、Material、Catppuccin 三选一。', seg('fileIcons', store.fileIcons, FILE_ICON_THEMES.map((theme) => [theme, FILE_ICON_LABEL[theme]]))) +
            (store.fileIcons === 'catppuccin'
              ? row('Catppuccin 风味', '跟随主题时亮色用 Latte、暗色用 Mocha。', seg('catFlavor', store.catFlavor, CAT_FLAVORS.map((flavor) => [flavor, CAT_FLAVOR_LABEL[flavor]])))
              : ''),
        )}
        ${groupWithMaster(
          '位置',
          '关掉后侧栏不显示这一组；分项各自保留。',
          switchButton('showLocations', store.showLocations, '位置'),
          placeRow('locCloud', 'iCloud 云盘', '未开启时自动不出现。') +
            placeRow('locHome', '主目录', '就是当前用户的 <code>~</code>。') +
            placeRow('locNetwork', '网络', '已挂载的服务器与共享。') +
            placeRow('locVolumes', '硬盘与卷', '行尾显示可用空间。') +
            placeRow('locTrash', '废纸篓', '固定排在最后。'),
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
          '搜索',
          row(
            '跳过依赖与构建目录',
            '搜索时跳过 <code>node_modules</code>、<code>.git</code>、<code>target</code> 等；结果底部可以只看这一次。',
            switchButton('skipSearchNoise', store.skipSearchNoise, '跳过依赖与构建目录'),
          ) +
            row(
              '自定义忽略规则',
              '在被搜索的目录里放一个 <code>.bayignore</code>，语法同 <code>.gitignore</code>，只对该目录及其子目录生效。',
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
      const hit = !q || headHit || rowEl.textContent!.toLowerCase().includes(q);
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
  document.querySelectorAll<HTMLButtonElement>('.setbody .switch').forEach((button) => {
    const key = button.dataset.toggle ?? '';
    const on = settingValue(key) === true;
    button.classList.toggle('on', on);
    button.setAttribute('aria-checked', String(on));
    // 总开关关掉时，下面几项置灰但保留各自状态。
    if (isLocationKey(key) && key !== 'showLocations') button.disabled = !store.showLocations;
  });
  document.querySelectorAll<HTMLElement>('.setbody .subrows').forEach((rows) => rows.classList.toggle('off', !store.showLocations));
  applyFilter();
}

function settingValue(key: string): string | number | boolean {
  if (isLocationKey(key)) return store[key];
  switch (key) {
    case 'theme':
      return store.theme;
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
  } else if (isLocationKey(key)) {
    store[key] = !store[key];
    scheduleSave();
    renderSidebar();
  } else if (key === 'railStart') {
    store.railStart = !store.railStart;
    scheduleSave();
  } else if (key === 'skipSearchNoise') {
    store.skipSearchNoise = !store.skipSearchNoise;
    scheduleSave();
  }
  paintSettingsControls();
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
