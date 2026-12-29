import { baseName, parentOf, samePath } from './format';
import { t } from './i18n';
import type { OpRequest } from './types';

/**
 * 撤销栈：每次成功的文件操作压一条「反向指令」，⌘Z 就把它当成一次普通 fs_op 再跑一遍。
 * 撤销本身不入栈，也不做重做——反向的反向等于重做，等真有人要再说。
 */
export type UndoEntry = { label: string; inverse: OpRequest | OpRequest[] };

/** 栈深：够覆盖一轮整理，又不至于让内存里的陈旧路径堆积。 */
export const UNDO_DEPTH = 20;

/** 只认目标目录下那一层新建条目：目录复制会把整棵树的路径都塞进 created，移进废纸篓只要顶层。 */
function topLevel(created: string[], destDir: string): string[] {
  return created.filter((path) => samePath(parentOf(path), destDir));
}

/** 按来源目录把条目分组，每组一条搬回去的 move；同目录只产生一组时仍返回单条。 */
function inverseMoves(pairs: { from: string; to: string }[]): OpRequest | OpRequest[] {
  const groups: { dir: string; sources: string[] }[] = [];
  for (const { from, to } of pairs) {
    const dir = parentOf(from);
    const group = groups.find((item) => samePath(item.dir, dir));
    if (group) group.sources.push(to);
    else groups.push({ dir, sources: [to] });
  }
  const moves = groups.map(({ dir, sources }): OpRequest => ({ kind: 'move', sources, destDir: dir, policy: 'ask' }));
  return moves.length === 1 ? moves[0] : moves;
}

/**
 * 由一次成功操作构造反向指令。没有可撤销的东西时返回 null：
 * 复制没产生条目、废纸篓没回报落点、或 created 与入参对不上。
 */
export function buildUndo(op: OpRequest, created: string[]): UndoEntry | null {
  switch (op.kind) {
    case 'copy': {
      const paths = topLevel(created, op.destDir);
      return paths.length ? { label: t('已撤销复制'), inverse: { kind: 'trash', paths } } : null;
    }
    case 'move': {
      // 先按索引与 sources 配对，再筛出目标目录下那一层；反过来过滤会让夹着深层路径时的下标错位。
      const pairs = op.sources
        .map((from, i) => ({ from, to: created[i] }))
        .filter((pair): pair is { from: string; to: string } => !!pair.to && samePath(parentOf(pair.to), op.destDir));
      if (!pairs.length) return null;
      return { label: t('已撤销移动'), inverse: inverseMoves(pairs) };
    }
    case 'rename': {
      const path = created[0];
      return path ? { label: t('已撤销重命名'), inverse: { kind: 'rename', path, newName: baseName(op.path) } } : null;
    }
    case 'mkdir':
    case 'makeFile':
      return created.length ? { label: t('已撤销新建'), inverse: { kind: 'trash', paths: created } } : null;
    case 'compress':
      return created[0] ? { label: t('已撤销压缩'), inverse: { kind: 'trash', paths: [created[0]] } } : null;
    case 'extract':
      return created[0] ? { label: t('已撤销解压'), inverse: { kind: 'trash', paths: [created[0]] } } : null;
    case 'trash': {
      // 按入参顺序一一对应；少一个落点就没法可靠搬回，整条不给撤销。
      if (created.length !== op.paths.length || created.some((path) => !path)) return null;
      if (!op.paths.length) return null;
      return {
        label: t('已放回原处'),
        inverse: inverseMoves(op.paths.map((from, i) => ({ from, to: created[i] }))),
      };
    }
  }
}

/** 入栈并裁到固定深度；entry 为 null（没有可撤销的）时原样返回同一个栈。 */
export function pushUndo(stack: UndoEntry[], entry: UndoEntry | null): UndoEntry[] {
  if (!entry) return stack;
  const next = [...stack, entry];
  return next.length > UNDO_DEPTH ? next.slice(next.length - UNDO_DEPTH) : next;
}
