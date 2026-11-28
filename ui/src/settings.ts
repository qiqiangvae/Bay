import { esc, pretty } from './format';
import { I } from './icons';
import { ipc } from './ipc';
import { renderSidebar } from './sidebar';
import {
  APP_ICON_STYLES,
  CONFLICT_POLICIES,
  PIN_PATH_STYLES,
  THEME_MODES,
  VIEW_MODES,
  SORT_KEYS,
  applyAppIcon,
  applyTheme,
  freezeSaves,
  scheduleSave,
  showHiddenFiles,
  store,
  ws,
} from './state';
import type { AppIconStyle, AppInfo, ConflictPolicy, PinPathStyle, SortKey, ThemeMode, ViewMode } from './types';
import iconBay from './assets/appicons/bay.svg?url';
import iconBlinds from './assets/appicons/blinds.svg?url';
import iconLeaf from './assets/appicons/leaf.svg?url';
import iconCove from './assets/appicons/cove.svg?url';

const THEME_LABEL: Record<ThemeMode, string> = { system: '跟随系统', light: '亮色', dark: '暗色' };
const VIEW_LABEL: Record<ViewMode, string> = { list: '列表', icons: '图标' };
const SORT_LABEL: Record<SortKey, string> = { name: '名称', mtime: '修改日期', size: '大小', kind: '种类' };
const CONFLICT_LABEL: Record<ConflictPolicy, string> = { ask: '每次询问', replace: '直接替换', skip: '直接跳过' };
const PIN_PATH_LABEL: Record<PinPathStyle, string> = { fold: '中间折叠', initial: '逐段首字母', ellipsis: '末尾省略' };
const ICON_LABEL: Record<AppIconStyle, string> = { bay: '窗里是海', blinds: '百叶窗', leaf: '月桂叶', cove: '括号湾' };
const ICON_SRC: Record<AppIconStyle, string> = { bay: iconBay, blinds: iconBlinds, leaf: iconLeaf, cove: iconCove };

let appInfo: AppInfo = { version: '—', statePath: '' };

export function setAppInfo(info: AppInfo): void {
  appInfo = info;
}

const seg = (key: string, value: string, options: [string, string][]): string =>
  `<span class="seg">${options
    .map(([option, label]) => `<button data-set="${key}" data-value="${option}" class="${value === option ? 'on' : ''}">${label}</button>`)
    .join('')}</span>`;

const row = (title: string, desc: string, control: string): string =>
  `<div class="setrow"><span class="lbl"><b>${title}</b><span class="desc">${desc}</span></span>${control}</div>`;

const switchButton = (key: string, on: boolean, disabled = false): string =>
  `<button class="switch${on ? ' on' : ''}" data-toggle="${key}"${disabled ? ' disabled' : ''} title="切换"></button>`;

const iconPicker = (): string =>
  `<span class="iconpick">${APP_ICON_STYLES.map(
    (style) =>
      `<button data-set="icon" data-value="${style}" title="${ICON_LABEL[style]}" class="${store.icon === style ? 'on' : ''}">` +
      `<img src="${ICON_SRC[style]}" alt=""></button>`,
  ).join('')}</span>`;

const linkRow = (title: string, desc: string, value: string, attrs: string, danger = false): string =>
  `<div class="setrow linkrow" ${attrs}><span class="lbl"><b>${title}</b><span class="desc">${desc}</span></span>` +
  `<span class="val${danger ? ' danger' : ''}">${value}</span></div>`;

const group = (title: string, rows: string): string =>
  `<div class="setgroup"><h3>${title}</h3><div class="setrows">${rows}</div></div>`;

/** 带总开关的分组：总开关占标题那一行，分项退到缩进的下级卡片，脚注另起一行。 */
const groupWithMaster = (title: string, desc: string, control: string, rows: string, note: string): string =>
  `<div class="setgroup"><div class="grphead"><span class="lbl"><b>${title}</b><span class="desc">${desc}</span></span>${control}</div>` +
  `<div class="setrows subrows${store.showLocations ? '' : ' off'}">${rows}</div><p class="grpnote">${note}</p></div>`;

/** 「位置」区的开关：总开关 + 分项，键名与 state.json 字段一致。 */
const LOCATION_KEYS = ['showLocations', 'locCloud', 'locHome', 'locNetwork', 'locVolumes', 'locTrash'] as const;
type LocationKey = (typeof LOCATION_KEYS)[number];
const isLocationKey = (key: string): key is LocationKey => (LOCATION_KEYS as readonly string[]).includes(key);

/** 分项开关：总开关关掉时置灰，但各自状态保留。 */
const placeSwitch = (key: LocationKey): string => switchButton(key, store[key], !store.showLocations);

/** 设置面板：极简头部 + 分组行，没有路径栏与列表。 */
export function settingsPaneHTML(pageId: string): string {
  const focused = ws().focused === pageId;
  const statePath = appInfo.statePath ? pretty(appInfo.statePath, store.home) : '加载中…';
  return `<section class="pane${focused ? ' focused' : ''}" data-pane="${pageId}">
      <div class="sethead">
        <span class="ttl">${I.gear}设置</span>
        <button class="setclose" data-closepane="${pageId}" title="关闭标签 ⌘W">×</button>
      </div>
      <div class="setbody"><div class="setinner">
        ${group(
          '外观',
          row('主题', '覆盖系统外观；跟随系统时随 macOS 亮暗自动切换。', seg('theme', store.theme, THEME_MODES.map((m) => [m, THEME_LABEL[m]]))) +
            row('应用图标', '默认「窗里是海」。只改运行中的 Dock；Finder 与「关于」面板显示的是安装包自带的图标，改它要重签应用。', iconPicker()),
        )}
        ${groupWithMaster(
          '位置',
          '关掉后侧栏整块「位置」不出现；下面的分项保持各自状态，重新打开即恢复。',
          switchButton('showLocations', store.showLocations),
          row('iCloud 云盘', '显示云盘；没开启 iCloud 云盘时这一项自动不出现。', placeSwitch('locCloud')) +
            row('主目录', '直接打开当前用户的主目录。', placeSwitch('locHome')) +
            row('网络', '打开 <code>/Network</code>：已挂载的服务器与共享。', placeSwitch('locNetwork')) +
            row('硬盘与卷', '启动盘与全部已挂载卷，行尾显示可用空间。', placeSwitch('locVolumes')) +
            row('废纸篓', '打开 <code>~/.Trash</code>，固定排在最后。', placeSwitch('locTrash')),
          '隔空投送不做：Finder 里它是 AirDrop 窗口而不是目录，Bay 只浏览文件系统，没有可打开的位置。',
        )}
        ${group(
          '浏览',
          row('显示隐藏文件', '点开头的文件与系统隐藏项，立即重列当前面板区的目录面板。⌘⇧.', switchButton('showHidden', store.showHidden)) +
            row('新目录页默认视图', '在右侧分栏中打开一个目录时采用这个视图。', seg('defaultMode', store.defaultMode, VIEW_MODES.map((m) => [m, VIEW_LABEL[m]]))) +
            row('新目录页默认排序', '只作用于新开的目录页；已有目录页保持自己的排序。', seg('defaultSort', store.defaultSort, SORT_KEYS.map((k) => [k, SORT_LABEL[k]]))) +
            row('启动时收起侧栏', '下次启动直接收缩成 92px 窄轨；⌘\\ 仍可随时展开。', switchButton('railStart', store.railStart)) +
            row('固定标签的路径', '只影响固定标签第二块（当前实际路径）；固定名称不参与缩写，状态区与提示仍用完整路径。', seg('pinPathStyle', store.pinPathStyle, PIN_PATH_STYLES.map((style) => [style, PIN_PATH_LABEL[style]]))),
        )}
        ${group(
          '文件操作',
          row('冲突处理', '复制/移动遇到同名时的默认决定；「每次询问」会弹三选一并可应用于全部。', seg('conflict', store.conflict, CONFLICT_POLICIES.map((p) => [p, CONFLICT_LABEL[p]]))),
        )}
        ${group(
          '数据与关于',
          linkRow('数据位置', `<code>${esc(statePath)}</code>`, '在 Finder 中显示 ›', 'data-reveal-state="1"') +
            `<div class="setrow"><span class="lbl"><b>版本</b><span class="desc">${esc(appInfo.version)} · 本地构建，非沙盒</span></span></div>` +
            linkRow('重置所有设置', '删除 state.json 回到首次启动状态；磁盘文件不受影响。', '重置…', 'data-reset-state="1"', true),
        )}
        ${group('帮助', linkRow('快捷键与说明', '全部快捷键、区域划分、标签与分栏的规则。', '›', 'data-help="1"'))}
      </div></div>
    </section>`;
}

/** 只同步控件的选中态，避免整页重绘。 */
export function paintSettingsControls(): void {
  document.querySelectorAll<HTMLElement>('.setbody .seg').forEach((segEl) => {
    const key = segEl.querySelector<HTMLElement>('button')?.dataset.set ?? '';
    const current = String(settingValue(key));
    segEl.querySelectorAll<HTMLElement>('button').forEach((button) => {
      button.classList.toggle('on', button.dataset.value === current);
    });
  });
  document.querySelectorAll<HTMLElement>('.setbody .iconpick').forEach((pick) => {
    pick.querySelectorAll<HTMLElement>('button').forEach((button) => {
      button.classList.toggle('on', button.dataset.value === store.icon);
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.setbody .switch').forEach((button) => {
    const key = button.dataset.toggle ?? '';
    button.classList.toggle('on', settingValue(key) === true);
    // 总开关关掉时，下面几项置灰但保留各自状态。
    if (isLocationKey(key) && key !== 'showLocations') button.disabled = !store.showLocations;
  });
  document.querySelectorAll<HTMLElement>('.setbody .subrows').forEach((rows) => rows.classList.toggle('off', !store.showLocations));
}

function settingValue(key: string): string | number | boolean {
  if (isLocationKey(key)) return store[key];
  switch (key) {
    case 'theme':
      return store.theme;
    case 'icon':
      return store.icon;
    case 'showHidden':
      return store.showHidden;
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
  switch (key) {
    case 'theme':
      store.theme = value as ThemeMode;
      applyTheme();
      break;
    case 'icon':
      store.icon = value as AppIconStyle;
      applyAppIcon();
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
  return false;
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
