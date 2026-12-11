import { EditorState } from '@codemirror/state';
import { EditorView, type DecorationSet } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { frontMatterField } from '../src/editor/md/mdfront';

const DOC = ['---', 'title: 周报', 'tags: [a, b]', '---', '', '# 正文'].join('\n');

function blocks(state: EditorState): { from: number; to: number; block: boolean }[] {
  const sets = state.facet(EditorView.decorations).filter((set): set is DecorationSet => typeof set !== 'function');
  const out: { from: number; to: number; block: boolean }[] = [];
  for (const set of sets) {
    for (let iter = set.iter(); iter.value; iter.next()) {
      out.push({ from: iter.from, to: iter.to, block: !!iter.value.spec.block });
    }
  }
  return out;
}

const stateAt = (cursor: number, rendered: boolean, slack = false): EditorState =>
  EditorState.create({ doc: DOC, selection: { anchor: cursor }, extensions: [frontMatterField(rendered, slack)] });

describe('frontMatterField', () => {
  it('预览态整块换成一张卡片（含四个 `---` 行与中间两行）', () => {
    const state = stateAt(0, true);
    expect(blocks(state)).toEqual([{ from: 0, to: state.doc.line(4).to, block: true }]);
  });

  it('实时态光标在 front matter 里就露源码', () => {
    expect(blocks(stateAt(3, false))).toEqual([]);
  });

  it('实时态光标挪到正文里就把卡片换回来', () => {
    expect(blocks(stateAt(DOC.length, false))).toHaveLength(1);
  });

  it('实时态：点卡片时被吸到卡片下一行（空行）的光标也算在里面，不翻成源码', () => {
    expect(blocks(stateAt(DOC.indexOf('\n\n') + 1, false, true))).toEqual([]);
    expect(blocks(stateAt(DOC.indexOf('\n\n') + 2, false, true))).toHaveLength(1);
  });

  it('没有 front matter 的文件不装饰', () => {
    const plain = EditorState.create({ doc: '# 标题\n\n正文', extensions: [frontMatterField(true)] });
    expect(blocks(plain)).toEqual([]);
  });

  it('第一行不是 `---` 的文档不算 front matter', () => {
    const body = EditorState.create({ doc: '前言\n---\ntitle: x\n---', extensions: [frontMatterField(true)] });
    expect(blocks(body)).toEqual([]);
  });
});
