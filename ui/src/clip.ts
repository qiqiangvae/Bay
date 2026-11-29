import { parentOf, samePath } from './format';
import type { Clipboard } from './types';

/** 系统剪贴板当前是什么；null＝还没读到。只活在内存里。 */
export type SystemClip = { changeCount: number; paths: string[] } | null;

/**
 * 有效剪贴板：内部剪贴板（带剪切语义）优先，但只在系统剪贴板仍是本应用写进去的那一份时才算数；
 * 别人改过系统剪贴板，内部那份就过期了，改看系统里的文件（一律按复制处理）。
 */
export type EffectiveClip =
  | { source: 'app'; mode: 'copy' | 'cut'; paths: string[] }
  | { source: 'system'; mode: 'copy'; paths: string[] };

export function effectiveClip(clip: Clipboard | null, system: SystemClip): EffectiveClip | null {
  if (clip && clip.paths.length) {
    // 还没读到系统状态时（启动早期）也认内部那份：它是刚刚写进去的。
    if (!system || clip.pbCount === system.changeCount) {
      return { source: 'app', mode: clip.mode, paths: clip.paths };
    }
  }
  if (system && system.paths.length) return { source: 'system', mode: 'copy', paths: system.paths };
  return null;
}

/** 「粘贴」的可用性与文案只认这个数：内部有效算内部，否则算系统里的文件。 */
export function clipCount(clip: Clipboard | null, system: SystemClip): number {
  return effectiveClip(clip, system)?.paths.length ?? 0;
}

export type PastePlan =
  | { kind: 'copy' | 'move'; sources: string[]; clearsPasteboard: boolean }
  | { blocked: 'same-dir' };

/** 粘贴要干什么：剪切＝移动，复制与外部来源＝复制；剪切到原目录直接拦下。 */
export function pastePlan(clip: EffectiveClip, destDir: string): PastePlan {
  if (clip.mode === 'cut' && clip.paths.every((path) => samePath(parentOf(path), destDir))) {
    return { blocked: 'same-dir' };
  }
  return {
    kind: clip.mode === 'cut' ? 'move' : 'copy',
    sources: clip.paths,
    clearsPasteboard: clip.mode === 'cut',
  };
}
