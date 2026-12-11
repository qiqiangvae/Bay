import { beforeAll, describe, expect, it, vi } from 'vitest';

// editor/index.ts 经 state.ts 触达 ipc 与主题；垫最小 DOM，只测纯逻辑（不碰 CodeMirror 视图）。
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
let policy: typeof import('../src/edpolicy');
let mdimg: typeof import('../src/editor/md/mdimg');
let cmState: typeof import('@codemirror/state');

beforeAll(async () => {
  textfile = await import('../src/textfile');
  state = await import('../src/state');
  policy = await import('../src/edpolicy');
  mdimg = await import('../src/editor/md/mdimg');
  cmState = await import('@codemirror/state');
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

  it('补存判读：写成与本来不用写的放人，冲突与失败都拦下', () => {
    expect(policy.flushFailures([{ path: '/a.md', outcome: 'saved' }, { path: '/b.md', outcome: 'skipped' }])).toEqual([]);
    expect(
      policy.flushFailures([
        { path: '/a.md', outcome: 'conflict' },
        { path: '/b.md', outcome: 'failed' },
      ]),
    ).toEqual([
      { path: '/a.md', conflict: true },
      { path: '/b.md', conflict: false },
    ]);
  });

  it('状态区的行:列跟光标走，有选区时报选中长度', () => {
    const { EditorState } = cmState;
    const caret = EditorState.create({ doc: 'aa\nbbbb\ncc', selection: { anchor: 5 } });
    expect(policy.cursorText(caret)).toBe('2:3');
    const ranged = EditorState.create({ doc: 'aa\nbbbb\ncc', selection: { anchor: 2, head: 6 } });
    expect(policy.cursorText(ranged)).toBe('2:4 · 选中 4');
  });

  it('图片路径按所在目录展开，外链一律不取', () => {
    expect(mdimg.resolveImagePath('pic.png', '/Users/test/notes')).toBe('/Users/test/notes/pic.png');
    expect(mdimg.resolveImagePath('./pic.png', '/Users/test/notes/')).toBe('/Users/test/notes/pic.png');
    expect(mdimg.resolveImagePath('../img/a.png', '/Users/test/notes')).toBe('/Users/test/img/a.png');
    expect(mdimg.resolveImagePath('/abs/a.png', null)).toBe('/abs/a.png');
    expect(mdimg.resolveImagePath('file:///Users/test/a.png', null)).toBe('/Users/test/a.png');
    expect(mdimg.resolveImagePath('file:///Users/test/a%20b.png', null)).toBe('/Users/test/a b.png');
    expect(mdimg.resolveImagePath('https://x.test/a.png', '/Users/test/notes')).toBeNull();
    expect(mdimg.resolveImagePath('data:image/png;base64,AA', '/Users/test/notes')).toBeNull();
    expect(mdimg.resolveImagePath('a.png', null)).toBeNull();
    expect(mdimg.resolveImagePath('  ', '/Users/test/notes')).toBeNull();
  });

  it('链接指到本地图片才算图，别的仍是链接', () => {
    expect(mdimg.imagePathOf('/Users/test/a.jpg', null)).toBe('/Users/test/a.jpg');
    expect(mdimg.imagePathOf('pic.PNG', '/Users/test/notes')).toBe('/Users/test/notes/pic.PNG');
    expect(mdimg.imagePathOf('assets/a.webp', '/Users/test/notes')).toBe('/Users/test/notes/assets/a.webp');
    expect(mdimg.imagePathOf('file:///Users/test/a%20b.svg', null)).toBe('/Users/test/a b.svg');
    expect(mdimg.imagePathOf('报告.pdf', '/Users/test/notes')).toBeNull();
    expect(mdimg.imagePathOf('https://x.test/a.png', '/Users/test/notes')).toBeNull();
    expect(mdimg.imagePathOf('a.png', null)).toBeNull();
  });
});

describe('面板内字号', () => {
  it('按 1px 步进，夹在上下限之间', async () => {
    const edpolicy = await import('../src/edpolicy');
    expect(edpolicy.zoomFont(13, 1)).toBe(14);
    expect(edpolicy.zoomFont(13, -1)).toBe(12);
    expect(edpolicy.zoomFont(edpolicy.EDITOR_FONT_MAX, 1)).toBe(edpolicy.EDITOR_FONT_MAX);
    expect(edpolicy.zoomFont(edpolicy.EDITOR_FONT_MIN, -1)).toBe(edpolicy.EDITOR_FONT_MIN);
  });

  it('上下限之间连续加减不会越界', async () => {
    const edpolicy = await import('../src/edpolicy');
    let size = 13;
    for (let i = 0; i < 40; i++) size = edpolicy.zoomFont(size, 1);
    expect(size).toBe(edpolicy.EDITOR_FONT_MAX);
    for (let i = 0; i < 40; i++) size = edpolicy.zoomFont(size, -1);
    expect(size).toBe(edpolicy.EDITOR_FONT_MIN);
  });
});



describe('编辑器里的窗口键白名单', () => {
  const key = (
    over: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; key: string; code: string }>,
  ) => ({
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    key: '',
    code: '',
    ...over,
  });

  it('窗口确实有、编辑器不占的键放行', () => {
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 's' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'w' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: '\\', code: 'Backslash' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: ',', code: 'Comma' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 't' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'n' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'r' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: '1' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: '9' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ ctrlKey: true, key: '1' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: '+', code: 'Equal' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: '-', code: 'Minus' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: '0' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, code: 'NumpadAdd', key: '+' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, code: 'NumpadSubtract', key: '-' }))).toBe(true);
  });

  it('普通 Tab 不带修饰，仍归编辑器缩进', () => {
    expect(policy.windowKeyInEditor(key({ key: 'Tab' }))).toBe(false);
  });

  it('⌥⌘N 是窗口级「打开便签」，编辑页里也放行', () => {
    expect(policy.windowKeyInEditor(key({ metaKey: true, altKey: true, key: 'n' }))).toBe(true);
    // 其余带 ⌥ 的组合仍归编辑器。
    expect(policy.windowKeyInEditor(key({ metaKey: true, altKey: true, key: 'd' }))).toBe(false);
  });

  it('shift 那几组窗口键也放行', () => {
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: 't' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: 'a' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: 'd' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: 'c' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: 'n' }))).toBe(true);
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: '.', code: 'Period' }))).toBe(true);
  });

  it('编辑器可能占用的键不给窗口', () => {
    // 这些键的命令在边界会返回 false；不能靠 defaultPrevented 判，否则会漏到窗口。
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'd' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'i' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'f' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'a' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'z' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: 'z' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: '[', code: 'BracketLeft' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: ']', code: 'BracketRight' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'ArrowUp' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'ArrowDown' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'Backspace' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, altKey: true, key: 'ArrowUp' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, altKey: true, key: '1' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'b' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: 'i' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: 'k' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, shiftKey: true, key: 'l' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, key: '/', code: 'Slash' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ metaKey: true, altKey: true, key: 'g' }))).toBe(false);
  });

  it('不带修饰键的键不归窗口', () => {
    expect(policy.windowKeyInEditor(key({ key: 'Tab' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ key: 'Space' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ key: 'Enter' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ key: 'F5' }))).toBe(false);
    expect(policy.windowKeyInEditor(key({ altKey: true, key: 'ArrowUp' }))).toBe(false);
  });
});
