import { describe, expect, test } from 'vitest';
import {
  FENCE_LANGUAGES,
  computeAutoCloseFence,
  filterFenceLanguages,
  isInsideFenceBefore,
  matchFenceOpener,
} from '../src/editor/md/fence-languages';

describe('围栏语言目录', () => {
  test('别名能命中语言，py 排第一', () => {
    expect(filterFenceLanguages('py')[0]?.name).toBe('python');
    expect(FENCE_LANGUAGES.find((lang) => lang.name === 'rust')?.aliases).toContain('rs');
  });

  test('中文关键字也能命中', () => {
    expect(filterFenceLanguages('图表')[0]?.name).toBe('mermaid');
  });

  test('空查询保持目录顺序', () => {
    expect(filterFenceLanguages('').map((lang) => lang.name)).toEqual(
      FENCE_LANGUAGES.map((lang) => lang.name),
    );
  });
});

describe('围栏定位', () => {
  test('行首的三个反引号是开头，query 从围栏后开始', () => {
    expect(matchFenceOpener('```py')).toEqual({ marker: '```', query: 'py', queryStart: 3 });
  });

  test('正文里的反引号不算开头', () => {
    expect(matchFenceOpener('text ```')).toBeNull();
  });

  test('已经开着的围栏里不再报语言', () => {
    expect(isInsideFenceBefore('```js\ncode')).toBe(true);
    expect(isInsideFenceBefore('```js\ncode\n```')).toBe(false);
  });

  test('回车补收尾围栏', () => {
    const result = computeAutoCloseFence('```sql', 6);
    expect(result?.insert).toBe('\n\n```');
    expect(result?.caretDelta).toBe(1);
  });
});
