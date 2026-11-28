import { describe, expect, it } from 'vitest';
import { kindSummary, sizeKey, totalSize, type SizeInfo } from '../src/size';
import type { Entry } from '../src/types';

const entry = (name: string, kind: Entry['kind'], size = 0, mtimeMs = 0): Entry => ({
  name,
  path: `/Users/ada/下载/${name}`,
  kind,
  size,
  mtimeMs,
  bornMs: 0,
  ext: null,
  isHidden: false,
  isBundle: false,
  symlinkTarget: null,
  targetIsDir: false,
  readonly: false,
});

const none = (): SizeInfo => ({ bytes: 0, files: 0, dirs: 0 });

describe('简介：目录大小的缓存键', () => {
  it('目录自己变了（mtime 变了）就换一个键', () => {
    expect(sizeKey(entry('a', 'dir', 0, 100))).toContain('100');
    expect(sizeKey(entry('a', 'dir', 0, 100))).not.toBe(sizeKey(entry('a', 'dir', 0, 200)));
  });
});

describe('简介：合计', () => {
  it('文件直接相加，目录取缓存，没算到的算未完成', () => {
    const entries = [entry('a.txt', 'file', 1000), entry('b', 'dir', 0, 5)];
    const sizes = new Map<string, SizeInfo>();
    const pending = totalSize(entries, sizes, none());
    expect(pending.size.bytes).toBe(1000);
    expect(pending.pending).toBe(true);

    sizes.set(sizeKey(entries[1]), { bytes: 5000, files: 3, dirs: 2 });
    const done = totalSize(entries, sizes, none());
    expect(done.size).toEqual({ bytes: 6000, files: 4, dirs: 2 });
    expect(done.pending).toBe(false);
  });

  it('正在算的那一段也算进合计，但仍标未完成', () => {
    const entries = [entry('a.txt', 'file', 1000), entry('b', 'dir', 0, 5)];
    const partial: SizeInfo = { bytes: 250, files: 1, dirs: 1 };
    const result = totalSize(entries, new Map(), partial);
    expect(result.size.bytes).toBe(1250);
    expect(result.size.files).toBe(2);
    expect(result.size.dirs).toBe(1);
    expect(result.pending).toBe(true);
  });

  it('没有目录时没有未完成态', () => {
    const result = totalSize([entry('a', 'file', 7), entry('b', 'symlink')], new Map(), none());
    expect(result.size).toEqual({ bytes: 7, files: 2, dirs: 0 });
    expect(result.pending).toBe(false);
  });
});

describe('简介：种类摘要', () => {
  it('分文件与文件夹两种数', () => {
    expect(kindSummary([entry('a', 'file'), entry('b', 'dir'), entry('c', 'symlink')])).toBe('2 个文件、1 个文件夹');
    expect(kindSummary([entry('a', 'file')])).toBe('1 个文件');
    expect(kindSummary([entry('b', 'dir'), entry('c', 'dir')])).toBe('2 个文件夹');
  });
});
