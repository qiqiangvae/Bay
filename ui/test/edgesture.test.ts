import { EditorSelection, EditorState, type SelectionRange } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { boundaryHead, cjkWordAt, type BoundaryView } from '../src/edgesture';

/** 假视图：`moveToLineBoundary` 给出「已经被撑高的行算歪了」的结果，看夹取能不能兜住。 */
function fakeView(doc: string, cursor: number, buggy: number): BoundaryView {
  const state = EditorState.create({ doc, selection: { anchor: cursor } });
  return {
    state,
    moveToLineBoundary(_range: SelectionRange, forward: boolean): SelectionRange {
      return EditorSelection.cursor(forward ? buggy : buggy, forward ? 1 : -1);
    },
  };
}

const lineOf = (doc: string, pos: number): { from: number; to: number } => {
  const line = EditorState.create({ doc }).doc.lineAt(pos);
  return { from: line.from, to: line.to };
};

describe('Home / End 夹在当前行', () => {
  const DOC = '# 标题\n正文一行';

  it('往前按 End 落到下一行开头：夹回本行行尾', () => {
    const view = fakeView(DOC, 0, DOC.indexOf('\n') + 1);
    expect(boundaryHead(view, EditorSelection.cursor(0), true).head).toBe(lineOf(DOC, 0).to);
  });

  it('往后按 Home 落到上一行行尾：夹回本行行首', () => {
    const from = DOC.indexOf('正文');
    const view = fakeView(DOC, from, from - 1);
    expect(boundaryHead(view, EditorSelection.cursor(from), false).head).toBe(from);
  });

  it('拐进另一行的那次不动它', () => {
    const from = DOC.indexOf('正文');
    const view = fakeView(DOC, from, 2);
    // 落在下一行行首时方向是对的（往后），但行号不对——夹回来。
    expect(boundaryHead(view, EditorSelection.cursor(from), false).head).toBe(from);
  });

  it('行首有缩进时先跳到第一个非空白字，再按一次才到行首', () => {
    const doc = '  正文';
    const view = fakeView(doc, 3, 0);
    expect(boundaryHead(view, EditorSelection.cursor(3), false).head).toBe(2);
    expect(boundaryHead(view, EditorSelection.cursor(2), false).head).toBe(0);
  });

  it('方向不对（往前的算出比光标更靠前的位置）也夹回行尾', () => {
    const doc = '第一行\n第二行';
    const at = doc.indexOf('第二行');
    const view = fakeView(doc, at + 1, at);
    expect(boundaryHead(view, EditorSelection.cursor(at + 1), true).head).toBe(doc.length);
  });
});

describe('双击中文按词选', () => {
  // ICU 的分词口径各版本有出入（「这是」可能算一个词、也可能是两个字），所以这里只钉
  // 不变的部分：落在词边界上、包住点中的那颗字、不跨标点，也不整句吞掉。
  const TEXT = '中文分词，看看效果';
  for (let at = 0; at < TEXT.length; at++) {
    if (TEXT[at] === '，') continue;
    it(`点第 ${at} 颗字选到词边界`, () => {
      const word = cjkWordAt(TEXT, at);
      expect(word).not.toBeNull();
      expect(word!.from <= at && at < word!.to).toBe(true);
      expect(TEXT.slice(word!.from, word!.to)).not.toContain('，');
      expect(word!.to - word!.from).toBeLessThan(TEXT.length);
    });
  }

  it('整段只有一个词时选整段', () => {
    expect(cjkWordAt('中文', 1)).toEqual({ from: 0, to: 2 });
  });

  it('拉丁词不接管，交回 CodeMirror', () => {
    expect(cjkWordAt('hello world', 2)).toBeNull();
  });

  it('标点不接管', () => {
    expect(cjkWordAt('正文。', 2)).toBeNull();
  });

  it('越界与空行返回 null', () => {
    expect(cjkWordAt('正文', 5)).toBeNull();
    expect(cjkWordAt('', 0)).toBeNull();
  });
});
