import { describe, expect, it } from 'vitest';
import { runSelectAll, type SelectAllHost } from '../src/selectall';
import mainSource from '../src/main.ts?raw';

/** 记录 host 被怎么调的替身：DOM 副作用全在这些回调后面，纯逻辑跑在 node 里。 */
function host() {
  const calls: string[] = [];
  const seen: string[][] = [];
  const h: SelectAllHost = {
    clearTextSelection: () => void calls.push('clear'),
    selectEntries: (names) => {
      calls.push('entries');
      seen.push(names);
    },
    selectWholePage: () => void calls.push('page'),
  };
  return { h, calls, seen };
}

describe('⌘A 的判据', () => {
  it('目录页接管：选中全部条目，顺手清掉残留的文字选区', () => {
    const { h, calls, seen } = host();
    expect(runSelectAll(['a.txt', '项目'], h)).toBe(true);
    expect(seen).toEqual([['a.txt', '项目']]);
    expect(calls).toEqual(['clear', 'entries']);
  });

  it('没有列表的页面不接管：交回 WebView 全选正文，一格文字选区都不动', () => {
    const { h, calls } = host();
    // 用户已经拖出一段文字时也走这里：不许先 removeAllRanges 再放手，那段选区得留着。
    expect(runSelectAll(null, h)).toBe(false);
    expect(calls).toEqual(['page']);
  });

  it('目录页但没有条目：仍算这一页接管，只是没得选', () => {
    const { h, calls, seen } = host();
    expect(runSelectAll([], h)).toBe(true);
    expect(seen).toEqual([]);
    expect(calls).toEqual(['clear']);
  });
});

describe('两条入口只有一份判据', () => {
  it('菜单项与 keydown 都只调 selectAll，交回 WebView 的地方全仓只有一处', () => {
    expect(mainSource).toContain("id === 'edit:select-all') selectAll(w().focused)");
    expect(mainSource).toContain('selectAll(pageId)');
    expect(mainSource.match(/runSelectAll\(/g)).toHaveLength(1);
    // 全选正文只有这一条路：圈焦点面板里那块正文，不圈整页（侧栏、面板头不该被 ⌘C 带走）。
    expect(mainSource.match(/selectWholePage: \(\) => selectPaneText\(pageId\)/g)).toHaveLength(1);
  });
});
