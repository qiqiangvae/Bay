import { describe, expect, it } from 'vitest';
import { boxBetween, boxesHit, pickSelection, type Box } from '../src/marquee';

const box = (l: number, t: number, r: number, b: number): Box => ({ l, t, r, b });

describe('boxBetween', () => {
  it('反向拖也围出同一块', () => {
    expect(boxBetween({ x: 10, y: 40 }, { x: 4, y: 6 })).toEqual(box(4, 6, 10, 40));
    expect(boxBetween({ x: 4, y: 6 }, { x: 10, y: 40 })).toEqual(box(4, 6, 10, 40));
  });
});

describe('boxesHit', () => {
  const rects = new Map<string, Box>([
    ['a', box(0, 0, 100, 28)],
    ['b', box(0, 28, 100, 56)],
    ['c', box(0, 56, 100, 84)],
  ]);

  it('按列表顺序给出框到的键，交叉即算', () => {
    expect(boxesHit(['a', 'b', 'c'], rects, box(60, 10, 70, 40))).toEqual(['a', 'b']);
  });

  it('只是贴边不算框住', () => {
    expect(boxesHit(['a', 'b', 'c'], rects, box(60, 28, 70, 30))).toEqual(['b']);
    expect(boxesHit(['a', 'b', 'c'], rects, box(60, 0, 70, 0))).toEqual([]);
  });

  it('还没量到位置的键直接跳过', () => {
    expect(boxesHit(['a', 'zz'], rects, box(0, 0, 100, 100))).toEqual(['a']);
  });
});

describe('pickSelection', () => {
  const order = ['a', 'b', 'c', 'd', 'e', 'f'];

  it('空手起框：只有框到的', () => {
    expect([...pickSelection({ hits: ['c', 'd'], order, add: false, extend: false, base: new Set(['a']) })]).toEqual([
      'c',
      'd',
    ]);
  });

  it('⌘ 起框：并进已选中的', () => {
    const picked = pickSelection({ hits: ['c', 'd'], order, add: true, extend: false, base: new Set(['a', 'f']) });
    expect([...picked].sort()).toEqual(['a', 'c', 'd', 'f']);
  });

  it('⇧ 从锚点往下扩', () => {
    expect([...pickSelection({ hits: ['d', 'e'], order, anchor: 'b', add: false, extend: true, base: new Set() })]).toEqual([
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('⇧ 从锚点往上扩，框缩小也跟着缩', () => {
    expect([...pickSelection({ hits: ['a'], order, anchor: 'd', add: false, extend: true, base: new Set() })]).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect([...pickSelection({ hits: ['c'], order, anchor: 'd', add: false, extend: true, base: new Set() })]).toEqual([
      'c',
      'd',
    ]);
  });

  it('⇧ 没有锚点（或锚点已经不在列表里）退回普通框选', () => {
    expect([...pickSelection({ hits: ['c'], order, add: false, extend: true, base: new Set(['a']) })]).toEqual(['c']);
    expect([
      ...pickSelection({ hits: ['c'], order, anchor: 'gone', add: false, extend: true, base: new Set(['a']) }),
    ]).toEqual(['c']);
  });

  it('⌘ 和 ⇧ 一起按：按 ⇧ 算', () => {
    expect([
      ...pickSelection({ hits: ['b'], order, anchor: 'a', add: true, extend: true, base: new Set(['f']) }),
    ]).toEqual(['a', 'b']);
  });
});
