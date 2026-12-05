import { beforeAll, describe, expect, it, vi } from 'vitest';

// scratch.ts 经 ipc 触达 @tauri-apps/api；纯函数测试不需要真调用，垫一个最小的宿主就行。
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', { documentElement: { dataset: {}, style: { setProperty() {} } }, querySelectorAll: () => [] });

let scratch: typeof import('../src/scratch');
let workspace: typeof import('../src/workspace');
let layout: typeof import('../src/layout');

beforeAll(async () => {
  scratch = await import('../src/scratch');
  workspace = await import('../src/workspace');
  layout = await import('../src/layout');
});

describe('便签类型表', () => {
  it('六类类型各有存盘扩展名，与编辑页的语法上色表同源', () => {
    expect(scratch.SCRATCH_TYPES.map((meta) => [meta.id, meta.ext])).toEqual([
      ['md', 'md'],
      ['json', 'json'],
      ['yaml', 'yaml'],
      ['toml', 'toml'],
      ['config', 'ini'],
      ['text', 'txt'],
    ]);
    expect(scratch.SCRATCH_TYPES.filter((meta) => meta.format !== null).map((meta) => meta.id)).toEqual([
      'md',
      'json',
    ]);
  });

  it('只认白名单，其它一律当 Markdown', () => {
    expect(scratch.isScratchType('json')).toBe(true);
    expect(scratch.isScratchType('brainfuck')).toBe(false);
    expect(scratch.isScratchType(undefined)).toBe(false);
    expect(scratch.scratchMeta('text').markdown).toBe(false);
  });

  it('虚拟文件名只用来判语言：没有目录，扩展名跟着类型走', () => {
    expect(scratch.scratchVirtualPath('md')).toBe('便签.md');
    expect(scratch.scratchVirtualPath('json')).toBe('便签.json');
  });
});

describe('存为文件的默认名字', () => {
  it('第一行当名字：标题标记、列表标记与非法字符都清掉', () => {
    expect(scratch.scratchDefaultName('## 周会结论\n正文', 'md')).toBe('周会结论.md');
    expect(scratch.scratchDefaultName('- 待办清单\n', 'text')).toBe('待办清单.txt');
    expect(scratch.scratchDefaultName('a/b:c\n', 'md')).toBe('a-b-c.md');
    // 名字最多 24 个字，尾部句点不收。
    expect(scratch.scratchDefaultName(`${'长'.repeat(40)}.`, 'md')).toBe(`${'长'.repeat(24)}.md`);
  });

  it('首行是 JSON / 数组时不用它当文件名，退回时间戳', () => {
    expect(scratch.scratchDefaultName('{"a":1}', 'json')).toMatch(/^便签 \d{4}-\d{2}-\d{2} \d{4}\.json$/);
    expect(scratch.scratchDefaultName('[1, 2]', 'json')).toMatch(/^便签 \d{4}-\d{2}-\d{2} \d{4}\.json$/);
  });

  it('空纸也给一个名字', () => {
    expect(scratch.scratchDefaultName('   \n\n', 'yaml')).toMatch(/^便签 \d{4}-\d{2}-\d{2} \d{4}\.yaml$/);
  });
});

describe('便签页在布局里', () => {
  it('开便签：焦点是目录页就在右侧分一块，再开一次只聚焦', () => {
    const ws = workspace.makeWorkspace('测试', 'blue', []);
    const dir = ws.pages[0];
    ws.focused = dir.id;
    const first = workspace.openScratch(ws, 'md', 'edit');
    expect(first.created).toBe(true);
    expect(ws.pages.filter((page) => page.kind === 'scratch')).toHaveLength(1);
    // 目录页还在，便签是右边新分出来的一块。
    expect(layout.paneIds(ws.groups[0].node)).toEqual([dir.id, first.page.id]);
    expect(ws.focused).toBe(first.page.id);
    const again = workspace.openScratch(ws, 'json', 'edit');
    expect(again.created).toBe(false);
    expect(again.page.id).toBe(first.page.id);
    expect(ws.pages.filter((page) => page.kind === 'scratch')).toHaveLength(1);
  });

  it('复制工作区不带便签：它只属于那一张全应用的纸', () => {
    const ws = workspace.makeWorkspace('测试', 'blue', []);
    const scratchPage = workspace.openScratch(ws, 'md', 'edit').page;
    const copy = workspace.duplicateWorkspace(ws);
    expect(copy.pages.some((page) => page.kind === 'scratch')).toBe(false);
    expect(copy.pages.length).toBe(ws.pages.length - 1);
    // 摘掉便签那一块之后，剩下的面板还在，焦点落回一块真面板。
    for (const group of copy.groups) {
      expect(layout.paneIds(group.node).length).toBeGreaterThan(0);
    }
    expect(copy.pages.some((page) => page.id === copy.focused)).toBe(true);
    expect(scratchPage.kind).toBe('scratch');
  });
});
