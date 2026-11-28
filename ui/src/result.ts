import { esc } from './format';
import { mdToHtml } from './md';

/**
 * 结果面板：agent 产出的一个结果（译文，以及能拿到时的原文）。三个视图——
 * 原文 / 译文 / 对照；对照是上原文、下译文两块，滚动按相同比例同步。
 * 只有译文时不给原文与对照——不给点了没用的按钮。
 */

export type ResultView = 'src' | 'trans' | 'cmp';

export type ResultDoc = {
  /** 侧栏标签与面板头用的身份：`译文: 报告.pdf`。 */
  title: string;
  /** 译文块。 */
  target: string;
  /** 原文块；agent 没给就是空串。 */
  source: string;
  /** 目标语言标签，用于表头。 */
  langLabel: string;
  /** 源文件路径：状态提示与「在 Finder 中显示」用它。 */
  sourcePath: string;
};

const docs = new Map<string, ResultDoc>();
const views = new Map<string, ResultView>();
/** 每个页面的两块滚动位置：切视图回来不跳。 */
const scrolls = new Map<string, { src: number; dst: number }>();

/** 默认视图来自设置；用户在这块面板里切过之后按这块记。 */
let defaultView: ResultView = 'trans';
/** 对照的同步滚动；也是设置项。 */
let syncEnabled = true;

export function setResultDefaults(view: ResultView, sync: boolean): void {
  defaultView = view;
  syncEnabled = sync;
}

export function setSyncEnabled(next: boolean): void {
  syncEnabled = next;
}

export function syncEnabledOf(): boolean {
  return syncEnabled;
}

export function setResultDoc(pageId: string, doc: ResultDoc): void {
  docs.set(pageId, doc);
  if (!views.has(pageId)) views.set(pageId, defaultView);
}

export function resultDocOf(pageId: string): ResultDoc | undefined {
  return docs.get(pageId);
}

export function forgetResult(pageId: string): void {
  docs.delete(pageId);
  views.delete(pageId);
  scrolls.delete(pageId);
}

/** 丢掉所有不在场的结果：关标签、关面板区、删工作区之后统一走这里。 */
export function forgetResultsExcept(alive: Set<string>): void {
  for (const pageId of [...docs.keys(), ...views.keys(), ...scrolls.keys()]) {
    if (!alive.has(pageId)) forgetResult(pageId);
  }
}

/** 这块结果面板当前用哪个视图。没有原文时对照与原文都不成立，退到译文。 */
export function resultViewOf(pageId: string): ResultView {
  const doc = docs.get(pageId);
  const wanted = views.get(pageId) ?? defaultView;
  if (!doc?.source && wanted !== 'trans') return 'trans';
  return wanted;
}

export function setResultView(pageId: string, view: ResultView): void {
  views.set(pageId, view);
}

/** 右键「导出」用的：现在这块面板在看什么。 */
export function resultExportViewOf(pageId: string): ResultView {
  return resultViewOf(pageId);
}

/** 段数：正文里空行分段的数量，给吸顶条一行读数用。 */
export function paragraphCount(text: string): number {
  return text
    .split(/\n{2,}/)
    .map((item) => item.trim())
    .filter(Boolean).length;
}

const seg = (view: ResultView, canCompare: boolean): string =>
  `<span class="seg" role="group" aria-label="视图">` +
  `<button data-resultview="src" aria-pressed="${view === 'src'}" class="${view === 'src' ? 'on' : ''}"${canCompare ? '' : ' disabled'}  title="${canCompare ? '' : 'agent 这次没给原文'}">原文</button>` +
  `<button data-resultview="trans" aria-pressed="${view === 'trans'}" class="${view === 'trans' ? 'on' : ''}">译文</button>` +
  `<button data-resultview="cmp" aria-pressed="${view === 'cmp'}" class="${view === 'cmp' ? 'on' : ''}"${canCompare ? '' : ' disabled'}  title="${canCompare ? '' : 'agent 这次没给原文'}">对照</button>` +
  `</span>`;

/** 重画一块结果面板的正文；`data-result` 容器由 panes.ts 提供。 */
export function paintResult(pageId: string): void {
  const box = document.querySelector<HTMLElement>(`.result-body[data-result="${pageId}"]`);
  if (!box) return;
  const doc = docs.get(pageId);
  if (!doc) {
    box.innerHTML = `<p class="result-empty">还没有结果。</p>`;
    return;
  }
  const view = resultViewOf(pageId);
  const canCompare = Boolean(doc.source);
  // 对照是两块各自滚，外层不能再滚一层。
  box.classList.toggle('split', view === 'cmp');
  const count = paragraphCount(view === 'src' ? doc.source : doc.target);
  const meta = `${esc(doc.langLabel)}${count ? ` · ${count} 段` : ''}`;
  const bar =
    `<div class="result-bar">${seg(view, canCompare)}` +
    `<span class="result-meta">${meta}</span>` +
    `<span class="result-right">` +
    (view === 'cmp'
      ? `<button class="sync-toggle" data-sync="1" aria-pressed="${syncEnabled}" title="上下两块按相同比例滚动">同步滚动</button>`
      : '') +
    `</span></div>`;

  if (view === 'cmp') {
    box.innerHTML =
      bar +
      `<div class="result-split">` +
      block('src', '原文', doc.source) +
      block('dst', '译文 · ' + esc(doc.langLabel), doc.target) +
      `</div>`;
  } else {
    const text = view === 'src' ? doc.source : doc.target;
    box.innerHTML = bar + `<div class="result-text">${mdToHtml(text)}</div>`;
  }
  wireSync(pageId, box);
}

const block = (key: 'src' | 'dst', label: string, text: string): string =>
  `<div class="result-block">` +
  `<div class="result-label"><span>${label}</span>` +
  `<button class="result-copy" data-copy="${key}">复制</button></div>` +
  `<div class="result-scroll${key === 'src' ? ' src' : ''}" data-scroll="${key}">${mdToHtml(text)}</div>` +
  `</div>`;

/**
 * 两块按百分比绑定：A 滚到 x% 时 B 也到 x%。比例不是像素，因为两块的
 * 总高度不一样（中文普遍比英文短）。关掉开关就各滚各的。
 */
function wireSync(pageId: string, box: HTMLElement): void {
  const blocks = box.querySelectorAll<HTMLElement>('.result-scroll');
  if (blocks.length !== 2) return;
  const [src, dst] = [blocks[0], blocks[1]];
  const pos = scrolls.get(pageId) ?? { src: 0, dst: 0 };
  src.scrollTop = pos.src;
  dst.scrollTop = pos.dst;

  let busy = false;
  const follow = (from: HTMLElement, to: HTMLElement): void => {
    if (busy || !syncEnabled) return;
    const maxFrom = from.scrollHeight - from.clientHeight;
    const maxTo = to.scrollHeight - to.clientHeight;
    if (maxFrom <= 0 || maxTo <= 0) return;
    const next = (from.scrollTop / maxFrom) * maxTo;
    if (Math.abs(to.scrollTop - next) < 1) return;
    busy = true;
    to.scrollTop = next;
    requestAnimationFrame(() => {
      busy = false;
    });
  };
  const save = (): void => {
    scrolls.set(pageId, { src: src.scrollTop, dst: dst.scrollTop });
  };
  src.addEventListener('scroll', () => {
    follow(src, dst);
    save();
  });
  dst.addEventListener('scroll', () => {
    follow(dst, src);
    save();
  });
}
