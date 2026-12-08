import { esc } from './format';
import { t } from './i18n';
import { I } from './icons';
import { menuOpen } from './menus';
import { isTrashPath, scheduleSave, store, ws } from './state';
import {
  TOOLBAR_GROUPS,
  TOOLBAR_ITEMS,
  staticToolbarEnv,
  toolbarLayoutFor,
  toolbarScopeOf,
  type ToolbarEnv,
  type ToolbarLayout,
  type ToolbarScope,
} from './toolbarlayout';
import { focusedPage } from './workspace';

/**
 * 工具栏编辑浮层：上面是与工具栏同形的预览，图标直接拖；下面是已收起托盘。
 *
 * 组是固定的语义分类，用户能做四件事：收起一项、换组内顺序、换组顺序、把一项放回来。
 * 数据落在 store.toolbar 的差量里；每次改动先写 store，再发 bay:toolbar-layout 让真实工具栏重画。
 */

type EditorTab = ToolbarScope | 'other';

const TABS: [EditorTab, string][] = [
  ['dir', '目录页'],
  ['editor', '编辑页'],
  ['scratch', '便签页'],
  ['other', '其他页'],
];

const PAGE_LABEL: Record<ToolbarScope, string> = {
  dir: '目录页',
  editor: '编辑页',
  scratch: '便签页',
  agent: 'Agent 页',
  result: '结果页',
  sessions: '会话页',
  hosts: 'Hosts 页',
  shell: 'Shell 页',
};

const OTHER_SCOPES: ToolbarScope[] = ['agent', 'result', 'sessions', 'hosts', 'shell'];

const GRIP =
  '<svg class="g" viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="3" r="1.1"/><circle cx="10" cy="3" r="1.1"/><circle cx="6" cy="8" r="1.1"/><circle cx="10" cy="8" r="1.1"/><circle cx="6" cy="13" r="1.1"/><circle cx="10" cy="13" r="1.1"/></svg>';

type DragSource = {
  kind: 'item' | 'ghost' | 'group';
  scope: ToolbarScope;
  group: string;
  id?: string;
  /** 被拖的那一块：图标包装 / 托盘项 / 整个胶囊。 */
  el: HTMLElement;
};

type DragDrop = {
  kind: 'tray' | 'item' | 'append' | 'group';
  node: HTMLElement;
  after?: boolean;
};

let panel: HTMLElement | null = null;
let wired = false;
let visible = false;
let tab: EditorTab = 'dir';
let lastTab: EditorTab = 'dir';
let press: (DragSource & { pointerId: number; x: number; y: number }) | null = null;
let drag: (DragSource & { pointerId: number; ghost: HTMLElement; drop: DragDrop | null }) | null = null;
let suppressClick = 0;

function iconOf(id: string): string {
  const def = TOOLBAR_ITEMS[id];
  return def ? I[def.icon as keyof typeof I] ?? '' : '';
}

function labelOf(id: string): string {
  return TOOLBAR_ITEMS[id] ? t(TOOLBAR_ITEMS[id].label) : id;
}

/** 编辑面板的预览环境：布局编辑器不跟着当前文件类型变；目录页沿用焦点页是不是废纸篓。 */
function editorEnv(scope: ToolbarScope): ToolbarEnv {
  const page = focusedPage(ws());
  const onScope = Boolean(page && toolbarScopeOf(page) === scope);
  return {
    ...staticToolbarEnv(scope),
    trash: onScope && page?.kind === 'dir' ? isTrashPath(page.path) : false,
  };
}

export function openToolbarEditor(): void {
  const el = ensurePanel();
  if (!el) return;
  const page = focusedPage(ws());
  const scope = page ? toolbarScopeOf(page) : null;
  if (scope === 'agent' || scope === 'result' || scope === 'sessions') lastTab = 'other';
  else if (scope) lastTab = scope;
  tab = lastTab;
  visible = true;
  el.hidden = false;
  render();
}

function closeToolbarEditor(): void {
  visible = false;
  drag = null;
  if (panel) panel.hidden = true;
}

function ensurePanel(): HTMLElement | null {
  if (panel) return panel;
  let el = document.getElementById('tbedit');
  if (!el) {
    el = document.createElement('div');
    el.id = 'tbedit';
    el.className = 'tbedit';
    el.hidden = true;
    document.querySelector('.main')?.appendChild(el);
  }
  panel = el;
  if (!wired) {
    wire();
    wired = true;
  }
  return panel;
}

function render(): void {
  const el = panel;
  if (!visible || !el) {
    if (el) el.hidden = true;
    return;
  }
  const tray = el.querySelector<HTMLElement>('[data-tbtraybody]');
  const scroll = tray?.scrollTop ?? 0;
  el.hidden = false;
  el.innerHTML = `
    <div class="tb-ebar">
      <span class="tb-etitle">${esc(t('编辑工具栏'))}</span>
      <span class="tb-esub">${esc(t('直接拖动预览里的图标'))}</span>
      <span class="spacer"></span>
      <button class="tb-ebtn" data-tbeact="reset">${esc(t(tab === 'other' ? '恢复这些页默认' : '恢复本页默认'))}</button>
      <button class="tb-ebtn primary" data-tbeact="done">${esc(t('完成'))}</button>
    </div>
    <div class="tb-etabs">${tabsHTML()}</div>
    <div class="tb-epvwrap">
      <div class="tb-epvlabel">
        <span>${esc(t('正在编辑：{page}', { page: t(tab === 'other' ? '其他页' : PAGE_LABEL[tab]) }))}</span>
        <span class="hint">${esc(t('拖动图标换位 · 拖动左侧握把换组序'))}</span>
      </div>
      ${previewsHTML()}
    </div>
    <div class="tb-etray">
      <div class="tb-etray-head">
        <b>${esc(t('已收起'))}</b>
        <span class="tb-etray-hint">${esc(t('把图标拖到虚线框里收起 · 点一下放回 · 窄窗时真实工具栏会自动收起一部分'))}</span>
      </div>
      <div class="tb-etdrop" data-tbdrop="1">${esc(t('拖到这里收起'))}</div>
      <div class="tb-etray-body" data-tbtraybody="1">${trayHTML()}</div>
    </div>
  `;
  const body = el.querySelector<HTMLElement>('[data-tbtraybody]');
  if (body) body.scrollTop = scroll;
}

function tabsHTML(): string {
  return TABS.map(
    ([id, label]) =>
      `<button class="tb-etab${tab === id ? ' on' : ''}" data-tbtab="${id}">${esc(t(label))}</button>`,
  ).join('');
}

function previewsHTML(): string {
  if (tab === 'other') {
    return OTHER_SCOPES.map(
      (scope) =>
        `<div class="tb-epvrow"><div class="tb-pvpage">${esc(t(PAGE_LABEL[scope]))}</div>${previewHTML(scope)}</div>`,
    ).join('');
  }
  return `<div class="tb-epvrow">${previewHTML(tab)}</div>`;
}

function previewHTML(scope: ToolbarScope): string {
  const layout = toolbarLayoutFor(store.toolbar, scope);
  const env = editorEnv(scope);
  let groups = '';
  for (const gid of layout.groups) {
    const ids = (layout.order[gid] ?? []).filter(
      (id) => !layout.hidden.includes(id) && TOOLBAR_ITEMS[id]?.applies(env),
    );
    if (!ids.length) continue;
    groups +=
      `<div class="tg tb-pvg" data-page="${scope}" data-group="${gid}">` +
      `<span class="tb-pgrip" data-tip="${esc(t('拖动左侧握把换组序'))}">${GRIP}</span>` +
      ids
        .map(
          (id) =>
            `<div class="tb-pvitem" data-page="${scope}" data-group="${gid}" data-id="${id}" data-tip="${esc(labelOf(id))}">${previewItem(id)}</div>`,
        )
        .join('') +
      `</div>`;
  }
  const empty = `<span class="tb-pvnothing">${esc(t('这一页还没有工具：从下面放回一项'))}</span>`;
  return `<div class="tb-epv" data-page="${scope}">${groups || empty}</div>`;
}

function previewItem(id: string): string {
  const icon = iconOf(id);
  // 预览里的按钮只负责「长什么样」；真正点击走编辑器自己的拖拽与托盘，绝不触发动作。
  if (id === 'transfer') {
    return `<span class="wtsplit"><button class="wt" tabindex="-1">${icon}</button><button class="wt chev" tabindex="-1">${I.chevD}</button></span>`;
  }
  if (id === 'viewSeg') {
    return `<div class="seg inbar"><button class="on" tabindex="-1">${I.list}</button><button tabindex="-1">${I.grid}</button><button tabindex="-1">${I.columns}</button></div>`;
  }
  if (id === 'edMode') {
    return `<div class="seg inbar"><button class="on" tabindex="-1">${I.pencil}</button><button tabindex="-1">${I.eye}</button><button tabindex="-1">${I.bolt}</button></div>`;
  }
  if (id === 'sort') {
    return `<button class="wt chev" tabindex="-1">${icon}${I.chevD}</button>`;
  }
  return `<button class="wt" tabindex="-1">${icon}</button>`;
}

function trayHTML(): string {
  const scopes = tab === 'other' ? OTHER_SCOPES : [tab];
  let html = '';
  for (const scope of scopes) {
    const layout = toolbarLayoutFor(store.toolbar, scope);
    const env = editorEnv(scope);
    for (const gid of layout.groups) {
      const group = TOOLBAR_GROUPS[scope].find((item) => item.id === gid);
      if (!group) continue;
      const off = (layout.order[gid] ?? []).filter(
        (id) => layout.hidden.includes(id) && TOOLBAR_ITEMS[id]?.applies(env),
      );
      if (!off.length) continue;
      const label = (tab === 'other' ? `${t(PAGE_LABEL[scope])} · ` : '') + t(group.name);
      html +=
        `<div class="tb-eg"><span class="tb-egl">${esc(label)}</span><div class="tb-egc">` +
        off.map((id) => ghostChipHTML(scope, gid, id)).join('') +
        `</div></div>`;
    }
  }
  return html || `<div class="tb-tray-empty">${esc(t('全部工具都在栏上'))}</div>`;
}

function ghostChipHTML(scope: ToolbarScope, group: string, id: string): string {
  return `<button class="tb-chip tb-ghost" data-page="${scope}" data-group="${group}" data-id="${id}" data-tip="${esc(labelOf(id))}">` +
    `${iconOf(id)}<span class="cl">${esc(labelOf(id))}</span><span class="tb-cadd">＋</span></button>`;
}

/** 把布局写回差量：每次动一下就把当前完整布局存成这一页的覆盖。 */
function commit(scope: ToolbarScope, layout: ToolbarLayout): void {
  store.toolbar[scope] = {
    groups: [...layout.groups],
    order: Object.fromEntries(Object.entries(layout.order).map(([gid, ids]) => [gid, [...ids]])),
    hidden: [...layout.hidden],
  };
  scheduleSave();
  document.dispatchEvent(new CustomEvent('bay:toolbar-layout'));
}

function reset(): void {
  const scopes = tab === 'other' ? OTHER_SCOPES : [tab];
  for (const scope of scopes) delete store.toolbar[scope];
  scheduleSave();
  document.dispatchEvent(new CustomEvent('bay:toolbar-layout'));
  render();
}

function unhide(scope: ToolbarScope, id: string): void {
  const layout = toolbarLayoutFor(store.toolbar, scope);
  layout.hidden = layout.hidden.filter((item) => item !== id);
  commit(scope, layout);
  render();
}

function wire(): void {
  const el = panel;
  if (!el) return;

  el.addEventListener('click', (event) => {
    // 拖完松手后浏览器补的那一下 click 不算点选：否则刚拖回来的项会被再收起 / 再放回。
    if (Date.now() < suppressClick) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const target = event.target as HTMLElement;
    const tabBtn = target.closest<HTMLElement>('[data-tbtab]');
    if (tabBtn) {
      tab = tabBtn.dataset.tbtab as EditorTab;
      lastTab = tab;
      render();
      return;
    }
    const act = target.closest<HTMLElement>('[data-tbeact]');
    if (act) {
      if (act.dataset.tbeact === 'done') closeToolbarEditor();
      else if (act.dataset.tbeact === 'reset') reset();
      return;
    }
    const ghost = target.closest<HTMLElement>('.tb-chip[data-id]');
    if (ghost) {
      unhide(ghost.dataset.page as ToolbarScope, ghost.dataset.id ?? '');
    }
  });

  el.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });

  // 编辑器的拖动一律走指针：HTML5 拖放会起一个系统文件拖放会话，侧栏暂存区会跟着亮，
  // WKWebView 里 drop 还可能被系统接管，收不到自己的 drop。
  el.addEventListener('mousedown', (event) => {
    if (!sourceOf(event.target as HTMLElement)) return;
    event.preventDefault();
    event.stopPropagation();
  });

  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    // 新的一次按下就是新的一次交互：上一次拖动补发的 click 到这里为止。
    suppressClick = 0;
    const source = sourceOf(event.target as HTMLElement);
    if (!source) return;
    event.preventDefault();
    event.stopPropagation();
    press = { ...source, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  });

  el.addEventListener('pointermove', (event) => {
    if (!press) return;
    if (!drag) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) <= 4) return;
      // 过了阈值才抓指针：单击（托盘里点一下放回）不该被 capture 改掉 click 的落点。
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        /* 指针已经不在当前会话里：移动时用坐标判断。 */
      }
      const ghost = buildGhost(press);
      drag = { ...press, ghost, drop: null };
      press.el.classList.add('tb-dragging');
      document.body.appendChild(ghost);
    }
    event.preventDefault();
    event.stopPropagation();
    placeGhost(drag.ghost, event.clientX, event.clientY);
    drag.drop = dropAt(event.clientX, event.clientY);
    paintDrop(drag.drop, event.clientX);
  });

  const finish = (event: PointerEvent): void => {
    try {
      el.releasePointerCapture(event.pointerId);
    } catch {
      /* 捕获已经丢了。 */
    }
    if (!drag) {
      press = null;
      return;
    }
    const source = drag;
    const drop = drag.drop;
    const changed = drop ? applyDrop(source, drop) : false;
    suppressClick = Date.now() + 350;
    endDrag();
    if (changed) render();
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !visible || menuOpen()) return;
    if (drag || press) {
      event.preventDefault();
      event.stopPropagation();
      endDrag();
      return;
    }
    closeToolbarEditor();
  });
}

function sourceOf(target: HTMLElement | null): DragSource | null {
  if (!target) return null;
  const item = target.closest<HTMLElement>('.tb-pvitem');
  if (item) {
    return {
      kind: 'item',
      scope: item.dataset.page as ToolbarScope,
      group: item.dataset.group ?? '',
      id: item.dataset.id ?? '',
      el: item,
    };
  }
  const chip = target.closest<HTMLElement>('.tb-chip[data-id]');
  if (chip) {
    return {
      kind: 'ghost',
      scope: chip.dataset.page as ToolbarScope,
      group: chip.dataset.group ?? '',
      id: chip.dataset.id ?? '',
      el: chip,
    };
  }
  const group = target.closest<HTMLElement>('.tb-pvg');
  if (group) {
    return {
      kind: 'group',
      scope: group.dataset.page as ToolbarScope,
      group: group.dataset.group ?? '',
      el: group,
    };
  }
  return null;
}

function buildGhost(source: DragSource): HTMLElement {
  const ghost = source.el.cloneNode(true) as HTMLElement;
  ghost.classList.add('tb-dragghost');
  ghost.classList.remove('tb-dragging');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.removeAttribute('data-tip');
  return ghost;
}

function placeGhost(ghost: HTMLElement, x: number, y: number): void {
  ghost.style.left = `${x}px`;
  ghost.style.top = `${y}px`;
}

function dropAt(x: number, y: number): DragDrop | null {
  if (!drag) return null;
  const node = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!node) return null;
  if (drag.kind === 'item' && node.closest('[data-tbdrop]')) {
    return { kind: 'tray', node: node.closest<HTMLElement>('[data-tbdrop]') as HTMLElement };
  }

  const item = node.closest<HTMLElement>('.tb-pvitem');
  const group = node.closest<HTMLElement>('.tb-pvg');
  const area = node.closest<HTMLElement>('.tb-epv');

  if (drag.kind === 'item' || drag.kind === 'ghost') {
    if (item && sameTarget(item, drag) && item.dataset.id !== drag.id) {
      return { kind: 'item', node: item, after: sideOf(item, x) };
    }
    if (group && sameTarget(group, drag)) return { kind: 'append', node: group };
    if (drag.kind === 'ghost' && area && area.dataset.page === drag.scope) {
      return { kind: 'append', node: area };
    }
    return null;
  }

  if (group && group.dataset.page === drag.scope && group.dataset.group !== drag.group) {
    return { kind: 'group', node: group, after: sideOf(group, x) };
  }
  return null;
}

function sameTarget(node: HTMLElement, source: { scope: ToolbarScope; group: string }): boolean {
  return node.dataset.page === source.scope && node.dataset.group === source.group;
}

function sideOf(node: HTMLElement, x: number): boolean {
  const rect = node.getBoundingClientRect();
  return x >= rect.left + rect.width / 2;
}

function paintDrop(drop: DragDrop | null, x: number): void {
  clearMarks();
  if (!drop) return;
  if (drop.kind === 'tray') {
    drop.node.classList.add('tb-hot');
    return;
  }
  if (drop.kind === 'append') {
    drop.node.classList.add('tb-drop-end');
    return;
  }
  const after = drop.after ?? sideOf(drop.node, x);
  drop.after = after;
  drop.node.classList.add(after ? 'tb-drop-after' : 'tb-drop-before');
}

function applyDrop(source: DragSource, drop: DragDrop): boolean {
  const layout = toolbarLayoutFor(store.toolbar, source.scope);
  if (drop.kind === 'tray') {
    if (source.kind !== 'item' || !source.id) return false;
    if (!layout.hidden.includes(source.id)) layout.hidden.push(source.id);
  } else if (source.kind === 'item' || source.kind === 'ghost') {
    if (!source.id) return false;
    if (source.kind === 'ghost') layout.hidden = layout.hidden.filter((id) => id !== source.id);
    if (drop.kind === 'item') {
      reorderItem(layout, source.group, source.id, drop.node.dataset.id ?? '', drop.after ?? false);
    } else if (drop.kind === 'append') {
      moveItemToEnd(layout, source.group, source.id);
    } else {
      return false;
    }
  } else if (drop.kind === 'group') {
    reorderGroup(layout, source.group, drop.node.dataset.group ?? '', drop.after ?? false);
  } else {
    return false;
  }
  commit(source.scope, layout);
  return true;
}

function endDrag(): void {
  if (drag) {
    drag.el.classList.remove('tb-dragging');
    drag.ghost.remove();
  }
  press = null;
  drag = null;
  clearMarks();
}

function clearMarks(): void {
  panel
    ?.querySelectorAll('.tb-drop-before,.tb-drop-after,.tb-drop-end,.tb-hot')
    .forEach((node) => node.classList.remove('tb-drop-before', 'tb-drop-after', 'tb-drop-end', 'tb-hot'));
}

function reorderItem(layout: ToolbarLayout, group: string, id: string, targetId: string, after: boolean): void {
  const list = layout.order[group];
  if (!list || id === targetId) return;
  const from = list.indexOf(id);
  if (from < 0) return;
  list.splice(from, 1);
  let to = list.indexOf(targetId);
  if (to < 0) to = list.length;
  if (after) to++;
  list.splice(to, 0, id);
}

function moveItemToEnd(layout: ToolbarLayout, group: string, id: string): void {
  const list = layout.order[group];
  if (!list) return;
  const from = list.indexOf(id);
  if (from >= 0) list.splice(from, 1);
  list.push(id);
}

function reorderGroup(layout: ToolbarLayout, id: string, targetId: string, after: boolean): void {
  const list = layout.groups;
  if (id === targetId) return;
  const from = list.indexOf(id);
  if (from < 0) return;
  list.splice(from, 1);
  let to = list.indexOf(targetId);
  if (to < 0) to = list.length;
  if (after) to++;
  list.splice(to, 0, id);
}
