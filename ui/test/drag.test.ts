import { describe, expect, it } from 'vitest';
import { dropLabel, outsideWindow, resolveDrop, resolveOsDrop } from '../src/drag';

const source = { paneId: 'p1', dir: '/Users/ada/下载', paths: ['/Users/ada/下载/a.txt'] };

describe('页内拖动', () => {
  it('另一块面板的空白：搬进它的当前目录，默认移动', () => {
    expect(resolveDrop({ path: '/Users/ada/文稿', paneId: 'p2' }, source, false)).toEqual({
      action: 'move',
      destDir: '/Users/ada/文稿',
    });
  });

  it('按住 ⌥ 变复制', () => {
    expect(resolveDrop({ path: '/Users/ada/文稿', paneId: 'p2' }, source, true)?.action).toBe('copy');
  });

  it('目录行是落点，同面板也行', () => {
    expect(resolveDrop({ path: '/Users/ada/下载/项目资料' }, source, false)?.destDir).toBe('/Users/ada/下载/项目资料');
  });

  it('同目录、同面板空白、自身子树都不算落点', () => {
    expect(resolveDrop({ path: '/Users/ada/下载', paneId: 'p2' }, source, false)).toBeNull();
    expect(resolveDrop({ path: '/Users/ada/下载', paneId: 'p1' }, source, false)).toBeNull();
    const folder = { ...source, paths: ['/Users/ada/下载/项目资料'] };
    expect(resolveDrop({ path: '/Users/ada/下载/项目资料/子目录' }, folder, false)).toBeNull();
    expect(resolveDrop({ path: '/Users/ada/下载/项目资料' }, folder, false)).toBeNull();
  });

  it('设置页、空落点、没有口径的地方都不是落点', () => {
    expect(resolveDrop(null, source, false)).toBeNull();
    expect(resolveDrop({}, source, false)).toBeNull();
  });

  it('废纸篓忽略修饰键，固定是 trash', () => {
    expect(resolveDrop({ trash: true }, source, true)).toEqual({ action: 'trash', destDir: '' });
  });
});

describe('从 Finder 拖入', () => {
  it('永远是复制，落到面板或目录行', () => {
    expect(resolveOsDrop({ path: '/Users/ada/文稿', paneId: 'p2' })).toEqual({
      action: 'copy',
      destDir: '/Users/ada/文稿',
    });
    expect(resolveOsDrop({ trash: true })?.action).toBe('trash');
    expect(resolveOsDrop(null)).toBeNull();
    expect(resolveOsDrop({})).toBeNull();
  });
});

describe('幽灵文案', () => {
  it('跟着落点与修饰键走', () => {
    expect(dropLabel({ action: 'move', destDir: '/x' }, 3, false)).toBe('移动 3 项');
    expect(dropLabel({ action: 'copy', destDir: '/x' }, 1, false)).toBe('复制 1 项');
    expect(dropLabel(null, 2, true)).toBe('复制 2 项');
    expect(dropLabel({ action: 'trash', destDir: '' }, 2, false)).toBe('移到废纸篓');
  });
});

describe('拖出到窗口外', () => {
  it('只有越出内容区才算交给系统', () => {
    expect(outsideWindow(500, 300, 1200, 800)).toBe(false);
    // 贴着内边缘仍在窗口里：靠边的行、侧栏都还能落。
    expect(outsideWindow(1, 300, 1200, 800)).toBe(false);
    expect(outsideWindow(1199, 799, 1200, 800)).toBe(false);
    // 落在边界上、越出边界（WebKit 可能报负坐标）：交给系统。
    expect(outsideWindow(0, 300, 1200, 800)).toBe(true);
    expect(outsideWindow(1200, 300, 1200, 800)).toBe(true);
    expect(outsideWindow(600, -12, 1200, 800)).toBe(true);
    expect(outsideWindow(600, 812, 1200, 800)).toBe(true);
    expect(outsideWindow(-30, -30, 1200, 800)).toBe(true);
  });
});
