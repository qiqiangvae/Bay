/**
 * Markdown 里唯一需要「整块换成 HTML」的结构：GFM 表格。
 *
 * 其余的标题、强调、代码、链接、引用都在行内解决（`editor.ts` 的装饰），只有表格跨行——
 * CodeMirror 里跨行替换必须由 StateField 出块级装饰，所以要自己算一次表格块。
 * 这里只留最小解析，口径跟原型一致：行首是 `|`，第二行是分隔行，之后连续的 `|` 行都算表体。
 */

export type MdTable = { start: number; end: number; rows: string[] };

const ROW = /^\s*\|/;
const DELIM = /^\s*\|[\s:|-]+\|?\s*$/;
const FENCE = /^\s*(```|~~~)/;

/** 扫一遍全文找表格块；`start` 是表头所在行号，`end` 是表体后一行（左闭右开，0 基）。 */
export function scanTables(lines: readonly string[]): MdTable[] {
  const tables: MdTable[] = [];
  for (let i = 0; i < lines.length; i++) {
    // 代码围栏里的 `|` 只是示例，不表格化。
    const fence = lines[i].match(FENCE);
    if (fence) {
      const mark = fence[1];
      for (i++; i < lines.length && !lines[i].trimStart().startsWith(mark); i++);
      continue;
    }
    if (!ROW.test(lines[i]) || !DELIM.test(lines[i + 1] ?? '')) continue;
    let j = i;
    while (j < lines.length && ROW.test(lines[j])) j++;
    tables.push({ start: i, end: j, rows: lines.slice(i, j) });
    i = j - 1;
  }
  return tables;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

function esc(text: string): string {
  return text.replace(/[&<>]/g, (ch) => ESC[ch]);
}

/** 单元格里的行内标记：粗体、斜体、行内代码、链接。跟原型同一套正则，够用为止。 */
function inline(text: string): string {
  return esc(text)
    .replace(/`([^`]+)`/g, '\u0001$1\u0002')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<span class="cm-link">$1</span>')
    .replace(/\u0001([^\u0002]*)\u0002/g, '<code>$1</code>');
}

function cells(row: string): string[] {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

/** 一张表格块的 HTML：第一行表头，分隔行丢掉，其余是表体。 */
export function tableHTML(rows: readonly string[]): string {
  const head = cells(rows[0] ?? '');
  const body = rows.slice(2).map(cells);
  const th = head.map((cell) => `<th>${inline(cell)}</th>`).join('');
  const tr = body.map((row) => `<tr>${row.map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`).join('');
  return `<table><tr>${th}</tr>${tr}</table>`;
}
