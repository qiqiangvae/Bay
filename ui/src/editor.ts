import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  drawSelection,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { HighlightStyle, StreamLanguage, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { properties as propertiesMode } from '@codemirror/legacy-modes/mode/properties';
import { toml as tomlMode } from '@codemirror/legacy-modes/mode/toml';
import { tags } from '@lezer/highlight';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { findBar, findHooks, openFind } from './edsearch';
import { baseName, esc, pretty } from './format';
import { I } from './icons';
import { ipc } from './ipc';
import { tableField } from './mdtables';
import { paneChromeHTML } from './panehead';
import { store, toFsError, ws } from './state';
import { defaultEditorMode as modeFor, HIGHLIGHT_LABEL, highlightKind, isJsonName, isMarkdownName, type HighlightKind } from './textfile';
import type { EditorMode, Page, TextFile } from './types';
import { pageById, shellPageName } from './workspace';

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
  block?: EditorBlock;
  loading: boolean;
  /** 重建面板 DOM 前这块编辑器有没有焦点，回来时按它还原。 */
  wasFocused: boolean;
};

const docs = new Map<string, EditorDoc>();
const modeOf = new Compartment();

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
};

/** 正文与上次落盘不同 = 有没存的内容；还在读、读不进来的都不算。 */
function dirtyOf(doc: EditorDoc): boolean {
  return !doc.loading && !doc.block && doc.state.doc.toString() !== doc.saved;
}

function viewStateOf(doc: EditorDoc): EditorViewState {
  return { path: doc.path, mode: doc.mode, loading: doc.loading, block: doc.block, save: doc.save, error: doc.error, dirty: dirtyOf(doc) };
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

/** 工具区的内容：保存、Markdown 三段、JSON 一个格式化按钮，其余什么都没有。 */
function toolsInner(pageId: string, view: EditorViewState | undefined): string {
  // 读不进来 / 还在读的时候没有可用的工具：给按钮只会点了没反应。撑满与关闭不看文件状态，始终在。
  const usable = view && !view.loading && !view.block ? view : undefined;
  const name = usable ? baseName(usable.path) : '';
  const save = usable ? `<button class="pb-btn wide" data-pact="ed-save" title="保存 ⌘S"${usable.dirty ? '' : ' disabled'}>保存</button>` : '';
  const modeButton = (mode: EditorMode, label: string): string =>
    `<button data-pact="ed-mode" data-mode="${mode}" class="${usable?.mode === mode ? 'on' : ''}">${label}</button>`;
  const seg = usable && isMarkdownName(name)
    ? `<span class="seg ed-seg">${modeButton('edit', '编辑')}${modeButton('preview', '预览')}${modeButton('live', '实时')}</span>`
    : '';
  const format = usable && isJsonName(name) ? `<button class="pb-btn wide" data-pact="ed-format" title="格式化成 2 空格缩进">格式化</button>` : '';
  // 演示：Markdown 才给；与三态并列，但它是临时的窗口态，不写进 editorMode。
  const demo = usable && isMarkdownName(name) ? `<button class="pb-btn wide" data-pact="ed-demo" title="演示模式 ⌘⇧P">${I.pencil}演示</button>` : '';
  return `${save}${format}${seg}${demo}${paneChromeHTML(pageId)}<button class="pb-btn" data-pact="more" title="面板菜单">${I.more}</button>`;
}

/** 面板骨架。内容由 paintEditor 往 `.ed-host` 里挂 CodeMirror。 */
export function editorPaneHTML(page: Page): string {
  const doc = docs.get(page.id);
  const focused = ws().focused === page.id ? ' focused' : '';
  return `<section class="pane editor${focused}" data-pane="${page.id}">
      <div class="pathbar ed-bar">
        <div class="crumbs">${crumbHTML(page.path)}</div>
        <span class="ed-tools">${toolsInner(page.id, doc ? viewStateOf(doc) : undefined)}</span>
      </div>
      <div class="ed-banner" hidden></div>
      <div class="ed-host mono" data-edhost="${page.id}"></div>
    </section>`;
}

/* ============================== 挂载与绘制 ============================== */

function hostOf(pageId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-edhost="${pageId}"]`);
}

/** 工具区按文件类型出东西：换文件之后要重画这一小块，别整块重建（会连带 CodeMirror）。 */
function paintTools(pageId: string): void {
  const host = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"] .ed-tools`);
  const doc = docs.get(pageId);
  if (!host) return;
  host.innerHTML = toolsInner(pageId, doc ? viewStateOf(doc) : undefined);
}

/** 保存键只有「有没存的内容」时才可用。改一个字调一次，不整块重画工具区。 */
function paintSaveButton(pageId: string): void {
  const doc = docs.get(pageId);
  const button = document.querySelector<HTMLButtonElement>(`.pane[data-pane="${pageId}"] [data-pact="ed-save"]`);
  if (doc && button) button.disabled = !dirtyOf(doc);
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
    void loadEditor(pageId, page.path);
    return;
  }
  if (doc.loading || doc.block) {
    host.innerHTML = blockHTML(doc);
    paintBanner(pageId);
    return;
  }
  // 宿主里可能有「正在读…」那段占位，挂视图前先清干净。
  if (!doc.view) {
    host.replaceChildren();
    doc.view = new EditorView({ state: doc.state, parent: host });
  } else {
    if (doc.view.state !== doc.state) doc.view.setState(doc.state);
    host.replaceChildren(doc.view.dom);
  }
  host.classList.toggle('mono', doc.mode === 'edit');
  host.classList.toggle('readonly', doc.mode === 'preview');
  paintBanner(pageId);
  if (doc.wasFocused) {
    doc.wasFocused = false;
    doc.view.focus();
  }
}

/** 换文件 / 重新读盘：重建 EditorState（撤销栈从头开始，别把另一个文件的历史带过来）。 */
export async function loadEditor(pageId: string, path: string, force = false): Promise<void> {
  const existing = docs.get(pageId);
  if (existing && !force && existing.path === path && !existing.block) return;
  if (existing) {
    existing.view?.destroy();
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
    loading: true,
    wasFocused: false,
  };
  docs.set(pageId, doc);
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
  doc.saved = file.text;
  doc.eol = file.eol;
  doc.bom = file.bom;
  doc.mtime = file.mtimeMs;
  doc.loading = false;
  doc.state = EditorState.create({ doc: file.text, extensions: extensionsFor(doc, pageId) });
  paintTools(pageId);
  paintEditor(pageId);
  repaintStatus();
}

function blockHTML(doc: EditorDoc): string {
  if (doc.loading) return `<div class="ed-center"><span class="ed-note">正在读 ${esc(baseName(doc.path))}…</span></div>`;
  const block = doc.block;
  if (!block) return '';
  const title =
    block.kind === 'notText' ? '这个文件不能在编辑页里打开' : block.kind === 'tooLarge' ? '文件太大，编辑页不打开它' : '这个文件现在读不到';
  const hint =
    block.kind === 'notText'
      ? '前 8KB 里检测到二进制内容，或者它不是 UTF-8 文本。二进制塞进 WebView 只会把面板卡住。'
      : block.kind === 'tooLarge'
        ? '超过 2 MB 的文本不适合塞进编辑面板——要么用外部编辑器改，要么交给系统预览。'
        : esc(block.message);
  return `<div class="ed-center"><div class="ed-card">
      <div class="art">${I.sheet}</div>
      <h3>${title}</h3>
      <p>${hint}</p>
      <div class="acts">
        <button class="pb-btn wide pri" data-pact="ed-external">用默认应用打开</button>
        <button class="pb-btn wide" data-pact="ed-preview">快速预览</button>
      </div>
    </div></div>`;
}

/* ============================== CodeMirror 扩展 ============================== */

const HEADING_CLASS = ['cm-h1', 'cm-h2', 'cm-h3', 'cm-h4', 'cm-h5', 'cm-h6'];

type Entry = { from: number; to: number; deco: Decoration };

/** 把 markdown 的结构标记藏起来：光标所在行不藏（否则没法改那个标记）。 */
function buildDecorations(view: EditorView, rendered: boolean): DecorationSet {
  const entries: Entry[] = [];
  const state = view.state;
  const docOf = state.doc;
  const cursorLines = new Set<number>();
  if (!rendered) for (const range of state.selection.ranges) cursorLines.add(docOf.lineAt(range.head).number);
  // 预览态一律藏；实时态只留住光标所在行——那一行要看得到标记才好改。
  const keep = (pos: number): boolean => !rendered && cursorLines.has(docOf.lineAt(pos).number);
  const hide = (from: number, to: number): void => {
    if (to > from) entries.push({ from, to, deco: Decoration.replace({}) });
  };
  const mark = (from: number, to: number, cls: string): void => {
    if (to > from) entries.push({ from, to, deco: Decoration.mark({ class: cls }) });
  };
  const line = (pos: number, cls: string): void => {
    const start = docOf.lineAt(pos).from;
    entries.push({ from: start, to: start, deco: Decoration.line({ class: cls }) });
  };

  for (const range of view.visibleRanges) {
    syntaxTree(state).iterate({
      from: range.from,
      to: range.to,
      enter: (node) => {
        const name = node.name;
        const from = node.from;
        const to = node.to;
        if (/^ATXHeading[1-6]$/.test(name)) {
          line(from, HEADING_CLASS[Number(name.slice(-1)) - 1]);
          return true;
        }
        if (name === 'HeaderMark') {
          if (!keep(from)) {
            // 标记后面那个空格一起吃掉，否则标题左边多空一格。
            const next = to < docOf.length ? docOf.sliceString(to, to + 1) : '';
            hide(from, next === ' ' ? to + 1 : to);
          }
          return true;
        }
        if (name === 'EmphasisMark' || name === 'StrikethroughMark' || name === 'CodeMark' || name === 'LinkMark') {
          if (!keep(from)) hide(from, to);
          return true;
        }
        if (name === 'InlineCode') return mark(from, to, 'cm-code');
        if (name === 'StrongEmphasis') return mark(from, to, 'cm-strong');
        if (name === 'Emphasis') return mark(from, to, 'cm-em');
        if (name === 'Strikethrough') return mark(from, to, 'cm-strike');
        if (name === 'Link') return mark(from, to, 'cm-link');
        if (name === 'URL') {
          if (!keep(from)) hide(from, to);
          return true;
        }
        if (name === 'QuoteMark') {
          if (!keep(from)) hide(from, to);
          return true;
        }
        if (name === 'Blockquote') {
          const first = docOf.lineAt(from).number;
          const last = docOf.lineAt(Math.max(from, to - 1)).number;
          for (let n = first; n <= last; n++) line(docOf.line(n).from, 'cm-quote');
          return true;
        }
        if (name === 'FencedCode') {
          const first = docOf.lineAt(from).number;
          const last = docOf.lineAt(Math.max(from, to - 1)).number;
          for (let n = first; n <= last; n++) {
            const lineObj = docOf.line(n);
            const isMark = (n === first || n === last) && lineObj.text.trimStart().startsWith('```');
            // 标记行被藏起来时不画底色：块级收起要 StateField，这里不值得为一个空灰条上那套机制。
            if (isMark && !keep(lineObj.from)) continue;
            line(lineObj.from, isMark ? 'cm-fence-mark' : 'cm-fence');
          }
          return true;
        }
        if (name === 'CodeInfo') {
          if (!keep(from)) hide(from, to);
          return true;
        }
        if (name === 'HorizontalRule') {
          line(from, 'cm-rule');
          if (!keep(from)) hide(from, to);
          return true;
        }
        return undefined;
      },
    });
  }
  entries.sort((a, b) => a.from - b.from || a.to - b.to);
  return Decoration.set(
    entries.map((entry) => (entry.from === entry.to ? entry.deco.range(entry.from) : entry.deco.range(entry.from, entry.to))),
    true,
  );
}

function decorationPlugin(rendered: boolean) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view, rendered);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildDecorations(update.view, rendered);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

/** 只读形态（预览 / 演示）：标记全藏，可读不可改。 */
function readingExtension(): Extension {
  return [
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    decorationPlugin(true),
    tableField(true),
    EditorView.lineWrapping,
  ];
}

/** 形态相关的扩展：可编辑性、装饰、行号。换形态只 reconfigure 这一份。 */
function modeExtension(doc: EditorDoc): Extension {
  if (doc.mode === 'preview') return readingExtension();
  if (doc.mode === 'live' && isMarkdownName(doc.path)) {
    return [decorationPlugin(false), tableField(false), EditorView.lineWrapping];
  }
  return [lineNumbers(), highlightActiveLineGutter()];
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
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--syn-num)' },
  { tag: [tags.comment, tags.lineComment], color: 'var(--syn-com)', fontStyle: 'italic' },
  { tag: tags.heading, color: 'var(--syn-key)', fontWeight: '600' },
]);

/** properties 模式把值标成 `quote`，CM6 的 legacy 名映射表里没有这一项，不补就整段不着色。 */
const PROPERTIES = StreamLanguage.define({ ...propertiesMode, tokenTable: { quote: tags.string } });

/** 每种语法一份扩展，只建一次：颜色与形态无关，状态栏重画也不该再新建。 */
const HIGHLIGHT_EXT: Record<HighlightKind, Extension> = {
  md: markdown({ base: markdownLanguage }),
  json: json(),
  yaml: yaml(),
  toml: StreamLanguage.define(tomlMode),
  config: PROPERTIES,
};

function languageOf(name: string): Extension[] {
  const kind = highlightKind(name);
  return kind ? [HIGHLIGHT_EXT[kind]] : [];
}

function extensionsFor(doc: EditorDoc, pageId: string): Extension[] {
  return [
    history(),
    drawSelection(),
    highlightSelectionMatches(),
    syntaxHighlighting(DATA_HIGHLIGHT),
    EditorView.lineWrapping,
    keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      doc.state = update.state;
      paintSaveButton(pageId);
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
    languageOf(baseName(doc.path)),
    modeOf.of(modeExtension(doc)),
  ];
}

/* ============================== 存盘 ============================== */

/** `force` 只在冲突条上「保留我的」用：带 null 的 mtime 再写一次，别的入口都按当前 mtime 写。 */
export async function save(pageId: string, force = false): Promise<void> {
  const doc = docs.get(pageId);
  if (!doc || doc.block) return;
  const text = doc.state.doc.toString();
  if (!force && text === doc.saved) return;
  doc.save = 'saving';
  paintBanner(pageId);
  try {
    doc.mtime = await ipc.saveText(doc.path, text, doc.eol, doc.bom, force ? null : doc.mtime);
    doc.saved = text;
    doc.save = 'saved';
    doc.error = undefined;
  } catch (error) {
    const err = toFsError(error);
    doc.save = 'failed';
    doc.error = err.code === 'conflict' ? '' : err.message;
  }
  paintBanner(pageId);
  paintSaveButton(pageId);
  repaintStatus();
}

/** 关标签 / 关面板之前：把没落盘的正文补一次，别让人白改。 */
export function flushEditor(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc || doc.block) return;
  if (doc.state.doc.toString() === doc.saved) return;
  void save(pageId);
}

export function destroyEditor(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc) return;
  flushEditor(pageId);
  doc.view?.destroy();
  docs.delete(pageId);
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
  doc.view.dispatch({ effects: modeOf.reconfigure(on ? readingExtension() : modeExtension(doc)) });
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
  paintTools(pageId);
  repaintStatus();
}

/** JSON 格式化：解析得过才重排，解析不过一个字节都不动。 */
export function formatJson(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc || doc.block) return;
  const text = doc.state.doc.toString();
  let formatted: string;
  try {
    formatted = `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
  } catch (error) {
    // 解析失败只说事实，不写盘。
    const message = error instanceof Error ? error.message : String(error);
    toast(`不是合法 JSON，文件没动：${message.replace(/^JSON\.parse: /, '').slice(0, 80)}`);
    return;
  }
  if (formatted === text) {
    toast('已经是格式化过的样子');
    return;
  }
  doc.view?.dispatch({ changes: { from: 0, to: doc.state.doc.length, insert: formatted } });
  doc.state = (doc.view?.state ?? doc.state);
  void save(pageId);
  toast('格式化完成');
}

/** 关窗 / 退出之前：把每块编辑页还没落盘的正文各写一次，写完才放人走。 */
export async function flushEditors(): Promise<void> {
  await Promise.all(
    [...docs.entries()].filter(([, doc]) => dirtyOf(doc)).map(([pageId]) => save(pageId)),
  );
}

/** 页面被关掉之后清掉它的文档状态：先补一次存盘，再销毁视图。 */
export function pruneEditors(alive: Set<string>): void {
  for (const id of [...docs.keys()]) if (!alive.has(id)) destroyEditor(id);
}

export function reloadEditor(pageId: string): void {
  const doc = docs.get(pageId);
  if (!doc) return;
  void loadEditor(pageId, doc.path, true);
}

export function keepMine(pageId: string): void {
  void save(pageId, true);
}

/* ============================== 冲突条 / 状态 ============================== */

function paintBanner(pageId: string): void {
  const pane = document.querySelector(`.pane[data-pane="${pageId}"]`);
  const doc = docs.get(pageId);
  if (!pane || !doc) return;
  const banner = pane.querySelector<HTMLElement>('.ed-banner');
  if (!banner) return;
  const conflict = doc.save === 'failed' && doc.error === '';
  const failed = doc.save === 'failed' && !!doc.error;
  banner.hidden = !conflict && !failed;
  banner.classList.toggle('warn', conflict);
  if (conflict) {
    banner.innerHTML =
      `<span class="i">${I.info}</span><span class="b"><b>这个文件在磁盘上被外部改动过</b><span>${esc(pretty(doc.path, store.home))}</span></span>` +
      `<span class="acts"><button data-pact="ed-reload">载入磁盘</button><button class="pri" data-pact="ed-keep">保留我的</button></span>`;
  } else if (failed) {
    banner.innerHTML = `<span class="i">${I.info}</span><span class="b"><b>存盘失败</b><span>${esc(doc.error ?? '')}</span></span>`;
  }
}

/** 状态栏那一行：类型、编码、行数、存盘状态。 */
export function editorStatus(page: Page): string {
  const doc = docs.get(page.id);
  if (!doc) return shellPageName(page);
  if (doc.loading) return `${baseName(doc.path)} · 读取中`;
  if (doc.block) return `${baseName(doc.path)} · ${doc.block.kind === 'tooLarge' ? '太大，没有打开' : '读不了'}`;
  const name = baseName(doc.path);
  const kind = highlightKind(name);
  const label = kind ? HIGHLIGHT_LABEL[kind] : '纯文本';
  const eol = doc.eol === 'crlf' ? 'CRLF' : 'LF';
  const saved =
    doc.save === 'saving'
      ? '保存中…'
      : doc.save === 'failed'
        ? (doc.error === '' ? '停在外部改动上' : '存盘失败')
        : dirtyOf(doc)
          ? '未保存'
          : '已保存';
  return `${label} · UTF-8${doc.bom ? '（BOM）' : ''} · ${eol} · ${doc.state.doc.lines} 行 · ${saved}`;
}

/* ============================== 与 main 的接线 ============================== */

/** main 把「重画状态栏」和 toast 接进来：editor 不直接依赖外层渲染。 */
export const editorHooks = {
  repaint: () => {},
  toast: (_text: string) => {},
};

function repaintStatus(): void {
  editorHooks.repaint();
}

function toast(text: string): void {
  editorHooks.toast(text);
}

// 查找栏报「已替换 N 处」走同一个 toast；不反向依赖 editor，免得绕一个圈。
findHooks.toast = toast;
