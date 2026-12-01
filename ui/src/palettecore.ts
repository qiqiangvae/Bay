import type { VisitedDir } from './state';

/**
 * 快捷搜索浮层的纯逻辑：输入归一化、路径模式判定、z 式打分与排序、类型换档、⇧⇧ 判定。
 * 这里不碰 DOM 也不碰 IPC——浮层（palette.ts）与单测共用这一份。
 */

export type PaletteScope = 'all' | 'paths' | 'settings' | 'commands';

export const SCOPES: PaletteScope[] = ['all', 'paths', 'settings', 'commands'];

/** 中文输入法打出来的全角波浪线当半角用；替换等长，光标不用跟着挪。 */
export const normalizeQuery = (raw: string): string => raw.replace(/～/g, '~');

/** 输入以 ~ 或 / 开头＝用户在明确指定路径，这时列表换成补全候选。 */
export const isPathQuery = (raw: string): boolean => raw.startsWith('~') || raw.startsWith('/');

/** 拆成「所在目录（带结尾斜杠）」与「正在打的这一段」。 */
export function splitQuery(raw: string): { dir: string; leaf: string } | null {
  if (raw === '~') return { dir: '~/', leaf: '' };
  const at = raw.lastIndexOf('/');
  if (at < 0) return null;
  return { dir: raw.slice(0, at + 1), leaf: raw.slice(at + 1) };
}

/**
 * 补全候选里的隐藏项要不要露：面板开了「显示隐藏文件」，或者用户自己把「.」打在点上。
 * 空叶子（`~/`）不给点开头的一堆——不然每敲一次路径都被 `.DS_Store` 这类东西先占屏。
 */
export const dotEntryVisible = (leaf: string, showHidden: boolean): boolean => showHidden || leaf.startsWith('.');

/** 子序列命中打分：连续命中加分、跳过的字符扣分；不命中返回 NaN（分数本身可以是负的）。 */
export function pathScore(needle: string, text: string): number {
  if (!needle) return 0;
  const hay = text.toLowerCase();
  let hi = 0;
  let score = 0;
  let run = 0;
  let prev = -2;
  for (const ch of needle.toLowerCase()) {
    const at = hay.indexOf(ch, hi);
    if (at < 0) return Number.NaN;
    run = at === prev + 1 ? run + 1 : 0;
    score += 1 + run * 2 - Math.min(at - hi, 24) * 0.25;
    prev = at;
    hi = at + 1;
  }
  return score;
}

const DAY = 86400000;

/**
 * 记忆目录排序：子序列命中分 + 访问次数 + 最近一次（30 天衰减到 1/2）。
 * 空输入时只按次数与新近排——刚打开浮层看到的就是最可能去的几个。
 */
export function rankVisited(needle: string, visited: VisitedDir[], now: number, limit = 6): VisitedDir[] {
  const scored: { item: VisitedDir; score: number }[] = [];
  for (const item of visited) {
    const hit = pathScore(needle, item.path);
    if (!Number.isFinite(hit)) continue;
    const age = Math.max(0, now - item.at) / DAY;
    scored.push({ item, score: hit + Math.log2(item.hits + 1) + 2 ** -(age / 30) });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(({ item }) => item);
}

/** 换一档：四档首尾相接。 */
export const nextScope = (current: PaletteScope, step: number): PaletteScope =>
  SCOPES[(SCOPES.indexOf(current) + step + SCOPES.length) % SCOPES.length];

/** ⇧⇧ 判定：忽略长按重复与输入法组合、两次之间没夹别的键、超过窗口就重算。 */
export function createDoubleShift(windowMs = 400) {
  // null 而不是 0：时间为 0 是合法时刻，别拿它当「还没按过」
  let last: number | null = null;
  return {
    /** 返回 true 表示该开（或关）浮层了。now 由调用方传入，便于测试。 */
    key(event: { key: string; repeat: boolean; isComposing?: boolean }, now: number): boolean {
      if (event.key !== 'Shift' || event.repeat || event.isComposing) return false;
      if (last !== null && now - last <= windowMs) {
        last = null;
        return true;
      }
      last = now;
      return false;
    },
    /** 按了别的键：这一对作废。 */
    other(): void {
      last = null;
    },
  };
}

/**
 * 设置组进候选的口径：空输入只给常用行（不然几十条设置会把路径和命令挤没），
 * 一打字就回到全量，按可见文本筛。
 */
export function settingsForQuery<T extends { pinned: boolean; text: string }>(hits: T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return hits.filter((hit) => hit.pinned);
  return hits.filter((hit) => hit.text.toLowerCase().includes(needle));
}
