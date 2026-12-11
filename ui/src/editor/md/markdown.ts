import { esc } from '../../format';
import { t } from '../../i18n';

/**
 * Markdown 的字符串工具：表格扫描 + 行内标记。
 *
 * 这里只做「纯字符串进、HTML 出」：不碰 DOM、不碰 CodeMirror。编辑页的表格 widget
 * （`mdtables.ts`）与正文渲染器（`md.ts`）因此共用同一份解析，不必各写一套正则。
 *
 * 链接落成什么由调用方给：编辑器里点不动，用 `span`；正文里要能点，用 `a`——而 `a`
 * 只认 http(s) 与页内锚点，别的 scheme 降级成纯文本，免得模型输出带进来一个可点的 `javascript:`。
 */

export type LinkMode = 'a' | 'span';

/** 正文里的链接只放行这两种；`#anchor` 是文档面板的目录跳转。 */
const SAFE_HREF = /^(https?:\/\/[^\s"']+|#[^\s"']*)$/;

function link(label: string, href: string, mode: LinkMode): string {
  if (mode === 'span') return `<span class="cm-link">${label}</span>`;
  if (!SAFE_HREF.test(href)) return label;
  return `<a href="${href}" target="_blank" rel="noreferrer">${label}</a>`;
}

/**
 * 链接地址的样子：`(<地址>)` 是 markdown 里「地址带空格」的写法（`![](<./我的 图.png>)`），
 * 这里剥掉尖括号；其余按第一个空白前那段算，后面的 `"title"` 不参与。
 */
export function destOf(raw: string): string {
  const body = raw.trim();
  if (body.startsWith('<') && body.endsWith('>')) return body.slice(1, -1);
  return body.split(/\s+/)[0] ?? '';
}

/**
 * 图片落成一枚说明：卡片与文档面板里不去读本地文件（那要走 IPC、还要处理相对路径），
 * 编辑页的预览与实时是另一条路——那边由 CodeMirror 的 widget 真的把图画出来。
 */
function imageChip(alt: string, src: string): string {
  const label = alt.trim() || src.split('/').filter(Boolean).pop() || t('图片');
  return `<span class="mdimg" title="${src}">${label}</span>`;
}

/**
 * 行内标记：行内代码、粗体、斜体、图片、链接。够用为止，不认识的语法原样留着。
 * 行内代码先换成占位符再处理强调，这样 `` `**x**` `` 里的星号不会被当成粗体。
 */
export function mdInline(text: string, mode: LinkMode = 'span'): string {
  return esc(text)
    .replace(/`([^`]+)`/g, '\u0001$1\u0002')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    // 图片先收掉，否则它的方括号会被下面的链接规则吃掉一半。地址可以是 `<带 空格 的路径>`。
    .replace(/!\[([^\]]*)\]\((<[^>]*>|[^)\s]+)\)/g, (_whole, alt: string, src: string) => imageChip(alt, destOf(src)))
    .replace(/\[([^\]]+)\]\((<[^>]*>|[^)\s]+)\)/g, (_whole, label: string, href: string) => link(label, destOf(href), mode))
    .replace(/\u0001([^\u0002]*)\u0002/g, '<code>$1</code>');
}

/* ============================== 表格 ============================== */

/**
 * Markdown 里唯一需要「整块换成 HTML」的结构：GFM 表格。
 *
 * 其余的标题、强调、代码、链接都在行内解决（`editor/index.ts` 的装饰），只有表格跨行——
 * CodeMirror 里跨行替换必须由 StateField 出块级装饰，所以要自己算一次表格块。
 * 这里只留最小解析，口径跟原型一致：行首是 `|`，第二行是分隔行，之后连续的 `|` 行都算表体。
 */

export type MdTable = { start: number; end: number; rows: string[] };

/** 行首最多 3 格缩进加 `|`：4 空格在 markdown 里是缩进代码块，不是表。 */
const ROW = /^ {0,3}\|/;
const DELIM = /^\s*\|[\s:|-]+\|?\s*$/;
const FENCE = /^\s*(```|~~~)/;

/** 这一行是不是一张表的表头：下一行得是分隔行。 */
export function isTableStart(line: string, next: string): boolean {
  return ROW.test(line) && DELIM.test(next);
}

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
    if (!isTableStart(lines[i], lines[i + 1] ?? '')) continue;
    let j = i;
    while (j < lines.length && ROW.test(lines[j])) j++;
    tables.push({ start: i, end: j, rows: lines.slice(i, j) });
    i = j - 1;
  }
  return tables;
}

/**
 * 一行的单元格边界（0 基、相对该行、已去掉两侧空白）。
 * `\|` 是单元格里写字面竖线的转义，不当分隔符。
 */
export function cellRanges(line: string): { from: number; to: number }[] {
  const bounds: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++; // 被转义的字符不参与分隔
    else if (line[i] === '|') bounds.push(i);
  }
  if (!bounds.length) return [];
  const edges = [-1, ...bounds, line.length];
  const spans: { from: number; to: number }[] = [];
  for (let k = 0; k + 1 < edges.length; k++) {
    let from = edges[k] + 1;
    let to = edges[k + 1];
    while (from < to && /\s/.test(line[from])) from++;
    while (to > from && /\s/.test(line[to - 1])) to--;
    spans.push({ from, to });
  }
  // 首尾那两段在管道外面（行首的缩进也算在外面），不是单元格。
  if (line[line.length - line.trimStart().length] === '|') spans.shift();
  if (line.trimEnd().endsWith('|')) spans.pop();
  return spans;
}

/** 单元格正文的 HTML：把 `\|` 还原成竖线再走行内标记。 */
export function cellHTML(text: string, mode: LinkMode = 'span'): string {
  return mdInline(text.replace(/\\\|/g, '|'), mode);
}

/** 单元格里敲进去的正文 → 写回源码的形态：折成一行、去两侧空白、裸竖线转义。 */
export function cellText(input: string): string {
  const flat = input.replace(/\s*\n\s*/g, ' ').trim();
  let out = '';
  for (let i = 0; i < flat.length; i++) {
    const ch = flat[i];
    if (ch === '\\') {
      out += ch + (flat[i + 1] ?? '');
      i++;
    } else {
      out += ch === '|' ? '\\|' : ch;
    }
  }
  return out;
}

function cells(row: string): string[] {
  return cellRanges(row).map(({ from, to }) => row.slice(from, to));
}

/** 一张表格块的 HTML：第一行表头，分隔行丢掉，其余是表体。 */
export function tableHTML(rows: readonly string[], mode: LinkMode = 'span'): string {
  const head = cells(rows[0] ?? '');
  const aligns = columnAligns(rows);
  const body = rows.slice(2).map(cells);
  const align = (index: number): string => (aligns[index] === 'left' ? '' : ` style="text-align:${aligns[index]}"`);
  const th = head.map((cell, index) => `<th${align(index)}>${cellHTML(cell, mode)}</th>`).join('');
  const tr = body
    .map((row) => `<tr>${row.map((cell, index) => `<td${align(index)}>${cellHTML(cell, mode)}</td>`).join('')}</tr>`)
    .join('');
  return `<table><tr>${th}</tr>${tr}</table>`;
}

/* ============================== 表格的结构 ============================== */

export type TableAlign = 'left' | 'center' | 'right';

/** 分隔行里每一列的对齐：`:---:` 居中、`---:` 右、其余左（GFM 只认这三种）。 */
export function columnAligns(rows: readonly string[]): TableAlign[] {
  return cells(rows[1] ?? '').map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    return left && right ? 'center' : right ? 'right' : 'left';
  });
}

/** 一组单元格写回一行源码：两侧留管道、空单元格留空。 */
function rowText(cells: readonly string[]): string {
  return `| ${cells.join(' | ')} |`;
}

/** 加一列（插在 `after` 之后，0 基；`-1` 是插到最前）；分隔行补 `---`，其余补空。 */
export function insertColumn(rows: readonly string[], after: number, count = 1): string[] {
  const head = cells(rows[0] ?? '');
  if (after < -1 || after >= head.length) return [...rows];
  const blanks = Math.max(1, Math.trunc(count));
  return rows.map((row, index) => {
    const list = cells(row);
    list.splice(after + 1, 0, ...Array.from({ length: blanks }, () => (index === 1 ? '---' : '')));
    return rowText(list);
  });
}

/** 删一列；只剩一列时不动——GFM 没有 0 列的表。 */
export function deleteColumn(rows: readonly string[], index: number): string[] {
  const head = cells(rows[0] ?? '');
  if (head.length <= 1 || index < 0 || index >= head.length) return [...rows];
  return rows.map((row) => {
    const list = cells(row);
    list.splice(index, 1);
    return rowText(list);
  });
}

/** 在 `after` 这一行之后加 `count` 行空行（调用方保证 after >= 1 且落在表内）。 */
export function insertRow(rows: readonly string[], after: number, count = 1): string[] {
  const cols = cells(rows[0] ?? '').length;
  const next = [...rows];
  const blanks = Array.from({ length: Math.max(1, Math.trunc(count)) }, () => rowText(Array.from({ length: cols }, () => '')));
  next.splice(after + 1, 0, ...blanks);
  return next;
}

/** 删一行；表头与分隔行不给删。 */
export function deleteRow(rows: readonly string[], index: number): string[] {
  if (index < 2 || index >= rows.length) return [...rows];
  return rows.filter((_, at) => at !== index);
}

/** 本列对齐切一档：左 → 中 → 右 → 左。 */
export function cycleAlign(rows: readonly string[], index: number): string[] {
  const aligns = columnAligns(rows);
  if (index < 0 || index >= aligns.length) return [...rows];
  const next: Record<TableAlign, string> = {
    left: ':---:',
    center: '---:',
    right: '---',
  };
  const delimiter = cells(rows[1] ?? '');
  delimiter[index] = next[aligns[index]];
  return rows.map((row, at) => (at === 1 ? rowText(delimiter) : row));
}

/* ============================== Front matter ============================== */

/** front matter 在文件里的行区间（0 基，两端都含）。 */
export type FrontMatter = { start: number; end: number };

/** `key: value` 那一行的样子：不要求值非空（`title:` 也合法）。 */
const FRONT_KEY = /^[^\s#][^:]*:\s?.*$/;

/**
 * YAML front matter 的判据：**第一行**是 `---`，之后 60 行内有一条 `---` / `...` 收尾，
 * 中间至少有一行 `key:`。只认开头——正文中间的 `---` 是分隔线，不是 front matter。
 */
export function frontMatterRange(lines: readonly string[]): FrontMatter | null {
  if (lines.length < 3 || lines[0].trim() !== '---') return null;
  const limit = Math.min(lines.length, 60);
  for (let i = 1; i < limit; i++) {
    const line = lines[i].trim();
    if (line === '---' || line === '...') {
      const body = lines.slice(1, i).filter((row) => FRONT_KEY.test(row.trim()));
      return body.length ? { start: 0, end: i } : null;
    }
  }
  return null;
}
