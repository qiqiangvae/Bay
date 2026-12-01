import { StateField, type EditorState } from '@codemirror/state';
import { Decoration, type DecorationSet } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';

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

export function markdownDecorations(
  state: EditorState,
  ranges: readonly VisibleRange[],
  rendered: boolean,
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
        if (name === 'EmphasisMark' || name === 'StrikethroughMark' || name === 'CodeMark' || name === 'LinkMark') {
          marker(from, to, markOpen(from, to));
          return true;
        }
        if (name === 'InlineCode') return mark(from, to, 'cm-code');
        if (name === 'StrongEmphasis') return mark(from, to, 'cm-strong');
        if (name === 'Emphasis') return mark(from, to, 'cm-em');
        if (name === 'Strikethrough') return mark(from, to, 'cm-strike');
        if (name === 'Link') return mark(from, to, 'cm-link');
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
