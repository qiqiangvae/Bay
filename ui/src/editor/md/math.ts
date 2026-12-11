import { syntaxTree } from '@codemirror/language';
import { StateField, type EditorState, type Extension, type Range, type Transaction } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';

type KatexModule = typeof import('katex');

/**
 * 公式：`$…$` 行内、`$$…$$` 整块。
 *
 * 只认最常见的写法：行内不跨行、首尾不留空白；块公式的 `$$` 各占一行。
 * 光标落进公式时退回源码，方便改 LaTeX；KaTeX 出错时退成原文，不吞内容。
 * KaTeX 走动态 import，没有公式的文档不为它付首屏体积。
 */

const cache = new Map<string, string>();
let katexPromise: Promise<KatexModule> | null = null;

async function mathHTML(latex: string, displayMode: boolean): Promise<string> {
  const key = `${displayMode ? 'b' : 'i'}:${latex}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let html = '';
  try {
    const module = await (katexPromise ??= import('katex'));
    html = module.default.renderToString(latex, { displayMode, throwOnError: false, output: 'html' });
  } catch {
    html = '';
  }
  cache.set(key, html);
  if (cache.size > 200) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return html;
}

class MathWidget extends WidgetType {
  constructor(
    readonly latex: string,
    readonly display: boolean,
    readonly from = -1,
  ) {
    super();
  }

  override eq(other: MathWidget): boolean {
    return other.latex === this.latex && other.display === this.display && other.from === this.from;
  }

  override toDOM(view: EditorView): HTMLElement {
    const root = document.createElement(this.display ? 'div' : 'span');
    root.className = this.display ? 'cm-md-math block' : 'cm-md-math';
    root.contentEditable = 'false';
    if (this.display && this.from >= 0 && !view.state.readOnly) {
      // 块公式点一下就进源码；否则块级替换会让光标落不进来。
      root.addEventListener('click', () => {
        view.dispatch({
          selection: { anchor: Math.min(this.from + 1, view.state.doc.length) },
          scrollIntoView: true,
        });
        view.focus();
      });
    }
    const fallback = this.display ? `$$\n${this.latex}\n$$` : `$${this.latex}$`;
    const key = `${this.display ? 'b' : 'i'}:${this.latex}`;
    const hit = cache.get(key);
    if (hit !== undefined) {
      if (hit) root.innerHTML = hit;
      else root.textContent = fallback;
      return root;
    }
    root.textContent = fallback;
    void mathHTML(this.latex, this.display).then((html) => {
      if (!root.isConnected) return;
      if (html) root.innerHTML = html;
      else root.textContent = fallback;
    });
    return root;
  }
}

type NodeLike = { name: string; parent: NodeLike | null };

function inCode(state: EditorState, pos: number): boolean {
  let node: NodeLike | null = syntaxTree(state).resolveInner(pos, -1) as unknown as NodeLike | null;
  while (node) {
    if (/Code|URL|Link/.test(node.name)) return true;
    node = node.parent;
  }
  return false;
}

function touched(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((range) => range.head >= from && range.head <= to);
}

const INLINE = /(^|[^\\])\$([^$\n]+?)\$/g;

function inlineDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  blocks: readonly MathBlock[],
  rendered: boolean,
): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const range of ranges) {
    const text = state.doc.sliceString(range.from, range.to);
    for (const match of text.matchAll(INLINE)) {
      if (match.index === undefined) continue;
      const from = range.from + match.index + match[1].length;
      const to = from + match[2].length + 2;
      // `$$` 交给块公式；空内容、首尾空白、光标压住都退回源码。
      if (state.doc.sliceString(from, Math.min(from + 2, state.doc.length)) === '$$') continue;
      const latex = match[2];
      if (!latex.trim() || /^\s|\s$/.test(latex)) continue;
      if (blocks.some((block) => from >= block.from && to <= block.to)) continue;
      if (inCode(state, from) || (!rendered && touched(state, from, to))) continue;
      out.push(Decoration.replace({ widget: new MathWidget(latex, false) }).range(from, to));
    }
  }
  return Decoration.set(out, true);
}

type MathBlock = { from: number; to: number; latex: string };

function scanBlocks(state: EditorState): MathBlock[] {
  const out: MathBlock[] = [];
  const lines = state.doc.toString().split('\n');
  let fence: string | null = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fenceHit = /^\s*(```|~~~)/.exec(line);
    if (fenceHit) {
      if (!fence) fence = fenceHit[1][0];
      else if (line.trimStart().startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;

    if (!/^\s*\$\$\s*$/.test(line)) continue;
    let end = index + 1;
    while (end < lines.length && !/^\s*\$\$\s*$/.test(lines[end])) end++;
    if (end >= lines.length) break;

    const latex = lines.slice(index + 1, end).join('\n').trim();
    if (latex) {
      out.push({
        from: state.doc.line(index + 1).from,
        to: state.doc.line(end + 1).to,
        latex,
      });
    }
    index = end;
  }
  return out;
}

function blockDecorations(
  state: EditorState,
  blocks: readonly MathBlock[],
  rendered: boolean,
): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const block of blocks) {
    if (!rendered && touched(state, block.from, block.to)) continue;
    out.push(
      Decoration.replace({ widget: new MathWidget(block.latex, true, block.from), block: true }).range(
        block.from,
        block.to,
      ),
    );
  }
  return Decoration.set(out, true);
}

type MathBlockState = { blocks: MathBlock[]; deco: DecorationSet };

function changedText(tr: Transaction): string {
  let text = '';
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    text += tr.startState.doc.sliceString(fromA, toA) + inserted.toString();
  });
  return text;
}

function touchesBlocks(tr: Transaction, blocks: readonly MathBlock[]): boolean {
  if (blocks.length === 0) return false;
  let touched = false;
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    if (touched) return;
    touched = blocks.some((block) => fromB <= block.to && toB >= block.from);
  });
  return touched;
}

function mathBlockFieldFor(rendered: boolean) {
  return StateField.define<MathBlockState>({
    create: (state) => {
      const blocks = scanBlocks(state);
      return { blocks, deco: blockDecorations(state, blocks, rendered) };
    },
    update(value, tr) {
      if (tr.docChanged) {
        // 没碰到 `$`、也没改到已有公式块时，只把块位置跟着事务挪，不重扫全文。
        if (!changedText(tr).includes('$') && !touchesBlocks(tr, value.blocks)) {
          const blocks = value.blocks.map((block) => ({
            ...block,
            from: tr.changes.mapPos(block.from, -1),
            to: tr.changes.mapPos(block.to, 1),
          }));
          return { blocks, deco: blockDecorations(tr.state, blocks, rendered) };
        }
        const blocks = scanBlocks(tr.state);
        return { blocks, deco: blockDecorations(tr.state, blocks, rendered) };
      }
      if (tr.selection) {
        return { blocks: value.blocks, deco: blockDecorations(tr.state, value.blocks, rendered) };
      }
      return value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
  });
}

function inlineMathPlugin(rendered: boolean, field: StateField<MathBlockState>): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = inlineDecorations(
          view.state,
          view.visibleRanges,
          view.state.field(field, false)?.blocks ?? [],
          rendered,
        );
      }
      update(update: ViewUpdate): void {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = inlineDecorations(
            update.view.state,
            update.view.visibleRanges,
            update.view.state.field(field, false)?.blocks ?? [],
            rendered,
          );
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

export function mathExtension(rendered = false): Extension {
  const field = mathBlockFieldFor(rendered);
  return [inlineMathPlugin(rendered, field), field];
}
