import { describe, expect, it } from 'vitest';
import { MIN_RATIO, balance, leafCount, normalizeGroups, paneIds, remap, removePane, setRatio, splitAt } from '../src/layout';
import type { LayoutNode } from '../src/types';

const pane = (id: string): LayoutNode => ({ type: 'pane', page: id });
const split = (a: LayoutNode, b: LayoutNode, dir: 'row' | 'col' = 'row'): LayoutNode => ({
  type: 'split',
  dir,
  ratio: 0.5,
  a,
  b,
});

describe('layout tree', () => {
  it('splits the target leaf and keeps sibling order', () => {
    const tree = splitAt(pane('a'), 'a', 'row', 'b');
    expect(tree).toEqual({ type: 'split', dir: 'row', ratio: 0.5, a: pane('a'), b: pane('b') });
    expect(paneIds(tree)).toEqual(['a', 'b']);
  });

  it('splits nested leaves without touching others', () => {
    const tree = splitAt(splitAt(pane('a'), 'a', 'row', 'b'), 'b', 'col', 'c');
    expect(paneIds(tree)).toEqual(['a', 'b', 'c']);
    const nested = tree as Extract<LayoutNode, { type: 'split' }>;
    expect(nested.a).toEqual(pane('a'));
  });

  it('removes a leaf and promotes its sibling', () => {
    const tree = splitAt(pane('a'), 'a', 'row', 'b');
    expect(removePane(tree, 'a').node).toEqual(pane('b'));
    expect(removePane(tree, 'b').node).toEqual(pane('a'));
    expect(removePane(tree, 'missing').node).toEqual(tree);
  });

  it('collapses deep nested trees to a leaf', () => {
    let tree: LayoutNode = pane('a');
    tree = splitAt(tree, 'a', 'row', 'b');
    tree = splitAt(tree, 'b', 'col', 'c');
    expect(removePane(removePane(tree, 'a').node!, 'b').node).toEqual(pane('c'));
  });

  it('returns the adjacent pane after a removal: next in pre-order, else the previous one', () => {
    // a | (b / c)：摘掉 b，同区相邻的是 c（先序下一个）；摘掉 c，相邻的是 b（没有下一个就上一个）。
    const tree = splitAt(splitAt(pane('a'), 'a', 'row', 'b'), 'b', 'col', 'c');
    expect(removePane(tree, 'b').next).toBe('c');
    expect(removePane(tree, 'c').next).toBe('b');
    expect(removePane(tree, 'a').next).toBe('b');
    // 只有一个面板时没有相邻面板，返回 null，由调用方决定下一块面板区。
    expect(removePane(pane('a'), 'a')).toEqual({ node: null, next: null });
  });

  it('remaps page ids when duplicating', () => {
    const tree = splitAt(pane('a'), 'a', 'row', 'b');
    expect(paneIds(remap(tree, { a: 'x', b: 'y' }))).toEqual(['x', 'y']);
  });
});

describe('面板区等分', () => {
  it('counts leaves and spreads the ratio by leaf count', () => {
    expect(leafCount(pane('a'))).toBe(1);
    // 三层：a | (b / c) 里 a 占 1/3，(b/c) 占 2/3；再往下 b / c 各一半。
    const tree = balance(splitAt(splitAt(pane('a'), 'a', 'row', 'b'), 'b', 'col', 'c'));
    const root = tree as Extract<LayoutNode, { type: 'split' }>;
    expect(root.ratio).toBeCloseTo(1 / 3);
    const right = root.b as Extract<LayoutNode, { type: 'split' }>;
    expect(right.ratio).toBeCloseTo(0.5);
  });

  it('keeps a dragged ratio across reload, clamped to the draggable range', () => {
    const tree = normalizeGroups([{ type: 'split', dir: 'row', ratio: 0.32, a: pane('a'), b: pane('b') }], new Set(['a', 'b']), 'a');
    expect((tree[0] as Extract<LayoutNode, { type: 'split' }>).ratio).toBeCloseTo(0.32);
    const wild = normalizeGroups([{ type: 'split', dir: 'row', ratio: 0.99, a: pane('a'), b: pane('b') }], new Set(['a', 'b']), 'a');
    expect((wild[0] as Extract<LayoutNode, { type: 'split' }>).ratio).toBeCloseTo(1 - MIN_RATIO);
  });

  it('setRatio 按路径改到那一条缝，并夹在可拖范围里', () => {
    const tree = balance(splitAt(splitAt(pane('a'), 'a', 'row', 'b'), 'b', 'col', 'c'));
    const root = setRatio(tree, [], 0.4) as Extract<LayoutNode, { type: 'split' }>;
    expect(root.ratio).toBeCloseTo(0.4);
    // 右边那条（b / c）走的是 b 分支：路径 [1]。
    expect((root.b as Extract<LayoutNode, { type: 'split' }>).ratio).toBeCloseTo(0.5);
    expect(((setRatio(tree, [1], 0.7) as Extract<LayoutNode, { type: 'split' }>).b as Extract<LayoutNode, { type: 'split' }>).ratio).toBeCloseTo(0.7);
    expect((setRatio(tree, [], 0.01) as Extract<LayoutNode, { type: 'split' }>).ratio).toBeCloseTo(MIN_RATIO);
  });
});

describe('normalizeGroups', () => {
  const valid = new Set(['a', 'b', 'c']);

  it('keeps panels in separate, balanced panel areas', () => {
    const groups = normalizeGroups([pane('a'), split(pane('b'), pane('c'))], valid, 'a');
    expect(groups.map((group) => paneIds(group))).toEqual([['a'], ['b', 'c']]);
  });

  it('drops pages that show up twice or do not exist', () => {
    const groups = normalizeGroups([split(pane('a'), pane('nope')), split(pane('a'), pane('b'))], valid, 'a');
    expect(groups.map((group) => paneIds(group))).toEqual([['a'], ['b']]);
  });

  it('accepts a legacy single tree and falls back to one panel area', () => {
    expect(paneIds(normalizeGroups(split(pane('a'), pane('b')), valid, 'a')[0])).toEqual(['a', 'b']);
    expect(paneIds(normalizeGroups(null, valid, 'a')[0])).toEqual(['a']);
    expect(normalizeGroups([], valid, 'a')).toHaveLength(1);
  });

  it('collapses single-leaf splits and drops empty panel areas', () => {
    const groups = normalizeGroups(
      [{ type: 'split', dir: 'col', ratio: 0.5, a: pane('a'), b: { type: 'split', dir: 'row', ratio: 0.5, a: null, b: null } }, { type: 'pane', page: 'missing' }],
      valid,
      'a',
    );
    expect(groups).toEqual([{ type: 'pane', page: 'a' }]);
  });
});
