import { t } from '../../i18n';

/**
 * Markdown 正文图片的放大浮层：实时 / 预览 / 演示三个渲染态共用。
 *
 * 入口只在 `mddeco.ts` 的图片控件上：三个态都认 ⌘（或 ⌃）点击。普通单击不拦——
 * 实时态还要靠它把光标放回图片那一行，预览 / 演示则保持手势一致。
 *
 * 浮层自身只是一层视图：图片用正文里那张 data URL，不重新读盘；关掉就恢复焦点，
 * 不改正文、不改编辑器状态。Esc 与点浮层空白处关闭；滚轮 / 捏合以指针为中心缩放，
 * 拖动平移，双击在「适合窗口」与「100%」之间切。
 */

/** 缩放范围：倍率相对图片原始像素。 */
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;
/** 按钮与 ⌘+ / ⌘− 每次走一档。 */
const ZOOM_STEP = 1.25;

/** 适合窗口：四周给浮层控件留位置，且不把小图放大到超过原始像素。 */
export function fitZoom(naturalW: number, naturalH: number, viewW: number, viewH: number): number {
  if (!(naturalW > 0) || !(naturalH > 0)) return 1;
  const availW = Math.max(120, viewW - 128);
  const availH = Math.max(120, viewH - 150);
  return Math.min(1, availW / naturalW, availH / naturalH);
}

export function clampZoom(value: number): number {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, value));
}

/** 以视图中心为原点时，缩放前后的平移量：让 (anchorX, anchorY) 下面的图片点原地不动。 */
export function zoomPan(pan: number, anchor: number, center: number, from: number, to: number): number {
  return pan + (anchor - center - pan) * (1 - to / from);
}

/** 平移量限制在「图片边缘不缩进视口中间」的范围；图比窗口小就只能在正中。 */
export function clampPan(pan: number, content: number, view: number): number {
  const limit = Math.max(0, (content - view) / 2);
  return Math.max(-limit, Math.min(limit, pan));
}

type Drag = { id: number; x: number; y: number; panX: number; panY: number; moved: boolean; onImage: boolean };

let root: HTMLDivElement | null = null;
let stageEl: HTMLDivElement;
let imgEl: HTMLImageElement;
let pctEl: HTMLButtonElement;
let nameEl: HTMLElement;
let metaEl: HTMLElement;

let natural = { w: 0, h: 0 };
let scale = 1;
let fit = 1;
let panX = 0;
let panY = 0;
let drag: Drag | null = null;
/** 最近一次按下是不是落在图上：指针捕获会把 click / dblclick 的目标改成 stage，双击靠它判断。 */
let pressedOnImage = false;
let restoreFocus: HTMLElement | null = null;
let open = false;

function viewport(): { w: number; h: number } {
  return { w: window.innerWidth, h: window.innerHeight };
}

function metaText(): string {
  const size = natural.w > 0 && natural.h > 0 ? `${natural.w} × ${natural.h} · ` : '';
  return `${size}${t('滚动缩放 · 拖动平移 · 双击切换')}`;
}

function apply(): void {
  const { w, h } = viewport();
  panX = clampPan(panX, natural.w * scale, w);
  panY = clampPan(panY, natural.h * scale, h);
  imgEl.style.transform = `translate(calc(-50% + ${panX}px), calc(-50% + ${panY}px)) scale(${scale})`;
  pctEl.textContent = `${Math.round(scale * 100)}%`;
  stageEl.classList.toggle('pannable', natural.w * scale > w || natural.h * scale > h);
}

function fitToWindow(): void {
  const { w, h } = viewport();
  fit = fitZoom(natural.w, natural.h, w, h);
  scale = fit;
  panX = 0;
  panY = 0;
  apply();
}

function setScale(next: number, anchorX?: number, anchorY?: number): void {
  const { w, h } = viewport();
  const to = clampZoom(next);
  if (Math.abs(to - scale) < 0.0005) return;
  const ax = anchorX ?? w / 2;
  const ay = anchorY ?? h / 2;
  panX = zoomPan(panX, ax, w / 2, scale, to);
  panY = zoomPan(panY, ay, h / 2, scale, to);
  scale = to;
  apply();
}

function pick<T extends Element>(selector: string): T {
  const hit = root?.querySelector<T>(selector);
  if (!hit) throw new Error(`md-zoom: 缺少 ${selector}`);
  return hit;
}

function build(): HTMLDivElement {
  if (root) return root;
  root = document.createElement('div');
  root.className = 'md-zoom';
  root.hidden = true;
  root.tabIndex = -1;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('图片放大'));
  root.innerHTML =
    '<div class="md-zoom-stage" data-zoom-stage><img class="md-zoom-img" alt=""></div>' +
    '<div class="md-zoom-cap"><b></b><span></span></div>' +
    '<div class="md-zoom-tools">' +
    `<button type="button" class="minus" data-zoom="out" title="${t('缩小')}" aria-label="${t('缩小')}">−</button>` +
    `<button type="button" class="pct" data-zoom="actual" title="${t('回到 100%')}">100%</button>` +
    `<button type="button" class="plus" data-zoom="in" title="${t('放大')}" aria-label="${t('放大')}">+</button>` +
    '<span class="sep"></span>' +
    `<button type="button" data-zoom="fit">${t('适合窗口')}</button>` +
    `<button type="button" class="close" data-zoom="close">${t('关闭')} <kbd>Esc</kbd></button>` +
    '</div>';
  document.body.append(root);

  stageEl = pick<HTMLDivElement>('[data-zoom-stage]');
  imgEl = pick<HTMLImageElement>('.md-zoom-img');
  pctEl = pick<HTMLButtonElement>('.pct');
  nameEl = pick<HTMLElement>('.md-zoom-cap b');
  metaEl = pick<HTMLElement>('.md-zoom-cap span');
  imgEl.draggable = false;

  stageEl.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    // 指针捕获之后 pointerup.target 永远是 stage，得在按下时先记住是不是按在图上。
    const onImage = Boolean((event.target as Element | null)?.closest('.md-zoom-img'));
    pressedOnImage = onImage;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, panX, panY, moved: false, onImage };
    stageEl.setPointerCapture(event.pointerId);
    stageEl.classList.add('dragging');
  });
  stageEl.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    panX = drag.panX + dx;
    panY = drag.panY + dy;
    apply();
  });
  const endDrag = (event: PointerEvent): void => {
    if (!drag || drag.id !== event.pointerId) return;
    const { moved, onImage } = drag;
    drag = null;
    stageEl.classList.remove('dragging');
    // 点在浮层空白处才关；点图片本身不关（拖动过的那次也不算点击）。
    if (!moved && !onImage) closeImageZoom();
  };
  stageEl.addEventListener('pointerup', endDrag);
  stageEl.addEventListener('pointercancel', endDrag);

  root.addEventListener(
    'wheel',
    (event) => {
      if ((event.target as Element | null)?.closest('.md-zoom-tools')) return;
      event.preventDefault();
      setScale(scale * Math.exp(-event.deltaY * 0.0018), event.clientX, event.clientY);
    },
    { passive: false },
  );

  // 双击切「适合窗口 ↔ 100%」。指针捕获会把 dblclick 的目标改成 stage，所以听在 stage 上，
  // 再用最近一次按下的位置排除「双击空白」。
  stageEl.addEventListener('dblclick', (event) => {
    if (!pressedOnImage) return;
    event.preventDefault();
    if (scale < 0.999) setScale(1, event.clientX, event.clientY);
    else fitToWindow();
  });

  root.addEventListener('click', (event) => {
    const hit = (event.target as Element | null)?.closest<HTMLElement>('[data-zoom]');
    const act = hit?.dataset.zoom;
    if (act === 'close') closeImageZoom();
    else if (act === 'fit') fitToWindow();
    else if (act === 'actual') setScale(1);
    else if (act === 'in') setScale(scale * ZOOM_STEP);
    else if (act === 'out') setScale(scale / ZOOM_STEP);
  });

  window.addEventListener('resize', () => {
    if (!open) return;
    const atFit = Math.abs(scale - fit) < 0.001;
    const { w, h } = viewport();
    fit = fitZoom(natural.w, natural.h, w, h);
    if (atFit) {
      scale = fit;
      panX = 0;
      panY = 0;
    }
    apply();
  });

  return root;
}

export function openImageZoom(src: string, name: string, width = 0, height = 0): void {
  const ui = build();
  if (!open) restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  open = true;
  natural = { w: width || 0, h: height || 0 };
  drag = null;
  nameEl.textContent = name;
  imgEl.alt = name;
  imgEl.onload = () => {
    if (!open) return;
    natural = { w: imgEl.naturalWidth || natural.w, h: imgEl.naturalHeight || natural.h };
    metaEl.textContent = metaText();
    fitToWindow();
  };
  imgEl.src = src;
  metaEl.textContent = metaText();
  ui.hidden = false;
  fitToWindow();
  ui.focus({ preventScroll: true });
}

export function closeImageZoom(): void {
  if (!root || !open) return;
  open = false;
  root.hidden = true;
  drag = null;
  stageEl.classList.remove('dragging');
  imgEl.onload = null;
  if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true });
  restoreFocus = null;
}

export function imageZoomOpen(): boolean {
  return open;
}

/** 浮层开着时先吃自己的键：Esc 关、0 适合窗口、⌘+ / ⌘− 缩放；别的键照常走窗口快捷键。 */
export function imageZoomKeydown(event: KeyboardEvent): boolean {
  if (!open) return false;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeImageZoom();
    return true;
  }
  const meta = event.metaKey || event.ctrlKey;
  if (!meta && !event.altKey && event.key === '0') {
    event.preventDefault();
    fitToWindow();
    return true;
  }
  if (!meta || event.altKey) return false;
  if (event.key === '+' || event.key === '=') {
    event.preventDefault();
    setScale(scale * ZOOM_STEP);
    return true;
  }
  if (event.key === '-' || event.key === '_') {
    event.preventDefault();
    setScale(scale / ZOOM_STEP);
    return true;
  }
  return false;
}
