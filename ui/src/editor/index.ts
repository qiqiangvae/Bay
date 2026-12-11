import { Compartment, EditorState, Prec, type Extension, type TransactionSpec } from '@codemirror/state';
import {
  EditorView,
  ViewPlugin,
  crosshairCursor,
  drawSelection,
  highlightActiveLineGutter,
  highlightTrailingWhitespace,
  keymap,
  lineNumbers,
  placeholder,
  rectangularSelection,
  scrollPastEnd,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import {
  HighlightStyle,
  StreamLanguage,
  bracketMatching,
  foldGutter,
  foldKeymap,
  foldService,
  indentOnInput,
  syntaxHighlighting,
  type Language,
} from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { deleteMarkupBackward, insertNewlineContinueMarkup, markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { indentationMarkers } from '@replit/codemirror-indentation-markers';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { properties as propertiesMode } from '@codemirror/legacy-modes/mode/properties';
import { toml as tomlMode } from '@codemirror/legacy-modes/mode/toml';
import { javascript, typescript } from '@codemirror/legacy-modes/mode/javascript';
import { python } from '@codemirror/legacy-modes/mode/python';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { css as cssMode, sCSS as scssMode, less as lessMode } from '@codemirror/legacy-modes/mode/css';
import { c as cMode, cpp as cppMode, csharp as csharpMode, java as javaMode, kotlin as kotlinMode } from '@codemirror/legacy-modes/mode/clike';
import { html as htmlMode, xml as xmlMode } from '@codemirror/legacy-modes/mode/xml';
import { rust as rustMode } from '@codemirror/legacy-modes/mode/rust';
import { go as goMode } from '@codemirror/legacy-modes/mode/go';
import { ruby as rubyMode } from '@codemirror/legacy-modes/mode/ruby';
import { lua as luaMode } from '@codemirror/legacy-modes/mode/lua';
import { sql as sqlMode } from '@codemirror/legacy-modes/mode/sql';
import { diff as diffMode } from '@codemirror/legacy-modes/mode/diff';
import { swift as swiftMode } from '@codemirror/legacy-modes/mode/swift';
import { tags } from '@lezer/highlight';
import { defaultKeymap, history, historyKeymap, indentWithTab, selectAll } from '@codemirror/commands';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { findBar, findHooks, openFind } from '../edsearch';
import { cursorText, flushFailures, zoomFont, type FlushFailure, type SaveOutcome } from '../edpolicy';
import { baseName, esc, fmtDate, pretty, relativeTo } from '../format';
import { t } from '../i18n';
import { I } from '../icons';
import { ipc } from '../ipc';
import { imageZoomExtension, markdownDecorations, pointerLineField } from './md/mddeco';
import { cjkEmphasis } from './md/mdcjk';
import { copyText } from './md/mdcopy';
import { holdExtension, holdField, isHeld } from '../edhold';
import { cjkDoubleClick, lineEnd, lineStart, selectToLineEnd, selectToLineStart } from '../edgesture';
import { frontMatterField } from './md/mdfront';
import { continueFence, headingLevelOf, insertImage, insertLink, insertTable, setHeading, toggleInline } from './md/mdedit';
import { forgetImages, isImageFile } from './md/mdimg';
import { anchorLine, parseLinkTarget } from './md/mdlink';
import { bytesToBase64, imageRef, markdownDest, pastedImage, type PastedImage } from './md/mdpaste';
import { showMenu, type MenuEntry } from '../menus';
import { formatMarkdown } from './md/mdformat';
import { formatJsonText } from '../jsonformat';
import { charCount, outlineOf, type OutlineItem } from './md/mdoutline';
import { insertRowBelow, tableField } from './md/mdtables';
import { lazyListContinuationCommand, listContinuationCommand, listRenumberExtension } from './md/lists';
import { fenceLanguageComplete, fenceLanguageTrigger } from './md/complete';
import { slashComplete, slashTrigger } from './md/slash';
import { fileLinkComplete, fileLinkTrigger } from './md/file-links';
import { selectionBubble } from './md/bubble';
import { mathExtension } from './md/math';
import { mermaidExtension } from './md/mermaid';
import { extrasExtension } from './md/extras';
import { richPasteExtension } from './md/paste';
import { stableClickSelection } from './md/stable-click';
import { htmlBlockExtension } from './md/html-blocks';
import { focusModeExtension, typewriterExtension } from './md/typing-modes';
import { paneChromeHTML, paneGripHTML } from '../panehead';
import { store, toFsError, ws } from '../state';
import { defaultEditorMode as modeFor, HIGHLIGHT_LABEL, highlightKind, isFormattable, isJsonName, isMarkdownName, type HighlightKind } from '../textfile';
import type { EditorMode, Page, ScratchType, TextFile } from '../types';
import {
  flushScratch,
  loadScratch,
  saveScratch,
  scratchLabel,
  scratchMarkdown,
  scratchPending,
  scratchTooLarge,
  scratchVirtualPath,
} from '../scratch';
import { destOf } from './md/markdown';
import { pageById, shellPageName } from '../workspace';

/**
 * 编辑页：一个文本文件在自己的面板里改。
 *
 * 三种形态跑在同一个 CodeMirror 视图上，差别只有三处——能不能改、要不要把 markdown 标记藏起来、
 * 要不要行号。换形态走 `Compartment.reconfigure`，撤销栈与光标不丢；换文件才重建 EditorState。
 * 存盘是显式的：面板头的保存键与 `⌘S`（只在编辑面板里让位给保存）；换形态、切标签、关面板各补存一次，免得关掉就丢字。
 */

/* ============================== 文档状态 ============================== */

type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** 读不进来的文件：不装编辑器，只给一张说明卡。 */
type EditorBlock = { kind: 'notText' | 'tooLarge' | 'missing'; message: string };

type EditorDoc = {
  path: string;
  state: EditorState;
  view: EditorView | null;
  mode: EditorMode;
  eol: 'lf' | 'crlf';
  bom: boolean;
  mtime: number;
  /** 上一次落盘的正文；与当前正文相同就不再写盘。 */
  saved: string;
  save: SaveState;
  /** 空串 = 停在外部改动上（冲突），非空 = 其它写盘错误。 */
  error?: string;
  /** 磁盘上的这一份在打开之后被外部改过（事件到达后按正文核对过，见 `editorFileChanged`）。 */
  ext: boolean;
  block?: EditorBlock;
  loading: boolean;
  /** 重建面板 DOM 前这块编辑器有没有焦点，回来时按它还原。 */
  wasFocused: boolean;
  /** 盘上有一份没落盘的草稿（上次崩溃 / 强退留下的）：等用户决定恢复还是丢弃。 */
  draft?: { text: string; atMs: number };
  /** 这块面板临时调过的字号；没有就跟设置页那档走。三态共用同一个值。 */
  fs?: number;
  /** 便签：正文与类型来自数据目录的 scratch store，不读盘、不写盘、不监听外部改动。 */
  scratch?: boolean;
  /** 便签的类型；`path` 是它的虚拟文件名（`便签.md`），只用来判语言与扩展名。 */
  type?: ScratchType;
  /** 便签：正文超过 store 的上限，这张纸不会自动保存（状态区与横幅都这么说）。 */
  tooLarge?: boolean;
};

const docs = new Map<string, EditorDoc>();
const modeOf = new Compartment();
const wrapOf = new Compartment();
/** 草稿写盘防抖：打字时不要每次都落盘。 */
const draftTimers = new Map<string, number>();
/** 大纲栏是运行期的面板态，不写布局文件；重开面板回到收起。 */
const outlineOpen = new Set<string>();
/** 大纲重算防抖：打字时 300ms 内只算最后一次。 */
const outlineTimers = new Map<string, number>();
/** 当前节高亮跟着光标 / 滚动走：滚动事件不必每一帧都算。 */
const outlineActiveTimers = new Map<string, number>();

/** 打开这个文件时该落在哪一态：Markdown 用设置页的默认值，其余文本固定编辑。 */
export function defaultEditorMode(path: string): EditorMode {
  return modeFor(path, store.editorMode);
}

/** 面板渲染需要的那点状态（有没有在读、读没读进来、现在什么形态）。 */
export type EditorViewState = {
  path: string;
  mode: EditorMode;
  loading: boolean;
  block?: EditorBlock;
  save: SaveState;
  error?: string;
  /** 正文与上次落盘不同。工具区的保存键只在这个状态下可用。 */
  dirty: boolean;
  /** 有没有待决定的草稿。 */
  draft: boolean;
};

/** 正文与上次落盘不同 = 有没存的内容；还在读、读不进来的都不算。 */
function dirtyOf(doc: EditorDoc): boolean {
  return !doc.loading && !doc.block && doc.state.doc.toString() !== doc.saved;
}

function viewStateOf(doc: EditorDoc): EditorViewState {
  return {
    path: doc.path,
    mode: doc.mode,
    loading: doc.loading,
    block: doc.block,
    save: doc.save,
    error: doc.error,
    dirty: dirtyOf(doc),
    draft: !!doc.draft,
  };
}

export function editorViewState(page: Page): EditorViewState | undefined {
  const doc = docs.get(page.id);
  return doc ? viewStateOf(doc) : undefined;
}


/* ============================== 面板骨架 ============================== */

function crumbHTML(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const tail = parts.pop() ?? path;
  const dir = pretty(`/${parts.join('/')}`, store.home);
  return `<span class="crumb">${esc(dir === '/' ? '/' : dir)}</span><span class="sep">›</span><span class="crumb cur">${esc(tail)}</span>`;
}

/** 面板头右端只剩撑满 / 关闭 / ⋯：保存、三态、大纲、演示都在窗口工具栏上（见 actions.ts 的编辑组）。 */
function toolsInner(pageId: string): string {
  return `${paneChromeHTML(pageId)}<button class="pb-btn" data-pact="more" title="${t('面板菜单')}">${I.more}</button>`;
}

/** 便签的面板头没有路径：身份是「便签」，紧跟一枚类型按钮（点开换类型）。 */
function scratchCrumbHTML(page: Page): string {
  return `<span class="ed-scratch">${t('便签')}</span><button class="ed-type" data-pact="scratch-type" title="${esc(t('换便签类型'))}" aria-haspopup="menu">${esc(scratchLabel(page.scratchType ?? 'md'))}${I.chevD}</button>`;
}

/** 面板骨架。内容由 paintEditor 往 `.ed-host` 里挂 CodeMirror。 */
export function editorPaneHTML(page: Page): string {
  const focused = ws().focused === page.id ? ' focused' : '';
  const scratch = page.kind === 'scratch';
  return `<section class="pane editor${scratch ? ' scratch' : ''}${focused}" data-pane="${page.id}">
      <div class="pathbar ed-bar">
        <div class="crumbs">${scratch ? scratchCrumbHTML(page) : crumbHTML(page.path)}</div>
        ${paneGripHTML()}
        <span class="ed-tools">${toolsInner(page.id)}</span>
      </div>
      <div class="ed-banner" hidden></div>
      <div class="ed-main${outlineOpen.has(page.id) ? ' ol-open' : ''}">
        <div class="ed-host mono" data-edhost="${page.id}"></div>
        <nav class="ed-outline" aria-label="${t('大纲')}"${outlineOpen.has(page.id) ? '' : ' hidden'}></nav>
      </div>
      <button class="ed-keys" data-pact="ed-keys" title="${t('编辑页快捷键')}" aria-label="${t('编辑页快捷键')}">?</button>
    </section>`;
}

/* ============================== 挂载与绘制 ============================== */

function hostOf(pageId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-edhost="${pageId}"]`);
}

/** 面板 DOM 要整体重建之前调用：把视图从旧宿主上摘下来，免得跟旧 DOM 一起丢掉。 */
export function detachEditorViews(): void {
  const active = document.activeElement as HTMLElement | null;
  for (const doc of docs.values()) {
    if (!doc.view) continue;
    doc.state = doc.view.state;
    doc.wasFocused = !!active && doc.view.dom.contains(active);
    doc.view.dom.remove();
  }
}

/** renderPanes 之后把视图挂回新宿主（还是同一个 DOM 节点，滚动与撤销栈都在）。 */
export function paintEditor(pageId: string): void {
  const page = pageById(ws(), pageId);
  const host = hostOf(pageId);
  if (!page || !host) return;
  const doc = docs.get(pageId);
  if (!doc) {
    if (page.kind === 'scratch') void loadScratchDoc(pageId);
    else void loadEditor(pageId, page.path);
    return;
  }
  if (doc.loading || doc.block) {
    // 便签没有文件可读：别闪一句「正在读 便签.md…」，空着这一帧就行。
    host.innerHTML = doc.loading && doc.scratch ? '' : blockHTML(doc);
    paintBanner(pageId);
    return;
  }
  // 宿主里可能有「正在读…」那段占位，挂视图前先清干净。
  if (!doc.view) {
    host.replaceChildren();
    doc.view = new EditorView({ state: doc.state, parent: host });
    // 预览态没有光标，当前节只能跟着滚动算；实时 / 编辑态滚不滚都以光标为准，这里不设条件。
    doc.view.scrollDOM.addEventListener('scroll', () => scheduleOutlineActive(pageId), { passive: true });
  } else {
    if (doc.view.state !== doc.state) doc.view.setState(doc.state);
    host.replaceChildren(doc.view.dom);
  }
  host.classList.toggle('mono', doc.mode === 'edit');
  host.classList.toggle('readonly', doc.mode === 'preview');
  // 面板字号写成局部变量：三态都读 --ed-fs（编辑态的等宽字号是它的 -1px），
  // 所以编辑 / 预览 / 实时一起加减，不用各写一套。
  if (doc.fs) host.style.setProperty('--ed-fs', `${doc.fs}px`);
  else host.style.removeProperty('--ed-fs');
  paintBanner(pageId);
  if (outlineOpen.has(pageId)) paintOutline(pageId);
  if (doc.wasFocused) {
    doc.wasFocused = false;
    doc.view.focus();
  }
}

/** 大纲：把当前正文的标题列进右侧浮着的那条窄卡，点一下把光标挪到那一行。 */
function outlineLine(doc: EditorDoc): number {
  const view = doc.view;
  if (!view) return 1;
  const state = view.state;
  // 预览态没有光标：按视口最上面那一行算「现在读到哪一节」。
  if (state.readOnly) {
    const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop + 1);
    return state.doc.lineAt(block.from).number;
  }
  return state.doc.lineAt(state.selection.main.head).number;
}

/**
 * 大纲里折起来的父标题。只存下标：重新解析之后下标可能移位，paintOutline 会按行号重新对一遍，
 * 文件没了这条父标题就把整份的折叠状态清掉。
 */
const outlineFolded = new Map<string, Set<number>>();

function activeOutlineIndex(items: readonly { line: number }[], line: number): number {
  let active = -1;
  for (let index = 0; index < items.length; index += 1) {
    if (items[index].line + 1 > line) break;
    active = index;
  }
  return active;
}

/**
 * 缩进按 depth（折叠过的那层）算，一格 14px：跳级只折一层，第 6 层也缩得进窄栏。
 * 有子标题（下一项挂在它下面）才有折叠箭头；叶子留同宽的空位，标题文字才对得齐。
 */
function outlineItemHTML(items: readonly OutlineItem[], index: number, folded: ReadonlySet<number>): string {
  const item = items[index];
  const hasChild = items[index + 1]?.parent === index;
  const isFolded = folded.has(index);
  const caret = hasChild
    ? `<span class="ed-oc" data-pact="ed-outline-fold" data-index="${index}" data-folded="${isFolded}" title="${t(isFolded ? '展开这一节' : '折叠这一节')}">${I.chevD}</span>`
    : '<span class="ed-oc leaf"></span>';
  return `<button class="ed-oi" data-pact="ed-outline-line" data-line="${item.line + 1}" data-parent="${item.parent}" style="padding-left:${8 + item.depth * 14}px" title="${esc(item.text)}">${caret}<span class="ed-ot">${esc(item.text)}</span></button>`;
}

function paintOutline(pageId: string): void {
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
  const nav = pane?.querySelector<HTMLElement>('.ed-outline');
  const doc = docs.get(pageId);
  if (!nav) return;
  nav.hidden = !outlineOpen.has(pageId);
  // 窄面板（≤980）正文要给浮层让出内边距：状态挂在 .ed-main 上，收起后立刻收回。
  nav.parentElement?.classList.toggle('ol-open', !nav.hidden);
  if (!outlineOpen.has(pageId) || !doc || doc.loading || doc.block) return;
  const items = outlineOf(doc.state.doc.toString());
  if (!items.length) {
    outlineFolded.delete(pageId);
    nav.innerHTML = `<div class="ed-ol-empty">${t('这份文件里没有标题')}</div>`;
    return;
  }
  const folded = refoldOutline(pageId, items);
  const active = activeOutlineIndex(items, outlineLine(doc));
  nav.dataset.active = String(active);
  nav.innerHTML = items.map((_, index) => outlineItemHTML(items, index, folded)).join('');
  applyOutlineFold(nav, items);
}

/** 下标可能已经移位：折过的父标题按行号认回来；认不全（正文大改）就整份清空，别留下折错的枝。 */
function refoldOutline(pageId: string, items: readonly OutlineItem[]): Set<number> {
  const old = outlineFolded.get(pageId);
  if (!old?.size) return new Set();
  const byLine = new Map(items.map((item, index) => [item.line, index]));
  const next = new Set<number>();
  for (const line of old) {
    const index = byLine.get(line);
    if (index !== undefined) next.add(index);
  }
  if (next.size !== old.size) next.clear();
  outlineFolded.set(pageId, next);
  return next;
}

/**
 * 把折叠状态画到大纲上：折起来的父标题那一支整条隐掉，其余不动。
 * 只改 class、不重画：折叠不该重跑一遍标题解析，也不该动高亮。
 */
function applyOutlineFold(nav: HTMLElement, items: readonly OutlineItem[]): void {
  const pageId = nav.closest<HTMLElement>('.pane')?.dataset.pane;
  if (!pageId) return;
  const buttons = [...nav.querySelectorAll<HTMLElement>('.ed-oi')];
  if (buttons.length !== items.length) return;
  const folded = outlineFolded.get(pageId) ?? new Set<number>();
  const hidden = new Set<number>();
  items.forEach((item, index) => {
    if (item.parent >= 0 && (hidden.has(item.parent) || folded.has(item.parent))) hidden.add(index);
  });
  buttons.forEach((button, index) => {
    const foldedHere = folded.has(index);
    const leaves = items.filter((item) => item.parent === index).length;
    button.hidden = hidden.has(index);
    button.classList.toggle('folded', foldedHere);
    button.dataset.foldedCount = String(leaves);
    const caret = button.querySelector<HTMLElement>('.ed-oc');
    if (!caret?.dataset.folded) return;
    caret.dataset.folded = String(foldedHere);
    caret.title = foldedHere ? t('展开这一节') : t('折叠这一节');
  });
}

/**
 * 把「当前读到哪一节」画上去。光标所在的节本身被折在别的枝里时，先一路展开掉——
 * 不然当前节是隐形的，高亮与大纲的自动滚动都找不到落点。
 */
function markOutlineActive(nav: HTMLElement, items: readonly OutlineItem[], active: number, scroll: boolean): void {
  if (active >= 0) {
    const folded = outlineFolded.get(nav.closest<HTMLElement>('.pane')?.dataset.pane ?? '');
    const unfold: number[] = [];
    for (let at = items[active].parent; at >= 0; at = items[at].parent) {
      if (folded?.has(at)) unfold.push(at);
    }
    if (unfold.length) {
      for (const at of unfold) folded?.delete(at);
      applyOutlineFold(nav, items);
    }
  }
  const buttons = [...nav.querySelectorAll<HTMLElement>('.ed-oi')];
  buttons.forEach((button, index) => {
    const on = index === active;
    button.classList.toggle('on', on);
    if (on) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
  const current = buttons[active];
  if (!scroll || !current) return;
  const navRect = nav.getBoundingClientRect();
  const item = current.getBoundingClientRect();
  if (item.top < navRect.top) nav.scrollTop -= navRect.top - item.top + 4;
  else if (item.bottom > navRect.bottom) nav.scrollTop += item.bottom - navRect.bottom + 4;
}

/** 点折叠箭头：折 / 展开这一节；箭头不换行、不挪光标。 */
export function toggleOutlineFold(pageId: string, index: number): void {
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
  const nav = pane?.querySelector<HTMLElement>('.ed-outline');
  const doc = docs.get(pageId);
  if (!nav || !doc || doc.loading || doc.block) return;
  const items = outlineOf(doc.state.doc.toString());
  if (index < 0 || index >= items.length) return;
  // 叶子没有可折的东西，箭头本来也不画。
  if (items[index + 1]?.parent !== index) return;
  const folded = new Set(outlineFolded.get(pageId) ?? []);
  if (folded.has(index)) folded.delete(index);
  else folded.add(index);
  outlineFolded.set(pageId, folded);
  applyOutlineFold(nav, items);
  // 折起来的那一支里正好有当前节：折完把它展开回来（markOutlineActive 会先解折）。
  markOutlineActive(nav, items, activeOutlineIndex(items, outlineLine(doc)), false);
}

/**
 * 光标 / 滚动挪了：只换高亮，不重解析标题。
 * 当前项跑出大纲可视区才滚它——只滚大纲这条窄卡，不动正文。
 */
function syncOutlineActive(pageId: string): void {
  if (!outlineOpen.has(pageId)) return;
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
  const nav = pane?.querySelector<HTMLElement>('.ed-outline');
  const doc = docs.get(pageId);
  if (!nav || !doc || doc.loading || doc.block) return;
  const buttons = [...nav.querySelectorAll<HTMLElement>('.ed-oi')];
  if (!buttons.length) return;
  const line = outlineLine(doc);
  let active = -1;
  buttons.forEach((button, index) => {
    if (Number(button.dataset.line) <= line) active = index;
  });
  const changed = nav.dataset.active !== String(active);
  nav.dataset.active = String(active);
  // 只有一个选项、解析器与 DOM 同序：按钮下标就是 items 下标。
  const items: OutlineItem[] = buttons.map((button) => ({
    level: 0,
    text: button.title,
    line: Number(button.dataset.line) - 1,
    depth: 0,
    parent: Number(button.dataset.parent),
  }));
  markOutlineActive(nav, items, active, changed);
}

function scheduleOutlineActive(pageId: string): void {
  if (!outlineOpen.has(pageId)) return;
  // 只有只读态（预览）才靠滚动决定当前节；编辑 / 实时由光标决定，滚动不改变高亮。
  const doc = docs.get(pageId);
  if (!doc?.view?.state.readOnly) return;
  const running = outlineActiveTimers.get(pageId);
  if (running) window.clearTimeout(running);
  outlineActiveTimers.set(
    pageId,
    window.setTimeout(() => {
      outlineActiveTimers.delete(pageId);
      syncOutlineActive(pageId);
    }, 80),
  );
}

/** 打字时大纲跟着正文变，但不每敲一个字就重算一遍。 */
function scheduleOutline(pageId: string): void {
  if (!outlineOpen.has(pageId)) return;
  const running = outlineTimers.get(pageId);
  if (running) window.clearTimeout(running);
  outlineTimers.set(pageId, window.setTimeout(() => {
    outlineTimers.delete(pageId);
    paintOutline(pageId);
  }, 300));
}

/** 大纲栏的开关：运行期状态，不写布局文件。 */
export function toggleOutline(pageId: string): void {
  if (outlineOpen.has(pageId)) outlineOpen.delete(pageId);
  else outlineOpen.add(pageId);
  paintOutline(pageId);
  // 大纲键在窗口工具栏上，按下态跟着这一下变（面板头只剩撑满 / 关闭 / ⋯）。
  repaintStatus();
}

/** 大纲栏现在是展开的还是收起的：窗口工具栏按它画按下态。 */
export function editorOutlineOpen(pageId: string): boolean {
  return outlineOpen.has(pageId);
}

/** 便签开出来 (或切回来) 后把光标放进正文：下一个动作就是 ⌘V。 */
export function focusEditor(pageId: string): void {
  docs.get(pageId)?.view?.focus();
}

/** 点大纲里的一条：光标挪到那一行并滚出来。 */
export function jumpToOutline(pageId: string, line: number): void {
  const doc = docs.get(pageId);
  if (!doc?.view) return;
  const target = Math.min(Math.max(1, line), doc.state.doc.lines);
  const pos = doc.state.doc.line(target).from;
  doc.view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
  doc.view.focus();
}

/** 换文件 / 重新读盘：重建 EditorState（撤销栈从头开始，别把另一个文件的历史带过来）。 */
export async function loadEditor(pageId: string, path: string, force = false): Promise<void> {
  const existing = docs.get(pageId);
  if (existing && !force && existing.path === path && !existing.block) return;
  if (existing) {
    existing.view?.destroy();
    releaseWatch(existing.path);
    docs.delete(pageId);
  }
  const mode = pageById(ws(), pageId)?.editorMode ?? defaultEditorMode(path);
  const placeholder = EditorState.create({ doc: '', extensions: [] });
  const doc: EditorDoc = {
    path,
    state: placeholder,
    view: null,
    mode,
    eol: 'lf',
    bom: false,
    mtime: 0,
    saved: '',
    save: 'idle',
    ext: false,
    loading: true,
    wasFocused: false,
  };
  docs.set(pageId, doc);
  // 换文件就把上一个文件的图片缓存丢掉：data URL 很占内存，跟着页面走没有意义。
  forgetImages();
  paintEditor(pageId);
  repaintStatus();

  let file: TextFile;
  try {
    file = await ipc.readText(path);
  } catch (error) {
    const err = toFsError(error);
    doc.loading = false;
    doc.block =
      err.code === 'notText'
        ? { kind: 'notText', message: err.message }
        : err.code === 'tooLarge'
          ? { kind: 'tooLarge', message: err.message }
          : { kind: 'missing', message: err.message };
    paintEditor(pageId);
    repaintStatus();
    return;
  }
  // 上次崩溃 / 强退留下的草稿：盘上这份与草稿不同才提出来问，一样就顺手清掉。
  const draft = await ipc.draftRead(path).catch(() => null);
  if (docs.get(pageId) !== doc) return;
  if (draft && draft.text !== file.text) doc.draft = draft;
  else if (draft) void ipc.draftClear(path).catch(() => {});
  doc.saved = file.text;
  doc.eol = file.eol;
  doc.bom = file.bom;
  doc.mtime = file.mtimeMs;
  doc.loading = false;
  // 盯着这个文件本身：外部改动要在面板里说出来，而不是等到按保存时撞上冲突。
  retainWatch(doc.path);
  doc.state = EditorState.create({ doc: file.text, extensions: extensionsFor(doc, pageId) });
  paintEditor(pageId);
  repaintStatus();
}

/**
 * 便签：没有文件可读，正文与类型来自数据目录的 store。虚拟文件名（`便签.md`）只用来判语言与三态；
 * 不 watch、不落崩溃草稿——自动保存本身就是 store 的写入。
 */
export async function loadScratchDoc(pageId: string, force = false): Promise<void> {
  const page = pageById(ws(), pageId);
  if (!page || page.kind !== 'scratch') return;
  const type = page.scratchType ?? 'md';
  const path = scratchVirtualPath(type);
  const existing = docs.get(pageId);
  if (existing && !force && existing.scratch && existing.type === type && !existing.block) return;
  if (existing) {
    existing.view?.destroy();
    docs.delete(pageId);
  }
  const mode = scratchMarkdown(type) ? (page.editorMode ?? 'edit') : 'edit';
  const doc: EditorDoc = {
    path,
    state: EditorState.create({ doc: '', extensions: [] }),
    view: null,
    mode,
    eol: 'lf',
    bom: false,
    mtime: 0,
    saved: '',
    save: 'idle',
    ext: false,
    loading: true,
    wasFocused: false,
    scratch: true,
    type,
  };
  docs.set(pageId, doc);
  forgetImages();
  paintEditor(pageId);
  repaintStatus();
  const paper = await loadScratch();
  if (docs.get(pageId) !== doc) return;
  const text = paper.text;
  doc.saved = text;
  if (scratchTooLarge(text)) {
    doc.tooLarge = true;
    doc.save = 'failed';
    doc.error = t('正文超过便签上限，不会自动保存');
  }
  doc.loading = false;
  doc.state = EditorState.create({ doc: text, extensions: extensionsFor(doc, pageId) });
  paintEditor(pageId);
  repaintStatus();
  // 便签开出来就是给人立刻 ⌘V 的：正文还在读的时候焦点落不进来，读完补一次。
  if (ws().focused === pageId) doc.view?.focus();
}

/** 换类型：语言、装饰与键位都跟着扩展名走，重建 EditorState；正文、选区与滚动带过去。 */
export function setScratchType(pageId: string, type: ScratchType): void {
  const doc = docs.get(pageId);
  const page = pageById(ws(), pageId);
  if (!doc || !doc.scratch || !page || page.kind !== 'scratch' || page.scratchType === type) return;
  page.scratchType = type;
  if (!scratchMarkdown(type)) page.editorMode = 'edit';
  doc.type = type;
  doc.path = scratchVirtualPath(type);
  doc.mode = page.editorMode ?? 'edit';
  const text = doc.state.doc.toString();
  const selection = doc.state.selection;
  const scroll = doc.view?.scrollDOM.scrollTop ?? 0;
  doc.state = EditorState.create({ doc: text, selection, extensions: extensionsFor(doc, pageId) });
  doc.saved = text;
  paintEditor(pageId);
  if (doc.view) doc.view.scrollDOM.scrollTop = scroll;
  repaintStatus();
  stashScratch(pageId, doc, text, type);
}

/**
 * 便签正文写回 store。与「存盘」是两件事：失败不上锁、也不假装存了，只在横幅与状态区里说出来，
 * 下一次输入或 `flushScratch` 再试。
 */
function stashScratch(pageId: string, doc: EditorDoc, text: string, type: ScratchType): void {
  doc.save = 'saving';
  paintBanner(pageId);
  repaintStatus();
  saveScratch({ text, type })
    .then(() => {
      doc.saved = text;
      doc.save = scratchPending() || doc.state.doc.toString() !== text ? 'saving' : 'saved';
      doc.error = undefined;
    })
    .catch((error: unknown) => {
      doc.save = 'failed';
      doc.error = toFsError(error).message;
    })
    .finally(() => {
      paintBanner(pageId);
      repaintStatus();
    });
}

/** 把便签正文整段换成 text（存成文件后清空 / 「换一张」的撤销都走这里）。 */
export function writeScratch(pageId: string, text: string): void {
  const doc = docs.get(pageId);
  const page = pageById(ws(), pageId);
  if (!doc?.view || !doc.scratch || !page || page.kind !== 'scratch') return;
  doc.view.dispatch({
    changes: { from: 0, to: doc.state.doc.length, insert: text },
    userEvent: 'input.scratch',
  });
  doc.saved = text;
  doc.save = 'saved';
  doc.tooLarge = false;
  doc.error = undefined;
  doc.draft = undefined;
  stopDraft(pageId);
  paintBanner(pageId);
  repaintStatus();
  stashScratch(pageId, doc, text, page.scratchType ?? 'md');
}

/** 存成文件之后纸清空：正文与 store 一起归零，类型与形态留着。 */
export function clearScratch(pageId: string): void {
  writeScratch(pageId, '');
}

/** 便签现在这段正文（存为文件、换一张都要它）。 */
export function editorText(pageId: string): string {
  return docs.get(pageId)?.state.doc.toString() ?? '';
}

/** 这张便签现在是什么类型（给 main 的格式化 / 快捷键判据用）。 */
export function scratchTypeOf(page: Page): ScratchType {
  return page.scratchType ?? 'md';
}

function blockHTML(doc: EditorDoc): string {
  if (doc.loading) return `<div class="ed-center"><span class="ed-note">${t('正在读 {name}…', { name: esc(baseName(doc.path)) })}</span></div>`;
  const block = doc.block;
  if (!block) return '';
  const title = t(
    block.kind === 'notText' ? '这个文件不能在编辑页里打开' : block.kind === 'tooLarge' ? '文件太大，编辑页不打开它' : '这个文件现在读不到',
  );
  const hint =
    block.kind === 'notText'
      ? t('前 8KB 里检测到二进制内容，或者它不是 UTF-8 文本。二进制塞进 WebView 只会把面板卡住。')
      : block.kind === 'tooLarge'
        ? t('超过 2 MB 的文本不适合塞进编辑面板——要么用外部编辑器改，要么交给系统预览。')
        : esc(block.message);
  return `<div class="ed-center"><div class="ed-card">
      <div class="art">${I.sheet}</div>
      <h3>${title}</h3>
      <p>${hint}</p>
      <div class="acts">
        <button class="pb-btn wide pri" data-pact="ed-external">${t('用默认应用打开')}</button>
        <button class="pb-btn wide" data-pact="ed-preview">${t('快速预览')}</button>
      </div>
    </div></div>`;
}

/* ============================== CodeMirror 扩展 ============================== */

function decorationPlugin(rendered: boolean, baseDir: string | null) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      /** 上一帧是不是在等（组字中 / 指针按着）：等完了要补一次重建。 */
      private held: boolean;
      constructor(view: EditorView) {
        this.decorations = markdownDecorations(view.state, view.visibleRanges, rendered, baseDir);
        this.held = isHeld(view.state.field(holdField, false));
      }
      update(update: ViewUpdate) {
        const held = isHeld(update.state.field(holdField, false));
        if (held) {
          // 冻结：只把旧装饰跟着文档挪位置，不重算、不碰 DOM。
          if (update.docChanged) this.decorations = this.decorations.map(update.changes);
        } else if (this.held || update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = markdownDecorations(update.view.state, update.view.visibleRanges, rendered, baseDir);
        }
        this.held = held;
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

/** 图片里的相对路径按「文件所在目录」展开；便签没有目录，返回 null（本地图片不渲染）。 */
function docBaseDir(doc: EditorDoc): string | null {
  return doc.scratch ? null : dirOf(doc.path);
}

function dirOf(path: string): string {
  const at = path.lastIndexOf('/');
  return at <= 0 ? '/' : path.slice(0, at);
}

/**
 * 编辑态要吃的那几个键：Tab 缩进（不吞 Tab 就没法缩列表 / 代码），
 * markdown 里再加回车续列表与退格删标记。`Prec.high` 是为了压过 defaultKeymap 的 Enter。
 */
/** 把格式命令算出来的 TransactionSpec 包成一条键位命令；不算就不改正文，按键交回 CodeMirror。 */
function editCommand(make: (state: EditorState) => TransactionSpec | null) {
  return (view: EditorView): boolean => {
    const spec = make(view.state);
    if (!spec) return false;
    view.dispatch(spec);
    return true;
  };
}

/** Markdown 的补全层：围栏语言、斜杠块、本地文件链接，共用 CM 自带弹层。 */
function markdownCompletion(doc: EditorDoc): Extension[] {
  return [
    autocompletion({
      override: [
        fenceLanguageComplete,
        slashComplete,
        fileLinkComplete({ getPath: () => (doc.scratch ? null : doc.path) }),
      ],
      activateOnTyping: false,
      defaultKeymap: true,
    }),
    fenceLanguageTrigger(),
    slashTrigger(),
    fileLinkTrigger(),
  ];
}

function editKeymap(doc: EditorDoc): Extension {
  const bulk = isMarkdownName(doc.path)
    ? [
        {
          key: 'Enter',
          run: (view: EditorView): boolean => {
            // 列表 / 引用先按 SoloMD 的口径算：续编号、空项退出、多级大纲、CJK 无空格。
            if (listContinuationCommand(view, false)) return true;
            if (lazyListContinuationCommand(view)) return true;
            // 再处理刚敲完开头围栏；其余交给 CodeMirror 的续列表 / 换行。
            const spec = continueFence(view.state);
            if (!spec) return insertNewlineContinueMarkup(view);
            view.dispatch(spec);
            return true;
          },
        },
        { key: 'Shift-Enter', run: (view: EditorView): boolean => listContinuationCommand(view, true) },
        { key: 'Backspace', run: deleteMarkupBackward },
        // 光标在表里就补一行空行；不在表里让给别人（⌘↵ 本来没有别的归属）。
        { key: 'Mod-Enter', run: insertRowBelow },
        { key: 'Mod-b', run: editCommand((state) => toggleInline(state, '**')) },
        // ⌘I 是通用编辑器的「选父语法节点」，斜体让到 ⇧⌘I。
        { key: 'Shift-Mod-i', run: editCommand((state) => toggleInline(state, '*')) },
        { key: 'Mod-k', run: editCommand(insertLink) },
      ]
    : [];
  // ⌘1–9 在窗口里是切面板区，标题用 ⌘⌥1–6，别把数字占掉。
  const headings = isMarkdownName(doc.path)
    ? Array.from({ length: 6 }, (_, index) => ({
        key: `Mod-Alt-${index + 1}`,
        run: editCommand((state) => setHeading(state, index + 1)),
      }))
    : [];
  // Home / End 压过 defaultKeymap 的同名键：实时态行被撑高之后，它算出来的行边界可能落到邻行。
  const bounds = [
    { key: 'Home', run: lineStart, shift: selectToLineStart, preventDefault: true },
    { key: 'End', run: lineEnd, shift: selectToLineEnd, preventDefault: true },
  ];
  return Prec.high(keymap.of([indentWithTab, ...bulk, ...headings, ...bounds]));
}

/** 只读形态（预览 / 演示）：标记全藏，可读不可改。 */
function readingExtension(doc: EditorDoc): Extension {
  return [
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    decorationPlugin(true, docBaseDir(doc)),
    imageZoomExtension(),
    tableField(true),
    frontMatterField(true),
    mathExtension(true),
    mermaidExtension(true),
    extrasExtension(true),
    htmlBlockExtension(true),
  ];
}

/**
 * 缩进参考线只给 JSON / YAML：这两类的缩进就是语义，还有 `}` / `]` 回退对齐。
 * 颜色必须显式传：包的默认色挂在 `EditorView.baseTheme` 的 `&light` / `&dark` 上，
 * 而 Bay 从不给 CodeMirror 设 dark facet（皮肤与明暗翻的是 `:root[data-theme]`），
 * 深色皮肤会拿到浅色默认值。传 CSS 变量就跟着三套皮肤 × 明暗走，不用每个皮肤各写一套。
 */
function indentGuides(name: string): Extension {
  const kind = highlightKind(name);
  if (kind !== 'json' && kind !== 'yaml') return [];
  return indentationMarkers({
    colors: {
      light: 'var(--guide)',
      dark: 'var(--guide)',
      activeLight: 'var(--guide-active)',
      activeDark: 'var(--guide-active)',
    },
    markerType: 'fullScope',
    hideFirstIndent: false,
    // 它按光标所在层级把那一列在所有同级块上一起高亮（不是只亮当前块），而且光标每动一行都要重算装饰。
    highlightActiveBlock: false,
  });
}

/** 形态相关的扩展：可编辑性、装饰、行号、编辑键位。换形态只 reconfigure 这一份。 */
function modeExtension(doc: EditorDoc): Extension {
  if (doc.mode === 'preview') return readingExtension(doc);
  if (doc.mode === 'live' && isMarkdownName(doc.path)) {
    return [
      decorationPlugin(false, docBaseDir(doc)),
      imageZoomExtension(),
      holdExtension(),
      cjkDoubleClick(),
      tableField(false),
      frontMatterField(false, true),
      listRenumberExtension,
      ...markdownCompletion(doc),
      selectionBubble(),
      mathExtension(false),
      mermaidExtension(false),
      extrasExtension(false),
      htmlBlockExtension(false),
      richPasteExtension(),
      stableClickSelection(),
      focusModeExtension(() => store.editorFocus),
      typewriterExtension(() => store.editorTypewriter),
      placeholder(t('开始输入…')),
      editKeymap(doc),
    ];
  }
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    indentGuides(doc.path),
    foldGutter(),
    keymap.of(foldKeymap),
    // 标题按节折叠；围栏 / 引用 / 表格由语言包自带的 foldNodeProp 管。
    HEADING_FOLD,
    ...(isMarkdownName(doc.path) ? [listRenumberExtension, ...markdownCompletion(doc), selectionBubble()] : []),
    ...(isMarkdownName(doc.path) ? [richPasteExtension(), stableClickSelection()] : []),
    focusModeExtension(() => store.editorFocus),
    typewriterExtension(() => store.editorTypewriter),
    placeholder(t('开始输入…')),
    editKeymap(doc),
    cjkDoubleClick(),
  ];
}

/** 便签没有落点：只贴图片时拦下来，说清楚先存成文件；有文字照旧交给 CodeMirror。 */
function scratchPasteGuard(): Extension {
  return EditorView.domEventHandlers({
    paste: (event) => {
      const data = event.clipboardData;
      if (!data) return false;
      if ((data.getData('text/plain') ?? '').trim()) return false;
      if (!pastedImage(data.items)) return false;
      event.preventDefault();
      toast(t('便签不存图片，先存成文件再插图'));
      return true;
    },
  });
}

/**
 * 贴图：剪贴板里只有一张图时，图落进同级的隐藏目录（`abc.md` → `.abc/`），正文插一行相对引用。
 *
 * 有文字就交回 CodeMirror 照旧贴文字——图只是附带的东西时，不该改掉用户明确要贴的字。
 * markdown 才有这个约定：纯文本文件贴图不悄悄多出一个目录。
 */
/** `text/uri-list` 里的本地文件（Finder 复制文件时最常走的一条）。 */
function fileUriPaths(data: DataTransfer): string[] {
  const list = data.getData('text/uri-list');
  if (!list) return [];
  const paths: string[] = [];
  for (const line of list.split(/\r?\n/)) {
    const uri = line.trim();
    if (!uri || uri.startsWith('#') || !uri.startsWith('file://')) continue;
    try {
      paths.push(decodeURIComponent(new URL(uri).pathname));
    } catch {
      // 不是合法的 file URL，忽略这一条。
    }
  }
  return paths;
}

function pasteImageExtension(doc: EditorDoc): Extension {
  return EditorView.domEventHandlers({
    paste: (event, view) => {
      const data = event.clipboardData;
      if (!data || view.state.readOnly) return false;

      // Finder 里复制的文件：正文插相对引用，不搬原件（与拖入同一口径）。
      const paths = fileUriPaths(data);
      if (paths.length) {
        const dir = dirOf(doc.path);
        const lines = paths
          .filter((path) => path && path !== doc.path)
          .map((path) => {
            const dest = imageDest(dir, path);
            return isImageFile(path) ? `![](${dest})` : `[${baseName(path)}](${dest})`;
          });
        if (lines.length) {
          event.preventDefault();
          insertMarkdownBlock(view, lines.join('\n'));
          forgetImages();
          return true;
        }
      }

      if ((data.getData('text/plain') ?? '').trim()) return false;
      const image = pastedImage(data.items);
      if (!image) return false;
      event.preventDefault();
      void insertPastedImage(doc, view, image);
      return true;
    },
  });
}

/**
 * 正文里插一段：前后都是半行文字时补空行让它独占一段；已经空着就不加。
 * 贴图与拖引用共用这一份，插入位置都是当前选区（有选区就替换）。
 */
function insertMarkdownBlock(view: EditorView, text: string, userEvent = 'input.paste'): void {
  const { from, to } = view.state.selection.main;
  const head = view.state.doc.lineAt(from);
  const end = view.state.doc.lineAt(to);
  const lead = view.state.sliceDoc(head.from, from).trim() ? '\n\n' : '';
  const tail = view.state.sliceDoc(to, end.to).trim() ? '\n\n' : '';
  const insert = `${lead}${text}${tail}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    userEvent,
    scrollIntoView: true,
  });
  view.focus();
}

/**
 * 拖进编辑页的文件：按相对本文件的路径写成引用——图片是 `![]()`，别的文件是 `[]()`。
 * 不复制文件（与粘贴不同）：拖进来的是用户放着的原件，正文只记它在哪。
 */
export function insertReferences(pageId: string, paths: readonly string[]): void {
  const doc = docs.get(pageId);
  if (!doc?.view || doc.loading || doc.block) return;
  if (doc.scratch) {
    toast(t('便签里不插文件引用，先存成文件'));
    return;
  }
  if (doc.state.readOnly) {
    toast(t('预览态不插引用，切回编辑或实时再拖'));
    return;
  }
  void addReferences(pageId, doc, paths);
}

async function addReferences(pageId: string, doc: EditorDoc, paths: readonly string[]): Promise<void> {
  // 拖进来的目录不写引用（目录不是可引用的一份文件）；这一问顺带把不存在的条目过滤掉。
  const isDir = await Promise.all(paths.map((path) => ipc.isDir(path).catch(() => false)));
  const current = docs.get(pageId);
  // 这一问的工夫里换了文件 / 关掉了面板就到此为止。
  const view = current === doc ? doc.view : null;
  if (!view || !view.dom.isConnected) return;
  const dir = dirOf(doc.path);
  const lines = paths
    .filter((path, index) => !isDir[index] && path && path !== doc.path)
    .map((path) => {
      const dest = markdownDest(relativeTo(dir, path));
      return isImageFile(path) ? `![](${dest})` : `[${baseName(path)}](${dest})`;
    });
  if (!lines.length) return;
  insertMarkdownBlock(view, lines.join('\n'), 'input.insert');
  // 拖进来的图要按盘上的样子画；内存里可能还留着一份旧的。
  forgetImages();
}

async function insertPastedImage(doc: EditorDoc, view: EditorView, image: PastedImage): Promise<void> {
  try {
    const bytes = new Uint8Array(await image.file.arrayBuffer());
    const rel = await ipc.savePastedImage(doc.path, bytesToBase64(bytes), image.ext);
    // 等盘上写完这会儿，面板可能已经换文件 / 关掉了。
    if (!view.dom.isConnected) return;
    insertMarkdownBlock(view, imageRef(rel));
    // 新落盘的图要按盘上的样子画：同路径的缓存可能是更新前读到的那份。
    forgetImages();
  } catch (error) {
    toast(t('贴图失败：{msg}', { msg: toFsError(error).message }));
  }
}

/** 插图路径：文档目录内写相对路径（带 `./`），目录外写绝对路径；带空格按 markdown 的 `<…>` 写。 */
function imageDest(dir: string, path: string): string {
  const rel = relativeTo(dir, path);
  if (rel !== '.' && !rel.startsWith('..')) return markdownDest(rel);
  return /[\s()<>]/.test(path) ? `<${path}>` : path;
}

/**
 * 系统文件面板选一张图，插到光标处：前后是半行文字时补空行让它独占一段，
 * 插入后地址处于选中状态，改文件名 / 换图直接打字替换。取消就什么都不做。
 */
export async function insertImageFromPicker(pageId: string): Promise<void> {
  const doc = docs.get(pageId);
  if (!doc?.view || doc.loading || doc.block || doc.state.readOnly || doc.scratch) return;
  let path: string | null;
  try {
    path = await ipc.pickImage();
  } catch (error) {
    toast(t('选择图片失败：{msg}', { msg: toFsError(error).message }));
    return;
  }
  if (!path) return;
  if (!isImageFile(path)) {
    toast(t('选中的不是图片'));
    return;
  }
  // 面板选图的工夫里可能换了文件 / 关掉了面板。
  const current = docs.get(pageId);
  if (current !== doc || !doc.view?.dom.isConnected) return;
  insertImageAtCursor(pageId, path);
}

function insertImageAtCursor(pageId: string, path: string): void {
  const doc = docs.get(pageId);
  const view = doc?.view;
  if (!doc || !view) return;
  const dest = imageDest(doc.scratch ? store.home : dirOf(doc.path), path);
  view.dispatch(insertImage(view.state, dest, true));
  view.focus();
  // 新插的图要按盘上的样子画；同路径的缓存可能来自另一次选择。
  forgetImages();
}

/** 面板 ⋯ / 右键菜单的「插入表格」：模板与落点都在 mdedit 里，这里只把命令 dispatch 出去。 */
export function insertTableAtCursor(pageId: string): void {
  const doc = docs.get(pageId);
  const view = doc?.view;
  if (!doc || !view || doc.state.readOnly) return;
  view.dispatch(insertTable(view.state));
  view.focus();
}

/* ============================== 代码高亮 ============================== */

/**
 * 只给「经常改的那几类」上色：JSON / YAML / TOML / ini·conf·properties。
 * 颜色全走 CSS 变量（style.css 里的 --syn-*），三套皮肤 × 明暗各自给一套，这里不写死色值。
 * 只认这几类 tag，落到 Markdown 上基本不会命中，行内 code / 强调 / 链接仍归装饰管。
 */
const DATA_HIGHLIGHT = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName), tags.definition(tags.variableName)], color: 'var(--syn-key)' },
  { tag: [tags.string, tags.special(tags.string), tags.attributeValue], color: 'var(--syn-str)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--syn-num)' },
  { tag: [tags.comment, tags.lineComment], color: 'var(--syn-com)', fontStyle: 'italic' },
  { tag: tags.heading, color: 'var(--syn-key)', fontWeight: '600' },
  // 以下几类只在代码围栏里命中：给围栏内的代码一点颜色，不至于整段一色。
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword, tags.definitionKeyword], color: 'var(--syn-key)' },
  { tag: [tags.operator, tags.punctuation, tags.bracket], color: 'var(--syn-com)' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--syn-key)' },
  // markdown 源码的标记在编辑态只做淡化（实时 / 预览态另有装饰管），链接正文与地址各自上色。
  { tag: tags.processingInstruction, color: 'var(--syn-com)' },
  { tag: tags.url, color: 'var(--syn-str)' },
  { tag: tags.monospace, color: 'var(--syn-str)', class: 'cm-md-src-code' },
  { tag: tags.link, color: 'var(--accent)' },
]);

/** properties 模式把值标成 `quote`，CM6 的 legacy 名映射表里没有这一项，不补就整段不着色。 */
const PROPERTIES = StreamLanguage.define({ ...propertiesMode, tokenTable: { quote: tags.string } });

/** 围栏里写什么语言就按什么上色：只挑笔记里最常见的几类，仍不是 IDE。 */
const CODE_LANGS: Record<string, Language> = {
  json: json().language,
  yaml: yaml().language,
  yml: yaml().language,
  toml: StreamLanguage.define(tomlMode),
  ini: PROPERTIES,
  conf: PROPERTIES,
  cfg: PROPERTIES,
  properties: PROPERTIES,
  js: StreamLanguage.define(javascript),
  javascript: StreamLanguage.define(javascript),
  jsx: StreamLanguage.define(javascript),
  mjs: StreamLanguage.define(javascript),
  cjs: StreamLanguage.define(javascript),
  node: StreamLanguage.define(javascript),
  ts: StreamLanguage.define(typescript),
  typescript: StreamLanguage.define(typescript),
  tsx: StreamLanguage.define(typescript),
  py: StreamLanguage.define(python),
  python: StreamLanguage.define(python),
  sh: StreamLanguage.define(shell),
  bash: StreamLanguage.define(shell),
  zsh: StreamLanguage.define(shell),
  shell: StreamLanguage.define(shell),
  console: StreamLanguage.define(shell),
  css: StreamLanguage.define(cssMode),
  scss: StreamLanguage.define(scssMode),
  less: StreamLanguage.define(lessMode),
  html: StreamLanguage.define(htmlMode),
  xml: StreamLanguage.define(xmlMode),
  c: StreamLanguage.define(cMode),
  h: StreamLanguage.define(cMode),
  cpp: StreamLanguage.define(cppMode),
  'c++': StreamLanguage.define(cppMode),
  cc: StreamLanguage.define(cppMode),
  hpp: StreamLanguage.define(cppMode),
  java: StreamLanguage.define(javaMode),
  csharp: StreamLanguage.define(csharpMode),
  cs: StreamLanguage.define(csharpMode),
  kotlin: StreamLanguage.define(kotlinMode),
  kt: StreamLanguage.define(kotlinMode),
  rust: StreamLanguage.define(rustMode),
  rs: StreamLanguage.define(rustMode),
  go: StreamLanguage.define(goMode),
  ruby: StreamLanguage.define(rubyMode),
  rb: StreamLanguage.define(rubyMode),
  lua: StreamLanguage.define(luaMode),
  sql: StreamLanguage.define(sqlMode({})),
  diff: StreamLanguage.define(diffMode),
  swift: StreamLanguage.define(swiftMode),
};

/** ` ```js ` 的语言名 → 语言；认不出就当纯文本（不报错，不猜）。 */
function codeLanguage(info: string): Language | null {
  return CODE_LANGS[info.trim().toLowerCase()] ?? null;
}

/** 每种语法一份扩展，只建一次：颜色与形态无关，状态栏重画也不该再新建。 */
const HIGHLIGHT_EXT: Record<HighlightKind, Extension> = {
  md: markdown({ base: markdownLanguage, codeLanguages: codeLanguage, extensions: [cjkEmphasis] }),
  json: json(),
  yaml: yaml(),
  toml: StreamLanguage.define(tomlMode),
  config: PROPERTIES,
};

function languageOf(name: string): Extension[] {
  const kind = highlightKind(name);
  return kind ? [HIGHLIGHT_EXT[kind]] : [];
}

function wrapExtension(): Extension {
  return store.editorWrap ? EditorView.lineWrapping : [];
}

/* ============================== 链接与折叠 ============================== */

/** 引用式链接的地址：点击时现扫一遍定义行（`[ref]: 地址`），不用为它预扫整篇。 */
function refUrl(view: EditorView, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^ {0,3}\\[${escaped}\\]:[ \\t]*(<[^>]*>|[^\\s]+)`);
  const doc = view.state.doc;
  for (let n = 1; n <= doc.lines; n++) {
    const hit = pattern.exec(doc.line(n).text);
    if (hit) return destOf(hit[1]);
  }
  return '';
}

/** 本地链接按「文档所在目录」解析；便签没有路径，按家目录算（它本来就是随手记的东西）。 */
function linkBaseDir(doc: EditorDoc): string {
  return doc.scratch ? store.home : dirOf(doc.path);
}

/** 点到的链接地址：行内链接读 data 属性，引用式链接现扫定义行。 */
function hrefAt(view: EditorView, target: EventTarget | null): string {
  const holder = (target as HTMLElement | null)?.closest<HTMLElement>('[data-md-href], [data-md-ref]');
  if (!holder) return '';
  return holder.dataset.mdHref || refUrl(view, holder.dataset.mdRef ?? '');
}

/** 跳到本文锚点：编辑 / 实时把光标放到标题行，预览只滚过去（不抢选区）。 */
function jumpToAnchor(view: EditorView, fragment: string): void {
  const line = anchorLine(view.state.doc.toString(), fragment);
  if (!line) {
    toast(t('找不到标题：{text}', { text: fragment }));
    return;
  }
  const pos = view.state.doc.line(line).from;
  if (view.state.readOnly) view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start' }) });
  else view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
}

/** 一个链接地址的落点：外链交给系统，锚点自己跳，本地路径交给 main 决定开哪儿。 */
function followLink(doc: EditorDoc, view: EditorView, href: string): void {
  const target = parseLinkTarget(href, linkBaseDir(doc));
  if (target.kind === 'external') {
    void ipc.openUrl(target.url).catch((error) => toast(t('打开链接失败：{msg}', { msg: toFsError(error).message })));
  } else if (target.kind === 'anchor') {
    jumpToAnchor(view, target.fragment);
  } else if (target.kind === 'path') {
    editorHooks.openLocalPath(target.path);
  }
}

/**
 * 点链接：实时态要按住 ⌘（单击留给放光标），预览态整页只读，直接点就开。
 * 只放行 http(s) / mailto / 锚点 / 本地路径——别的 scheme 当普通文字。
 */
function linkExtension(doc: EditorDoc): Extension {
  return EditorView.domEventHandlers({
    mousedown: (event, view) => {
      // 右键留给右键菜单：这一下不该顺手打开链接。
      if (event.button !== 0) return false;
      if (!view.state.readOnly && !event.metaKey && !event.ctrlKey) return false;
      const href = hrefAt(view, event.target);
      if (!href || parseLinkTarget(href, linkBaseDir(doc)).kind === 'none') return false;
      event.preventDefault();
      followLink(doc, view, href);
      return true;
    },
  });
}

/* ============================== 右键菜单 ============================== */

const HEADING_LABEL = ['一级标题', '二级标题', '三级标题', '四级标题', '五级标题', '六级标题'];

/** 标题子菜单：当前级别打勾；点当前级别就是取消（setHeading 的同一个语义）。 */
function headingItems(view: EditorView): MenuEntry[] {
  const level = headingLevelOf(view.state);
  return HEADING_LABEL.map((label, index) => ({
    label: t(label),
    check: level === index + 1,
    act: () => {
      const spec = setHeading(view.state, index + 1);
      if (spec) view.dispatch(spec);
      view.focus();
    },
  }));
}

/** 菜单里的格式命令：算出来就 dispatch，然后把焦点还给正文。 */
function menuCommand(view: EditorView, make: (state: EditorState) => TransactionSpec | null): void {
  const spec = make(view.state);
  if (spec) view.dispatch(spec);
  view.focus();
}

/** 剪切 / 复制 / 粘贴走 WebKit 那套 execCommand：WKWebView 里比 Clipboard API 稳。 */
function menuClipboard(view: EditorView, command: 'cut' | 'copy' | 'paste'): void {
  view.focus();
  document.execCommand(command);
}

/**
 * 正文右键菜单：基础编辑 + Markdown 格式 + 插入 + 面板动作。
 * 只列此刻能用的项（与场景菜单同一个约定），预览态只留只读动作。
 */
function contextItems(doc: EditorDoc, pageId: string, view: EditorView, href: string): MenuEntry[] {
  const readOnly = view.state.readOnly;
  const markdown = isMarkdownName(baseName(doc.path));
  const items: MenuEntry[] = [];
  if (!readOnly) items.push({ label: t('剪切'), hint: '⌘X', act: () => menuClipboard(view, 'cut') });
  items.push({ label: t('复制'), hint: '⌘C', act: () => menuClipboard(view, 'copy') });
  if (!readOnly) items.push({ label: t('粘贴'), hint: '⌘V', act: () => menuClipboard(view, 'paste') });
  items.push({ label: t('全选'), hint: '⌘A', act: () => { view.focus(); selectAll(view); } });

  if (href) {
    items.push({ sep: true });
    items.push({ label: t('打开链接'), act: () => followLink(doc, view, href) });
    items.push({
      label: t('复制链接地址'),
      act: () => {
        if (!copyText(href)) toast(t('复制失败'));
        view.focus();
      },
    });
  }

  if (!readOnly) {
    if (markdown) {
      items.push({ sep: true });
      items.push({ label: t('粗体'), hint: '⌘B', act: () => menuCommand(view, (state) => toggleInline(state, '**')) });
      items.push({ label: t('斜体'), hint: '⇧⌘I', act: () => menuCommand(view, (state) => toggleInline(state, '*')) });
      items.push({ label: t('链接'), hint: '⌘K', act: () => menuCommand(view, insertLink) });
      items.push({ label: t('标题'), sub: headingItems(view) });
    }
    const insertable: MenuEntry[] = [];
    if (markdown && !doc.scratch) insertable.push({ label: t('插入图片…'), act: () => void insertImageFromPicker(pageId) });
    if (markdown) insertable.push({ label: t('插入表格'), act: () => insertTableAtCursor(pageId) });
    if (insertable.length) {
      items.push({ sep: true }, ...insertable);
    }
    if (isFormattable(baseName(doc.path))) {
      items.push({ sep: true });
      items.push({
        label: isJsonName(baseName(doc.path)) ? t('格式化 JSON') : t('格式化 Markdown'),
        act: () => formatDocument(pageId, doc.path),
      });
    }
  }

  if (!doc.scratch) {
    items.push({ sep: true });
    items.push({
      label: t('在 Finder 中显示'),
      act: () => void ipc.reveal(doc.path).catch((error) => toast(toFsError(error).message)),
    });
  }
  return items;
}

/**
 * 右键：先按落点收一下选区（点在选区里就保留，点在选区外把光标挪过去），再开菜单。
 * 表格单元格有自己的 contextmenu（stopPropagation），不会走到这里叠两层。
 *
 * `stopPropagation` 是必须的：main 在 document 上有一个全窗口的 contextmenu 接管，
 * 看见菜单开着、指针又在菜单外就会 closeMenu——不挡住的话，这张菜单刚开就被它收掉。
 */
function editorContextMenu(doc: EditorDoc, pageId: string): Extension {
  return EditorView.domEventHandlers({
    contextmenu: (event, view) => {
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) return false;
      event.stopPropagation();
      const main = view.state.selection.main;
      if (main.empty || pos < main.from || pos > main.to) {
        view.dispatch({ selection: { anchor: pos } });
      }
      showMenu(event.clientX, event.clientY, contextItems(doc, pageId, view, hrefAt(view, event.target)));
      return true;
    },
  });
}

/** 标题折叠：折到下一个同级或更高级标题为止；围栏 / 引用 / 表格由语言包自带的 foldNodeProp 管。 */
const HEADING_FOLD = foldService.of((state, lineStart, lineEnd) => {
  const doc = state.doc;
  const line = doc.lineAt(lineStart);
  const atx = /^ {0,3}(#{1,6})[ \t]+/.exec(line.text);
  let level = atx ? atx[1].length : 0;
  if (!level && line.text.trim() && line.number < doc.lines && /^ {0,3}(=+|-+)[ \t]*$/.test(doc.line(line.number + 1).text)) {
    level = doc.line(line.number + 1).text.trim()[0] === '=' ? 1 : 2;
  }
  if (!level) return null;
  // 只往前看 300 行：再长的节不折，免得每次算折叠都扫到文末。
  const limit = Math.min(doc.lines, line.number + 300);
  let fence = false;
  for (let n = line.number + 1; n <= limit; n++) {
    const text = doc.line(n).text;
    if (/^ {0,3}(```|~~~)/.test(text)) fence = !fence;
    if (fence) continue;
    const hit = /^ {0,3}(#{1,6})[ \t]+/.exec(text);
    if (hit && hit[1].length <= level) {
      const to = doc.line(n).from - 1;
      return to > lineEnd ? { from: lineEnd, to } : null;
    }
  }
  return null;
});

function extensionsFor(doc: EditorDoc, pageId: string): Extension[] {
  return [
    history(),
    drawSelection(),
    // 通用编辑器那几样：矩形选择、括号配对、行尾空白、滚过文末、自动闭合括号。
    // 都已装在依赖里，只是一直没接线；差异只在视觉，代码里没有新的选择 / 撤销逻辑。
    rectangularSelection(),
    crosshairCursor(),
    bracketMatching(),
    highlightTrailingWhitespace(),
    scrollPastEnd(),
    closeBrackets(),
    // 只在实时态用：它让鼠标点下的那一行整行露源码。预览态没这套装饰，留着它只会把
    // 「点一下正文」误判成一次选中——采集阶段 preventDefault 之后浏览器不给预览态派 click，
    // 链接点不动。
    doc.mode === 'live' ? pointerLineField : [],
    highlightSelectionMatches(),
    syntaxHighlighting(DATA_HIGHLIGHT),
    wrapOf.of(wrapExtension()),
    keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...closeBracketsKeymap]),
    EditorView.updateListener.of((update) => {
      // 光标移动也要跟：状态区的「行:列」读的就是这份坐标。
      if (!update.docChanged && !update.selectionSet) return;
      doc.state = update.state;
      if (update.docChanged) {
        // 草稿与大纲都跟着正文变，但都不必每个字算一次。
        scheduleDraft(pageId);
        scheduleOutline(pageId);
      }
      if (update.selectionSet) syncOutlineActive(pageId);
      repaintStatus();
    }),
    // 文件里的 ⌘F 是「在这个文件里找」，不是过滤面板的列表；⌥⌘F 连替换行一起展开。
    EditorView.domEventHandlers({
      keydown: (event, view) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
          event.preventDefault();
          openFind(view, event.altKey);
          return true;
        }
        return false;
      },
    }),
    ...findBar(),
    // 打 `}` / `]` 时按语法回退缩进（这两条规则在 JSON / YAML 语言包里就声明了，之前没人消费）。
    // 参考线的列宽读的是 indentUnit 的默认值（2 空格），正好跟「格式化」的口径一致，不用再钉一遍。
    indentOnInput(),
    languageOf(baseName(doc.path)),
    linkExtension(doc),
    editorContextMenu(doc, pageId),
    ...(isMarkdownName(baseName(doc.path)) && !doc.scratch ? [pasteImageExtension(doc)] : []),
    ...(doc.scratch && isMarkdownName(baseName(doc.path)) ? [scratchPasteGuard()] : []),
    modeOf.of(modeExtension(doc)),
  ];
}

/* ============================== 存盘 ============================== */

/** `force` 只在冲突条上「保留我的」用：带 null 的 mtime 再写一次，别的入口都按当前 mtime 写。 */
export async function save(pageId: string, force = false): Promise<SaveOutcome> {
  const doc = docs.get(pageId);
  if (!doc || doc.block) return 'skipped';
  const text = doc.state.doc.toString();
  if (!force && text === doc.saved) {
    // 正文已经回到落盘那份：盘上留着的草稿就是多余的。
    if (doc.draft) {
      doc.draft = undefined;
      void ipc.draftClear(doc.path).catch(() => {});
      paintBanner(pageId);
    }
    return 'skipped';
  }
  doc.save = 'saving';
  paintBanner(pageId);
  if (doc.scratch) {
    const page = pageById(ws(), pageId);
    const type = page?.scratchType ?? doc.type ?? 'md';
    // 上限这把尺前后端各量一次：这里先挡，不让一次注定失败的写跑到后端再回错。
    doc.tooLarge = scratchTooLarge(text);
    if (doc.tooLarge) {
      doc.save = 'failed';
      doc.error = t('正文超过便签上限，不会自动保存');
      paintBanner(pageId);
      repaintStatus();
      return 'failed';
    }
    try {
      // 写完才兑现，但那时纸上可能已经有更新的正文了：用 savePending / 字面量再判一次，
      // 既不能把「已保存」写成旧正文，也不能把状态区留在「保存中…」。
      await saveScratch({ text, type });
      doc.saved = text;
      doc.save = scratchPending() || doc.state.doc.toString() !== text ? 'saving' : 'saved';
      doc.error = undefined;
      stopDraft(pageId);
    } catch (error) {
      doc.save = 'failed';
      doc.error = toFsError(error).message;
    }
    paintBanner(pageId);
    repaintStatus();
    return doc.save === 'saved' ? 'saved' : 'failed';
  }
  try {
    doc.mtime = await ipc.saveText(doc.path, text, doc.eol, doc.bom, force ? null : doc.mtime);
    doc.saved = text;
    doc.save = 'saved';
    doc.error = undefined;
    doc.ext = false;
    // 落盘成功 = 草稿没用了：防抖里攒着的那次也一并停掉。
    stopDraft(pageId);
    doc.draft = undefined;
    void ipc.draftClear(doc.path).catch(() => {});
  } catch (error) {
    const err = toFsError(error);
    doc.save = 'failed';
    doc.error = err.code === 'conflict' ? '' : err.message;
  }
  paintBanner(pageId);
  repaintStatus();
  if (doc.save === 'saved') return 'saved';
  return doc.error === '' ? 'conflict' : 'failed';
}

/** 关标签 / 关面板之前：把没落盘的正文补一次，别让人白改（不等结果，见 flushBeforeClose）。 */
export function flushEditor(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc || doc.block) return;
  if (doc.state.doc.toString() === doc.saved) return;
  void save(pageId);
}

export function destroyEditor(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc) return;
  // 便签没有「补存一次」：正文早就在 store 的写队列里了（`stashScratch` / `save`），销毁面板不能
  // 把写队列再推一遍，否则一次关标签会把同一份正文写两回。
  if (!doc.scratch) flushEditor(pageId);
  stopDraft(pageId);
  const outline = outlineTimers.get(pageId);
  if (outline) window.clearTimeout(outline);
  outlineTimers.delete(pageId);
  const active = outlineActiveTimers.get(pageId);
  if (active) window.clearTimeout(active);
  outlineActiveTimers.delete(pageId);
  outlineOpen.delete(pageId);
  outlineFolded.delete(pageId);
  if (!doc.scratch) releaseWatch(doc.path);
  doc.view?.destroy();
  docs.delete(pageId);
}

/**
 * 关面板 / 删面板区 / 删工作区 / 退出之前：把这些文档收好，**等结果**。
 * 返回没写成的那些；非空表示调用方必须原地不动，否则那段正文就没了。
 * `pageIds` 传 null 表示全部（退出与整块删除用）。
 *
 * 两种口径：文件页把正文**再存一次**（`save` → `save_text`，写不进去就得拦住关闭）；便签没有
 * 「存盘」这件事，正文已经在 store 的写队列上（`save`），这里只等它写完——失败同样拦，但不再推一次写。
 */
export async function flushBeforeClose(pageIds: readonly string[] | null): Promise<FlushFailure[]> {
  const targets = [...docs.entries()].filter(
    ([pageId, doc]) => (pageIds === null || pageIds.includes(pageId)) && (dirtyOf(doc) || doc.scratch),
  );
  const results = await Promise.all(
    targets.map(async ([pageId, doc]) => ({
      path: doc.path,
      outcome: doc.scratch ? await flushScratchDoc(doc) : await save(pageId),
    })),
  );
  return flushFailures(results);
}

/**
 * 便签那一支：把最后一段正文交给写队列，再等队列清空。正文没写进去时 `doc.error` 留着原因，
 * 关标签时的提示会原样念出来（「太长」比「存盘失败」有用）。
 */
async function flushScratchDoc(doc: EditorDoc): Promise<SaveOutcome> {
  if (doc.block) return 'skipped';
  const text = doc.state.doc.toString();
  if (text !== doc.saved) {
    doc.tooLarge = scratchTooLarge(text);
    if (doc.tooLarge) {
      doc.save = 'failed';
      doc.error = t('正文超过便签上限，不会自动保存');
      return 'failed';
    }
    saveScratch({ text, type: doc.type ?? 'md' });
    doc.saved = text;
  }
  try {
    await flushScratch();
  } catch (error) {
    doc.save = 'failed';
    doc.error = toFsError(error).message;
    return 'failed';
  }
  return 'saved';
}

export function flushBeforeQuit(): Promise<FlushFailure[]> {
  return flushBeforeClose(null);
}

/* ============================== 草稿 ============================== */

/**
 * 崩溃草稿：正文改动 800ms 后把当前正文写一份到应用支持目录。
 * 它不是存盘——`⌘S` / 关面板仍是唯一的正式写法；这一份只为「进程被强杀 / 断电」留条后路。
 */
function scheduleDraft(pageId: string): void {
  const running = draftTimers.get(pageId);
  if (running) window.clearTimeout(running);
  draftTimers.set(
    pageId,
    window.setTimeout(() => {
      draftTimers.delete(pageId);
      const doc = docs.get(pageId);
      if (!doc || doc.block || doc.loading) return;
      const text = doc.state.doc.toString();
      if (text === doc.saved) return;
      if (doc.scratch) {
        // 便签的「草稿」就是自动保存本身。上限那一档先说出来，别每 800ms 再试一次注定失败的写。
        doc.tooLarge = scratchTooLarge(text);
        if (doc.tooLarge) {
          if (doc.save !== 'failed') {
            doc.save = 'failed';
            doc.error = t('正文超过便签上限，不会自动保存');
            paintBanner(pageId);
            repaintStatus();
          }
          return;
        }
        doc.save = 'saving';
        paintBanner(pageId);
        repaintStatus();
        void save(pageId);
        return;
      }
      void ipc.draftWrite(doc.path, text).catch(() => {});
    }, 800),
  );
}

/** 关面板 / 存盘成功 / 换文件时停掉还没落的那一次。 */
function stopDraft(pageId: string): void {
  const running = draftTimers.get(pageId);
  if (running) window.clearTimeout(running);
  draftTimers.delete(pageId);
}

/** 恢复草稿：换进文档、变回「未保存」；盘上那份留到下一次保存成功再清。 */
export function restoreDraft(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc?.view || !doc.draft) return;
  const draft = doc.draft;
  doc.draft = undefined;
  doc.view.dispatch({
    changes: { from: 0, to: doc.state.doc.length, insert: draft.text },
    userEvent: 'input.draft',
  });
  paintBanner(pageId);
  repaintStatus();
  toast(t('已恢复草稿，记得保存'));
}

/** 丢弃草稿：删掉盘上那份，正文保持打开时读到的内容。 */
export function discardDraft(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc?.draft) return;
  doc.draft = undefined;
  void ipc.draftClear(doc.path).catch(() => {});
  paintBanner(pageId);
  repaintStatus();
}

/* ============================== 操作 ============================== */

/**
 * 演示态借用预览那套装饰：标记全藏、只读。它不改 doc.mode，也不改页面的 editorMode——
 * 退出时按原形态重新装回，撤销栈与光标都还在。
 */
export function setDemoLook(pageId: string, on: boolean): void {
  const doc = docs.get(pageId);
  if (!doc || !doc.view) return;
  if (on) flushEditor(pageId);
  doc.view.dispatch({ effects: modeOf.reconfigure(on ? readingExtension(doc) : modeExtension(doc)) });
}

export function setEditorMode(pageId: string, mode: EditorMode): void {
  const doc = docs.get(pageId);
  if (!doc || !doc.view) return;
  flushEditor(pageId);
  doc.mode = mode;
  const page = pageById(ws(), pageId);
  if (page) page.editorMode = mode;
  doc.view.dispatch({ effects: modeOf.reconfigure(modeExtension(doc)) });
  const host = hostOf(pageId);
  host?.classList.toggle('mono', mode === 'edit');
  host?.classList.toggle('readonly', mode === 'preview');
  // 换态会换掉代码头 / 勾选框那套装饰；大纲的当前节也按新态重算（预览态改看视口）。
  if (outlineOpen.has(pageId)) paintOutline(pageId);
  repaintStatus();
}

/** 当前这块面板的字号：调过就用调过的，没调过就是设置页那档。 */
export function editorFontSizeOf(pageId: string): number {
  return docs.get(pageId)?.fs ?? store.editorFontSize;
}

/**
 * 面板内字号加减：只影响这一块编辑页，活在这趟运行里。设置页那档仍是打开时的默认值。
 * 实时 / 预览 / 编辑三态共用同一个值——差别只在编辑态按等宽口径小 1px。
 */
export function zoomEditor(pageId: string, delta: number): void {
  const doc = docs.get(pageId);
  if (!doc || doc.block) return;
  const next = zoomFont(editorFontSizeOf(pageId), delta);
  if (next === editorFontSizeOf(pageId)) {
    // 两句分开写：i18n 的键是 t() 的字面量，三元会绕过英文表。
    toast(delta > 0 ? t('已经是最大字号 {n}px', { n: next }) : t('已经是最小字号 {n}px', { n: next }));
    return;
  }
  doc.fs = next;
  const host = hostOf(pageId);
  if (host) host.style.setProperty('--ed-fs', `${next}px`);
  repaintStatus();
  toast(t('字号 {n}px', { n: next }));
}

/** 复位到设置页那档：去掉这块面板的临时字号。 */
export function resetEditorZoom(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc) return;
  if (doc.fs === undefined) {
    toast(t('字号就是设置里那档'));
    return;
  }
  doc.fs = undefined;
  hostOf(pageId)?.style.removeProperty('--ed-fs');
  repaintStatus();
  toast(t('字号跟随设置：{n}px', { n: store.editorFontSize }));
}

/**
 * 整篇替换之后把光标放回原来的行号与列号。格式化会重排表格与缩进，逐字符映射反而会跑偏，
 * 行号 + 列号已经够用（ponytail: 不做字符级映射，够不到时才值得加 diff 级还原）。
 */
function cursorAfter(oldText: string, next: string, pos: number): { anchor: number } {
  const head = oldText.slice(0, pos);
  const line = head.split('\n').length;
  const col = pos - head.lastIndexOf('\n') - 1;
  const lines = next.split('\n');
  const at = Math.min(line, lines.length);
  const text = lines[at - 1] ?? '';
  const offset = lines.slice(0, at - 1).reduce((n, one) => n + one.length + 1, 0);
  return { anchor: offset + Math.min(col, text.length) };
}

/** 同一个入口按文件类型分派：JSON 重排缩进，Markdown 整理空白与表格。工具栏与面板菜单共用。 */
export function formatDocument(pageId: string, path: string): void {
  if (isJsonName(path)) formatJson(pageId);
  else formatMarkdownDoc(pageId);
}

/**
 * Markdown 格式化：只做不改语义的整理（空白、列表标记、表格对齐），见 `mdformat.ts`。
 * 与 JSON 那条一样，改完就落盘——格式化的结果本来就该在盘上，不是一份待确认的草稿。
 */
export function formatMarkdownDoc(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc?.view || doc.block) return;
  const text = doc.state.doc.toString();
  const next = formatMarkdown(text);
  if (next === text) {
    toast(t('已经是格式化过的样子'));
    return;
  }
  doc.view.dispatch({
    changes: { from: 0, to: doc.state.doc.length, insert: next },
    selection: cursorAfter(text, next, doc.state.selection.main.head),
    userEvent: 'input.format',
    scrollIntoView: true,
  });
  void save(pageId);
  toast(t('格式化完成'));
}

/**
 * JSON 格式化：`JSON.parse` 只用来判合法，重排走 `formatJsonText`——不重新序列化，
 * 大整数、`1.0`、`1e400`、重复键都原样留着。
 */
export function formatJson(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc || doc.block) return;
  const text = doc.state.doc.toString();
  try {
    JSON.parse(text);
  } catch (error) {
    // 解析失败只说事实，不写盘。
    const message = error instanceof Error ? error.message : String(error);
    toast(t('不是合法 JSON，文件没动：{msg}', { msg: message.replace(/^JSON\.parse: /, '').slice(0, 80) }));
    return;
  }
  const formatted = formatJsonText(text);
  if (formatted === text) {
    toast(t('已经是格式化过的样子'));
    return;
  }
  doc.view?.dispatch({
    changes: { from: 0, to: doc.state.doc.length, insert: formatted },
    selection: cursorAfter(text, formatted, doc.state.selection.main.head),
    userEvent: 'input.format',
    scrollIntoView: true,
  });
  doc.state = doc.view?.state ?? doc.state;
  void save(pageId);
  toast(t('格式化完成'));
}

/** 页面被关掉之后清掉它的文档状态：先补一次存盘，再销毁视图。 */
export function pruneEditors(alive: Set<string>): void {
  for (const id of [...docs.keys()]) if (!alive.has(id)) destroyEditor(id);
}

export function reloadEditor(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc) return;
  doc.ext = false;
  doc.save = 'idle';
  doc.error = undefined;
  // 重读一次 = 盘上的图也可能换了，缓存一律作废。
  forgetImages();
  void loadEditor(pageId, doc.path, true);
}

export function keepMine(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc) return;
  doc.ext = false;
  void save(pageId, true);
}

/**
 * 设置里的「字号 / 软换行」改了：已经开着的编辑页当场跟上，不用重开文件。
 * 字号走 :root 的 CSS 变量（`applySizes` 里写），这里只管换行这份扩展。
 */
export function applyEditorSettings(): void {
  for (const doc of docs.values()) {
    doc.view?.dispatch({ effects: wrapOf.reconfigure(wrapExtension()) });
  }
}

/* ============================== 冲突条 / 状态 ============================== */

function paintBanner(pageId: string): void {
  const pane = document.querySelector(`.pane[data-pane="${pageId}"]`);
  const doc = docs.get(pageId);
  if (!pane || !doc) return;
  const banner = pane.querySelector<HTMLElement>('.ed-banner');
  if (!banner) return;
  const failed = doc.save === 'failed' && !!doc.error;
  // 草稿先问：它比「磁盘被外部改动」更值得处理，恢复完再按外部改动的情况排。
  const draft = !failed && !!doc.draft;
  // 冲突（存盘被 mtime 挡下）与「开着时磁盘变了」是同一件事的两种时机，用同一条横幅。
  const moved = !failed && !draft && (doc.ext || (doc.save === 'failed' && doc.error === ''));
  banner.hidden = !failed && !draft && !moved;
  banner.classList.toggle('warn', moved || draft);
  if (draft) {
    banner.innerHTML =
      `<span class="i">${I.info}</span><span class="b"><b>${t('有一份没保存的草稿')}</b><span>${esc(fmtDate(doc.draft?.atMs ?? 0))} · ${esc(pretty(doc.path, store.home))}</span></span>` +
      `<span class="acts"><button class="pri" data-pact="ed-draft-restore">${t('恢复草稿')}</button><button data-pact="ed-draft-drop">${t('丢弃')}</button></span>`;
  } else if (moved) {
    const keep = dirtyOf(doc) ? `<button class="pri" data-pact="ed-keep">${t('保留我的')}</button>` : '';
    banner.innerHTML =
      `<span class="i">${I.info}</span><span class="b"><b>${t('这个文件在磁盘上被外部改动过')}</b><span>${esc(pretty(doc.path, store.home))}</span></span>` +
      `<span class="acts"><button data-pact="ed-reload">${t('载入磁盘')}</button>${keep}</span>`;
  } else if (failed) {
    const title = doc.tooLarge ? t('太长，不会自动保存') : doc.scratch ? t('自动保存失败') : t('存盘失败');
    banner.innerHTML = `<span class="i">${I.info}</span><span class="b"><b>${title}</b><span>${esc(doc.error ?? '')}</span></span>`;
  }
}

/** 同一个文件可能被两个工作区的编辑页同时开着：监听按引用计数收放。 */
const watching = new Map<string, number>();

function retainWatch(path: string): void {
  const count = watching.get(path) ?? 0;
  watching.set(path, count + 1);
  if (count === 0) void ipc.watch(path).catch(() => {});
}

function releaseWatch(path: string): void {
  const count = watching.get(path) ?? 0;
  if (count <= 1) {
    watching.delete(path);
    void ipc.unwatch(path).catch(() => {});
  } else {
    watching.set(path, count - 1);
  }
}

/**
 * 磁盘上的这一份变了（FSEvents 只报外部改动，本进程自己写的被 `IgnoreSelf` 挡掉了）。
 * 不自动重读：光标与滚动正在这儿，替用户换掉正文比留着旧内容更烦人；给一条横幅让他决定。
 *
 * 事件只是「有人碰过」，不等于正文变了：iCloud 重新落盘、别的工具只改了 mtime 都会报一次。
 * 所以到达后按正文核一遍，还是我们最后落盘的那份就只把 mtime 跟上，不弹横幅。
 */
export function editorFileChanged(path: string): void {
  for (const [pageId, doc] of docs) {
    if (doc.path === path && !doc.loading && !doc.block) void markExternal(pageId, doc);
  }
}

async function markExternal(pageId: string, doc: EditorDoc): Promise<void> {
  const saved = doc.saved;
  const file = await ipc.readText(doc.path).catch(() => null);
  // 读回来之前存过盘 / 换过文件：这一条已经过时，后面的事件会再说。
  if (docs.get(pageId) !== doc || doc.saved !== saved) return;
  if (file && file.text === saved && doc.mtime === file.mtimeMs) {
    // 盘上这份与读到的 mtime 都没动过：纯粹是别人摸了一下目录项。
    return;
  }
  if (file && file.text === saved) {
    // 正文没变、只有 mtime 被碰过：跟着盘上的 mtime 走，下一次存盘才不会自己撞自己。
    doc.mtime = file.mtimeMs;
    return;
  }
  doc.ext = true;
  // 同一目录里被编辑的常常是图：外部改动一到就把缓存作废，别拿几天前的字节继续画。
  forgetImages();
  paintBanner(pageId);
  repaintStatus();
}

/** 这一块编辑页的存盘状态，给底栏那枚状态点用；文字仍由 `editorStatus` 拼。 */
export function editorTone(page: Page): 'ok' | 'dirty' | 'bad' | '' {
  const doc = docs.get(page.id);
  if (!doc || doc.loading || doc.block) return '';
  if (doc.save === 'failed' || doc.ext) return 'bad';
  // 便签没有落盘那一刻：写着、或还有正文没写完，就是「脏」。
  if (doc.save === 'saving' || (doc.scratch && scratchPending()) || dirtyOf(doc)) return 'dirty';
  return 'ok';
}

/** 状态栏那一行：类型、编码、行数、光标位置、存盘状态。 */
export function editorStatus(page: Page): string {
  const doc = docs.get(page.id);
  if (!doc) return shellPageName(page);
  // 便签：没有编码 / 换行 / 存盘那些文件口径，只报类型、行数字数与自动保存状态。
  if (doc.scratch) {
    if (doc.loading) return `${t('便签')} · ${t('读取中')}`;
    if (doc.block) return `${t('便签')} · ${t('读不了')}`;
    const label = scratchLabel(doc.type ?? 'md');
    const saved = doc.tooLarge
      ? t('超过上限，不会自动保存')
      : doc.save === 'saving' || scratchPending()
        ? t('自动保存中…')
        : doc.save === 'failed'
          ? t('自动保存失败')
          : t('已自动保存');
    const lines = t('{n} 行', { n: doc.state.doc.lines });
    const chars = t('{n} 字', { n: charCount(doc.state.doc.toString()) });
    return `${label} · ${lines} · ${chars} · ${cursorText(doc.state)} · ${saved}`;
  }
  if (doc.loading) return `${baseName(doc.path)} · ${t('读取中')}`;
  if (doc.block) return `${baseName(doc.path)} · ${t(doc.block.kind === 'tooLarge' ? '太大，没有打开' : '读不了')}`;
  const name = baseName(doc.path);
  const kind = highlightKind(name);
  const label = t(kind ? HIGHLIGHT_LABEL[kind] : '纯文本');
  const eol = doc.eol === 'crlf' ? 'CRLF' : 'LF';
  const saved =
    doc.save === 'saving'
      ? t('保存中…')
      : doc.save === 'failed'
        ? t(doc.error === '' ? '停在外部改动上' : '存盘失败')
        : dirtyOf(doc)
          ? t('未保存')
          : doc.ext
            ? t('磁盘上已变')
            : t('已保存');
  const lines = t('{n} 行', { n: doc.state.doc.lines });
  const chars = t('{n} 字', { n: charCount(doc.state.doc.toString()) });
  // 面板内调过字号才写出来：它跟设置页那档不同，得让人知道为什么这块看着不一样。
  const size = doc.fs === undefined ? '' : ` · ${editorFontSizeOf(page.id)}px`;
  return `${label} · UTF-8${doc.bom ? t('（BOM）') : ''} · ${eol} · ${lines} · ${chars}${size} · ${cursorText(doc.state)} · ${saved}`;
}

/* ============================== 与 main 的接线 ============================== */

/** main 把「重画状态栏」和 toast 接进来：editor 不直接依赖外层渲染。 */
export const editorHooks = {
  repaint: () => {},
  toast: (_text: string) => {},
  /**
   * 本地链接的落点：编辑页只负责解析出路径，开在哪个面板区 / 交给哪个系统应用由 main 决定。
   * 默认空实现——单测 / 无主程序时不会把 IPC 拖进来。
   */
  openLocalPath: (_path: string) => {},
};

function repaintStatus(): void {
  editorHooks.repaint();
}

function toast(text: string): void {
  editorHooks.toast(text);
}

// 查找栏报「已替换 N 处」走同一个 toast；不反向依赖 editor，免得绕一个圈。
findHooks.toast = toast;
