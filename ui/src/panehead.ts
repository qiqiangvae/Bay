import { baseName, esc } from './format';
import { I } from './icons';
import { ws } from './state';
import type { GroupLayout, Page } from './types';
import { displayedIds, pageById } from './workspace';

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

/** tooltip 里点名「谁被藏了」，只取最短的识别信息。 */
function shortName(page: Page): string {
  if (page.kind === 'dir' || page.kind === 'editor') return baseName(page.path);
  if (page.kind === 'agent') return 'Agent';
  if (page.kind === 'translation') return '译文';
  return '设置';
}

/**
 * 撑满时面板头里那块指引：有 N 块被藏起来了（不是没了），点它就都回来。
 * 不另起横条——撑满就是为了多看内容，再压一条提示在上面等于自己拆自己的台。
 * 被藏的名字进 tooltip：面板头是稀缺宽度，名字不配占一行。
 */
function hiddenChipHTML(pageId: string): string {
  if (maximizedPane() !== pageId) return '';
  const w = ws();
  const hidden = displayedIds(w)
    .filter((id) => id !== pageId)
    .map((id) => pageById(w, id))
    .filter((page): page is Page => Boolean(page));
  const names = esc(hidden.map(shortName).join(' · '));
  return `<button class="maxchip" data-restore-panes="1" title="已隐藏 ${hidden.length} 块面板：${names}——点一下显示全部"><span class="lab">已隐藏 ${hidden.length} 块</span><span class="go">显示全部</span></button>`;
}

/**
 * 面板头右端那一组：指引 chip（仅撑满时）+ 撑满 / 恢复 + 关闭（与 ⌘W 同义）。
 * 只有一块面板时没什么可撑满的，中间那枚直接不渲染——禁用态看着像坏了。
 */
export function paneChromeHTML(pageId: string): string {
  const here = maximizedPane() === pageId;
  const max = displayedIds(ws()).length > 1
    ? `<button class="pb-btn" data-pact="maximize" title="${here ? '恢复分栏' : '撑满面板区'}">${here ? I.restore : I.max}</button>`
    : '';
  return `${hiddenChipHTML(pageId)}<span class="pax">${max}<button class="pb-btn" data-pact="close" title="关闭标签 ⌘W">${I.close}</button></span>`;
}
