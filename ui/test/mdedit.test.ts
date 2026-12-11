import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  continueFence,
  headingLevelOf,
  insertImage,
  insertLink,
  insertTable,
  setHeading,
  toggleInline,
  TABLE_TEMPLATE,
} from '../src/editor/md/mdedit';

function at(doc: string, from: number, to = from): EditorState {
  return EditorState.create({ doc, selection: { anchor: from, head: to } });
}

const next = (state: EditorState, spec: ReturnType<typeof toggleInline>): EditorState => {
  expect(spec).not.toBeNull();
  return state.update(spec!).state;
};

describe('行内标记开关', () => {
  it('选中一段就裹上，选中还在正文里', () => {
    const state = next(at('加粗', 0, 2), toggleInline(at('加粗', 0, 2), '**'));
    expect(state.doc.toString()).toBe('**加粗**');
    expect(state.sliceDoc(state.selection.main.from, state.selection.main.to)).toBe('加粗');
  });

  it('选区只包正文、两侧已经是标记：拆掉', () => {
    const state = next(at('**加粗**', 2, 4), toggleInline(at('**加粗**', 2, 4), '**'));
    expect(state.doc.toString()).toBe('加粗');
  });

  it('连标记一起选中也认得出，直接拆', () => {
    const state = next(at('**加粗**', 0, 6), toggleInline(at('**加粗**', 0, 6), '**'));
    expect(state.doc.toString()).toBe('加粗');
  });

  it('光标空着就插一对，光标落中间', () => {
    const state = next(at('', 0), toggleInline(at('', 0), '**'));
    expect(state.doc.toString()).toBe('****');
    expect(state.selection.main.head).toBe(2);
  });
});

describe('标题级别', () => {
  it('设成一级标题，再按一次去掉', () => {
    const first = next(at('一段', 0), setHeading(at('一段', 0), 1));
    expect(first.doc.toString()).toBe('# 一段');
    const again = next(first, setHeading(first, 1));
    expect(again.doc.toString()).toBe('一段');
  });

  it('换级别只换行首那串 `#`', () => {
    const state = next(at('## 一段', 3), setHeading(at('## 一段', 3), 4));
    expect(state.doc.toString()).toBe('#### 一段');
  });

  it('光标停在行首、前缀变短也不会算出负位置', () => {
    const state = next(at('### 一段', 0), setHeading(at('### 一段', 0), 1));
    expect(state.doc.toString()).toBe('# 一段');
    expect(state.selection.main.head).toBe(2);
  });
});

describe('链接与图片占位', () => {
  it('选中文字变成 `[文字](url)`，`url` 是选中的占位符', () => {
    const state = next(at('文字', 0, 2), insertLink(at('文字', 0, 2)));
    expect(state.doc.toString()).toBe('[文字](url)');
    expect(state.sliceDoc(state.selection.main.from, state.selection.main.to)).toBe('url');
  });

  it('图片占位插在光标处，同样选中 `url`', () => {
    const state = next(at('', 0), insertImage(at('', 0), 'url'));
    expect(state.doc.toString()).toBe('![](url)');
    expect(state.sliceDoc(state.selection.main.from, state.selection.main.to)).toBe('url');
  });

  it('在段落行尾插图：前后不是空行时补空行，图独占一段', () => {
    const state = next(at('前文', 2), insertImage(at('前文', 2), './a.png', true));
    expect(state.doc.toString()).toBe('前文\n\n![](./a.png)');
    expect(state.sliceDoc(state.selection.main.from, state.selection.main.to)).toBe('./a.png');
  });
});

describe('围栏补全', () => {
  it('敲完开头那行按回车：补空行与收尾行，光标落在空行', () => {
    const state = EditorState.create({ doc: '```js', selection: { anchor: 5 } });
    const after = state.update(continueFence(state)!).state;
    expect(after.doc.toString()).toBe('```js\n\n```');
    expect(after.doc.lineAt(after.selection.main.head).text).toBe('');
  });

  it('缩进跟着开口行', () => {
    const state = EditorState.create({ doc: '  ~~~', selection: { anchor: 5 } });
    const after = state.update(continueFence(state)!).state;
    expect(after.doc.toString()).toBe('  ~~~\n\n  ~~~');
  });

  it('已经在围栏里、下面已有收尾：回车照常换行', () => {
    const doc = '```js\ncode\n```';
    const state = EditorState.create({ doc, selection: { anchor: doc.indexOf('code') } });
    expect(continueFence(state)).toBeNull();
  });

  it('编辑既有代码块的开口行：不重复补一条收尾', () => {
    const doc = '```js\ncode\n```';
    const state = EditorState.create({ doc, selection: { anchor: 5 } });
    expect(continueFence(state)).toBeNull();
  });

  it('不是围栏行、或光标不在行尾，一律不接管', () => {
    const plain = EditorState.create({ doc: '普通一行', selection: { anchor: 4 } });
    expect(continueFence(plain)).toBeNull();
    const mid = EditorState.create({ doc: '```js', selection: { anchor: 2 } });
    expect(continueFence(mid)).toBeNull();
  });
});

describe('插入表格与标题级别', () => {
  it('空行插表：光标落在表头第一格', () => {
    const state = next(at('', 0), insertTable(at('', 0)));
    expect(state.doc.toString()).toBe(TABLE_TEMPLATE);
    expect(state.selection.main.head).toBe(2);
  });

  it('段落中间插表：插入点前补空行，表后接着原来的下一行', () => {
    const state = next(at('上\n下', 1), insertTable(at('上\n下', 1)));
    expect(state.doc.toString()).toBe(`上\n\n${TABLE_TEMPLATE}\n下`);
  });

  it('当前标题级别：ATX 认得出，正文是 0', () => {
    expect(headingLevelOf(at('### 一段', 4))).toBe(3);
    expect(headingLevelOf(at('#标题', 1))).toBe(0);
    expect(headingLevelOf(at('正文', 1))).toBe(0);
  });
});
