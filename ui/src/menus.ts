import { esc } from './format';

export type MenuEntry =
  | { label: string; hint?: string; disabled?: boolean; act: () => void }
  | { sep: true };

let entries: MenuEntry[] = [];

function menuElement(): HTMLElement | null {
  return document.getElementById('menu');
}

export function showMenu(x: number, y: number, items: MenuEntry[]): void {
  const el = menuElement();
  if (!el) return;
  entries = items;
  let html = '';
  items.forEach((item, index) => {
    if ('sep' in item) {
      html += '<div class="msep"></div>';
      return;
    }
    html += `<div class="mi${item.disabled ? ' dis' : ''}" data-i="${index}">${esc(item.label)}${
      item.hint ? `<span class="hint">${esc(item.hint)}</span>` : ''
    }</div>`;
  });
  el.innerHTML = html;
  el.classList.add('on');
  el.style.left = `${Math.min(x, window.innerWidth - 250)}px`;
  el.style.top = `${Math.min(y, window.innerHeight - Math.min(items.length * 26 + 16, 420))}px`;
}

export function closeMenu(): void {
  const el = menuElement();
  if (!el) return;
  el.classList.remove('on');
  el.innerHTML = '';
  entries = [];
}

export function menuOpen(): boolean {
  return menuElement()?.classList.contains('on') ?? false;
}

export function wireMenus(): void {
  const el = menuElement();
  if (!el) return;
  el.addEventListener('click', (event) => {
    const entry = (event.target as HTMLElement).closest<HTMLElement>('.mi');
    if (!entry || entry.classList.contains('dis')) return;
    const item = entries[Number(entry.dataset.i)];
    closeMenu();
    if (item && !('sep' in item)) item.act();
  });
  document.addEventListener(
    'mousedown',
    (event) => {
      const target = event.target as HTMLElement;
      if (!target.closest?.('#menu')) closeMenu();
    },
    true,
  );
}
