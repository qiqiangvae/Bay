/**
 * 放大态输入框的 ⏎ 要连按两次才发送：第一次只「点亮」（界面抖一下发送键），
 * 同一窗口内第二下才算发送。常规态不走这里，照旧一次就发。
 *
 * 纯逻辑、无 DOM：判定的唯一依据是两次 keydown 的时间差，超时自然算「新的第一下」，
 * 所以这里不自己挂定时器；界面想按时收起提示，用 `other()` / `reset()` 配合自己的计时。
 *
 * - `key(key, now, composing)` → `'send'`（第二下，真发）/ `'arm'`（第一下）/ `'pass'`（不是 ⏎、
 *   或输入法组合中的 ⏎，交给别处）；
 * - `other()`：别的键 / 打字打断了这次待确认；
 * - `reset()`：发出去或离开输入框，清干净；
 * - `armed`：现在是否在等第二下（界面据此收起提示）。
 */
export type DoubleEnterVerdict = 'send' | 'arm' | 'pass';

export type DoubleEnter = {
  key: (key: string, now: number, composing: boolean) => DoubleEnterVerdict;
  other: () => void;
  reset: () => void;
  readonly armed: boolean;
};

export function createDoubleEnter(windowMs: number): DoubleEnter {
  let armedAt = 0;
  return {
    key(key, now, composing) {
      if (key !== 'Enter' || composing) return 'pass';
      if (armedAt > 0 && now - armedAt <= windowMs) {
        armedAt = 0;
        return 'send';
      }
      armedAt = now;
      return 'arm';
    },
    other() {
      armedAt = 0;
    },
    reset() {
      armedAt = 0;
    },
    get armed() {
      return armedAt > 0;
    },
  };
}
