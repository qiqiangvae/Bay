import { t } from './i18n';
import type { Entry } from './types';

/**
 * 简介抽屉的大小合计：纯函数，不碰 DOM 也不碰 IPC（单测目标）。
 * 目录只有遍历出来才知道多大，所以这里区分「缓存里的」「正在算的」与「还没算的」。
 */

export type SizeInfo = { bytes: number; files: number; dirs: number };

export const zeroSize = (): SizeInfo => ({ bytes: 0, files: 0, dirs: 0 });

/** 一个目录的缓存键：目录自己的 mtime 变了就重算，省得来回点反复扫盘。 */
export function sizeKey(entry: Entry): string {
  return `${entry.path}|${entry.mtimeMs}`;
}

/** 多个条目里「几个文件、几个文件夹」。符号链接按文件算。 */
export function kindSummary(entries: Entry[]): string {
  const files = entries.filter((e) => e.kind !== 'dir').length;
  const dirs = entries.length - files;
  const parts: string[] = [];
  if (files) parts.push(t('{n} 个文件', { n: files }));
  if (dirs) parts.push(t('{n} 个文件夹', { n: dirs }));
  return parts.join(t('、'));
}

/**
 * 合计：文件用列表已有的 size（不扫盘），目录用缓存或正在算的部分结果。
 * `pending` 表示还有目录没算完——界面上要写「合计中」而不是给个假总数。
 */
export function totalSize(
  entries: Entry[],
  sizes: Map<string, SizeInfo>,
  partial: SizeInfo,
): { size: SizeInfo; pending: boolean } {
  const size = zeroSize();
  let pending = false;
  for (const entry of entries) {
    if (entry.kind !== 'dir') {
      size.bytes += entry.size;
      size.files += 1;
      continue;
    }
    const cached = sizes.get(sizeKey(entry));
    if (cached) {
      size.bytes += cached.bytes;
      size.files += cached.files;
      size.dirs += cached.dirs;
    } else {
      pending = true;
    }
  }
  size.bytes += partial.bytes;
  size.files += partial.files;
  size.dirs += partial.dirs;
  return { size, pending };
}
