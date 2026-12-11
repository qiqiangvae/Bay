import { frontMatterRange } from './markdown';

/**
 * 编辑页右侧大纲与状态区的字数：都只读正文，不碰 CodeMirror。
 *
 * 大纲认三种标题：ATX（`# 标题`）、setext（下一行是 `===` / `---`）。代码围栏里的 `#`
 * 是注释不是标题，front matter 里的 `key:` 也不是，先按围栏与 front matter 剪掉。
 */

/**
 * `depth` 是折进大纲树的层，从 0 起逐层 +1，与文章自己的级数（1–6）无关：
 * 跳级（`#` 直接接 `###`）只算折一层，所以总能缩得进窄栏。
 * `parent` 是指向父标题在数组里的下标，顶层是 -1。
 */
export type OutlineItem = { level: number; text: string; line: number; depth: number; parent: number };

const ATX = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const FENCE = /^ {0,3}(```|~~~)/;

/** 一行的标题（去掉结尾那串 `#`）；不是标题行就 null。 */
function atxOf(line: string): { level: number; text: string } | null {
  const hit = ATX.exec(line);
  if (!hit) return null;
  const text = hit[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
  return text ? { level: hit[1].length, text } : null;
}

/** 正文里的标题清单，按行号排；`line` 是 0 基行号。 */
export function outlineOf(text: string): OutlineItem[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const front = frontMatterRange(lines);
  const heads: { level: number; text: string; line: number }[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (front && i >= front.start && i <= front.end) continue;
    const fenceHit = FENCE.exec(lines[i]);
    if (fenceHit) {
      if (fence) {
        if (lines[i].trimStart().startsWith(fence)) fence = null;
      } else {
        fence = fenceHit[1];
      }
      continue;
    }
    if (fence) continue;
    const atx = atxOf(lines[i]);
    if (atx) {
      heads.push({ level: atx.level, text: atx.text, line: i });
      continue;
    }
    // setext：这一行有字，下一行是 === / ---（`---` 前面空一行时是分隔线，不算标题）。
    if (!lines[i].trim()) continue;
    const next = lines[i + 1] ?? '';
    const setext = SETEXT.exec(next);
    if (setext && !/^\s*$/.test(lines[i])) {
      heads.push({ level: setext[1][0] === '=' ? 1 : 2, text: lines[i].trim(), line: i });
      i += 1;
    }
  }
  // 折叠：最近一个级数更浅的标题就是父标题；找不到（或与栈顶同级）就落到父标题那一层。
  const items: OutlineItem[] = [];
  const open: number[] = [];
  heads.forEach((head) => {
    while (open.length && heads[open[open.length - 1]].level >= head.level) open.pop();
    const parent = open.length ? open[open.length - 1] : -1;
    items.push({ ...head, depth: parent < 0 ? 0 : items[parent].depth + 1, parent });
    open.push(items.length - 1);
  });
  return items;
}

/** 字数：非空白字符数。中文按字算、英文也按字符算——状态区只要一个稳定的量。 */
export function charCount(text: string): number {
  let count = 0;
  for (const ch of text) if (!/\s/.test(ch)) count++;
  return count;
}
