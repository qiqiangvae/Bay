import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { describe, expect, it } from 'vitest';
import { markdownDecorations, pointerLineField } from '../src/mddeco';

const DOC = ['# 一级标题', '', '普通段落里 **加粗**、*斜体* 与 `代码`。', '', '> 引用一行'].join('\n');

type Marker = { text: string; open: boolean };

/** 只取「标记」那类装饰（收起的/露出的），行装饰不在这个测试的关注范围里。 */
function markersOf(state: EditorState, rendered = false): Marker[] {
  const set = markdownDecorations(state, [{ from: 0, to: state.doc.length }], rendered);
  const out: Marker[] = [];
  for (let iter = set.iter(); iter.value; iter.next()) {
    const cls = iter.value.spec.class as string | undefined;
    if (cls !== 'cm-mark-open' && cls !== 'cm-mark-hidden') continue;
    out.push({ text: state.sliceDoc(iter.from, iter.to), open: cls === 'cm-mark-open' });
  }
  return out;
}

function stateAt(cursor: number): EditorState {
  return EditorState.create({
    doc: DOC,
    selection: { anchor: cursor },
    extensions: [markdown({ base: markdownLanguage }), pointerLineField],
  });
}

const markers = (cursor: number, rendered = false): Marker[] => markersOf(stateAt(cursor), rendered);

/** 一段文字里的第 n 个字的位置（中文按 UTF-16 一个单位算，这里够用）。 */
function pos(needle: string, offset: number): number {
  const at = DOC.indexOf(needle);
  expect(at).toBeGreaterThan(-1);
  return at + offset;
}

describe('markdown 标记的露出粒度', () => {
  it('光标压在加粗正文里：整行的行内标记都收着，只有加粗是加粗', () => {
    const list = markers(pos('加粗', 1));
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((marker) => !marker.open)).toBe(true);
  });

  it('光标贴着开口的 **：只露这一颗，收尾那颗与别处都收着', () => {
    const list = markers(pos('加粗', -2));
    expect(list.filter((marker) => marker.open)).toEqual([{ text: '**', open: true }]);
  });

  it('预览态一颗都不露', () => {
    expect(markers(pos('加粗', 1), true).every((marker) => !marker.open)).toBe(true);
  });

  it('行级标记按行：光标在标题行里，# 露；光标挪到段落行，# 收起', () => {
    const onHeading = markers(1).filter((marker) => marker.text.startsWith('#'));
    expect(onHeading).toEqual([{ text: '# ', open: true }]);
    const offHeading = markers(pos('普通段落', 2)).filter((marker) => marker.text.startsWith('#'));
    expect(offHeading).toEqual([{ text: '# ', open: false }]);
  });
});

describe('鼠标点一下露源码', () => {
  it('点进段落：这一行的行内标记全露，包括没被光标压住的那几颗', () => {
    const clicked = stateAt(0).update({
      selection: { anchor: pos('普通段落', 2) },
      userEvent: 'select.pointer',
    }).state;
    const list = markersOf(clicked);
    expect(list.filter((marker) => marker.open).map((marker) => marker.text)).toEqual(['**', '**', '*', '*', '`', '`']);
  });

  it('一打字就收回去，回到行内即时渲染', () => {
    const clicked = stateAt(0).update({
      selection: { anchor: pos('普通段落', 2) },
      userEvent: 'select.pointer',
    }).state;
    const typed = clicked.update({ changes: { from: pos('普通段落', 2), insert: 'X' }, userEvent: 'input' }).state;
    expect(markersOf(typed).every((marker) => !marker.open)).toBe(true);
  });

  it('改用键盘挪光标也收回去', () => {
    const clicked = stateAt(0).update({
      selection: { anchor: pos('普通段落', 2) },
      userEvent: 'select.pointer',
    }).state;
    const moved = clicked.update({ selection: { anchor: pos('普通段落', 4) }, userEvent: 'select' }).state;
    expect(markersOf(moved).every((marker) => !marker.open)).toBe(true);
  });
});
