import { esc, fmtDate, fmtSize } from './format';
import { fileIcon, kindLabel } from './icons';
import type { Entry, Page, PageView } from './types';

export const ROW_H = 28;
export const HEAD_H = 24;

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

/** 排序 + 站内过滤；目录永远排在最前面。 */
export function visibleEntries(page: Page, view: PageView): Entry[] {
  const query = view.query.trim().toLowerCase();
  const list = query ? view.entries.filter((e) => e.name.toLowerCase().includes(query)) : view.entries.slice();
  const { key, dir } = page.sort;
  list.sort((a, b) => {
    const ad = a.kind === 'dir';
    const bd = b.kind === 'dir';
    if (ad !== bd) return ad ? -1 : 1;
    let result = 0;
    if (key === 'name') result = collator.compare(a.name, b.name);
    else if (key === 'mtime') result = a.mtimeMs - b.mtimeMs;
    else if (key === 'size') result = (ad ? -1 : a.size) - (bd ? -1 : b.size);
    else result = collator.compare(kindLabel(a), kindLabel(b));
    return result * dir;
  });
  return list;
}

function titleOf(entry: Entry): string {
  if (entry.kind === 'symlink' && entry.symlinkTarget) return `${entry.name} → ${entry.symlinkTarget}`;
  if (entry.readonly) return `${entry.name}（只读）`;
  return entry.name;
}

export function rowHTML(entry: Entry, index: number, selected: boolean): string {
  const cls = `row${index % 2 ? ' alt' : ''}${selected ? ' sel' : ''}`;
  return `<div class="${cls}" style="top:${index * ROW_H}px" data-name="${esc(entry.name)}" data-kind="${entry.kind}" title="${esc(titleOf(entry))}">
      <div class="c-name">${fileIcon(entry)}<span class="nm">${esc(entry.name)}</span></div>
      <div class="c-date">${fmtDate(entry.mtimeMs)}</div>
      <div class="c-size">${fmtSize(entry)}</div>
      <div class="c-kind">${kindLabel(entry)}</div>
    </div>`;
}

export function tileHTML(entry: Entry, selected: boolean): string {
  return `<div class="tile${selected ? ' sel' : ''}" data-name="${esc(entry.name)}" data-kind="${entry.kind}" title="${esc(titleOf(entry))}">
      ${fileIcon(entry)}<span class="tname">${esc(entry.name)}</span>
    </div>`;
}

export function headHTML(page: Page): string {
  const arrow = (key: string) => (page.sort.key === key ? `<span class="arrow">${page.sort.dir > 0 ? '▲' : '▼'}</span>` : '');
  const cls = (key: string) => (page.sort.key === key ? 'sorted' : '');
  return `<div class="${cls('name')}" data-sort="name">名称${arrow('name')}</div>
    <div class="${cls('mtime')}" data-sort="mtime">修改日期${arrow('mtime')}</div>
    <div class="${cls('size')}" data-sort="size">大小${arrow('size')}</div>
    <div class="${cls('kind')}" data-sort="kind">种类${arrow('kind')}</div>`;
}

export function emptyHTML(view: PageView): string {
  if (view.loading) return '<div class="empty">正在读取…</div>';
  if (view.error) return `<div class="empty">${esc(view.error.message)}</div>`;
  if (view.query.trim()) return '<div class="empty">没有匹配的项目</div>';
  return '<div class="empty">文件夹为空</div>';
}
