import { describe, expect, it } from 'vitest';
import { charCount, outlineOf } from '../src/editor/md/mdoutline';

describe('outlineOf', () => {
  const DOC = [
    '# 一级标题',
    '',
    '## 二级',
    '',
    '正文一段',
    '',
    '### 三级',
    '',
    '二级下划线',
    '---',
    '',
    '```md',
    '# 围栏里的井号是注释，不是标题',
    '```',
    '',
    '一级之二',
    '===',
  ].join('\n');

  it('ATX 与 setext 都认，层级与行号对得上', () => {
    expect(outlineOf(DOC)).toEqual([
      { level: 1, text: '一级标题', line: 0, depth: 0, parent: -1 },
      { level: 2, text: '二级', line: 2, depth: 1, parent: 0 },
      { level: 3, text: '三级', line: 6, depth: 2, parent: 1 },
      { level: 2, text: '二级下划线', line: 8, depth: 1, parent: 0 },
      { level: 1, text: '一级之二', line: 15, depth: 0, parent: -1 },
    ]);
  });

  it('跳级只折一层：`#` 直接接 `###`，子标题 depth 是 1', () => {
    expect(outlineOf('# 一\n### 三\n##### 五')).toMatchObject([
      { depth: 0, parent: -1 },
      { depth: 1, parent: 0 },
      { depth: 2, parent: 1 },
    ]);
  });

  it('同级不上挂，跳回浅的标题上挂', () => {
    const text = '## a\n#### b\n## c\n# d';
    expect(outlineOf(text)).toMatchObject([
      { level: 2, depth: 0, parent: -1 },
      { level: 4, depth: 1, parent: 0 },
      { level: 2, depth: 0, parent: -1 },
      { level: 1, depth: 0, parent: -1 },
    ]);
  });

  it('代码围栏里的 `#` 不算标题', () => {
    expect(outlineOf('```\n# 注释\n```').length).toBe(0);
  });

  it('front matter 里的 `---` 不下划线带出标题', () => {
    const text = '---\ntitle: 一\n---\n\n# 真标题';
    expect(outlineOf(text)).toEqual([{ level: 1, text: '真标题', line: 4, depth: 0, parent: -1 }]);
  });

  it('结尾那串 `#` 去掉，空标题不收', () => {
    expect(outlineOf('## 带井号 ##').map((item) => item.text)).toEqual(['带井号']);
    expect(outlineOf('# ').length).toBe(0);
  });

  it('空文件没有标题', () => {
    expect(outlineOf('')).toEqual([]);
  });
});

describe('charCount', () => {
  it('数非空白字符，换行与空格不算', () => {
    expect(charCount('你好 世界\n\nabc')).toBe(7);
    expect(charCount('')).toBe(0);
  });
});
