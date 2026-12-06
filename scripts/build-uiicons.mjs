/**
 * 生成界面操作图标的彩色主题数据：ui/src/icons.color.data.ts。
 *
 * 图标来源：Fluent System Icons 的 16px regular（MIT）
 *   https://github.com/microsoft/fluentui-system-icons
 * 只收 ui/src/icons.ts 里 `I` 表用到的那些，映射写在下面；改了就重跑：
 *   node scripts/build-uiicons.mjs
 *
 * 收进来的是一枚实心路径，颜色由样式表按角色给（见 ui/src/style.css 的 --ic-*）。
 * 现有的线条图标不受影响：那一套仍手写在 icons.ts 里。
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FLUENT_VERSION = '1.1.347';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'src', 'icons.color.data.ts');

/** I 表的 key → Fluent 文件名（去掉 .svg）。同一枚 Fluent 图标可以给几个 key 共用。 */
const MAP = {
  chevL: 'chevron_left_16_regular',
  chevR: 'chevron_right_16_regular',
  chevD: 'chevron_down_16_regular',
  grid: 'grid_16_regular',
  list: 'list_16_regular',
  columns: 'layout_cell_four_16_regular',
  transfer: 'panel_right_16_regular',
  splitR: 'layout_column_two_split_right_16_regular',
  splitD: 'split_vertical_16_regular',
  more: 'more_horizontal_16_regular',
  max: 'maximize_16_regular',
  restore: 'arrow_minimize_16_regular',
  close: 'dismiss_16_regular',
  sort: 'arrow_sort_16_regular',
  search: 'search_16_regular',
  home: 'home_16_regular',
  pin: 'pin_16_regular',
  stage: 'panel_left_add_16_regular',
  apps: 'apps_16_regular',
  disk: 'save_16_regular',
  cloud: 'cloud_16_regular',
  globe: 'globe_16_regular',
  folder: 'folder_16_filled',
  gear: 'settings_16_filled',
  folderPlus: 'folder_add_16_regular',
  filePlus: 'document_add_16_regular',
  link: 'link_16_regular',
  plus: 'add_16_regular',
  pencil: 'edit_16_regular',
  trash: 'delete_16_regular',
  undo: 'arrow_undo_16_regular',
  x: 'dismiss_circle_16_regular',
  spark: 'sparkle_16_regular',
  doc: 'document_text_16_regular',
  sheet: 'table_16_regular',
  sticky: 'document_add_16_regular',
  convo: 'chat_16_regular',
  info: 'info_16_regular',
  help: 'question_circle_16_regular',
  eye: 'eye_16_regular',
  copy: 'copy_16_regular',
  terminal: 'code_16_regular',
  editor: 'document_text_16_regular',
  wrap: 'arrow_repeat_all_16_regular',
  bolt: 'flash_16_regular',
  outline: 'list_16_regular',
  present: 'presenter_16_regular',
  sun: 'weather_sunny_16_regular',
  auto: 'circle_16_regular',
  sidebar: 'panel_left_16_regular',
  railToggle: 'panel_left_16_regular',
  frame: 'panel_right_16_regular',
  moon: 'weather_moon_16_regular',
  send: 'send_16_regular',
  stop: 'stop_16_regular',
  rotate: 'arrow_clockwise_16_regular',
  down: 'arrow_download_16_regular',
  save: 'save_16_regular',
  translate: 'translate_16_regular',
  slashIcon: 'slash_forward_16_regular',
  compass: 'compass_northwest_16_regular',
  locate: 'target_16_regular',
  check: 'checkmark_16_regular',
  open: 'open_16_regular',
  cut: 'cut_16_regular',
  paste: 'clipboard_paste_16_regular',
  panelPlus: 'panel_left_add_16_regular',
  single: 'panel_left_16_regular',
  moveTo: 'arrow_swap_16_regular',
  compress: 'arrow_download_16_regular',
  extract: 'arrow_upload_16_regular',
  copyName: 'document_text_16_regular',
  copyPath: 'link_16_regular',
  filter: 'filter_16_regular',
  reveal: 'arrow_export_16_regular',
  openTab: 'panel_right_16_regular',
  closeTab: 'dismiss_16_regular',
  pinOff: 'pin_16_regular',
  viewChoice: 'layout_cell_four_16_regular',
  sortName: 'arrow_sort_16_regular',
  sortMtime: 'arrow_clockwise_16_regular',
  sortCtime: 'arrow_clockwise_16_regular',
  sortSize: 'arrow_sort_16_regular',
  sortKind: 'arrow_sort_16_regular',
  sortExt: 'arrow_sort_16_regular',
  sortAsc: 'arrow_up_16_regular',
  sortDesc: 'arrow_down_16_regular',
  lang: 'translate_16_regular',
  zoomIn: 'text_font_size_16_regular',
  zoomOut: 'text_font_size_16_regular',
  zoomReset: 'text_font_size_16_regular',
  palette: 'color_16_regular',
};

async function fetchIcon(name) {
  const url = `https://cdn.jsdelivr.net/npm/@fluentui/svg-icons@${FLUENT_VERSION}/icons/${name}.svg`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const text = await res.text();
  return text
    .replace(/<svg\b[\s\S]*?>/, '')
    .replace('</svg>', '')
    .replace(/\s+/g, ' ')
    .trim();
}

const cache = new Map();
const icons = {};
for (const [key, name] of Object.entries(MAP)) {
  if (!cache.has(name)) cache.set(name, await fetchIcon(name));
  icons[key] = `<svg class="g" viewBox="0 0 16 16" aria-hidden="true">${cache.get(name)}</svg>`;
}

const data = `// 由 scripts/build-uiicons.mjs 生成，不要手改；改映射后重跑。
// 图标取自 Fluent System Icons ${FLUENT_VERSION}（MIT），只有界面操作图标这一套，
// 文件类型图标在 fileicons.ts。实心路径，颜色由样式表按角色给（--ic-*）。

/** I 表的 key → 彩色版图标；样式类与线条版同为 class="g"，好让所有旋转 / 尺寸规则照常生效。 */
export const COLOR_ICONS: Record<string, string> = ${JSON.stringify(icons, null, 2).replace(/\n/g, '\n')};
`;

writeFileSync(OUT, data);
console.log(`icons: ${Object.keys(icons).length} 枚 / ${cache.size} 张 Fluent 原图`);
console.log(`data: ${(data.length / 1024).toFixed(1)} KB`);