import { clearAttention, hasAttention } from './agent';
import { abbrevPath, baseName, esc, fmtBytes, isWithin, parentOf, pretty, samePath } from './format';
import { darkIcon, darkLabel, pageIdentity } from './actions';
import { fileIcon } from './fileicons';
import { I, placeIcon } from './icons';
import { t } from './i18n';
import * as L from './layout';
import { NEW_GROUP_MODE_LABEL, hooks, isDark, store, viewOf, ws, type StagedRef } from './state';
import { hideTipIfStale } from './tip';
import { hostsStatusLine } from './hosts';
import { shellStatusLine } from './shell';
import { taskSlotHTML } from './tasks';
import { toolboxDirty, toolboxOpen } from './toolbox';
import type { Page, VolumeInfo } from './types';
import { COLOR_HEX, groupColor, groupCount, groupIndexOf, groupOrder, paneCount, shellPageName } from './workspace';

/** 工作区少（≤ 这个数）时色点并进标题行、不占独立行；再多才排成一行跑马灯。 */
const INLINE_DOTS_MAX = 4;

/** 选中底的流动层：侧栏每次重绘整块换 innerHTML，行节点留不住，过渡只能挂在 #sbnav 里的这一层上。 */
let selFlow: HTMLElement | null = null;
/** 上一次画高亮层时焦点在哪一枚标签：焦点没变（改名、配色、拖动重排）就直接落位，不播动画。 */
let selFlowPage: string | null = null;

type FlowRect = { top: number; left: number; width: number; height: number };

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 元素相对侧栏滚动内容的位置：这层挂在滚动内容里，跟着一起滚，不用管 scrollTop。 */
function flowRect(el: HTMLElement, nav: HTMLElement): FlowRect {
  const box = el.getBoundingClientRect();
  const base = nav.getBoundingClientRect();
  return {
    top: box.top - base.top + nav.scrollTop,
    left: box.left - base.left + nav.scrollLeft,
    width: box.width,
    height: box.height,
  };
}

function setFlowGeom(el: HTMLElement, g: FlowRect): void {
  el.style.transform = `translate(${g.left}px, ${g.top}px)`;
  el.style.width = `${g.width}px`;
  el.style.height = `${g.height}px`;
}

/**
 * 把选中底放到焦点那一行；换标签时从旧位置滑过去。
 * `from` 是重绘前读到的落点——过渡中途读到的是插值位置，连点才会接着走，而不是回到旧行重来。
 */
function paintSelFlow(nav: HTMLElement, pageId: string, from: FlowRect | null, fromGc: string, moved: boolean): void {
  selFlow?.remove();
  selFlow = null;
  selFlowPage = pageId;
  const row = [...nav.querySelectorAll<HTMLElement>('.page-item')].find((el) => el.dataset.page === pageId);
  if (!row) return;
  const to = flowRect(row, nav);
  const gc = row.dataset.gc;
  const animate = moved && from !== null && from.width > 1 && to.width > 1 && !reducedMotion();
  const layer = document.createElement('div');
  layer.className = 'sel-flow';
  layer.setAttribute('aria-hidden', 'true');
  const paint = (color: string | undefined): void => {
    if (color) layer.dataset.gc = color;
    else delete layer.dataset.gc;
  };
  // 起点先用旧组色：旧标签没有组色（关着的固定标签只有一条强调色边）时就是空底，
  // 底色从透明过渡到新组色，边色退回强调色。
  paint(animate ? fromGc : gc);
  setFlowGeom(layer, animate && from ? from : to);
  nav.insertBefore(layer, nav.firstChild);
  if (animate) {
    // 起点先就位（此时还没有过渡），下一帧再改到新行；组色同时从旧组过渡到新组。
    void layer.offsetHeight;
    paint(gc);
    requestAnimationFrame(() => setFlowGeom(layer, to));
  }
  selFlow = layer;
}

/** 标签行图标：非目录页与工具栏、状态区共用一份身份；目录页取自己那枚（快捷位置 / 硬盘 / 文件夹）；
 *  固定住的编辑页按扩展名取那份文件图标，和列表里是同一枚。 */
export function pageIcon(page: Page): string {
  const identity = pageIdentity(page);
  if (identity) return page.pinned ? pinnedFileIcon(page) : identity.icon;
  if (page.origin === 'volume') return I.disk;
  const place = page.origin ? store.places.find((item) => samePath(item.path, page.pinPath)) : undefined;
  return (place && placeIcon(place.key)) || I.folder;
}

/** 固定住的编辑页：图标换成那条文件的文件图标（与列表同一枚；主题图标里没有名字，路径只用来认种类）。 */
function pinnedFileIcon(page: Page): string {
  return fileIcon({ name: baseName(page.path), path: page.path, kind: 'file', size: 0, mtimeMs: 0, bornMs: 0 });
}

/** 这一页是「固定住的文件」：固定的编辑页，侧栏按固定行排、名字取文件名。 */
function isPinnedFile(page: Page): boolean {
  return page.pinned && page.kind === 'editor';
}

/** 固定标签的行名：优先固定名称，其次位置 / 卷的系统显示名，最后才是路径末段。 */
export function pageName(page: Page): string {
  if (isPinnedFile(page)) return page.pinName || baseName(page.pinPath);
  if (page.kind !== 'dir') return shellPageName(page);
  if (!page.pinned) return baseName(page.path);
  if (page.pinName) return page.pinName;
  if (page.origin === 'place') {
    const place = store.places.find((item) => samePath(item.path, page.pinPath));
    if (place) return place.name;
  }
  if (page.origin === 'volume') {
    const volume = store.volumes.find((item) => samePath(item.path, page.pinPath));
    if (volume) return volume.name;
  }
  return baseName(page.pinPath);
}

/** 废纸篓是拖放落点：拖上来就是移到废纸篓，和普通目录落点分开。 */
function isTrashPage(page: Page): boolean {
  return page.origin === 'place' && store.places.some((item) => item.key === 'trash' && samePath(item.path, page.pinPath));
}

/** 行尾的 ⌘N（样式同「新建面板区 ⌘T」）：多于一块面板区、且这个区按组号顺序在 ⌘1–⌘9 范围内才给。 */
function groupKeyHTML(ordinal: number | undefined, count: number): string {
  return count > 1 && ordinal !== undefined && ordinal < 9 ? `<kbd class="gkey">⌘${ordinal + 1}</kbd>` : '';
}

/** 一行标签（固定标签与临时标签共用）。组号由调用方给：每组的第一次出现处标一次。 */
function pageItemHTML(page: Page, key: string): string {
  const w = ws();
  const open = groupIndexOf(w, page.id) >= 0;
  const focused = page.id === w.focused;
  const color = open ? groupColor(w, page.id) : null;
  // × 只在悬浮这一行或这一行是选中标签时出现（见 style.css 的 .pageclose）。
  const close = open ? `<button class="pageclose" data-closepage="${page.id}" title="${esc(t('关闭标签 ⌘W'))}">×</button>` : '';
  // 非目录页（设置 / Agent / 结果）没有路径，不参与漂移与拖放；固定住的文件也没有目录，不进这一套。
  const file = isPinnedFile(page);
  const nonDir = page.kind !== 'dir' && !file;
  const icon = pageIcon(page);
  // 固定标签的名字来自固定名称（缺省是位置 / 卷的显示名），不跟着当前路径漂。
  // 正在改名的这一枚按输入框里的原文写：重画不能把半截名字闪回旧名（提交时才落盘）。
  const editing = page.pinned ? hooks.pinRename?.(page.id) : undefined;
  const name = editing ?? pageName(page);
  // 第二块只在「在面板区里且当前路径 ≠ 固定路径」时出现。
  const drift = page.pinned && !nonDir && !file && open && page.path !== page.pinPath;
  const pinShown = pretty(page.pinPath, store.home);
  const tip = file
    ? t('{name} — {path}', { name, path: pinShown }) + (open ? '' : t('（点击打开）'))
    : nonDir
    ? t('{name}（没有目录）', { name: shellPageName(page) })
    : page.pinned
      ? t('{name} — {path}', { name, path: pinShown }) +
        (drift
          ? t(' · 当前 {path}', { path: pretty(page.path, store.home) })
          : open
            ? ''
            : t('（点击打开）'))
      : pretty(page.path, store.home);
  // 漂移行按设置可以只留当前路径：固定名称这时只是从前的标题，占掉的宽度不如给路径。
  const pathPart = `<span class="pa">${esc(abbrevPath(page.path, store.home, store.pinPathStyle))}</span>`;
  const blocks = drift
    ? store.pinHideDriftName
      ? pathPart
      : `<span class="pn">${esc(name)}</span><span class="psep">|</span>${pathPart}`
    : `<span class="pn">${editing !== undefined ? '<input class="ren" data-renpin="' + esc(page.id) + '" value="' + esc(editing) + '" spellcheck="false">' : esc(name)}</span>`;
  const trash = isTrashPage(page);
  const cls = `page-item${focused ? ' focused' : ''}${trash ? ' is-trash' : ''}`;
  const gc = color ? ` data-gc="${color}"` : '';
  // 打开着的目录标签是拖放落点：搬进它此刻的目录。关掉的固定标签没有面板，不是落点；
  // 废纸篓标签例外，关着也收拖放。
  // 固定住的文件打开时就是一块编辑器：拖文件进去是插引用，不走「搬进某个目录」。
  const drop = trash
    ? ' data-drop data-drop-trash="1"'
    : open && page.kind === 'dir'
      ? ` data-drop data-drop-dir="${esc(page.path)}"`
      : '';
  // 固定标记：固定标签都画，开 / 关都画——单列里固定行与临时行只看这一枚；关着的固定行没有
  // 组色、没有 ×，少了它就只剩「名字」，和临时行只差一个底色。
  const mark = page.pinned ? `<span class="pinmark" title="${esc(t('固定标签'))}">${I.pin}</span>` : '';
  // 这枚标签上压着一轮没看过的回复：行尾一枚点（× 出现时它在左边），切回这枚标签才灭。
  const attn = hasAttention(page.id);
  const dot = attn ? '<span class="attn" aria-hidden="true"></span>' : '';
  return `<div class="${cls}"${gc} data-page="${page.id}"${drop} title="${esc(tip)}${attn ? esc(t(' · 有新回复')) : ''}">
      <span class="g">${icon}</span><span class="nm${drift ? ' two' : ''}">${blocks}</span>${dot}${mark}${close}${key}
    </div>`;
}

/** 窄轨图标的悬浮气泡文案：名字 + 一行路径；关掉的固定标签说一句怎么点开，漂走的说清固定在哪。 */
function railLabel(page: Page, open: boolean): { title: string; sub: string } {
  const title = pageName(page);
  if (isPinnedFile(page)) return { title, sub: pretty(page.pinPath, store.home) };
  if (page.kind !== 'dir') return { title, sub: '' };
  if (!page.pinned) return { title, sub: pretty(page.path, store.home) };
  const pin = pretty(page.pinPath, store.home);
  if (!open) return { title, sub: t('{pin} · 点击打开', { pin }) };
  if (page.path !== page.pinPath) {
    return { title, sub: t('固定 {pin} → 现在 {now}', { pin, now: pretty(page.path, store.home) }) };
  }
  return { title, sub: pin };
}

/** 窄轨里的一枚图标：方块里只有图标，组色与选中都压在这一块上（文字只走气泡）。 */
function railItemHTML(page: Page): string {
  const w = ws();
  const open = groupIndexOf(w, page.id) >= 0;
  const focused = page.id === w.focused;
  const color = open ? groupColor(w, page.id) : null;
  const attn = hasAttention(page.id);
  const { title, sub } = railLabel(page, open);
  const drift = page.pinned && page.kind === 'dir' && open && page.path !== page.pinPath;
  const gc = color ? ` data-gc="${color}"` : '';
  // 没有文字行：没看过的回复点压在图块右上角（右下角是「固定标签漂走了」那枚角标的地盘）。
  const hint = attn ? t('{name} · 有新回复', { name: title }) : title;
  return `<button type="button" class="page-item rtile${focused ? ' focused' : ''}${drift ? ' drift' : ''}${attn ? ' attn' : ''}"${gc} data-page="${page.id}" aria-label="${esc(sub ? `${hint} — ${sub}` : hint)}" data-tip="${esc(hint)}" data-sub="${esc(sub)}"><span class="g">${pageIcon(page)}</span></button>`;
}

export function renderSidebar(): void {
  // 底栏、窄轨这两块整块重画：宿主是这里的才收，指着工具栏的气泡不动。
  hideTipIfStale();
  const wsbar = document.getElementById('wsbar');
  const nav = document.getElementById('sbnav');
  const railEl = document.getElementById('sbrail');
  const wsswitch = document.getElementById('wsswitch');
  const w = ws();
  if (!w || !nav || !railEl || !wsbar || !wsswitch) return;
  // 焦点那枚标签此刻就在你眼前：它压着的「有新回复」点到这就清。切焦点的入口太多，
  // 只在侧栏这一处清，省得每个入口各写一遍还容易漏。
  clearAttention(w.focused);

  wsbar.innerHTML =
    // 工作区少时色点并进这一行（名字左侧），不额外占一行；多于 INLINE_DOTS_MAX 个才在下面独占跑马灯行。
    (store.workspaces.length > 1 && store.workspaces.length <= INLINE_DOTS_MAX
      ? '<div class="ws-inline" id="wsdots"></div>'
      : '') +
    `<button class="ws-title" data-act="wsmenu" title="${esc(t('工作区菜单'))}">
      <span class="ws-name">${esc(w.name)}</span>
      <span class="ws-chev">${I.chevD}</span>
    </button>`;

  // 侧栏只有一条顺序：固定标签按固定先后占住自己的位置（拖动可改），每枚固定标签后面跟着
  // 它所在面板区的其余标签（只有该组第一枚固定标签带）；组里没有固定标签的才整段排在最后。
  // 不写分区名、不画分割线，固定入口在标签右键与面板 ⋯ 菜单里。
  const pinned = w.pages.filter((page) => page.pinned);
  const byId = new Map(w.pages.map((page) => [page.id, page]));
  const zone = (name: string, inner: string) => `<div class="tabzone" data-zone="${name}">${inner}</div>`;
  // 每组的锚：该组第一枚固定标签（按固定先后）；没有固定标签的组没有锚。
  const anchorOf = new Map<number, Page>();
  for (const page of pinned) {
    const index = groupIndexOf(w, page.id);
    if (index >= 0 && !anchorOf.has(index)) anchorOf.set(index, page);
  }
  // 组号按侧栏从上往下的阅读顺序：固定标签先拿号，没被固定标签占住的区再按 groups 顺序顺延。
  const ordinals = new Map(groupOrder(w).map((index, at) => [index, at]));
  // 每组只标一次：标在它第一次出现的那一行（锚行，或没有固定标签的组的组首行）。
  const keyed = new Set<number>();
  const keyFor = (index: number): string => {
    if (index < 0 || keyed.has(index)) return '';
    keyed.add(index);
    return groupKeyHTML(ordinals.get(index), w.groups.length);
  };
  const groupRows = (index: number): Page[] =>
    L.paneIds(w.groups[index].node)
      .map((id) => byId.get(id))
      .filter((page): page is Page => page !== undefined && !page.pinned);
  // 固定标签：锚行带着它那组的其余标签套在一个 .tabgroup 里（拖动时整串走）；其余固定行单行。
  let pinHTML = '';
  for (const page of pinned) {
    const index = groupIndexOf(w, page.id);
    if (index < 0 || anchorOf.get(index) !== page) {
      pinHTML += pageItemHTML(page, '');
      continue;
    }
    const rows = [page, ...groupRows(index)];
    pinHTML += `<div class="tabgroup" data-group="${index}" data-anchor="${page.id}">${rows
      .map((row, at) => pageItemHTML(row, at === 0 ? keyFor(index) : ''))
      .join('')}</div>`;
  }
  // 没有固定标签的面板区：按区顺序成段排在固定标签之后。
  const looseGroups = (): { index: number; rows: Page[] }[] =>
    w.groups.flatMap((_, index) => {
      if (anchorOf.has(index)) return [];
      const rows = groupRows(index);
      return rows.length ? [{ index, rows }] : [];
    });
  const tempHTML = looseGroups()
    .map(
      ({ index, rows }) =>
        `<div class="tabgroup" data-group="${index}">${rows
          .map((row, at) => pageItemHTML(row, at === 0 ? keyFor(index) : ''))
          .join('')}</div>`,
    )
    .join('');
  // 固定组与临时区之间留一条插入位：拖文件进侧栏空白处时撑开，说明「松手就固定到这里」。
  const pinSlot =
    '<div class="pin-slot" aria-hidden="true">' +
    `<span class="pin-slot-in">${I.pin}<span>${esc(t('固定到此侧边栏'))}</span></span></div>`;
  let html = zone('pin', pinHTML) + pinSlot;
  html += zone('temp', tempHTML);
  // 新建入口是列表最后一行：和标签同高、同圆角，带 + 与快捷键，点了就多一个面板区。
  const newTip = t('新建面板区（{mode}）⌘T', { mode: t(NEW_GROUP_MODE_LABEL[store.newGroupMode]) });
  html += `<button class="page-add" data-newgroup="1" title="${esc(newTip)}">${I.plus}<span class="nm">${esc(t('新建面板区'))}</span><kbd>⌘T</kbd></button>`;
  // 重绘会连高亮层一起换掉：先记下它此刻的落点（中途切标签时是插值位置），画完再续上。
  const flowFrom = selFlow?.isConnected ? flowRect(selFlow, nav) : null;
  const flowFromGc = selFlow?.dataset.gc ?? '';
  const flowMoved = w.focused !== selFlowPage;
  nav.innerHTML = html;
  paintSelFlow(nav, w.focused, flowFrom, flowFromGc, flowMoved);
  // 窄轨的悬停浮层吃同一份行（只换节拍）：指针停 320ms 亮出来的就是它，不用为浮层再画一遍列表。
  const peek = document.getElementById('sbpeekscroll');
  if (peek) peek.innerHTML = html;

  // 窄轨：固定标签一枚一枚排，锚行带着同组标签时套一块组色底 → 没有固定标签的面板区 → 轨尾 ＋。
  // 块本身还是 .page-item，所以点击、右键标签菜单、组色底、选中态都走原来那套，只把行换成方块。
  const railGroup = (index: number, rows: Page[]): string =>
    rows.length > 1
      ? `<div class="rgroup" data-gc="${w.groups[index].color}">${rows.map(railItemHTML).join('')}</div>`
      : railItemHTML(rows[0]);
  let rail = '';
  for (const page of pinned) {
    const index = groupIndexOf(w, page.id);
    if (index < 0 || anchorOf.get(index) !== page) {
      rail += railItemHTML(page);
      continue;
    }
    rail += railGroup(index, [page, ...groupRows(index)]);
  }
  rail += looseGroups()
    .map(({ index, rows }) => railGroup(index, rows))
    .join('');
  rail += `<button type="button" class="page-item rtile plus" data-newgroup="1" data-tip="${esc(t('新建面板区'))}" data-sub="⌘T" aria-label="${esc(t('新建面板区 ⌘T'))}"><span class="g">${I.plus}</span></button>`;
  railEl.innerHTML = rail;

  // 底栏：只留一撮窗口控件——主题快捷切换、收放上下栏、会话、帮助、设置，设置收在最右。
  // 外观菜单（主题 / 明暗 / 文件图标）只在工具栏与命令面板里，底栏不再挂下拉：点一下主键就切明暗。
  // 工作区色点已经搬到上面（少时并进标题行、多时独占跑马灯行），这里不再画点。
  const dark = isDark();
  const darkTip = darkLabel(dark, store.theme);
  const chromeTip = store.hideChrome ? t('显示工具栏与状态栏') : t('隐藏工具栏与状态栏');
  const here = (kind: Page['kind']) => (w.pages.find((p) => p.id === w.focused)?.kind === kind ? ' on' : '');
  const toolboxTip = t('工具箱');
  // 工具箱入口夹在明暗切换与收起状态栏之间；不单独占底栏左端。
  const toolboxButton = `<button class="space-gear toolbox-btn${toolboxOpen() ? ' on' : ''}" data-act="toolbox" aria-label="${esc(toolboxTip)}" data-tip="${esc(toolboxTip)}" aria-expanded="${toolboxOpen()}">${I.toolbox}${toolboxDirty() ? '<span class="toolbox-dot"></span>' : ''}</button>`;
  wsswitch.innerHTML =
    `<span class="ws-side gear-side">` +
    // 外观：主键切明暗（图标显示当前档）。窗口级动作，设置页也保留。
    `<span class="ws-tools"><button class="space-gear" data-wact="toggleDark" aria-label="${esc(darkTip)}" data-tip="${esc(darkTip)}">${darkIcon(dark, store.theme)}</button></span>` +
    toolboxButton +
    // 工具栏与状态栏一起收：面板吃满整块，这颗按钮永远在，再点收回。
    `<button class="space-gear" data-act="chrome" aria-label="${chromeTip}" data-tip="${chromeTip}" aria-pressed="${store.hideChrome}">${I.frame}</button>` +
    // 会话、帮助、设置都是全局页：会话与设置在工具栏上也有，帮助只有这一处常驻入口。
    `<button class="space-gear${here('sessions')}" data-act="sessions" aria-label="${esc(t('会话 ⌘⇧A'))}" data-tip="${esc(t('会话 ⌘⇧A'))}">${I.convo}</button>` +
    `<button class="space-gear${here('doc')}" data-act="help" aria-label="${esc(t('帮助'))}" data-tip="${esc(t('帮助'))}">${I.help}</button>` +
    // 设置固定在右端收尾：这一撮里它最常用，位置别跟着别的控件走。
    `<button class="space-gear${here('settings')}" data-act="settings" aria-label="${esc(t('设置 ⌘,'))}" data-tip="${esc(t('设置 ⌘,'))}">${I.gear}</button>` +
    `</span>`;

  renderStage();
  renderDots();
}

/** 暂存卡片上一次是不是开着：这一次画出来该跑「升起 / 收起」的哪一段动画。 */
let stageShelfWasOpen = false;
/** 已经画过的暂存条目：只给新加进来的那些跑一次淡入，首帧不闪。 */
let stageSeen: Set<string> | null = null;
/** 上一次的条数：只有涨了才让入口那枚数字弹一下。 */
let stageCount: number | null = null;

/**
 * 暂存区：侧栏底部一行入口；卡片从入口往上浮，踩在入口上沿，
 * 只盖标签列表、不压面板。数据只有路径引用（`store.staged`），存的时候不动文件。
 * `openEmpty`：拖动中即使暂存区空着也把空态卡片撑开——那是唯一能接住第一次拖入的落点。
 */
export function renderStage(openEmpty = false): void {
  const host = document.getElementById('stage');
  if (!host) return;
  const count = store.staged.length;
  const open = store.stageOpen && (count > 0 || openEmpty);
  const wasOpen = stageShelfWasOpen;
  const seen = stageSeen;
  const grew = stageCount !== null && count > stageCount;
  const fresh = new Set(store.staged.map((item) => item.path).filter((path) => !seen?.has(path)));
  stageShelfWasOpen = open;
  stageSeen = new Set(store.staged.map((item) => item.path));
  stageCount = count;
  const tip = count ? (open ? t('收起暂存区') : t('展开暂存区')) : t('拖文件到这里');
  const band =
    '<div class="drop-band" aria-hidden="true">' +
    `${I.stage}<span class="db-tx"><b>${esc(t('拖到这里暂存'))}</b><em>${esc(t('只记路径，文件不动'))}</em></span></div>`;
  const entry =
    `<button class="stage-entry" data-stagetoggle aria-expanded="${open}" title="${esc(tip)}">` +
    `<span class="stage-label">${esc(t('暂存区'))}</span>` +
    (count ? `<span class="stage-n${grew ? ' pop' : ''}">${count}</span>` : '') +
    `<span class="stage-hint"${count ? ' hidden' : ''}>${esc(t('拖文件到这里'))}</span>` +
    `<span class="stage-tip" hidden>${esc(t('松开＝存入暂存区'))}</span>` +
    `<span class="stage-chev">${I.chevD}</span></button>`;
  const rows = store.staged
    .map(
      (item) =>
        `<div class="stage-row${fresh.has(item.path) ? ' enter' : ''}" data-stage-path="${esc(item.path)}" title="${esc(pretty(item.path, store.home))}">` +
        `<span class="stage-ic">${stageIcon(item)}</span>` +
        `<span class="stage-meta"><span class="stage-nm">${esc(baseName(item.path))}</span>` +
        `<span class="stage-dir">${esc(baseName(parentOf(item.path)) || '~')}</span></span>` +
        `<button class="stage-x" data-stageremove="${esc(item.path)}" title="${esc(t('从暂存区移除'))}" aria-label="${esc(t('从暂存区移除'))}">×</button></div>`,
    )
    .join('');
  const head =
    `<div class="stage-shelf-head"><span class="stage-label">${esc(t('暂存区'))}</span><span class="stage-n">${count}</span>` +
    `<span class="stage-acts">` +
    `<button class="stage-act" data-stageact="copy" title="${esc(t('复制全部到当前面板'))}" aria-label="${esc(t('复制全部到当前面板'))}">${I.copy}</button>` +
    `<button class="stage-act" data-stageact="move" title="${esc(t('移动全部到当前面板'))}" aria-label="${esc(t('移动全部到当前面板'))}">${I.transfer}</button>` +
    `<button class="stage-act" data-stageact="clear" title="${esc(t('清空暂存区'))}" aria-label="${esc(t('清空暂存区'))}">${I.trash}</button>` +
    `<button class="stage-act" data-stageact="close" title="${esc(t('收起暂存区'))}" aria-label="${esc(t('收起暂存区'))}">${I.close}</button>` +
    `</span></div>`;
  const body = `<div class="stage-shelf-body">${
    count ? rows : `<div class="stage-empty">${esc(t('拖到这里暂存'))}</div>`
  }</div>`;
  const foot = count ? `<div class="stage-foot">${esc(t('拖出＝移动，按住 ⌥＝复制'))}</div>` : '';
  // 节点每次重画，transition 不会在新建节点上跑：开 / 收各挂一次 keyframes。
  const anim = open ? (wasOpen ? '' : ' enter') : wasOpen ? ' closing' : '';
  host.innerHTML = `${band}${entry}<div class="stage-shelf${open ? ' open' : ''}${anim}">${head}${body}${foot}</div>`;
}

/** 暂存条目的图标：只知道路径与「是不是目录」，其余字段给零。 */
function stageIcon(item: StagedRef): string {
  return fileIcon({ name: baseName(item.path), path: item.path, kind: item.dir ? 'dir' : 'file', size: 0, mtimeMs: 0, bornMs: 0 });
}

/** 工作区色点：当前点强调，两侧按距离淡化（差 1 个 → .42，2 个 → .26，3 个及以上 → .16）。
 *  少工作区并进标题行（名字左侧），多才独占一行跑马灯：溢出横向滚动、切换后当前点滚到中间。
 *  只剩一个工作区时两边都不画——没得切。 */
function renderDots(): void {
  const row = document.getElementById('wsdotsrow');
  if (!row) return;
  const box = document.getElementById('wsdots');
  if (store.workspaces.length <= 1) {
    row.innerHTML = '';
    if (box) box.innerHTML = '';
    return;
  }
  const dots = store.workspaces
    .map((workspace, i) => {
      const distance = Math.abs(i - store.wsIndex);
      const opacity = i === store.wsIndex ? 1 : Math.max(0.16, 0.5 - (distance - 1) * 0.12);
      const hint = i < 9 ? t('（Ctrl+{n}）', { n: i + 1 }) : '';
      return `<button class="space-dot${i === store.wsIndex ? ' on' : ''}" data-ws="${i}" style="--c:${COLOR_HEX[workspace.color]};opacity:${opacity}" title="${esc(workspace.name)}${hint}"></button>`;
    })
    .join('');
  if (store.workspaces.length <= INLINE_DOTS_MAX) {
    row.innerHTML = '';
    if (box) box.innerHTML = dots;
    return;
  }
  if (box) box.innerHTML = '';
  row.innerHTML = `<div class="ws-dots-viewport"><div class="ws-dots">${dots}</div></div>`;
  // 测试环境只是几个 innerHTML 垫片，没有 querySelector / scrollIntoView，跳过居中。
  row.querySelector?.<HTMLElement>('.space-dot.on')?.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: 'smooth' });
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

/** 状态栏右端：任务槽位在最前，后面才是工作区 / 面板数 / 容量。 */
function rightHTML(inner: string): string {
  return `<span class="right">${taskSlotHTML()}${inner}</span>`;
}

export function renderStatus(handing: string | null = null): void {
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
  const paneText =
    groups > 1
      ? t('{groups} 面板区 · {panes} 面板', { groups, panes })
      : panes > 1
        ? t('{panes} 面板', { panes })
        : t('单栏');
  if (page.kind === 'editor' || page.kind === 'scratch') {
    // 编辑页 / 便签：类型、行数与存盘状态；右侧仍是工作区与面板数。
    const tone = hooks.editorTone(page.id);
    el.innerHTML =
      `<span class="identity">${pageIcon(page)}${esc(shellPageName(page))}</span>` +
      `<span class="ed-line"${tone ? ` data-tone="${tone}"` : ''}>${esc(hooks.editorLine(page.id))}</span>` +
      rightHTML(`<span>${esc(w.name)}</span><span>${paneText}</span>`);
    return;
  }
  if (page.kind === 'hosts') {
    el.innerHTML =
      `<span class="identity">${pageIcon(page)}${esc(shellPageName(page))}</span>` +
      `<span class="ed-line">${esc(hostsStatusLine())}</span>` +
      rightHTML(`<span>${esc(w.name)}</span><span>${paneText}</span>`);
    return;
  }
  if (page.kind === 'shell') {
    el.innerHTML =
      `<span class="identity">${pageIcon(page)}${esc(shellPageName(page))}</span>` +
      `<span class="ed-line">${esc(shellStatusLine())}</span>` +
      rightHTML(`<span>${esc(w.name)}</span><span>${paneText}</span>`);
    return;
  }
  if (page.kind !== 'dir') {
    // 非目录页没有路径、项数与容量，只留身份与工作区信息。
    el.innerHTML = `<span class="identity">${pageIcon(page)}${esc(shellPageName(page))}</span>` +
      rightHTML(`<span>${esc(w.name)}</span><span>${paneText}</span>`);
    return;
  }
  const view = viewOf(page.id);
  // 搜索态：路径位置换搜索词，项目数换命中数；剪掉的目录一并说清。
  if (view.search) {
    const state = view.search;
    const count = state.results.length;
    const lead = state.running ? t('搜索中…') : t('已找到 {n} 项', { n: count });
    const skipped = state.skippedCount ? t(' · 已跳过 {n} 个目录', { n: state.skippedCount }) : '';
    el.innerHTML = `<span class="path">${esc(state.query)}</span>
      <span>${lead}${skipped}</span>
      ${rightHTML(`<span>${esc(w.name)}</span>`)}`;
    return;
  }
  const count = view.filtered.length;
  const selected = view.sel.size;
  const capacity = capacityFor(page.path);
  const right = [
    `<span>${esc(w.name)}</span>`,
    `<span>${paneText}${capacity === null ? '' : t(' · 可用 {bytes}', { bytes: fmtBytes(capacity) })}</span>`,
  ].join('');

  el.innerHTML = `<span class="path">${esc(pretty(page.path, store.home))}</span>
    <span>${t('{n} 项', { n: count })}${selected ? t(' · 已选 {n} 项', { n: selected }) : ''}${handing ? ` · ${esc(handing)}` : ''}</span>
    ${rightHTML(right)}`;
}
