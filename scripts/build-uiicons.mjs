/**
 * 生成界面操作图标的彩色主题数据：ui/src/icons.color.data.ts。
 *
 * 图标来源：Lucide 24px（ISC）  https://github.com/lucide-icons/lucide
 * 24 的网格上画好的轮廓线，塞进 16 的格子时靠 viewBox + 缩放落位，
 * 线宽留在 CSS 的 .g 上，跟原来那套手绘线条同一个坐标系。
 *
 * 改了映射就重跑：node scripts/build-uiicons.mjs
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LUCIDE_VERSION = '0.545.0';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'src', 'icons.color.data.ts');

/** 同一张 key 表 → Lucide 的名字。 */
const LUCIDE = {
  chevL: 'chevron-left',
  chevR: 'chevron-right',
  chevD: 'chevron-down',
  grid: 'layout-grid',
  list: 'list',
  columns: 'columns-3',
  transfer: 'panel-right',
  splitR: 'panel-right-open',
  splitD: 'panel-bottom',
  more: 'ellipsis',
  max: 'maximize',
  restore: 'minimize',
  close: 'x',
  sort: 'arrow-up-down',
  search: 'search',
  home: 'house',
  pin: 'pin',
  stage: 'inbox',
  apps: 'layout-grid',
  disk: 'save',
  cloud: 'cloud',
  globe: 'globe',
  folder: 'folder',
  gear: 'settings',
  folderPlus: 'folder-plus',
  filePlus: 'file-plus',
  link: 'link',
  plus: 'plus',
  pencil: 'pencil',
  trash: 'trash-2',
  undo: 'undo-2',
  x: 'circle-x',
  spark: 'sparkles',
  doc: 'file-text',
  sheet: 'table',
  image: 'image',
  table: 'table',
  sticky: 'sticky-note',
  toolbox: 'wrench',
  hosts: 'network',
  lock: 'lock',
  convo: 'message-square',
  info: 'info',
  help: 'circle-help',
  eye: 'eye',
  copy: 'copy',
  terminal: 'square-terminal',
  editor: 'square-code',
  wrap: 'wrap-text',
  bolt: 'zap',
  outline: 'list-tree',
  present: 'play',
  sun: 'sun',
  auto: 'circle',
  sidebar: 'panel-left',
  railToggle: 'panel-left',
  frame: 'panel-top',
  moon: 'moon',
  send: 'send',
  stop: 'square',
  rotate: 'rotate-cw',
  down: 'download',
  save: 'save',
  translate: 'languages',
  slashIcon: 'slash',
  compass: 'compass',
  locate: 'crosshair',
  check: 'check',
  open: 'arrow-up-right',
  cut: 'scissors',
  paste: 'clipboard',
  panelPlus: 'panel-left',
  single: 'panel-left',
  moveTo: 'panel-right',
  compress: 'archive',
  extract: 'package-open',
  copyName: 'file-text',
  copyPath: 'link',
  filter: 'filter',
  reveal: 'external-link',
  openTab: 'panel-right',
  closeTab: 'x',
  pinOff: 'pin-off',
  viewChoice: 'layout-list',
  sortName: 'arrow-down-a-z',
  sortMtime: 'clock',
  sortCtime: 'calendar',
  sortSize: 'arrow-down-wide-narrow',
  sortKind: 'shapes',
  sortExt: 'tag',
  sortAsc: 'arrow-up',
  sortDesc: 'arrow-down',
  lang: 'languages',
  zoomIn: 'zoom-in',
  zoomOut: 'zoom-out',
  zoomReset: 'zoom-out',
  palette: 'palette',
};

/**
 * 每枚图标相对手绘线条的「归一系数」：Lucide 各图占格不统一（chevron 只占一小块、trash 画满整格），
 * 缩进 16 的格子后有大有小。这里的值 = 线条那枚的外接框长边 / Lucide 那枚的，按渲染像素量出来，
 * 夹在 0.8–1.3 之间（再大图形会撞出格子、再小会糊）。
 * 线宽按 1/系数 反向补偿，放大后仍和线条同一粗细。
 * 量法：把两套图各渲到 320px，magick -trim 取外接框。改了映射或想重新归一就跑一遍。
 */
const FITS = {
  apps: 0.969,
  auto: 0.824,
  bolt: 0.951,
  check: 0.871,
  chevD: 1.135,
  chevL: 1.18,
  chevR: 1.18,
  close: 0.843,
  closeTab: 1.3,
  cloud: 0.894,
  columns: 1.047,
  compass: 0.852,
  compress: 0.88,
  convo: 0.951,
  copy: 0.852,
  copyName: 0.824,
  copyPath: 0.88,
  cut: 0.938,
  disk: 1.031,
  doc: 0.852,
  down: 0.969,
  editor: 1.062,
  extract: 0.891,
  eye: 0.993,
  filePlus: 0.894,
  filter: 0.852,
  folder: 0.937,
  folderPlus: 0.937,
  frame: 1.047,
  gear: 0.986,
  globe: 0.824,
  grid: 0.969,
  help: 0.852,
  home: 0.893,
  image: 0.95,
  info: 0.852,
  lang: 0.923,
  link: 0.915,
  list: 0.876,
  locate: 0.852,
  max: 0.907,
  moon: 0.938,
  more: 1.069,
  moveTo: 1.023,
  open: 1.3,
  openTab: 1.047,
  outline: 0.814,
  palette: 0.8,
  panelPlus: 1.047,
  paste: 0.894,
  pencil: 0.838,
  pin: 0.852,
  pinOff: 0.852,
  plus: 1.108,
  present: 1.047,
  railToggle: 1.023,
  restore: 0.907,
  reveal: 0.93,
  rotate: 0.891,
  save: 0.938,
  search: 0.938,
  send: 0.8,
  sheet: 0.953,
  sidebar: 1.047,
  single: 0.86,
  slashIcon: 0.824,
  sort: 1.0,
  sortAsc: 1.029,
  sortCtime: 0.88,
  sortDesc: 1.029,
  sortExt: 0.838,
  sortKind: 0.966,
  sortMtime: 0.824,
  sortName: 1.004,
  sortSize: 0.938,
  spark: 0.88,
  splitD: 1.047,
  splitR: 1.047,
  stage: 0.937,
  sticky: 0.845,
  stop: 0.8,
  sun: 0.993,
  table: 0.953,
  terminal: 1.062,
  transfer: 1.062,
  translate: 0.852,
  trash: 0.831,
  undo: 0.905,
  viewChoice: 0.938,
  wrap: 0.938,
  x: 0.8,
  zoomIn: 1.023,
  zoomOut: 1.023,
  zoomReset: 1.016,
};

/** 一张原图 → 内层图形（丢掉 <svg> 外壳和自带线宽，线宽统一由 CSS 的 .g 给）。 */
async function fetchInner(name) {
  const url = `https://cdn.jsdelivr.net/npm/lucide-static@${LUCIDE_VERSION}/icons/${name}.svg`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const text = await res.text();
  return text
    .replace(/<svg\b[\s\S]*?>/, '')
    .replace('</svg>', '')
    .replace(/\s*stroke-width="[^"]*"/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 24 的网格缩到 16 的格子里。 */
const SCALE = (16 / 24).toFixed(4);

const cache = new Map();
const icons = {};
for (const [key, name] of Object.entries(LUCIDE)) {
  if (!cache.has(name)) cache.set(name, await fetchInner(name));
  // 24 的网格缩进 16 的格子，所以 viewBox 得是 16——和线条那套同一个坐标系，
  // 同一个 key 在两套图里占的尺寸、画的线宽（.g 的 stroke-width）才一致。
  // 先缩到格子里，再按归一系数放大/缩小；线宽靠 CSS 变量补偿（下面单独出一条规则）。
  const fit = FITS[key] ?? 1;
  icons[key] =
    `<svg class="g g-${key}" viewBox="0 0 16 16" aria-hidden="true">` +
    `<g transform="translate(${((16 * (1 - fit)) / 2).toFixed(3)} ${((16 * (1 - fit)) / 2).toFixed(3)}) scale(${fit})">` +
    `<g transform="scale(${SCALE})">${cache.get(name)}</g></g></svg>`;
}
console.log(`lucide: ${Object.keys(icons).length} 枚 / ${cache.size} 张原图`);

const data = `// 由 scripts/build-uiicons.mjs 生成，不要手改；改映射后重跑。
// 彩色轮廓取自 Lucide ${LUCIDE_VERSION}（ISC）：24 的网格，缩到 16 的格子；
// 线宽由样式表的 .g 给，和手绘线条同一个坐标系。
// 只含界面操作图标；文件类型图标在 fileicons.ts。

/** I 表的 key → 彩色图标。样式类同为 class="g"，旋转 / 镜像 / 尺寸规则一套管两边。 */
export type ColorIcons = Record<string, string>;

export const COLOR_ICONS: ColorIcons = ${JSON.stringify(icons)};

/** key → 归一系数；线宽规则要用它做 1/fit 补偿。 */
export const ICON_FITS: Record<string, number> = ${JSON.stringify(FITS)};
`;

writeFileSync(OUT, data);
console.log(`data: ${(data.length / 1024).toFixed(1)} KB`);