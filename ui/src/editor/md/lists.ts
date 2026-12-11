import { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import {
  computeListContinuation,
  computeListSoftBreak,
  isLazyListContinuationLine,
  repairIndentedFenceEdit,
} from './list-continuation';
import { renumberChanges } from './list-renumber';

/**
 * 把「纯文本算出的新正文 + 光标」落到 CodeMirror。
 *
 * 用公共前后缀收成一段最小改动：`⌘Z` 一步撤的是这一下回车，而不是整篇替换。
 */
function dispatchComputed(
  view: EditorView,
  computed: { value: string; caret: number },
  userEvent: string,
): boolean {
  const oldDoc = view.state.doc.toString();
  const newDoc = computed.value;
  let prefix = 0;
  const min = Math.min(oldDoc.length, newDoc.length);
  while (prefix < min && oldDoc.charCodeAt(prefix) === newDoc.charCodeAt(prefix)) prefix++;
  let oldEnd = oldDoc.length;
  let newEnd = newDoc.length;
  while (
    oldEnd > prefix &&
    newEnd > prefix &&
    oldDoc.charCodeAt(oldEnd - 1) === newDoc.charCodeAt(newEnd - 1)
  ) {
    oldEnd--;
    newEnd--;
  }
  view.dispatch({
    changes: { from: prefix, to: oldEnd, insert: newDoc.slice(prefix, newEnd) },
    selection: { anchor: Math.min(computed.caret, newDoc.length) },
    scrollIntoView: true,
    userEvent,
  });
  return true;
}

/** 回车续列表 / 引用；`softBreak` 是 ⇧⏎ 的「缩进到列表正文列」。返回 false 表示这一下不是列表。 */
export function listContinuationCommand(view: EditorView, softBreak: boolean): boolean {
  if (view.composing || view.state.readOnly) return false;
  if (view.state.selection.ranges.length > 1) return false;
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc.toString();
  const computed = softBreak
    ? computeListSoftBreak(doc, from, to)
    : computeListContinuation(doc, from, to);
  if (!computed) return false;
  return dispatchComputed(view, computed, 'input.type');
}

/** 懒续行（缩进不足的列表正文）回车：只补一个换行，继续交给下一行。 */
export function lazyListContinuationCommand(view: EditorView): boolean {
  if (view.composing || view.state.readOnly) return false;
  if (view.state.selection.ranges.length > 1) return false;
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc.toString();
  if (!isLazyListContinuationLine(doc, from, to)) return false;
  return dispatchComputed(view, { value: `${doc.slice(0, from)}\n${doc.slice(to)}`, caret: from + 1 }, 'input.type');
}

/**
 * 有序列表编号跟着「增删换行」重排；追加在同一个事务里，所以一步撤销能一起退。
 *
 * 只认 input / delete / move：在编号里逐字编辑不会被抢；粘贴与回车会重排。
 */
export const listRenumberExtension = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  if (!(tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move'))) return tr;

  let structural = false;
  let hasInsert = false;
  let from = Infinity;
  let to = -1;
  tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
    if (inserted.length > 0) hasInsert = true;
    if (inserted.lines > 1 || tr.startState.doc.sliceString(fromA, toA).includes('\n')) structural = true;
    from = Math.min(from, fromB);
    to = Math.max(to, toB);
  });

  if (!structural) {
    if (hasInsert && (tr.isUserEvent('input.type') || tr.isUserEvent('input.paste') || tr.isUserEvent('input'))) {
      const newDoc = tr.newDoc.toString();
      const head = tr.newSelection.main.head;
      const repaired = repairIndentedFenceEdit(newDoc, from, to, head);
      if (repaired) {
        const lineStart = newDoc.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
        const addedLen = repaired.value.length - newDoc.length;
        const addedPrefix = repaired.value.slice(lineStart, lineStart + addedLen);
        return [
          tr,
          {
            changes: { from: lineStart, to: lineStart, insert: addedPrefix },
            selection: { anchor: repaired.caret },
            sequential: true,
          },
        ];
      }
    }
    return tr;
  }

  const changes = renumberChanges(tr.newDoc.toString(), from, to);
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});
