import { StateEffect, StateField, type Extension, type StateEffectType } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

/**
 * 什么时候先别重建装饰：输入法组字中、鼠标拖选中。
 *
 * 实时态的装饰本来就该跟着每一次事务重算，但这两种时刻重算是纯亏：
 *
 * - 组字中把光标那一行的标记拆了重挂，WebKit 会把还没上屏的拼音丢掉——症状是「打两个
 *   字母突然没了」，越靠近行内标记（`**`、反引号）越容易撞上；
 * - 拖选时每挪一格都重算可见区、把标记一张张翻开又收起，长文档会拖出卡顿，选区经过的行
 *   还会一路抖。
 *
 * 所以这两种时刻把「重建」换成「按事务映射旧装饰」，松手 / 上屏之后补一次重建。
 * 这里只记状态，重建由各自的装饰产出方读这个字段决定。
 */

const IMED = 1;
const DRAG = 2;

/** 进 / 出输入法组字。 */
export const imeHold = StateEffect.define<boolean>();
/** 按下 / 松开指针。 */
export const dragHold = StateEffect.define<boolean>();

/** 两个 bit：输入法组字中 / 指针按着。分开记，免得组字结束顺带解掉拖选那一位。 */
export const holdField = StateField.define<number>({
  create: () => 0,
  update: (hold, tr) => {
    for (const effect of tr.effects) {
      if (effect.is(imeHold)) hold = effect.value ? hold | IMED : hold & ~IMED;
      else if (effect.is(dragHold)) hold = effect.value ? hold | DRAG : hold & ~DRAG;
    }
    return hold;
  },
});

/** 装饰该不该等一等：组字中或指针按着。 */
export function isHeld(hold: number | undefined): boolean {
  return !!hold;
}

function flip(view: EditorView, effect: StateEffectType<boolean>, on: boolean): void {
  if (!!view.state.field(holdField, false) === on) return;
  view.dispatch({ effects: effect.of(on) });
}

/** 指针在编辑器外面松开的也要结算：监听放 window 上，捕获阶段先收到。 */
const releaseDrag = ViewPlugin.fromClass(
  class {
    private readonly view: EditorView;
    private readonly up = (): void => flip(this.view, dragHold, false);

    constructor(view: EditorView) {
      this.view = view;
      window.addEventListener('pointerup', this.up, true);
      window.addEventListener('pointercancel', this.up, true);
    }

    destroy(): void {
      window.removeEventListener('pointerup', this.up, true);
      window.removeEventListener('pointercancel', this.up, true);
    }
  },
);

/** 挂在实时态上：进出组字、按下松开指针各翻一次状态。 */
export function holdExtension(): Extension {
  return [
    holdField,
    releaseDrag,
    EditorView.domEventHandlers({
      compositionstart: (_event, view) => {
        flip(view, imeHold, true);
        return false;
      },
      compositionend: (_event, view) => {
        flip(view, imeHold, false);
        return false;
      },
      pointerdown: (_event, view) => {
        flip(view, dragHold, true);
        return false;
      },
    }),
  ];
}
