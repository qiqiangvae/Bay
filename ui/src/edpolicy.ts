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
export type KeyShape = { metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; key: string; code: string };

/**
 * 焦点在 `.cm-editor` 里时，窗口还能接的键——其余一律还给编辑器。
 *
 * 这里是**窗口键白名单**，不是「CodeMirror 没处理就回落」：CM 的命令在边界会返回 false
 * （文首按 `⌘↑`、空撤销栈按 `⌘Z`、没有同词时按 `⌘D`），拿 `defaultPrevented` 当判据
 * 会让这些键漏到窗口，变成「上一级目录 / 撤销文件操作 / 右侧分栏」。
 * 所以编辑器可能占用的键（`⌘D` / `⌘I` / `⌘F` / `⌘↑↓` / `⌘[ ]` / `⌘⌫` / `⌘Z` / `⌘A`
 * / 多光标与格式化键）一律不在这张表里；表里只放窗口确实有的动作。
 *
 * `⌘⇧P` 演示不在这张表：它在 onKeyDown 的更前面单独处理。
 */
export function windowKeyInEditor(event: KeyShape): boolean {
  // ⌥⌘N 是窗口级「打开便签」：编辑页里也接，否则正在改字时按不出来。
  if ((event.metaKey || event.ctrlKey) && event.altKey && !event.shiftKey && event.key.toLowerCase() === 'n') {
    return true;
  }
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return false;
  const key = event.key.toLowerCase();
  // 设置 `⌘,`、侧栏 `⌘\` 与缩放键不按 shift 分：macOS 上 ⌘+ 本来就是 ⇧⌘= 的结果。
  if (event.code === 'Comma' || event.code === 'Backslash') return true;
  if (key === '+' || key === '=' || key === '-' || key === '_' || key === '0') return true;
  if (event.code === 'NumpadAdd' || event.code === 'NumpadSubtract') return true;
  if (event.shiftKey) {
    // 恢复标签 / 会话 / 下方分栏 / 复制路径 / 新建文件夹 / 显示隐藏文件。
    if (event.code === 'Period') return true;
    return key === 't' || key === 'a' || key === 'd' || key === 'c' || key === 'n';
  }
  // 工作区是 ⌃1–9，面板区是 ⌘1–9；两个都按不带 shift 的数字走。
  if (/^[1-9]$/.test(key)) return true;
  return key === 'w' || key === 's' || key === 't' || key === 'n' || key === 'e' || key === 'r';
}

/** 光标位置与选区长度：状态区那一行的一部分（`12:8 · 选中 40`）。 */
export function cursorText(state: EditorState): string {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  const column = main.head - line.from + 1;
  const selected = main.to - main.from;
  return selected ? `${line.number}:${column} · ${t('选中 {n}', { n: selected })}` : `${line.number}:${column}`;
}
