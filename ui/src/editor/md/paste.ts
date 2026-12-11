import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { clipboardHtmlToMarkdown } from './html-paste';
import { clipboardTableToMarkdown } from './table-paste';

/**
 * 网页 / Word / Excel 粘贴：先认表格，再认富文本；转不出 Markdown 就交回默认粘贴。
 *
 * IDE 里复制出来的彩色 `<span>` 会被 `clipboardHtmlToMarkdown` 的结构判定挡掉，
 * 不会把普通代码粘成一段文字。
 */
export function richPasteExtension(): Extension {
  return EditorView.domEventHandlers({
    paste: (event, view) => {
      const data = event.clipboardData;
      if (!data || view.state.readOnly || view.composing) return false;

      const html = data.getData('text/html');
      const plain = data.getData('text/plain');
      if (!html && !plain) return false;

      const markdown =
        clipboardTableToMarkdown(html, plain) ?? clipboardHtmlToMarkdown(html, plain);
      if (!markdown) return false;

      event.preventDefault();
      insert(view, markdown);
      return true;
    },
  });
}

function insert(view: EditorView, text: string): void {
  const { from, to } = view.state.selection.main;
  const startLine = view.state.doc.lineAt(from);
  const endLine = view.state.doc.lineAt(to);
  const lead = view.state.sliceDoc(startLine.from, from).trim() ? '\n\n' : '';
  const tail = view.state.sliceDoc(to, endLine.to).trim() ? '\n\n' : '';
  const block = text.includes('\n') || /^(?:#{1,6}\s|[-*+]\s|\d+\.\s|>|\||```|~~~|\$\$)/.test(text);
  const content = block ? `${lead}${text}${tail}` : text;
  view.dispatch({
    changes: { from, to, insert: content },
    selection: { anchor: from + content.length },
    userEvent: 'input.paste',
    scrollIntoView: true,
  });
}
