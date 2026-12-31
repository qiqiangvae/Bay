import { appIconHTML } from './appicons';
import { baseName, esc, fmtDate, fmtSize, isWithin, joinPath, parentOf, pretty, samePath } from './format';
import { fileIcon } from './fileicons';
import { t } from './i18n';
import { I, kindHTML, kindLabel } from './icons';
import { LIST_COLUMN_LABEL, liveColumnListing, rowHeight, store } from './state';
import type { Entry, ListColumn, NestBuild, NestRec, Page, PageView, ScrollAnchor, SortKey } from './types';

/**
 * 这份列表该显示哪些列、按什么顺序。顺序与开关都来自设置（`listColumnOrder` / `listColumnHidden`）；
 * 搜索态「位置」顶上「种类」那一格（今天就是这个规矩），所以搜索态不重复画种类。
 */
export function listedColumns(search = false): ListColumn[] {
  const visible = store.listColumnOrder.filter((id) => !store.listColumnHidden.includes(id));
  return search ? visible.filter((id) => id !== 'kind') : visible;
}

/** 表头和行的 grid 轨道：名称列吃剩余宽度（搜索态的下限宽一些）；搜索态多一格固定宽的「位置」。 */
export function colsTemplate(search = false): string {
  const tracks = [search ? 'minmax(200px, 1fr)' : 'minmax(170px, 1fr)'];
  if (search) tracks.push('var(--c-loc)');
  for (const id of listedColumns(search)) tracks.push(`var(--c-${id})`);
  return tracks.join(' ');
}

/** 一格正文：大小格的文案会被「压缩中 / 解压中」顶掉，其余照常。 */
function columnCell(id: ListColumn, entry: Entry, busy: string | null): string {
  if (id === 'size') return `<div class="c-size">${busy ? esc(busy) : fmtSize(entry)}</div>`;
  if (id === 'mtime') return `<div class="c-mtime">${fmtDate(entry.mtimeMs)}</div>`;
  // 文件系统不给创建时间（birthtime 为 0）时留一道横杠，别画成 1970。
  if (id === 'ctime') return `<div class="c-ctime">${entry.bornMs ? fmtDate(entry.bornMs) : '—'}</div>`;
  if (id === 'ext') return `<div class="c-ext">${esc(entry.ext ?? '')}</div>`;
  return `<div class="c-kind">${kindHTML(entry)}</div>`;
}

export const HEAD_H = 24;

/** 当前滚动位置对应的锚点：首可见那条的名字 + 它顶边到视口顶边的偏移（表头占去的那一段已扣掉）。 */
export function scrollAnchorFor(view: PageView): ScrollAnchor | undefined {
  const items = view.filtered;
  if (!items.length) return;
  const index = Math.max(0, Math.min(items.length - 1, Math.floor((view.scroll - HEAD_H) / rowHeight())));
  return { name: items[index].name, index, offset: view.scroll - HEAD_H - index * rowHeight() };
}

/**
 * 把一条滚进可视范围的最小滚动量：上下各留一条行高的余量，越界只挪到贴边，本来就看得见就原样返回。
 * 坐标都是内容坐标系（行顶相对滚动内容顶部），与 DOM 无关，分栏和列表共用这一份算法。
 */
export function revealScrollTop(scrollTop: number, top: number, height: number, viewport: number): number {
  if (top - height < scrollTop) return Math.max(0, top - height);
  if (top + height * 2 > scrollTop + viewport) return top + height * 2 - viewport;
  return scrollTop;
}

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

/**
 * 排序 + 站内过滤：文件夹是否置顶见 `sortEntries`；搜索态直接给命中结果，不再排序过滤。
 * 列表里就地展开的目录把子项接在它下面（`nestEntries`），搜索态不展开。
 *
 * 结果缓存在 `view.sorted` 上：滚动每帧、每次按键、每次选中都要这份顺序，
 * 1 万条目重排一次要 ~10ms。`entries` 只会原地追加或整块换掉，
 * 所以「同一个数组 + 长度」就足以判断缓存还新不新（换目录/换排序/换过滤词都另有键）。
 * 返回的数组是缓存本身，调用方只读。
 */
export function visibleEntries(page: Page, view: PageView): Entry[] {
  if (view.search) return view.search.results;
  // 过滤框里正在敲：先用上一份顺序顶一帧，等输入停下来再算（子目录多时过滤要探很多层）。
  if (view.nestTyping) return view.nested?.out ?? view.filtered;
  const query = view.query.trim().toLowerCase();
  const { key, dir } = page.sort;
  const top = store.foldersOnTop;
  const cached = view.sorted;
  if (
    cached &&
    cached.src === view.entries &&
    cached.len === view.entries.length &&
    cached.query === query &&
    cached.key === key &&
    cached.dir === dir &&
    cached.top === top
  ) {
    return nestEntries(page, view, cached, query, top);
  }
  const list = query ? view.entries.filter((e) => e.name.toLowerCase().includes(query)) : view.entries.slice();
  sortEntries(list, page.sort, top);
  const next = { src: view.entries, len: view.entries.length, query, key, dir, top, out: list };
  view.sorted = next;
  return nestEntries(page, view, next, query, top);
}

/**
 * 列表里就地展开：把展开目录的子项按层级接进顺序（每一层自己排好）。没有展开就是 `sorted` 本身。
 * 结果缓存一份——`sorted` 还新、过滤词没变、展开集没变、几条「因为过滤才展开」的还都在，就直接给上次那份。
 * 过滤词命中子项时父目录也跟着展开，所以真正要展开的是 `expanded` 加上沿命中路径的几级，后者记在 `hits` 里。
 */
function nestEntries(page: Page, view: PageView, cache: NonNullable<PageView['sorted']>, query: string, top: boolean): Entry[] {
  const expanded = view.expanded;
  if (!expanded?.size) return cache.out;
  const nest = view.nested;
  // 展开集换了另一份对象（收起某几级时会缩出一个新的）＝内容变了，`fixed` 那份旧集还「等于」它，
  // 只比内容会把已经收起来的那一支留着。
  const same = nest?.of === expanded;
  // 另一份顺序 / 另一个过滤词：命中表作废，重扫一遍（展开集是它的一部分，顺手带上）。
  const fresh = !nest || nest.cache !== cache || nest.query !== query || !same;
  const build: NestBuild = { recs: [], out: [], pending: new Set() };
  let hits = fresh ? scanHits(cache.out, query, expanded, build.pending) : nest.hits;
  if (!fresh && sameSet(nest.fixed, expanded) && intact(nest.recs, hits) && stillMissing(nest.pending)) return nest.out;
  // 后面只是收起，命中表不会多：把收掉的那支从表里剪掉（只因为过滤才展开的几级跟着消失）。
  if (!fresh && sameSet(nest.fixed, expanded)) hits = hits.filter((path) => expanded.has(path) || intactPath(nest.recs, path));
  nestLevel(cache.out, '', 0, page.sort, top, expanded, new Set(hits), build);
  view.nested = { cache, out: build.out, recs: build.recs, hits, query, fixed: new Set(expanded), of: expanded, pending: build.pending };
  return build.out;
}

/**
 * 这份顺序还算数吗：算的时候那几级还没拉到，而它们现在仍然没到。
 * 有一条到货了（点展开的那一下通常就是这样），顺序里就少了一整层，必须重接。
 */
function stillMissing(pending: Set<string>): boolean {
  for (const path of pending) if (liveColumnListing(path)) return false;
  return true;
}

/** 列表这一层的子目录里谁（或谁的子目录）能命中过滤词：命中的那几级路径记下来。 */
function scanHits(list: Entry[], query: string, expanded: Set<string>, pending: Set<string>): string[] {
  const hits = new Set<string>();
  for (const entry of list) {
    if (!query || !isDirEntry(entry)) continue;
    const kids = listOf(entry.path, pending);
    if (kids && uncover(kids.entries, query, expanded, hits, pending)) hits.add(entry.path);
  }
  return [...hits];
}

/** 往下找：已展开的那几级一支算命中（里面总有这一层自己筛出来的行），其余照名字比。 */
function uncover(
  list: Entry[],
  query: string,
  expanded: Set<string>,
  hits: Set<string>,
  pending: Set<string>,
): boolean {
  let found = false;
  for (const entry of list) {
    if (entry.name.toLowerCase().includes(query)) return true;
    if (!isDirEntry(entry)) continue;
    const kids = listOf(entry.path, pending);
    if (!kids) continue;
    if (expanded.has(entry.path) || uncover(kids.entries, query, expanded, hits, pending)) {
      hits.add(entry.path);
      found = true;
    }
  }
  return found;
}

/** 这一级拉到了没有：没拉到的记进 `pending`——它一到货，手上这份顺序就得重接。 */
function listOf(path: string, pending: Set<string>) {
  const listing = liveColumnListing(path);
  if (!listing) pending.add(path);
  return listing;
}

/** 一层条目按顺序铺出来：`parent` 是这一层的目录（列表那层是空串），`depth` 是缩进层级。 */
function nestLevel(
  list: Entry[],
  parent: string,
  depth: number,
  sort: Page['sort'],
  top: boolean,
  expanded: Set<string>,
  hits: Set<string>,
  build: NestBuild,
): void {
  for (const entry of list) {
    const hit = hits.has(entry.path);
    build.recs.push({ entry, depth, key: parent ? joinPath(parent, entry.name) : entry.name, col: parent, scan: hit ? depth : undefined });
    build.out.push(entry);
    if (!expanded.has(entry.path) && !hit) continue;
    const kids = listOf(entry.path, build.pending);
    if (!kids) continue;
    nestLevel(sortEntries(kids.entries.slice(), sort, top), entry.path, depth + 1, sort, top, expanded, hits, build);
  }
}

/** 缓存还认得出的条件：每条「本来展开的」和「因为过滤才展开的」都还在 `hits` 里。 */
function intact(recs: NestRec[], hits: string[]): boolean {
  return recs.every((rec) => !rec.scan || hits.includes(rec.entry.path));
}

function intactPath(recs: NestRec[], path: string): boolean {
  return recs.some((rec) => rec.scan && rec.entry.path === path);
}

function sameSet<T>(a: Set<T>, b: Set<T>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

/**
 * 排序（就地）：按 `sort` 的键与方向；文件夹置顶只作用于按名称排序（`foldersOnTop` 开时，降序也仍在前）。
 * 其余键排时文件夹按自己的值跟文件混排；值相同的用名称兜底，免得同时间的条目随读取顺序乱跳。
 * 分栏视图的祖先栏也吃这一份口径。
 */
export function sortEntries(list: Entry[], sort: { key: SortKey; dir: 1 | -1 }, foldersOnTop: boolean): Entry[] {
  const { key, dir } = sort;
  list.sort((a, b) => {
    const ad = a.kind === 'dir';
    const bd = b.kind === 'dir';
    if (foldersOnTop && key === 'name' && ad !== bd) return ad ? -1 : 1;
    let result = 0;
    if (key === 'name') result = collator.compare(a.name, b.name);
    else if (key === 'mtime') result = a.mtimeMs - b.mtimeMs;
    else if (key === 'size') result = (ad ? -1 : a.size) - (bd ? -1 : b.size);
    else if (key === 'ctime') result = a.bornMs - b.bornMs;
    else if (key === 'ext') result = collator.compare(a.ext ?? '', b.ext ?? '');
    else result = collator.compare(kindLabel(a), kindLabel(b));
    if (result === 0) result = collator.compare(a.name, b.name);
    return result * dir;
  });
  return list;
}

/** 目录（含指向目录的符号链接）按目录算：动作表与拖放落点共用这一份口径。 */
export function isDirEntry(entry: Entry): boolean {
  return entry.kind === 'dir' || (entry.kind === 'symlink' && Boolean(entry.targetIsDir));
}

/** 选中的条目：sel 里存的是行身份——列表里是名字，搜索态是完整路径，就地展开的子行是父路径 + 名字。 */
export function selectedEntries(page: Page, view: PageView): Entry[] {
  return visibleEntries(page, view).filter((entry) => view.sel.has(entrySelectKey(view, entry)));
}

/**
 * 选中的条目里「这一条」的身份：就地展开出来的子行按 `nestKey`（父路径 + 名字），其余就是 `rowKey`。
 * 选中、⌘A、方向键、右键那一眼都得用同一个口径——拿名字去比子行，比较结果永远是空。
 */
export function entrySelectKey(view: PageView, entry: Entry): string {
  const rec = nestRecOf(view, entry);
  return rec ? nestKey(view, rec) : rowKey(view, entry);
}

/** 这一条是就地展开出来的子行时，返回它的那条渲染记录（层级与所在栏都在里面）；不是子行返回 undefined。 */
export function nestRecOf(view: PageView, entry: Entry): NestRec | undefined {
  return view.nested?.recs.find((item) => item.entry === entry);
}

/**
 * ⌘A 要选中的行身份：null 表示这一键不归应用接管，交回 WebView 原生全选。
 * 只有目录页（废纸篓同为目录页）有列表条目；结果页译文、文档页、会话正文都该整块选中。
 * 列表为空 / 加载中 / 搜索中照样接管，返回空数组——那是同一套条目选择，不把文字选区留给主界面。
 */
export function selectAllTargets(page: Page, view: PageView): string[] | null {
  if (page.kind !== 'dir') return null;
  return visibleEntries(page, view).map((entry) => entrySelectKey(view, entry));
}

/**
 * 键入定位：连打几个字符就跳到以它开头的一条。纯逻辑、无 DOM，缓冲与计时都留在这里。
 *
 * - 距上一键超过 windowMs，或按的是和缓冲末尾相同的一个字母：这一键重新起头（不拼成 "ss"）；
 * - 从当前那条的下一行往后找，绕一圈；没选中或选中项不在列表里就从第一行起；
 * - 没命中就原地不动、缓冲也不改——打错一个字母不会把后面 600ms 的输入一起拖坏。
 *
 * 返回命中的下标，-1 表示不移动。
 */
export type Typeahead = {
  key: (key: string, names: string[], current: number, now: number) => number;
};

export function createTypeahead(windowMs: number): Typeahead {
  let buf = '';
  let at = 0;
  const scan = (names: string[], prefix: string, from: number): number => {
    for (let i = 0; i < names.length; i++) {
      const idx = (from + i) % names.length;
      if (names[idx].toLowerCase().startsWith(prefix)) return idx;
    }
    return -1;
  };
  return {
    key(key, names, current, now) {
      const k = key.toLowerCase();
      let prefix = now - at > windowMs || k === buf.slice(-1) ? k : buf + k;
      at = now;
      const from = current >= 0 && current < names.length ? current + 1 : 0;
      let idx = scan(names, prefix, from);
      if (idx < 0 && prefix !== k) {
        prefix = k;
        idx = scan(names, k, from);
      }
      if (idx < 0) return -1;
      buf = prefix;
      return idx;
    },
  };
}

function titleOf(entry: Entry): string {
  if (entry.kind === 'symlink' && entry.symlinkTarget) return `${entry.name} → ${entry.symlinkTarget}`;
  if (entry.readonly) return t('{name}（只读）', { name: entry.name });
  return entry.name;
}

/** 目录是拖放的落点：搬进它里面。 */
export function dropAttrs(entry: Entry): string {
  return isDirEntry(entry) ? ` data-drop data-drop-dir="${esc(entry.path)}"` : '';
}

/** 进行中的转圈：CSS 只画一圈，纯装饰，别给读屏。 */
const SPIN = '<i class="spin" aria-hidden="true"></i>';

/**
 * 刚落进目录的条目：列表 / 图标第一次画出来时做一个 2px 的入场。
 * 只在这段时间内有效——之后的重画不再补跑，免得每次刷新都闪。
 */
let freshPaths = new Set<string>();
export function markFreshRows(paths: string[]): void {
  for (const path of paths) freshPaths.add(path);
  window.setTimeout(() => {
    for (const path of paths) freshPaths.delete(path);
  }, 800);
}
const freshCls = (entry: Entry): string => (freshPaths.has(entry.path) ? ' enter' : '');

/**
 * 行首那枚折叠箭头的位置：目录（含指向目录的符号链接）有，其余留空占位——名字才对得齐。
 * 点它 = 展开 / 收起（见 main.ts 的点击分支），不换选中、不换路径。
 */
function twirlHTML(entry: Entry, expanded: boolean): string {
  // 包（.app 等）按单个条目看，不展开。
  if (entry.isBundle || !isDirEntry(entry)) return '<i class="tw" aria-hidden="true"></i>';
  return `<i class="tw${expanded ? ' on' : ''}" data-twirl="${esc(entry.path)}" title="${esc(t(expanded ? '收起' : '展开'))}" aria-expanded="${expanded}">${I.chevR}</i>`;
}

/**
 * `busy` 是「这一条正在被写」的文案（压缩中 / 解压中）：图标换转圈、名字变淡、大小列换文案。
 * 没有它的话，边写边进列表的 zip 和已经做完的文件长得一模一样。
 * `nested` 是就地展开的那几条：带缩进层级，身份按名字而不是路径记（见 `NestRec`）。
 */
export function rowHTML(
  entry: Entry,
  index: number,
  selected: boolean,
  cut = false,
  busy: string | null = null,
  nested?: NestRec,
  expanded = false,
): string {
  // 交替底色按真实索引算：虚滚动只渲染可见切片，nth-child 会对不上。
  const zebra = index % 2 === 1;
  const depth = nested?.depth ?? 0;
  const cls = `row${zebra ? ' zebra' : ''}${selected ? ' sel' : ''}${cut ? ' cut' : ''}${busy ? ' busy' : ''}${depth ? ' sub' : ''}${freshCls(entry)}`;
  const cells = listedColumns().map((id) => columnCell(id, entry, busy)).join('');
  const name = nested?.key ?? entry.name;
  return `<div class="${cls}" style="top:calc(var(--row-h) * ${index})${depth ? `;--d:${depth}` : ''}" data-name="${esc(name)}" data-kind="${entry.kind}"${nested?.col ? ` data-col-dir="${esc(nested.col)}"` : ''}${dropAttrs(entry)} title="${esc(titleOf(entry))}">
      <div class="c-name">${twirlHTML(entry, expanded)}${busy ? SPIN : (appIconHTML(entry, 32) ?? fileIcon(entry))}<span class="nm">${esc(entry.name)}</span>${fromHTML(entry, store.home)}</div>
      ${cells}
    </div>`;
}

/**
 * 废纸篓条目的「原目录」：跟着名字后面一条小字。只对带 `trashFrom` 字段的条目生效，
 * 别的目录的条目原样不画。拿不到原路径（本来就是放进废纸篓的）写「原位置未知」，这一条也不给还原。
 */
export function fromHTML(entry: Entry, home: string): string {
  if (entry.trashFrom === undefined) return '';
  if (!entry.trashFrom) return `<span class="from bad">${t('原位置未知')}</span>`;
  return `<span class="from">→ ${esc(pretty(parentOf(entry.trashFrom), home))}</span>`;
}

/** 行的身份：目录页用文件名，搜索态用完整路径——同名文件可能来自不同目录。 */
export function rowKey(view: PageView, entry: Entry): string {
  return view.search ? entry.path : entry.name;
}

/** 就地展开出来的那一行的身份：列表里记名字（子行记父路径 + 名字），搜索态记路径。 */
export function nestKey(view: PageView, nested: NestRec): string {
  return view.search ? nested.entry.path : nested.key;
}

/**
 * 操作收尾时把搜索结果里已经搬走或删掉的旧路径摘掉（目录整个没了，它下面的命中一并算没）。
 * 结果整份重建：`visibleEntries` 直接返回这份数组，原地 splice 会让行下标与缓存错位。
 * 选中集与锚点同口径重映射；返回是否真的动过。
 */
export function dropSearchPaths(view: PageView, sources: string[]): boolean {
  const state = view.search;
  if (!state || !sources.length) return false;
  const gone = (path: string) => sources.some((src) => samePath(path, src) || isWithin(path, src));
  const kept = state.results.filter((entry) => !gone(entry.path));
  if (kept.length === state.results.length) return false;
  state.results = kept;
  for (const key of [...view.sel]) if (gone(key)) view.sel.delete(key);
  if (view.anchor !== undefined && gone(view.anchor)) view.anchor = undefined;
  return true;
}

/**
 * 列表视图 ← 收起一层。选中项是展开的父项就收它自己；是就地展开出来的子行就收它所属的父项。
 * 没有可收的一层就返回 undefined（← 不动作）。先收 target 这一支，再选回父行：
 * 顶层条目的身份是名字，更深处是完整路径。`isSubRow` 由调用方按 recs 判断。
 */
export function collapseOnLeft(
  expanded: Set<string> | undefined,
  selKey: string,
  parentPath: string,
  isSubRow: boolean,
  root: string,
): { expanded?: Set<string>; sel: string } | undefined {
  if (!expanded?.size) return undefined;
  const target = isSubRow ? parentPath : joinPath(parentPath, selKey);
  if (!expanded.has(target)) return undefined;
  const next = new Set(expanded);
  for (const path of [...next]) if (path === target || path.startsWith(`${target}/`)) next.delete(path);
  // 父行是顶层（它自己的上级就是这一页的根）时身份是名字，更深处是完整路径。
  const sel = isSubRow ? (parentOf(parentPath) === root ? baseName(parentPath) : parentPath) : selKey;
  return { expanded: next.size ? next : undefined, sel };
}

/** 搜索结果的表头：第二列是位置，其余跟着设置里的列项走（种类那一格让给位置）。 */
export function searchHeadHTML(): string {
  const cells = listedColumns(true).map((id) => `<div class="c-${id}">${t(LIST_COLUMN_LABEL[id])}</div>`);
  return `<div>${t('名称')}</div><div>${t('位置')}</div>${cells.join('')}`;
}

/** 命中片段高亮；只认名字里第一处命中。 */
function highlight(name: string, query: string): string {
  const needle = query.trim().toLowerCase();
  const at = needle ? name.toLowerCase().indexOf(needle) : -1;
  if (at < 0) return esc(name);
  return `${esc(name.slice(0, at))}<mark>${esc(name.slice(at, at + needle.length))}</mark>${esc(name.slice(at + needle.length))}`;
}

/** 结果项相对搜索根的父目录；不在根下时给绝对路径。 */
function locationOf(entry: Entry, root: string): string {
  const prefix = root.endsWith('/') ? root : `${root}/`;
  const relative = entry.path.startsWith(prefix) ? entry.path.slice(prefix.length) : entry.path;
  const at = relative.lastIndexOf('/');
  return at < 0 ? '' : relative.slice(0, at);
}

export function searchRowHTML(
  entry: Entry,
  index: number,
  selected: boolean,
  query: string,
  root: string,
  cut = false,
  busy: string | null = null,
): string {
  const zebra = index % 2 === 1;
  return `<div class="row searchrow${zebra ? ' zebra' : ''}${selected ? ' sel' : ''}${cut ? ' cut' : ''}${busy ? ' busy' : ''}" style="top:calc(var(--row-h) * ${
    index
  })" data-name="${esc(entry.path)}" data-kind="${entry.kind}"${dropAttrs(entry)} title="${esc(titleOf(entry))}">
      <div class="c-name">${busy ? SPIN : (appIconHTML(entry, 32) ?? fileIcon(entry))}<span class="nm">${highlight(entry.name, query)}</span></div>
      <div class="c-loc">${esc(locationOf(entry, root))}</div>
      ${listedColumns(true).map((id) => columnCell(id, entry, busy)).join('')}
    </div>`;
}

export function searchEmptyHTML(view: PageView): string {
  const state = view.search!;
  if (state.error) return `<div class="empty">${esc(state.error.message)}</div>`;
  if (state.running) return `<div class="empty">${t('正在搜索…')}</div>`;
  const hint = state.skippedCount
    ? `<div class="hint">${t('已跳过 {n} 个目录，其中可能有匹配', { n: state.skippedCount })}</div>
       <button class="pbtn primary" data-search-reveal="1">${t('包含这 {n} 个目录重新搜索', { n: state.skippedCount })}</button>`
    : `<div class="hint">${t('换一个词试试')}</div>`;
  return `<div class="empty">
      <div class="big">${t('没有匹配「{query}」的项目', { query: esc(state.query) })}</div>
      ${hint}
    </div>`;
}

export function tileHTML(entry: Entry, selected: boolean, cut = false, busy: string | null = null): string {
  return `<div class="tile${selected ? ' sel' : ''}${cut ? ' cut' : ''}${busy ? ' busy' : ''}${freshCls(entry)}" data-name="${esc(entry.name)}" data-kind="${entry.kind}"${dropAttrs(entry)} title="${esc(titleOf(entry))}">
      ${busy ? SPIN : (appIconHTML(entry, 96) ?? fileIcon(entry))}<span class="tname">${esc(entry.name)}</span>${fromHTML(entry, store.home)}${busy ? `<span class="tbusy">${esc(busy)}</span>` : ''}
    </div>`;
}

export function headHTML(page: Page): string {
  const arrow = (key: SortKey) => (page.sort.key === key ? `<span class="arrow">${page.sort.dir > 0 ? '▲' : '▼'}</span>` : '');
  const cls = (key: SortKey) => (page.sort.key === key ? 'sorted' : '');
  const label = (id: ListColumn) => t(LIST_COLUMN_LABEL[id]);
  // 列宽手柄贴在单元格右缘，拖的是右边那一列；名称列吃剩余宽度，所以自己没有宽度。
  const seam = (next: ListColumn) =>
    `<i class="cseam" data-cseam="${next}" title="${t('拖动调整「{label}」宽度', { label: label(next) })}"></i>`;
  const cols = listedColumns();
  const cells = [
    `<div class="${cls('name')}" data-sort="name">${t('名称')}${arrow('name')}${cols.length ? seam(cols[0]) : ''}</div>`,
  ];
  cols.forEach((id, at) => {
    const next = cols[at + 1];
    cells.push(
      `<div class="c-${id}${cls(id) ? ' sorted' : ''}" data-sort="${id}">${label(id)}${arrow(id)}${next ? seam(next) : ''}</div>`,
    );
  });
  return cells.join('');
}

/**
 * 废纸篓拿不到「完全磁盘访问权限」时的空态：macOS 不向普通应用开放 ~/.Trash 的内容，
 * readdir 是 EPERM；比一行系统原文多一条去授权和重试的路。
 */
function trashPermissionHTML(): string {
  return `<div class="emptywrap">
      <span class="bigico">${I.trash}</span>
      <p class="t">${t('需要「完全磁盘访问权限」')}</p>
      <p class="sub">${t('macOS 不向普通应用开放废纸篓内容。到「系统设置 › 隐私与安全性 › 完全磁盘访问权限」里把 Bay 加进去并打开，再回来点「重试」。')}</p>
      <div class="acts">
        <button class="pbtn" data-trash-retry="1">${t('重试')}</button>
        <button class="pbtn primary" data-open-fda="1">${t('打开系统设置')}</button>
      </div>
      <span class="sc">${t('还打不开就重启 Bay 再试')}</span>
    </div>`;
}

/**
 * 空状态：读取出错、过滤没命中都是一行字；目录真的空了给一块居中的空态，
 * 里面那个入口就是 ⌘⇧N（空目录在文件管理器里出现得太频繁，值得给一屏）。
 * 废纸篓的 PermissionDenied 是 TCC（完全磁盘访问权限）而不是文件权限，换成授权卡。
 */
export function emptyHTML(view: PageView, tiles = false, trashPath?: string, pagePath = ''): string {
  if (view.loading) return `<div class="empty">${t('正在读取…')}</div>`;
  if (view.error) {
    const path = view.error.path;
    if (trashPath && path && view.error.code === 'permissionDenied' && samePath(path, trashPath)) {
      return trashPermissionHTML();
    }
    return `<div class="empty">${esc(view.error.message)}</div>`;
  }
  const query = view.query.trim();
  // 过滤没命中不代表目录里没有：给一条通往递归搜索的入口（也是搜索的唯一可见入口）。
  if (query) {
    return `<div class="emptywrap">
      <p>${t('没有匹配「{query}」的项目', { query: esc(query) })}</p>
      <button class="pbtn primary" data-search-start="1">${t('在子目录中搜索')}</button>
      <span class="sc">⌘↵</span>
    </div>`;
  }
  // 废纸篓空了是「没事可干」，不给新建入口——往废纸篓里新建文件没有意义。
  if (trashPath && pagePath && samePath(trashPath, pagePath)) {
    return `<div class="emptywrap"><span class="bigico">${I.trash}</span><p>${t('废纸篓是空的')}</p><span class="sc">${t('⌘⌫ 删除的东西会进这里')}</span></div>`;
  }
  if (tiles) return `<div class="empty">${t('文件夹为空')}</div>`;
  return `<div class="emptywrap">
      <span class="bigico">${I.folder}</span>
      <p>${t('这个文件夹是空的')}</p>
      <div class="acts">
        <button class="pbtn primary" data-empty-new="folder">${t('新建文件夹')}</button>
        <button class="pbtn" data-empty-new="file">${t('新建文件')}</button>
      </div>
      <span class="sc">⌘⇧N　⌘N</span>
    </div>`;
}
