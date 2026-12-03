import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { dragHold, holdField, imeHold, isHeld } from '../src/edhold';

function holdOf(...effects: ReturnType<typeof imeHold.of>[]): number {
  const state = EditorState.create({ doc: '正文', extensions: [holdField] });
  return state.update({ effects }).state.field(holdField);
}

describe('装饰重建的冻结位', () => {
  it('没挂着的时候不冻结', () => {
    expect(isHeld(holdOf())).toBe(false);
    expect(isHeld(undefined)).toBe(false);
  });

  it('组字中、指针按着都算冻结', () => {
    expect(isHeld(holdOf(imeHold.of(true)))).toBe(true);
    expect(isHeld(holdOf(dragHold.of(true)))).toBe(true);
  });

  it('组字结束不该顺带解掉拖选那一位', () => {
    const both = holdOf(imeHold.of(true), dragHold.of(true), imeHold.of(false));
    expect(isHeld(both)).toBe(true);
    expect(both).toBe(2);
  });

  it('两个都放掉才回到不冻结', () => {
    const hold = holdOf(imeHold.of(true), dragHold.of(true), imeHold.of(false), dragHold.of(false));
    expect(isHeld(hold)).toBe(false);
  });
});
