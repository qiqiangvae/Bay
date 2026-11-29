import { describe, expect, it } from 'vitest';
import { clipCount, effectiveClip, pastePlan, type SystemClip } from '../src/clip';
import type { Clipboard } from '../src/types';

const home = '/Users/ada';

const copy = (paths: string[], pbCount = 7): Clipboard => ({ mode: 'copy', paths, pbCount });
const cut = (paths: string[], pbCount = 7): Clipboard => ({ mode: 'cut', paths, pbCount });
const system = (paths: string[], changeCount = 7): SystemClip => ({ changeCount, paths });

describe('有效剪贴板', () => {
  it('系统剪贴板还是我们写的那一份：内部优先，保留剪切语义', () => {
    const clip = cut([`${home}/下载/a.txt`]);
    expect(effectiveClip(clip, system([`${home}/下载/a.txt`]))).toMatchObject({ source: 'app', mode: 'cut' });
    expect(clipCount(clip, system([`${home}/下载/a.txt`]))).toBe(1);
  });

  it('changeCount 对不上：内部过期，改看系统里的文件，一律按复制', () => {
    const clip = cut([`${home}/下载/a.txt`], 3);
    const clip2 = effectiveClip(clip, system([`${home}/文稿/b.pdf`], 9));
    expect(clip2).toMatchObject({ source: 'system', mode: 'copy' });
    expect(clip2?.paths).toEqual([`${home}/文稿/b.pdf`]);
  });

  it('内部过期、系统里也不是文件：没有有效剪贴板', () => {
    expect(effectiveClip(copy([`${home}/下载/a.txt`], 3), system([], 9))).toBeNull();
    expect(effectiveClip(null, null)).toBeNull();
    expect(clipCount(null, system([], 1))).toBe(0);
  });

  it('还没读到系统状态时认内部那份（启动早期刚写进去）', () => {
    expect(effectiveClip(copy([`${home}/下载/a.txt`]), null)?.source).toBe('app');
  });

  it('系统里只有文件才算：一条空路径列表就是空剪贴板', () => {
    expect(clipCount(null, system([]))).toBe(0);
  });
});

describe('粘贴计划', () => {
  it('剪切＝移动，且成功后要清系统剪贴板', () => {
    const clip = effectiveClip(cut([`${home}/下载/a.txt`]), system([`${home}/下载/a.txt`]))!;
    expect(pastePlan(clip, `${home}/文稿`)).toEqual({
      kind: 'move',
      sources: [`${home}/下载/a.txt`],
      clearsPasteboard: true,
    });
  });

  it('外部来源＝复制，不清剪贴板', () => {
    const clip = effectiveClip(null, system([`${home}/文稿/b.pdf`], 2))!;
    expect(pastePlan(clip, `${home}/下载`)).toEqual({
      kind: 'copy',
      sources: [`${home}/文稿/b.pdf`],
      clearsPasteboard: false,
    });
  });

  it('剪切到原目录被拦下；复制到原目录交给 Rust 变「保留两者」', () => {
    const cutClip = effectiveClip(cut([`${home}/下载/a.txt`]), system([`${home}/下载/a.txt`]))!;
    expect(pastePlan(cutClip, `${home}/下载`)).toEqual({ blocked: 'same-dir' });

    const copyClip = effectiveClip(copy([`${home}/下载/a.txt`]), system([`${home}/下载/a.txt`]))!;
    expect(pastePlan(copyClip, `${home}/下载`)).toMatchObject({ kind: 'copy' });
  });

  it('混合来源：有一项不在原目录就不算「已经在当前目录」', () => {
    const paths = [`${home}/下载/a.txt`, `${home}/文稿/b.pdf`];
    const clip = effectiveClip(cut(paths), system(paths))!;
    expect(pastePlan(clip, `${home}/下载`)).toMatchObject({ kind: 'move' });
  });
});
