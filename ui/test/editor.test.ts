import { beforeAll, describe, expect, it, vi } from 'vitest';

// editor.ts 经 state.ts 触达 ipc 与主题；垫最小 DOM，只测纯逻辑（不碰 CodeMirror 视图）。
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', { documentElement: { dataset }, querySelectorAll: () => [], querySelector: () => null });

let textfile: typeof import('../src/textfile');
let state: typeof import('../src/state');

beforeAll(async () => {
  textfile = await import('../src/textfile');
  state = await import('../src/state');
  state.store.home = '/Users/test';
});

describe('文本类判定', () => {
  it('认扩展名', () => {
    expect(textfile.isTextName('README.md')).toBe(true);
    expect(textfile.isTextName('package.JSON')).toBe(true);
    expect(textfile.isTextName('notes.txt')).toBe(true);
    expect(textfile.isTextName('配置.toml')).toBe(true);
  });

  it('认那几个没有扩展名的文件', () => {
    expect(textfile.isTextName('Makefile')).toBe(true);
    expect(textfile.isTextName('.gitignore')).toBe(true);
    expect(textfile.isTextName('LICENSE')).toBe(true);
  });

  it('二进制与目录名不算', () => {
    expect(textfile.isTextName('照片.psd')).toBe(false);
    expect(textfile.isTextName('存档.zip')).toBe(false);
    expect(textfile.isTextName('项目资料')).toBe(false);
    // 开头就是点的隐藏文件、又没有白名单名字：不当文本。
    expect(textfile.isTextName('.DS_Store')).toBe(false);
  });

  it('只有 markdown 才有三态', () => {
    expect(textfile.isMarkdownName('a.md')).toBe(true);
    expect(textfile.isMarkdownName('a.markdown')).toBe(true);
    expect(textfile.isMarkdownName('a.txt')).toBe(false);
    expect(textfile.isJsonName('package.json')).toBe(true);
    expect(textfile.isJsonName('a.jsonc')).toBe(false);
  });
});

describe('打开时的默认形态', () => {
  it('Markdown 用传进来的默认值，系统默认是编辑', () => {
    expect(state.store.editorMode).toBe('edit');
    expect(textfile.defaultEditorMode('/Users/test/a.md', state.store.editorMode)).toBe('edit');
    expect(textfile.defaultEditorMode('/Users/test/a.md', 'live')).toBe('live');
    expect(textfile.defaultEditorMode('/Users/test/a.md', 'preview')).toBe('preview');
  });

  it('其余文本固定编辑态', () => {
    expect(textfile.defaultEditorMode('/Users/test/a.txt', 'preview')).toBe('edit');
    expect(textfile.defaultEditorMode('/Users/test/package.json', 'preview')).toBe('edit');
  });
});
