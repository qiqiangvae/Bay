import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { insertImage, insertLink, setHeading, toggleInline } from '../src/mdedit';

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
    const state = next(at('', 0), insertImage(at('', 0)));
    expect(state.doc.toString()).toBe('![](url)');
    expect(state.sliceDoc(state.selection.main.from, state.selection.main.to)).toBe('url');
  });
});
