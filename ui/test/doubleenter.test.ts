import { describe, expect, it } from 'vitest';
import { createDoubleEnter } from '../src/doubleenter';

const MS = 500;

describe('createDoubleEnter', () => {
  it('第一下只点亮，窗口内第二下才算发送', () => {
    const d = createDoubleEnter(MS);
    expect(d.key('Enter', 1000, false)).toBe('arm');
    expect(d.armed).toBe(true);
    expect(d.key('Enter', 1300, false)).toBe('send');
    expect(d.armed).toBe(false);
  });

  it('两下隔得太久：都算各自的第一下，不发送', () => {
    const d = createDoubleEnter(MS);
    expect(d.key('Enter', 1000, false)).toBe('arm');
    expect(d.key('Enter', 1600, false)).toBe('arm');
    expect(d.armed).toBe(true);
  });

  it('窗口边界上的第二下仍然算发送', () => {
    const d = createDoubleEnter(MS);
    d.key('Enter', 1000, false);
    expect(d.key('Enter', 1500, false)).toBe('send');
  });

  it('别的键打断待确认，下一记 ⏎ 重新从第一下算', () => {
    const d = createDoubleEnter(MS);
    d.key('Enter', 1000, false);
    d.other();
    expect(d.armed).toBe(false);
    expect(d.key('Enter', 1100, false)).toBe('arm');
  });

  it('输入法组合中的 ⏎ 放行，既不点亮也不发送', () => {
    const d = createDoubleEnter(MS);
    expect(d.key('Enter', 1000, true)).toBe('pass');
    expect(d.armed).toBe(false);
  });

  it('非 ⏎ 的键不参与判定', () => {
    const d = createDoubleEnter(MS);
    expect(d.key('a', 1000, false)).toBe('pass');
    expect(d.armed).toBe(false);
  });

  it('发完之后再按 ⏎ 重新从第一下算', () => {
    const d = createDoubleEnter(MS);
    d.key('Enter', 1000, false);
    expect(d.key('Enter', 1100, false)).toBe('send');
    d.reset();
    expect(d.key('Enter', 1200, false)).toBe('arm');
  });
});
