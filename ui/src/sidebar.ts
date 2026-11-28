import { abbrevPath, baseName, esc, fmtBytes, isWithin, pretty, samePath } from './format';
import { I, PLACE_ICON } from './icons';
import { store, viewOf, ws } from './state';
import type { Page, PlaceInfo, VolumeInfo } from './types';
import { groupColor, groupCount, groupIndexOf, paneCount, tabOrderIds } from './workspace';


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
  const samePathCount = new Map<string, number>();
  for (const page of w.pages) samePathCount.set(page.path, (samePathCount.get(page.path) ?? 0) + 1);
  const seen = new Map<string, number>();
  return list
    .map((page) => {
      const open = groupIndexOf(w, page.id) >= 0;
      const focused = page.id === w.focused;
      const color = open ? groupColor(w, page.id) : null;
      let dup = '';
      if ((samePathCount.get(page.path) ?? 0) > 1) {
        const n = (seen.get(page.path) ?? 0) + 1;
        seen.set(page.path, n);
        dup = `<span class="dup">${n}</span>`;
      }
      // 固定标签与临时标签都带 ×：标签 = 面板，关标签就是关掉它那块面板。
      const pin = page.pinned ? `<span class="pinmark" title="固定标签">${I.pin}</span>` : '';
      const close = open ? `<button class="pageclose" data-closepage="${page.id}" title="关闭标签 ⌘W">×</button>` : '';
      const settings = page.kind === 'settings';
      const icon = settings ? I.gear : I.folder;
      // 固定标签的名字来自固定名称（缺省是固定路径末段），不跟着当前路径漂。
      const name = settings ? '设置' : page.pinned ? page.pinName || baseName(page.pinPath) : baseName(page.path);
      // 第二块只在「在面板区里且当前路径 ≠ 固定路径」时出现。
      const drift = page.pinned && !settings && open && page.path !== page.pinPath;
      const tip = settings
        ? '设置（全局）'
        : page.pinned
          ? `${name} — ${pretty(page.pinPath, store.home)}${drift ? ` · 当前 ${pretty(page.path, store.home)}` : open ? '' : '（点击打开）'}`
          : pretty(page.path, store.home);
      const blocks =
        `<span class="pn">${esc(name)}</span>` +
        (drift
          ? `<span class="psep">|</span><span class="pa">${esc(abbrevPath(page.path, store.home, store.pinPathStyle))}</span>`
          : '');
      const cls = `page-item${focused ? ' focused' : ''}`;
      const gc = color ? ` data-gc="${color}"` : '';
      // 打开着的目录标签是拖放落点：搬进它此刻的目录。关掉的固定标签没有面板，不是落点。
      const drop = open && !settings ? ` data-drop data-drop-dir="${esc(page.path)}"` : '';
      return `<div class="${cls}"${gc} data-page="${page.id}"${drop} title="${esc(tip)}">
          <span class="g">${icon}</span><span class="nm${drift ? ' two' : ''}">${blocks}</span>${dup}${pin}${close}
        </div>`;
    })
    .join('');
}

/** 「位置」里的一行快捷位置：点击在焦点面板打开它的路径。 */
function placeItemHTML(place: PlaceInfo): string {
  const trash = place.key === 'trash';
  const drop = trash ? ' data-drop data-drop-trash="1"' : ` data-drop data-drop-dir="${esc(place.path)}"`;
  return `<div class="nav-item${trash ? ' is-trash' : ''}" data-loc="${esc(place.path)}"${drop} title="${esc(place.path)}">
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
  return `<div class="nav-item" data-volume="${esc(volume.path)}" data-drop data-drop-dir="${esc(volume.path)}" title="${esc(volume.path)}">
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

  // 固定区按页面的固定先后排，不随开关重排；临时区按面板树顺序。
  const pinned = w.pages.filter((page) => page.pinned);
  const ordered = tabOrderIds(w)
    .map((id) => w.pages.find((page) => page.id === id))
    .filter((page): page is Page => Boolean(page));
  const temp = ordered.filter((page) => !page.pinned);
  // 固定区与临时区不写分区名，中间只有一条分割线；固定入口在标签右键与面板 ⋯ 菜单里。
  let html = pinned.length ? pageItemsHTML(pinned) : '<div class="hint">右键标签可固定到这里</div>';
  if (store.showLocations) html += '<div class="sec sub"><span>位置</span></div>' + locationItemsHTML();
  html += '<div class="zone-sep"></div>';
  if (temp.length) html += pageItemsHTML(temp);
  // 新建入口是临时区最后一行：和标签同高、同圆角，带 + 与快捷键，点了就多一个面板区。
  html += `<button class="page-add" data-newgroup="1" title="新建面板区 ⌘T">${I.plus}<span class="nm">新建面板区</span><kbd>⌘T</kbd></button>`;
  nav.innerHTML = html;

  wsswitch.innerHTML =
    store.workspaces
      .map(
        (workspace, i) =>
          `<button class="space-dot${i === store.wsIndex ? ' on' : ''}" data-ws="${i}" style="--c:${TAGCOLOR[workspace.color] ?? TAGCOLOR.blue}" title="${esc(workspace.name)}（⌘${i + 1}）"></button>`,
      )
      .join('') +
    '<span class="spacer"></span>' +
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

export function renderStatus(running: RunningOp | null, handing: string | null = null): void {
  const el = document.getElementById('status');
  const w = ws();
  if (!el || !w) return;
  const page = w.pages.find((p) => p.id === w.focused);
  if (!page) {
    el.innerHTML = '';
    return;
  }
  const panes = paneCount(w);
  const groups = groupCount(w);
  const paneText = groups > 1 ? `${groups} 面板区 · ${panes} 面板` : panes > 1 ? `${panes} 面板` : '单栏';
  if (page.kind === 'settings') {
    // 设置页没有路径、项数与容量，只留身份与工作区信息。
    const right = `<span>${esc(w.name)}</span><span>${paneText}</span>`;
    el.innerHTML = `<span class="identity">${I.gear}设置</span><span class="right">${right}</span>`;
    return;
  }
  const view = viewOf(page.id);
  // 搜索态：路径位置换搜索词，项目数换命中数；剪掉的目录一并说清。
  if (view.search) {
    const state = view.search;
    const count = state.results.length;
    const lead = state.running ? '搜索中…' : `已找到 ${count} 项`;
    const skipped = state.skippedCount ? ` · 已跳过 ${state.skippedCount} 个目录` : '';
    el.innerHTML = `<span class="path">${esc(state.query)}</span>
      <span>${lead}${skipped}</span>
      <span class="right"><span>${esc(w.name)}</span></span>`;
    return;
  }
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
    <span>${count} 项${selected ? ` · 已选 ${selected} 项` : ''}${handing ? ` · ${esc(handing)}` : ''}</span>
    <span class="right">${opHTML}${right}</span>`;
}
