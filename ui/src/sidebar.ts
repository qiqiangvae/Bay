import { baseName, esc, fmtBytes, isWithin, pretty, samePath } from './format';
import { I } from './icons';
import { paneIds } from './layout';
import { store, viewOf, ws } from './state';
import type { Page, PlaceInfo, VolumeInfo } from './types';


/** 「位置」分项开关：快捷位置的 key → store 字段名。 */
const PLACE_FLAG: Record<string, 'locCloud' | 'locHome' | 'locNetwork' | 'locTrash'> = {
  cloud: 'locCloud',
  home: 'locHome',
  network: 'locNetwork',
  trash: 'locTrash',
};

const TAGCOLOR: Record<string, string> = {
  blue: '#0a84ff', purple: '#bf5af2', orange: '#ff9f0a', green: '#30d158', pink: '#ff375f',
};

export type RunningOp = { opId: string; label: string; done: number; total: number; scanning: boolean };

function pageItemsHTML(list: Page[]): string {
  const w = ws();
  const shown = paneIds(w.layout);
  const samePathCount = new Map<string, number>();
  for (const page of w.pages) samePathCount.set(page.path, (samePathCount.get(page.path) ?? 0) + 1);
  const seen = new Map<string, number>();
  return list
    .map((page) => {
      const on = shown.includes(page.id);
      const focused = on && page.id === w.focused;
      let dup = '';
      if ((samePathCount.get(page.path) ?? 0) > 1) {
        const n = (seen.get(page.path) ?? 0) + 1;
        seen.set(page.path, n);
        dup = `<span class="dup">${n}</span>`;
      }
      const mark = page.pinned
        ? `<span class="pinmark" title="固定标签：取消固定后才会消失">${I.pin}</span>`
        : `<button class="pageclose" data-closepage="${page.id}" title="关闭临时标签">×</button>`;
      const settings = page.kind === 'settings';
      const icon = settings ? I.gear : I.folder;
      const name = settings ? '设置' : baseName(page.path);
      const tip = settings ? '设置（全局）' : pretty(page.path, store.home);
      return `<div class="page-item${on ? ' inview' : ''}${focused ? ' focused' : ''}" draggable="true" data-page="${page.id}" title="${esc(tip)}${page.pinned ? '（固定）' : ''}">
          <span class="g">${icon}</span><span class="nm">${esc(name)}</span>${dup}${mark}
        </div>`;
    })
    .join('');
}

const PLACE_ICON: Record<string, string> = { cloud: I.cloud, home: I.home, network: I.globe, trash: I.trash };

/** 「位置」里的一行快捷位置：点击在焦点面板打开它的路径。 */
function placeItemHTML(place: PlaceInfo): string {
  return `<div class="nav-item" data-loc="${esc(place.path)}" title="${esc(place.path)}">
      <span class="g">${PLACE_ICON[place.key] ?? I.folder}</span><span class="nm">${esc(place.name)}</span>
    </div>`;
}

/** 「位置」区：快捷位置 → 挂载卷 → 废纸篓。总开关关掉时整块不渲染。 */
function locationItemsHTML(): string {
  const rows: string[] = [];
  for (const place of store.places) {
    if (place.key === 'trash') continue;
    if (store[PLACE_FLAG[place.key]]) rows.push(placeItemHTML(place));
  }
  if (store.locVolumes) {
    for (const volume of store.volumes) rows.push(volumeItemHTML(volume));
  }
  const trash = store.places.find((place) => place.key === 'trash');
  if (trash && store.locTrash) rows.push(placeItemHTML(trash));
  return rows.length ? rows.join('') : '<div class="hint">「位置」里的条目都在设置里关掉了</div>';
}

function volumeItemHTML(volume: VolumeInfo): string {
  return `<div class="nav-item" data-volume="${esc(volume.path)}" title="${esc(volume.path)}">
      <span class="g">${I.disk}</span><span class="nm">${esc(volume.name)}</span>
      <span class="sub">${fmtBytes(volume.available)}</span>
    </div>`;
}

export function renderSidebar(): void {
  const wsbar = document.getElementById('wsbar');
  const nav = document.getElementById('sbnav');
  const wsswitch = document.getElementById('wsswitch');
  const w = ws();
  if (!w || !nav || !wsbar || !wsswitch) return;

  wsbar.innerHTML = `<button class="ws-title" data-act="wsmenu" title="工作区菜单">
      <span class="ws-dot" style="background:${TAGCOLOR[w.color] ?? TAGCOLOR.blue}"></span>
      <span class="ws-name">${esc(w.name)}</span>
      <span class="ws-chev">${I.chevD}</span>
    </button>`;

  const pinned = w.pages.filter((p) => p.pinned);
  const temp = w.pages.filter((p) => !p.pinned);
  const split = paneIds(w.layout).length > 1;
  let html = `<div class="sec"><span>固定</span><span class="count">${pinned.length}</span>
      <button class="sec-add" data-pin-current="1" title="把当前目录固定成常驻标签">+</button></div>`;
  html += pinned.length ? pageItemsHTML(pinned) : '<div class="hint">点「+」把当前目录固定成常驻标签</div>';
  if (store.showLocations) html += '<div class="sec sub"><span>位置</span></div>' + locationItemsHTML();
  html += `<div class="sec"><span>临时</span><span class="count">${temp.length}</span>
      ${split ? `<span class="chip">${paneIds(w.layout).length} 面板</span>` : ''}
      <button class="sec-add" data-newpage="1" title="新建目录页 ⌘T">+</button></div>`;
  html += temp.length ? pageItemsHTML(temp) : '<div class="hint">新打开的目录会落在临时区</div>';
  if (w.pages.length > 1) html += '<div class="hint">右键标签可放到另一个面板；拖到另一个标签上也能并排</div>';
  nav.innerHTML = html;

  wsswitch.innerHTML =
    store.workspaces
      .map(
        (workspace, i) =>
          `<button class="space-dot${i === store.wsIndex ? ' on' : ''}" data-ws="${i}" style="--c:${TAGCOLOR[workspace.color] ?? TAGCOLOR.blue}" title="${esc(workspace.name)}（⌘${i + 1}）"></button>`,
      )
      .join('') +
    '<button class="space-add" data-ws="new" title="新建工作区">+</button><span class="spacer"></span>' +
    `<button class="space-gear${w.pages.find((p) => p.id === w.focused)?.kind === 'settings' ? ' on' : ''}" data-act="settings" title="设置 ⌘,">${I.gear}</button>`;
}

export function capacityFor(path: string): number | null {
  let best: VolumeInfo | null = null;
  for (const volume of store.volumes) {
    if (samePath(path, volume.path) || isWithin(path, volume.path)) {
      if (!best || volume.path.length > best.path.length) best = volume;
    }
  }
  return best ? best.available : null;
}

export function renderStatus(running: RunningOp | null): void {
  const el = document.getElementById('status');
  const w = ws();
  if (!el || !w) return;
  const page = w.pages.find((p) => p.id === w.focused);
  if (!page) {
    el.innerHTML = '';
    return;
  }
  const panes = paneIds(w.layout).length;
  const paneText = panes > 1 ? `${panes} 面板` : '单栏';
  if (page.kind === 'settings') {
    // 设置页没有路径、项数与容量，只留身份与工作区信息。
    const right = `<span>${esc(w.name)}</span><span>${paneText}</span>`;
    el.innerHTML = `<span class="identity">${I.gear}设置</span><span class="right">${right}</span>`;
    return;
  }
  const view = viewOf(page.id);
  const count = view.filtered.length;
  const selected = view.sel.size;
  const capacity = capacityFor(page.path);
  const right = [
    `<span>${esc(w.name)}</span>`,
    `<span>${paneText}${capacity === null ? '' : ` · 可用 ${fmtBytes(capacity)}`}</span>`,
  ].join('');

  let opHTML = '';
  if (running) {
    const percent = running.total > 0 ? Math.min(100, Math.round((running.done / running.total) * 100)) : 0;
    opHTML = `<span class="op"><span>${esc(running.label)}${running.scanning ? ' 扫描中' : ` ${percent}%`}</span>
        <span class="opbar"><i style="width:${running.scanning ? 8 : percent}%"></i></span>
        <button class="opcancel" data-op-cancel="${running.opId}" title="取消操作">取消</button></span>`;
  }

  el.innerHTML = `<span class="path">${esc(pretty(page.path, store.home))}</span>
    <span>${count} 项${selected ? ` · 已选 ${selected} 项` : ''}</span>
    <span class="right">${opHTML}${right}</span>`;
}
