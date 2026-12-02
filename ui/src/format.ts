import { t } from './i18n';
import type { PinPathStyle } from './types';

const DAY = 86400000;

export function esc(value: unknown): string {
  return String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
}

export function pretty(path: string, home: string): string {
  if (!home) return path;
  return path === home ? '~' : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

export function expand(path: string, home: string): string {
  if (path === '~') return home;
  if (path.startsWith('~/')) return home + path.slice(1);
  return path;
}

/** 认得的压缩包后缀：菜单只在单选压缩包时给「解压」。与 Rust `core/archive.rs` 的 EXTS 同一份口径。 */
const ARCHIVE_EXTS = ['.tar.gz', '.tar.bz2', '.tar.xz', '.tgz', '.tbz2', '.txz', '.zip', '.tar', '.gz', '.bz2', '.xz'];

export function isArchiveName(name: string): boolean {
  const lower = name.toLowerCase();
  return ARCHIVE_EXTS.some((ext) => lower.endsWith(ext));
}

export function baseName(path: string): string {
  if (path === '/') return '/';
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || '/';
}

export function parentOf(path: string): string {
  if (path === '/') return '/';
  const trimmed = path.replace(/\/+$/, '');
  const i = trimmed.lastIndexOf('/');
  return i <= 0 ? '/' : trimmed.slice(0, i);
}

export function joinPath(base: string, name: string): string {
  return base === '/' ? `/${name}` : `${base}/${name}`;
}

export function fmtSize(entry: { kind: string; size: number }): string {
  if (entry.kind === 'dir') return '—';
  const units = ['字节', 'KB', 'MB', 'GB', 'TB'];
  let value = entry.size;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return i === 0 ? t('{n} 字节', { n: value }) : `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[i]}`;
}

export function fmtBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[i]}`;
}

export function fmtDate(ms: number): string {
  const date = new Date(ms);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const dayA = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayB = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diff = Math.round((dayA - dayB) / DAY);
  if (diff === 0) return t('今天 {time}', { time: hm });
  if (diff === 1) return t('昨天 {time}', { time: hm });
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${hm}`;
}

/** NFC 归一化后小写，用于大小写不敏感卷上的路径比较。 */
export function pathKey(path: string): string {
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return trimmed.normalize('NFC').toLowerCase();
}

export function samePath(a: string, b: string): boolean {
  return pathKey(a) === pathKey(b);
}

export function isWithin(child: string, ancestor: string): boolean {
  const c = pathKey(child);
  const a = pathKey(ancestor);
  if (a === '/') return c !== '/';
  return c.startsWith(`${a}/`);
}

/** 侧栏第二块的缩写阈值：相对路径超过这么多字符才动手。 */
export const SHORT_PATH_LIMIT = 22;

/**
 * 固定标签第二块（当前路径）的缩写：先换成 `~` 相对路径，超过阈值才缩。
 * fold 保留开头与末两段、中间塌成 …；initial 把中间每段压成首字符；ellipsis 原样交给 CSS 裁。
 */
export function abbrevPath(path: string, home: string, style: PinPathStyle): string {
  const rel = pretty(path, home);
  if (style === 'ellipsis' || rel.length <= SHORT_PATH_LIMIT) return rel;
  const segments = rel.split('/');
  if (segments.length <= 3) return rel;
  const head = segments[0];
  const tail = segments.slice(-2);
  const middle = style === 'initial' ? segments.slice(1, -2).map((segment) => segment.slice(0, 1)) : ['…'];
  return [head, ...middle, ...tail].join('/');
}

/**
 * `baseDir` 下的 `path` 的相对路径（`../assets/a.png` 这种形状）：拖动文件进编辑页时
 * 正文要引用的是相对本文件的位置，绝对路径换台机器就断。
 */
export function relativeTo(baseDir: string, path: string): string {
  const from = baseDir.replace(/\/+$/, '').split('/').filter(Boolean);
  const to = path.replace(/\/+$/, '').split('/').filter(Boolean);
  let same = 0;
  while (same < from.length && same < to.length && pathKey(from[same]) === pathKey(to[same])) same++;
  const up = from.slice(same).map(() => '..');
  return [...up, ...to.slice(same)].join('/') || '.';
}
