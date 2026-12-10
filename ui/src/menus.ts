import { esc } from './format';
import { t } from './i18n';
import { hideTip } from './tip';

/**
 * 右键菜单：一级 + 子菜单、勾选、键盘导航、边缘翻转、滚动与无障碍。
 * 菜单里不放禁用项——不可用的动作在场景表（menu.ts）阶段就被省略。
 */
export type MenuEntry =
  | {
      label: string;
      hint?: string;
      check?: boolean;
      /** 行首图标 HTML：动作的表图标、打开方式的应用图标、配色的色点。 */
      icon?: string;
      /** 工具栏 ⋯ 菜单里的灰项；右键菜单不放灰项。 */
      disabled?: boolean;
      /** 异步子菜单的占位行：不可点。 */
      loading?: boolean;
      sub?: MenuEntry[];
      /** 子菜单内容现取：先推一行加载态，`fill` 拿到后原地替换，不闪整块菜单。 */
      lazy?: (fill: (items: MenuEntry[]) => void) => void;
      /** 行尾带一个数量框（初值就是它）：插几行、隔几个这类可以一次说清的次数。 */
      count?: number;
      /** 带数量框的项收到框里的数，其余项收到 undefined。 */
      act?: (count?: number) => void;
    }
  | { sep: true };

type Level = { el: HTMLElement; items: MenuEntry[]; focus: number };

let levels: Level[] = [];
let typeBuf = '';
let typeAt = 0;

function root(): HTMLElement | null {
  return document.getElementById('menu');
}

function usable(item: MenuEntry): item is Exclude<MenuEntry, { sep: true }> {
  return !('sep' in item) && !item.disabled && !item.loading;
}

function actionIndexes(items: MenuEntry[]): number[] {
  const out: number[] = [];
  items.forEach((item, index) => {
    if (usable(item)) out.push(index);
  });
  return out;
}

function itemHTML(item: MenuEntry, index: number): string {
  if ('sep' in item) return '<div class="msep" role="separator"></div>';
  // 勾选列常驻：没有勾的项也留出这一格，否则带 ✓ 的那一行（如「显示隐藏文件」）比上下行右缩一格。
  const check = `<span class="ck">${item.check ? '✓' : ''}</span>`;
  const icon = item.icon ? `<span class="mic">${item.icon}</span>` : '';
  const hint = item.hint ? `<span class="hint">${esc(item.hint)}</span>` : '';
  const count = item.count === undefined ? '' : `<input class="mi-num" inputmode="numeric" value="${item.count}" aria-label="${esc(item.label)}">`;
  const branch = Boolean(item.sub || item.lazy);
  const arrow = branch ? '<span class="arrow">›</span>' : '';
  const role = item.check === undefined ? 'menuitem' : 'menuitemradio';
  const checked = item.check === undefined ? '' : ` aria-checked="${item.check}"`;
  const popup = branch ? ' aria-haspopup="true" aria-expanded="false"' : '';
  const disabled = item.disabled ? ' aria-disabled="true"' : '';
  const cls = item.disabled || item.loading ? 'mi dis' : 'mi';
  return `<div class="${cls}" role="${role}" tabindex="-1" data-i="${index}"${checked}${popup}${disabled}>${check}${icon}<span class="lb">${esc(
    item.label,
  )}</span>${hint}${count}${arrow}</div>`;
}

/** 这一项的个数框（没有就是 null）。 */
function countField(level: Level, index: number): HTMLInputElement | null {
  return level.el.querySelector<HTMLInputElement>(`.mi[data-i="${index}"] input.mi-num`);
}

/**
 * 有一行带个数框：键盘焦点跟到那一行并全选，走开就把框放手——不然接着敲的数字会落进上一行。
 * 鼠标悬停也走这里，所以「移到那一行直接敲数字」不用先点一下。
 */
function syncCount(level: Level): void {
  level.el.querySelectorAll<HTMLInputElement>('input.mi-num').forEach((node) => {
    const at = Number(node.closest<HTMLElement>('.mi')?.dataset.i);
    if (at !== level.focus) node.blur();
  });
  const field = level.focus < 0 ? null : countField(level, level.focus);
  if (field && document.activeElement !== field) {
    field.focus();
    field.select();
  }
}

function focusIndex(level: Level, index: number): void {
  level.el.querySelectorAll('.mi').forEach((node) => node.removeAttribute('data-focus'));
  level.focus = index;
  const node = index < 0 ? null : level.el.querySelector<HTMLElement>(`.mi[data-i="${index}"]`);
  if (node) {
    node.setAttribute('data-focus', '');
    node.scrollIntoView({ block: 'nearest' });
  }
  syncCount(level);
}

/** 收起某一级之后的所有子菜单。 */
function closeDeeper(level: Level): void {
  const at = levels.indexOf(level);
  if (at < 0) return;
  while (levels.length > at + 1) {
    const gone = levels.pop();
    gone?.el.remove();
  }
  level.el.querySelectorAll('.mi[aria-expanded="true"]').forEach((node) => node.setAttribute('aria-expanded', 'false'));
}

function pushLevel(
  items: MenuEntry[],
  x: number,
  y: number,
  label?: string,
  parentRect?: DOMRect,
  header?: string,
): Level | null {
  const host = root();
  if (!host) return null;
  const el = document.createElement('div');
  el.className = 'menu';
  el.setAttribute('role', 'menu');
  // 第一行那个标题是给人看的；读屏用同一句话当菜单名，别在菜单名和正文里各念一次。
  if (header) el.setAttribute('aria-label', header);
  else if (label) el.setAttribute('aria-label', label);
  el.innerHTML = `<div class="menu-scroll">${(header ? `<div class="mh" aria-hidden="true">${esc(header)}</div>` : '') + items.map(itemHTML).join('')}</div>`;
  el.style.visibility = 'hidden';
  el.style.left = '0px';
  el.style.top = '0px';
  host.append(el);

  const box = el.getBoundingClientRect();
  const gap = 6;
  let left = x;
  let top = y;
  // 贴右时翻到反方向：子菜单回贴父菜单左缘，一级菜单直接翻到光标左侧。
  if (left + box.width > window.innerWidth - gap) {
    left = parentRect ? parentRect.left + gap - box.width : x - box.width;
  }
  if (left < gap) left = gap;
  if (top + box.height > window.innerHeight - gap) top = window.innerHeight - gap - box.height;
  if (top < gap) top = gap;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  // 入场缩放的锚点：光标落在这张菜单里的位置（贴着窗口哪一侧开，就从哪一角长出来）。
  // 翻过位置之后 x / y 可能在菜单外面，夹进盒子里。
  el.style.setProperty('--ox', `${Math.max(0, Math.min(box.width, x - left))}px`);
  el.style.setProperty('--oy', `${Math.max(0, Math.min(box.height, y - top))}px`);
  el.style.visibility = '';

  const level: Level = { el, items, focus: -1 };
  levels.push(level);
  const first = actionIndexes(items)[0] ?? -1;
  focusIndex(level, first);
  return level;
}

function openSub(level: Level, index: number): void {
  const item = level.items[index];
  if (!item || 'sep' in item) return;
  if (!item.sub?.length && !item.lazy) return;
  // 这一项的子菜单已经开着就不重建：鼠标在同一项的子元素之间移动会再触发 mouseover，
  // 重建会让子菜单闪一下、焦点跳回它的第一项。
  const openAt = level.el.querySelector<HTMLElement>('.mi[aria-expanded="true"]');
  if (openAt && Number(openAt.dataset.i) === index) return;
  closeDeeper(level);
  const node = level.el.querySelector<HTMLElement>(`.mi[data-i="${index}"]`);
  if (!node) return;
  node.setAttribute('aria-expanded', 'true');
  const parentRect = level.el.getBoundingClientRect();
  const top = node.getBoundingClientRect().top - 6;
  if (item.sub) {
    if (item.sub.length) pushLevel(item.sub, parentRect.right - 6, top, item.label, parentRect);
    return;
  }
  if (!item.lazy) return;
  const child = pushLevel([{ label: t('正在查找应用…'), loading: true }], parentRect.right - 6, top, item.label, parentRect);
  if (!child) return;
  item.lazy((items) => {
    if (!levels.includes(child)) return;
    if (!items.length) {
      if (levels[levels.length - 1] === child) levels.pop()?.el.remove();
      return;
    }
    child.items = items;
    child.el.innerHTML = items.map(itemHTML).join('');
    // 换上一整张列表后可能顶出视口下缘，重新夹一次。
    const box = child.el.getBoundingClientRect();
    if (box.top + box.height > window.innerHeight - 6) {
      child.el.style.top = `${Math.max(6, window.innerHeight - 6 - box.height)}px`;
    }
  });
}

/** 个数框里的数：空着、写了 0 或写了不算数的，都按 1 办。 */
function countIn(level: Level, index: number): number | undefined {
  const field = countField(level, index);
  if (!field) return undefined;
  const n = Number.parseInt(field.value, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 999) : 1;
}

function activate(level: Level, index: number): void {
  const item = level.items[index];
  if (!item || !usable(item)) return;
  if (item.sub || item.lazy) {
    openSub(level, index);
    return;
  }
  const count = countIn(level, index);
  closeMenu();
  item.act?.(count);
}

function moveFocus(level: Level, step: number): void {
  const indexes = actionIndexes(level.items);
  if (!indexes.length) return;
  const at = indexes.indexOf(level.focus);
  const next = indexes[(at + step + indexes.length) % indexes.length];
  focusIndex(level, next);
  const item = level.items[next];
  if (item && !('sep' in item) && (item.sub || item.lazy)) openSub(level, next);
  else closeDeeper(level);
}

function typeahead(level: Level, key: string): void {
  if (Date.now() - typeAt > 600) typeBuf = '';
  typeAt = Date.now();
  typeBuf += key.toLowerCase();
  const total = level.items.length;
  for (let step = 1; step <= total; step += 1) {
    const index = (level.focus + step + total) % total;
    const item = level.items[index];
    if (!item || 'sep' in item) continue;
    if (!item.label.toLowerCase().startsWith(typeBuf)) continue;
    focusIndex(level, index);
    if (item.sub || item.lazy) openSub(level, index);
    else closeDeeper(level);
    return;
  }
}

function onKey(event: KeyboardEvent): void {
  if (!levels.length) return;
  const level = levels[levels.length - 1];
  const swallow = (): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  // 个数框里：回车确认、上下换行、Esc 收起；数字与退格归输入框自己，别的键别抢。
  if ((event.target as HTMLElement | null)?.closest?.('input.mi-num')) {
    if (event.key === 'Enter') {
      swallow();
      activate(level, level.focus);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      swallow();
      closeMenu();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      swallow();
      moveFocus(level, event.key === 'ArrowDown' ? 1 : -1);
    }
    return;
  }
  switch (event.key) {
    case 'Escape':
    case 'Tab':
      swallow();
      closeMenu();
      return;
    case 'ArrowDown':
      swallow();
      moveFocus(level, 1);
      return;
    case 'ArrowUp':
      swallow();
      moveFocus(level, -1);
      return;
    case 'Home':
      swallow();
      focusIndex(level, actionIndexes(level.items)[0] ?? -1);
      return;
    case 'End':
      swallow();
      focusIndex(level, actionIndexes(level.items).pop() ?? -1);
      return;
    case 'Enter':
    case ' ':
      swallow();
      activate(level, level.focus);
      return;
    case 'ArrowRight': {
      swallow();
      const item = level.items[level.focus];
      if (item && !('sep' in item) && (item.sub || item.lazy)) openSub(level, level.focus);
      return;
    }
    case 'ArrowLeft': {
      swallow();
      if (levels.length < 2) return;
      levels.pop()?.el.remove();
      const parent = levels[levels.length - 1];
      const opener = parent.el.querySelector<HTMLElement>('.mi[aria-expanded="true"]');
      if (!opener) return;
      opener.setAttribute('aria-expanded', 'false');
      focusIndex(parent, Number(opener.dataset.i));
      return;
    }
    default:
      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) {
        swallow();
        typeahead(level, event.key);
        return;
      }
      // 其它键（含 ⌘ 组合）先收起菜单，再让快捷键照常生效。
      closeMenu();
  }
}

function levelOf(node: HTMLElement): Level | null {
  return levels.find((level) => level.el.contains(node)) ?? null;
}

/** 打开菜单；同一时刻只有一套菜单。 */
export function showMenu(x: number, y: number, items: MenuEntry[], label?: string, header?: string): void {
  // 气泡（z 95）比菜单（z 90）高：悬停在按钮上直接点开菜单时，先把气泡收掉。
  hideTip();
  clearNow();
  if (!items.length) return;
  const host = root();
  if (!host) return;
  host.classList.add('on');
  pushLevel(items, x, y, label, undefined, header);
}

/** 菜单正开着、指针下的东西又不在菜单里：菜单开着时整个窗口都归它，这一下只该把菜单收掉。 */
export function menuSwallows(target: EventTarget | null): boolean {
  if (!levels.length) return false;
  return !(target as HTMLElement | null)?.closest?.('.menu');
}

/** 收盘比开盘快一档：DOM 收 110ms 再拆（.menu.closing 里那组 transition 的时长）。 */
const CLOSE_MS = 110;
let closeTimer: number | undefined;

/** 立刻拆干净：换一张新菜单时用，别让上一张在淡出里跟新的叠在一起。 */
function clearNow(): void {
  const host = root();
  if (!host) return;
  window.clearTimeout(closeTimer);
  host.innerHTML = '';
  host.classList.remove('on');
  levels = [];
}

export function closeMenu(): void {
  const host = root();
  if (!host || !levels.length) return;
  // 层级先清空：键盘与点击立刻回到面板，正在淡出的这层不吃事件（.closing 里 pointer-events: none）。
  for (const level of levels) level.el.classList.add('closing');
  levels = [];
  window.clearTimeout(closeTimer);
  closeTimer = window.setTimeout(() => {
    host.innerHTML = '';
    host.classList.remove('on');
  }, CLOSE_MS);
}

export function menuOpen(): boolean {
  return levels.length > 0;
}

export function wireMenus(): void {
  const host = root();
  if (!host) return;

  // 菜单里的一下只归菜单：点菜单项不该换焦点，点别处只把菜单收掉。
  // 开着的时候 .menuroot 铺满窗口（点别处不乱点），这些事件到这里就被截住，不会落到面板与侧栏上。
  host.addEventListener('pointerdown', (event) => event.stopPropagation());
  host.addEventListener('click', (event) => event.stopPropagation());
  host.addEventListener('contextmenu', (event) => event.stopPropagation());

  // 个数框只收数字，最多三位；清空就当 1。
  host.addEventListener('input', (event) => {
    const node = event.target as HTMLInputElement;
    if (!node.classList?.contains('mi-num')) return;
    const digits = node.value.replace(/\D/g, '').slice(0, 3);
    if (digits !== node.value) node.value = digits;
  });

  host.addEventListener('click', (event) => {
    const node = (event.target as HTMLElement).closest<HTMLElement>('.mi');
    if (!node) return;
    const level = levelOf(node);
    if (!level) return;
    event.stopPropagation();
    activate(level, Number(node.dataset.i));
  });

  host.addEventListener('mouseover', (event) => {
    const node = (event.target as HTMLElement).closest<HTMLElement>('.mi');
    if (!node) return;
    const level = levelOf(node);
    if (!level) return;
    const index = Number(node.dataset.i);
    // 焦点已经在这项上也要照常展开子菜单：打开菜单时第一项就是预选中的，鼠标移到它身上
    // 没有焦点变化，按焦点早退会让第一项的子菜单永远打不开。
    if (level.focus !== index) focusIndex(level, index);
    const item = level.items[index];
    if (item && !('sep' in item) && (item.sub || item.lazy)) openSub(level, index);
    else closeDeeper(level);
  });

  // 收起菜单盯 pointerdown，不盯 mousedown：面板列表空白处按下会 preventDefault（起框选），
  // 浏览器随后不再补发 mousedown，盯 mousedown 就收不到这次按下——菜单只能靠 Esc 关。
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!levels.length) return;
      const target = event.target as HTMLElement;
      if (target.closest?.('.menu')) return;
      closeMenu();
    },
    true,
  );
  document.addEventListener('wheel', () => closeMenu(), true);
  window.addEventListener('resize', () => closeMenu());
  window.addEventListener('blur', () => closeMenu());
  document.addEventListener('keydown', onKey, true);
}
