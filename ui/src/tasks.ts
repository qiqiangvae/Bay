import { esc, fmtBytes } from './format';
import { I } from './icons';
import { t } from './i18n';

/**
 * 状态栏的任务进度：文件操作、搜索、目录大小、更新下载、Agent 工具调用都登记到这里，
 * 状态栏只显示最新开始的一条；两条以上时尾部出现展开按钮，浮层列出全部运行中的任务。
 *
 * 这里只管「有哪些任务、怎么画」，不关心某个任务怎么收尾：
 * 各来源自己 upsert / patch / drop。完成即移除，不保留历史。
 */

export type TaskUnit = 'bytes' | 'items' | 'scanned' | 'hits' | 'segments' | 'none';
export type TaskSource = 'op' | 'measure' | 'search' | 'update' | 'agent';

export type Task = {
  id: string;
  source: TaskSource;
  icon: keyof typeof I;
  title: string;
  /** 浮层里的第二行。所有来源都给一句，布局才不会跳。 */
  sub: string;
  done: number;
  /** 0 表示拿不到总数：条画成不定式。 */
  total: number;
  unit: TaskUnit;
  /** 文件操作正在扫目录：读数写「扫描中」，而不是 0%。 */
  scanning?: boolean;
  /** 首次出现的时间：状态栏按它排「最新」，进度更新不会让条目跳动。 */
  startedAt: number;
  cancel?: () => void;
  /** 能跳过去的面板；没有就不响应点击。 */
  pageId?: string;
};

const tasks = new Map<string, Task>();
let popOpen = false;
let listener: (() => void) | null = null;
let pending = false;

export function setTaskListener(fn: (() => void) | null): void {
  listener = fn;
}

/** 进度事件可能成百上千条：同一帧里的多次通知合并成一次重绘。 */
function notify(): void {
  if (pending) return;
  pending = true;
  const run = () => {
    pending = false;
    listener?.();
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else setTimeout(run, 0);
}

/** 最新开始的在前。 */
export function taskList(): Task[] {
  return [...tasks.values()].sort((a, b) => b.startedAt - a.startedAt);
}

export function taskOf(id: string): Task | undefined {
  return tasks.get(id);
}

export function upsertTask(task: Task): void {
  const previous = tasks.get(task.id);
  tasks.set(task.id, { ...task, startedAt: previous?.startedAt ?? task.startedAt });
  notify();
}

export function patchTask(id: string, patch: Partial<Task>): void {
  const task = tasks.get(id);
  if (!task) return;
  Object.assign(task, patch);
  notify();
}

export function dropTask(id: string): void {
  if (!tasks.delete(id)) return;
  if (tasks.size < 2) popOpen = false;
  notify();
}

export function taskPopOpen(): boolean {
  return popOpen && tasks.size > 1;
}

export function setTaskPopOpen(open: boolean): void {
  const next = open && tasks.size > 1;
  if (popOpen === next) return;
  popOpen = next;
  notify();
}

function percent(task: Task): number {
  return task.total > 0 ? Math.min(100, Math.round((task.done / task.total) * 100)) : 0;
}

/** 千分位：目录遍历的项数会到六位数，读起来要有分隔。 */
function fmtCount(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 槽位与浮层共用的读数。拿不到总数的任务靠一直在涨的数字证明没卡死。 */
export function taskReadout(task: Task): string {
  if (task.scanning) return t('扫描中');
  if (task.total > 0) return `${percent(task)}%`;
  switch (task.unit) {
    case 'bytes':
      return t('已写入 {bytes}', { bytes: fmtBytes(task.done) });
    case 'hits':
      return t('已找到 {n} 项', { n: fmtCount(task.done) });
    case 'scanned':
      return t('已扫描 {n} 项', { n: fmtCount(task.done) });
    case 'segments':
      return t('已写 {n} 段', { n: fmtCount(task.done) });
    case 'items':
      return t('{n} 项', { n: fmtCount(task.done) });
    default:
      return t('执行中');
  }
}

function bar(task: Task, cls: string): string {
  return task.total > 0
    ? `<span class="${cls}"><i style="width:${percent(task)}%"></i></span>`
    : `<span class="${cls} indet"><i></i></span>`;
}

function moreButton(count: number): string {
  return `<button class="opmore${popOpen ? ' on' : ''}" data-task-more aria-label="${esc(
    t('展开全部 {n} 个任务', { n: count }),
  )}" aria-expanded="${popOpen}"><svg class="g" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg><b>${count}</b></button>`;
}

/** 状态栏右端那一段。没有任务时返回空串，状态栏保持原样。 */
export function taskSlotHTML(): string {
  const list = taskList();
  const task = list[0];
  if (!task) return '';
  const cancel = task.cancel
    ? `<button class="opcancel" data-task-cancel="${esc(task.id)}" title="${esc(t('取消'))}">${esc(t('取消'))}</button>`
    : '';
  const more = list.length > 1 ? moreButton(list.length) : '';
  return `<div class="op">
    <span class="opmain${task.pageId ? '' : ' still'}" data-task-jump="${esc(task.id)}" title="${esc(
      task.pageId ? t('跳到「{name}」', { name: task.title }) : task.title,
    )}">${I[task.icon]}<span class="optx">${esc(task.title)}</span>${bar(task, 'opbar')}<span class="opnum">${esc(
    taskReadout(task),
  )}</span></span>
    ${cancel}${more}
  </div>`;
}

/** 浮层内容：全部运行中的任务，按开始时间从新到旧。 */
export function taskPopHTML(): string {
  const list = taskList();
  if (!list.length) return '';
  const rows = list
    .map(
      (task) => `<div class="task" data-task-jump="${esc(task.id)}" data-task-row="${esc(task.id)}" role="button" title="${esc(
        task.pageId ? t('跳到「{name}」', { name: task.title }) : task.title,
      )}">
      <span class="ticon">${I[task.icon]}</span>
      <div class="tmeta"><div class="t1">${esc(task.title)}</div><div class="t2">${esc(task.sub)}</div></div>
      <span class="tnum">${esc(taskReadout(task))}</span>
      ${
        task.cancel
          ? `<button class="tx" data-task-cancel="${esc(task.id)}" aria-label="${esc(t('取消'))}">×</button>`
          : '<span class="tx-space"></span>'
      }
      <div class="tbar${task.total > 0 ? '' : ' indet'}"><i ${
        task.total > 0 ? `style="width:${percent(task)}%"` : ''
      }></i></div>
    </div>`,
    )
    .join('');
  return `<div class="thead"><span>${esc(t('进行中的任务'))}</span><span class="tcount">${list.length}</span></div><div class="tlist">${rows}</div>`;
}

/** 单测用：清空登记表（不开浮层、不通知）。 */
export function resetTasks(): void {
  tasks.clear();
  popOpen = false;
}
