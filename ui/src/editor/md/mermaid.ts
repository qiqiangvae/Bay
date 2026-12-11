import { StateField, type EditorState, type Extension, type Range, type Transaction } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';

/**
 * Mermaid 围栏：```mermaid 整块换成一个图；光标进这块时退回源码。
 *
 * Mermaid 走动态 import，首屏不背它的体积；同一段源码 + 同一个主题只渲染一次。
 */

type MermaidModule = typeof import('mermaid');

let modulePromise: Promise<MermaidModule> | null = null;
let initializedTheme: string | null = null;
const rendered = new Map<string, string>();

function themeName(): 'dark' | 'default' {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'default';
}

async function mermaidModule(): Promise<MermaidModule> {
  modulePromise ??= import('mermaid');
  const module = await modulePromise;
  const theme = themeName();
  if (initializedTheme !== theme) {
    module.default.initialize({ startOnLoad: false, securityLevel: 'strict', theme });
    initializedTheme = theme;
  }
  return module;
}

class MermaidWidget extends WidgetType {
  constructor(
    readonly code: string,
    readonly from: number,
  ) {
    super();
  }

  override eq(other: MermaidWidget): boolean {
    return other.code === this.code && other.from === this.from;
  }

  override toDOM(view: EditorView): HTMLElement {
    const root = document.createElement('div');
    root.className = 'cm-md-mermaid';
    root.contentEditable = 'false';
    // 块级替换会让光标落不进来：点图本身把光标放到围栏行后面，字段随即露源码。
    if (!view.state.readOnly) {
      root.addEventListener('click', () => {
        view.dispatch({
          selection: { anchor: Math.min(this.from + 1, view.state.doc.length) },
          scrollIntoView: true,
        });
        view.focus();
      });
    }
    const theme = themeName();
    const key = `${theme}:${this.code}`;
    const hit = rendered.get(key);
    if (hit) {
      root.innerHTML = hit;
      return root;
    }
    root.textContent = '正在渲染图表…';
    void mermaidModule()
      .then((module) => module.default.render(`bay-mermaid-${rendered.size}-${Date.now()}`, this.code))
      .then(({ svg }) => {
        rendered.set(key, svg);
        if (root.isConnected) root.innerHTML = svg;
      })
      .catch((error: unknown) => {
        if (root.isConnected) root.textContent = `图表渲染失败：${String(error)}`;
      });
    return root;
  }
}

function touched(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((range) => range.head >= from && range.head <= to);
}

type MermaidBlock = { from: number; to: number; code: string };

function scanBlocks(state: EditorState): MermaidBlock[] {
  const out: MermaidBlock[] = [];
  const lines = state.doc.toString().split('\n');
  let fence: { mark: string; mermaid: boolean; start: number } | null = null;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const hit = /^\s{0,3}(```|~~~)\s*([^\s`]*)/.exec(line);
    if (!hit) continue;

    if (!fence) {
      fence = { mark: hit[1], mermaid: hit[2].toLowerCase() === 'mermaid', start: index };
      continue;
    }

    if (!line.trimStart().startsWith(fence.mark)) continue;
    const code = lines.slice(fence.start + 1, index).join('\n').trim();
    const mermaid = fence.mermaid;
    const from = state.doc.line(fence.start + 1).from;
    const to = state.doc.line(index + 1).to;
    fence = null;
    if (mermaid && code) out.push({ from, to, code });
  }
  return out;
}

function blockDecorations(
  state: EditorState,
  blocks: readonly MermaidBlock[],
  rendered: boolean,
): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const block of blocks) {
    if (!rendered && touched(state, block.from, block.to)) continue;
    out.push(Decoration.replace({ widget: new MermaidWidget(block.code, block.from), block: true }).range(block.from, block.to));
  }
  return Decoration.set(out, true);
}

type MermaidState = { blocks: MermaidBlock[]; deco: DecorationSet };

function changedText(tr: Transaction): string {
  let text = '';
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    text += tr.startState.doc.sliceString(fromA, toA) + inserted.toString();
  });
  return text;
}

function touchesBlocks(tr: Transaction, blocks: readonly MermaidBlock[]): boolean {
  if (blocks.length === 0) return false;
  let touched = false;
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    if (touched) return;
    touched = blocks.some((block) => fromB <= block.to && toB >= block.from);
  });
  return touched;
}

function mermaidFieldFor(rendered: boolean) {
  return StateField.define<MermaidState>({
    create: (state) => {
      const blocks = scanBlocks(state);
      return { blocks, deco: blockDecorations(state, blocks, rendered) };
    },
    update(value, tr) {
      if (tr.docChanged) {
        const changed = changedText(tr);
        if (!changed.includes('`') && !changed.includes('~') && !touchesBlocks(tr, value.blocks)) {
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

export function mermaidExtension(rendered = false): Extension {
  return [mermaidFieldFor(rendered)];
}
