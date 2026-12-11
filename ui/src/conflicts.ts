//! 冲突弹窗的排队：一次文件操作可能连着问好几次，弹窗得一条一条来。
//!
//! 从 `main.ts` 拆出来的第一个模块。这里只管「按顺序问、按顺序答」，
//! 弹窗怎么画、答完要不要刷新界面由调用方给回调。

import { askConflict } from './dialogs';
import { ipc } from './ipc';
import { baseName, parentOf } from './format';
import type { OpConflict } from './types';

export type ConflictHooks = {
  /** 某次操作开始等冲突了：状态栏那条「扫描中」要收起来。 */
  waiting: (opId: string) => void;
  /** 已经问完一条。 */
  asked: (conflict: OpConflict, answered: boolean) => void;
};

const queue: OpConflict[] = [];
let busy = false;

/** 收一条冲突并按顺序问用户。`asked` 用来判断这次操作还要不要继续排队。 */
export function enqueueConflict(conflict: OpConflict, hooks: ConflictHooks): void {
  hooks.waiting(conflict.opId);
  queue.push(conflict);
  void pump(hooks);
}

/** 这次操作结束了（成功、失败或取消）：它后面排队的冲突不再问。 */
export function forgetConflicts(opId: string): void {
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    if (queue[i].opId === opId) queue.splice(i, 1);
  }
}

async function pump(hooks: ConflictHooks): Promise<void> {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const conflict = queue.shift();
    if (!conflict) continue;
    const answer = await askConflict({
      sourceName: baseName(conflict.source),
      destDir: parentOf(conflict.dest),
      isDir: conflict.isDir,
    });
    const answered = await ipc
      .opResolve(conflict.opId, answer.decision, answer.applyToAll)
      .catch(() => false);
    hooks.asked(conflict, answered);
  }
  busy = false;
}
