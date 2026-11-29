import { esc } from './format';
import { mdToHtml } from './md';

/**
 * 结果面板：显示**一份成品**，并把本进程最近提交的若干份排在右缘的竖条上。
 *
 * 一份成品叫 Submission：一次 `bay_result` 调用就是一份，形状是标题 + 段落；
 * 每段一个主文本 `text`，可带一个 `alt` 当对照的另一份（翻译时 text 是译文、alt 是原文）。
 * 没有 `alt` 的成品只有「正文」一个视图——不给点了没用的空按钮。
 *
 * 视图键沿用 `src | trans | cmp`（存进设置的也是这几个值）：`trans` 是主文本，
 * 翻译时它就是译文；换名字会把设置里的旧值一起作废，不值。
 */

export type ResultView = 'src' | 'trans' | 'cmp';

/** 一份成品里的一段。`alt` 是对照用的另一份文本。 */
export type Block = { text: string; alt?: string };

/** agent 的一次提交。 */
export type Submission = {
  id: string;
  /** 出这份成品的哪一轮；卡片据此把「在面板中打开」接回来。 */
  requestId: string;
  at: number;
  title: string;
  /** 源文件路径：状态提示与「在 Finder 中显示」用它。 */
  path?: string;
  kind: 'translation' | 'text';
  /** 目标语言标签（翻译才有）。 */
  lang?: string;
  blocks: Block[];
};

/**
 * 竖条上的上限。20 根 × 16px ≈ 320px，一块面板放得下，所以竖条不需要溢出逻辑；
 * 更早的成品不会丢——对话卡片是全量历史。
 *
 * ponytail: 提交列表按进程记，不按工作区分家；要分区就得把 wsId 塞进每个渲染点。
 */
export const HISTORY_LIMIT = 20;

const history: Submission[] = [];
/** 面板被手动钉到某一份上（停止跟随最新）。 */
const attached = new Map<string, Submission>();
/** 这块面板是否跟随最新的一份；默认跟随。 */
const follows = new Map<string, boolean>();
/** 还没被看过的成品：竖条上带一个小圆点。 */
const unseen = new Set<string>();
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

/** 主文本：段与段之间空一行，和 Markdown 的段落一致。 */
export function submissionText(sub: Submission): string {
  return sub.blocks
    .map((block) => block.text.trim())
    .filter(Boolean)
    .join('\n\n');
}

/** 对照用的另一份文本；一段都没有时是空串（对照因此不成立）。 */
export function submissionAlt(sub: Submission): string {
  return sub.blocks
    .map((block) => (block.alt ?? '').trim())
    .filter(Boolean)
    .join('\n\n');
}

export function canCompare(sub: Submission): boolean {
  return sub.blocks.some((block) => (block.alt ?? '').trim().length > 0);
}

/** 主文本叫什么：翻译是「译文」，其它成品是「正文」。 */
export function mainLabel(sub: Submission | undefined): string {
  return sub?.kind === 'translation' ? '译文' : '正文';
}

/** 提交进来：追加到历史，挤掉最旧的那份。 */
export function pushSubmission(sub: Submission): Submission {
  history.push(sub);
  while (history.length > HISTORY_LIMIT) {
    const gone = history.shift();
    if (!gone) break;
    unseen.delete(gone.id);
    for (const [pageId, item] of attached) if (item.id === gone.id) attached.delete(pageId);
  }
  unseen.add(sub.id);
  return sub;
}

export function submissions(): Submission[] {
  return history;
}

/** 某一轮产出的最新一份成品：卡片的「在面板中打开」用它。 */
export function submissionOfRequest(requestId: string): Submission | undefined {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i].requestId === requestId) return history[i];
  }
  return undefined;
}

export function submissionOfId(id: string): Submission | undefined {
  return history.find((sub) => sub.id === id);
}

/** 把一块面板钉到某一份上；钉到最新那份就恢复跟随。 */
export function attachSubmission(pageId: string, sub: Submission): void {
  attached.set(pageId, sub);
  follows.set(pageId, sub.id === history[history.length - 1]?.id);
  unseen.delete(sub.id);
}

export function isFollowing(pageId: string): boolean {
  return follows.get(pageId) ?? true;
}

/** 这块面板此刻显示的那一份：跟随最新，或者钉住的那份。 */
export function shownSubmission(pageId: string): Submission | undefined {
  if (isFollowing(pageId)) return history[history.length - 1];
  return attached.get(pageId) ?? history[history.length - 1];
}

/** `⌘[` / `⌘]`：在竖条上前后挪一份，到边界就不动。 */
export function stepSubmission(pageId: string, delta: number): void {
  const current = shownSubmission(pageId);
  const at = history.findIndex((sub) => sub.id === current?.id);
  if (at < 0) return;
  const next = Math.min(history.length - 1, Math.max(0, at + delta));
  const target = history[next];
  if (target) attachSubmission(pageId, target);
}

export function isUnseen(id: string): boolean {
  return unseen.has(id);
}

export function forgetResult(pageId: string): void {
  attached.delete(pageId);
  follows.delete(pageId);
  views.delete(pageId);
  scrolls.delete(pageId);
}

/** 丢掉所有不在场的结果：关标签、关面板区、删工作区之后统一走这里。 */
export function forgetResultsExcept(alive: Set<string>): void {
  for (const pageId of [...attached.keys(), ...follows.keys(), ...views.keys(), ...scrolls.keys()]) {
    if (!alive.has(pageId)) forgetResult(pageId);
  }
}

/** 这块结果面板当前用哪个视图。没有对照时只有主文本。 */
export function resultViewOf(pageId: string): ResultView {
  const sub = shownSubmission(pageId);
  const wanted = views.get(pageId) ?? defaultView;
  if (!sub || !canCompare(sub)) return 'trans';
  return wanted === 'src' || wanted === 'cmp' ? wanted : 'trans';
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

const seg = (view: ResultView, showCompare: boolean, label: string): string =>
  showCompare
    ? `<span class="seg" role="group" aria-label="视图">` +
      `<button data-resultview="src" aria-pressed="${view === 'src'}" class="${view === 'src' ? ' on' : ''}">原文</button>` +
      `<button data-resultview="trans" aria-pressed="${view === 'trans'}" class="${view === 'trans' ? ' on' : ''}">${label}</button>` +
      `<button data-resultview="cmp" aria-pressed="${view === 'cmp'}" class="${view === 'cmp' ? ' on' : ''}">对照</button>` +
      `</span>`
    : `<span class="seg" role="group" aria-label="视图">` +
      `<button data-resultview="trans" aria-pressed="true" class="on">${label}</button>` +
      `</span>`;

/** 竖条：一份成品一根小横杠，当前显示的那根是 accent；只有一份时不画。 */
export function railHTML(pageId: string): string {
  if (history.length < 2) return '';
  const shown = shownSubmission(pageId)?.id;
  return history
    .map((sub, index) => {
      const on = sub.id === shown;
      const fresh = !on && unseen.has(sub.id) ? ' fresh' : '';
      return (
        `<button class="vb${on ? ' on' : ''}${fresh}" role="tab" aria-selected="${on}" ` +
        `data-submission="${esc(sub.id)}" title="${esc(`${index + 1}/${history.length} · ${sub.title} · ${clock(sub.at)}`)}"></button>`
      );
    })
    .join('');
}

function clock(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** 重画一块结果面板：竖条 + 吸顶条 + 正文；`data-result` 容器由 panes.ts 提供。 */
export function paintResult(pageId: string): void {
  const box = document.querySelector<HTMLElement>(`.result-body[data-result="${pageId}"]`);
  const pane = box?.closest<HTMLElement>('.pane');
  if (!box || !pane) return;

  const rail = pane.querySelector<HTMLElement>(`.vrail[data-vrail="${pageId}"]`);
  if (rail) {
    rail.innerHTML = railHTML(pageId);
    rail.hidden = history.length < 2;
  }
  pane.classList.toggle('hasrail', history.length > 1);

  const sub = shownSubmission(pageId);
  // 看到哪份，就把那份的「未读点」消掉。
  if (sub) unseen.delete(sub.id);
  if (!sub) {
    box.innerHTML = `<p class="result-empty">还没有结果。</p>`;
    return;
  }

  const view = resultViewOf(pageId);
  const compare = canCompare(sub);
  const label = mainLabel(sub);
  const main = submissionText(sub);
  const alt = submissionAlt(sub);
  // 对照是两块各自滚，外层不能再滚一层。
  box.classList.toggle('split', view === 'cmp');
  const count = paragraphCount(view === 'src' ? alt : main);
  const meta = [sub.lang, count ? `${count} 段` : '', compare ? '' : '只有一份文本'].filter(Boolean).join(' · ');
  const bar =
    `<div class="result-bar">${seg(view, compare, label)}` +
    `<span class="result-meta">${esc(meta)}</span>` +
    `<span class="result-right">` +
    (view === 'cmp'
      ? `<button class="sync-toggle" data-sync="1" aria-pressed="${syncEnabled}" title="上下两块按相同比例滚动">同步滚动</button>`
      : '') +
    `</span></div>`;

  if (view === 'cmp') {
    box.innerHTML =
      bar +
      `<div class="result-split">` +
      block('src', '原文', alt) +
      block('dst', `${label}${sub.lang ? ` · ${esc(sub.lang)}` : ''}`, main) +
      `</div>`;
  } else {
    box.innerHTML = bar + `<div class="result-text">${mdToHtml(view === 'src' ? alt : main)}</div>`;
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
