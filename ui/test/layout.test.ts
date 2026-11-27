import { describe, expect, it } from 'vitest';
import { normalize, paneIds, remap, removeAt, replaceAt, splitAt } from '../src/layout';
import type { LayoutNode } from '../src/types';

const pane = (id: string): LayoutNode => ({ type: 'pane', page: id });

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
    expect(removeAt(tree, 'a')).toEqual(pane('b'));
    expect(removeAt(tree, 'b')).toEqual(pane('a'));
    expect(removeAt(tree, 'missing')).toEqual(tree);
  });

  it('collapses deep nested trees to a leaf', () => {
    let tree: LayoutNode = pane('a');
    tree = splitAt(tree, 'a', 'row', 'b');
    tree = splitAt(tree, 'b', 'col', 'c');
    expect(removeAt(removeAt(tree, 'a')!, 'b')).toEqual(pane('c'));
  });

  it('replaces a leaf page in place', () => {
    const tree = splitAt(pane('a'), 'a', 'row', 'b');
    expect(paneIds(replaceAt(tree, 'a', 'z'))).toEqual(['z', 'b']);
  });

  it('remaps page ids when duplicating', () => {
    const tree = splitAt(pane('a'), 'a', 'row', 'b');
    expect(paneIds(remap(tree, { a: 'x', b: 'y' }))).toEqual(['x', 'y']);
  });

  it('normalizes invalid trees', () => {
    const valid = new Set(['a', 'b', 'c']);
    expect(paneIds(normalize({ type: 'pane', page: 'nope' }, valid, 4, 'a'))).toEqual(['a']);
    expect(paneIds(normalize(null, valid, 4, 'a'))).toEqual(['a']);
    const duplicated = { type: 'split', dir: 'row', ratio: 0.5, a: pane('a'), b: pane('a') };
    expect(paneIds(normalize(duplicated, valid, 4, 'a'))).toEqual(['a']);
    const capped = splitAt(splitAt(pane('a'), 'a', 'row', 'b'), 'b', 'row', 'c');
    expect(paneIds(normalize(capped, valid, 2, 'a'))).toHaveLength(2);
  });

  it('keeps a valid ratio and falls back to 0.5 for garbage', () => {
    const good = normalize({ type: 'split', dir: 'col', ratio: 0.3, a: pane('a'), b: pane('b') }, new Set(['a', 'b']), 4, 'a');
    expect((good as Extract<LayoutNode, { type: 'split' }>).ratio).toBe(0.3);
    expect((good as Extract<LayoutNode, { type: 'split' }>).dir).toBe('col');
    const bad = normalize({ type: 'split', dir: 'diagonal', ratio: 9, a: pane('a'), b: pane('b') }, new Set(['a', 'b']), 4, 'a');
    expect((bad as Extract<LayoutNode, { type: 'split' }>).ratio).toBe(0.5);
  });
});
