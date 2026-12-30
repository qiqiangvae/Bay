import { describe, expect, it } from 'vitest';
import { gridRect, gridStep } from '../src/gridnav';

// 4 列 10 条：0..3 / 4..7 / 8,9（末行不满）。
describe('gridStep 竖直', () => {
  it('首行 ↓ 保持列号换到下一行', () => {
    expect(gridStep(1, 1, 0, 4, 10)).toBe(5);
  });

  it('首行 ↑ 不越界', () => {
    expect(gridStep(1, -1, 0, 4, 10)).toBe(1);
  });

  it('末行不满时 ↓ 落到该行最近的一项', () => {
    expect(gridStep(7, 1, 0, 4, 10)).toBe(9);
    expect(gridStep(3, 1, 0, 2, 5)).toBe(4);
  });

  it('从末行不满的位置 ↑ 回到上一行同列', () => {
    expect(gridStep(9, -1, 0, 4, 10)).toBe(5);
  });

  it('宽屏只有一列时上下就是逐条前后移动', () => {
    expect(gridStep(2, 1, 0, 1, 5)).toBe(3);
    expect(gridStep(2, -1, 0, 1, 5)).toBe(1);
  });

  it('列数变化后按新列数换行', () => {
    expect(gridStep(1, 1, 0, 6, 20)).toBe(7);
    expect(gridStep(1, 1, 0, 3, 20)).toBe(4);
  });
});

describe('gridStep 水平', () => {
  it('行尾 → 落到下一行行首', () => {
    expect(gridStep(3, 0, 1, 4, 10)).toBe(4);
  });

  it('行首 ← 绕到该行行尾', () => {
    expect(gridStep(4, 0, -1, 4, 10)).toBe(7);
    expect(gridStep(0, 0, -1, 4, 10)).toBe(3);
  });

  it('末行不满时行首 ← 落到末项', () => {
    expect(gridStep(8, 0, -1, 4, 10)).toBe(9);
  });

  it('最后一条再 → 停在原地', () => {
    expect(gridStep(9, 0, 1, 4, 10)).toBe(9);
  });

  it('单列时 ←→ 只换到相邻一条', () => {
    expect(gridStep(2, 0, -1, 1, 5)).toBe(2);
    expect(gridStep(2, 0, 1, 1, 5)).toBe(3);
  });
});

describe('gridRect 矩形扩选', () => {
  it('锚点与目标围成矩形块', () => {
    expect(gridRect(1, 6, 4, 12)).toEqual([1, 2, 5, 6]);
  });

  it('末行不满只取存在的格', () => {
    expect(gridRect(0, 9, 4, 10)).toEqual([0, 1, 4, 5, 8, 9]);
    expect(gridRect(6, 9, 4, 10)).toEqual([5, 6, 9]);
  });

  it('锚点在下方也能围', () => {
    expect(gridRect(6, 1, 4, 12)).toEqual([1, 2, 5, 6]);
  });

  it('同一格只有它自己', () => {
    expect(gridRect(3, 3, 4, 10)).toEqual([3]);
  });
});