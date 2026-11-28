import { esc } from './format';
import { ipc } from './ipc';
import { applySizes, cleanFontFamily, DEFAULT_LIST_FONT, scheduleSave, store } from './state';

/**
 * 设置页的字体选择器：输入框 + 自动探测到的字体下拉。
 * 输入框里的字只在打字时当过滤词；提交只认回车与点选，失焦回退，避免把过滤词存成字体。
 * 没装的名字照原样进 CSS，靠系统栈兜底（输入框下面提示一句）。
 */

type Item = { label: string; value: string };

let families: string[] | null = null;
let loading = false;
let pop: HTMLElement | null = null;
let field: HTMLInputElement | null = null;
let items: Item[] = [];
let active = -1;
let filter = '';
/** 指针按在下拉内部（空白或滚动条）时，失焦不算离开：滚动条要能拖。 */
let pointerInPop = false;

const preview = (value: string): string =>
  esc(value ? `"${cleanFontFamily(value)}", ${DEFAULT_LIST_FONT}` : DEFAULT_LIST_FONT);

function popup(): HTMLElement {
  if (!pop) {
    pop = document.createElement('div');
    pop.className = 'fontpop';
    pop.id = 'fontpop';
    pop.setAttribute('role', 'listbox');
    pop.hidden = true;
    pop.addEventListener('mousedown', (event) => {
      const option = (event.target as HTMLElement).closest<HTMLElement>('.fopt');
      if (option) {
        // 防止点下拉项时把焦点从输入框拿走（拿走会先触发失焦回退）。
        event.preventDefault();
        commit(option.dataset.font ?? '');
        return;
      }
      // 点空白或滚动条：允许默认行为（原生滚动条要能拖），松手再把焦点还给输入框。
      pointerInPop = true;
    });
    document.body.appendChild(pop);
  }
  return pop;
}

function build(): void {
  const query = filter.trim().toLowerCase();
  const all = families ?? [];
  const matches = query ? all.filter((name) => name.toLowerCase().includes(query)) : all;
  items = matches.map((name) => ({ label: name, value: name }));
  if (!query) items.unshift({ label: '系统默认', value: '' });
  if (active >= items.length) active = -1;
}

function render(): void {
  const el = popup();
  build();
  const current = store.fontFamily.toLowerCase();
  const body = items
    .map((item, index) => {
      const on = item.value.toLowerCase() === current;
      return (
        `<button type="button" class="fopt${index === active ? ' on' : ''}" role="option" aria-selected="${on}"` +
        ` data-font="${esc(item.value)}" style="font-family:${preview(item.value)}">` +
        `<span class="nm">${esc(item.label)}</span>${on ? '<span class="ck">✓</span>' : ''}</button>`
      );
    })
    .join('');
  const head = families === null
    ? '正在读取字体…'
    : filter.trim()
      ? `匹配 ${items.length} 个字体`
      : `检测到 ${families.length} 个字体`;
  const empty = '<div class="fempty">没有匹配的字体；回车就按输入的名字生效，找不到会退回系统默认。</div>';
  el.innerHTML = `<div class="fpophead">${head}</div><div class="fpoplist">${body || empty}</div>`;
}

function place(): void {
  const el = popup();
  const box = field?.closest('.fontbox')?.getBoundingClientRect() ?? field?.getBoundingClientRect();
  if (!box) return;
  const width = Math.max(box.width, 220);
  el.style.width = `${width}px`;
  const left = Math.min(box.left, window.innerWidth - width - 8);
  el.style.left = `${Math.max(8, left)}px`;
  const height = el.offsetHeight;
  const below = box.bottom + 4;
  const top = below + height > window.innerHeight - 8 ? box.top - height - 4 : below;
  el.style.top = `${Math.max(8, top)}px`;
}

function close(): void {
  if (pop) pop.hidden = true;
  field?.setAttribute('aria-expanded', 'false');
  active = -1;
  filter = '';
}

function open(): void {
  if (!field) return;
  const el = popup();
  el.hidden = false;
  field.setAttribute('aria-expanded', 'true');
  render();
  place();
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
  if (pop && !pop.hidden) {
    render();
    place();
  }
  paintWarn();
}

function commit(raw: string): void {
  const value = cleanFontFamily(raw);
  if (field) field.value = value;
  store.fontFamily = value;
  applySizes();
  scheduleSave();
  paintWarn();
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
    : `未检测到「${value}」，将退回系统默认`;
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
  place();
  pop?.querySelector('.fopt.on')?.scrollIntoView({ block: 'nearest' });
}

const fontInputOf = (node: EventTarget | null): HTMLInputElement | null => {
  const el = node as HTMLElement | null;
  return el instanceof HTMLElement && el.classList.contains('fontinput') ? (el as HTMLInputElement) : null;
};

export function wireFontPicker(): void {
  document.addEventListener('focusin', (event) => {
    const input = fontInputOf(event.target);
    if (!input) return;
    const alreadyOpen = !!pop && !pop.hidden;
    field = input;
    if (alreadyOpen) return;
    input.select();
    filter = '';
    active = -1;
    open();
  });

  document.addEventListener('click', (event) => {
    const input = fontInputOf(event.target);
    if (!input) return;
    field = input;
    if (!pop || pop.hidden) open();
  });

  document.addEventListener('mousedown', (event) => {
    const target = event.target as HTMLElement;
    const caret = target.closest<HTMLElement>('.fontcaret');
    if (caret) {
      event.preventDefault();
      const input = caret.closest('.fontfield')?.querySelector<HTMLInputElement>('.fontinput');
      if (!input) return;
      field = input;
      if (pop && !pop.hidden) {
        close();
      } else {
        input.focus();
        input.select();
        filter = '';
        active = -1;
        open();
      }
      return;
    }
    if (!pop || pop.hidden) return;
    if (pop.contains(target) || target.closest('.fontfield')) return;
    if (field) field.value = store.fontFamily;
    close();
  });

  document.addEventListener('input', (event) => {
    const input = fontInputOf(event.target);
    if (!input) return;
    field = input;
    filter = input.value;
    // 打字过滤时高亮第一项：打了 song 直接回车就选 Songti SC。
    active = 0;
    open();
  });

  document.addEventListener('keydown', (event) => {
    const input = fontInputOf(event.target);
    if (!input) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (pop && !pop.hidden && active >= 0 && items[active]) commit(items[active].value);
      else commit(input.value);
    } else if (event.key === 'Escape' && pop && !pop.hidden) {
      event.preventDefault();
      input.value = store.fontFamily;
      close();
    }
  });

  document.addEventListener('focusout', (event) => {
    if (!fontInputOf(event.target)) return;
    // 正在拖滚动条 / 点下拉空白：焦点只是暂时离开输入框，下拉不关。
    if (pointerInPop) return;
    if (field) field.value = store.fontFamily;
    close();
  });

  document.addEventListener('mouseup', () => {
    if (!pointerInPop) return;
    pointerInPop = false;
    // 滚动条拖完后焦点回到输入框，接着打字就能过滤。
    if (pop && !pop.hidden) field?.focus();
  }, true);

  document.addEventListener('scroll', (event) => {
    if (!pop || pop.hidden) return;
    // 字体列表自己的滚动不算「页面在滚」：忽略它，否则滚一下就关掉下拉。
    if (pop.contains(event.target as Node)) return;
    close();
  }, true);
  window.addEventListener('resize', () => {
    if (pop && !pop.hidden) close();
  });
}
