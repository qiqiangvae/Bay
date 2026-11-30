import { EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { scanTables, tableHTML } from './markdown';

/**
 * Markdown 表格：整段换成一张 HTML 表。
 *
 * 表格是唯一跨行的结构，而 CodeMirror 里跨行替换只能由 StateField 出块级装饰
 * （ViewPlugin 里会直接抛「Decorations that replace line breaks may not be specified via plugins」），
 * 所以这一块单开一个字段；实时态光标进表就撤掉装饰露源码，预览态一律渲染。
 */

type TableBox = { from: number; to: number; firstLine: number; lastLine: number; html: string };

class TableWidget extends WidgetType {
  constructor(readonly box: TableBox, readonly live: boolean) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return other.box.html === this.box.html && other.box.from === this.box.from && other.live === this.live;
  }

  override toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('div');
    el.className = 'cm-md-table';
    el.innerHTML = this.box.html;
    // 实时态点表格：把光标放进表里，字段随即撤掉这块装饰，源码露出来。
    if (this.live) {
      el.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        view.dispatch({ selection: { anchor: this.box.from }, scrollIntoView: true });
        view.focus();
      });
    }
    return el;
  }
}

function tableBoxes(state: EditorState): TableBox[] {
  // ponytail: 每次改动都全文扫一遍；2MB 上限下是几毫秒，真嫌慢再改成按改动范围局部重扫。
  const lines = state.doc.toString().split('\n');
  return scanTables(lines).map((table) => ({
    from: state.doc.line(table.start + 1).from,
    to: state.doc.line(table.end).to,
    firstLine: table.start + 1,
    lastLine: table.end,
    html: tableHTML(table.rows),
  }));
}

function selectionInTable(state: EditorState, box: TableBox): boolean {
  return state.selection.ranges.some((range) => {
    const line = state.doc.lineAt(range.head).number;
    return line >= box.firstLine && line <= box.lastLine;
  });
}

function tableDecorations(state: EditorState, boxes: TableBox[], rendered: boolean): DecorationSet {
  const decos: Range<Decoration>[] = [];
  for (const box of boxes) {
    if (!rendered && selectionInTable(state, box)) continue;
    decos.push(Decoration.replace({ block: true, widget: new TableWidget(box, !rendered) }).range(box.from, box.to));
  }
  return Decoration.set(decos, true);
}

type TableState = { boxes: TableBox[]; deco: DecorationSet };

export function tableField(rendered: boolean) {
  const build = (state: EditorState, boxes: TableBox[]): TableState => ({
    boxes,
    deco: tableDecorations(state, boxes, rendered),
  });
  return StateField.define<TableState>({
    create: (state) => build(state, tableBoxes(state)),
    update: (value, tr) => {
      if (tr.docChanged) return build(tr.state, tableBoxes(tr.state));
      // 换光标位置只重算「哪几张表要露源码」，不重扫全文。
      if (tr.selection) return { boxes: value.boxes, deco: tableDecorations(tr.state, value.boxes, rendered) };
      return value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
  });
}
