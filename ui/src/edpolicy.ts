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

/** 面板内字号的可调范围：比设置页那四档更宽，但不至于小到看不清、大到一屏两行。 */
export const EDITOR_FONT_MIN = 9;
export const EDITOR_FONT_MAX = 28;

/**
 * 面板内字号加减：按 1px 步进，夹在上下限之间。
 * 只是这一块面板的视图态——设置页那档是打开时的默认值，这儿调的不写盘。
 */
export function zoomFont(current: number, delta: number): number {
  return Math.min(EDITOR_FONT_MAX, Math.max(EDITOR_FONT_MIN, Math.round(current) + delta));
}

/** 这一下按键的形状（KeyboardEvent 里用到的那几个字段）。 */
export type KeyShape = { metaKey: boolean; ctrlKey: boolean; altKey: boolean; key: string; code: string };

/**
 * 焦点在 `.cm-editor` 里时，窗口级还要接的键——其余一律还给编辑器（打字、⌘Z、⌘A、⌘F 都不该落到文件操作上）。
 *
 * 三类：关标签 `⌘W`、存盘 `⌘S`、收侧栏 `⌘\`；再加编辑页的面板字号 `⌘+` / `⌘-` / `⌘0`。
 * 字号必须在这里露头：预览态焦点不在编辑器里、天然能过，编辑与实时态焦点在 contentDOM，
 * 不放进来的话只有预览能缩放（这是实际踩过的坑，所以锁在单测里）。
 */
export function editorWindowKey(event: KeyShape): boolean {
  if (!(event.metaKey || event.ctrlKey)) return false;
  const key = event.key.toLowerCase();
  if (key === 'w' || key === 's' || event.code === 'Backslash') return true;
  if (event.altKey) return false;
  return (
    key === '+' || key === '=' || key === '-' || key === '_' || key === '0' ||
    event.code === 'NumpadAdd' || event.code === 'NumpadSubtract'
  );
}

/** 光标位置与选区长度：状态区那一行的一部分（`12:8 · 选中 40`）。 */
export function cursorText(state: EditorState): string {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  const column = main.head - line.from + 1;
  const selected = main.to - main.from;
  return selected ? `${line.number}:${column} · ${t('选中 {n}', { n: selected })}` : `${line.number}:${column}`;
}
