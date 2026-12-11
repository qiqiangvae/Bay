import { EditorState, type Text, type TransactionSpec } from '@codemirror/state';
import { EditorView, type DecorationSet } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { insertRowBelow, tableField } from '../src/editor/md/mdtables';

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

describe('表格跟着正文改动走', () => {
  it('在表格前面插入一行，装饰整体后移且表格还在', () => {
    let state = EditorState.create({ doc: DOC, extensions: [tableField(true)] });
    const before = blocks(state)[0];
    const insert = '开头一行\n';
    state = state.update({ changes: { from: 0, insert } }).state;
    const after = blocks(state)[0];
    expect(after).toEqual({ from: before.from + insert.length, to: before.to + insert.length, block: true });
  });

  it('新的管道行带出一张新表（改动里有 `|` 就重扫）', () => {
    let state = EditorState.create({ doc: '普通段落\n', extensions: [tableField(true)] });
    expect(blocks(state)).toEqual([]);
    state = state.update({ changes: { from: state.doc.length, insert: '\n| a | b |\n| --- | --- |\n| 1 | 2 |' } }).state;
    expect(blocks(state)).toHaveLength(1);
  });

  it('front matter 里的管道行不算表', () => {
    const doc = '---\ntitle: 一\nlist: |\n---\n\n正文';
    let state = EditorState.create({ doc, extensions: [tableField(true)] });
    expect(blocks(state)).toEqual([]);
    // 在 front matter 后面补一张真表才该出现。
    state = state.update({ changes: { from: doc.length, insert: '\n| a | b |\n| --- | --- |' } }).state;
    expect(blocks(state)).toHaveLength(1);
  });
});

describe('⌘↵ 补一行', () => {
  // 结构命令只读文档、只派发事务，所以喂一个假视图就够，不必起真的 EditorView。
  const host = (doc: string, line: number) => {
    const fake = {
      state: EditorState.create({ doc, selection: { anchor: EditorState.create({ doc }).doc.line(line).from + 1 } }),
      dispatch: (spec: TransactionSpec) => {
        fake.state = fake.state.update(spec).state;
      },
    };
    return fake;
  };
  const lines = (state: EditorState) => state.doc.toString().split('\n');

  it('光标在表体行：补在它下面', () => {
    const fake = host(DOC, 5);
    expect(insertRowBelow(fake)).toBe(true);
    expect(lines(fake.state)).toEqual(['# 标题', '', '| 事件 | 做法 |', '| --- | --- |', '| 停 800ms | 存盘 |', '|  |  |', '', '尾巴']);
  });

  it('光标在表头：补在第一行表体之前', () => {
    const fake = host(DOC, 3);
    expect(insertRowBelow(fake)).toBe(true);
    expect(lines(fake.state)).toEqual(['# 标题', '', '| 事件 | 做法 |', '| --- | --- |', '|  |  |', '| 停 800ms | 存盘 |', '', '尾巴']);
  });

  it('不在表里就不接管，文档不动', () => {
    const fake = host(DOC, 1);
    expect(insertRowBelow(fake)).toBe(false);
    expect(fake.state.doc.toString()).toBe(DOC);
  });
});
