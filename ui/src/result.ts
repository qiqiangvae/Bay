import { esc } from './format';
import { t } from './i18n';
import { I } from './icons';
import { mdToHtml } from './editor/md/md';

/**
 * 翻译结果面板：显示**一份译文**，并把本进程最近完成的若干份排在右缘的竖条上。
 *
 * 一份译文叫 Submission：一轮里的若干次 `bay_translation` 追加出来的东西，形状是标题 + 段落；
 * 每段一个译文 `dst`，可带一个对应的原文 `src`（有它才有原文 / 对照两个视图）。
 * 一轮结束前这份是**未完成**的：边写边出，但不进竖条、不能导出。
 *
 * 这张面板是**翻译这条能力的呈现面**，不是通用内容容器——视图与字段都是翻译语义；
 * 将来的能力带自己的页面类型与自己的提交工具。
 *
 * 视图键沿用 `src | trans | cmp`（存进设置的也是这几个值）：`trans` 是译文；
 * 换名字会把设置里的旧值一起作废，不值。
 */

export type ResultView = 'src' | 'trans' | 'cmp';

/** 对照里两块怎么摆：左右并排，还是上下两块。 */
export type CompareLayout = 'rows' | 'cols';

/** 左右并排两块各半宽，窄于这个宽度两栏都成了窄条：自动退回上下。 */
export const COLS_MIN_WIDTH = 520;

/**
 * 一份译文里的一段。段是**追加单位**（一次 `bay_translation` 交一批，同一轮累加成一份），
 * 不是排版单位：正文按空行拼回去渲染。`src` 是这段对应的原文，缺了这一段就没有原文可对照。
 */
export type Block = { dst: string; src?: string };

/** 一次提交（一轮翻译）。 */
export type Submission = {
  id: string;
  /** 出这份译文的哪一轮；卡片据此把「在面板中打开」接回来。 */
  requestId: string;
  at: number;
  title: string;
  /** 源文件路径：状态提示与「在 Finder 中显示」用它。 */
  path?: string;
  /** 目标语言标签。 */
  lang?: string;
  /** 这一轮声明的总段数；没有就只报已写段数。 */
  total?: number;
  blocks: Block[];
  /** 一轮结束（`end_turn` / `max_tokens`）之后才是完成态。 */
  done: boolean;
};

/**
 * 竖条上的上限。20 根 × 9px（3px 横杠 + 6px 间距）≈ 180px，一块面板放得下，所以竖条不需要溢出逻辑；
 * 更早的不会丢——对话卡片是全量历史。
 *
 * ponytail: 列表按进程记，不按工作区分家；要分区就得把 wsId 塞进每个渲染点。
 */
export const HISTORY_LIMIT = 20;

const history: Submission[] = [];
/** 面板被手动钉到某一份上（停止跟随最新）。 */
const attached = new Map<string, Submission>();
/** 这块面板是否跟随最新的一份；默认跟随。 */
const follows = new Map<string, boolean>();
/** 还没被看过的完成态提交：竖条上带一个小圆点。 */
const unseen = new Set<string>();
const views = new Map<string, ResultView>();
/** 这块面板手动切过的对照排布；没有就是自动（按宽度和设置里的默认值）。 */
const layouts = new Map<string, CompareLayout>();
/** 上一帧实际画的排布：换了才把两块滚动位置清零。 */
const paintedLayout = new Map<string, CompareLayout>();
/** 每个页面的两块滚动位置：切视图回来不跳。 */
const scrolls = new Map<string, { src: number; dst: number }>();

/** 默认视图来自设置；用户在这块面板里切过之后按这块记。 */
let defaultView: ResultView = 'trans';
/** 对照的同步滚动；也是设置项。 */
let syncEnabled = true;
/** 对照的默认排布；面板太窄时不用它，直接上下。 */
let defaultLayout: CompareLayout = 'cols';

export function setResultDefaults(view: ResultView, sync: boolean, layout: CompareLayout): void {
  defaultView = view;
  syncEnabled = sync;
  defaultLayout = layout;
}

export function setSyncEnabled(next: boolean): void {
  syncEnabled = next;
}

export function syncEnabledOf(): boolean {
  return syncEnabled;
}

/**
 * 这块面板该用哪种排布：手动切过就按手动的；没切过就看宽度——放得下才左右，
 * 放不下自动上下。设置里的默认值只在这块面板没手切、也够宽时生效。
 */
export function compareLayoutOf(pageId: string, width: number): CompareLayout {
  const manual = layouts.get(pageId);
  if (manual) return manual;
  return width >= COLS_MIN_WIDTH ? defaultLayout : 'rows';
}

export function setCompareLayout(pageId: string, layout: CompareLayout): void {
  layouts.set(pageId, layout);
}

/** 译文：段与段之间空一行，和 Markdown 的段落一致。 */
export function submissionText(sub: Submission): string {
  return sub.blocks
    .map((block) => block.dst.trim())
    .filter(Boolean)
    .join('\n\n');
}

/** 原文；一段都没有时是空串（对照因此不成立）。 */
export function submissionSrc(sub: Submission): string {
  return sub.blocks
    .map((block) => (block.src ?? '').trim())
    .filter(Boolean)
    .join('\n\n');
}

export function canCompare(sub: Submission): boolean {
  return sub.blocks.some((block) => (block.src ?? '').trim().length > 0);
}

/** 主文本在这一行里叫什么：这张面板只有译文。 */
export function mainLabel(): string {
  return t('译文');
}

/** agent 交上来一批：同一轮同一个 id 追加，第一次出现就建一份。 */
export function appendChunk(chunk: {
  id: string;
  requestId: string;
  title?: string;
  path?: string;
  lang?: string;
  total?: number;
  blocks: { dst: string; src?: string }[];
}): Submission {
  const current = history.find((sub) => sub.id === chunk.id);
  if (current) {
    current.blocks.push(...chunk.blocks);
    if (chunk.title) current.title = chunk.title;
    if (chunk.path) current.path = chunk.path;
    if (chunk.lang) current.lang = chunk.lang;
    if (chunk.total) current.total = chunk.total;
    return current;
  }
  const created: Submission = {
    id: chunk.id,
    requestId: chunk.requestId,
    at: Date.now(),
    title: chunk.title || t('译文'),
    path: chunk.path,
    lang: chunk.lang,
    total: chunk.total,
    blocks: [...chunk.blocks],
    done: false,
  };
  history.push(created);
  while (history.length > HISTORY_LIMIT) {
    const gone = history.shift();
    if (!gone) break;
    unseen.delete(gone.id);
    for (const [pageId, item] of attached) if (item.id === gone.id) attached.delete(pageId);
  }
  return created;
}

/** 兜底造出来的一份（正文标签解析出来的）：直接进历史。 */
export function pushSubmission(sub: Submission): Submission {
  history.push(sub);
  while (history.length > HISTORY_LIMIT) {
    const gone = history.shift();
    if (!gone) break;
    unseen.delete(gone.id);
    for (const [pageId, item] of attached) if (item.id === gone.id) attached.delete(pageId);
  }
  if (sub.done) unseen.add(sub.id);
  return sub;
}

/** 一轮结束：这份转完成态，进竖条、可导出。 */
export function finishSubmission(requestId: string): Submission | undefined {
  const sub = submissionOfRequest(requestId);
  if (!sub) return undefined;
  sub.done = true;
  if (sub.blocks.length) unseen.add(sub.id);
  return sub;
}

/** 这一轮被取消或失败：未完成的那份丢掉，面板回到上一份。 */
export function dropSubmission(requestId: string): void {
  const at = history.findIndex((sub) => sub.requestId === requestId && !sub.done);
  if (at >= 0) history.splice(at, 1);
}

export function submissions(): Submission[] {
  return history;
}

/** 竖条上只排完成态的那些。 */
export function completedSubmissions(): Submission[] {
  return history.filter((sub) => sub.done);
}

/** 某一轮产出的最新一份：卡片的「在面板中打开」用它。 */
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

/** 这块面板此刻显示的那一份：跟随最新（可以是未完成的那份，边写边出），或者钉住的那份。 */
export function shownSubmission(pageId: string): Submission | undefined {
  if (isFollowing(pageId)) return history[history.length - 1];
  return attached.get(pageId) ?? history[history.length - 1];
}

/** `⌘[` / `⌘]`：在完成态里前后挪一份，到边界就不动。 */
export function stepSubmission(pageId: string, delta: number): void {
  const done = completedSubmissions();
  const current = shownSubmission(pageId);
  const at = done.findIndex((sub) => sub.id === current?.id);
  const from = at < 0 ? done.length - 1 : at;
  const next = Math.min(done.length - 1, Math.max(0, from + delta));
  const target = done[next];
  if (target) attachSubmission(pageId, target);
}

export function isUnseen(id: string): boolean {
  return unseen.has(id);
}

export function forgetResult(pageId: string): void {
  attached.delete(pageId);
  follows.delete(pageId);
  views.delete(pageId);
  layouts.delete(pageId);
  paintedLayout.delete(pageId);
  scrolls.delete(pageId);
}

/** 丢掉所有不在场的结果：关标签、关面板区、删工作区之后统一走这里。 */
export function forgetResultsExcept(alive: Set<string>): void {
  for (const pageId of [...attached.keys(), ...follows.keys(), ...views.keys(), ...layouts.keys(), ...scrolls.keys()]) {
    if (!alive.has(pageId)) forgetResult(pageId);
  }
}

/** 这块结果面板当前用哪个视图。没有原文时只有译文。 */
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

const seg = (view: ResultView, showCompare: boolean, label: string): string =>
  showCompare
    ? `<span class="seg" role="group" aria-label="${t('视图')}">` +
      `<button data-resultview="src" aria-pressed="${view === 'src'}" class="${view === 'src' ? ' on' : ''}">${t('原文')}</button>` +
      `<button data-resultview="trans" aria-pressed="${view === 'trans'}" class="${view === 'trans' ? ' on' : ''}">${label}</button>` +
      `<button data-resultview="cmp" aria-pressed="${view === 'cmp'}" class="${view === 'cmp' ? ' on' : ''}">${t('对照')}</button>` +
      `</span>`
    : `<span class="seg" role="group" aria-label="${t('视图')}">` +
      `<button data-resultview="trans" aria-pressed="true" class="on">${label}</button>` +
      `</span>`;

/** 对照排布的两态开关：上下 / 左右，只在对照视图里出现，和「同步滚动」同属右组。 */
const splitSeg = (layout: CompareLayout): string =>
  `<span class="seg inbar" role="group" aria-label="${t('对照排布')}">` +
  `<button data-split="rows" aria-pressed="${layout === 'rows'}" aria-label="${t('上下对照')}" title="${t('上下对照')}" ` +
  `class="${layout === 'rows' ? 'on' : ''}">${I.splitD}</button>` +
  `<button data-split="cols" aria-pressed="${layout === 'cols'}" aria-label="${t('左右对照')}" title="${t('左右对照')}" ` +
  `class="${layout === 'cols' ? 'on' : ''}">${I.splitR}</button>` +
  `</span>`;

/** 竖条：一份成品一根小横杠，当前显示的那根是 accent；只有一份时不画。 */
export function railHTML(pageId: string): string {
  const done = completedSubmissions();
  if (done.length < 2) return '';
  const shown = shownSubmission(pageId)?.id;
  return done
    .map((sub, index) => {
      const on = sub.id === shown;
      const fresh = !on && unseen.has(sub.id) ? ' fresh' : '';
      return (
        `<button class="vb${on ? ' on' : ''}${fresh}" role="tab" aria-selected="${on}" ` +
        `data-submission="${esc(sub.id)}" title="${esc(`${index + 1}/${done.length} · ${sub.title} · ${clock(sub.at)}`)}"></button>`
      );
    })
    .join('');
}

/** 这一份在完成态里的位置（吸顶条认人用）；未完成时是 undefined。 */
export function positionOf(sub: Submission): number | undefined {
  const at = completedSubmissions().findIndex((item) => item.id === sub.id);
  return at < 0 ? undefined : at + 1;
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

  const doneCount = completedSubmissions().length;
  const rail = pane.querySelector<HTMLElement>(`.vrail[data-vrail="${pageId}"]`);
  if (rail) {
    rail.innerHTML = railHTML(pageId);
    rail.hidden = doneCount < 2;
  }
  pane.classList.toggle('hasrail', doneCount > 1);

  const sub = shownSubmission(pageId);
  // 看到哪份，就把那份的「未读点」消掉。
  if (sub) unseen.delete(sub.id);
  if (!sub) {
    box.innerHTML = `<p class="result-empty">${t('还没有结果。')}</p>`;
    return;
  }

  const view = resultViewOf(pageId);
  const layout = compareLayoutOf(pageId, pane.clientWidth);
  const compare = canCompare(sub);
  const label = mainLabel();
  const main = submissionText(sub);
  const alt = submissionSrc(sub);
  // 对照是两块各自滚，外层不能再滚一层；左右时整块正文也不再缩（见 style.css）。
  box.classList.toggle('split', view === 'cmp');
  box.classList.toggle('cols', view === 'cmp' && layout === 'cols');
  const count = sub.blocks.length;
  const position = positionOf(sub);
  const meta = [
    position ? t('第 {n} 份', { n: position }) : t('进行中'),
    position ? clock(sub.at) : '',
    parentName(sub.path),
    sub.lang ? t(sub.lang) : '',
    count ? t('{n} 段', { n: count }) : '',
    compare ? '' : t('只有原文缺失，对照用不了'),
  ]
    .filter(Boolean)
    .join(' · ');
  const bar =
    `<div class="result-bar">${seg(view, compare, label)}` +
    `<span class="result-meta">${esc(meta)}</span>` +
    `<span class="result-right">` +
    (view === 'cmp'
      ? splitSeg(layout) +
        `<button class="sync-toggle" data-sync="1" aria-pressed="${syncEnabled}" ` +
        `title="${layout === 'rows' ? t('上下两块按相同比例滚动') : t('左右两块按相同比例滚动')}"><span class="lb">${t('同步滚动')}</span></button>`
      : '') +
    `</span></div>`;

  if (view === 'cmp') {
    // 换了排布两块高度全变，存的滚动位置作废。
    if (paintedLayout.get(pageId) !== layout) {
      paintedLayout.set(pageId, layout);
      scrolls.delete(pageId);
    }
    box.innerHTML =
      bar +
      `<div class="result-split${layout === 'cols' ? ' cols' : ''}">` +
      block('src', t('原文'), alt) +
      block('dst', `${label}${sub.lang ? ` · ${esc(t(sub.lang))}` : ''}`, main) +
      `</div>`;
  } else {
    box.innerHTML = bar + `<div class="result-text">${mdToHtml(view === 'src' ? alt : main)}</div>`;
  }
  wireSync(pageId, box);
  watchWidth(pane);
}

const block = (key: 'src' | 'dst', label: string, text: string): string =>
  `<div class="result-block">` +
  `<div class="result-label"><span>${label}</span>` +
  `<button class="result-copy" data-copy="${key}">${t('复制')}</button></div>` +
  `<div class="result-scroll${key === 'src' ? ' src' : ''}" data-scroll="${key}">${mdToHtml(text)}</div>` +
  `</div>`;

/**
 * 面板宽度变了要重新挑排布：窄了自动回上下、拉宽回默认，手切过的面板不受影响
 * （`compareLayoutOf` 先看手动值）。面板每次重画都是新节点，断开后取消观察。
 */
let widthWatch: ResizeObserver | undefined;
function watchWidth(pane: HTMLElement): void {
  widthWatch ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (!el.isConnected) {
        widthWatch?.unobserve(el);
        continue;
      }
      const pageId = el.dataset.pane;
      const box = el.querySelector<HTMLElement>('.result-body');
      if (!pageId || !box || !box.classList.contains('split')) continue;
      const want = compareLayoutOf(pageId, el.clientWidth) === 'cols';
      if (want !== box.classList.contains('cols')) paintResult(pageId);
    }
  });
  widthWatch.observe(pane);
}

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

/** 吸顶条里的父目录名：两块同名译文就靠它分开。 */
function parentName(path: string | undefined): string {
  if (!path) return '';
  const at = path.lastIndexOf('/');
  const parent = at > 0 ? path.slice(0, at) : '';
  const last = parent.slice(parent.lastIndexOf('/') + 1);
  return last;
}
