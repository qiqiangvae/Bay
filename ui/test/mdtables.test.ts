import { EditorState, type Text } from '@codemirror/state';
import { EditorView, type DecorationSet } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { tableField } from '../src/mdtables';

const DOC = ['# 标题', '', '| 事件 | 做法 |', '| --- | --- |', '| 停 800ms | 存盘 |', '', '尾巴'].join('\n');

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

function at(doc: Text, line: number, offset = 0): number {
  return doc.line(line).from + offset;
}

describe('tableField', () => {
  it('实时态：整段表格换成一块块级装饰', () => {
    const state = EditorState.create({ doc: DOC, extensions: [tableField(false)] });
    const list = blocks(state);
    expect(list).toEqual([{ from: at(state.doc, 3), to: at(state.doc, 5, state.doc.line(5).length), block: true }]);
  });

  it('实时态：光标进表就撤掉装饰，露出源码', () => {
    const state = EditorState.create({
      doc: DOC,
      selection: { anchor: at(EditorState.create({ doc: DOC }).doc, 5) },
      extensions: [tableField(false)],
    });
    expect(blocks(state)).toEqual([]);
  });

  it('预览态只读：光标在表里也照样渲染', () => {
    const state = EditorState.create({
      doc: DOC,
      selection: { anchor: at(EditorState.create({ doc: DOC }).doc, 5) },
      extensions: [tableField(true)],
    });
    expect(blocks(state)).toHaveLength(1);
  });

  it('改完正文重新扫表：表格被删掉后不再有装饰', () => {
    let state = EditorState.create({ doc: DOC, extensions: [tableField(false)] });
    state = state.update({ changes: { from: at(state.doc, 3), to: at(state.doc, 6) } }).state;
    expect(blocks(state)).toEqual([]);
  });
});
