import { isWithin, samePath } from './format';

/**
 * 拖放的落点解析：纯函数，DOM 只负责把 `data-drop-*` 读成 DropHit 传进来。
 * 「是不是落点」与「落下去做什么」都在这里决定，main.ts 只管绑手势、画幽灵、发 op。
 */
export type DropHit = {
  /** 落点目录的绝对路径。 */
  path?: string;
  /** 面板空白：这块面板的 page id，用来排除「拖回自己这块」。 */
  paneId?: string;
  trash?: boolean;
};

export type DropSource = {
  paneId: string;
  /** 源所在目录：落点等于它就是「原地放下」，不算落点。 */
  dir: string;
  paths: string[];
};

export type DropPlan = { action: 'move' | 'copy' | 'trash'; destDir: string };

/** 页内拖动：默认移动、按住 ⌥ 复制。 */
export function resolveDrop(hit: DropHit | null, source: DropSource, altKey: boolean): DropPlan | null {
  if (!hit) return null;
  if (hit.trash) return { action: 'trash', destDir: '' };
  const dest = hit.path;
  if (!dest) return null;
  // 同一块面板的空白不是落点（同面板里只有目录行可以）。
  if (hit.paneId && hit.paneId === source.paneId) return null;
  if (samePath(dest, source.dir)) return null;
  // 不能把东西搬进它自己的子树：直接不算落点，不高亮也不报错。
  if (source.paths.some((path) => samePath(dest, path) || isWithin(dest, path))) return null;
  return { action: altKey ? 'copy' : 'move', destDir: dest };
}

/** 从 Finder 拖进来：跨应用拖放是复制语义，只挑落点。 */
export function resolveOsDrop(hit: DropHit | null): DropPlan | null {
  if (!hit) return null;
  if (hit.trash) return { action: 'trash', destDir: '' };
  return hit.path ? { action: 'copy', destDir: hit.path } : null;
}

/** 幽灵上的一句话：落点已知时用实际动作，未知时用修饰键的默认动作。 */
export function dropLabel(plan: DropPlan | null, count: number, altKey: boolean): string {
  if (plan?.action === 'trash') return '移到废纸篓';
  const copying = plan ? plan.action === 'copy' : altKey;
  return `${copying ? '复制' : '移动'} ${count} 项`;
}

/**
 * 指针是否已经越出窗口内容区（落在边界上也算）。
 * 这是页内拖动「交给系统」的信号：边界之外不再有本应用能接的落点。
 */
export function outsideWindow(x: number, y: number, width: number, height: number): boolean {
  return x <= 0 || y <= 0 || x >= width || y >= height;
}
