import { describe, expect, it } from 'vitest';
import helpEn from '../src/docs/help.en.md?raw';
import helpZh from '../src/docs/help.md?raw';

// 只比键 token，不比行数与说明：中文表有合并行，按行比会误报。
function shortcutTokens(md: string, heading: string, aliases: Record<string, string> = {}) {
  const section = md.split(heading)[1]?.split('\n## ')[0] ?? '';
  const tokens = new Set<string>();
  for (const line of section.split('\n')) {
    if (!line.startsWith('|')) continue;
    for (const cell of line.split('|')[1].matchAll(/\*\*(.+?)\*\*/g)) {
      for (const token of cell[1].split(/\s*\/\s*|\s+/)) tokens.add(aliases[token] ?? token);
    }
  }
  return [...tokens].sort();
}

describe('帮助页', () => {
  it('中英两张快捷键表的键 token 集合一致', () => {
    // 中文用「空格」，英文用 Space；属于同一个键。
    const zh = shortcutTokens(helpZh, '## 快捷键', { 空格: 'Space' });
    const en = shortcutTokens(helpEn, '## Shortcuts');
    expect(zh.length).toBeGreaterThan(0);
    expect(en).toEqual(zh);
  });
});