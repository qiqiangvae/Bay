import { cellRanges, columnAligns, frontMatterRange, scanTables, type TableAlign } from './markdown';

/**
 * Markdown 的格式化：只做**不改变语义**的整理，跑两遍结果一样（幂等）。
 *
 * 做这几件事：
 * - 行尾空白去掉；两个以上空格或结尾反斜杠是 markdown 的硬换行，统一成两个空格留着；
 * - 连续空行压成一个，文件末尾留恰好一个换行；
 * - 标题 `#` 与正文之间多个空格 / 制表符统一成一个；
 * - 无序列表的 `*` / `+` 统一成 `-`（缩进不动，嵌套层级照旧）。
 * - 表格按显示宽度对齐列（东亚宽字符按 2 算）。
 *
 * 不做的：代码围栏里的内容一个字节都不动（行尾空白在代码里可能是有意的）、front matter 原样、
 * 有序列表的编号不动、全角标点不替换、`# ` 与 `#` 的语义差别不猜（`#标题` 是正文，不硬加空格）。
 */
export function formatMarkdown(source: string): string {
  const lines = source.split('\n');
  const front = frontMatterRange(lines);
  const tables = new Map(scanTables(lines).map((table) => [table.start, table]));
  const out: string[] = [];
  let fence: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (front && i >= front.start && i <= front.end) {
      out.push(raw);
      continue;
    }

    const fenceHit = /^\s{0,3}(```|~~~)/.exec(raw);
    if (fenceHit) {
      const mark = fenceHit[1];
      if (!fence) fence = mark;
      else if (raw.trimStart().startsWith(fence)) fence = null;
      out.push(raw);
      continue;
    }
    // 围栏内部是代码：空白与标记都可能是有意的，不动。
    if (fence) {
      out.push(raw);
      continue;
    }

    const table = tables.get(i);
    if (table) {
      out.push(...formatTable(table.rows));
      i = table.end - 1;
      continue;
    }

    const line = tidyLine(raw);
    if (!line) {
      // 空行压成一个：上一行已经是空行（或还没有内容）就不再加。
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    out.push(line);
  }

  while (out.length && out[0] === '') out.shift();
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.length ? `${out.join('\n')}\n` : '';
}

/** 一行的整理；整行空白返回空串（交给空行压缩）。 */
function tidyLine(raw: string): string {
  if (!raw.trim()) return '';

  // 标题：只在「已经是标题」（`#` 后至少一个空白）时把空白收成一个。
  // `#标题` 在 markdown 里是正文，不硬加空格——那是改语义，不是整理。
  const heading = /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(raw);
  if (heading) {
    const marks = heading[1];
    const text = heading[2].replace(/[ \t]+$/, '');
    return text ? `${marks} ${text}` : `${marks} `;
  }

  // 无序列表标记统一成 `-`；缩进原样，`*斜*` 这种前面没空白的行首星号不会被误伤。
  const list = /^([ \t]*)([*+])([ \t]+)(.*)$/.exec(raw);
  const body = list ? `${list[1]}-${list[3]}${list[4]}` : raw;
  return tidyEnd(body);
}

/** 行尾：硬换行（结尾反斜杠、或两个以上空格）保留语义，统一写成两个空格；其余空白去掉。 */
function tidyEnd(line: string): string {
  const trail = /[ \t]+$/.exec(line)?.[0] ?? '';
  const body = line.slice(0, line.length - trail.length);
  if (/\\$/.test(body)) return body;
  // 制表符不算 markdown 的硬换行（必须是两个空格），所以只有全空格的尾部才保留。
  if (trail.length >= 2 && !trail.includes('\t')) return `${body}  `;
  return body;
}

/* ============================== 表格对齐 ============================== */

/** 东亚宽字符区间（近似就够）：CJK、谚文、全角标点这些按两格算。 */
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/;

/** 一行的显示宽度：宽字符 2、组合记号为 0、其余 1。 */
export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (/\u0300-\u036f|\u200d|\ufe0e|\ufe0f/.test(ch)) continue;
    width += WIDE.test(ch) ? 2 : 1;
  }
  return width;
}

/** 按显示宽度补齐：左对齐右补空格、右对齐左补空格、居中两边各一半。 */
function pad(text: string, width: number, align: TableAlign): string {
  const slack = Math.max(0, width - displayWidth(text));
  if (align === 'right') return `${' '.repeat(slack)}${text}`;
  if (align === 'center') {
    const left = Math.floor(slack / 2);
    return `${' '.repeat(left)}${text}${' '.repeat(slack - left)}`;
  }
  return `${text}${' '.repeat(slack)}`;
}

/** 一行的单元格文本（已去两侧空白）。 */
function cellsOfRow(row: string): string[] {
  return cellRanges(row).map(({ from, to }) => row.slice(from, to));
}

/**
 * 一张表按列宽重排。列数与表头对不上的表（用户还没补全的那一行）原样留着——
 * 强行对齐会把它裁掉一列，那是在改内容。
 */
export function formatTable(rows: readonly string[]): string[] {
  if (rows.length < 2) return [...rows];
  // 表可以缩进在列表项里（GFM 允许 0–3 格）：重排时把表头那段缩进带上，别把表挪出列表项。
  const indent = /^ */.exec(rows[0])?.[0] ?? '';
  const head = cellsOfRow(rows[0]);
  const bodyRows = rows.slice(2).map(cellsOfRow);
  if (bodyRows.some((row) => row.length !== head.length) || !head.length) return [...rows];

  const aligns = columnAligns(rows);
  // 每列的下限：GFM 分隔行至少 3 个横线，对齐用的冒号还要占位，所以左 / 中 / 右分别是 3 / 5 / 4。
  const minWidth = (align: TableAlign): number => (align === 'center' ? 5 : align === 'right' ? 4 : 3);
  const widths = head.map((cell, index) => {
    const column = [cell, ...bodyRows.map((row) => row[index] ?? '')];
    return Math.max(minWidth(aligns[index] ?? 'left'), ...column.map((text) => displayWidth(text)));
  });

  const render = (cells: readonly string[]): string =>
    `${indent}| ${cells.map((cell, index) => pad(cell, widths[index], aligns[index] ?? 'left')).join(' | ')} |`;

  // 分隔行按对齐重写：`---` / `:---` / `:---:` / `---:`，总宽度跟列宽对齐（每列至少 3 个横线）。
  const delimiter = aligns.map((align, index) => {
    const width = widths[index] ?? 3;
    const span = Math.max(3, width - (align === 'center' ? 2 : align === 'right' ? 1 : 0));
    if (align === 'center') return `:${'-'.repeat(span)}:`;
    if (align === 'right') return `${'-'.repeat(span)}:`;
    return '-'.repeat(span);
  });
  const divider = `${indent}| ${delimiter.join(' | ')} |`;

  return [render(head), divider, ...bodyRows.map(render)];
}

/** 这份正文本来就已经整齐了吗：格式化前后一个字都没变。 */
export function isFormatted(source: string): boolean {
  return formatMarkdown(source) === source;
}
