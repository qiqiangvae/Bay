import { syntaxTree } from '@codemirror/language';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import type { EditorState, Extension, Range } from '@codemirror/state';

/**
 * 实时态的三类小结构：Callout、`==高亮==`、脚注引用。
 *
 * 都在行内 / 行级解决，不跨行替换；源码一个字节不动，光标压住时露回原文。
 */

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

const CALLOUT = /^\s*>\s*\[!(\w+)\]/;
const CALLOUT_LABEL: Record<string, string> = {
  note: 'NOTE',
  tip: 'TIP',
  warning: 'WARNING',
  caution: 'CAUTION',
  important: 'IMPORTANT',
};

class CalloutBadge extends WidgetType {
  constructor(readonly type: string) {
    super();
  }

  override eq(other: CalloutBadge): boolean {
    return other.type === this.type;
  }

  override toDOM(): HTMLElement {
    const badge = document.createElement('span');
    badge.className = `cm-callout-badge cm-callout-${this.type}`;
    badge.textContent = CALLOUT_LABEL[this.type] ?? this.type.toUpperCase();
    return badge;
  }
}

class FootnoteMark extends WidgetType {
  constructor(readonly label: string) {
    super();
  }

  override eq(other: FootnoteMark): boolean {
    return other.label === this.label;
  }

  override toDOM(): HTMLElement {
    const sup = document.createElement('sup');
    sup.className = 'cm-footnote';
    sup.textContent = this.label;
    return sup;
  }
}

function calloutDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  rendered: boolean,
): Range<Decoration>[] {
  const out: Range<Decoration>[] = [];
  const seen = new Set<number>();
  for (const range of ranges) {
    syntaxTree(state).iterate({
      from: range.from,
      to: range.to,
      enter: (node) => {
        if (node.name !== 'Blockquote') return;
        const firstLine = state.doc.lineAt(node.from);
        const match = CALLOUT.exec(firstLine.text);
        if (!match) return;
        const type = match[1].toLowerCase();
        const lastLine = state.doc.lineAt(Math.max(node.from, node.to - 1));
        for (let line = firstLine.number; line <= lastLine.number; line++) {
          const from = state.doc.line(line).from;
          if (seen.has(from)) continue;
          seen.add(from);
          out.push(Decoration.line({ class: `cm-callout cm-callout-line cm-callout-${type}` }).range(from));
        }
        const markerStart = firstLine.from + match[0].indexOf('[');
        const markerEnd = markerStart + match[0].indexOf(']') - match[0].indexOf('[') + 1;
        if (rendered || !touched(state, markerStart, markerEnd)) {
          out.push(Decoration.replace({ widget: new CalloutBadge(type) }).range(markerStart, markerEnd));
        }
        return false;
      },
    });
  }
  return out;
}

const HIGHLIGHT = /(^|[^=])==([^=\n]+?)==/g;

function inlineDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  rendered: boolean,
): Range<Decoration>[] {
  const out: Range<Decoration>[] = [];
  for (const range of ranges) {
    const text = state.doc.sliceString(range.from, range.to);
    for (const match of text.matchAll(HIGHLIGHT)) {
      if (match.index === undefined) continue;
      const start = range.from + match.index + match[1].length;
      const contentFrom = start + 2;
      const contentTo = contentFrom + match[2].length;
      const end = contentTo + 2;
      if (inCode(state, start)) continue;
      const open = !rendered && touched(state, start, end);
      out.push(Decoration.mark({ class: open ? 'cm-mark-open' : 'cm-mark-hidden' }).range(start, contentFrom));
      out.push(Decoration.mark({ class: open ? 'cm-mark-open' : 'cm-mark-hidden' }).range(contentTo, end));
      out.push(Decoration.mark({ class: 'cm-highlight' }).range(contentFrom, contentTo));
    }

    const footnote = /\[\^([^\]]+)\]/g;
    for (const match of text.matchAll(footnote)) {
      if (match.index === undefined) continue;
      const from = range.from + match.index;
      const to = from + match[0].length;
      const lineEnd = state.doc.lineAt(from).to;
      const after = state.doc.sliceString(to, Math.min(lineEnd, to + 1));
      if (after === ':' || inCode(state, from) || (!rendered && touched(state, from, to))) continue;
      out.push(Decoration.replace({ widget: new FootnoteMark(match[1]) }).range(from, to));
    }
  }
  return out;
}

export function extrasExtension(rendered = false): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = Decoration.set(
          [
            ...calloutDecorations(view.state, view.visibleRanges, rendered),
            ...inlineDecorations(view.state, view.visibleRanges, rendered),
          ],
          true,
        );
      }
      update(update: ViewUpdate): void {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = Decoration.set(
            [
              ...calloutDecorations(update.view.state, update.view.visibleRanges, rendered),
              ...inlineDecorations(update.view.state, update.view.visibleRanges, rendered),
            ],
            true,
          );
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
