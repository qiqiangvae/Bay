import { beforeAll, describe, expect, it, vi } from 'vitest';

// doc.ts 只产出 HTML 字符串；update / state 会被牵进来，分子垫一层最小桩即可。
vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }) });
vi.stubGlobal('document', { querySelector: () => null, querySelectorAll: () => [] });
vi.stubGlobal('CSS', { escape: (s: string) => s });

let doc: typeof import('../src/doc');
let state: typeof import('../src/state');
let makeWorkspace: typeof import('../src/workspace').makeWorkspace;

beforeAll(async () => {
  doc = await import('../src/doc');
  state = await import('../src/state');
  ({ makeWorkspace } = await import('../src/workspace'));
  state.store.workspaces = [makeWorkspace('测试', 'blue', ['/Users/test'])];
  state.store.wsIndex = 0;
});

describe('文档页：帮助与更新日志是同一页的两篇', () => {
  it('索引顶上有两篇的分段控件，当前那一篇标成选中', () => {
    const help = doc.docPaneHTML({ id: 'p1', kind: 'doc', doc: 'help' } as never);
    expect(help).toContain('class="doccut"');
    expect(help).toMatch(/data-doc="help" aria-selected="true"/);
    expect(help).toMatch(/data-doc="changelog" aria-selected="false"/);
    // 面板头说的是这一篇。
    expect(help).toContain('<span class="ttl" data-docttl>');

    const log = doc.docPaneHTML({ id: 'p1', kind: 'doc', doc: 'changelog' } as never);
    expect(log).toMatch(/data-doc="changelog" aria-selected="true"/);
    expect(log).toContain('更新日志');
  });

  it('没查过 Release 时更新日志那一篇只是个空态，不是白板', () => {
    const log = doc.docPaneHTML({ id: 'p1', kind: 'doc', doc: 'changelog' } as never);
    expect(log).toContain('data-updateact="check"');
  });
});