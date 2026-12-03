import { EditorSelection, type EditorState, type Extension, type SelectionRange } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/**
 * Home / End 别跑到邻行，双击中文按词选。
 *
 * 两件事都是「编辑器的手感」而不是功能：
 *
 * - 实时态给标题行加了 `padding-top`（让放大后的标题不贴上一行），CodeMirror 的
 *   `moveToLineBoundary` 是靠「取这一行中线的 y、问 x 打到哪个字符」算的；行被撑高之后
 *   那个 y 可能落到下一行的行首，于是 Home 到了下一行开头、Shift+Home 往前选了一整行。
 *   这里把结果夹回当前逻辑行，方向不对就退回按行首 / 行尾，最后兜底硬夹。
 * - 双击中文：CodeMirror 把每个汉字都当词的一部分，`这是一句中文。` 里双击「这是」会选中
 *   整整一句。用 `Intl.Segmenter`（⌘D 的选词用的也是它）先切词，双击只选到词边界。
 */

/** 只读 `state` 与 `moveToLineBoundary`：测试里给个假的就够，不碰真实视图。 */
export interface BoundaryView {
  state: EditorState;
  moveToLineBoundary(range: SelectionRange, forward: boolean, includeWrap?: boolean): SelectionRange;
}

/** 夹在逻辑行里的行首 / 行尾；行首还要按「智能 Home」跳到第一个非空白字符。 */
export function boundaryHead(view: BoundaryView, range: SelectionRange, forward: boolean): SelectionRange {
  const line = view.state.doc.lineAt(range.head);
  let moved = view.moveToLineBoundary(range, forward, true);

  const outside = moved.head < line.from || moved.head > line.to;
  const backwards = forward ? moved.head < range.head : moved.head > range.head;

  if (outside || backwards) {
    const plain = view.moveToLineBoundary(range, forward, false);
    const plainBad = plain.head < line.from || plain.head > line.to || (forward ? plain.head < range.head : plain.head > range.head);
    moved = plainBad ? EditorSelection.cursor(forward ? line.to : line.from, forward ? -1 : 1) : plain;
  } else if (moved.head === range.head && moved.head !== (forward ? line.to : line.from)) {
    // 已经贴在这一行的软折行边界：再按一次去逻辑行首 / 行尾。
    const logical = view.moveToLineBoundary(range, forward, false);
    const logicalOk =
      logical.head >= line.from &&
      logical.head <= line.to &&
      (forward ? logical.head >= range.head : logical.head <= range.head);
    moved = logicalOk ? logical : EditorSelection.cursor(forward ? line.to : line.from, forward ? -1 : 1);
  }

  if (!forward && moved.head === line.from && line.to > line.from) {
    const lead = /^\s*/.exec(line.text.slice(0, 100))?.[0].length ?? 0;
    if (lead > 0 && range.head !== line.from + lead) moved = EditorSelection.cursor(line.from + lead, 1);
  }
  return moved;
}

function lineBoundary(view: EditorView, forward: boolean, extend: boolean): boolean {
  const state = view.state;
  const ranges = state.selection.ranges.map((range) => {
    const from = extend || range.empty ? range : EditorSelection.cursor(range.head, range.assoc);
    const moved = boundaryHead(view as BoundaryView, from, forward);
    return extend ? EditorSelection.range(from.anchor, moved.head) : moved;
  });
  view.dispatch({
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    scrollIntoView: true,
    userEvent: extend ? 'select' : 'move',
  });
  return true;
}

/** Home / ⇧Home。 */
export const lineStart = (view: EditorView): boolean => lineBoundary(view, false, false);
export const selectToLineStart = (view: EditorView): boolean => lineBoundary(view, false, true);
/** End / ⇧End。 */
export const lineEnd = (view: EditorView): boolean => lineBoundary(view, true, false);
export const selectToLineEnd = (view: EditorView): boolean => lineBoundary(view, true, true);

/* ============================== 双击中文选词 ============================== */

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

let segmenter: Intl.Segmenter | undefined;

/** `Intl.Segmenter` 不可用（老运行时）就退回不接管，双击照旧由 CodeMirror 处理。 */
function words(text: string): Array<{ from: number; to: number; text: string }> {
  if (segmenter === undefined) {
    segmenter = typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter(undefined, { granularity: 'word' })
      : null as unknown as Intl.Segmenter;
  }
  if (!segmenter) return [];
  const out: Array<{ from: number; to: number; text: string }> = [];
  for (const part of segmenter.segment(text)) out.push({ from: part.index, to: part.index + part.segment.length, text: part.segment });
  return out;
}

/** `offset` 落在哪个词上；那个词里得有中日韩字，否则返回 null（拉丁词交回 CodeMirror）。 */
export function cjkWordAt(lineText: string, offset: number): { from: number; to: number } | null {
  for (const word of words(lineText)) {
    if (offset < word.from || offset >= word.to) continue;
    if (!CJK.test(word.text)) return null;
    return { from: word.from, to: word.to };
  }
  return null;
}

/** 双击落在哪一颗字上：`posAtCoords` 吸附到最近的字符边界，点右半格会落到下一颗。 */
function charAtCoords(view: EditorView, x: number, y: number, precise = true): number | null {
  const pos = precise ? view.posAtCoords({ x, y }) : view.posAtCoords({ x, y }, false);
  if (pos == null) return null;
  const line = view.state.doc.lineAt(pos);
  if (pos > line.from) {
    const after = view.coordsAtPos(pos, 1);
    if (pos >= line.to || (after && x < after.left)) return pos - 1;
  }
  return pos;
}

/**
 * 双击 / 三击：中文双击选一个词，其余（拉丁词、标点）不接管。
 * 三击整行去掉行尾换行，免得复制出来多一个空行。
 */
export function cjkDoubleClick(): Extension {
  return EditorView.mouseSelectionStyle.of((view, event) => {
    if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return null;

    if (event.detail >= 3) {
      const start = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
      if (start == null) return null;
      let anchor = start;
      let last = start;
      return {
        get(cur: MouseEvent) {
          const at = view.posAtCoords({ x: cur.clientX, y: cur.clientY }, false);
          if (at != null) last = at;
          const a = view.state.doc.lineAt(anchor);
          const b = view.state.doc.lineAt(last);
          return b.from < a.from
            ? EditorSelection.single(a.to, b.from)
            : EditorSelection.single(a.from, b.to);
        },
        update(update) {
          if (update.docChanged) {
            anchor = update.changes.mapPos(anchor, 1);
            last = update.changes.mapPos(last, 1);
          }
          return true;
        },
      };
    }

    if (event.detail !== 2) return null;
    const char = charAtCoords(view, event.clientX, event.clientY);
    if (char == null) return null;
    const line = view.state.doc.lineAt(char);
    let word = cjkWordAt(line.text, char - line.from);
    if (!word) return null;
    let lastChar: number | null = null;

    return {
      get(cur: MouseEvent) {
        const at = charAtCoords(view, cur.clientX, cur.clientY, false) ?? lastChar;
        if (at != null) lastChar = at;
        if (at == null || (at >= line.from + word!.from && at < line.from + word!.to)) {
          return EditorSelection.single(line.from + word!.from, line.from + word!.to);
        }
        // 双击之后继续拖：落在中文词上就按词扩，落在别处就按字扩。
        const hit = view.state.doc.lineAt(at);
        const next = hit.number === line.number ? cjkWordAt(hit.text, at - hit.from) : null;
        const atWord = next ? { from: hit.from + next.from, to: hit.from + next.to } : null;
        if (at >= line.from + word!.from) {
          return EditorSelection.single(line.from + word!.from, atWord ? atWord.to : at + 1);
        }
        return EditorSelection.single(line.from + word!.to, atWord ? atWord.from : at);
      },
      update(update) {
        if (update.docChanged) {
          word = word && {
            from: update.changes.mapPos(line.from + word.from, 1) - line.from,
            to: update.changes.mapPos(line.from + word.to, -1) - line.from,
          };
        }
        return true;
      },
    };
  });
}
