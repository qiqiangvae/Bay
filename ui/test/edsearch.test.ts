import { EditorState } from '@codemirror/state';
import { SearchQuery } from '@codemirror/search';
import { describe, expect, it } from 'vitest';
import { scanMatches } from '../src/edsearch';

/** 计数只认文档与查询：光标位置单独给，方便造「停在某一处上」的态。 */
const scan = (doc: string, spec: Record<string, unknown>, from = 0, to = 0) =>
  scanMatches(EditorState.create({ doc }).doc, new SearchQuery(spec as never), from, to);

describe('查找计数', () => {
  it('没有查询词时不数', () => {
    expect(scan('回落 回落', { search: '' })).toMatchObject({ total: 0, current: 0 });
  });

  it('数全部命中，光标停在哪一处就报哪一处', () => {
    const doc = '回落测试\n回落完成 回落';
    expect(scan(doc, { search: '回落' })).toMatchObject({ total: 3 });
    // 第二行第一处：落在第 2 处
    expect(scan(doc, { search: '回落' }, 5, 5).current).toBe(2);
    // 光标在命中末尾之后（「完成」上）：报后面最近的一处，不留 0
    expect(scan(doc, { search: '回落' }, 8, 8).current).toBe(3);
    // 光标正好压在命中末尾：算下一处，跟按 ⏎ 跳到的位置一致
    expect(scan(doc, { search: '回落' }, 7, 7).current).toBe(3);
  });

  it('区分大小写、全词、正则各自生效', () => {
    const doc = 'Alpha alpha alphabet';
    expect(scan(doc, { search: 'alpha' }).total).toBe(3);
    expect(scan(doc, { search: 'alpha', caseSensitive: true }).total).toBe(2);
    expect(scan(doc, { search: 'alpha', wholeWord: true }).total).toBe(2);
    expect(scan(doc, { search: 'al\\w+', regexp: true }).total).toBe(3);
  });

  it('正则写错时说清是写错，不是没找到', () => {
    expect(scan('回落', { search: '回落(', regexp: true })).toMatchObject({ total: 0, invalid: true });
  });

  it('命中铺满全文时数到上限就停，并说明还有更多', () => {
    const scanAll = scan('a'.repeat(5000), { search: 'a' });
    expect(scanAll.total).toBe(1000);
    expect(scanAll.capped).toBe(true);
  });
});
