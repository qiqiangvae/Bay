import { baseName, esc } from './format';
import { I } from './icons';
import { t } from './i18n';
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

/**
 * 打开编辑页时按设置撑满：已经在撑满的那块直接返回——toggleMaximize 会把同一块又收回去。
 * 只有一块面板的面板区没有可撑满的东西，也不记状态。
 */
export function ensureMaximized(pageId: string): void {
  if (maximizedPane() === pageId || displayedIds(ws()).length <= 1) return;
  toggleMaximize(pageId);
}

/** 撑满的那块换成另一块（点了同区另一枚标签）；返回是否换了。 */
export function moveMaximize(pageId: string): boolean {
  if (!maximizedPane() || maximizedPane() === pageId) return false;
  toggleMaximize(pageId);
  return true;
}

/**
 * 面板头里那条抓手：拖动整块面板（互换 / 停靠，见 main 的 wirePaneDrag）。
 * 宽面板吃掉全部空余，窄面板硬扛 24px——挤掉的顺序是面包屑 → 右端按钮，抓手永远在，
 * 所以任何宽度下都拖得动（不加可见把手：那要再占 22px，正是窄面板缺的）。
 */
export function paneGripHTML(): string {
  return `<span class="hfill" data-pane-grip="1" title="${esc(t('拖动面板'))}"></span>`;
}

/** tooltip 里点名「谁被藏了」，只取最短的识别信息。 */
function shortName(page: Page): string {
  if (page.kind === 'dir' || page.kind === 'editor') return baseName(page.path);
  if (page.kind === 'scratch') return t('便签');
  if (page.kind === 'agent') return 'Agent';
  if (page.kind === 'translation') return t('译文');
  if (page.kind === 'hosts') return 'Hosts';
  if (page.kind === 'shell') return 'Shell';
  return t('设置');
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
  const title = t('已隐藏 {n} 块面板：{names}——点一下显示全部', { n: hidden.length, names });
  return `<button class="maxchip" data-restore-panes="1" title="${title}"><span class="lab">${esc(t('已隐藏 {n} 块', { n: hidden.length }))}</span><span class="go">${esc(t('显示全部'))}</span></button>`;
}

/**
 * 面板头右端那一组：指引 chip（仅撑满时）+ 撑满 / 恢复 + 关闭（与 ⌘W 同义）。
 * 只有一块面板时没什么可撑满的，中间那枚直接不渲染——禁用态看着像坏了。
 */
export function paneChromeHTML(pageId: string): string {
  const here = maximizedPane() === pageId;
  const max = displayedIds(ws()).length > 1
    ? `<button class="pb-btn" data-pact="maximize" title="${here ? t('恢复分栏') : t('撑满面板区')}">${here ? I.restore : I.max}</button>`
    : '';
  return `${hiddenChipHTML(pageId)}<span class="pax">${max}<button class="pb-btn" data-pact="close" title="${esc(t('关闭标签 ⌘W'))}">${I.close}</button></span>`;
}
