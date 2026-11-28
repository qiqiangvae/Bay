import { beforeAll, describe, expect, it, vi } from 'vitest';

// panes.ts 的模块层只有引用；给一个最小 DOM，面板元素查不到时写 CSS 变量是空操作。
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', {
  documentElement: { dataset, style: { setProperty() {} } },
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
});

let panes: typeof import('../src/panes');

beforeAll(async () => {
  panes = await import('../src/panes');
});

describe('表头列宽', () => {
  it('拖一块面板只改那一块，其余面板还是默认值', () => {
    expect(panes.paneColWidthsOf('p1')).toEqual({ date: 118, size: 76, kind: 96 });
    panes.setPaneColWidth('p1', 'date', 150);
    expect(panes.paneColWidthsOf('p1')).toEqual({ date: 150, size: 76, kind: 96 });
    expect(panes.paneColWidthsOf('p2')).toEqual({ date: 118, size: 76, kind: 96 });
  });
});

describe('过滤框', () => {
  it('没词只留 icon 的收起态，有词转强调色并挂提示词', () => {
    for (const empty of ['', '   ']) {
      const html = panes.filterBoxHTML('p1', empty);
      expect(html).toContain('class="fbox"');
      expect(html).toContain('title="过滤 /"');
    }
    const on = panes.filterBoxHTML('p1', 'ts');
    expect(on).toContain('class="fbox on"');
    expect(on).toContain('title="过滤：ts"');
    expect(on).toContain('value="ts"');
    // 展开是点击/焦点加的临时态，渲染出来的永远是收起态
    expect(on).not.toContain('fbox on open');
    // 词里带引号也不能把属性撑破
    expect(panes.filterBoxHTML('p1', 'a"b')).toContain('value="a&quot;b"');
  });
});
