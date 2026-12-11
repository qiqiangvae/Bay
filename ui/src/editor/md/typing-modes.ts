import { RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { holdField, isHeld } from '../../edhold';

/**
 * 专注 / 打字机模式（设置 › 编辑器里各一个开关）。
 *
 * - 专注：只把光标所在段落保持原样，其余可见行压暗；按空行分段，不扫视口外。
 * - 打字机：光标移动后把当前行滚到视口垂直中央；组字中与指针拖选时不滚。
 */

const dimmedLine = Decoration.line({ class: 'cm-line-dimmed' });

function focusBuild(view: EditorView, enabled: boolean): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  if (!enabled || view.visibleRanges.length === 0) return builder.finish();
  const doc = view.state.doc;
  let minVisible = doc.lines;
  let maxVisible = 1;
  for (const { from, to } of view.visibleRanges) {
    minVisible = Math.min(minVisible, doc.lineAt(from).number);
    maxVisible = Math.max(maxVisible, doc.lineAt(Math.min(to, doc.length)).number);
  }

  const active = new Set<number>();
  const blank = (line: number): boolean => doc.line(line).text.trim().length === 0;
  for (const range of view.state.selection.ranges) {
    const from = doc.lineAt(range.from).number;
    const to = doc.lineAt(range.to).number;
    for (let line = Math.max(minVisible, from); line <= Math.min(maxVisible, to); line++) {
      active.add(line);
    }
    for (let line = from - 1; line >= minVisible && !active.has(line) && !blank(line); line--) {
      active.add(line);
    }
    for (let line = to + 1; line <= maxVisible && !active.has(line) && !blank(line); line++) {
      active.add(line);
    }
  }

  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = doc.lineAt(pos);
      if (!active.has(line.number)) builder.add(line.from, line.from, dimmedLine);
      pos = line.to + 1;
      if (pos > doc.length) break;
    }
  }
  return builder.finish();
}

export function focusModeExtension(enabled: () => boolean) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private on: boolean;
      constructor(view: EditorView) {
        this.on = enabled();
        this.decorations = focusBuild(view, this.on);
      }
      update(update: ViewUpdate): void {
        const now = enabled();
        if (now !== this.on) {
          this.on = now;
          this.decorations = focusBuild(update.view, now);
          return;
        }
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = focusBuild(update.view, now);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

export function typewriterExtension(enabled: () => boolean) {
  return ViewPlugin.fromClass(
    class {
      update(update: ViewUpdate): void {
        if (!enabled() || !update.selectionSet || update.view.composing) return;
        if (update.transactions.some((tr) => tr.isUserEvent('select.pointer'))) return;
        if (isHeld(update.state.field(holdField, false))) return;
        const view = update.view;
        const head = update.state.selection.main.head;
        queueMicrotask(() => {
          try {
            if (view.state.doc.length === 0) return;
            view.dispatch({ effects: EditorView.scrollIntoView(head, { y: 'center' }) });
          } catch {
            // 视图可能已经销毁；这一下滚动丢了不影响正文。
          }
        });
      }
    },
  );
}
