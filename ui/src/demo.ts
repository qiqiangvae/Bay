import { getCurrentWindow } from '@tauri-apps/api/window';
import { setDemoLook } from './editor';
import { applySizes, scheduleSave, stepDemoFontSize, store, ws } from './state';
import { isMarkdownName } from './textfile';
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
  demo = { pageId };
  winEl()?.classList.add('demo');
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
      '<button class="exit" data-demo="exit">退出 <kbd>Esc</kbd></button>';
    bar.addEventListener('click', (event) => {
      const act = (event.target as HTMLElement).closest<HTMLElement>('[data-demo]')?.dataset.demo;
      if (act === 'exit') exitDemo();
      else if (act === 'minus') bumpFont(-1);
      else if (act === 'plus') bumpFont(1);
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
  demo = null;
  drag = null;
  listeners?.abort();
  listeners = null;
  winEl()?.classList.remove('demo', 'dragging');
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

/** 演示态先吃掉 Esc 与 ⌘+ / ⌘−；返回 true 表示这个键已经处理，窗口级的其它快捷键不用再看。 */
export function demoKeydown(event: KeyboardEvent): boolean {
  if (!demo) return false;
  const meta = event.metaKey || event.ctrlKey;
  if (event.key === 'Escape' && !meta && !event.altKey) {
    event.preventDefault();
    exitDemo();
    return true;
  }
  if (meta && !event.altKey && !event.shiftKey && (event.key === '+' || event.key === '=')) {
    event.preventDefault();
    bumpFont(1);
    return true;
  }
  if (meta && !event.altKey && !event.shiftKey && (event.key === '-' || event.key === '_')) {
    event.preventDefault();
    bumpFont(-1);
    return true;
  }
  return false;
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

/* ============================== 笔迹 / 拖动 ============================== */

type Segment = { x1: number; y1: number; x2: number; y2: number; at: number };

const segments: Segment[] = [];
const SEGMENT_LIFE = 950;
let raf = 0;
let lastPoint: { x: number; y: number } | null = null;

function accentColor(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1f8f81';
}

function addSegment(x1: number, y1: number, x2: number, y2: number): void {
  segments.push({ x1, y1, x2, y2, at: performance.now() });
  // 连续快速移动时也不必留一整圈：只留最近一小段，淡出还是同一条轨迹。
  if (segments.length > 240) segments.splice(0, segments.length - 240);
  if (!raf) raf = requestAnimationFrame(drawSegments);
}

function drawSegments(): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const now = performance.now();
  const color = accentColor();
  const dpr = pixelRatio();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let alive = 0;
  for (const segment of segments) {
    const age = (now - segment.at) / SEGMENT_LIFE;
    if (age >= 1) continue;
    alive++;
    ctx.globalAlpha = (1 - age) * 0.68;
    ctx.lineWidth = 1.6 + (1 - age) * 1.7;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(segment.x1, segment.y1);
    ctx.lineTo(segment.x2, segment.y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  while (segments.length && now - segments[0].at >= SEGMENT_LIFE) segments.shift();
  raf = alive ? requestAnimationFrame(drawSegments) : 0;
  if (!alive) ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
}

function clearTrail(): void {
  segments.length = 0;
  lastPoint = null;
  cancelAnimationFrame(raf);
  raf = 0;
  const ctx = canvas?.getContext('2d');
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
    const point = { x: event.clientX, y: event.clientY };
    if (lastPoint && Math.hypot(point.x - lastPoint.x, point.y - lastPoint.y) > 1) {
      addSegment(lastPoint.x, lastPoint.y, point.x, point.y);
    }
    lastPoint = point;
    showBar();
  }, { signal, passive: true });

  document.addEventListener('pointerdown', (event) => {
    if (!demo || event.button !== 0) return;
    const target = event.target as Element | null;
    if (!target?.closest('.pane.demo')) return;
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
