import { describe, expect, it } from 'vitest';
import { rowHTML, searchRowHTML, tileHTML } from '../src/list';
import type { Entry } from '../src/types';

const entry: Entry = {
  name: 'a.txt',
  path: '/Users/ada/Desktop/a.txt',
  kind: 'file',
  size: 12,
  mtimeMs: 0,
  bornMs: 0,
  ext: 'txt',
  isHidden: false,
  isBundle: false,
  symlinkTarget: null,
  targetIsDir: false,
  readonly: false,
};

describe('拖放落点', () => {
  it('目录行与瓦片带 data-drop，文件不带', () => {
    const dir: Entry = { ...entry, name: '项目', kind: 'dir', ext: null, path: '/Users/ada/Desktop/项目' };
    expect(rowHTML(dir, 0, false)).toContain('data-drop data-drop-dir="/Users/ada/Desktop/项目"');
    expect(tileHTML(dir, false)).toContain('data-drop data-drop-dir="/Users/ada/Desktop/项目"');
    expect(rowHTML(entry, 0, false)).not.toContain('data-drop');
    // 指向目录的符号链接也当目录。
    const link: Entry = { ...entry, name: '快捷方式', kind: 'symlink', targetIsDir: true, path: '/Users/ada/Desktop/快捷方式' };
    expect(rowHTML(link, 0, false)).toContain('data-drop');
  });
});

describe('行间区分', () => {
  it('交替底色按真实索引落在行上，搜索行也一样', () => {
    expect(rowHTML(entry, 0, false)).toContain('class="row"');
    expect(rowHTML(entry, 1, false)).toContain('class="row zebra"');
    expect(rowHTML(entry, 2, false)).not.toContain('zebra');
    expect(rowHTML(entry, 1, true)).toContain('class="row zebra sel"');
    expect(searchRowHTML(entry, 1, false, 'a.txt', '/Users/ada/Desktop')).toContain('searchrow zebra');
    expect(searchRowHTML(entry, 0, false, 'a.txt', '/Users/ada/Desktop')).not.toContain('zebra');
    // 图标视图里没有行，瓦片不带底色类
    expect(tileHTML(entry, false)).not.toContain('zebra');
  });
});

describe('剪切态', () => {
  it('只有命中的条目带 cut 类，选中态照旧', () => {
    expect(rowHTML(entry, 0, false, true)).toContain('class="row cut"');
    expect(rowHTML(entry, 0, true, true)).toContain('class="row sel cut"');
    expect(rowHTML(entry, 0, false)).toContain('class="row"');
    expect(tileHTML(entry, false, true)).toContain('class="tile cut"');
    expect(tileHTML(entry, true, true)).toContain('class="tile sel cut"');
  });
});
