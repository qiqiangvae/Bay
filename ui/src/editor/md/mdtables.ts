import { EditorState, StateField, type ChangeSet, type Range, type TransactionSpec } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { t } from '../../i18n';
import { showMenu } from '../../menus';
import {
  cellHTML,
  cellRanges,
  cellText,
  cycleAlign,
  columnAligns,
  deleteColumn,
  deleteRow,
  frontMatterRange,
  insertColumn,
  insertRow,
  scanTables,
  type TableAlign,
} from './markdown';

/**
 * Markdown 表格：整段换成一张 HTML 表。
 *
 * 表格是唯一跨行的结构，而 CodeMirror 里跨行替换只能由 StateField 出块级装饰
 * （ViewPlugin 里会直接抛「Decorations that replace line breaks may not be specified via plugins」），
 * 所以这一块单开一个字段；实时态光标进表就撤掉装饰露源码，预览态一律渲染。
 *
 * 实时态里单元格可以原地改：进格时显示源码，离开时把这一格写回文档——只动这一格的区间，
 * 所以撤销粒度是一格一步，别处的光标与滚动也不受影响。加行、删行、加列、删列与改列对齐走单元格右键
 * （改的还是源码，但不用再跳出去手改）。
 *
 * 重扫只在必要时做：改动碰到表格附近（上下 3 行）或新打的字里有 `|` 才全文重扫，其余改动
 * 只把表格的位置跟着事务映射、按当前行重算单元格——大文档在实时态里打字不再每次都拆全文。
 */

type Cell = { from: number; to: number; raw: string; html: string };

type Table = {
  from: number;
  to: number;
  firstLine: number;
  lastLine: number;
  /** 表格原来的源码行：结构操作（加删行列、改对齐）直接在这上面改。 */
  rows: string[];
  aligns: TableAlign[];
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

/** 一张表按它现在的行位置重建（单元格位置、对齐、指纹都跟着当前文档走）。 */
function buildTable(state: EditorState, from: number, firstLine: number, lastLine: number): Table {
  const rows = state.doc.sliceString(from, state.doc.line(lastLine).to).split('\n');
  const head = cellsOf(state, firstLine);
  const body: Cell[][] = [];
  for (let n = firstLine + 2; n <= lastLine; n++) body.push(cellsOf(state, n));
  const aligns = columnAligns(rows);
  const sig = `${from}:${lastLine}:${rows.join('\u0001')}`;
  return {
    from,
    to: state.doc.line(lastLine).to,
    firstLine,
    lastLine,
    rows,
    aligns,
    head,
    body,
    sig,
  };
}

/** 全文找表：front matter 里不会真有表，先把那几行抹掉再扫（行号不动）。 */
function tablesOf(state: EditorState): Table[] {
  const lines = state.doc.toString().split('\n');
  const front = frontMatterRange(lines);
  if (front) for (let i = front.start; i <= front.end; i++) lines[i] = '';
  return scanTables(lines).map((table) => buildTable(state, state.doc.line(table.start + 1).from, table.start + 1, table.end));
}

/** 这条改动值不值得全文重扫：碰了已有表格的上下 3 行，或新打进来的字里有 `|`（可能刚起了张表）。 */
function needRescan(tr: { startState: EditorState; changes: ChangeSet }, tables: Table[]): boolean {
  const old = tr.startState.doc;
  let pipe = false;
  tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
    if (inserted.toString().includes('|')) pipe = true;
  });
  if (pipe) return true;
  if (!tables.length) return false;
  let near = false;
  tr.changes.iterChangedRanges((from, to) => {
    for (const table of tables) {
      const start = old.line(Math.max(1, table.firstLine - 3)).from;
      const end = old.line(Math.min(old.lines, table.lastLine + 3)).to;
      if (from <= end && to >= start) {
        near = true;
        return;
      }
    }
  });
  return near;
}

/** 改动离表格很远：位置跟着事务映射，单元格按当前行重算（不用全文拆行再扫）。 */
function relocate(tables: Table[], state: EditorState, changes: ChangeSet): Table[] {
  return tables.map((table) => {
    const from = changes.mapPos(table.from, 1);
    const firstLine = state.doc.lineAt(from).number;
    const lastLine = firstLine + (table.lastLine - table.firstLine);
    return buildTable(state, from, firstLine, lastLine);
  });
}

/** 一格改完写回文档；没实质变化就返回 false，由调用方把那一格还原成渲染态。 */
function commit(view: EditorView, cell: Cell, typed: string): boolean {
  const next = cellText(typed);
  if (next === cell.raw) return false;
  view.dispatch({ changes: { from: cell.from, to: cell.to, insert: next }, userEvent: 'input' });
  return true;
}

/** 结构操作只读文档、只派发事务：真视图和测试里的假视图都能用。 */
type TableHost = { state: EditorState; dispatch: (spec: TransactionSpec) => void };

/** 结构操作：按当前文档里那几行重算，再整块换掉；光标留在原处（在表外，所以保持渲染态）。 */
function applyRows(view: TableHost, table: Table, change: (rows: string[]) => string[]): void {
  // 行号比绝对位置稳：单元格提交不会增删行，所以菜单点下去时用旧 widget 的行号也还准。
  const first = Math.max(1, Math.min(table.firstLine, view.state.doc.lines));
  const last = Math.max(first, Math.min(table.lastLine, view.state.doc.lines));
  const from = view.state.doc.line(first).from;
  const to = view.state.doc.line(last).to;
  const rows = view.state.doc.sliceString(from, to).split('\n');
  const next = change(rows);
  if (next.join('\n') === rows.join('\n')) return;
  view.dispatch({ changes: { from, to, insert: next.join('\n') }, userEvent: 'input.table' });
}

/**
 * ⌘↵：光标所在行在表里就在它下面补一行空行，不在表里就不接管（别的键位照常）。
 * 表头 / 分隔行落在第一行表体之前，与右键「下方插入行」同一个落点。
 */
export function insertRowBelow(view: TableHost): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  const table = tablesOf(view.state).find((one) => line >= one.firstLine && line <= one.lastLine);
  if (!table) return false;
  applyRows(view, table, (rows) => insertRow(rows, Math.max(line - table.firstLine, 1)));
  return true;
}

const ALIGN_LABEL: Record<TableAlign, string> = { left: '左', center: '中', right: '右' };

class TableWidget extends WidgetType {
  private hover: { row: number; col: number } | null = null;

  constructor(
    readonly table: Table,
    readonly live: boolean,
  ) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return other.table.sig === this.table.sig && other.table.from === this.table.from && other.live === this.live;
  }

  /** 一格：进格显示源码，离开写回；回车提交，Esc 放弃。`row` 是这一行在 `table.rows` 里的下标。 */
  private cell(view: EditorView, cell: Cell, tag: 'th' | 'td', row: number, col: number): HTMLElement {
    const el = document.createElement(tag);
    el.innerHTML = cell.html;
    const align = this.table.aligns[col];
    if (align && align !== 'left') el.style.textAlign = align;
    if (!this.live) return el;
    el.contentEditable = 'true';
    el.spellcheck = false;
    el.addEventListener('mouseover', () => {
      this.hover = { row, col };
    });
    el.addEventListener('focus', () => {
      this.hover = { row, col };
    });
    // 单元格自己吃事件，别让 CodeMirror 把点击当成「点正文」而挪走光标。
    el.addEventListener('mousedown', (event) => event.stopPropagation());
    el.addEventListener('input', (event) => event.stopPropagation());
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      // 先把这一格写回去：菜单里的结构操作读的是文档，不该把没提交的那次编辑丢掉。
      el.blur();
      this.showStructure(view, row, col, event.clientX, event.clientY);
    });
    el.addEventListener('focus', () => {
      el.textContent = cell.raw;
    });
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        // ⌘↵：先提交这一格，再按所在行补一行——实时态光标进不了源码，这里是它的落点。
        event.preventDefault();
        el.blur();
        applyRows(view, this.table, (rows) => insertRow(rows, Math.max(row, 1)));
      } else if (event.key === 'Enter') {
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

  /**
   * 右键菜单：本列对齐、加删行列。位置用指针坐标，菜单自己会翻边。
   * 表头 / 分隔行（`row` 0、1）不提供删行，也无处「上方插入行」；表头的「下方插入行」落在第一行表体之前。
   * 四个插入项都带个数框：移到那一行直接敲数字回车就是插那么多，不敲就是 1。
   */
  private showStructure(view: EditorView, row: number, col: number, x: number, y: number): void {
    const align = this.table.aligns[col] ?? 'left';
    const body = row >= 2;
    const after = Math.max(row, 1);
    const items = [
      {
        label: t('本列对齐：{align}', { align: t(ALIGN_LABEL[align]) }),
        act: () => applyRows(view, this.table, (rows) => cycleAlign(rows, col)),
      },
      { sep: true as const },
      ...(body
        ? [
            {
              label: t('上方插入行'),
              count: 1,
              act: (n?: number) => applyRows(view, this.table, (rows) => insertRow(rows, row - 1, n)),
            },
          ]
        : []),
      { label: t('下方插入行'), count: 1, act: (n?: number) => applyRows(view, this.table, (rows) => insertRow(rows, after, n)) },
      ...(body
        ? [{ label: t('删除本行'), act: () => applyRows(view, this.table, (rows) => deleteRow(rows, row)) }]
        : []),
      { sep: true as const },
      { label: t('左侧插入列'), count: 1, act: (n?: number) => applyRows(view, this.table, (rows) => insertColumn(rows, col - 1, n)) },
      { label: t('右侧插入列'), count: 1, act: (n?: number) => applyRows(view, this.table, (rows) => insertColumn(rows, col, n)) },
      ...(this.table.head.length > 1
        ? [{ label: t('删除本列'), act: () => applyRows(view, this.table, (rows) => deleteColumn(rows, col)) }]
        : []),
    ];
    showMenu(x, y, items);
  }

  /** 表格悬停时右上角的一排结构键；作用在指针最后压住的那一格。 */
  private toolbar(view: EditorView): HTMLElement {
    const tools = document.createElement('div');
    tools.className = 'cm-md-table-tools';
    const cell = () => this.hover ?? { row: this.table.body.length ? 2 : 0, col: 0 };
    const add = (label: string, title: string, act: () => void): void => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = title;
      button.setAttribute('aria-label', title);
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', (event) => {
        event.preventDefault();
        act();
      });
      tools.append(button);
    };

    add('↥', t('上方插入行'), () => {
      const { row } = cell();
      applyRows(view, this.table, (rows) => insertRow(rows, row >= 2 ? row - 1 : 1));
    });
    add('↧', t('下方插入行'), () => {
      const { row } = cell();
      applyRows(view, this.table, (rows) => insertRow(rows, Math.max(row, 1)));
    });
    add('⇤', t('左侧插入列'), () => {
      const { col } = cell();
      applyRows(view, this.table, (rows) => insertColumn(rows, col - 1));
    });
    add('⇥', t('右侧插入列'), () => {
      const { col } = cell();
      applyRows(view, this.table, (rows) => insertColumn(rows, col));
    });
    add('≡', t('本列对齐'), () => {
      const { col } = cell();
      applyRows(view, this.table, (rows) => cycleAlign(rows, col));
    });
    add('⌫', t('删除本行'), () => {
      const { row } = cell();
      if (row >= 2) applyRows(view, this.table, (rows) => deleteRow(rows, row));
    });
    return tools;
  }

  override toDOM(view: EditorView): HTMLElement {
    const host = document.createElement('div');
    host.className = 'cm-md-table';
    const table = document.createElement('table');
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    this.table.head.forEach((cell, col) => headRow.append(this.cell(view, cell, 'th', 0, col)));
    head.append(headRow);
    table.append(head);
    const body = document.createElement('tbody');
    this.table.body.forEach((row, index) => {
      const tr = document.createElement('tr');
      row.forEach((cell, col) => tr.append(this.cell(view, cell, 'td', index + 2, col)));
      body.append(tr);
    });
    table.append(body);
    const scroll = document.createElement('div');
    scroll.className = 'cm-md-table-scroll';
    scroll.append(table);
    host.append(scroll);
    if (this.live) {
      host.append(this.toolbar(view));
      // 结构改动走浮条；这颗按钮留着回源码改（粘贴整张表、改列宽这类）。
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
      if (tr.docChanged) {
        const tables = needRescan(tr, value.tables) ? tablesOf(tr.state) : relocate(value.tables, tr.state, tr.changes);
        return build(tr.state, tables);
      }
      // 换光标位置只重算「哪几张表要露源码」，不重扫全文。
      if (tr.selection) return { tables: value.tables, deco: tableDecorations(tr.state, value.tables, rendered) };
      return value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
  });
}
