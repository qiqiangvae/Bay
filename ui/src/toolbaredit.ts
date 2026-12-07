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
};

const OTHER_SCOPES: ToolbarScope[] = ['agent', 'result', 'sessions'];

const GRIP =
  '<svg class="g" viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="3" r="1.1"/><circle cx="10" cy="3" r="1.1"/><circle cx="6" cy="8" r="1.1"/><circle cx="10" cy="8" r="1.1"/><circle cx="6" cy="13" r="1.1"/><circle cx="10" cy="13" r="1.1"/></svg>';

let panel: HTMLElement | null = null;
let wired = false;
let visible = false;
let tab: EditorTab = 'dir';
let lastTab: EditorTab = 'dir';
let drag: { kind: 'item' | 'ghost' | 'group'; scope: ToolbarScope; group: string; id?: string } | null = null;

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
      `<div class="tg tb-pvg" draggable="true" data-page="${scope}" data-group="${gid}">` +
      `<span class="tb-pgrip" data-tip="${esc(t('拖动左侧握把换组序'))}">${GRIP}</span>` +
      ids
        .map(
          (id) =>
            `<div class="tb-pvitem" draggable="true" data-page="${scope}" data-group="${gid}" data-id="${id}" data-tip="${esc(labelOf(id))}">${previewItem(id)}</div>`,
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
  return `<button class="tb-chip tb-ghost" draggable="true" data-page="${scope}" data-group="${group}" data-id="${id}" data-tip="${esc(labelOf(id))}">` +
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

  el.addEventListener('dragstart', (event) => {
    const target = event.target as HTMLElement;
    const item = target.closest<HTMLElement>('.tb-pvitem');
    const ghost = target.closest<HTMLElement>('.tb-chip[data-id]');
    const group = target.closest<HTMLElement>('.tb-pvg');
    if (item) {
      drag = {
        kind: 'item',
        scope: item.dataset.page as ToolbarScope,
        group: item.dataset.group ?? '',
        id: item.dataset.id ?? '',
      };
      item.classList.add('tb-dragging');
    } else if (ghost) {
      drag = {
        kind: 'ghost',
        scope: ghost.dataset.page as ToolbarScope,
        group: ghost.dataset.group ?? '',
        id: ghost.dataset.id ?? '',
      };
      ghost.classList.add('tb-dragging');
    } else if (group) {
      drag = { kind: 'group', scope: group.dataset.page as ToolbarScope, group: group.dataset.group ?? '' };
      group.classList.add('tb-dragging');
    } else {
      return;
    }
    event.dataTransfer?.setData('text/plain', drag.id || drag.group);
    event.stopPropagation();
  });

  el.addEventListener('dragover', (event) => {
    if (!drag) {
      // 从 Finder 拖文件经过浮层：别让下面面板的落点接管这张浮层。
      event.stopPropagation();
      return;
    }
    event.stopPropagation();
    clearMarks();

    const target = event.target as HTMLElement;
    const drop = target.closest<HTMLElement>('[data-tbdrop]');
    if (drag.kind === 'item' && drop) {
      event.preventDefault();
      drop.classList.add('tb-hot');
      return;
    }

    const item = target.closest<HTMLElement>('.tb-pvitem');
    const group = target.closest<HTMLElement>('.tb-pvg');
    const area = target.closest<HTMLElement>('.tb-epv');

    if (drag.kind === 'item' || drag.kind === 'ghost') {
      if (item && sameTarget(item, drag) && item.dataset.id !== drag.id) {
        event.preventDefault();
        markSide(item, event.clientX);
        return;
      }
      if (group && sameTarget(group, drag)) {
        event.preventDefault();
        group.classList.add('tb-drop-end');
        return;
      }
      if (drag.kind === 'ghost' && area && area.dataset.page === drag.scope) {
        event.preventDefault();
        area.classList.add('tb-drop-end');
      }
      return;
    }

    if (drag.kind === 'group' && group && group.dataset.page === drag.scope && group.dataset.group !== drag.group) {
      event.preventDefault();
      markSide(group, event.clientX);
    }
  });

  el.addEventListener('drop', (event) => {
    if (!drag) {
      event.stopPropagation();
      return;
    }
    event.stopPropagation();
    const target = event.target as HTMLElement;

    const drop = target.closest<HTMLElement>('[data-tbdrop]');
    if (drag.kind === 'item' && drop) {
      event.preventDefault();
      const layout = toolbarLayoutFor(store.toolbar, drag.scope);
      if (!layout.hidden.includes(drag.id ?? '')) layout.hidden.push(drag.id ?? '');
      const scope = drag.scope;
      cleanupDrag();
      commit(scope, layout);
      render();
      return;
    }

    const item = target.closest<HTMLElement>('.tb-pvitem');
    const group = target.closest<HTMLElement>('.tb-pvg');
    const area = target.closest<HTMLElement>('.tb-epv');

    if (drag.kind === 'item' || drag.kind === 'ghost') {
      const layout = toolbarLayoutFor(store.toolbar, drag.scope);
      if (item && sameTarget(item, drag) && item.dataset.id !== drag.id) {
        event.preventDefault();
        const after = item.classList.contains('tb-drop-after');
        if (drag.kind === 'ghost') layout.hidden = layout.hidden.filter((id) => id !== drag?.id);
        reorderItem(layout, drag.group, drag.id ?? '', item.dataset.id ?? '', after);
        const scope = drag.scope;
        cleanupDrag();
        commit(scope, layout);
        render();
        return;
      }
      if (group && sameTarget(group, drag)) {
        event.preventDefault();
        if (drag.kind === 'ghost') layout.hidden = layout.hidden.filter((id) => id !== drag?.id);
        moveItemToEnd(layout, drag.group, drag.id ?? '');
        const scope = drag.scope;
        cleanupDrag();
        commit(scope, layout);
        render();
        return;
      }
      if (drag.kind === 'ghost' && area && area.dataset.page === drag.scope) {
        event.preventDefault();
        layout.hidden = layout.hidden.filter((id) => id !== drag?.id);
        moveItemToEnd(layout, drag.group, drag.id ?? '');
        const scope = drag.scope;
        cleanupDrag();
        commit(scope, layout);
        render();
        return;
      }
    } else if (drag.kind === 'group' && group && group.dataset.page === drag.scope && group.dataset.group !== drag.group) {
      event.preventDefault();
      const after = group.classList.contains('tb-drop-after');
      const layout = toolbarLayoutFor(store.toolbar, drag.scope);
      reorderGroup(layout, drag.group, group.dataset.group ?? '', after);
      const scope = drag.scope;
      cleanupDrag();
      commit(scope, layout);
      render();
      return;
    }

    cleanupDrag();
  });

  el.addEventListener('dragend', (event) => {
    event.stopPropagation();
    cleanupDrag();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !visible || menuOpen()) return;
    closeToolbarEditor();
  });
}

function sameTarget(node: HTMLElement, source: NonNullable<typeof drag>): boolean {
  return node.dataset.page === source.scope && node.dataset.group === source.group;
}

function markSide(node: HTMLElement, x: number): void {
  const rect = node.getBoundingClientRect();
  node.classList.add(x < rect.left + rect.width / 2 ? 'tb-drop-before' : 'tb-drop-after');
}

function clearMarks(): void {
  panel
    ?.querySelectorAll('.tb-drop-before,.tb-drop-after,.tb-drop-end,.tb-hot')
    .forEach((node) => node.classList.remove('tb-drop-before', 'tb-drop-after', 'tb-drop-end', 'tb-hot'));
}

function cleanupDrag(): void {
  drag = null;
  panel
    ?.querySelectorAll('.tb-dragging,.tb-drop-before,.tb-drop-after,.tb-drop-end,.tb-hot')
    .forEach((node) =>
      node.classList.remove('tb-dragging', 'tb-drop-before', 'tb-drop-after', 'tb-drop-end', 'tb-hot'),
    );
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
