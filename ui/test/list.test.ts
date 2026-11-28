import { describe, expect, it } from 'vitest';
import { rowHTML, tileHTML } from '../src/list';
import type { Entry } from '../src/types';

const entry: Entry = {
  name: 'a.txt',
  path: '/Users/ada/Desktop/a.txt',
  kind: 'file',
  size: 12,
  mtimeMs: 0,
  ext: 'txt',
  isHidden: false,
  isBundle: false,
  symlinkTarget: null,
  targetIsDir: false,
  readonly: false,
};

describe('剪切态', () => {
  it('只有命中的条目带 cut 类，选中态照旧', () => {
    expect(rowHTML(entry, 0, false, true)).toContain('class="row cut"');
    expect(rowHTML(entry, 0, true, true)).toContain('class="row sel cut"');
    expect(rowHTML(entry, 0, false)).toContain('class="row"');
    expect(tileHTML(entry, false, true)).toContain('class="tile cut"');
    expect(tileHTML(entry, true, true)).toContain('class="tile sel cut"');
  });
});
