import { Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import {
  acceptCompletion,
  completionStatus,
  startCompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { filterFenceLanguages, isInsideFenceBefore, matchFenceOpener } from './fence-languages';

/**
 * 代码围栏语言补全：第三个反引号落下时开一次，之后按输入继续过滤。
 *
 * 不打开 `activateOnTyping`：那会让每个补全源在每次按键时都醒一次，中文输入法
 * 组字期间尤其容易抖。这里只在围栏开头这一种地方主动叫醒它。
 */
export function fenceLanguageComplete(context: CompletionContext): CompletionResult | null {
  if (context.view?.composing) return null;

  const line = context.state.doc.lineAt(context.pos);
  const opener = matchFenceOpener(context.state.doc.sliceString(line.from, context.pos));
  if (!opener) return null;
  if (isInsideFenceBefore(context.state.doc.sliceString(0, line.from))) return null;

  const options = filterFenceLanguages(opener.query).map((lang) => ({
    label: lang.name,
    detail: lang.hint,
    type: lang.special ? 'class' : 'keyword',
  }));
  if (options.length === 0) return null;

  return {
    from: line.from + opener.queryStart,
    to: context.pos,
    options,
    // 已按别名与关键字过滤过，别再让 CM 只按 label 过一遍。
    filter: false,
    validFor: /^[A-Za-z0-9_+.#-]*$/,
  };
}

/** 围栏语言的触发器与补全层键盘：只在补全真正打开时接管 Tab / Enter。 */
export function fenceLanguageTrigger(enabled: () => boolean = () => true): Extension {
  return [
    EditorView.updateListener.of((update) => {
      if (!enabled() || !update.docChanged || update.view.composing) return;

      const view = update.view;
      requestAnimationFrame(() => {
        if (!enabled() || !view.dom.isConnected || view.composing) return;
        const pos = view.state.selection.main.head;
        const line = view.state.doc.lineAt(pos);
        const opener = matchFenceOpener(view.state.doc.sliceString(line.from, pos));
        if (!opener) return;
        if (isInsideFenceBefore(view.state.doc.sliceString(0, line.from))) return;

        if (completionStatus(view.state) !== null) {
          // 已经开着：每敲一个字符重新问一次源，否则列表会停在旧查询上。
          startCompletion(view);
          return;
        }

        // 只在「刚打出第三个反引号」这一下打开；手打语言名或粘贴都不弹。
        let inserted = '';
        update.changes.iterChanges((_fromA, _toA, _fromB, _toB, ins) => {
          if (!inserted && ins.length) inserted = ins.toString();
        });
        if (inserted !== '`') return;
        const startPos = update.startState.selection.main.head;
        const startLine = update.startState.doc.lineAt(startPos);
        if (matchFenceOpener(update.startState.doc.sliceString(startLine.from, startPos))) return;
        startCompletion(view);
      });
    }),

    Prec.highest(
      keymap.of([
        {
          key: 'Tab',
          run: (view) => (completionStatus(view.state) === 'active' ? acceptCompletion(view) : false),
        },
        {
          key: 'Enter',
          run: (view) => (completionStatus(view.state) === 'active' ? acceptCompletion(view) : false),
        },
      ]),
    ),
  ];
}
