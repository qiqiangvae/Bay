import type { LayoutNode } from './types';

export function paneIds(node: LayoutNode | null | undefined, out: string[] = []): string[] {
  if (!node) return out;
  if (node.type === 'pane') {
    out.push(node.page);
    return out;
  }
  paneIds(node.a, out);
  paneIds(node.b, out);
  return out;
}

/** 把布局树里的某一枚叶子换成另一个页面（不在树里就原样返回）。 */
export function replaceLeaf(node: LayoutNode, from: string, to: string): LayoutNode {
  if (node.type === 'pane') return node.page === from ? { type: 'pane', page: to } : node;
  return { ...node, a: replaceLeaf(node.a, from, to), b: replaceLeaf(node.b, from, to) };
}

export function leafCount(node: LayoutNode): number {
  return node.type === 'pane' ? 1 : leafCount(node.a) + leafCount(node.b);
}

/** 面板区内多面板按叶子数均分：三层嵌套也是等宽的。 */
export function balance(node: LayoutNode): LayoutNode {
  if (node.type === 'pane') return node;
  const a = balance(node.a);
  const b = balance(node.b);
  const total = leafCount(a) + leafCount(b);
  return { ...node, ratio: leafCount(a) / total, a, b };
}

/** 拖拽分栏缝时的比例范围：两边都留出可点的宽度。 */
export const MIN_RATIO = 0.15;

const clampRatio = (ratio: number): number =>
  Math.min(1 - MIN_RATIO, Math.max(MIN_RATIO, ratio));

/**
 * 按下标路径改一棵切分的比例：`path` 是「从根到目标切分」每一步走 a 还是 b（空数组就是根）。
 * 拖拽按 DOM 上真实的嵌套位置算出路径，所以嵌套再深也改到正确的那一条缝。
 */
export function setRatio(node: LayoutNode, path: number[], ratio: number): LayoutNode {
  if (node.type !== 'split') return node;
  if (!path.length) return { ...node, ratio: clampRatio(ratio) };
  const [head, ...rest] = path;
  return head === 0 ? { ...node, a: setRatio(node.a, rest, ratio) } : { ...node, b: setRatio(node.b, rest, ratio) };
}

export function splitAt(node: LayoutNode, target: string, dir: 'row' | 'col', newPage: string): LayoutNode {
  if (node.type === 'pane') {
    if (node.page !== target) return node;
    return { type: 'split', dir, ratio: 0.5, a: { type: 'pane', page: target }, b: { type: 'pane', page: newPage } };
  }
  return { ...node, a: splitAt(node.a, target, dir, newPage), b: splitAt(node.b, target, dir, newPage) };
}

/**
 * 摘掉一个叶子面板。`next` 是同一面板区里的相邻面板：先序下一个（被摘的面板所在子树右侧的第一块），
 * 没有就取上一个。整个面板区只剩这一块时 `node` 为 null。
 */
export function removePane(node: LayoutNode, target: string): { node: LayoutNode | null; next: string | null } {
  if (node.type === 'pane') return node.page === target ? { node: null, next: null } : { node, next: null };
  if (paneIds(node.a).includes(target)) {
    const a = removePane(node.a, target);
    if (!a.node) return { node: node.b, next: paneIds(node.b)[0] };
    return { node: { ...node, a: a.node }, next: a.next };
  }
  if (paneIds(node.b).includes(target)) {
    const b = removePane(node.b, target);
    if (!b.node) {
      const before = paneIds(node.a);
      return { node: node.a, next: before[before.length - 1] };
    }
    return { node: { ...node, b: b.node }, next: b.next };
  }
  return { node, next: null };
}

/**
 * 互换两页的内容：结构、比例、滚动都不用碰（滚动与选中按 page id 存着，
 * 换内容时它们跟着页走，正是「这块面板到那边去了」的意思）。
 */
export function swapPages(node: LayoutNode, x: string, y: string): LayoutNode {
  if (node.type === 'pane') return { type: 'pane', page: node.page === x ? y : node.page === y ? x : node.page };
  return { ...node, a: swapPages(node.a, x, y), b: swapPages(node.b, x, y) };
}

/** 面板头拖动的落点：中间是互换，四边是停靠到目标那一侧。 */
export type PaneDrop = 'center' | 'left' | 'right' | 'top' | 'bottom';

const SIDE_DIR: Record<Exclude<PaneDrop, 'center'>, { dir: 'row' | 'col'; before: boolean }> = {
  left: { dir: 'row', before: true },
  right: { dir: 'row', before: false },
  top: { dir: 'col', before: true },
  bottom: { dir: 'col', before: false },
};

/**
 * 把 `page` 停靠到 `target` 的那一侧：先摘出来，再拆开目标那块插进去。
 * 摘出来之后目标可能只剩一块（原来它俩是邻居），这时插不插都是换位，所以照常算、交给调用方判「没动」。
 * 树不合法（源不在树里）时返回 null。
 */
export function dockPane(node: LayoutNode, page: string, target: string, drop: PaneDrop): LayoutNode | null {
  if (drop === 'center') return page === target ? null : swapPages(node, page, target);
  const rest = removePane(node, page).node;
  if (!rest || page === target) return null;
  const side = SIDE_DIR[drop];
  const at = (sub: LayoutNode): LayoutNode => {
    if (sub.type === 'pane') {
      if (sub.page !== target) return sub;
      const leaf: LayoutNode = { type: 'pane', page };
      return { type: 'split', dir: side.dir, ratio: 0.5, a: side.before ? leaf : sub, b: side.before ? sub : leaf };
    }
    return { ...sub, a: at(sub.a), b: at(sub.b) };
  };
  return balance(at(rest));
}

/**
 * 一个落点到底改没改东西：换了内容、或者每块面板的位置 / 大小有变化才算。
 * 拿来挡「原地放回」——几何一样的那种落点不该亮预览，也不该吃掉一次点击。
 */
export function layoutMoved(before: LayoutNode, after: LayoutNode): boolean {
  const a = paneGeometry(before);
  const b = paneGeometry(after);
  if (a.size !== b.size) return true;
  for (const [page, box] of a) {
    const other = b.get(page);
    if (!other) return true;
    if (
      Math.abs(other.x - box.x) > 0.001 ||
      Math.abs(other.y - box.y) > 0.001 ||
      Math.abs(other.w - box.w) > 0.001 ||
      Math.abs(other.h - box.h) > 0.001
    ) {
      return true;
    }
  }
  return false;
}

type Box = { x: number; y: number; w: number; h: number };

function paneGeometry(node: LayoutNode, box: Box = { x: 0, y: 0, w: 1, h: 1 }, out = new Map<string, Box>()): Map<string, Box> {
  if (node.type === 'pane') {
    out.set(node.page, box);
    return out;
  }
  const r = node.ratio;
  if (node.dir === 'row') {
    paneGeometry(node.a, { ...box, w: box.w * r }, out);
    paneGeometry(node.b, { ...box, x: box.x + box.w * r, w: box.w * (1 - r) }, out);
  } else {
    paneGeometry(node.a, { ...box, h: box.h * r }, out);
    paneGeometry(node.b, { ...box, y: box.y + box.h * r, h: box.h * (1 - r) }, out);
  }
  return out;
}

export function remap(node: LayoutNode, map: Record<string, string>): LayoutNode {
  if (node.type === 'pane') return { type: 'pane', page: map[node.page] ?? node.page };
  return { ...node, a: remap(node.a, map), b: remap(node.b, map) };
}

/**
 * 校验一棵从 state.json 读回的面板树：页面必须合法、且在整个工作区里只出现一次（`seen` 跨面板区共用）；
 * 单面板的切分折叠掉，比例按叶子数重算；整棵无效时返回 null。
 */
export function cleanLayoutNode(value: unknown, valid: Set<string>, seen: Set<string>): LayoutNode | null {
  if (!value || typeof value !== 'object') return null;
  const node = value as Record<string, unknown>;
  if (node.type === 'pane') {
    const page = node.page;
    if (typeof page !== 'string' || !valid.has(page) || seen.has(page)) return null;
    seen.add(page);
    return { type: 'pane', page };
  }
  if (node.type === 'split') {
    const a = cleanLayoutNode(node.a, valid, seen);
    const b = cleanLayoutNode(node.b, valid, seen);
    if (!a && !b) return null;
    if (!a) return b;
    if (!b) return a;
    const dir = node.dir === 'col' ? 'col' : 'row';
    const ratio = typeof node.ratio === 'number' ? clampRatio(node.ratio) : 0.5;
    return { type: 'split', dir, ratio, a, b };
  }
  return null;
}

/**
 * 校验从 state.json 读回的面板区列表：每个面板区里的页面必须合法、且在整个工作区里只出现一次；
 * 单面板的切分折叠掉，空面板区丢弃，比例按叶子数重算。结果为空时退回只有 `fallback` 的单面板区。
 */
export function normalizeGroups(raw: unknown, valid: Set<string>, fallback: string): LayoutNode[] {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const seen = new Set<string>();
  const groups: LayoutNode[] = [];
  for (const item of list) {
    const group = cleanLayoutNode(item, valid, seen);
    // 拖拽过的比例要活过重启：结构没变就照存下来的用，只在结构变化时由 balance 重新均分。
    if (group) groups.push(group);
  }
  return groups.length ? groups : [{ type: 'pane', page: fallback }];
}
