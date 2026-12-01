import { StateField, type EditorState } from '@codemirror/state';
import { Decoration, WidgetType, type DecorationSet } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { t } from './i18n';
import { imageDataUrl, imagePathOf, resolveImagePath } from './mdimg';

/**
 * markdown 的标记怎么收：只判断「这颗标记要不要露」，其余一律收起来。
 *
 * 标记不删字符，只把字号收到 0（样式见 style.css 的 `.cm-mark-hidden`）——这样光标
 * 能停进标记里继续改它，收起/展开也不牵动位置映射。
 *
 * 两种粒度：
 * - 行内标记（`**`、反引号、链接的括号、URL、代码围栏的语言名）只看自己那一小段：
 *   光标压住才露，压在正文里时整行照样是渲染过的样子；
 * - 行级标记（`#`、`>`、分隔线）看整行，否则改标题级别要对着看不见的 `#` 摸。
 *
 * 两处例外走整块 / 整行：图片（含指向本地图片文件的链接）与任务清单的勾选框——它们把一整段
 * 标记换成一个控件，控件里放不进光标，所以「光标在这一行」就露回源码，否则那一行改不动。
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

/** 图片换成真图：本地文件读成 data URL，读不到 / 不是本地文件就退成一枚说明。 */
class ImageWidget extends WidgetType {
  constructor(
    readonly path: string | null,
    readonly alt: string,
    readonly raw: string,
  ) {
    super();
  }

  override eq(other: ImageWidget): boolean {
    return other.path === this.path && other.alt === this.alt && other.raw === this.raw;
  }

  override toDOM(): HTMLElement {
    const box = document.createElement('span');
    box.className = 'cm-mdimg';
    // 外链（http / data）不替用户去取：一张笔记里的图不该带来网络请求。
    if (!this.path) {
      box.classList.add('broken');
      box.textContent = t('图片：{name}', { name: this.alt || this.raw });
      return box;
    }
    const img = document.createElement('img');
    img.alt = this.alt;
    void imageDataUrl(this.path).then((url) => {
      if (!url) {
        box.classList.add('broken');
        box.textContent = t('图片：{name}', { name: this.alt || fileName(this.path ?? '') });
        return;
      }
      img.src = url;
      box.classList.add('loaded');
      box.prepend(img);
    });
    return box;
  }

  /** 点击交给 CodeMirror（把光标放到这一行），控件自己不拦事件。 */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** 任务清单的方框：只读，改状态走源码里的 `[ ]` / `[x]`。 */
class TaskWidget extends WidgetType {
  constructor(readonly done: boolean) {
    super();
  }

  override eq(other: TaskWidget): boolean {
    return other.done === this.done;
  }

  override toDOM(): HTMLElement {
    const box = document.createElement('span');
    box.className = `cm-task${this.done ? ' done' : ''}`;
    box.setAttribute('aria-hidden', 'true');
    return box;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/**
 * `![文字](地址 "标题")` 与 `[文字](地址)` 的拆法：`lead` 是文字的起点（`![` 之后是 2，`[` 之后是 1）。
 * 地址只取第一段——后面的 `"title"` 不参与。
 */
function linkParts(raw: string, lead: number): { label: string; url: string } {
  const close = raw.lastIndexOf(']');
  const open = raw.lastIndexOf('](');
  const label = close > lead ? raw.slice(lead, close) : '';
  const body = open > 0 ? raw.slice(open + 2, raw.endsWith(')') ? raw.length - 1 : raw.length) : '';
  return { label, url: body.split(/\s+/)[0] ?? '' };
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

  const cursorLines = new Set<number>();
  if (!rendered) for (const range of state.selection.ranges) cursorLines.add(doc.lineAt(range.head).number);
  const pointerLine = state.field(pointerLineField, false) ?? null;
  /** 行级标记：光标（或选区端点）在这一行就露。 */
  const lineOpen = (pos: number): boolean => !rendered && cursorLines.has(doc.lineAt(pos).number);
  /** 行内标记：选区与这一小段有交集就露；鼠标刚点下的那一行整行都露。 */
  const markOpen = (from: number, to: number): boolean => {
    if (rendered) return false;
    if (state.selection.ranges.some((range) => range.from <= to && range.to >= from)) return true;
    return pointerLine !== null && doc.lineAt(from).number === pointerLine;
  };
  /** 整块控件（图片 / 勾选框）只在光标不在这一行时才换上去，否则那一行没法改。 */
  const blockOpen = (from: number): boolean => {
    if (rendered) return false;
    const line = doc.lineAt(from).number;
    if (cursorLines.has(line)) return true;
    return pointerLine !== null && pointerLine === line;
  };

  const marker = (from: number, to: number, open: boolean): void => {
    if (to > from) entries.push({ from, to, deco: Decoration.mark({ class: open ? 'cm-mark-open' : 'cm-mark-hidden' }) });
  };
  const mark = (from: number, to: number, cls: string): void => {
    if (to > from) entries.push({ from, to, deco: Decoration.mark({ class: cls }) });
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
        if (/^ATXHeading[1-6]$/.test(name)) {
          line(from, HEADING_CLASS[Number(name.slice(-1)) - 1]);
          return true;
        }
        if (name === 'HeaderMark') {
          // 标记后面那个空格一起吃掉，否则标题左边多空一格。
          const next = to < doc.length ? doc.sliceString(to, to + 1) : '';
          marker(from, next === ' ' ? to + 1 : to, lineOpen(from));
          return true;
        }
        if (name === 'Image') {
          // 整张图换成一个控件；光标进这一行时退回源码（`!`、方括号、地址都能改）。
          const raw = doc.sliceString(from, to);
          if (!raw.startsWith('![')) return false;
          const { label: alt, url } = linkParts(raw, 2);
          if (blockOpen(from)) {
            marker(from, to, true);
            return false;
          }
          entries.push({
            from,
            to,
            deco: Decoration.replace({ widget: new ImageWidget(resolveImagePath(url, baseDir), alt, url) }),
          });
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
            deco: Decoration.replace({ widget: new TaskWidget(/[xX]/.test(doc.sliceString(from, to))) }),
          });
          return false;
        }
        if (name === 'EmphasisMark' || name === 'StrikethroughMark' || name === 'CodeMark' || name === 'LinkMark') {
          marker(from, to, markOpen(from, to));
          return true;
        }
        if (name === 'InlineCode') return mark(from, to, 'cm-code');
        if (name === 'StrongEmphasis') return mark(from, to, 'cm-strong');
        if (name === 'Emphasis') return mark(from, to, 'cm-em');
        if (name === 'Strikethrough') return mark(from, to, 'cm-strike');
        if (name === 'Link') {
          const { label, url } = linkParts(doc.sliceString(from, to), 1);
          // 指向本地图片文件的链接跟 `![]()` 一样画成图：漏写 `!` 的文档不该只剩一行文字。
          const image = imagePathOf(url, baseDir);
          if (image === null) return mark(from, to, 'cm-link');
          if (blockOpen(from)) {
            marker(from, to, true);
            return false;
          }
          entries.push({
            from,
            to,
            deco: Decoration.replace({ widget: new ImageWidget(image, label, url) }),
          });
          return false;
        }
        if (name === 'URL') {
          marker(from, to, markOpen(from, to));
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
          for (let n = first; n <= last; n++) {
            const lineObj = doc.line(n);
            const isMark = (n === first || n === last) && lineObj.text.trimStart().startsWith('```');
            // 标记行被收起来时不画底色：块级收起要 StateField，这里不值得为一个空灰条上那套机制。
            if (isMark && !lineOpen(lineObj.from)) continue;
            line(lineObj.from, isMark ? 'cm-fence-mark' : 'cm-fence');
          }
          return true;
        }
        if (name === 'CodeInfo') {
          marker(from, to, markOpen(from, to));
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
