import { getCurrentWindow } from '@tauri-apps/api/window';
import { demoBgLabel, DEMO_BGS } from './appearance';
import { setDemoLook } from './editor';
import { t } from './i18n';
import { showMenu, type MenuEntry } from './menus';
import { closeImageZoom } from './editor/md/mdzoom';
import { applySizes, isDark, scheduleSave, stepDemoFontSize, store, ws } from './state';
import { isMarkdownName } from './textfile';
import type { DemoBg } from './types';
import { pageById } from './workspace';

/**
 * 演示模式：一块 Markdown 面板临时铺满窗口（同时切系统全屏），正文字号放大，鼠标换成笔尖。
 *
 * 它只是运行期的一层视图态，不进 state.json、不改页面的 editorMode：退出时按进入前的形态装回，
 * 分栏比例与滚动位置都不动。铺满靠 `.win.demo` 那组 CSS，正文的只读装饰由 editor 的 setDemoLook 换。
 */

type Demo = { pageId: string };
type Drag = { pointerId: number; y: number };

let demo: Demo | null = null;
/** 演示里临时换的纸色；null＝跟设置页那一档走，退出演示即清空。 */
let bgOverride: DemoBg | null = null;
let bar: HTMLElement | null = null;
let canvas: HTMLCanvasElement | null = null;
let listeners: AbortController | null = null;
let drag: Drag | null = null;
let barTimer = 0;

/* ============================== 进出 ============================== */

export function toggleDemo(pageId: string): void {
  if (demo?.pageId === pageId) exitDemo();
  else enterDemo(pageId);
}

export function enterDemo(pageId: string): void {
  if (demo) return;
  const page = pageById(ws(), pageId);
  if (!page || page.kind !== 'editor' || !isMarkdownName(page.path)) return;
  // 放大浮层只在编辑页里有意义；进演示前先收起，别让它悬在另一套界面上。
  closeImageZoom();
  demo = { pageId };
  winEl()?.classList.add('demo');
  paintBg();
  paneOf(pageId)?.classList.add('demo');
  markPath(pageId);
  setDemoLook(pageId, true);
  bind();
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'demo-trail';
    canvas.hidden = true;
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'demo-bar';
    bar.hidden = true;
    bar.innerHTML =
      '<span class="dot"></span><span class="tag">演示中</span>' +
      '<button class="b" data-demo="minus" title="缩小字号 ⌘−" aria-label="缩小字号">A−</button>' +
      '<span class="v" data-demo="size"></span>' +
      '<button class="b" data-demo="plus" title="放大字号 ⌘+" aria-label="放大字号">A+</button>' +
      '<button class="b wide" data-demo="bg" title="演示背景" aria-label="演示背景">背景</button>' +
      '<button class="exit" data-demo="exit">退出 <kbd>Esc</kbd></button>';
    bar.addEventListener('click', (event) => {
      const hit = (event.target as HTMLElement).closest<HTMLElement>('[data-demo]');
      const act = hit?.dataset.demo;
      if (act === 'exit') exitDemo();
      else if (act === 'minus') bumpFont(-1);
      else if (act === 'plus') bumpFont(1);
      else if (act === 'bg' && hit) openBgMenu(hit);
    });
    document.body.append(bar);
  }
  bar.hidden = false;
  canvas.hidden = false;
  paintBar();
  resizeTrail();
  clearTrail();
  showBar();
  void setFullscreen(true);
  void watchFullscreen();
}

export function exitDemo(): void {
  const active = demo;
  if (!active) return;
  closeImageZoom();
  demo = null;
  bgOverride = null;
  drag = null;
  listeners?.abort();
  listeners = null;
  const win = winEl();
  win?.classList.remove('demo', 'dragging');
  if (win) delete win.dataset.demobg;
  paneOf(active.pageId)?.classList.remove('demo');
  clearPath();
  setDemoLook(active.pageId, false);
  hideBar();
  if (bar) bar.hidden = true;
  clearTrail();
  if (canvas) canvas.hidden = true;
  void setFullscreen(false);
}

/** 面板 DOM 重建之后把演示标记补回去；正文的只读扩展在 EditorState 里，不用再装一次。 */
export function demoAfterRender(): void {
  if (!demo) return;
  winEl()?.classList.add('demo');
  paneOf(demo.pageId)?.classList.add('demo');
  markPath(demo.pageId);
  resizeTrail();
  showBar();
}

/** 焦点换到别的面板 / 那一页被关掉：演示跟着结束，别让人对着被藏起来的界面按键盘。 */
export function demoDropIfStale(): void {
  if (!demo) return;
  if (ws().focused !== demo.pageId || !pageById(ws(), demo.pageId)) exitDemo();
}

/* ============================== 键盘 ============================== */

/**
 * 演示里的字号键：⌘= / ⌘+ 放大一档，⌘− / ⌘_ 缩小一档；别的键给 null。
 * 这里不能要求「没按 ⇧」：多数布局上 '+' 与 '_' 本身就是 ⇧ 打出来的（⌘+ 实为 ⌘⇧=），
 * 加上这个条件等于把这两个键判死。
 */
export function demoFontDelta(event: KeyboardEvent): number | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  if (event.key === '+' || event.key === '=') return 1;
  if (event.key === '-' || event.key === '_') return -1;
  return null;
}

/** 演示态先吃掉 Esc 与 ⌘+ / ⌘−；返回 true 表示这个键已经处理，窗口级的其它快捷键不用再看。 */
export function demoKeydown(event: KeyboardEvent): boolean {
  if (!demo) return false;
  const meta = event.metaKey || event.ctrlKey;
  if (event.key === 'Escape' && !meta && !event.altKey) {
    event.preventDefault();
    exitDemo();
    return true;
  }
  const delta = demoFontDelta(event);
  if (delta === null) return false;
  event.preventDefault();
  bumpFont(delta);
  return true;
}

/* ============================== 字号浮条 ============================== */

function bumpFont(delta: number): void {
  showBar();
  const next = stepDemoFontSize(store.demoFontSize, delta);
  if (next === store.demoFontSize) return;
  store.demoFontSize = next;
  applySizes();
  scheduleSave();
  paintBar();
  showBar();
}

function paintBar(): void {
  const value = bar?.querySelector<HTMLElement>('[data-demo="size"]');
  if (value) value.textContent = String(store.demoFontSize);
}

function showBar(): void {
  if (!bar || !demo) return;
  bar.classList.add('show');
  window.clearTimeout(barTimer);
  barTimer = window.setTimeout(hideBar, 2600);
}

function hideBar(): void {
  window.clearTimeout(barTimer);
  bar?.classList.remove('show');
}

/* ============================== 纸面 ============================== */

/** 纸色只挂在窗口上：样式表按 data-demobg 取 --demo-bg-*，两套底色由明暗各给一份。 */
function paintBg(): void {
  const win = winEl();
  if (win) win.dataset.demobg = bgOverride ?? store.demoBg;
}

/** 浮条上的「背景」：几档纸色挑一个；换的只影响这一次演示，「恢复默认」回设置页那一档。 */
function openBgMenu(anchor: HTMLElement): void {
  showBar();
  const dark = isDark();
  const rect = anchor.getBoundingClientRect();
  const items: MenuEntry[] = DEMO_BGS.map((bg) => ({
    label: t(demoBgLabel(bg, dark)),
    // 色点借菜单里那一套小圆片（.mi .mic .swatch 读的是 --c）。
    icon: `<span class="swatch" style="--c: var(--demo-bg-${bg})"></span>`,
    check: (bgOverride ?? store.demoBg) === bg,
    act: () => {
      bgOverride = bg === store.demoBg ? null : bg;
      paintBg();
    },
  }));
  if (bgOverride) {
    items.push(
      { sep: true },
      {
        label: t('恢复默认'),
        act: () => {
          bgOverride = null;
          paintBg();
        },
      },
    );
  }
  // 浮条贴在窗口下缘，菜单往上开：pushLevel 会把超出窗口的那一边夹回来。
  showMenu(rect.left, rect.top - 6, items, t('演示背景'));
}

/* ============================== 笔迹 / 拖动 ============================== */

/* 笔迹画在一块常驻 canvas 上：新点补一笔，整层按时间统一褪色。
   每笔的终点都落在相邻两点的中点上，下一笔从同一个中点起笔——切线连续，不会出现折线；
   端点用 butt 帽，相邻两笔在中点正好吻上，也不会因为圆帽重叠再留下一串深点。 */
type InkPoint = { x: number; y: number };

const TRAIL_LIFE = 950;
let inkPrev: InkPoint | null = null;
let inkPrevPrev: InkPoint | null = null;
let inkRaf = 0;
let inkLast = 0;
let inkLastMove = 0;

function accentColor(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1f8f81';
}

function inkCtx(): CanvasRenderingContext2D | null {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return null;
  const dpr = pixelRatio();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function addInkPoint(x: number, y: number): void {
  if (!demo) return;
  const ctx = inkCtx();
  if (!ctx) return;
  const now = performance.now();
  // 指针停了会儿再动 / 位置被系统挪了：别从旧位置拉一条直线过去，重新起笔。
  if (inkPrev && now - inkLastMove > 200) {
    inkPrev = null;
    inkPrevPrev = null;
  }
  if (!inkPrev) {
    inkPrev = { x, y };
    inkLastMove = now;
    return;
  }
  if (Math.hypot(x - inkPrev.x, y - inkPrev.y) <= 1) return;
  const mid = (a: InkPoint, b: InkPoint): InkPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const next = { x, y };
  const end = mid(inkPrev, next);
  ctx.strokeStyle = accentColor();
  ctx.lineWidth = 4.5;
  ctx.globalAlpha = 0.85;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (inkPrevPrev) {
    const start = mid(inkPrevPrev, inkPrev);
    ctx.moveTo(start.x, start.y);
    ctx.quadraticCurveTo(inkPrev.x, inkPrev.y, end.x, end.y);
  } else {
    // 第一笔没有更早的点可用，先画到中点；下一笔会从同一个中点接着走。
    ctx.moveTo(inkPrev.x, inkPrev.y);
    ctx.lineTo(end.x, end.y);
  }
  ctx.stroke();
  inkPrevPrev = inkPrev;
  inkPrev = next;
  inkLastMove = now;
  startInkFade();
}

function startInkFade(): void {
  if (inkRaf) return;
  inkLast = performance.now();
  inkRaf = requestAnimationFrame(fadeInk);
}

/** 每帧按时间把整层墨迹褪一点：约 1s 到接近透明，停笔后也继续褪完。 */
function fadeInk(now: number): void {
  const ctx = inkCtx();
  if (!ctx || !demo) {
    inkRaf = 0;
    return;
  }
  const dt = Math.min(64, Math.max(0, now - inkLast));
  inkLast = now;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = Math.min(0.5, dt / 300);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.restore();
  if (performance.now() - inkLastMove < TRAIL_LIFE) {
    inkRaf = requestAnimationFrame(fadeInk);
  } else {
    inkRaf = 0;
    clearTrail();
  }
}

function clearTrail(): void {
  inkPrev = null;
  inkPrevPrev = null;
  cancelAnimationFrame(inkRaf);
  inkRaf = 0;
  const ctx = inkCtx();
  if (ctx) ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
}

function pixelRatio(): number {
  return Math.min(2, window.devicePixelRatio || 1);
}

function resizeTrail(): void {
  if (!canvas) return;
  const dpr = pixelRatio();
  canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
  canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
}

/** 演示态的指针：笔迹跟着走；左键按住拖动，正文跟着笔滚。 */
function bind(): void {
  if (listeners) return;
  const controller = new AbortController();
  listeners = controller;
  const { signal } = controller;

  document.addEventListener('pointermove', (event) => {
    if (!demo) return;
    addInkPoint(event.clientX, event.clientY);
    showBar();
  }, { signal, passive: true });

  document.addEventListener('pointerdown', (event) => {
    if (!demo || event.button !== 0) return;
    const target = event.target as Element | null;
    if (!target?.closest('.pane.demo')) return;
    // 图片上的 ⌘ 点击留给放大浮层：不启动拖滚，也不拦这次事件（要让它冒到 CodeMirror 的 mousedown / click）。
    if (target.closest('.cm-mdimg') && (event.metaKey || event.ctrlKey)) return;
    drag = { pointerId: event.pointerId, y: event.clientY };
    winEl()?.classList.add('dragging');
    // 左键留给拖动：不做文本选择，也别让 CodeMirror 接住这次按下。
    event.preventDefault();
    event.stopPropagation();
  }, { signal, capture: true });

  document.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const scroller = document.querySelector<HTMLElement>('.pane.demo .cm-scroller');
    if (scroller) scroller.scrollTop -= event.clientY - drag.y;
    drag.y = event.clientY;
  }, { signal, capture: true });

  const endDrag = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag = null;
    winEl()?.classList.remove('dragging');
  };
  document.addEventListener('pointerup', endDrag, { signal, capture: true });
  document.addEventListener('pointercancel', endDrag, { signal, capture: true });
  window.addEventListener('resize', resizeTrail, { signal });
}

/* ============================== 系统全屏 ============================== */

let weWentFullscreen = false;
let fsBusyUntil = 0;

/** 系统全屏只是加一层；窗口不给权限时仍保留应用内铺满。 */
async function setFullscreen(on: boolean): Promise<void> {
  fsBusyUntil = Date.now() + 1600;
  try {
    const win = getCurrentWindow();
    if (on) {
      if (await win.isFullscreen()) return;
      await win.setFullscreen(true);
      if (demo) {
        weWentFullscreen = true;
      } else if (await win.isFullscreen()) {
        // 进全屏途中退出了演示：把它还回去。
        await win.setFullscreen(false);
      }
    } else if (weWentFullscreen) {
      weWentFullscreen = false;
      if (await win.isFullscreen()) await win.setFullscreen(false);
    }
  } catch {
    // 拿不到窗口能力（或用户在动画中又切了一次）就当没全屏，别让演示跟着报错。
    weWentFullscreen = false;
  }
}

/**
 * 用户按系统那套方式退出全屏（绿色按钮 / 原生 Esc）时，把演示也一起收掉；
 * macOS 的全屏进出会发 resize，进出途中用 fsBusyUntil 把那段抖动忽略掉。
 */
let watching = false;
async function watchFullscreen(): Promise<void> {
  if (watching) return;
  watching = true;
  try {
    const win = getCurrentWindow();
    await win.onResized(() => {
      // 只有「是我们把窗口切进全屏的」才认这条：本来就全屏、或全屏没切成时，普通缩放不该结束演示。
      if (!demo || !weWentFullscreen || Date.now() < fsBusyUntil) return;
      void win
        .isFullscreen()
        .then((fullscreen) => {
          if (!fullscreen && demo && Date.now() >= fsBusyUntil) exitDemo();
        })
        .catch(() => {});
    });
  } catch {
    watching = false;
  }
}

/* ============================== DOM 小工具 ============================== */

/**
 * 面板外面还套着布局用的 .cell + .split（各自带着 flex 比例与拖拽缝）。
 * 只藏 .pane 的话空 cell 还占着半屏，所以把这一条祖先链也标出来，让 CSS 把别的 cell 与 grip 收掉。
 */
function markPath(pageId: string): void {
  let el: Element | null = paneOf(pageId);
  while (el && !el.classList.contains('panes')) {
    if (el.classList.contains('cell') || el.classList.contains('split')) el.classList.add('demo-path');
    el = el.parentElement;
  }
}

function clearPath(): void {
  for (const el of document.querySelectorAll('.demo-path')) el.classList.remove('demo-path');
}

function winEl(): HTMLElement | null {
  return document.getElementById('win');
}

function paneOf(pageId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
}
