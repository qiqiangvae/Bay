import { describe, expect, it } from 'vitest';
import { canEditText, isEditFamily, matchesOpenPattern, opensInEditor } from '../src/textfile';

describe('matchesOpenPattern', () => {
  it('`*` 匹配任意串，只认文件名', () => {
    expect(matchesOpenPattern('a.draft', '*.draft')).toBe(true);
    expect(matchesOpenPattern('a.md', '*.draft')).toBe(false);
  });

  it('`?` 匹配一个字符，且不区分大小写', () => {
    expect(matchesOpenPattern('NOTE.TXT', 'note.???')).toBe(true);
    expect(matchesOpenPattern('note.txt2', 'note.???')).toBe(false);
  });

  it('一行一条，命中任意一条就算', () => {
    expect(matchesOpenPattern('notes-2026', '*.draft\nnotes-*')).toBe(true);
    expect(matchesOpenPattern('blank', '')).toBe(false);
    expect(matchesOpenPattern('blank', '\n\n')).toBe(false);
  });

  it('正则元字符按字面算', () => {
    expect(matchesOpenPattern('a+b.md', 'a+b.md')).toBe(true);
    expect(matchesOpenPattern('axb.md', 'a+b.md')).toBe(false);
  });
});

describe('opensInEditor', () => {
  it('类型族按扩展名命中', () => {
    expect(opensInEditor('README.md', ['md'], '')).toBe(true);
    expect(opensInEditor('conf.yml', ['config'], '')).toBe(true);
    expect(opensInEditor('main.rs', ['code'], '')).toBe(true);
  });

  it('固定文件名按归属算', () => {
    expect(opensInEditor('Makefile', ['config'], '')).toBe(true);
    expect(opensInEditor('Makefile', ['code'], '')).toBe(false);
  });

  it('没选类型、也没通配就不进（默认交给系统）', () => {
    expect(opensInEditor('README.md', [], '')).toBe(false);
  });

  it('通配补白名单之外的类型', () => {
    expect(opensInEditor('x.draft', [], '*.draft')).toBe(true);
    expect(opensInEditor('x.draft', [], '*.md')).toBe(false);
  });
});

describe('canEditText', () => {
  it('白名单照旧可用', () => {
    expect(canEditText('a.md', [], '')).toBe(true);
  });

  it('设置里放行的类型，右键与 ⌘↵ 也认', () => {
    expect(canEditText('a.draft', [], '')).toBe(false);
    expect(canEditText('a.draft', ['text'], '*.draft')).toBe(true);
  });
});

describe('isEditFamily', () => {
  it('只认五个族', () => {
    expect(isEditFamily('md')).toBe(true);
    expect(isEditFamily('markdown')).toBe(false);
  });
});
