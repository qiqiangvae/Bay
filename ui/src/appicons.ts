import { ipc } from './ipc';
import type { Entry } from './types';

/**
 * 包（`.app` 等，列表里「种类＝应用程序」）用系统给的真图标。
 *
 * 目录照常先出一份：包条目先画主题那枚通用应用图标，行位置不动；真图标取到了再原地换成
 * `<img>`。渲染时碰到没缓存的顺手排进队列，一拍之后合并成一次请求——渲染函数只管要图，
 * 什么时候发、发几批都收在这里。
 *
 * 取不到的（不是包、系统没图标、IPC 失败）一律退回主题图标，且一个会话里不重问。
 */

const BATCH = 256;

/** 缓存的图标上限：一个包 5–15KB，滚过几个大目录（/Applications、某个包的 Contents）就上去了。 */
const CACHE_LIMIT = 1000;

/** `${px}|${path}` → data URL；按最近使用排，超过 `CACHE_LIMIT` 丢最旧的。 */
const cache = new Map<string, string>();
/** 问过的（成功的和失败的都算），避免每帧重问同一个包；与 `cache` 同样有上限。 */
const asked = new Set<string>();
const want = new Map<string, { px: number; path: string }>();
let flushQueued = false;
let inFlight = 0;
let listener: () => void = () => {};

/** 图标到齐后重绘一次：调用方通常是 `renderPanes`。 */
export function setAppIconsListener(cb: () => void): void {
  listener = cb;
}

const keyOf = (px: number, path: string) => `${px}|${path}`;

/**
 * 包条目的真图标，包成 `<img class="ficon">`；不是包、或还没取到就返回 null，
 * 调用方退回 `fileIcon` 的主题图标。
 */
export function appIconHTML(entry: Entry, px: number): string | null {
  // 指向包的符号链接只是种类写「应用程序」，图标还是链接自己的通用图标。
  if (!entry.isBundle || entry.kind === 'symlink') return null;
  const key = keyOf(px, entry.path);
  const hit = cache.get(key);
  if (hit) {
    // 命中就挪到队尾：Map 的插入顺序就是最近使用顺序。
    cache.delete(key);
    cache.set(key, hit);
    return `<img class="ficon" src="${hit}" alt="">`;
  }
  if (!asked.has(key)) {
    want.set(key, { px, path: entry.path });
    queueFlush();
  }
  return null;
}

/** 记一张图标并维持两个表的上限（两个表按同一批进，淘汰也按同一批走）。 */
function remember(key: string, icon: string): void {
  cache.set(key, icon);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
    asked.delete(oldest);
  }
}

function queueFlush(): void {
  if (flushQueued) return;
  flushQueued = true;
  // 一拍之后发：一次重绘里的所有行（列表 + 图标视图）合并成一个请求。
  queueMicrotask(() => {
    flushQueued = false;
    void flush();
  });
}

/** 一次只发同尺寸的一批：调用方按视图模式传 px，两种尺寸混着也只是分两批发。 */
async function flush(): Promise<void> {
  if (inFlight > 0 || want.size === 0) return;
  const first = want.values().next().value;
  if (!first) return;
  const px = first.px;
  const batch: string[] = [];
  for (const [key, item] of want) {
    if (item.px !== px) continue;
    want.delete(key);
    asked.add(key);
    batch.push(item.path);
    if (batch.length >= BATCH) break;
  }
  inFlight += 1;
  try {
    const got = await ipc.bundleIcons(batch, px);
    let fresh = false;
    for (const item of got) {
      if (!item.icon) continue;
      remember(keyOf(px, item.path), item.icon);
      fresh = true;
    }
    if (fresh) listener();
  } catch {
    // 这一批退回主题图标：asked 已经记下，不再重问。
  } finally {
    inFlight -= 1;
    if (want.size) queueFlush();
  }
}
