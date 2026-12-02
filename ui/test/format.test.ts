import { describe, expect, it } from 'vitest';
import { abbrevPath, relativeTo } from '../src/format';

const HOME = '/Users/test';

describe('固定标签第二块的路径缩写', () => {
  it('短路径与「末尾省略」原样返回', () => {
    expect(abbrevPath('/Users/test/Code/Bay/ui/src', HOME, 'fold')).toBe('~/Code/Bay/ui/src');
    expect(abbrevPath('/Users/test/Projects/merchant-site/2026-q4/design', HOME, 'ellipsis')).toBe(
      '~/Projects/merchant-site/2026-q4/design',
    );
  });

  it('中间折叠保留开头与末两段', () => {
    expect(abbrevPath('/Users/test/Projects/merchant-site/2026-q4/design', HOME, 'fold')).toBe('~/…/2026-q4/design');
  });

  it('逐段首字母只压中间段', () => {
    expect(abbrevPath('/Users/test/Projects/merchant-site/2026-q4/design', HOME, 'initial')).toBe(
      '~/P/m/2026-q4/design',
    );
  });

  it('非 home 的绝对路径同样折叠', () => {
    expect(abbrevPath('/Volumes/Ext/2026/项目/设计稿', HOME, 'fold')).toBe('/…/项目/设计稿');
  });
});


describe('相对路径', () => {
  it('同目录直接给文件名，子目录带下来', () => {
    expect(relativeTo('/Users/test/notes', '/Users/test/notes/a.png')).toBe('a.png');
    expect(relativeTo('/Users/test/notes', '/Users/test/notes/img/a.png')).toBe('img/a.png');
  });

  it('上一层用 `..`，跨多级也一路补', () => {
    expect(relativeTo('/Users/test/notes', '/Users/test/assets/a.png')).toBe('../assets/a.png');
    expect(relativeTo('/a/b/c', '/x/y.png')).toBe('../../../x/y.png');
  });

  it('中段相同但不是前缀的目录不算公共部分', () => {
    expect(relativeTo('/Users/test/a', '/Users/test/b/a.png')).toBe('../b/a.png');
  });
});
