import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { codeHeader, fenceLanguage, langLabel } from '../src/editor/md/mdcopy';

function state(doc: string): EditorState {
  return EditorState.create({ doc });
}

describe('代码头：语言与正文', () => {
  it('取第一行围栏的语言名与两行围栏之间的正文', () => {
    const doc = state(['```ts title="周报"', 'const a = 1', 'const b = 2', '```'].join('\n'));
    const header = codeHeader(doc.doc, 1, 4);
    expect(header.lang).toBe('ts');
    expect(header.body).toBe('const a = 1\nconst b = 2');
  });

  it('去掉围栏自己那一层缩进，保留块内相对缩进', () => {
    const doc = state(['  ```js', '  if (a) {', '    b()', '  }', '  ```'].join('\n'));
    expect(codeHeader(doc.doc, 1, 5).body).toBe('if (a) {\n  b()\n}');
  });

  it('没写收尾围栏：正文取到文末，并收掉末尾多余换行', () => {
    const doc = state(['```', 'one', 'two', ''].join('\n'));
    expect(codeHeader(doc.doc, 1, 4).body).toBe('one\ntwo');
  });

  it('收尾要跟开头同一种字符：``` 里的 ~~~ 是正文，不是收尾', () => {
    const closed = state(['```md', '~~~', '```'].join('\n'));
    expect(codeHeader(closed.doc, 1, 3).body).toBe('~~~');
    // 没写收尾时，末尾那行 ~~~ 仍属于正文。
    const open = state(['```md', '~~~'].join('\n'));
    expect(codeHeader(open.doc, 1, 2).body).toBe('~~~');
  });

  it('波浪号围栏同口径；空块正文是空串', () => {
    const doc = state(['~~~', '~~~'].join('\n'));
    const header = codeHeader(doc.doc, 1, 2);
    expect(header.lang).toBe('');
    expect(header.body).toBe('');
  });

  it('语言名只认信息串的第一个 token', () => {
    expect(fenceLanguage('```jsonc foo=1')).toBe('jsonc');
    expect(fenceLanguage('普通行')).toBe('');
  });

  it('语言名过长截断到 16 个字符', () => {
    expect(langLabel('typescript')).toBe('typescript');
    expect(langLabel('x'.repeat(20))).toBe(`${'x'.repeat(16)}…`);
  });
});