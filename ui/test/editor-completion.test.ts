import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import type { CompletionContext } from '@codemirror/autocomplete';
import { describe, expect, test } from 'vitest';
import { fenceLanguageComplete } from '../src/editor/md/complete';
import { slashComplete } from '../src/editor/md/slash';

function context(doc: string): CompletionContext {
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
  return { state, pos: state.doc.length, explicit: true } as CompletionContext;
}

describe('代码围栏语言补全', () => {
  test('第三个反引号后按别名给候选', () => {
    const result = fenceLanguageComplete(context('```py'));
    expect(result).not.toBeNull();
    expect(result?.options[0]?.label).toBe('python');
  });

  test('正文里的反引号不弹', () => {
    expect(fenceLanguageComplete(context('text ```'))).toBeNull();
  });
});

describe('斜杠块补全', () => {
  test('行首斜杠按 id 给候选', () => {
    const result = slashComplete(context('/table'));
    expect(result).not.toBeNull();
    expect(result?.options[0]?.label).toContain('表格');
  });

  test('中文关键字也能命中', () => {
    const result = slashComplete(context('/表格'));
    expect(result?.options[0]?.label).toContain('表格');
  });

  test('正文中的斜杠不弹', () => {
    expect(slashComplete(context('http://example.com'))).toBeNull();
  });
});
