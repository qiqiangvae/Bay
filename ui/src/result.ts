import { esc } from './format';
import { I } from './icons';
import { defaultResultView, tierFor, type Para } from './translate';

/**
 * 结果面板：agent 产出的一个结果，能钉成一块面板并排看。
 * 对照要「原文段 ↔ 译文段」，所以它只在拿到分块的时候成立；只有整篇译文时退回单栏，
 * 并在面板里说清为什么——不假装有对照。
 */

export type { Para };

export type ResultDoc = {
  /** 面板头与标签上的名字：`译文 · 报告.pdf`。 */
  title: string;
  /** 译文正文（整篇）。 */
  text: string;
  /** 分段对照；没有就是「结果通道还没给结构化块」。 */
  paragraphs: Para[] | null;
  /** 目标语言标签，用于表头。 */
  langLabel: string;
  /** 源文件路径：将来做「源文件已变化」与在 Finder 中显示。 */
  sourcePath: string;
};

export type ResultView = 'translate' | 'compare';

const docs = new Map<string, ResultDoc>();
const views = new Map<string, ResultView>();
const selected = new Map<string, number>();

export function setResultDoc(pageId: string, doc: ResultDoc): void {
  docs.set(pageId, doc);
  if (!views.has(pageId)) {
    views.set(pageId, defaultResultView(panelWidth(pageId)));
  }
}

export function resultDocOf(pageId: string): ResultDoc | undefined {
  return docs.get(pageId);
}

export function forgetResult(pageId: string): void {
  observers.get(pageId)?.observer.disconnect();
  observers.delete(pageId);
  docs.delete(pageId);
  views.delete(pageId);
  selected.delete(pageId);
}

/** 丢掉所有不在场的结果：关标签、关面板区、删工作区之后统一走这里。 */
export function forgetResultsExcept(alive: Set<string>): void {
  const ids = new Set<string>([...docs.keys(), ...views.keys(), ...observers.keys()]);
  for (const pageId of ids) {
    if (!alive.has(pageId)) forgetResult(pageId);
  }
}

/** 这块结果面板当前用哪个视图；宽度够就对照，否则译文。 */
export function resultViewOf(pageId: string): ResultView {
  const current = views.get(pageId);
  if (current) return current;
  return defaultResultView(panelWidth(pageId));
}

export function setResultView(pageId: string, view: ResultView): void {
  views.set(pageId, view);
}

export function selectedParaOf(pageId: string): number {
  return selected.get(pageId) ?? -1;
}

export function selectPara(pageId: string, index: number): void {
  if (index < 0) selected.delete(pageId);
  else selected.set(pageId, index);
}

const observers = new Map<string, TierWatch>();

/** observer 与它当前的观察对象：面板 DOM 被整块重画后，得换到新节点上。 */
type TierWatch = { observer: ResizeObserver; pane: HTMLElement };

/** 面板宽度变了就重算档位：判据是面板宽度，不是窗口宽度。 */
function ensureTierObserver(pageId: string): void {
  if (typeof document === 'undefined' || typeof ResizeObserver === 'undefined') return;
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
  const watch = observers.get(pageId);
  if (watch && watch.pane === pane) return;
  watch?.observer.disconnect();
  observers.delete(pageId);
  if (!pane) return;
  const observer = new ResizeObserver(() => applyResultTier(pageId));
  observer.observe(pane);
  observers.set(pageId, { observer, pane });
}

function panelWidth(pageId: string): number {
  if (typeof document === 'undefined') return 0;
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
  return pane?.clientWidth ?? 0;
}

/** 面板宽度决定对照的排版档位：≥640 双栏、≥420 堆叠、更窄折叠原文。 */
export function applyResultTier(pageId: string): void {
  if (typeof document === 'undefined') return;
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
  if (!pane) return;
  const width = pane.clientWidth;
  if (!width) return;
  const tier = tierFor(width);
  pane.classList.remove('tier-wide', 'tier-mid', 'tier-narrow');
  pane.classList.add(`tier-${tier}`);
}

const paraHTML = (para: Para, index: number, active: boolean): string =>
  `<div class="cmp-p${active ? ' focus' : ''}" data-para="${index}">` +
  `<div class="o"><b class="tag">原文</b>${esc(para.o)}</div>` +
  `<div class="t"><b class="tag">译文</b>${esc(para.t)}` +
  `<span class="para-acts"><button data-paracopy="o">复制原文</button><button data-paracopy="t">复制译文</button></span>` +
  `</div></div>`;

/** 重画一块结果面板的正文。 */
export function paintResult(pageId: string): void {
  const box = document.querySelector<HTMLElement>(`.result-body[data-result="${pageId}"]`);
  if (!box) return;
  const doc = docs.get(pageId);
  if (!doc) {
    box.innerHTML = `<p class="result-empty">还没有结果。</p>`;
    return;
  }
  const view = resultViewOf(pageId);
  const seg = `<span class="seg" role="group" aria-label="视图">` +
    `<button data-resultview="translate" aria-pressed="${view === 'translate'}" class="${view === 'translate' ? 'on' : ''}">译文</button>` +
    `<button data-resultview="compare" aria-pressed="${view === 'compare'}" class="${view === 'compare' ? 'on' : ''}"${doc.paragraphs ? '' : ' disabled'}>对照</button>` +
    `</span>`;

  if (view === 'compare' && doc.paragraphs) {
    const active = selectedParaOf(pageId);
    const head = `<div class="cmp-head"><span>原文</span><span>译文 · ${esc(doc.langLabel)}</span></div>`;
    box.innerHTML =
      `<div class="result-bar">${seg}<span class="result-hint">↑↓ 逐段 · Esc 回译文</span></div>` +
      head +
      `<div class="cmp">${doc.paragraphs.map((para, index) => paraHTML(para, index, index === active)).join('')}</div>`;
  } else {
    const note = doc.paragraphs
      ? ''
      : `<p class="result-note">${I.info}agent 这次没按段返回原文 / 译文，只有整篇译文。重新翻译一次通常会好。</p>`;
    box.innerHTML = `<div class="result-bar">${seg}</div>` + note + `<div class="result-text">${esc(doc.text)}</div>`;
  }
  ensureTierObserver(pageId);
  applyResultTier(pageId);
}
