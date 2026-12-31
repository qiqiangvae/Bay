/**
 * 图标视图的方向键换算。图标是 CSS 网格，方向键得按行列走而不是按下标走；
 * 列数是按实际排布现读的（见 main.ts 的 tileColumns），这里只做纯换算。
 */

/**
 * 方向键的落点下标：←→ 在同一行内绕行——行首 ← 到该行行尾（末行不满就是末项），
 * 行尾 → 到下一行行首，末项 → 停在末项。↑↓ 换行时列不变，末行不满就落到最近的一项。
 */
export function gridStep(from: number, dRow: number, dCol: number, columns: number, count: number): number {
  if (count <= 0) return 0;
  const cols = Math.max(1, columns);
  if (dCol) {
    const next = dCol < 0 && from % cols === 0 ? from + cols - 1 : from + dCol;
    return Math.max(0, Math.min(count - 1, next));
  }
  const row = Math.floor(from / cols);
  const col = from % cols;
  const lastRow = Math.floor((count - 1) / cols);
  const targetRow = Math.max(0, Math.min(lastRow, row + dRow));
  return Math.min(targetRow * cols + col, count - 1);
}

/** ⇧ 扩选的矩形块：锚点与目标围成的行列范围，末行不满时只取存在的格子。 */
export function gridRect(anchor: number, to: number, columns: number, count: number): number[] {
  const cols = Math.max(1, columns);
  const ar = Math.floor(anchor / cols);
  const ac = anchor % cols;
  const tr = Math.floor(to / cols);
  const tc = to % cols;
  const out: number[] = [];
  for (let row = Math.min(ar, tr); row <= Math.max(ar, tr); row += 1) {
    for (let col = Math.min(ac, tc); col <= Math.max(ac, tc); col += 1) {
      const i = row * cols + col;
      if (i < count) out.push(i);
    }
  }
  return out;
}