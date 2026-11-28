import type { Entry } from './types';

const G = (p: string) => `<svg class="g" viewBox="0 0 16 16">${p}</svg>`;

export const I = {
  chevL: G('<path d="M10 3.4 5.2 8l4.8 4.6"/>'),
  chevR: G('<path d="M6 3.4 10.8 8 6 12.6"/>'),
  chevD: G('<path d="M3.6 6 8 10.4 12.4 6"/>'),
  grid: G('<rect x="2.4" y="2.4" width="4.6" height="4.6" rx="1"/><rect x="9" y="2.4" width="4.6" height="4.6" rx="1"/><rect x="2.4" y="9" width="4.6" height="4.6" rx="1"/><rect x="9" y="9" width="4.6" height="4.6" rx="1"/>'),
  list: G('<path d="M3 4h10M3 8h10M3 12h10"/>'),
  split: G('<rect x="2" y="3.5" width="5.2" height="9" rx="1.2"/><rect x="8.8" y="3.5" width="5.2" height="9" rx="1.2"/>'),
  down: G('<rect x="3.5" y="2" width="9" height="5.2" rx="1.2"/><rect x="3.5" y="8.8" width="9" height="5.2" rx="1.2"/>'),
  more: G('<circle cx="3" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="13" cy="8" r="1.2" fill="currentColor" stroke="none"/>'),
  sort: G('<path d="M4 3v9.6M2.2 10.8 4 12.6l1.8-1.8"/><path d="M9 4h4.8M9 8h3.6M9 12h2.4"/>'),
  search: G('<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2 13.6 13.6"/>'),
  home: G('<path d="M2.6 7.6 8 2.8l5.4 4.8"/><path d="M4.2 7v6h7.6V7"/>'),
  disk: G('<rect x="2" y="4.2" width="12" height="7.6" rx="1.8"/><circle cx="11.2" cy="8" r="1"/>'),
  cloud: G('<path d="M4.9 11.6h6.6a2.3 2.3 0 0 0 .3-4.6 3.1 3.1 0 0 0-6-.8 2.4 2.4 0 0 0-.9 5.4Z"/>'),
  globe: G('<circle cx="8" cy="8" r="5.2"/><path d="M2.9 8h10.2"/><path d="M8 2.8c1.5 1.5 2.3 3.3 2.3 5.2S9.5 11.7 8 13.2c-1.5-1.5-2.3-3.3-2.3-5.2S6.5 4.3 8 2.8Z"/>'),
  folder: G('<path d="M2 5.6A1.6 1.6 0 0 1 3.6 4h2.6l1.2 1.6h5A1.6 1.6 0 0 1 14 7.2v4.2A1.6 1.6 0 0 1 12.4 13H3.6A1.6 1.6 0 0 1 2 11.4Z"/>'),
  pin: G('<path d="M5.6 2.6h4.8v1.9l-1 1v2.4l1.7 2.1H3.9l1.7-2.1V5.5l-1-1z"/><path d="M8 9.9v3.5"/>'),
  // 齿轮是实心图形：路径属性直接覆盖 .g 的描边样式。
  gear: '<svg class="g gearf" viewBox="0 0 16 16"><path fill="currentColor" stroke="none" fill-rule="evenodd" d="M13.20 6.97 14.96 7.25 14.96 8.75 13.20 9.03 12.41 10.94 13.45 12.39 12.39 13.45 10.94 12.41 9.03 13.20 8.75 14.96 7.25 14.96 6.97 13.20 5.06 12.41 3.61 13.45 2.55 12.39 3.59 10.94 2.80 9.03 1.04 8.75 1.04 7.25 2.80 6.97 3.59 5.06 2.55 3.61 3.61 2.55 5.06 3.59 6.97 2.80 7.25 1.04 8.75 1.04 9.03 2.80 10.94 3.59 12.39 2.55 13.45 3.61 12.41 5.06Z M10.6 8A2.6 2.6 0 1 0 5.4 8A2.6 2.6 0 1 0 10.6 8Z"/></svg>',
  link: G('<path d="M6.4 9.6 9.6 6.4"/><path d="M7 4.6 8.2 3.4a2.4 2.4 0 0 1 3.4 3.4L10.4 8"/><path d="M9 11.4 7.8 12.6a2.4 2.4 0 0 1-3.4-3.4L5.6 8"/>'),
  folderPlus: G('<path d="M2 5.6A1.6 1.6 0 0 1 3.6 4h2.6l1.2 1.6h5A1.6 1.6 0 0 1 14 7.2v4.2A1.6 1.6 0 0 1 12.4 13H3.6A1.6 1.6 0 0 1 2 11.4Z"/><path d="M8 8.4v3.2M6.4 10h3.2"/>'),
  plus: G('<path d="M8 3v10M3 8h10"/>'),
  panelPlus: G('<rect x="2" y="3.2" width="12" height="9.6" rx="1.6"/><path d="M2.6 6.2h10.8"/><path d="M8 8.4v3M6.5 9.9h3"/>'),
  pencil: G('<path d="M11.2 2.6 13.4 4.8 5.8 12.4 2.8 13.2 3.6 10.2Z"/>'),
  trash: G('<path d="M3.2 4.6h9.6M6.2 4.6V3.2h3.6v1.4M4.4 4.6l.6 8.2a1 1 0 0 0 1 .9h4a1 1 0 0 0 1-.9l.6-8.2"/>'),
  copy: G('<rect x="5.4" y="2.6" width="8" height="8" rx="1.4"/><path d="M10.6 13.4H3.6a1 1 0 0 1-1-1V5.4"/>'),
  cut: G('<circle cx="4.2" cy="11.8" r="1.7"/><circle cx="11.8" cy="11.8" r="1.7"/><path d="M5.4 10.5 12.2 2.4M10.6 10.5 3.8 2.4"/>'),
  eye: G('<path d="M1.6 8S4 3.8 8 3.8 14.4 8 14.4 8 12 12.2 8 12.2 1.6 8 1.6 8Z"/><circle cx="8" cy="8" r="2"/>'),
};

const sheet = (color: string) =>
  `<svg class="ficon" viewBox="0 0 32 32"><path d="M8 3h11.4L25 8.6V28a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" fill="#fff" stroke="rgba(0,0,0,.24)"/><path d="M19.4 3v5.6H25" fill="none" stroke="rgba(0,0,0,.24)"/><rect x="11" y="17" width="10" height="3.4" rx="1.7" fill="${color}"/></svg>`;

const SI = {
  folder: `<svg class="ficon" viewBox="0 0 32 32"><path d="M3 9a3 3 0 0 1 3-3h6.4l2.6 3H26a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z" fill="#4b9bec"/><path d="M3 12h26v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z" fill="#69b7f9"/></svg>`,
  app: `<svg class="ficon" viewBox="0 0 32 32"><rect x="3" y="3" width="26" height="26" rx="7" fill="#4b9bec"/><path d="M11 16h10M16 11v10" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  code: sheet('#34c759'),
  image: sheet('#bf5af2'),
  archive: sheet('#ff9f0a'),
  pdf: sheet('#ff453a'),
  movie: sheet('#0a84ff'),
  audio: sheet('#ff6482'),
  sheet: sheet('#30d158'),
  doc: sheet('#b0b0b6'),
};

const CODE_EXT = ['rs', 'ts', 'js', 'jsx', 'tsx', 'json', 'toml', 'md', 'html', 'css', 'scss', 'sh', 'lock', 'xml', 'yml', 'yaml', 'py', 'rb'];
const IMG_EXT = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'heic'];
const ARC_EXT = ['zip', 'dmg', 'tar', 'gz', '7z', 'rar'];
const VID_EXT = ['mp4', 'mov', 'm4v', 'mkv'];
const AUD_EXT = ['mp3', 'wav', 'm4a', 'flac'];
const SHEET_EXT = ['xlsx', 'xls', 'csv', 'numbers'];

const KINDS: Record<string, string> = {
  png: 'PNG 图像', jpg: 'JPEG 图像', jpeg: 'JPEG 图像', heic: 'HEIC 图像', gif: 'GIF 图像', svg: 'SVG 图像',
  pdf: 'PDF 文稿', md: 'Markdown 文稿', rs: 'Rust 源文件', ts: 'TypeScript 源文件', js: 'JavaScript 源文件',
  json: 'JSON 文稿', toml: 'TOML 文稿', zip: '压缩归档', dmg: '磁盘映像', mp4: 'MPEG-4 影片', mov: 'QuickTime 影片',
  mp3: 'MP3 音频', xlsx: 'Excel 工作表', xls: 'Excel 工作表', csv: 'CSV 文稿', sketch: 'Sketch 文稿',
  html: 'HTML 文稿', docx: 'Word 文稿', ipynb: 'Jupyter 笔记本', lock: '锁文件', fig: 'Figma 文稿',
};

export function fileIcon(entry: Entry): string {
  if (entry.kind === 'dir') return entry.isBundle ? SI.app : SI.folder;
  if (entry.kind === 'symlink') return entry.targetIsDir ? SI.folder : SI.doc;
  const x = entry.ext ?? '';
  if (IMG_EXT.includes(x)) return SI.image;
  if (CODE_EXT.includes(x)) return SI.code;
  if (ARC_EXT.includes(x)) return SI.archive;
  if (x === 'pdf') return SI.pdf;
  if (VID_EXT.includes(x)) return SI.movie;
  if (AUD_EXT.includes(x)) return SI.audio;
  if (SHEET_EXT.includes(x)) return SI.sheet;
  return SI.doc;
}

export function kindLabel(entry: Entry): string {
  if (entry.kind === 'dir') return entry.isBundle ? '应用程序' : '文件夹';
  if (entry.kind === 'symlink') return '替身';
  const x = entry.ext;
  if (!x) return '文稿';
  return KINDS[x] ?? `${x.toUpperCase()} 文稿`;
}
