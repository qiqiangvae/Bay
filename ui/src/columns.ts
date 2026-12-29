import { appIconHTML } from './appicons';
import { fileIcon } from './fileicons';
import { baseName, esc, isWithin, joinPath, samePath } from './format';
import { t } from './i18n';
import { dropAttrs, emptyHTML, isDirEntry, sortEntries, visibleEntries } from './list';
import { columnListing, ensureColumnListing, store } from './state';
import type { Entry, Page, PageView } from './types';

/**
 * 分栏视图：一个面板里横排几栏，左到右就是路径的层级，最右一栏是当前目录。
 *
 * 栏链不另存状态——由页面自己的 path 与 hist 推出来（见 `columnDirs`）：
 * 单击 / 双击 / 后退 / 前进 / 点面包屑走的还是那一套 `navigate`，栏链跟着路径自己长自己收。
 * 当前栏就是页面的目录列表（过滤、选中、拖放、右键都走原来那套），选中目录时右边再捎一栏它的内容；
 * 当前栏以外的栏都是只读快照，点一下 = 跳到那条分支，这样「选中」这件事永远只属于当前栏。
 */

export type ColumnPaint = {
  /** 剪切中的路径：和列表行一样淡一档。 */
  cut: Set<string>;
  /** 正在被写的那一条（压缩中 / 解压中）→ 行首换转圈。 */
  busy: (path: string) => string | null;
  /** 废纸篓：当前栏列不出来时换成授权卡。 */
  trashPath?: string;
};

/**
 * 栏链：祖先链（最上层已知祖先 → 当前目录）后面可能再挂一栏。
 * 起点取 hist 里第一个还是当前路径祖先的那一项——从侧栏点进 ~/Projects 再往下钻，
 * 栏链就从 ~/Projects 开始；直接打开一个深目录时只有一栏。
 */
export function columnDirs(page: Page, view: PageView): string[] {
  const dirs = ancestorDirs(page);
  const preview = previewColumn(page, view);
  return preview ? [...dirs, preview] : dirs;
}

/** 祖先链：从路径的最上层已知祖先一路到当前目录。 */
function ancestorDirs(page: Page): string[] {
  const start = page.hist.slice(0, page.idx + 1).find((dir) => samePath(dir, page.path) || isWithin(page.path, dir));
  if (!start || samePath(start, page.path)) return [page.path];
  const dirs = [start];
  let acc = start;
  for (const segment of page.path.slice(start.length).split('/').filter(Boolean)) {
    acc = joinPath(acc, segment);
    dirs.push(acc);
  }
  return dirs;
}

/**
 * 当前栏里选中一个目录时，在它右侧捎带画出它的内容（选中的那个目录仍然选中）。
 * 这一栏只是「往下看一眼」：单击 / 双击里面的项才真的进去，选中态与路径都不因它而动。
 */
export function previewColumn(page: Page, view: PageView): string | null {
  if (view.search || view.sel.size !== 1) return null;
  const [name] = [...view.sel];
  const entry = view.entries.find((item) => item.name === name);
  if (!entry || !isDirEntry(entry) || samePath(entry.path, page.path)) return null;
  return entry.path;
}

/** 祖先栏里这一项：点它要跳到哪个目录。目录进它自己，文件就进它所在的那一栏。 */
export function branchDir(colDir: string, entry: Entry): string {
  const isDir = entry.kind === 'dir' || (entry.kind === 'symlink' && Boolean(entry.targetIsDir));
  return isDir ? entry.path : colDir;
}

/** 某一栏（缓存里的目录）里叫这个名字的条目：分栏里点左栏的项要拿它判断目录还是文件。 */
export function columnEntry(dir: string, name: string): Entry | undefined {
  return columnListing(dir)?.entries.find((entry) => entry.name === name);
}

/**
 * 这一行算不算这块面板自己的行。行上带 `data-col-dir` 的是「这个条目在哪个目录里」：
 * 分栏里它可能是祖先栏的快照（点它是换栏，不是操作这一项）；列表里它就只可能是就地展开的子行，
 * 而那还是这块面板的行，该按普通行一样选中、打开、改名、拖走、右键。
 */
export function ownRow(page: Page, row: { dataset: { colDir?: string } }): boolean {
  const colDir = row.dataset.colDir;
  return !colDir || page.mode !== 'columns' || samePath(colDir, page.path);
}

function colRow(entry: Entry, colDir: string, flags: { zebra?: boolean; link?: boolean; selected?: boolean; cut?: boolean; busy?: string | null }): string {
  // 交替底色与列表视图同一口径：按栏内真实索引，第二行起每隔一行浅底。
  const cls = `row${flags.zebra ? ' zebra' : ''}${flags.link ? ' link' : ''}${flags.selected ? ' sel' : ''}${flags.cut ? ' cut' : ''}${flags.busy ? ' busy' : ''}`;
  const icon = flags.busy ? '<i class="spin" aria-hidden="true"></i>' : (appIconHTML(entry, 32) ?? fileIcon(entry));
  return `<div class="${cls}" data-name="${esc(entry.name)}" data-kind="${entry.kind}" data-col-dir="${esc(colDir)}"${dropAttrs(entry)} title="${esc(entry.name)}">
      <div class="c-name">${icon}<span class="nm">${esc(entry.name)}</span></div>
    </div>`;
}

/** 当前栏：页面的目录列表，过滤 / 选中都照旧。 */
function currentRows(page: Page, view: PageView, paint: ColumnPaint): string {
  const entries = visibleEntries(page, view);
  if (!entries.length) return emptyHTML(view, false, paint.trashPath, page.path);
  return entries
    .map((entry, index) =>
      colRow(entry, page.path, {
        zebra: index % 2 === 1,
        selected: view.sel.has(entry.name),
        cut: paint.cut.has(entry.path),
        busy: paint.busy(entry.path),
      }),
    )
    .join('');
}

/** 左边的栏：缓存里的目录内容，不跟着当前栏的过滤词走，引出下一栏的那一项做记号。 */
function ancestorRows(dir: string, page: Page, paint: ColumnPaint, next: string): string {
  const listing = columnListing(dir);
  const empty = (html: string) => `<div class="cempty">${html}</div>`;
  if (!listing || (listing.loading && !listing.entries.length)) return empty(t('正在读取…'));
  if (listing.error) return empty(esc(listing.error.message));
  if (!listing.entries.length) return empty(t('空文件夹'));
  return sortEntries(listing.entries.slice(), page.sort, store.foldersOnTop)
    .map((entry, index) =>
      colRow(entry, dir, { zebra: index % 2 === 1, link: entry.name === next, cut: paint.cut.has(entry.path) }),
    )
    .join('');
}

/** 一整块栏链。当前栏的 DOM 与列表视图不同（只有名称一格），重画走 `paintColumns`。 */
export function columnsHTML(page: Page, view: PageView, paint: ColumnPaint): string {
  const dirs = columnDirs(page, view);
  return dirs
    .map((dir, at) => {
      const current = samePath(dir, page.path);
      // 下一栏是谁：当前栏选中一个目录时，下一栏就是它；祖先栏则按路径依次往下。
      const next = dirs[at + 1] ? baseName(dirs[at + 1]) : '';
      const body = current ? currentRows(page, view, paint) : ancestorRows(dir, page, paint, next);
      // 整栏都是落点：拖到某一栏的空白处 = 放进那一级目录（属性与行的 dropAttrs 同一套）。
      return `<div class="col${current ? ' cur' : ''}" data-dir="${esc(dir)}" data-drop data-drop-dir="${esc(dir)}">
      <div class="colhead">${esc(baseName(dir))}</div>
      <div class="colrows">${body}</div>
    </div>`;
    })
    .join('');
}

/** 栏链要用的其它目录都先挂上请求；当前目录由页面自己的 loadPage 管。 */
export function ensureColumns(page: Page, view: PageView): void {
  for (const dir of columnDirs(page, view)) {
    if (!samePath(dir, page.path)) ensureColumnListing(dir);
  }
}
