import { describe, expect, it } from 'vitest';
import { cellRanges, cellText, scanTables, tableHTML } from '../src/markdown';

describe('scanTables', () => {
  it('认出表头 + 分隔行 + 表体', () => {
    const lines = ['# 标题', '', '| 事件 | 做法 |', '| --- | --- |', '| 停止输入 800ms | 存盘 |', '', '尾巴'];
    expect(scanTables(lines)).toEqual([
      {
        start: 2,
        end: 5,
        rows: ['| 事件 | 做法 |', '| --- | --- |', '| 停止输入 800ms | 存盘 |'],
      },
    ]);
  });

  it('只有一行管道不算表格（缺分隔行）', () => {
    expect(scanTables(['| 只是竖线 |', '下一行是正文'])).toEqual([]);
  });

  it('代码围栏里的管道行不表格化', () => {
    const lines = ['```md', '| a | b |', '| --- | --- |', '```', '| c | d |', '| --- | --- |', '| 1 | 2 |'];
    const tables = scanTables(lines);
    expect(tables).toHaveLength(1);
    expect(tables[0].start).toBe(4);
  });

  it('遇到不是管道开头的行就收尾', () => {
    const table = scanTables(['| a |', '| - |', '| 1 |', '收尾'])[0];
    expect([table.start, table.end]).toEqual([0, 3]);
  });
});

describe('tableHTML', () => {
  it('第一行进 th，分隔行丢掉，其余进 td', () => {
    expect(tableHTML(['| 名称 | 值 |', '| --- | --- |', '| a | 1 |'])).toBe(
      '<table><tr><th>名称</th><th>值</th></tr><tr><td>a</td><td>1</td></tr></table>',
    );
  });

  it('单元格里的行内标记与转义', () => {
    expect(tableHTML(['| **粗** | `a<b` |', '| --- | --- |', '| *斜* | [链](https://x.y) |'])).toBe(
      '<table><tr><th><strong>粗</strong></th><th><code>a&lt;b</code></th></tr>' +
        '<tr><td><em>斜</em></td><td><span class="cm-link">链</span></td></tr></table>',
    );
  });
});

describe('cellRanges', () => {
  it('首尾管道不算单元格，两侧空白切掉', () => {
    expect(cellRanges('| 名称 |  值  |')).toEqual([
      { from: 2, to: 4 },
      { from: 8, to: 9 },
    ]);
  });

  it('转义过的竖线不当分隔符', () => {
    expect(cellRanges('| a \\| b | c |')).toEqual([
      { from: 2, to: 8 },
      { from: 11, to: 12 },
    ]);
  });

  it('中间的空单元格留着', () => {
    expect(cellRanges('| a |  | c |')).toHaveLength(3);
  });
});

describe('cellText', () => {
  it('折成一行、去两侧空白、裸竖线转义', () => {
    expect(cellText('  a | b  ')).toBe('a \\| b');
    expect(cellText('a\nb')).toBe('a b');
  });

  it('已经是转义的竖线不重复加反斜杠', () => {
    expect(cellText('a \\| b')).toBe('a \\| b');
  });
});
