import { describe, expect, it } from 'vitest';
import { displayWidth, formatMarkdown, formatTable, isFormatted } from '../src/editor/md/mdformat';

describe('formatMarkdown 的整理', () => {
  it('行尾空白去掉，硬换行的两个空格留着', () => {
    // 一个空格、制表符都不是硬换行，删掉。
    expect(formatMarkdown('一段 \n另一段\t\n')).toBe('一段\n另一段\n');
    // 两个以上空格是硬换行：统一成两个，不删。
    expect(formatMarkdown('第一行三个空格   \n第二行\n')).toBe('第一行三个空格  \n第二行\n');
    // 结尾反斜杠也是硬换行，反斜杠不动。
    expect(formatMarkdown('第一行\\\n第二行\n')).toBe('第一行\\\n第二行\n');
  });

  it('连续空行压成一个，文件末尾只留一个换行', () => {
    expect(formatMarkdown('a\n\n\n\nb\n\n\n')).toBe('a\n\nb\n');
    expect(formatMarkdown('\n\n开头两个空行\na')).toBe('开头两个空行\na\n');
  });

  it('标题的空白收成一个；`#标题` 是正文，不动', () => {
    expect(formatMarkdown('#   标题\n')).toBe('# 标题\n');
    expect(formatMarkdown('##\t标题\n')).toBe('## 标题\n');
    expect(formatMarkdown('#标题\n')).toBe('#标题\n');
    expect(formatMarkdown('#### 标题 ####\n')).toBe('#### 标题 ####\n');
  });

  it('无序列表标记统一成 `-`，缩进与层级不动', () => {
    expect(formatMarkdown('* 一\n+ 二\n  * 三\n')).toBe('- 一\n- 二\n  - 三\n');
    // 行首星号不是列表（后面没空格）就不动。
    expect(formatMarkdown('*斜体* 等\n')).toBe('*斜体* 等\n');
  });

  it('有序列表的编号不动', () => {
    expect(formatMarkdown('1. 一\n2) 二\n')).toBe('1. 一\n2) 二\n');
  });

  it('代码围栏里一个字节都不动', () => {
    const doc = '```js\n*a*  \n\n\n  缩进  \n```\n';
    expect(formatMarkdown(doc)).toBe(doc);
  });

  it('front matter 原样留着', () => {
    const doc = '---\ntitle:   周报\n---\n\n#   标题\n';
    expect(formatMarkdown(doc)).toBe('---\ntitle:   周报\n---\n\n# 标题\n');
  });

  it('空文件与纯空白不凭空造出换行', () => {
    expect(formatMarkdown('')).toBe('');
    expect(formatMarkdown('   \n\n')).toBe('');
  });

  it('列表项里的表原地对齐，4 空格缩进的管道块一个字节都不动', () => {
    // 表在列表项里（2 格缩进）：对齐后仍在列表项里，列数还是两列。
    const inList = '- 项\n  | a | b |\n  | --- | --- |\n  | 1 | 2 |\n';
    expect(formatMarkdown(inList)).toBe('- 项\n  | a   | b   |\n  | --- | --- |\n  | 1   | 2   |\n');
    // 4 空格在 markdown 里是缩进代码块：不当表，也就不会被抹掉缩进、多出一列。
    const code = '    | a | b |\n    | --- | --- |\n    | 1 | 2 |\n';
    expect(formatMarkdown(code)).toBe(code);
  });

  it('幂等：整理过的再做一次不变', () => {
    const once = formatMarkdown('* 一  \n\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n');
    expect(isFormatted(once)).toBe(true);
    expect(formatMarkdown(once)).toBe(once);
  });
});

describe('formatTable', () => {
  it('列宽按显示宽度补齐，分隔行跟着列宽走', () => {
    expect(formatTable(['| 名称 | 值 |', '| --- | --- |', '| a | 1 |'])).toEqual([
      '| 名称 | 值  |',
      '| ---- | --- |',
      '| a    | 1   |',
    ]);
  });

  it('冒号对齐：右对齐补在左边，居中两边各一半', () => {
    // 每列下限：左 3、右 4、中 5——分隔行至少要放下横线与冒号。
    const rows = ['| a | b | c |', '| ---: | :---: | --- |', '| 1 | 2 | 3 |'];
    expect(formatTable(rows)).toEqual([
      '|    a |   b   | c   |',
      '| ---: | :---: | --- |',
      '|    1 |   2   | 3   |',
    ]);
  });

  it('宽字符按两格算', () => {
    const rows = ['| 名 | v |', '| --- | --- |', '| 中文 | 1 |'];
    expect(formatTable(rows)).toEqual([
      '| 名   | v   |',
      '| ---- | --- |',
      '| 中文 | 1   |',
    ]);
  });

  it('列数与表头对不上的表原样留着（强行对齐会裁掉内容）', () => {
    const rows = ['| a | b |', '| --- | --- |', '| 1 |'];
    expect(formatTable(rows)).toEqual(rows);
  });

  it('只有一行（缺分隔行）不算表', () => {
    expect(formatTable(['| a | b |'])).toEqual(['| a | b |']);
  });

  it('缩进在列表项里的表：缩进留着，列数不丢', () => {
    expect(formatTable(['  | 名 | v |', '  | --- | --- |', '  | 中文 | 1 |'])).toEqual([
      '  | 名   | v   |',
      '  | ---- | --- |',
      '  | 中文 | 1   |',
    ]);
  });
});

describe('displayWidth', () => {
  it('中文与全角标点按两格，ASCII 按一格', () => {
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('中文')).toBe(4);
    expect(displayWidth('中文abc')).toBe(7);
    expect(displayWidth('，')).toBe(2);
    expect(displayWidth('')).toBe(0);
  });
});
