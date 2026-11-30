import { baseName, esc } from './format';
import { I } from './icons';
import { store, ws } from './state';
import type { GroupLayout, Page } from './types';
import { displayedIds } from './workspace';

/**
 * 撑满一块面板：只是不在这个面板区里画其它面板，布局树、比例、各面板的滚动与选中都不动。
 * 只活在这趟运行里，不写 state.json——想永久只留一块，用面板菜单里的「单栏」（那个会真收掉）。
 *
 * `panes` 记下当时的整块面板清单：面板区里多一块、少一块（分栏、开 Agent、关标签…），
 * 撑满就自动结束——新面板不该一出生就被藏起来，这条比在每个动作里各调一次清状态更难漏。
 * 切到别的面板区不算结束：按面板区对象认，切回来还是撑满的样子。
 */
type MaxState = { group: GroupLayout; page: string; panes: string };

let maximized: MaxState | null = null;

const paneSet = (ids: string[]): string => ids.join(' ');

/** 当前面板区里真正被撑满的那一块；对不上就当作没撑满。 */
export function maximizedPane(): string | null {
  if (!maximized) return null;
  const w = ws();
  if (w.groups[w.activeGroup] !== maximized.group) return null;
  const ids = displayedIds(w);
  return ids.length > 1 && ids.includes(maximized.page) && paneSet(ids) === maximized.panes ? maximized.page : null;
}

export function toggleMaximize(pageId: string): void {
  if (maximizedPane() === pageId) {
    maximized = null;
    return;
  }
  const w = ws();
  maximized = { group: w.groups[w.activeGroup], page: pageId, panes: paneSet(displayedIds(w)) };
}

export function clearMaximize(): void {
  maximized = null;
}

/** 撑满的那块换成另一块（点了同区另一枚标签）；返回是否换了。 */
export function moveMaximize(pageId: string): boolean {
  if (!maximizedPane() || maximizedPane() === pageId) return false;
  toggleMaximize(pageId);
  return true;
}

/** 提示条里点名「谁被藏了」，只取最短的识别信息。 */
function shortName(page: Page): string {
  if (page.kind === 'dir' || page.kind === 'editor') return baseName(page.path);
  if (page.kind === 'agent') return 'Agent';
  if (page.kind === 'translation') return '译文';
  return '设置';
}

/**
 * 面板头右端那两枚：撑满 / 恢复 + 关闭（与 ⌘W 同义）。
 * 只有一块面板时没什么可撑满的，第一枚直接不渲染——禁用态看着像坏了。
 */
export function paneButtonsHTML(pageId: string): string {
  const here = maximizedPane() === pageId;
  const max = displayedIds(ws()).length > 1
    ? `<button class="pb-btn" data-pact="maximize" title="${here ? '恢复分栏' : '撑满面板区'}">${here ? I.restore : I.max}</button>`
    : '';
  return `<span class="pax">${max}<button class="pb-btn" data-pact="close" title="关闭标签 ⌘W">${I.close}</button></span>`;
}

/** 撑满时那一屏：面板 + 一条「有面板被隐藏」的指引。形态吃设置 `maxHint`，底部条要落在面板下面。 */
export function maximizedHTML(pane: string, hidden: Page[]): string {
  const hint = hintHTML(hidden);
  return store.maxHint === 'foot' ? `${pane}${hint}` : `${hint}${pane}`;
}

function hintHTML(hidden: Page[]): string {
  const names = esc(hidden.map(shortName).join(' · '));
  const label = `<b>已隐藏 ${hidden.length} 块面板</b><span class="names">${names}</span>`;
  if (store.maxHint === 'foot') {
    return `<div class="maxfoot">${I.restore}${label}<button class="link" data-restore-panes="1">显示全部</button></div>`;
  }
  if (store.maxHint === 'pill') {
    return `<div class="maxpill">${I.restore}${label}<button class="mh-btn" data-restore-panes="1">显示全部</button></div>`;
  }
  return `<div class="maxhint">${I.restore}${label}<button class="mh-btn" data-restore-panes="1">显示全部</button></div>`;
}
