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

export function splitAt(node: LayoutNode, target: string, dir: 'row' | 'col', newPage: string): LayoutNode {
  if (node.type === 'pane') {
    if (node.page !== target) return node;
    return { type: 'split', dir, ratio: 0.5, a: { type: 'pane', page: target }, b: { type: 'pane', page: newPage } };
  }
  return { ...node, a: splitAt(node.a, target, dir, newPage), b: splitAt(node.b, target, dir, newPage) };
}

export function replaceAt(node: LayoutNode, target: string, newPage: string): LayoutNode {
  if (node.type === 'pane') return node.page === target ? { type: 'pane', page: newPage } : node;
  return { ...node, a: replaceAt(node.a, target, newPage), b: replaceAt(node.b, target, newPage) };
}

export function removeAt(node: LayoutNode, target: string): LayoutNode | null {
  if (node.type === 'pane') return node.page === target ? null : node;
  const a = removeAt(node.a, target);
  const b = removeAt(node.b, target);
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  return { ...node, a, b };
}

export function remap(node: LayoutNode, map: Record<string, string>): LayoutNode {
  if (node.type === 'pane') return { type: 'pane', page: map[node.page] ?? node.page };
  return { ...node, a: remap(node.a, map), b: remap(node.b, map) };
}

function ratioOf(value: unknown): number {
  return typeof value === 'number' && value > 0.05 && value < 0.95 ? value : 0.5;
}

/**
 * 校验从 state.json 读回的布局树：只保留合法且不重复的页面，超出上限的叶子丢弃，
 * 单叶子切分折叠。结果为空时退回 `fallback` 单面板。
 */
export function normalize(node: unknown, valid: Set<string>, maxPanes: number, fallback: string): LayoutNode {
  const seen = new Set<string>();
  const limit = Math.max(1, maxPanes);

  const clean = (raw: unknown): LayoutNode | null => {
    if (!raw || typeof raw !== 'object') return null;
    const value = raw as Record<string, unknown>;
    if (value.type === 'pane') {
      const page = value.page;
      if (typeof page !== 'string' || !valid.has(page) || seen.has(page) || seen.size >= limit) return null;
      seen.add(page);
      return { type: 'pane', page };
    }
    if (value.type === 'split') {
      const a = clean(value.a);
      const b = clean(value.b);
      if (!a && !b) return null;
      if (!a) return b;
      if (!b) return a;
      const dir = value.dir === 'col' ? 'col' : 'row';
      return { type: 'split', dir, ratio: ratioOf(value.ratio), a, b };
    }
    return null;
  };

  return clean(node) ?? { type: 'pane', page: fallback };
}
