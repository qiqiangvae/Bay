import { syntaxTree } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { isInsideFenceBefore } from './fence-languages';
import {
  expandSnippet,
  filterBlocks,
  indentExpandedSnippet,
  SLASH_BLOCKS,
  type SlashBlock,
} from './slash-blocks';

/** 代码 / 链接 / URL 里不弹斜杠菜单。 */
type NodeLike = { name: string; parent: NodeLike | null };

function inVerbatim(context: CompletionContext, pos: number): boolean {
  let node: NodeLike | null = syntaxTree(context.state).resolveInner(pos, -1) as unknown as NodeLike | null;
  while (node) {
    if (/Code|URL|Link/.test(node.name)) return true;
    node = node.parent;
  }
  return false;
}

function applyBlock(view: EditorView, block: SlashBlock, from: number, to: number): void {
  const line = view.state.doc.lineAt(from);
  const indent = /^[ \t]*/.exec(line.text)?.[0] ?? '';
  const expanded = indentExpandedSnippet(expandSnippet(block.snippet, ''), indent);
  view.dispatch({
    changes: { from, to, insert: expanded.text },
    selection: expanded.selectionLength
      ? {
          anchor: from + expanded.cursorOffset,
          head: from + expanded.cursorOffset + expanded.selectionLength,
        }
      : { anchor: from + expanded.cursorOffset },
    scrollIntoView: true,
    userEvent: 'input.complete',
  });
}

/**
 * 行首或空白后的 `/query` 打开块菜单。
 *
 * 复用 CodeMirror 自带的补全弹层：它已经有 ↑↓ / ↵ / Esc / 过滤 / 滚动。
 * 这里只负责「什么时候算斜杠」与「选中后插什么」。
 */
export function slashComplete(context: CompletionContext): CompletionResult | null {
  if (context.view?.composing) return null;

  const line = context.state.doc.lineAt(context.pos);
  const before = context.state.doc.sliceString(line.from, context.pos);
  const match = /(?:^|\s)\/([^\s/]*)$/.exec(before);
  if (!match) return null;

  const from = line.from + match.index + match[0].lastIndexOf('/');
  if (isInsideFenceBefore(context.state.doc.sliceString(0, line.from))) return null;
  if (inVerbatim(context, from)) return null;

  const blocks = filterBlocks(SLASH_BLOCKS, match[1]);
  if (blocks.length === 0) return null;

  const options: Completion[] = blocks.map((block) => ({
    label: `${block.icon}  ${block.label}`,
    detail: block.hint,
    apply: (view: EditorView, _completion: Completion, applyFrom: number, applyTo: number) =>
      applyBlock(view, block, applyFrom, applyTo),
  }));

  return {
    from,
    to: context.pos,
    options,
    filter: false,
    validFor: /^[^\s/]*$/,
  };
}

/** 打字时只在这里叫醒补全弹层；`activateOnTyping` 保持关闭，避免 IME 期间反复唤醒所有源。 */
export function slashTrigger(enabled: () => boolean = () => true): Extension {
  return EditorView.updateListener.of((update) => {
    if (!enabled() || !update.docChanged || update.view.composing) return;
    const view = update.view;
    requestAnimationFrame(() => {
      if (!enabled() || !view.dom.isConnected || view.composing) return;
      const pos = view.state.selection.main.head;
      const line = view.state.doc.lineAt(pos);
      const before = view.state.doc.sliceString(line.from, pos);
      if (!/(?:^|\s)\/[^\s/]*$/.test(before)) return;
      if (isInsideFenceBefore(view.state.doc.sliceString(0, line.from))) return;
      startCompletion(view);
    });
  });
}
