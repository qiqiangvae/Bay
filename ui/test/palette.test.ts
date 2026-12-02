import { describe, expect, it } from 'vitest';
import {
  createDoubleShift,
  isPathQuery,
  nextScope,
  normalizeQuery,
  pathScore,
  rankVisited,
  dotEntryVisible,
  settingsForQuery,
  splitQuery,
} from '../src/palettecore';
import type { VisitedDir } from '../src/state';

const NOW = 1767225600000; // 2026-01-01
const DAY = 86400000;
const dir = (path: string, hits: number, daysAgo: number): VisitedDir => ({ path, hits, at: NOW - daysAgo * DAY });

describe('快捷搜索：输入归一化', () => {
  it('全角 ～ 当 ~ 用，且只换这一种', () => {
    expect(normalizeQuery('～/Code')).toBe('~/Code');
    expect(normalizeQuery('~/Code/～x')).toBe('~/Code/~x');
    expect(normalizeQuery('a／b')).toBe('a／b');
  });

  it('只有 ~ 或 / 开头才算路径模式', () => {
    expect(isPathQuery('~')).toBe(true);
    expect(isPathQuery('~/Cod')).toBe(true);
    expect(isPathQuery('/Applications')).toBe(true);
    expect(isPathQuery('crbay')).toBe(false);
    expect(isPathQuery(' ~/Cod')).toBe(false); // 前面有空格就不算
  });

  it('拆出所在目录与正在打的那一段', () => {
    expect(splitQuery('~/Code/ru')).toEqual({ dir: '~/Code/', leaf: 'ru' });
    expect(splitQuery('~')).toEqual({ dir: '~/', leaf: '' });
    expect(splitQuery('/')).toEqual({ dir: '/', leaf: '' });
    expect(splitQuery('/Applications')).toEqual({ dir: '/', leaf: 'Applications' });
    expect(splitQuery('crbay')).toBeNull();
  });
});

describe('快捷搜索：记忆目录的排序', () => {
  it('子序列不命中就排除', () => {
    expect(pathScore('crbay', '/Users/q/Code/rust/Bay')).toBeGreaterThan(0);
    // 命中分可以是负数（路径越长、跳得越多扣分越多），所以「不命中」不能用负数表示
    expect(pathScore('bay', '/Users/probe/Code/rust/Bay')).toBeLessThan(0);
    expect(Number.isFinite(pathScore('bay', '/Users/probe/Code/rust/Bay'))).toBe(true);
    expect(pathScore('zzz', '/Users/q/Code/rust/Bay')).toBeNaN();
  });

  it('连续命中比分跳着的分高', () => {
    expect(pathScore('code', '~/code/x')).toBeGreaterThan(pathScore('code', '~/c-o-d-e/x'));
  });

  it('空输入按次数与新近排，最可能的排第一', () => {
    const visited = [dir('/a/frequent-old', 90, 60), dir('/b/recent-rare', 2, 0), dir('/c/mid', 10, 5)];
    expect(rankVisited('', visited, NOW).map((item) => item.path)[0]).toBe('/a/frequent-old');
    expect(rankVisited('', visited, NOW).map((item) => item.path)[1]).toBe('/c/mid');
  });

  it('负分命中仍然算命中：长路径里跳着匹配到也要出来', () => {
    const visited = [dir('/Users/probe/Code/rust/Bay', 3, 1)];
    expect(rankVisited('bay', visited, NOW).map((item) => item.path)).toEqual(['/Users/probe/Code/rust/Bay']);
  });

  it('有输入时命中分压过次数，且限制条数', () => {
    const visited = [dir('/Users/q/Downloads', 40, 0), dir('/Users/q/Code/rust/Bay', 3, 30), dir('/Users/q/Documents', 1, 1)];
    expect(rankVisited('crbay', visited, NOW).map((item) => item.path)).toEqual(['/Users/q/Code/rust/Bay']);
    expect(rankVisited('', visited, NOW, 2)).toHaveLength(2);
  });
});

describe('快捷搜索：⇧⇧ 判定', () => {
  const key = (repeat = false, isComposing = false) => ({ key: 'Shift', repeat, isComposing });

  it('250ms 内连按两次才算', () => {
    const dbl = createDoubleShift();
    expect(dbl.key(key(), 0)).toBe(false);
    expect(dbl.key(key(), 180)).toBe(true);
    expect(dbl.key(key(), 900)).toBe(false);
    expect(dbl.key(key(), 1100)).toBe(true);
    // 打大写字母连按两下 Shift 也常落在 300ms 上下，不能开浮层
    const slow = createDoubleShift();
    expect(slow.key(key(), 0)).toBe(false);
    expect(slow.key(key(), 300)).toBe(false);
  });

  it('长按重复与输入法组合都不算', () => {
    const dbl = createDoubleShift();
    expect(dbl.key(key(), 0)).toBe(false);
    expect(dbl.key(key(true), 100)).toBe(false);
    expect(dbl.key(key(), 150)).toBe(true);
    const ime = createDoubleShift();
    expect(ime.key(key(false, true), 0)).toBe(false);
    expect(ime.key(key(false, true), 100)).toBe(false);
  });

  it('中间夹了别的键就作废', () => {
    const dbl = createDoubleShift();
    expect(dbl.key(key(), 0)).toBe(false);
    dbl.other();
    expect(dbl.key(key(), 200)).toBe(false);
  });
});

describe('快捷搜索：换类型', () => {
  it('四档首尾相接', () => {
    expect(nextScope('all', 1)).toBe('paths');
    expect(nextScope('commands', 1)).toBe('all');
    expect(nextScope('all', -1)).toBe('commands');
  });
});

describe('快捷搜索：路径补全里的隐藏项', () => {
  it('打了点才露隐藏项，或者面板本来就开着显示隐藏文件', () => {
    expect(dotEntryVisible('.config', false)).toBe(true);
    expect(dotEntryVisible('.', false)).toBe(true);
    expect(dotEntryVisible('conf', false)).toBe(false);
    expect(dotEntryVisible('', false)).toBe(false);
    expect(dotEntryVisible('conf', true)).toBe(true);
  });
});

describe('快捷搜索：设置组的默认口径', () => {
  const hits = [
    { pinned: true, text: '外观 结构与材质 主题' },
    { pinned: false, text: '外观 图标 应用图标' },
  ];
  it('空输入只给常用行', () => {
    expect(settingsForQuery(hits, '')).toEqual([hits[0]]);
    expect(settingsForQuery(hits, '   ')).toEqual([hits[0]]);
  });
  it('一打字就回到全量，按可见文本筛', () => {
    expect(settingsForQuery(hits, '图标')).toEqual([hits[1]]);
    expect(settingsForQuery(hits, '外观')).toEqual(hits);
  });
});
