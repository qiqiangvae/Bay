import { EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { t } from './i18n';
import { cellHTML, cellRanges, cellText, scanTables } from './markdown';

/**
 * Markdown 表格：整段换成一张 HTML 表。
 *
 * 表格是唯一跨行的结构，而 CodeMirror 里跨行替换只能由 StateField 出块级装饰
 * （ViewPlugin 里会直接抛「Decorations that replace line breaks may not be specified via plugins」），
 * 所以这一块单开一个字段；实时态光标进表就撤掉装饰露源码，预览态一律渲染。
 *
 * 实时态里单元格可以原地改：进格时显示源码，离开时把这一格写回文档——只动这一格的区间，
 * 所以撤销粒度是一格一步，别处的光标与滚动也不受影响。加行、删行这类结构改动走「改源码」。
 */

type Cell = { from: number; to: number; raw: string; html: string };

type Table = {
  from: number;
  to: number;
  firstLine: number;
  lastLine: number;
  head: Cell[];
  body: Cell[][];
  /** 内容指纹：没变就不重建 widget，免得每敲一个字都重画整张表。 */
  sig: string;
};

const cellsOf = (state: EditorState, lineNo: number): Cell[] => {
  const line = state.doc.line(lineNo);
  return cellRanges(line.text).map(({ from, to }) => {
    const raw = line.text.slice(from, to);
    return { from: line.from + from, to: line.from + to, raw, html: cellHTML(raw) };
  });
};

function tablesOf(state: EditorState): Table[] {
  // ponytail: 每次改动都全文扫一遍；2MB 上限下是几毫秒，真嫌慢再改成按改动范围局部重扫。
  const lines = state.doc.toString().split('\n');
  return scanTables(lines).map((table) => {
    const head = cellsOf(state, table.start + 1);
    const body: Cell[][] = [];
    for (let n = table.start + 3; n <= table.end; n++) body.push(cellsOf(state, n));
    const sig = [head, ...body].map((row) => row.map((cell) => `${cell.from}:${cell.to}:${cell.raw}`).join('\u0001')).join('\u0002');
    return {
      from: state.doc.line(table.start + 1).from,
      to: state.doc.line(table.end).to,
      firstLine: table.start + 1,
      lastLine: table.end,
      head,
      body,
      sig,
    };
  });
}

/** 一格改完写回文档；没实质变化就返回 false，由调用方把那一格还原成渲染态。 */
function commit(view: EditorView, cell: Cell, typed: string): boolean {
  const next = cellText(typed);
  if (next === cell.raw) return false;
  view.dispatch({ changes: { from: cell.from, to: cell.to, insert: next }, userEvent: 'input' });
  return true;
}

class TableWidget extends WidgetType {
  constructor(
    readonly table: Table,
    readonly live: boolean,
  ) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return other.table.sig === this.table.sig && other.table.from === this.table.from && other.live === this.live;
  }

  /** 一格：进格显示源码，离开写回；回车提交，Esc 放弃。 */
  private cell(view: EditorView, cell: Cell, tag: 'th' | 'td'): HTMLElement {
    const el = document.createElement(tag);
    el.innerHTML = cell.html;
    if (!this.live) return el;
    el.contentEditable = 'true';
    el.spellcheck = false;
    // 单元格自己吃事件，别让 CodeMirror 把点击当成「点正文」而挪走光标。
    el.addEventListener('mousedown', (event) => event.stopPropagation());
    el.addEventListener('input', (event) => event.stopPropagation());
    el.addEventListener('focus', () => {
      el.textContent = cell.raw;
    });
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        el.blur();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        el.textContent = cell.raw;
        el.blur();
      }
    });
    el.addEventListener('blur', () => {
      if (!el.isConnected) return;
      if (!commit(view, cell, el.textContent ?? '')) el.innerHTML = cell.html;
    });
    return el;
  }

  override toDOM(view: EditorView): HTMLElement {
    const host = document.createElement('div');
    host.className = 'cm-md-table';
    const table = document.createElement('table');
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const cell of this.table.head) headRow.append(this.cell(view, cell, 'th'));
    head.append(headRow);
    table.append(head);
    const body = document.createElement('tbody');
    for (const row of this.table.body) {
      const tr = document.createElement('tr');
      for (const cell of row) tr.append(this.cell(view, cell, 'td'));
      body.append(tr);
    }
    table.append(body);
    const scroll = document.createElement('div');
    scroll.className = 'cm-md-table-scroll';
    scroll.append(table);
    host.append(scroll);
    if (this.live) {
      // 单元格只能改字：加行、删行、加列还是回源码改。
      const src = document.createElement('button');
      src.type = 'button';
      src.className = 'cm-md-table-src';
      src.textContent = t('改源码');
      src.title = t('在这张表的源码里改结构');
      src.addEventListener('mousedown', (event) => event.preventDefault());
      src.addEventListener('click', () => {
        view.dispatch({ selection: { anchor: this.table.from }, scrollIntoView: true });
        view.focus();
      });
      host.append(src);
    }
    return host;
  }
}

function selectionInTable(state: EditorState, table: Table): boolean {
  return state.selection.ranges.some((range) => {
    const line = state.doc.lineAt(range.head).number;
    return line >= table.firstLine && line <= table.lastLine;
  });
}

function tableDecorations(state: EditorState, tables: Table[], rendered: boolean): DecorationSet {
  const decos: Range<Decoration>[] = [];
  for (const table of tables) {
    if (!rendered && selectionInTable(state, table)) continue;
    decos.push(Decoration.replace({ block: true, widget: new TableWidget(table, !rendered) }).range(table.from, table.to));
  }
  return Decoration.set(decos, true);
}

type TableState = { tables: Table[]; deco: DecorationSet };

export function tableField(rendered: boolean) {
  const build = (state: EditorState, tables: Table[]): TableState => ({
    tables,
    deco: tableDecorations(state, tables, rendered),
  });
  return StateField.define<TableState>({
    create: (state) => build(state, tablesOf(state)),
    update: (value, tr) => {
      if (tr.docChanged) return build(tr.state, tablesOf(tr.state));
      // 换光标位置只重算「哪几张表要露源码」，不重扫全文。
      if (tr.selection) return { tables: value.tables, deco: tableDecorations(tr.state, value.tables, rendered) };
      return value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
  });
}
