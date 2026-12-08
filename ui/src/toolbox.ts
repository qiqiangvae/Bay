import { esc } from './format';
import { I } from './icons';
import { t } from './i18n';

/**
 * 工具箱：侧栏左下角一枚入口 + 向上浮出的工具卡片。
 *
 * 工具箱自己是启动器，不占面板区；每个工具仍是一个页面（便签页、Hosts 页），
 * 打开方式由 `main.ts` 注入的 `open` 决定，这里不认具体工具。
 *
 * 卡片挂在 body 上而不是侧栏里：玻璃皮肤的侧栏带 `backdrop-filter`，那会立一个层叠上下文，
 * 卡片再怎么给 z-index 也出不了侧栏，横向越过侧栏右缘的那一截会被面板区盖掉。
 * 挂到根层后定位改按视口算（`place`）。
 */

export type ToolboxBadge = { text: string; tone: 'accent' | 'warn' | 'muted' };

export type ToolboxTool = {
  /** 稳定 id：图标底色、角标定位与测试都用它。 */
  id: string;
  /** 取当前图标主题下的那一枚；换线框 / Lucide 后浮层重画也跟着换。 */
  icon: () => string;
  name: () => string;
  hint: () => string;
  /** 右上角的快捷键提示（便签用），与角标二选一。 */
  keyHint?: string;
  /** 右上角的角标（Hosts 的「待应用 / N 启用」）。 */
  badge?: () => ToolboxBadge | null;
  /** 工具页上有没有要看一眼的状态：有就在左下角入口上压一枚小点。 */
  dirty?: () => boolean;
  open: () => void;
};

let tools: ToolboxTool[] = [];
let pop: HTMLElement | null = null;
let open = false;
let closing: number | undefined;

export function mountToolbox(): void {
  if (pop) return;
  if (!document.querySelector<HTMLElement>('.sidebar')) return;
  pop = document.createElement('div');
  pop.className = 'toolbox-pop';
  pop.id = 'toolbox-pop';
  pop.hidden = true;
  document.body.appendChild(pop);
  pop.addEventListener('click', (event) => {
    const tile = (event.target as HTMLElement).closest<HTMLElement>('[data-tool]');
    if (!tile) return;
    const tool = tools.find((item) => item.id === tile.dataset.tool);
    setOpen(false, false);
    tool?.open();
  });
  document.addEventListener('click', (event) => {
    if (!open) return;
    const target = event.target as HTMLElement;
    if (target.closest('#toolbox-pop') || target.closest('[data-act="toolbox"]')) return;
    setOpen(false, false);
  });
  window.addEventListener('resize', () => place());
}

export function setToolboxTools(next: ToolboxTool[]): void {
  tools = next;
  if (open) render();
  updateDot();
}

export function toolboxOpen(): boolean {
  return open;
}

export function toggleToolbox(): void {
  setOpen(!open);
}

export function closeToolbox(): void {
  setOpen(false, false);
}

/** 工具页状态变了：角标就地换，入口上那枚小点跟着亮 / 灭；浮层没开时不重建。 */
export function syncToolboxStatus(): void {
  updateDot();
  if (!pop || !open) return;
  for (const tool of tools) {
    const badge = tool.badge?.() ?? null;
    const el = pop.querySelector<HTMLElement>(`[data-tool-badge="${CSS.escape(tool.id)}"]`);
    if (!badge) {
      el?.remove();
      continue;
    }
    if (!el) {
      render();
      return;
    }
    el.textContent = badge.text;
    el.className = `toolbox-badge ${badge.tone}`;
  }
}

/** 界面语言换了：浮层开着就重拼文案。 */
export function refreshToolbox(): void {
  if (open) render();
  updateDot();
}

export function toolboxDirty(): boolean {
  return tools.some((tool) => Boolean(tool.dirty?.()));
}

/** 侧栏宽度 / 窄轨形态变了：浮层开着就重新贴到入口上方。 */
export function placeToolbox(): void {
  place();
}

function setOpen(next: boolean, focus = true): void {
  if (next === open) {
    if (next) {
      render();
      place();
    }
    return;
  }
  open = next;
  updateDot();
  updateButton();
  if (!pop) return;
  if (closing !== undefined) {
    window.clearTimeout(closing);
    closing = undefined;
  }
  if (next) {
    render();
    pop.hidden = false;
    requestAnimationFrame(() => {
      if (!pop || !open) return;
      pop.classList.add('open');
      place();
      if (focus) {
        window.setTimeout(() => {
          if (open) pop?.querySelector<HTMLElement>('.toolbox-tile')?.focus();
        }, 60);
      }
    });
  } else {
    pop.classList.remove('open');
    closing = window.setTimeout(() => {
      closing = undefined;
      if (!open && pop) pop.hidden = true;
    }, 160);
  }
}

function updateButton(): void {
  const button = document.querySelector<HTMLElement>('[data-act="toolbox"]');
  button?.classList.toggle('on', open);
  button?.setAttribute('aria-expanded', String(open));
}

function updateDot(): void {
  const button = document.querySelector<HTMLElement>('[data-act="toolbox"]');
  if (!button) return;
  const existing = button.querySelector<HTMLElement>('.toolbox-dot');
  const dirty = toolboxDirty();
  if (dirty && !existing) {
    const dot = document.createElement('span');
    dot.className = 'toolbox-dot';
    button.appendChild(dot);
  } else if (!dirty && existing) {
    existing.remove();
  }
}

function place(): void {
  if (!open || !pop) return;
  const button = document.querySelector<HTMLElement>('[data-act="toolbox"]');
  if (!button) return;
  // 卡片在根层、按视口定位：左边对齐入口，右边给窗口右缘留 6px。
  const b = button.getBoundingClientRect();
  const width = pop.offsetWidth || 230;
  const left = Math.max(6, Math.min(Math.round(b.left), window.innerWidth - width - 6));
  pop.style.left = `${left}px`;
  pop.style.bottom = `${Math.max(6, Math.round(window.innerHeight - b.top + 8))}px`;
}

function render(): void {
  if (!pop) return;
  const tiles = tools
    .map((tool) => {
      const badge = tool.badge?.() ?? null;
      const badgeHTML = badge
        ? `<span class="toolbox-badge ${badge.tone}" data-tool-badge="${esc(tool.id)}">${esc(badge.text)}</span>`
        : '';
      const keyHTML = tool.keyHint ? `<span class="toolbox-key">${esc(tool.keyHint)}</span>` : '';
      return `<button class="toolbox-tile" data-tool="${esc(tool.id)}" aria-label="${esc(`${tool.name()} — ${tool.hint()}`)}">
        <span class="toolbox-ic ${esc(tool.id)}">${tool.icon()}</span>
        <span class="toolbox-name">${esc(tool.name())}</span>
        <span class="toolbox-hint">${esc(tool.hint())}</span>
        ${badgeHTML}${keyHTML}
      </button>`;
    })
    .join('');
  pop.innerHTML = `<div class="toolbox-head"><span>${t('工具箱')}</span><span class="toolbox-count">${t('{n} 个工具', {
    n: tools.length,
  })}</span></div><div class="toolbox-grid">${tiles}</div><div class="toolbox-foot">${I.plus}<span>${t(
    '更多工具会陆续加入',
  )}</span></div>`;
}
