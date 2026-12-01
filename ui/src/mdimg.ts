import { ipc } from './ipc';

/**
 * 编辑页里那张图的来源：markdown 写的是相对路径，实际要读的文件得先按所在目录展开。
 *
 * 只认本地文件。`http(s)` / `data:` 之类的外链不在这里取——取它等于让 WebView 自己去发请求，
 * 一张笔记里的图不该有这种副作用，落回文字更诚实。`file:` 开头的按 URL 解开再走同一套。
 */
export function resolveImagePath(src: string, baseDir: string | null): string | null {
  const raw = src.trim();
  if (!raw) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^file:/i.test(raw)) return null;
  // `file:` 形式按 URL 解一次（`%20` 之类的转义），普通相对路径原样用。
  let decoded = raw.replace(/^file:/i, '');
  if (/^file:/i.test(raw)) {
    try {
      decoded = decodeURI(decoded);
    } catch {
      // 非法转义就按原文试，读不到自然会退成说明。
    }
  }
  const joined = decoded.startsWith('/')
    ? decoded
    : baseDir
      ? `${baseDir.replace(/\/+$/, '')}/${decoded}`
      : '';
  if (!joined) return null;
  // 只做纯文本的 . / .. 折叠：不碰磁盘、不解析符号链接，路径对不对交给读的那一条命令。
  const parts: string[] = [];
  for (const part of joined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.length ? `/${parts.join('/')}` : null;
}

/** 认得的图片类型，与 `src/core/image.rs` 的 `mime_of` 同一张表。 */
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;

/**
 * 「这行链接其实是要贴一张本地图」的判据：`[a.jpg](路径)` 漏写一个 `!` 的文档很常见。
 * 只认本地文件——远程链接仍按链接处理，一行链接不该带来网络请求。
 */
export function imagePathOf(src: string, baseDir: string | null): string | null {
  const path = resolveImagePath(src, baseDir);
  return path !== null && IMAGE_EXT.test(path) ? path : null;
}

/** 同一张图只读一次：值可能是空串（读失败），失败也记着，不重试。 */
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

export function imageDataUrl(path: string): Promise<string> {
  const hit = cache.get(path);
  if (hit !== undefined) return Promise.resolve(hit);
  const running = pending.get(path);
  if (running) return running;
  const promise = ipc
    .imageData(path)
    .then((data) => data.dataUrl)
    .catch(() => '')
    .then((url) => {
      cache.set(path, url);
      pending.delete(path);
      return url;
    });
  pending.set(path, promise);
  return promise;
}

/** 测试与「重置」用：清掉缓存，下次重新读。 */
export function forgetImages(): void {
  cache.clear();
  pending.clear();
}
