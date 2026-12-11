import { describe, expect, test } from 'vitest';
import {
  SLASH_BLOCKS,
  expandSnippet,
  filterBlocks,
  indentExpandedSnippet,
} from '../src/editor/md/slash-blocks';

describe('斜杠块菜单', () => {
  test('id、英文关键字与中文都能过滤', () => {
    expect(filterBlocks(SLASH_BLOCKS, 'table')[0]?.id).toBe('table');
    expect(filterBlocks(SLASH_BLOCKS, '表格')[0]?.id).toBe('table');
    expect(filterBlocks(SLASH_BLOCKS, 'mermaid')[0]?.id).toBe('mermaid');
  });

  test('空查询返回完整目录', () => {
    expect(filterBlocks(SLASH_BLOCKS, '')).toHaveLength(SLASH_BLOCKS.length);
  });
});

describe('snippet 展开', () => {
  test('cursor 决定最终光标', () => {
    expect(expandSnippet('# ${cursor}', '')).toEqual({ text: '# ', cursorOffset: 2 });
  });

  test('有选区时把它包进模板', () => {
    expect(expandSnippet('**${selection}**', '粗体')).toEqual({ text: '**粗体**', cursorOffset: 6 });
  });

  test('没选区时 selection 退成光标', () => {
    expect(expandSnippet('**${selection}**', '')).toEqual({ text: '****', cursorOffset: 2 });
  });

  test('cursor:Label 插入后选中占位文字', () => {
    expect(expandSnippet('```${cursor:lang}\n```', '')).toEqual({
      text: '```lang\n```',
      cursorOffset: 3,
      selectionLength: 4,
    });
  });

  test('多行块跟着当前行缩进', () => {
    const expanded = indentExpandedSnippet({ text: 'a\nb', cursorOffset: 2 }, '  ');
    expect(expanded).toEqual({ text: 'a\n  b', cursorOffset: 4 });
  });
});
