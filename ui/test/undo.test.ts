import { describe, expect, it } from 'vitest';
import { UNDO_DEPTH, buildUndo, pushUndo, type UndoEntry } from '../src/undo';
import type { OpRequest } from '../src/types';

const entry: UndoEntry = { label: '已撤销复制', inverse: { kind: 'trash', paths: ['/a'] } };

describe('撤销：由操作反推反向指令', () => {
  it('复制：只把目标目录下那一层移进废纸篓', () => {
    const op: OpRequest = { kind: 'copy', sources: ['/src/report.html'], destDir: '/dst', policy: 'ask' };
    const created = ['/dst/report.html', '/dst/docs', '/dst/docs/deep/a.md'];
    expect(buildUndo(op, created)).toEqual({
      label: '已撤销复制',
      inverse: { kind: 'trash', paths: ['/dst/report.html', '/dst/docs'] },
    });
  });

  it('移动：搬回源目录，策略固定每次询问', () => {
    const op: OpRequest = { kind: 'move', sources: ['/src/a.txt'], destDir: '/dst', policy: 'replace' };
    expect(buildUndo(op, ['/dst/a.txt'])).toEqual({
      label: '已撤销移动',
      inverse: { kind: 'move', sources: ['/dst/a.txt'], destDir: '/src', policy: 'ask' },
    });
  });

  it('重命名：把新路径改回原名', () => {
    const op: OpRequest = { kind: 'rename', path: '/src/old.txt', newName: 'new.txt' };
    expect(buildUndo(op, ['/src/new.txt'])).toEqual({
      label: '已撤销重命名',
      inverse: { kind: 'rename', path: '/src/new.txt', newName: 'old.txt' },
    });
  });

  it('压缩 / 解压：把新建的那一个移进废纸篓', () => {
    expect(buildUndo({ kind: 'compress', sources: ['/src/报告'], destDir: '/src' }, ['/src/报告.zip'])).toEqual({
      label: '已撤销压缩',
      inverse: { kind: 'trash', paths: ['/src/报告.zip'] },
    });
    expect(buildUndo({ kind: 'extract', archive: '/src/报告.zip' }, ['/src/报告'])).toEqual({
      label: '已撤销解压',
      inverse: { kind: 'trash', paths: ['/src/报告'] },
    });
  });

  it('新建文件夹 / 新建文件：移进废纸篓', () => {
    const folder: OpRequest = { kind: 'mkdir', dir: '/src', name: '未命名文件夹' };
    expect(buildUndo(folder, ['/src/未命名文件夹'])).toEqual({
      label: '已撤销新建',
      inverse: { kind: 'trash', paths: ['/src/未命名文件夹'] },
    });
    const file: OpRequest = { kind: 'makeFile', dir: '/src', name: '未命名.txt' };
    expect(buildUndo(file, ['/src/未命名.txt'])).toEqual({
      label: '已撤销新建',
      inverse: { kind: 'trash', paths: ['/src/未命名.txt'] },
    });
  });

  it('删除：用废纸篓回报的落点搬回原目录', () => {
    const op: OpRequest = { kind: 'trash', paths: ['/src/a.txt', '/src/b.txt'] };
    const created = ['/Users/ada/.Trash/a.txt', '/Users/ada/.Trash/b 2.txt'];
    expect(buildUndo(op, created)).toEqual({
      label: '已放回原处',
      inverse: {
        kind: 'move',
        sources: created,
        destDir: '/src',
        policy: 'ask',
      },
    });
  });

  it('删除：跨目录多选按各自原目录分组', () => {
    const op: OpRequest = { kind: 'trash', paths: ['/a/one.txt', '/b/two.txt', '/a/three.txt'] };
    const created = ['/Users/ada/.Trash/one.txt', '/Users/ada/.Trash/two.txt', '/Users/ada/.Trash/three.txt'];
    expect(buildUndo(op, created)).toEqual({
      label: '已放回原处',
      inverse: [
        {
          kind: 'move',
          sources: ['/Users/ada/.Trash/one.txt', '/Users/ada/.Trash/three.txt'],
          destDir: '/a',
          policy: 'ask',
        },
        { kind: 'move', sources: ['/Users/ada/.Trash/two.txt'], destDir: '/b', policy: 'ask' },
      ],
    });
  });

  it('移动：跨目录多选按各自原目录分组反向搬回', () => {
    const op: OpRequest = { kind: 'move', sources: ['/a/one.txt', '/b/two.txt'], destDir: '/dst', policy: 'replace' };
    expect(buildUndo(op, ['/dst/one.txt', '/dst/two.txt'])).toEqual({
      label: '已撤销移动',
      inverse: [
        { kind: 'move', sources: ['/dst/one.txt'], destDir: '/a', policy: 'ask' },
        { kind: 'move', sources: ['/dst/two.txt'], destDir: '/b', policy: 'ask' },
      ],
    });
  });

  it('移动：先与 sources 配对齐再筛顶层，中间夹深层路径也不按下标错位', () => {
    const op: OpRequest = { kind: 'move', sources: ['/a/dir', '/b/file.txt'], destDir: '/dst', policy: 'ask' };
    expect(buildUndo(op, ['/dst/dir/inner.txt', '/dst/file.txt'])).toEqual({
      label: '已撤销移动',
      inverse: { kind: 'move', sources: ['/dst/file.txt'], destDir: '/b', policy: 'ask' },
    });
  });

  it('落点缺失或数量对不上时不给撤销', () => {
    const op: OpRequest = { kind: 'trash', paths: ['/src/a.txt', '/src/b.txt'] };
    expect(buildUndo(op, ['/Users/ada/.Trash/a.txt', ''])).toBeNull();
    expect(buildUndo(op, ['/Users/ada/.Trash/a.txt'])).toBeNull();
    expect(buildUndo({ kind: 'copy', sources: ['/src/a'], destDir: '/dst', policy: 'ask' }, [])).toBeNull();
    expect(buildUndo({ kind: 'rename', path: '/src/a', newName: 'b' }, [])).toBeNull();
  });
});

describe('撤销栈', () => {
  it('entry 为 null 时不动，超出深度丢最旧的', () => {
    expect(pushUndo([], null)).toEqual([]);
    let stack: UndoEntry[] = [];
    for (let i = 0; i < UNDO_DEPTH + 5; i += 1) {
      stack = pushUndo(stack, { label: `第 ${i} 步`, inverse: { kind: 'trash', paths: [`/p${i}`] } });
    }
    expect(stack).toHaveLength(UNDO_DEPTH);
    expect(stack[stack.length - 1].label).toBe(`第 ${UNDO_DEPTH + 4} 步`);
    expect(stack[0].label).toBe('第 5 步');
    // 原数组不被就地改写，撤销栈是不可变换值。
    const before = [entry];
    pushUndo(before, entry);
    expect(before).toHaveLength(1);
  });
});
