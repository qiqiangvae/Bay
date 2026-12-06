import type { Text } from '@codemirror/state';

/**
 * 代码围栏的「代码头」：语言名 + 复制。
 *
 * 围栏那两行在实时 / 预览态本来就被藏了字、空占一行；这里把开头那行改成一条
 * 低对比的代码头，复制时按渲染后的样子取正文——去掉围栏，也去掉围栏自己那一层缩进。
 * 只算字符串，不碰 DOM 与 CodeMirror；建控件的事在 mddeco。
 */

export type CodeHeader = { lang: string; body: string };

/** 开头围栏：缩进（列表里的围栏可以更深）+ 三个以上反引号或波浪号 + 语言 / 信息串。 */
const OPEN = /^([ \t]*)(`{3,}|~{3,})[ \t]*(.*)$/;

/** 收尾围栏：与开头同一种字符、不短于开场那串，后面不能再有语言名。 */
function isClosingFence(line: string, marker: string): boolean {
  if (!marker) return false;
  const char = marker[0] === '`' ? '`' : '~';
  return new RegExp(`^[ \\t]*${char}{${marker.length},}[ \\t]*$`).test(line);
}

/** 语言名取信息串的第一个 token（`ts title="x"` 只认 `ts`），与围栏上色同一口径。 */
export function fenceLanguage(line: string): string {
  const hit = OPEN.exec(line);
  return hit ? (hit[3].trim().split(/\s+/)[0] ?? '') : '';
}

/** 去掉围栏自己那一层缩进；不足这么多格就全去掉，别把代码里的相对缩进吃掉。 */
function stripIndent(line: string, indent: number): string {
  let at = 0;
  while (at < indent && at < line.length && (line[at] === ' ' || line[at] === '\t')) at += 1;
  return line.slice(at);
}

/**
 * 一段围栏的正文：`first` / `last` 是 FencedCode 节点的首末行（1 基，含围栏）。
 * 末尾的换行收掉——复制一段去终端时，多一个换行就多执行一次。
 */
export function codeHeader(doc: Text, first: number, last: number): CodeHeader {
  const open = OPEN.exec(doc.line(first).text);
  const indent = open ? open[1].length : 0;
  const closed = last > first && isClosingFence(doc.line(last).text, open?.[2] ?? '');
  const end = closed ? last - 1 : last;
  const lines: string[] = [];
  for (let n = first + 1; n <= end; n += 1) lines.push(stripIndent(doc.line(n).text, indent));
  return {
    lang: open ? (open[3].trim().split(/\s+/)[0] ?? '') : '',
    body: lines.join('\n').replace(/\n+$/, ''),
  };
}

/** 代码头的语言名只用来认：太长就截断，别让它把复制键挤出去。 */
export function langLabel(lang: string): string {
  return lang.length > 16 ? `${lang.slice(0, 16)}…` : lang;
}

/** 复制：先用 Clipboard API，WebKit 不给就退回隐藏 textarea + execCommand。 */
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 没授权 / 不是安全上下文：走下面那条旧路。
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-1000px';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}