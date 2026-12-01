import { esc } from './format';
import { t } from './i18n';
import { I } from './icons';
import { ipc } from './ipc';
import { applySizes, cleanFontFamily, DEFAULT_LIST_FONT, hooks, scheduleSave, store } from './state';

/**
 * 设置页的字体选择器：只读的值 + 下拉（顶部一个搜索框）。
 * 打开即聚焦搜索框过滤探测到的字体族；检测不到的名字在列表末尾给一条「使用…」，
 * 提交只认回车与点选；没装的名字照原样进 CSS，靠系统栈兜底（输入框下面提示一句）。
 */

type Item = { label: string; value: string; custom?: boolean };

let families: string[] | null = null;
let loading = false;
let pop: HTMLElement | null = null;
let field: HTMLInputElement | null = null;
let search: HTMLInputElement | null = null;
let head: HTMLElement | null = null;
let list: HTMLElement | null = null;
let items: Item[] = [];
let matchCount = 0;
let active = -1;
let filter = '';

const preview = (value: string): string =>
  esc(value ? `"${cleanFontFamily(value)}", ${DEFAULT_LIST_FONT}` : DEFAULT_LIST_FONT);

function popup(): HTMLElement {
  if (pop) return pop;
  pop = document.createElement('div');
  pop.className = 'fontpop';
  pop.id = 'fontpop';
  pop.hidden = true;
  // 搜索框与列表分开画：输入只换计数和列表，焦点留在搜索框里不丢。
  pop.innerHTML =
    `<div class="fsearch">${I.search}<input class="fsearchinput" placeholder="${esc(t('搜索字体'))}" aria-label="${esc(t('搜索字体'))}"` +
    ` autocomplete="off" spellcheck="false"></div>` +
    '<div class="fpophead"></div><div class="fpoplist" role="listbox"></div>';
  search = pop.querySelector<HTMLInputElement>('.fsearchinput');
  head = pop.querySelector<HTMLElement>('.fpophead');
  list = pop.querySelector<HTMLElement>('.fpoplist');

  search?.addEventListener('input', () => {
    filter = search!.value;
    // 打字过滤时高亮第一项：打了 song 直接回车就选 Songti SC。
    active = 0;
    render();
  });
  search?.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active >= 0 && items[active]) commit(items[active].value);
      else if (filter.trim()) commit(filter);
      else close();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      close();
    }
  });

  pop.addEventListener('mousedown', (event) => {
    const option = (event.target as HTMLElement).closest<HTMLElement>('.fopt');
    if (!option) return; // 空白或滚动条：允许默认行为，原生滚动条才拖得动
    event.preventDefault();
    commit(option.dataset.font ?? '');
  });
  document.body.appendChild(pop);
  return pop;
}

function build(): void {
  const query = filter.trim().toLowerCase();
  const all = families ?? [];
  const matches = query ? all.filter((name) => name.toLowerCase().includes(query)) : all;
  matchCount = matches.length;
  items = matches.map((name) => ({ label: name, value: name }));
  if (!query) items.unshift({ label: t('系统默认'), value: '' });
  // 检测不到的名字也留一条出口；放最后，回车优先落到真字体上。
  if (query && !all.some((name) => name.toLowerCase() === query)) {
    items.push({ label: t('使用「{name}」', { name: filter.trim() }), value: filter.trim(), custom: true });
  }
  if (active >= items.length) active = -1;
}

function render(): void {
  const el = popup();
  build();
  const current = store.fontFamily.toLowerCase();
  const body = items
    .map((item, index) => {
      const on = !item.custom && item.value.toLowerCase() === current;
      return (
        `<button type="button" class="fopt${item.custom ? ' custom' : ''}${index === active ? ' on' : ''}"` +
        ` role="option" aria-selected="${on}" data-font="${esc(item.value)}"` +
        ` style="font-family:${preview(item.custom ? '' : item.value)}">` +
        `<span class="nm">${esc(item.label)}</span>${on ? '<span class="ck">✓</span>' : ''}</button>`
      );
    })
    .join('');
  if (head) {
    head.textContent =
      families === null
        ? t('正在读取字体…')
        : filter.trim()
          ? t('匹配 {n} 个字体', { n: matchCount })
          : t('检测到 {n} 个字体', { n: families.length });
  }
  if (list) list.innerHTML = items.length ? body : `<div class="fempty">${t('没有字体')}</div>`;
  if (!el.hidden) place();
}

function place(): void {
  const el = popup();
  const box = field?.closest('.fontbox')?.getBoundingClientRect() ?? field?.getBoundingClientRect();
  if (!box) return;
  const width = Math.max(box.width, 220);
  el.style.width = `${width}px`;
  el.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - width - 8))}px`;
  const below = box.bottom + 4;
  const top = below + el.offsetHeight > window.innerHeight - 8 ? box.top - el.offsetHeight - 4 : below;
  el.style.top = `${Math.max(8, top)}px`;
}

function close(): void {
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  field?.setAttribute('aria-expanded', 'false');
  active = -1;
  filter = '';
  if (search) search.value = '';
}

function open(): void {
  if (!field) return;
  const el = popup();
  if (!el.hidden) {
    // 已经开着：把焦点送回搜索框，别把字段本身当输入框。
    search?.focus();
    return;
  }
  el.hidden = false;
  field.setAttribute('aria-expanded', 'true');
  filter = '';
  active = -1;
  if (search) search.value = '';
  render();
  place();
  search?.focus();
  if (families === null) void load();
}

async function load(): Promise<void> {
  if (loading) return;
  loading = true;
  try {
    families = (await ipc.fontFamilies()).map((name) => name.trim()).filter(Boolean);
  } catch {
    families = [];
  } finally {
    loading = false;
  }
  if (pop && !pop.hidden) render();
  paintWarn();
}

function commit(raw: string): void {
  const value = cleanFontFamily(raw);
  if (field) field.value = value;
  store.fontFamily = value;
  applySizes();
  scheduleSave();
  paintWarn();
  // 设置页那一行的「已改动」标记要跟上；字体选择器不经过 applySetting。
  hooks.settingsChanged();
  close();
}

/**
 * 输入的名字不在探测结果里时，设置行在输入框下面说明会退回默认。
 * 设置页重绘时也用它，所以探测结果还没拿到（null）时不提示。
 */
export function fontWarningText(value: string): string {
  if (!value || families === null) return '';
  return families.some((name) => name.toLowerCase() === value.toLowerCase())
    ? ''
    : t('未检测到「{name}」，将退回系统默认', { name: value });
}

function paintWarn(): void {
  const warn = field?.closest('.fontfield')?.querySelector<HTMLElement>('.fontwarn');
  if (!warn) return;
  const text = fontWarningText(store.fontFamily);
  warn.hidden = !text;
  warn.textContent = text;
}

function moveActive(delta: number): void {
  if (!pop || pop.hidden) open();
  if (!items.length) return;
  active = (active + delta + items.length) % items.length;
  render();
  list?.querySelector('.fopt.on')?.scrollIntoView({ block: 'nearest' });
}

const fontInputOf = (node: EventTarget | null): HTMLInputElement | null => {
  const el = node as HTMLElement | null;
  return el instanceof HTMLElement && el.classList.contains('fontinput') ? (el as HTMLInputElement) : null;
};

export function wireFontPicker(): void {
  document.addEventListener('focusin', (event) => {
    const input = fontInputOf(event.target);
    if (!input) return;
    field = input;
    open();
  });

  document.addEventListener('click', (event) => {
    const input = fontInputOf(event.target);
    if (!input) return;
    field = input;
    open();
  });

  document.addEventListener('mousedown', (event) => {
    const target = event.target as HTMLElement;
    const caret = target.closest<HTMLElement>('.fontcaret');
    if (caret) {
      event.preventDefault();
      const input = caret.closest('.fontfield')?.querySelector<HTMLInputElement>('.fontinput');
      if (!input) return;
      field = input;
      if (pop && !pop.hidden) close();
      else open();
      return;
    }
    if (!pop || pop.hidden) return;
    if (pop.contains(target) || target.closest('.fontfield')) return;
    close();
  });

  // 拖原生滚动条或点下拉空白会让搜索框失焦：松手把焦点还回去，接着打字就能过滤。
  document.addEventListener('mouseup', () => {
    if (!pop || pop.hidden) return;
    if (document.activeElement !== search) search?.focus();
  }, true);

  document.addEventListener('scroll', (event) => {
    if (!pop || pop.hidden) return;
    // 字体列表自己的滚动不算「页面在滚」：忽略它，否则滚一下就关掉下拉。
    if (pop.contains(event.target as Node)) return;
    close();
  }, true);
  window.addEventListener('resize', () => close());
}
