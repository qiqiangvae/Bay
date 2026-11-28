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
