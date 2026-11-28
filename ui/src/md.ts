import { esc } from './format';

/**
 * 卡片与结果面板的正文渲染：agent 的回复是 markdown，直接当纯文本贴上去会把
 * `**粗体**`、反引号、代码围栏露出来。这里只做「这些模型一定会用」的一小撮语法——
 * 段落、标题、列表、引用、代码块、行内代码、粗体——不引第三方 parser。
 * 输入先转义，所以标签与 attribute 不会被 agent 的文本带进来。
 */

function inline(text: string): string {
  return text
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_\n]+)__/g, '<b>$1</b>');
}

const FENCE = /^```[^\n]*$/;
const HEADING = /^(#{1,6})\s+(.+)$/;
const BULLET = /^\s*[-*]\s+(.+)$/;
const NUM = /^\s*\d+[.)]\s+(.+)$/;
const QUOTE = /^>\s?(.*)$/;

function isBlockStart(line: string, next = ''): boolean {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    BULLET.test(line) ||
    NUM.test(line) ||
    QUOTE.test(line) ||
    !line.trim() ||
    /^(---|\*\*\*)$/.test(line) ||
    next.startsWith('```')
  );
}

/** 一段 markdown → HTML。空串给空串；不认识的语法一律当普通段落。 */
export function mdToHtml(source: string): string {
  if (!source.trim()) return '';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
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

    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 2, 6);
      out.push(`<h${level}>${inline(esc(heading[2].trim()))}</h${level}>`);
      index += 1;
      continue;
    }

    if (/^(---|\*\*\*)$/.test(line.trim())) {
      out.push('<hr>');
      index += 1;
      continue;
    }

    if (BULLET.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const hit = BULLET.exec(lines[index]);
        if (!hit) break;
        items.push(`<li>${inline(esc(hit[1].trim()))}</li>`);
        index += 1;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (NUM.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const hit = NUM.exec(lines[index]);
        if (!hit) break;
        items.push(`<li>${inline(esc(hit[1].trim()))}</li>`);
        index += 1;
      }
      out.push(`<ol>${items.join('')}</ol>`);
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
      out.push(`<blockquote>${inline(esc(parts.join(' ')))}</blockquote>`);
      continue;
    }

    // 段落：一直吃到空行或下一个块级开头；软换行按空格接起来。
    const parts: string[] = [line.trim()];
    index += 1;
    while (index < lines.length && !isBlockStart(lines[index])) {
      parts.push(lines[index].trim());
      index += 1;
    }
    out.push(`<p>${inline(esc(parts.join(' ')))}</p>`);
  }
  return out.join('');
}
