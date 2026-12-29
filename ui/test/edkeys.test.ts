import { describe, expect, test } from 'vitest';
import help from '../src/docs/help.md?raw';
import { editorKeyGroups } from '../src/edkeys';

/** 取某个小节标题后紧跟着的第一张表的第一列（去掉加粗记号）。 */
function tableAfter(marker: string): string[] {
  const at = help.indexOf(marker);
  expect(at).toBeGreaterThanOrEqual(0);
  const rows: string[] = [];
  let seen = false;
  for (const line of help.slice(at).split('\n').slice(1)) {
    if (!line.startsWith('|')) {
      if (seen) break;
      continue;
    }
    seen = true;
    const key = line.split('|')[1].trim();
    if (key === '键' || /^-+$/.test(key)) continue;
    rows.push(key.replace(/\*\*/g, ''));
  }
  return rows;
}

describe('编辑页快捷键浮层与帮助表一致', () => {
  test('通用编辑与 Markdown 两张表的键列逐行对应', () => {
    const groups = editorKeyGroups(true);
    expect(groups.map((g) => g.title)).toEqual(['通用编辑', 'Markdown', '窗口']);
    expect(groups[0].rows.map(([, keys]) => keys)).toEqual(tableAfter('通用编辑（所有文本文件）'));
    expect(groups[1].rows.map(([, keys]) => keys)).toEqual(tableAfter('Markdown 专用'));
  });
});
