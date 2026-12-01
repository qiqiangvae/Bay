import type { EditorState } from '@codemirror/state';
import { t } from './i18n';

/**
 * 编辑页里「纯判断」的那一半：存盘结论的判读、光标位置怎么念。
 *
 * 单独放一份是为了能测——`editor.ts` 一进来就会拉 CodeMirror 的视图层（要 DOM），
 * 而这里只有逻辑：谁都没写成就不能放人走，这些就是关面板 / 退出的闸门。
 */

/** 一份文档的存盘结论：调用方（关面板 / 退出）只看它决定要不要放人走。 */
export type SaveOutcome = 'skipped' | 'saved' | 'conflict' | 'failed';

/** 一次补存里没写成的那些。 */
export type FlushFailure = { path: string; conflict: boolean };

/** 补存结果的判读：只有「写成 / 本来就不用写」算过，冲突与失败都算没过。 */
export function flushFailures(
  results: readonly { path: string; outcome: SaveOutcome }[],
): FlushFailure[] {
  return results
    .filter((item) => item.outcome === 'conflict' || item.outcome === 'failed')
    .map((item) => ({ path: item.path, conflict: item.outcome === 'conflict' }));
}

/** 光标位置与选区长度：状态区那一行的一部分（`12:8 · 选中 40`）。 */
export function cursorText(state: EditorState): string {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  const column = main.head - line.from + 1;
  const selected = main.to - main.from;
  return selected ? `${line.number}:${column} · ${t('选中 {n}', { n: selected })}` : `${line.number}:${column}`;
}
