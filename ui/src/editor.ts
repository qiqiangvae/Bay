import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import {
  EditorView,
  ViewPlugin,
  drawSelection,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { HighlightStyle, StreamLanguage, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { deleteMarkupBackward, insertNewlineContinueMarkup, markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { indentationMarkers } from '@replit/codemirror-indentation-markers';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { properties as propertiesMode } from '@codemirror/legacy-modes/mode/properties';
import { toml as tomlMode } from '@codemirror/legacy-modes/mode/toml';
import { tags } from '@lezer/highlight';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { findBar, findHooks, openFind } from './edsearch';
import { cursorText, flushFailures, type FlushFailure, type SaveOutcome } from './edpolicy';
import { baseName, esc, pretty } from './format';
import { t } from './i18n';
import { I } from './icons';
import { ipc } from './ipc';
import { markdownDecorations, pointerLineField } from './mddeco';
import { bytesToBase64, imageRef, pastedImage, type PastedImage } from './mdpaste';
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
  /** 磁盘上的这一份在打开之后被外部改过（不是我们自己写的——监听带 IgnoreSelf）。 */
  ext: boolean;
  block?: EditorBlock;
  loading: boolean;
  /** 重建面板 DOM 前这块编辑器有没有焦点，回来时按它还原。 */
  wasFocused: boolean;
};

const docs = new Map<string, EditorDoc>();
const modeOf = new Compartment();
const wrapOf = new Compartment();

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
  const save = usable
    ? `<button class="pb-btn wide" data-pact="ed-save" title="${t('保存 ⌘S')}"${usable.dirty ? '' : ' disabled'}>${t('保存')}</button>`
    : '';
  const modeButton = (mode: EditorMode, label: string): string =>
    `<button data-pact="ed-mode" data-mode="${mode}" class="${usable?.mode === mode ? 'on' : ''}">${label}</button>`;
  const seg = usable && isMarkdownName(name)
    ? `<span class="seg ed-seg">${modeButton('edit', t('编辑'))}${modeButton('preview', t('预览'))}${modeButton('live', t('实时'))}</span>`
    : '';
  const format = usable && isJsonName(name)
    ? `<button class="pb-btn wide" data-pact="ed-format" title="${t('格式化成 2 空格缩进')}">${t('格式化')}</button>`
    : '';
  // 演示：Markdown 才给；与三态并列，但它是临时的窗口态，不写进 editorMode。
  const demo = usable && isMarkdownName(name)
    ? `<button class="pb-btn wide" data-pact="ed-demo" title="${t('演示模式 ⌘⇧P')}">${t('演示')}</button>`
    : '';
  return `${save}${format}${seg}${demo}${paneChromeHTML(pageId)}<button class="pb-btn" data-pact="more" title="${t('面板菜单')}">${I.more}</button>`;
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
  // 盯着这个文件本身：外部改动要在面板里说出来，而不是等到按保存时撞上冲突。
  retainWatch(doc.path);
  doc.state = EditorState.create({ doc: file.text, extensions: extensionsFor(doc, pageId) });
  paintTools(pageId);
  paintEditor(pageId);
  repaintStatus();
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

function decorationPlugin(rendered: boolean, baseDir: string) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = markdownDecorations(view.state, view.visibleRanges, rendered, baseDir);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = markdownDecorations(update.view.state, update.view.visibleRanges, rendered, baseDir);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

/** 图片里的相对路径按「文件所在目录」展开。 */
function dirOf(path: string): string {
  const at = path.lastIndexOf('/');
  return at <= 0 ? '/' : path.slice(0, at);
}

/**
 * 编辑态要吃的那几个键：Tab 缩进（不吞 Tab 就没法缩列表 / 代码），
 * markdown 里再加回车续列表与退格删标记。`Prec.high` 是为了压过 defaultKeymap 的 Enter。
 */
function editKeymap(doc: EditorDoc): Extension {
  const bindings = [
    indentWithTab,
    ...(isMarkdownName(doc.path)
      ? [
          { key: 'Enter', run: insertNewlineContinueMarkup },
          { key: 'Backspace', run: deleteMarkupBackward },
        ]
      : []),
  ];
  return Prec.high(keymap.of(bindings));
}

/** 只读形态（预览 / 演示）：标记全藏，可读不可改。 */
function readingExtension(doc: EditorDoc): Extension {
  return [
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    decorationPlugin(true, dirOf(doc.path)),
    tableField(true),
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
    return [decorationPlugin(false, dirOf(doc.path)), tableField(false), editKeymap(doc)];
  }
  return [lineNumbers(), highlightActiveLineGutter(), indentGuides(doc.path), editKeymap(doc)];
}

/**
 * 贴图：剪贴板里只有一张图时，图落进同级的隐藏目录（`abc.md` → `.abc/`），正文插一行相对引用。
 *
 * 有文字就交回 CodeMirror 照旧贴文字——图只是附带的东西时，不该改掉用户明确要贴的字。
 * markdown 才有这个约定：纯文本文件贴图不悄悄多出一个目录。
 */
function pasteImageExtension(doc: EditorDoc): Extension {
  return EditorView.domEventHandlers({
    paste: (event, view) => {
      const data = event.clipboardData;
      if (!data || view.state.readOnly) return false;
      if ((data.getData('text/plain') ?? '').trim()) return false;
      const image = pastedImage(data.items);
      if (!image) return false;
      event.preventDefault();
      void insertPastedImage(doc, view, image);
      return true;
    },
  });
}

async function insertPastedImage(doc: EditorDoc, view: EditorView, image: PastedImage): Promise<void> {
  try {
    const bytes = new Uint8Array(await image.file.arrayBuffer());
    const rel = await ipc.savePastedImage(doc.path, bytesToBase64(bytes), image.ext);
    // 等盘上写完这会儿，面板可能已经换文件 / 关掉了。
    if (!view.dom.isConnected) return;
    const { from, to } = view.state.selection.main;
    const head = view.state.doc.lineAt(from);
    const end = view.state.doc.lineAt(to);
    // 前后都是半行文字时补空行，让图自己占一段；已经独占一行就不加。
    const lead = view.state.sliceDoc(head.from, from).trim() ? '\n\n' : '';
    const tail = view.state.sliceDoc(to, end.to).trim() ? '\n\n' : '';
    const insert = `${lead}${imageRef(rel)}${tail}`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      userEvent: 'input.paste',
      scrollIntoView: true,
    });
    view.focus();
  } catch (error) {
    toast(t('贴图失败：{msg}', { msg: toFsError(error).message }));
  }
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

function wrapExtension(): Extension {
  return store.editorWrap ? EditorView.lineWrapping : [];
}

function extensionsFor(doc: EditorDoc, pageId: string): Extension[] {
  return [
    history(),
    drawSelection(),
    pointerLineField,
    highlightSelectionMatches(),
    syntaxHighlighting(DATA_HIGHLIGHT),
    wrapOf.of(wrapExtension()),
    keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
    EditorView.updateListener.of((update) => {
      // 光标移动也要跟：状态区的「行:列」读的就是这份坐标。
      if (!update.docChanged && !update.selectionSet) return;
      doc.state = update.state;
      if (update.docChanged) paintSaveButton(pageId);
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
    ...(isMarkdownName(baseName(doc.path)) ? [pasteImageExtension(doc)] : []),
    modeOf.of(modeExtension(doc)),
  ];
}

/* ============================== 存盘 ============================== */

/** `force` 只在冲突条上「保留我的」用：带 null 的 mtime 再写一次，别的入口都按当前 mtime 写。 */
export async function save(pageId: string, force = false): Promise<SaveOutcome> {
  const doc = docs.get(pageId);
  if (!doc || doc.block) return 'skipped';
  const text = doc.state.doc.toString();
  if (!force && text === doc.saved) return 'skipped';
  doc.save = 'saving';
  paintBanner(pageId);
  try {
    doc.mtime = await ipc.saveText(doc.path, text, doc.eol, doc.bom, force ? null : doc.mtime);
    doc.saved = text;
    doc.save = 'saved';
    doc.error = undefined;
    doc.ext = false;
  } catch (error) {
    const err = toFsError(error);
    doc.save = 'failed';
    doc.error = err.code === 'conflict' ? '' : err.message;
  }
  paintBanner(pageId);
  paintSaveButton(pageId);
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
  flushEditor(pageId);
  releaseWatch(doc.path);
  doc.view?.destroy();
  docs.delete(pageId);
}

/**
 * 关面板 / 删面板区 / 删工作区 / 退出之前：把这些文档补存一遍，**等结果**。
 * 返回没写成的那些；非空表示调用方必须原地不动，否则那段正文就没了。
 * `pageIds` 传 null 表示全部（退出与整块删除用）。
 */
export async function flushBeforeClose(pageIds: readonly string[] | null): Promise<FlushFailure[]> {
  const targets = [...docs.entries()].filter(
    ([pageId, doc]) => (pageIds === null || pageIds.includes(pageId)) && dirtyOf(doc),
  );
  const results = await Promise.all(
    targets.map(async ([pageId, doc]) => ({ path: doc.path, outcome: await save(pageId) })),
  );
  return flushFailures(results);
}

export function flushBeforeQuit(): Promise<FlushFailure[]> {
  return flushBeforeClose(null);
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
    toast(t('不是合法 JSON，文件没动：{msg}', { msg: message.replace(/^JSON\.parse: /, '').slice(0, 80) }));
    return;
  }
  if (formatted === text) {
    toast(t('已经是格式化过的样子'));
    return;
  }
  doc.view?.dispatch({ changes: { from: 0, to: doc.state.doc.length, insert: formatted } });
  doc.state = (doc.view?.state ?? doc.state);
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
  // 冲突（存盘被 mtime 挡下）与「开着时磁盘变了」是同一件事的两种时机，用同一条横幅。
  const moved = !failed && (doc.ext || (doc.save === 'failed' && doc.error === ''));
  banner.hidden = !failed && !moved;
  banner.classList.toggle('warn', moved);
  if (moved) {
    const keep = dirtyOf(doc) ? `<button class="pri" data-pact="ed-keep">${t('保留我的')}</button>` : '';
    banner.innerHTML =
      `<span class="i">${I.info}</span><span class="b"><b>${t('这个文件在磁盘上被外部改动过')}</b><span>${esc(pretty(doc.path, store.home))}</span></span>` +
      `<span class="acts"><button data-pact="ed-reload">${t('载入磁盘')}</button>${keep}</span>`;
  } else if (failed) {
    banner.innerHTML = `<span class="i">${I.info}</span><span class="b"><b>${t('存盘失败')}</b><span>${esc(doc.error ?? '')}</span></span>`;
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
 */
export function editorFileChanged(path: string): void {
  for (const [pageId, doc] of docs) {
    if (doc.path !== path || doc.loading || doc.block) continue;
    doc.ext = true;
    paintBanner(pageId);
    repaintStatus();
  }
}

/** 状态栏那一行：类型、编码、行数、光标位置、存盘状态。 */
export function editorStatus(page: Page): string {
  const doc = docs.get(page.id);
  if (!doc) return shellPageName(page);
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
  return `${label} · UTF-8${doc.bom ? t('（BOM）') : ''} · ${eol} · ${lines} · ${cursorText(doc.state)} · ${saved}`;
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
