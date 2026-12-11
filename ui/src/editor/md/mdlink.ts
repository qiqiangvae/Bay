import { outlineOf } from './mdoutline';

/**
 * 正文里的链接落到哪儿：外链、本文锚点、本地路径，别的 scheme 当普通文字。
 *
 * 只算「这串地址该交给谁」，不碰 IPC、不碰 CodeMirror——打开行为在 editor / main。
 * 口径与正文渲染器一致：只放行 http(s) / mailto / 锚点 / 本地路径，别的 scheme 不猜。
 */

export type LinkTarget =
  | { kind: 'external'; url: string }
  | { kind: 'anchor'; fragment: string }
  | { kind: 'path'; path: string }
  | { kind: 'none' };

const EXTERNAL = /^(https?:|mailto:)/i;

/** `%20` 这类编码解一次；解坏了就按原样用，别把带 `%` 的文件名弄丢。 */
function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** POSIX 风格归一：`. ` / `..` 收掉；相对路径走不回上一级就保留 `..`。 */
export function normalizePath(path: string): string {
  const absolute = path.startsWith('/');
  const out: string[] = [];
  for (const segment of path.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!absolute) out.push('..');
      continue;
    }
    out.push(segment);
  }
  const joined = out.join('/');
  if (absolute) return `/${joined}`.replace(/\/+$/, '') || '/';
  return joined || '.';
}

/** 地址 → 目标；`baseDir` 是当前文档所在目录（便签传家目录）。 */
export function parseLinkTarget(href: string, baseDir: string | null): LinkTarget {
  const raw = href.trim();
  if (!raw) return { kind: 'none' };
  if (EXTERNAL.test(raw)) return { kind: 'external', url: raw };
  if (raw.startsWith('#')) {
    const fragment = decode(raw.slice(1)).trim();
    return fragment ? { kind: 'anchor', fragment } : { kind: 'none' };
  }
  // 别的 scheme（javascript: / data: / custom:）一律不碰；本地文件只认 file: 与路径。
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^file:/i.test(raw)) return { kind: 'none' };

  let path = raw;
  if (/^file:/i.test(raw)) {
    try {
      path = decode(new URL(raw).pathname);
    } catch {
      return { kind: 'none' };
    }
  } else {
    // `路径#锚点` / `路径?x` 的尾段不参与文件定位；这里不支持跨文件跳锚。
    const cut = path.search(/[?#]/);
    if (cut > 0) path = path.slice(0, cut);
    path = decode(path);
  }
  if (!path) return { kind: 'none' };
  if (path.startsWith('/')) return { kind: 'path', path: normalizePath(path) };
  if (!baseDir) return { kind: 'none' };
  return { kind: 'path', path: normalizePath(`${baseDir}/${path}`) };
}

/** 标题文字去掉行内标记：`**本周**` 与 `本周` 应该是同一个锚点。 */
function stripInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1');
}

/** GitHub 风格 slug：小写、空白换 `-`、标点去掉；中文原样留着。 */
export function slugOf(text: string): string {
  return stripInline(text)
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-');
}

/**
 * 本文锚点 → 标题行（1 基）；找不到回 0。
 * 先比原文（中文锚点常常就是标题本身），再比 slug：`#本周做完的` 与 `#本周做完的-` 都能命中。
 */
export function anchorLine(source: string, fragment: string): number {
  const raw = fragment.trim();
  if (!raw) return 0;
  const items = outlineOf(source);
  for (const item of items) {
    if (item.text.trim() === raw) return item.line + 1;
  }
  const want = slugOf(raw);
  if (!want) return 0;
  for (const item of items) {
    if (slugOf(item.text) === want) return item.line + 1;
  }
  return 0;
}