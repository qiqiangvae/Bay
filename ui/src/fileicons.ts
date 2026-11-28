import { FILE_ICON_SETS, type IconSet } from './fileicons.data';
import type { CatFlavor, Entry, FileIconTheme } from './types';

/**
 * 文件类型图标：三套来源共用一个解析器——先按文件名、再按扩展名（从最长的后缀开始）、
 * 最后回落默认图标。内置那套只有扩展名规则，主题那两套由 scripts/build-fileicons.mjs 生成。
 */

const sheet = (color: string) =>
  `<svg class="ficon" viewBox="0 0 32 32"><path d="M8 3h11.4L25 8.6V28a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" fill="#fff" stroke="rgba(0,0,0,.24)"/><path d="M19.4 3v5.6H25" fill="none" stroke="rgba(0,0,0,.24)"/><rect x="11" y="17" width="10" height="3.4" rx="1.7" fill="${color}"/></svg>`;

const BAY_ICONS: Record<string, string> = {
  folder: '<svg class="ficon" viewBox="0 0 32 32"><path d="M3 9a3 3 0 0 1 3-3h6.4l2.6 3H26a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z" fill="#4b9bec"/><path d="M3 12h26v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z" fill="#69b7f9"/></svg>',
  app: '<svg class="ficon" viewBox="0 0 32 32"><rect x="3" y="3" width="26" height="26" rx="7" fill="#4b9bec"/><path d="M11 16h10M16 11v10" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>',
  code: sheet('#34c759'),
  image: sheet('#bf5af2'),
  archive: sheet('#ff9f0a'),
  pdf: sheet('#ff453a'),
  movie: sheet('#0a84ff'),
  audio: sheet('#ff6482'),
  sheet: sheet('#30d158'),
  doc: sheet('#b0b0b6'),
};

/** 内置那套的分类表：一个分类吃掉一串扩展名。 */
const BAY_KINDS: [string, string[]][] = [
  ['code', ['rs', 'ts', 'js', 'jsx', 'tsx', 'json', 'toml', 'md', 'html', 'css', 'scss', 'sh', 'lock', 'xml', 'yml', 'yaml', 'py', 'rb']],
  ['image', ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'heic']],
  ['archive', ['zip', 'dmg', 'tar', 'gz', '7z', 'rar']],
  ['movie', ['mp4', 'mov', 'm4v', 'mkv']],
  ['audio', ['mp3', 'wav', 'm4a', 'flac']],
  ['sheet', ['xlsx', 'xls', 'csv', 'numbers']],
  ['pdf', ['pdf']],
];

const BAY_EXTS: Record<string, string> = Object.fromEntries(
  BAY_KINDS.flatMap(([kind, exts]) => exts.map((ext) => [ext, kind])),
);

const BAY: IconSet = {
  file: 'doc',
  folder: 'folder',
  files: {},
  exts: BAY_EXTS,
  folders: {},
  icons: BAY_ICONS,
};

const SETS: Record<FileIconTheme, IconSet> = { bay: BAY, ...FILE_ICON_SETS };

let active: IconSet = BAY;
let activeKey = 'bay';

/** 一个条目该用哪张图：先文件名，再最长的扩展名后缀，最后默认。 */
export function resolveFileIcon(set: IconSet, entry: Entry): string {
  if (entry.kind === 'dir') {
    if (entry.isBundle && set.icons.app) return set.icons.app;
    const named = set.folders[entry.name.toLowerCase()];
    return set.icons[named ?? set.folder] ?? '';
  }
  if (entry.kind === 'symlink') return set.icons[entry.targetIsDir ? set.folder : set.file] ?? '';
  const name = entry.name.toLowerCase();
  const byName = set.files[name];
  if (byName) return set.icons[byName] ?? '';
  const parts = name.split('.');
  for (let i = 1; i < parts.length; i += 1) {
    const byExt = set.exts[parts.slice(i).join('.')];
    if (byExt) return set.icons[byExt] ?? '';
  }
  return set.icons[set.file] ?? '';
}

export function fileIcon(entry: Entry): string {
  return resolveFileIcon(active, entry);
}

/**
 * 切图标来源；Catppuccin 的「跟随主题」在亮色下用 Latte、暗色下用 Mocha。
 * 返回 true 表示真的换了 —— 调用方据此重绘列表（旧行还挂着上一套的图标）。
 */
export function applyFileIconTheme(theme: FileIconTheme, flavor: CatFlavor, dark: boolean): boolean {
  const resolved = theme === 'catppuccin' ? (flavor === 'auto' ? (dark ? 'mocha' : 'latte') : flavor) : '';
  const key = `${theme}:${resolved}`;
  if (key === activeKey) return false;
  activeKey = key;
  active = SETS[theme];
  const root = document.documentElement.dataset;
  if (theme === 'catppuccin') root.ctp = resolved;
  else delete root.ctp;
  return true;
}
