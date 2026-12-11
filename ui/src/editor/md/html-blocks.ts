import { StateField, type EditorState, type Extension, type Range, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { t } from '../../i18n';

/**
 * 原始 HTML 块：`<div>` / `<details>` / `<table>` / `<figure>` 这一类整段渲染。
 *
 * 渲染前去掉脚本、事件属性与 `javascript:` 地址；只做「把本地 Markdown 里的
 * 静态 HTML 显示出来」，不执行任何脚本。光标压住块时退回源码，实时态块右上角
 * 留一枚「改源码」。
 */

const HTML_BLOCK_TAGS = [
  'table',
  'div',
  'details',
  'figure',
  'blockquote',
  'pre',
  'section',
  'article',
  'aside',
] as const;

const BLOCK_START_RE = new RegExp(`^\\s*<(${HTML_BLOCK_TAGS.join('|')})\\b[^>]*>`, 'i');

/** 找到从 `startIndex` 开始的 HTML 块结束行；没有完整块时返回 null。 */
function findBlockEnd(lines: readonly string[], startIndex: number): number | null {
  const first = lines[startIndex];
  if (first == null) return null;
  const start = BLOCK_START_RE.exec(first);
  if (!start) return null;

  const tag = start[1].toLowerCase();
  const tokenRe = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
  let depth = 0;
  for (let index = startIndex; index < lines.length; index++) {
    tokenRe.lastIndex = 0;
    for (const match of lines[index].matchAll(tokenRe)) {
      if (/^<\//.test(match[0])) depth--;
      else if (!/\/\s*>$/.test(match[0])) depth++;
    }
    if (depth === 0) return index;
  }

  // CommonMark Type-6 允许不闭合的块（遇到空行结束）；只有带属性或内部还有标签时才认。
  let contiguousEnd = startIndex;
  let hasChildHtml = false;
  const openSameTagRe = new RegExp(`^\\s*<${tag}\\b[^>]*>`, 'i');
  for (let index = startIndex + 1; index < lines.length; index++) {
    if (lines[index].trim() === '') break;
    if (openSameTagRe.test(lines[index])) break;
    contiguousEnd = index;
    if (/<\/?[a-z][a-z0-9]*\b[^>]*>/i.test(lines[index])) hasChildHtml = true;
  }
  const openingHasAttr = /^<[a-z][a-z0-9]*\s+[a-z][a-z0-9:-]*\s*=/i.test(start[0].trim());
  return openingHasAttr || hasChildHtml ? contiguousEnd : null;
}

function sanitize(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll('script, style, iframe, object, embed, link, meta, base')) {
    element.remove();
  }
  for (const element of template.content.querySelectorAll('*')) {
    for (const attr of [...element.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc') {
        element.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'src') && /^(?:javascript|data:text\/html)/.test(value)) {
        element.removeAttribute(attr.name);
      } else if (name === 'style' && /url\s*\(|expression\s*\(/i.test(value)) {
        element.removeAttribute(attr.name);
      }
    }
  }
  return template.content;
}

class HtmlBlockWidget extends WidgetType {
  constructor(
    readonly html: string,
    readonly from: number,
    readonly rendered: boolean,
  ) {
    super();
  }

  override eq(other: HtmlBlockWidget): boolean {
    return other.html === this.html && other.from === this.from && other.rendered === this.rendered;
  }

  override toDOM(view: EditorView): HTMLElement {
    const host = document.createElement('div');
    host.className = 'cm-md-html-block';
    host.appendChild(sanitize(this.html));
    if (!this.rendered) {
      const source = document.createElement('button');
      source.type = 'button';
      source.className = 'cm-md-html-src';
      source.textContent = t('改源码');
      source.title = t('在这段 HTML 的源码里改');
      source.addEventListener('mousedown', (event) => event.preventDefault());
      source.addEventListener('click', (event) => {
        event.preventDefault();
        view.dispatch({
          selection: { anchor: Math.min(this.from + 1, view.state.doc.length) },
          scrollIntoView: true,
        });
        view.focus();
      });
      host.append(source);
    }
    return host;
  }
}

type HtmlBlock = { from: number; to: number; html: string };

function scanBlocks(state: EditorState): HtmlBlock[] {
  const out: HtmlBlock[] = [];
  const lines = state.doc.toString().split('\n');
  let fence: string | null = null;
  for (let index = 0; index < lines.length; index++) {
    const fenceHit = /^\s*(```|~~~)/.exec(lines[index]);
    if (fenceHit) {
      if (!fence) fence = fenceHit[1][0];
      else if (lines[index].trimStart().startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;

    const end = findBlockEnd(lines, index);
    if (end === null) continue;
    out.push({
      from: state.doc.line(index + 1).from,
      to: state.doc.line(end + 1).to,
      html: lines.slice(index, end + 1).join('\n'),
    });
    index = end;
  }
  return out;
}

function touched(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((range) => range.head >= from && range.head <= to);
}

function blockDecorations(state: EditorState, blocks: readonly HtmlBlock[], rendered: boolean): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const block of blocks) {
    if (!rendered && touched(state, block.from, block.to)) continue;
    out.push(
      Decoration.replace({
        widget: new HtmlBlockWidget(block.html, block.from, rendered),
        block: true,
      }).range(block.from, block.to),
    );
  }
  return Decoration.set(out, true);
}

type HtmlBlockState = { blocks: HtmlBlock[]; deco: DecorationSet };

function changedText(tr: Transaction): string {
  let text = '';
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    text += tr.startState.doc.sliceString(fromA, toA) + inserted.toString();
  });
  return text;
}

function touchesBlocks(tr: Transaction, blocks: readonly HtmlBlock[]): boolean {
  if (blocks.length === 0) return false;
  let touchedBlock = false;
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    if (touchedBlock) return;
    touchedBlock = blocks.some((block) => fromB <= block.to && toB >= block.from);
  });
  return touchedBlock;
}

function htmlBlockFieldFor(rendered: boolean) {
  return StateField.define<HtmlBlockState>({
    create: (state) => {
      const blocks = scanBlocks(state);
      return { blocks, deco: blockDecorations(state, blocks, rendered) };
    },
    update(value, tr) {
      if (tr.docChanged) {
        if (!changedText(tr).includes('<') && !touchesBlocks(tr, value.blocks)) {
          const blocks = value.blocks.map((block) => ({
            ...block,
            from: tr.changes.mapPos(block.from, -1),
            to: tr.changes.mapPos(block.to, 1),
          }));
          return { blocks, deco: blockDecorations(tr.state, blocks, rendered) };
        }
        const blocks = scanBlocks(tr.state);
        return { blocks, deco: blockDecorations(tr.state, blocks, rendered) };
      }
      if (tr.selection) {
        return { blocks: value.blocks, deco: blockDecorations(tr.state, value.blocks, rendered) };
      }
      return value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
  });
}

export function htmlBlockExtension(rendered = false): Extension {
  return [htmlBlockFieldFor(rendered)];
}
