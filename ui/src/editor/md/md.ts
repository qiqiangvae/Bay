import { esc } from '../../format';
import { isTableStart, mdInline, scanTables, tableHTML } from './markdown';

/**
 * 正文渲染：agent 的回复是 markdown，直接当纯文本贴上去会把 `**粗体**`、反引号、代码围栏露出来。
 *
 * 三个地方共用这一份——Agent 卡片、结果面板、文档面板（帮助 / 更新日志）。差别只在样式档：
 * 同一段 HTML 在 `.md` 里是卡片字号，在 `.doc` 里是文档字号，渲染器不知道自己被谁用。
 *
 * 不引第三方 parser：只做「这些模型与文档一定会用」的那一撮语法——段落、标题、两级列表、
 * 引用、代码块、表格、行内代码与强调、链接。输入先转义，标签与 attribute 带不进来。
 */

export type MdOptions = {
  /** 标题带 id，文档面板的目录靠它跳转；卡片与结果面板不需要。 */
  anchor?: boolean;
  /**
   * id 前缀。更新日志在一页里铺好几版，每版都有「新增 / 修复」这种同名标题，
   * 不隔开就会撞 id，锚点跳到第一份上去。
   */
  idPrefix?: string;
};

const FENCE = /^```[^\n]*$/;
const HEADING = /^(#{1,6})\s+(.+)$/;
const LIST = /^(\s*)([-*]|\d+[.)])\s+(.+)$/;
const QUOTE = /^>\s?(.*)$/;
const RULE = /^(---|\*\*\*)$/;

/** 标题锚点：中文直接进 id。文档里没有重复标题，真撞了再说。 */
function anchorOf(text: string): string {
  return `md-${text.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
}

type ListRow = { ordered: boolean; text: string; children: ListRow[] };

/** GFM 任务清单：`- [ ] 待办` / `- [x] 完成`。勾选框是只读的，改状态回到源码里改。 */
const TASK = /^\[( |x|X)\]\s+(.*)$/;

function checkboxHTML(done: boolean): string {
  return `<input class="mdtask" type="checkbox" disabled${done ? ' checked' : ''}>`;
}

/** 连续的列表行：缩进的是上一项的子项，只认两级——帮助与更新日志用不到三层。 */
function parseList(lines: readonly string[], index: number): { rows: ListRow[]; next: number } {
  const rows: ListRow[] = [];
  let i = index;
  while (i < lines.length) {
    const hit = LIST.exec(lines[i]);
    if (!hit) break;
    const row: ListRow = { ordered: /\d/.test(hit[2]), text: hit[3].trim(), children: [] };
    const parent = rows[rows.length - 1];
    if (hit[1] && parent) parent.children.push(row);
    else rows.push(row);
    i += 1;
  }
  return { rows, next: i };
}

function listHTML(rows: readonly ListRow[]): string {
  let out = '';
  let i = 0;
  while (i < rows.length) {
    const ordered = rows[i].ordered;
    const items: string[] = [];
    while (i < rows.length && rows[i].ordered === ordered) {
      const row = rows[i];
      const sub = row.children.length ? listHTML(row.children) : '';
      const task = TASK.exec(row.text);
      const body = task
        ? `${checkboxHTML(task[1] !== ' ')}${mdInline(task[2], 'a')}`
        : mdInline(row.text, 'a');
      items.push(`<li${task ? ' class="task"' : ''}>${body}${sub}</li>`);
      i += 1;
    }
    out += ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`;
  }
  return out;
}

/** 一段 markdown → HTML。空串给空串；不认识的语法一律当普通段落。 */
export function mdToHtml(source: string, options: MdOptions = {}): string {
  if (!source.trim()) return '';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const tables = new Map(scanTables(lines).map((table) => [table.start, table]));
  /** 这一行会不会开一个新的块：段落一直吃到它为止。 */
  const startsBlock = (i: number): boolean =>
    !lines[i].trim() ||
    FENCE.test(lines[i]) ||
    HEADING.test(lines[i]) ||
    LIST.test(lines[i]) ||
    QUOTE.test(lines[i]) ||
    RULE.test(lines[i].trim()) ||
    tables.has(i) ||
    isTableStart(lines[i], lines[i + 1] ?? '');

  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (FENCE.test(line)) {
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !FENCE.test(lines[index])) {
        body.push(lines[index]);
        index += 1;
      }
      index += 1;
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }

    const table = tables.get(index);
    if (table) {
      out.push(tableHTML(table.rows, 'a'));
      index = table.end;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      const id = options.anchor ? ` id="${options.idPrefix ?? ''}${anchorOf(text)}"` : '';
      out.push(`<h${level}${id}>${mdInline(text, 'a')}</h${level}>`);
      index += 1;
      continue;
    }

    if (RULE.test(line.trim())) {
      out.push('<hr>');
      index += 1;
      continue;
    }

    if (LIST.test(line)) {
      const { rows, next } = parseList(lines, index);
      out.push(listHTML(rows));
      index = next;
      continue;
    }

    if (QUOTE.test(line)) {
      const parts: string[] = [];
      while (index < lines.length) {
        const hit = QUOTE.exec(lines[index]);
        if (!hit) break;
        parts.push(hit[1].trim());
        index += 1;
      }
      out.push(`<blockquote>${mdInline(parts.join(' '), 'a')}</blockquote>`);
      continue;
    }

    // 段落：一直吃到空行或下一个块级开头；软换行按空格接起来。
    const parts: string[] = [line.trim()];
    index += 1;
    while (index < lines.length && !startsBlock(index)) {
      parts.push(lines[index].trim());
      index += 1;
    }
    out.push(`<p>${mdInline(parts.join(' '), 'a')}</p>`);
  }
  return out.join('');
}

/**
 * 文档目录：从渲染好的 HTML 里取 h2。跟正文一次渲染出来，
 * 不必再为目录解析一遍源码（也就不会与正文的围栏、缩进口径打架）。
 */
export function mdTOC(html: string): { id: string; text: string }[] {
  return [...html.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)].map((hit) => ({
    id: hit[1],
    text: hit[2].replace(/<[^>]*>/g, ''),
  }));
}
