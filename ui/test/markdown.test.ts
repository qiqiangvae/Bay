import { describe, expect, it } from 'vitest';
import { cellRanges, cellText, scanTables, tableHTML } from '../src/editor/md/markdown';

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

  it('缩进 0–3 格的表认得（列表项里的表）；4 空格是缩进代码块，不认', () => {
    expect(scanTables(['  | a | b |', '  | --- | --- |'])).toHaveLength(1);
    expect(scanTables(['    | a | b |', '    | --- | --- |'])).toEqual([]);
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

  it('行首缩进不是单元格（列表项里的表不会多出一列）', () => {
    const cells = (line: string) => cellRanges(line).map(({ from, to }) => line.slice(from, to));
    expect(cells('  | 名称 | 值 |')).toEqual(cells('| 名称 | 值 |'));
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

/* ============================== 表格对齐与结构 ============================== */

import {
  columnAligns,
  cycleAlign,
  deleteColumn,
  deleteRow,
  frontMatterRange,
  insertColumn,
  insertRow,
} from '../src/editor/md/markdown';

const TABLE = ['| 名称 | 值 |', '| :--- | ---: |', '| a | 1 |'];

describe('表格对齐', () => {
  it('分隔行的冒号决定每列对齐', () => {
    expect(columnAligns(TABLE)).toEqual(['left', 'right']);
    expect(columnAligns(['| a | b | c |', '| :---: | --- | ---: |'])).toEqual(['center', 'left', 'right']);
  });

  it('HTML 只给非默认对齐写样式', () => {
    expect(tableHTML(TABLE)).toContain('<td style="text-align:right">1</td>');
    expect(tableHTML(TABLE)).toContain('<td>a</td>');
  });

  it('对齐按三档循环', () => {
    expect(cycleAlign(TABLE, 0)[1]).toBe('| :---: | ---: |');
    expect(cycleAlign(cycleAlign(TABLE, 0), 0)[1]).toBe('| ---: | ---: |');
    expect(cycleAlign(cycleAlign(cycleAlign(TABLE, 0), 0), 0)[1]).toBe('| --- | ---: |');
  });
});

describe('表格结构', () => {
  it('加一行空行在指定行之后', () => {
    expect(insertRow(TABLE, 2)).toEqual([...TABLE, '|  |  |']);
  });

  it('一次加几行 / 几列', () => {
    expect(insertRow(TABLE, 1, 3)).toEqual([
      '| 名称 | 值 |',
      '| :--- | ---: |',
      '|  |  |',
      '|  |  |',
      '|  |  |',
      '| a | 1 |',
    ]);
    expect(insertColumn(TABLE, 0, 2)).toEqual(['| 名称 |  |  | 值 |', '| :--- | --- | --- | ---: |', '| a |  |  | 1 |']);
  });

  it('左侧插入列用 -1 落在最前，分隔行补 ---', () => {
    expect(insertColumn(TABLE, -1)).toEqual(['|  | 名称 | 值 |', '| --- | :--- | ---: |', '|  | a | 1 |']);
  });

  it('删行只删表体，表头与分隔行留着', () => {
    expect(deleteRow(TABLE, 2)).toEqual(TABLE.slice(0, 2));
    expect(deleteRow(TABLE, 1)).toEqual(TABLE);
  });

  it('加列时表体留空、分隔行补对齐占位', () => {
    expect(insertColumn(TABLE, 0)).toEqual(['| 名称 |  | 值 |', '| :--- | --- | ---: |', '| a |  | 1 |']);
  });

  it('删列时只剩一列就不动', () => {
    expect(deleteColumn(TABLE, 0)).toEqual(['| 值 |', '| ---: |', '| 1 |']);
    const one = ['| a |', '| --- |', '| 1 |'];
    expect(deleteColumn(one, 0)).toEqual(one);
  });
});

describe('front matter', () => {
  it('只认第一行开头、有 key: 的那一段', () => {
    expect(frontMatterRange(['---', 'title: 一', '---', '', '# 标题'])).toEqual({ start: 0, end: 2 });
    expect(frontMatterRange(['', '---', 'title: 一', '---'])).toBeNull();
    expect(frontMatterRange(['---', '正文', '---'])).toBeNull();
    expect(frontMatterRange(['---', 'title: 一'])).toBeNull();
  });
});
