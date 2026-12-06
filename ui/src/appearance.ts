import type { DemoBg, FileIconTheme, Skin, ThemeMode, UiIconTheme } from './types';

/**
 * 主题、明暗、演示纸色与文件图标：选项顺序与文案。
 * 设置页的分段控件和侧栏外观下拉共用这一份；这里不碰 DOM 与状态，纯数据。
 */
export const SKINS: Skin[] = ['native', 'glass', 'islands'];
export const SKIN_LABEL: Record<Skin, string> = { native: '原生', glass: '液态玻璃', islands: 'Islands' };
export const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark'];
export const THEME_LABEL: Record<ThemeMode, string> = { system: '跟随系统', light: '亮色', dark: '暗色' };
export const DEMO_BGS: DemoBg[] = ['paper', 'warm', 'mist', 'graphite'];
/** 四档在亮色下各是什么。 */
export const DEMO_BG_LABEL: Record<DemoBg, string> = { paper: '纸白', warm: '暖米', mist: '雾蓝', graphite: '石墨' };
/** 同样的四档在暗色下另起一套名字：纸白在暗色下是黑的，不能还叫纸白。 */
export const DEMO_BG_LABEL_DARK: Record<DemoBg, string> = { paper: '夜墨', warm: '暖褐', mist: '深蓝', graphite: '炭灰' };
export const demoBgLabel = (bg: DemoBg, dark: boolean): string => (dark ? DEMO_BG_LABEL_DARK : DEMO_BG_LABEL)[bg];
export const FILE_ICON_THEMES: FileIconTheme[] = ['bay', 'material', 'catppuccin'];
export const FILE_ICON_LABEL: Record<FileIconTheme, string> = { bay: 'Bay 内置', material: 'Material', catppuccin: 'Catppuccin' };
export const UI_ICON_THEMES: UiIconTheme[] = ['lucide', 'line'];
export const UI_ICON_LABEL: Record<UiIconTheme, string> = { lucide: 'Lucide 彩色', line: '线条' };
