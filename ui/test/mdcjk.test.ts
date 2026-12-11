import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { cjkEmphasis } from '../src/editor/md/mdcjk';

/** 用装了 CJK 修正 / 没装的同一份 markdown 语言，各解析一遍，比 StrongEmphasis 的区间。 */
function strong(text: string, withCjk: boolean): string[] {
  const state = EditorState.create({
    doc: text,
    extensions: [markdown({ base: markdownLanguage, extensions: withCjk ? [cjkEmphasis] : [] })],
  });
  const out: string[] = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== 'StrongEmphasis') return;
      out.push(text.slice(node.from, node.to));
    },
  });
  return out;
}

describe('中文强调的收尾', () => {
  it('全角冒号收尾、后面紧跟汉字：修正后算加粗，没有修正就不算', () => {
    expect(strong('**限制：**硬链接', true)).toEqual(['**限制：**']);
    expect(strong('**限制：**硬链接', false)).toEqual([]);
  });

  it('ASCII 标点收尾、后面紧跟中文：算加粗', () => {
    expect(strong('**Important:**后面', true)).toEqual(['**Important:**']);
    expect(strong('**Important:**后面', false)).toEqual([]);
    expect(strong('**注意,**下文', true)).toEqual(['**注意,**']);
    expect(strong('**注意,**下文', false)).toEqual([]);
  });

  it('ASCII 标点收尾、后面紧跟字母：修正不管这一段，照旧不算', () => {
    expect(strong('**bold:**text', true)).toEqual([]);
  });

  it('假名的场合也认', () => {
    expect(strong('**重要：**続きを書く', true)).toEqual(['**重要：**']);
  });

  it('普通的中文加粗不受影响', () => {
    expect(strong('**加粗**正文', true)).toEqual(['**加粗**']);
  });

  it('加粗后面是空白或行尾时本来就收得起来', () => {
    expect(strong('**注意：**', true)).toEqual(['**注意：**']);
  });

  it('下划线仍然不许词内强调', () => {
    expect(strong('snake_case_name', true)).toEqual([]);
    expect(strong('foo**bar**baz__qux__', true)).toEqual(['**bar**']);
  });

  it('星号夹在字母之间仍然不是强调', () => {
    expect(strong('a*b*c', true)).toEqual([]);
  });
});
