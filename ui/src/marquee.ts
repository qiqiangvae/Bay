/**
 * 空白处框选的纯几何：这块只算「框住了谁」和「框住之后选中的是哪几条」，
 * 不碰 DOM，也不碰 store。DOM 侧的起框、边缘自动滚动、画框在 main.ts 的 wireMarquee 里。
 */

/** 一块矩形。所有坐标必须是同一个坐标系（这里统一用列表内容坐标，滚动不影响它）。 */
export type Box = { l: number; t: number; r: number; b: number };

/** 两个对角点围出的框；反向拖也一样。 */
export function boxBetween(a: { x: number; y: number }, b: { x: number; y: number }): Box {
  return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y) };
}

/**
 * 框到的键，按 `order`（列表顺序）给出——框选要靠这个顺序判断 ⇧ 扩展的区间，
 * 所以不能拿 Map 的遍历顺序代替。
 */
export function boxesHit(order: string[], rects: Map<string, Box>, box: Box): string[] {
  const hits: string[] = [];
  for (const key of order) {
    const r = rects.get(key);
    if (r && r.l < box.r && r.r > box.l && r.t < box.b && r.b > box.t) hits.push(key);
  }
  return hits;
}

export type Picked = {
  /** 框到的键，按列表顺序。 */
  hits: string[];
  /** 列表当前顺序。 */
  order: string[];
  /** 锚点（上一次点选的那条），⇧ 扩展从这里起。 */
  anchor?: string;
  /** 按下时按着 ⌘：并进 `base`，不丢已有选择。 */
  add: boolean;
  /** 按下时按着 ⇧：从锚点按顺序扩到框到的最远一条。 */
  extend: boolean;
  /** 按下之前已经选中的。 */
  base: Set<string>;
};

/**
 * 框住的结果怎么变成新的选中集。⇧ 优先于 ⌘（和 ⌘ 点 / ⇧ 点的既有语义一致）；
 * ⇧ 落空时（没有锚点）退回普通框选，不会把已有选择晾在原地。
 */
export function pickSelection({ hits, order, anchor, add, extend, base }: Picked): Set<string> {
  if (extend && anchor) {
    const from = order.indexOf(anchor);
    const ends = [hits[0], hits[hits.length - 1]].filter((key): key is string => !!key);
    if (from >= 0 && ends.length) {
      const far = ends.reduce((best, key) => {
        const at = order.indexOf(key);
        return Math.abs(at - from) > Math.abs(best - from) ? at : best;
      }, order.indexOf(ends[0]));
      const [a, b] = from <= far ? [from, far] : [far, from];
      return new Set(order.slice(a, b + 1));
    }
  }
  return add ? new Set([...base, ...hits]) : new Set(hits);
}
