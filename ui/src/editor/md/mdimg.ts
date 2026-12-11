import { ipc } from '../../ipc';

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

/** 这个路径按扩展名算不算图片（拖进来的文件靠它决定插 `![]()` 还是 `[]()`）。 */
export function isImageFile(path: string): boolean {
  return IMAGE_EXT.test(path);
}

/**
 * 「这行链接其实是要贴一张本地图」的判据：`[a.jpg](路径)` 漏写一个 `!` 的文档很常见。
 * 只认本地文件——远程链接仍按链接处理，一行链接不该带来网络请求。
 */
export function imagePathOf(src: string, baseDir: string | null): string | null {
  const path = resolveImagePath(src, baseDir);
  return path !== null && isImageFile(path) ? path : null;
}

/**
 * 会话内的图片缓存：一张图只读一次，但**有上限**——8 MiB 的图连着开几篇笔记就能吃掉几十 MB 的
 * data URL 字符串，没有数就不叫缓存了。按 LRU 逐出（总量按字符串字节算），失败的路径也记着，
 * 免得每次重画都再问一遍盘。
 */
const MAX_CACHE_BYTES = 96 * 1024 * 1024;
/** 失败条目的字节是 0，光按字节排不掉它们，再给一个条数上限。 */
const MAX_CACHE_ENTRIES = 256;

type Hit = { url: string; bytes: number };

const cache = new Map<string, Hit>();
const pending = new Map<string, Promise<string>>();
let cachedBytes = 0;
/** 失效代次：清理之后在路上的那次读取回来也不许再写回缓存。 */
let generation = 0;

function store(path: string, url: string, bytes: number): void {
  const old = cache.get(path);
  if (old) {
    cachedBytes -= old.bytes;
    cache.delete(path);
  }
  cache.set(path, { url, bytes });
  cachedBytes += bytes;
  for (const [key, hit] of cache) {
    if (cache.size <= MAX_CACHE_ENTRIES && cachedBytes <= MAX_CACHE_BYTES) break;
    if (key === path) continue;
    cachedBytes -= hit.bytes;
    cache.delete(key);
  }
}

export function imageDataUrl(path: string): Promise<string> {
  const hit = cache.get(path);
  if (hit) {
    // 命中就挪到队尾：LRU 靠 Map 的插入序。
    cache.delete(path);
    cache.set(path, hit);
    return Promise.resolve(hit.url);
  }
  const running = pending.get(path);
  if (running) return running;
  const at = generation;
  const promise = ipc
    .imageData(path)
    .then((data) => data.dataUrl)
    .catch(() => '')
    .then((url) => {
      pending.delete(path);
      // 文件被外部改过 / 面板重开之后，旧读取的结果不能再写进缓存。
      if (at === generation) store(path, url, url.length);
      return url;
    });
  pending.set(path, promise);
  return promise;
}

/** 单张失效：拖进来 / 插进来的图要立刻看到盘上的新样子。 */
export function forgetImage(path: string): void {
  const hit = cache.get(path);
  if (!hit) return;
  cachedBytes -= hit.bytes;
  cache.delete(path);
}

/** 全部失效：编辑页发现磁盘上的文件变了、重读、换文件时调。 */
export function forgetImages(): void {
  generation += 1;
  cache.clear();
  pending.clear();
  cachedBytes = 0;
}
