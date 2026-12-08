import { beforeEach, describe, expect, it } from 'vitest';
import { dropTask, resetTasks, setTaskPopOpen, taskList, taskPopHTML, taskReadout, taskSlotHTML, upsertTask, type Task } from '../src/tasks';

const task = (patch: Partial<Task>): Task => ({
  id: 'op:1',
  source: 'op',
  icon: 'copy',
  title: '复制',
  sub: '到 图片',
  done: 0,
  total: 0,
  unit: 'bytes',
  startedAt: 1,
  ...patch,
});

beforeEach(() => resetTasks());

describe('状态栏任务槽位', () => {
  it('压缩没有总数：不定式条 + 已写入字节', () => {
    upsertTask(task({ title: '压缩', done: 1.25 * 1024 ** 3 }));
    const html = taskSlotHTML();
    expect(html).toContain('压缩');
    expect(html).toContain('已写入 1.3 GB');
    expect(html).toContain('opbar indet');
  });

  it('解压有总数：给百分比，不给不定式条', () => {
    upsertTask(task({ title: '解压', done: 21, total: 50 }));
    const html = taskSlotHTML();
    expect(html).toContain('42%');
    expect(html).not.toContain('indet');
  });

  it('还在数成员的时候说「扫描中」', () => {
    upsertTask(task({ title: '解压', scanning: true }));
    expect(taskSlotHTML()).toContain('扫描中');
  });

  it('只有一条时不给展开按钮', () => {
    upsertTask(task({}));
    const html = taskSlotHTML();
    expect(html).not.toContain('data-task-more');
  });

  it('两条以上时出现展开按钮，带上任务数', () => {
    upsertTask(task({ id: 'a', title: '复制', startedAt: 2 }));
    upsertTask(task({ id: 'b', title: '压缩', startedAt: 1 }));
    const html = taskSlotHTML();
    expect(html).toContain('data-task-more');
    expect(html).toContain('<b>2</b>');
  });

  it('状态栏只画最新开始的那一条', () => {
    upsertTask(task({ id: 'a', title: '新任务', startedAt: 2 }));
    upsertTask(task({ id: 'b', title: '旧任务', startedAt: 1 }));
    const html = taskSlotHTML();
    expect(html).toContain('新任务');
    expect(html).not.toContain('旧任务');
  });

  it('没有取消函数就不画取消键；能跳转才有可点的样式', () => {
    upsertTask(task({}));
    expect(taskSlotHTML()).not.toContain('data-task-cancel');
    expect(taskSlotHTML()).toContain('opmain still');
    upsertTask(task({ cancel: () => {}, pageId: 'p1' }));
    expect(taskSlotHTML()).toContain('data-task-cancel');
    expect(taskSlotHTML()).not.toContain('opmain still');
  });
});

describe('任务浮层', () => {
  it('列出全部运行中的任务，最新在前', () => {
    upsertTask(task({ id: 'a', title: '复制', startedAt: 2 }));
    upsertTask(task({ id: 'b', title: '压缩', startedAt: 1 }));
    const html = taskPopHTML();
    expect(html).toContain('进行中的任务');
    expect(html.indexOf('复制')).toBeLessThan(html.indexOf('压缩'));
    expect(html).toContain('tcount">2');
  });

  it('移除后不再出现；掉到一条时浮层自动收起', () => {
    upsertTask(task({ id: 'a', startedAt: 2 }));
    upsertTask(task({ id: 'b', startedAt: 1 }));
    setTaskPopOpen(true);
    dropTask('a');
    expect(taskList().map((t) => t.id)).toEqual(['b']);
    expect(taskPopHTML()).not.toContain('tcount">2');
  });

  it('读数：不定式按单位说人话', () => {
    expect(taskReadout(task({ unit: 'hits', done: 86 }))).toBe('已找到 86 项');
    expect(taskReadout(task({ unit: 'scanned', done: 42318 }))).toBe('已扫描 42,318 项');
    expect(taskReadout(task({ unit: 'segments', done: 34 }))).toBe('已写 34 段');
    expect(taskReadout(task({ unit: 'none' }))).toBe('执行中');
  });
});
