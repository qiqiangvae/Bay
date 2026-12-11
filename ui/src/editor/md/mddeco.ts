import { StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { t } from '../../i18n';
import { destOf } from './markdown';
import { imageDataUrl, imagePathOf, resolveImagePath } from './mdimg';
import { frontMatterBlock } from './mdfront';
import { codeHeader, copyText, langLabel } from './mdcopy';
import { openImageZoom } from './mdzoom';

/**
 * markdown 的标记怎么收：只判断「这颗标记要不要露」，其余一律收起来。
 *
 * 标记不删字符，只把字号收到 0（样式见 style.css 的 `.cm-mark-hidden`）——这样光标
 * 能停进标记里继续改它，收起/展开也不牵动位置映射。
 *
 * 两种粒度：
 * - 行内标记（`**`、反引号、链接的括号、URL、代码围栏的语言名）只看自己那一小段：
 *   光标压住才露，压在正文里时整行照样是渲染过的样子；
 * - 行级标记（`#`、`>`、分隔线、front matter）看整行，否则改标题级别要对着看不见的 `#` 摸。
 *
 * 三处例外走整块 / 整行：图片（含指向本地图片文件的链接与 `<img>` 标签）、任务清单的勾选框、
 * 列表的圆点——它们把一段标记换成一个控件，控件里放不进光标，所以「光标在这一行」就露回源码。
 * 图片多留一手：源码露出来的同时图照旧画在下面（只是一行字的位移），换掉图会让下面整段上下跳。
 */

const HEADING_CLASS = ['cm-h1', 'cm-h2', 'cm-h3', 'cm-h4', 'cm-h5', 'cm-h6'];

/**
 * 鼠标点下时记下那一行：点一下先把这一行的标记露出来，方便改格式；
 * 一打字、或改用键盘移动光标，就收回去——所以写的时候还是行内即时渲染。
 */
export const pointerLineField = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    if (tr.docChanged) return null;
    if (!tr.selection) return value;
    if (!tr.isUserEvent('select.pointer')) return null;
    return tr.state.doc.lineAt(tr.selection.main.head).number;
  },
});

/** 只算看得见的那几段：视口里没有的东西不必出装饰。 */
export type VisibleRange = { from: number; to: number };

type Entry = { from: number; to: number; deco: Decoration };

/** 整行隐藏用：`<img width="50%">` 这类要按属性的写法算。 */
type HtmlImage = { src: string; width: string; height: string; align: 'left' | 'center' | 'right' | null };

/** `<img src=… width=… align=…>`：只认这一种标签，别的 HTML 原样留着。 */
function htmlImage(raw: string): HtmlImage | null {
  if (!/^<img\b/i.test(raw)) return null;
  const attr = (name: string): string => {
    const hit = new RegExp(`${name}=("[^"]*"|'[^']*'|[^\\s>]+)`, 'i').exec(raw);
    return hit ? hit[1].replace(/^["']|["']$/g, '') : '';
  };
  const src = attr('src');
  if (!src) return null;
  const align = attr('align').toLowerCase();
  return {
    src,
    width: attr('width'),
    height: attr('height'),
    align: align === 'left' || align === 'center' || align === 'right' ? align : null,
  };
}

/** 图片换成真图：本地文件读成 data URL，读不到 / 不是本地文件就退成一枚说明。 */
class ImageWidget extends WidgetType {
  constructor(
    readonly path: string | null,
    readonly alt: string,
    readonly raw: string,
    readonly width = '',
    readonly height = '',
    readonly align: 'left' | 'center' | 'right' | null = null,
    /** 源码露出来时图挪到行下面，得按块排；行内那种仍是行内块。 */
    readonly block = false,
  ) {
    super();
  }

  override eq(other: ImageWidget): boolean {
    return (
      other.path === this.path &&
      other.alt === this.alt &&
      other.raw === this.raw &&
      other.width === this.width &&
      other.height === this.height &&
      other.align === this.align &&
      other.block === this.block
    );
  }

  override toDOM(): HTMLElement {
    const box = document.createElement('span');
    box.className = this.block ? 'cm-mdimg block' : 'cm-mdimg';
    if (this.align) {
      box.classList.add('aligned');
      box.style.textAlign = this.align;
    }
    // 外链（http / data）不替用户去取：一张笔记里的图不该带来网络请求。
    if (!this.path) {
      box.classList.add('broken');
      box.textContent = t('图片：{name}', { name: this.alt || this.raw });
      return box;
    }
    const img = document.createElement('img');
    img.alt = this.alt;
    if (this.width) img.style.width = /^\d+$/.test(this.width) ? `${this.width}px` : this.width;
    if (this.height) img.style.height = /^\d+$/.test(this.height) ? `${this.height}px` : this.height;
    if (this.height) img.style.maxHeight = this.height;
    void imageDataUrl(this.path).then((url) => {
      if (!url) {
        box.classList.add('broken');
        box.textContent = t('图片：{name}', { name: this.alt || fileName(this.path ?? '') });
        return;
      }
      img.src = url;
      img.title = t('尺寸与对齐写在 <img src width height align>');
      // 放大浮层的名字：alt 优先，没写 alt 就用文件名，再退原始地址。
      box.dataset.mdZoom = this.alt || fileName(this.path ?? '') || this.raw;
      // 包一层是为了让「⌘ 点击放大」贴着图本身：`<img align>` 那种整块占满一行时，
      // 提示不能飘到行尾去。
      const pic = document.createElement('span');
      pic.className = 'cm-mdimg-pic';
      const hint = document.createElement('span');
      hint.className = 'cm-mdimg-hint';
      hint.textContent = t('⌘ 点击放大');
      pic.append(img, hint);
      box.classList.add('loaded');
      box.prepend(pic);
    });
    return box;
  }

  /** 点击交给 CodeMirror（把光标放到这一行），控件自己不拦事件。 */
  override ignoreEvent(): boolean {
    return false;
  }
}

/**
 * 图片的放大入口：三个渲染态都只认 ⌘ / ⌃ 点击。普通点击不拦——实时态还要靠它放光标。
 *
 * 分两步：mousedown 只把 CodeMirror 的「放光标」拦下来（修饰键点击不该顺手挪光标），
 * 真正的浮层等 click 再开——在 mousedown 里换出一层新界面，pointerup 后的 click 可能落到
 * 刚出现的浮层按钮上。
 */
export function imageZoomExtension(): Extension {
  const pictureOf = (target: EventTarget | null): { box: HTMLElement; picture: HTMLImageElement } | null => {
    const box = (target as HTMLElement | null)?.closest<HTMLElement>('.cm-mdimg.loaded');
    const picture = box?.querySelector('img');
    return box && picture?.src ? { box, picture } : null;
  };
  const isZoomClick = (event: MouseEvent): boolean => event.button === 0 && (event.metaKey || event.ctrlKey);
  return EditorView.domEventHandlers({
    mousedown: (event) => {
      if (!isZoomClick(event) || !pictureOf(event.target)) return false;
      event.preventDefault();
      return true;
    },
    click: (event) => {
      if (!isZoomClick(event)) return false;
      const hit = pictureOf(event.target);
      if (!hit) return false;
      event.preventDefault();
      openImageZoom(
        hit.picture.currentSrc || hit.picture.src,
        hit.box.dataset.mdZoom ?? '',
        hit.picture.naturalWidth,
        hit.picture.naturalHeight,
      );
      return true;
    },
  });
}

/** 任务清单的方框：实时态点一下改 `[ ]` / `[x]`；预览态只读。 */
class TaskWidget extends WidgetType {
  constructor(
    readonly done: boolean,
    readonly from: number,
    readonly to: number,
    readonly live: boolean,
  ) {
    super();
  }

  override eq(other: TaskWidget): boolean {
    return other.done === this.done && other.from === this.from && other.to === this.to && other.live === this.live;
  }

  override toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('span');
    box.className = `cm-task${this.done ? ' done' : ''}${this.live ? ' live' : ''}`;
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(this.done));
    box.setAttribute('aria-label', t(this.done ? '标记为未完成' : '标记为已完成'));
    box.title = t(this.done ? '标记为未完成' : '标记为已完成');
    if (!this.live) {
      box.setAttribute('aria-disabled', 'true');
      return box;
    }
    // 按下不抢焦点、不移动光标：勾一下只改源码里那三个字符，撤销是一步。
    box.addEventListener('mousedown', (event) => event.preventDefault());
    box.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const text = this.done ? '[ ]' : '[x]';
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: text },
        userEvent: 'input.toggleTask',
      });
      view.focus();
    });
    return box;
  }

  /** 控件自己处理点击，别让 CodeMirror 再把光标挪进来。 */
  override ignoreEvent(): boolean {
    return true;
  }
}

/**
 * 代码围栏那一行的代码头：左语言名、右复制。
 *
 * 围栏两行本来就被藏了字、空占一行，这里把它改成一条低对比的代码头；点空白处回源码
 * （把光标放到围栏行），点复制只把正文写进剪贴板、不出 toast。
 */
class CodeHeaderWidget extends WidgetType {
  constructor(
    readonly lang: string,
    readonly body: string,
    readonly from: number,
    readonly empty: boolean,
  ) {
    super();
  }

  override eq(other: CodeHeaderWidget): boolean {
    return other.lang === this.lang && other.body === this.body && other.from === this.from && other.empty === this.empty;
  }

  override toDOM(view: EditorView): HTMLElement {
    const head = document.createElement('span');
    head.className = 'cm-code-header';
    if (this.lang) {
      const lang = document.createElement('span');
      lang.className = 'lang';
      lang.textContent = langLabel(this.lang);
      lang.title = this.lang;
      head.append(lang);
    }
    if (!this.empty) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'copy';
      copy.textContent = t('复制');
      copy.title = t('复制这段代码');
      copy.setAttribute('aria-label', t('复制这段代码'));
      const label = t('复制');
      const done = t('已复制');
      const failed = t('复制失败');
      let timer = 0;
      copy.addEventListener('mousedown', (event) => event.preventDefault());
      copy.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        void copyText(this.body).then((ok) => {
          copy.textContent = ok ? done : failed;
          window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            copy.textContent = label;
          }, 1200);
        });
      });
      head.append(copy);
    }
    head.addEventListener('mousedown', (event) => {
      if ((event.target as HTMLElement | null)?.closest('button')) return;
      event.preventDefault();
      view.dispatch({ selection: { anchor: this.from }, scrollIntoView: true });
      view.focus();
    });
    return head;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** 列表的圆点。`- [ ]` 这种任务行由勾选框当标记，圆点换成零宽的占位。 */
class BulletWidget extends WidgetType {
  constructor(readonly silent: boolean) {
    super();
  }

  override eq(other: BulletWidget): boolean {
    return other.silent === this.silent;
  }

  override toDOM(): HTMLElement {
    const dot = document.createElement('span');
    dot.className = this.silent ? 'cm-md-bullet silent' : 'cm-md-bullet';
    dot.setAttribute('aria-hidden', 'true');
    if (!this.silent) dot.textContent = '•';
    return dot;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/**
 * `![文字](地址 "标题")` 与 `[文字](地址)` 的拆法：`lead` 是文字的起点（`![` 之后是 2，`[` 之后是 1）。
 * 地址交给 `destOf`：`(<带空格的路径>)` 与 `地址 "标题"` 都在那里处理。
 */
function linkParts(raw: string, lead: number): { label: string; url: string } {
  const close = raw.lastIndexOf(']');
  const open = raw.lastIndexOf('](');
  const label = close > lead ? raw.slice(lead, close) : '';
  const body = open > 0 ? raw.slice(open + 2, raw.endsWith(')') ? raw.length - 1 : raw.length) : '';
  return { label, url: destOf(body) };
}

/** 运行期解析用的引用式链接标签：`[文字][ref]` 尾段那个 `ref`。 */
function refLabel(raw: string): string {
  const at = raw.indexOf('][');
  if (at >= 0) return raw.slice(at + 2, raw.endsWith(']') ? raw.length - 1 : raw.length).trim();
  return raw.slice(1, raw.indexOf(']') >= 0 ? raw.indexOf(']') : raw.length).trim();
}

function fileName(path: string): string {
  const at = path.lastIndexOf('/');
  return at < 0 ? path : path.slice(at + 1);
}



export function markdownDecorations(
  state: EditorState,
  ranges: readonly VisibleRange[],
  rendered: boolean,
  baseDir: string | null,
): DecorationSet {
  const entries: Entry[] = [];
  const doc = state.doc;
  const front = frontMatterBlock(state);

  // 只看「光标在哪一行」（多光标各算各的），不看选区跨了几行：拖选经过的三段里，
  // 只有光标那一行露标记，其余照旧是渲染过的样子——否则拉一次选，整篇都翻成源码。
  const cursorLines = new Set<number>();
  if (!rendered) for (const range of state.selection.ranges) cursorLines.add(doc.lineAt(range.head).number);
  const selecting = state.selection.ranges.some((range) => !range.empty);
  const pointerLine = state.field(pointerLineField, false) ?? null;
  /** 行级标记：光标在这一行就露。 */
  const lineOpen = (pos: number): boolean => !rendered && cursorLines.has(doc.lineAt(pos).number);
  /** 行内标记：光标压住哪颗露哪颗；有选区时退成「光标那一行整行露」；鼠标刚点下的那一行也整行露。 */
  const markOpen = (from: number, to: number): boolean => {
    if (rendered) return false;
    if (pointerLine !== null && doc.lineAt(from).number === pointerLine) return true;
    if (selecting) return cursorLines.has(doc.lineAt(from).number);
    return state.selection.ranges.some((range) => range.head >= from && range.head <= to);
  };
  /**
   * 行内元素里「可读正文」的范围：链接是方括号里那段文字，强调 / 行内代码是两颗标记之间。
   * 认不出容器的返回 null，那颗标记仍按自己那一小段算。
   */
  const contentOf = (parent: { name: string; from: number; to: number }, markLen: number): { from: number; to: number } | null => {
    if (parent.name === 'Link' || parent.name === 'Image') {
      const close = doc.sliceString(parent.from, parent.to).indexOf(']');
      return close < 0 ? null : { from: parent.from + 1, to: parent.from + close };
    }
    if (parent.name === 'Autolink') return { from: parent.from + 1, to: parent.to - 1 };
    if (/^(Emphasis|StrongEmphasis|Strikethrough|InlineCode)$/.test(parent.name)) {
      return { from: parent.from + markLen, to: parent.to - markLen };
    }
    return null;
  };
  /**
   * 行内元素的源码什么时候露：光标压在这个元素上（正文之外，含两端贴边）就整段露，压进正文中间就只留渲染样子。
   * 只看「压住的那半颗」会把 `[123]` 显示成 `123]`——成对的标记要么一起露，要么一起收。
   */
  const elementOpen = (parent: { from: number; to: number }, content: { from: number; to: number }): boolean => {
    if (rendered) return false;
    if (pointerLine !== null && doc.lineAt(parent.from).number === pointerLine) return true;
    if (selecting) return cursorLines.has(doc.lineAt(parent.from).number);
    return state.selection.ranges.some(
      (range) => range.head >= parent.from && range.head <= parent.to && !(range.head > content.from && range.head < content.to),
    );
  };
  /** 行内标记：同属一个元素时一起露 / 一起收；认不出元素才退回「压住哪颗露哪颗」。 */
  const inlineMarkerOpen = (parent: { name: string; from: number; to: number } | null, from: number, to: number, markLen: number): boolean => {
    const content = parent ? contentOf(parent, markLen) : null;
    return parent && content ? elementOpen(parent, content) : markOpen(from, to);
  };
  /** 整块控件（图片 / 勾选框 / 圆点）只在光标不在这一行时才换上去，否则那一行没法改。 */
  const blockOpen = (from: number): boolean => {
    if (rendered) return false;
    const line = doc.lineAt(from).number;
    if (cursorLines.has(line)) return true;
    return pointerLine !== null && pointerLine === line;
  };
  /** 露源码时把图挂到这一行末尾（块级排，落在源码行下面）：图留在原处，别让下面整段跟着上下跳。 */
  const keptLineEnds = new Set<number>();
  const keepImage = (to: number, widget: ImageWidget): void => {
    const lineObj = doc.lineAt(to);
    if (keptLineEnds.has(lineObj.from)) return;
    keptLineEnds.add(lineObj.from);
    entries.push({ from: lineObj.to, to: lineObj.to, deco: Decoration.widget({ widget, side: 1 }) });
  };
  /** 正在改这个代码块：光标（或刚点下的那一行）落在块里，两条围栏跟着语言一起露出来。 */
  const fenceLines = new Set<number>();
  const inBlock = (first: number, last: number): boolean => {
    if (rendered) return false;
    for (const n of cursorLines) if (n >= first && n <= last) return true;
    return pointerLine !== null && pointerLine >= first && pointerLine <= last;
  };

  const marker = (from: number, to: number, open: boolean): void => {
    if (to > from) entries.push({ from, to, deco: Decoration.mark({ class: open ? 'cm-mark-open' : 'cm-mark-hidden' }) });
  };
  const mark = (from: number, to: number, cls: string, attrs?: Record<string, string>): void => {
    if (to > from) entries.push({ from, to, deco: Decoration.mark({ class: cls, attributes: attrs }) });
  };
  const line = (pos: number, cls: string): void => {
    entries.push({ from: doc.lineAt(pos).from, to: doc.lineAt(pos).from, deco: Decoration.line({ class: cls }) });
  };

  for (const range of ranges) {
    syntaxTree(state).iterate({
      from: range.from,
      to: range.to,
      enter: (node) => {
        const name = node.name;
        const from = node.from;
        const to = node.to;
        // front matter 整块由 `frontMatterField` 换成属性卡：里面的节点一个都别装饰，否则
        // `#`、`---` 会跟卡片争同一行。
        if (front && from >= front.from && to <= front.to) return false;
        if (/^ATXHeading[1-6]$/.test(name)) {
          line(from, HEADING_CLASS[Number(name.slice(-1)) - 1]);
          return true;
        }
        if (/^SetextHeading[12]$/.test(name)) {
          line(from, HEADING_CLASS[name.endsWith('1') ? 0 : 1]);
          return true;
        }
        if (name === 'HeaderMark') {
          // 标记后面那个空格一起吃掉，否则标题左边多空一格。
          const next = to < doc.length ? doc.sliceString(to, to + 1) : '';
          marker(from, next === ' ' ? to + 1 : to, lineOpen(from));
          return true;
        }
        if (name === 'Image') {
          // 整张图换成一个控件；光标进这一行时源码露出来，图挪到行下面继续画。
          const raw = doc.sliceString(from, to);
          if (!raw.startsWith('![')) return false;
          const { label: alt, url } = linkParts(raw, 2);
          if (!url) {
            // 引用式图片（`![alt][ref]`）：地址不在这一处，画不出图；留成链接样式，标签由 LinkLabel 收起。
            mark(from, to, 'cm-link', { 'data-md-ref': refLabel(raw) });
            return true;
          }
          const picture = (block: boolean): ImageWidget =>
            new ImageWidget(resolveImagePath(url, baseDir), alt, url, '', '', null, block);
          if (blockOpen(from)) {
            marker(from, to, true);
            keepImage(to, picture(true));
            return false;
          }
          entries.push({ from, to, deco: Decoration.replace({ widget: picture(false) }) });
          return false;
        }
        if (name === 'HTMLBlock' || name === 'HTMLTag') {
          // `<img src=…>` 是 markdown 里唯一能写尺寸与对齐的写法：认它，其余 HTML 原样留着。
          const raw = doc.sliceString(from, to);
          const image = htmlImage(raw);
          if (!image) return name === 'HTMLBlock' ? false : undefined;
          const picture = (block: boolean): ImageWidget =>
            new ImageWidget(resolveImagePath(image.src, baseDir), '', image.src, image.width, image.height, image.align, block);
          if (blockOpen(from)) {
            marker(from, to, true);
            keepImage(to, picture(true));
            return false;
          }
          entries.push({ from, to, deco: Decoration.replace({ widget: picture(false) }) });
          return false;
        }
        if (name === 'TaskMarker') {
          if (blockOpen(from)) {
            mark(from, to, 'cm-task-mark');
            return false;
          }
          entries.push({
            from,
            to,
            deco: Decoration.replace({
              widget: new TaskWidget(/[xX]/.test(doc.sliceString(from, to)), from, to, !rendered),
            }),
          });
          return false;
        }
        if (name === 'ListMark') {
          const raw = doc.sliceString(from, to);
          // 有序列表保留数字（`1.` 是内容的一部分），只换成等比字形，不再当纯源码看。
          if (/\d/.test(raw)) {
            mark(from, to, 'cm-list-num');
            return false;
          }
          // 圆点连同后面那个空格一起换成控件；任务行把圆点让给勾选框。
          const next = to < doc.length ? doc.sliceString(to, to + 1) : '';
          const task = /^ ?\[[ xX]\]/.test(doc.sliceString(to, Math.min(doc.length, to + 4)));
          if (markOpen(from, to)) {
            marker(from, to, true);
            return false;
          }
          entries.push({
            from,
            to: next === ' ' ? to + 1 : to,
            deco: Decoration.replace({ widget: new BulletWidget(task) }),
          });
          return false;
        }
        if (name === 'LinkReference') {
          // 定义行（`[ref]: 地址`）不是正文：整行收起，光标在这一行或点一下才露源码。
          if (lineOpen(from)) return false;
          marker(from, to, false);
          return false;
        }
        if (name === 'LinkLabel') {
          // `[文字][ref]` 的引用段、`[ref]:` 的标签：收起，只留可读的那段文字。
          marker(from, to, inlineMarkerOpen(node.node.parent, from, to, 0));
          return false;
        }
        if (name === 'LinkTitle') {
          // `[文字](地址 "标题")` 的标题：预览里不该把 `"标题"` 漏在正文里。
          marker(from, to, inlineMarkerOpen(node.node.parent, from, to, 0));
          return false;
        }
        if (name === 'EmphasisMark' || name === 'StrikethroughMark' || name === 'CodeMark' || name === 'LinkMark') {
          // 围栏上的 ``` 跟着整块走（见 FencedCode）：正在改代码就把两条围栏摆出来。
          marker(from, to, fenceLines.has(doc.lineAt(from).number) || inlineMarkerOpen(node.node.parent, from, to, to - from));
          return true;
        }
        if (name === 'InlineCode') return mark(from, to, 'cm-code');
        if (name === 'StrongEmphasis') return mark(from, to, 'cm-strong');
        if (name === 'Emphasis') return mark(from, to, 'cm-em');
        if (name === 'Strikethrough') return mark(from, to, 'cm-strike');
        if (name === 'Autolink') {
          // `<https://…>`：整段是可点的链接，尖括号照旧收起。
          mark(from, to, 'cm-link', { 'data-md-href': destOf(doc.sliceString(from, to)) });
          return true;
        }
        if (name === 'Link') {
          const raw = doc.sliceString(from, to);
          const { label, url } = linkParts(raw, 1);
          // 指向本地图片文件的链接跟 `![]()` 一样画成图：漏写 `!` 的文档不该只剩一行文字。
          const image = imagePathOf(url, baseDir);
          if (image === null) {
            // 引用式链接（`[文字][ref]`）当场没有地址，交给点击时再查定义；地址在 `data-md-href`。
            if (url) mark(from, to, 'cm-link', { 'data-md-href': url });
            else mark(from, to, 'cm-link', { 'data-md-ref': refLabel(raw) || label });
            return true;
          }
          const picture = (block: boolean): ImageWidget => new ImageWidget(image, label, url, '', '', null, block);
          if (blockOpen(from)) {
            marker(from, to, true);
            keepImage(to, picture(true));
            return false;
          }
          entries.push({ from, to, deco: Decoration.replace({ widget: picture(false) }) });
          return false;
        }
        if (name === 'URL') {
          // 行内链接里的地址与标题要收起；自动链接里它就是可见的文字，不能藏。
          const parent = node.node.parent;
          if (parent?.name === 'Autolink') return mark(from, to, 'cm-link');
          marker(from, to, inlineMarkerOpen(parent, from, to, 0));
          return true;
        }
        if (name === 'QuoteMark') {
          marker(from, to, lineOpen(from));
          return true;
        }
        if (name === 'Blockquote') {
          const first = doc.lineAt(from).number;
          const last = doc.lineAt(Math.max(from, to - 1)).number;
          for (let n = first; n <= last; n++) line(doc.line(n).from, 'cm-quote');
          return true;
        }
        if (name === 'FencedCode') {
          const first = doc.lineAt(from).number;
          const last = doc.lineAt(Math.max(from, to - 1)).number;
          // Mermaid 走自己的块级字段（整块换成图），这里不再出代码头与围栏装饰。
          const info = /^\s{0,3}(?:```|~~~)\s*([^\s`]*)/.exec(doc.line(first).text)?.[1]?.toLowerCase();
          if (info === 'mermaid') return false;
          const isFence = (n: number): boolean =>
            (n === first || n === last) && /^ {0,3}(```|~~~)/.test(doc.line(n).text);
          // 正在改这一块：两条围栏跟着露源码（语言与收尾都在围栏上），卡片换成源码的底。
          const editing = inBlock(first, last);
          const tail = last > first && isFence(last);
          const openLine = doc.line(first);
          const head = editing ? null : codeHeader(doc, first, last);
          const empty = !head || !head.body.trim();
          const withHead = head !== null && (head.lang !== '' || !empty);
          for (let n = first; n <= last; n++) {
            const lineObj = doc.line(n);
            if (isFence(n)) {
              if (editing) {
                fenceLines.add(n);
                line(lineObj.from, n === first ? 'cm-fence-mark cm-fence-top' : 'cm-fence-mark cm-fence-bottom');
              } else if (n === first) {
                // 没有代码头可挂（空块又没语言）就让这行彻底消失，别留一条空带。
                if (!withHead) line(lineObj.from, 'cm-fence-blank');
              } else {
                // 收尾那条围栏就是卡片的底边：留着高度，光标停在上面看得见。
                line(lineObj.from, 'cm-fence-close');
              }
              continue;
            }
            // 没写收尾围栏的块，最后一行正文自己收口。
            line(lineObj.from, !tail && n === last ? 'cm-fence cm-fence-end' : 'cm-fence');
          }
          // 围栏那行空着也是空着：改成代码头（语言 + 复制）。正在改的时候由围栏行自己说明。
          if (head && withHead) {
            line(openLine.from, 'cm-fence-head');
            entries.push({
              from: openLine.from,
              to: openLine.from,
              deco: Decoration.widget({ widget: new CodeHeaderWidget(head.lang, head.body, openLine.from, empty), side: 1 }),
            });
          }
          return true;
        }
        if (name === 'CodeInfo') {
          // 围栏后的语言名：整块在改的时候一起露，不然只剩光秃秃的三个反引号。
          marker(from, to, fenceLines.has(doc.lineAt(from).number) || markOpen(from, to));
          return true;
        }
        if (name === 'HorizontalRule') {
          line(from, 'cm-rule');
          marker(from, to, lineOpen(from));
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
