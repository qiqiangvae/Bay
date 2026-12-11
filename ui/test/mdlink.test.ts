import { describe, expect, it } from 'vitest';
import { anchorLine, normalizePath, parseLinkTarget, slugOf } from '../src/editor/md/mdlink';

describe('链接落点', () => {
  it('外链与 mailto 交给系统', () => {
    expect(parseLinkTarget('https://bay.qiqiang.online', '/tmp')).toEqual({
      kind: 'external',
      url: 'https://bay.qiqiang.online',
    });
    expect(parseLinkTarget('mailto:a@b.com', '/tmp')).toEqual({ kind: 'external', url: 'mailto:a@b.com' });
  });

  it('锚点只认 # 开头，解码后交给正文', () => {
    expect(parseLinkTarget('#本周做完的', '/tmp')).toEqual({ kind: 'anchor', fragment: '本周做完的' });
    expect(parseLinkTarget('#%E6%9C%AC%E5%91%A8', '/tmp')).toEqual({ kind: 'anchor', fragment: '本周' });
    expect(parseLinkTarget('#', '/tmp')).toEqual({ kind: 'none' });
  });

  it('相对路径按文档目录展开，锚点 / 查询串不参与文件定位', () => {
    expect(parseLinkTarget('./周报.md', '/Users/q/笔记')).toEqual({ kind: 'path', path: '/Users/q/笔记/周报.md' });
    expect(parseLinkTarget('../资料/数据.pdf#第3页', '/Users/q/笔记')).toEqual({
      kind: 'path',
      path: '/Users/q/资料/数据.pdf',
    });
    expect(parseLinkTarget('图%20一.png', '/Users/q/笔记')).toEqual({ kind: 'path', path: '/Users/q/笔记/图 一.png' });
  });

  it('绝对路径与 file: URL 都归成本地路径', () => {
    expect(parseLinkTarget('/Users/q/a.md', '/tmp')).toEqual({ kind: 'path', path: '/Users/q/a.md' });
    expect(parseLinkTarget('file:///Users/q/%E4%B8%80.md', '/tmp')).toEqual({ kind: 'path', path: '/Users/q/一.md' });
  });

  it('便签没有目录时相对路径不猜；别的 scheme 当普通文字', () => {
    expect(parseLinkTarget('./a.md', null)).toEqual({ kind: 'none' });
    expect(parseLinkTarget('javascript:alert(1)', '/tmp')).toEqual({ kind: 'none' });
    expect(parseLinkTarget('', '/tmp')).toEqual({ kind: 'none' });
  });
});

describe('路径归一', () => {
  it('收掉 . 与 ..；走不回上一级的相对路径保留 ..', () => {
    expect(normalizePath('/a/b/../c/./d')).toBe('/a/c/d');
    expect(normalizePath('/a/../../b')).toBe('/b');
    expect(normalizePath('../a/../b')).toBe('../b');
    expect(normalizePath('/')).toBe('/');
  });
});

describe('本文锚点', () => {
  const doc = ['# 周报', '', '## 本周做完的', '', '### **搜索**剪枝', '', '## 下周'].join('\n');

  it('标题原文与 slug 都能命中，返回 1 基行号', () => {
    expect(anchorLine(doc, '本周做完的')).toBe(3);
    expect(anchorLine(doc, '搜索剪枝')).toBe(5);
  });

  it('slug 忽略行内标记、把空白折成 -', () => {
    expect(slugOf('**搜索** 剪枝')).toBe('搜索-剪枝');
    expect(slugOf('Hello, World!')).toBe('hello-world');
  });

  it('找不到、或空标题回 0', () => {
    expect(anchorLine(doc, '不存在的标题')).toBe(0);
    expect(anchorLine(doc, '  ')).toBe(0);
  });
});