import { t } from './i18n';

/**
 * 编辑页快捷键速查：右下角常驻的「?」开的小浮层（`editor/index.ts` 里那枚按钮）。
 *
 * 只列当前上下文能用的键：通用编辑、Markdown 专用、窗口回落。
 * 说明文档是 `ui/src/docs/help.md` 的「编辑页里的键」，两处口径要一起改。
 */

type Group = { title: string; rows: [label: string, keys: string][] };

const GENERAL: Group = {
  title: '通用编辑',
  rows: [
    ['选下一个相同词', '⌘D'],
    ['选中全部匹配', '⇧⌘L'],
    ['加光标到上 / 下一行', '⌘⌥↑ / ⌘⌥↓'],
    ['移动当前行', '⌥↑ / ⌥↓'],
    ['复制当前行', '⇧⌥↑ / ⇧⌥↓'],
    ['删除当前行', '⇧⌘K'],
    ['选中整行', '⌃L'],
    ['查找 / 替换', '⌘F / ⌥⌘F'],
    ['跳到第几行', '⌘⌥G'],
    ['跳到匹配括号', '⇧⌘\\'],
    ['矩形选择', 'Alt + 拖'],
  ],
};

const MARKDOWN: Group = {
  title: 'Markdown',
  rows: [
    ['粗体', '⌘B'],
    ['斜体', '⇧⌘I'],
    ['插入链接', '⌘K'],
    ['标题 1–6', '⌘⌥1–6'],
    ['表格下方插行', '⌘↵'],
    ['围栏回车补收尾', '↵'],
    ['行首删标记', '⌫'],
    ['缩进 / 反缩进', 'Tab / ⇧Tab'],
  ],
};

const WINDOW: Group = {
  title: '窗口',
  rows: [
    ['存盘', '⌘S'],
    ['关标签', '⌘W'],
    ['收侧栏', '⌘\\'],
    ['面板字号', '⌘+ / ⌘−'],
    ['切换面板区', '⌘1–9'],
    ['新建面板区', '⌘T'],
  ],
};

/** 按文件类型出组：非 Markdown 不摆那一组；便签没有 `⌘S` 存盘（输入即自动保存），窗口组里那一条摘掉。 */
export function editorKeyGroups(markdown: boolean, scratch = false): Group[] {
  const win = scratch ? { ...WINDOW, rows: WINDOW.rows.filter(([label]) => label !== '存盘') } : WINDOW;
  return markdown ? [GENERAL, MARKDOWN, win] : [GENERAL, win];
}

let pop: HTMLElement | null = null;
let off: (() => void) | null = null;
let anchorEl: HTMLElement | null = null;

function groupHTML(group: Group): string {
  const rows = group.rows
    .map(([label, keys]) => `<div class="kr"><span class="kl">${t(label)}</span><kbd>${keys}</kbd></div>`)
    .join('');
  return `<div class="kg">${t(group.title)}</div>${rows}`;
}

/** 关掉：菜单重建、切标签、Esc、点外面都走这里。Esc 关要把焦点还给打开它的按钮。 */
export function closeEditorKeys(restoreFocus = false): void {
  off?.();
  off = null;
  pop?.remove();
  pop = null;
  if (restoreFocus && anchorEl?.isConnected) anchorEl.focus();
  anchorEl = null;
}

/** 贴着锚点开；越出视口就夹回来。同一个入口再点一次就收起（它是常驻按钮，不是菜单）。 */
export function showEditorKeys(anchor: HTMLElement, markdown: boolean, scratch = false): void {
  const same = pop !== null && anchorEl === anchor;
  closeEditorKeys(same);
  if (same) return;
  const el = document.createElement('div');
  el.className = 'keypop';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('编辑页快捷键'));
  el.tabIndex = -1;
  el.innerHTML =
    `<div class="kph"><span>${t('编辑页快捷键')}</span><span class="kpr">${markdown ? 'Markdown' : t('纯文本')}</span></div>` +
    `<div class="kb">${editorKeyGroups(markdown, scratch).map(groupHTML).join('')}</div>` +
    `<div class="kpf">${t('编辑器先接管快捷键，其余归窗口')}</div>`;
  document.body.appendChild(el);

  const rect = anchor.getBoundingClientRect();
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  const x = Math.max(6, Math.min(rect.right - width, window.innerWidth - width - 6));
  const below = rect.bottom + 6;
  const y = below + height > window.innerHeight - 6 ? Math.max(6, rect.top - height - 6) : below;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  pop = el;
  anchorEl = anchor;
  el.focus();

  const onPointer = (event: PointerEvent): void => {
    // 点开它那枚按钮交给 click 走开关：在 pointerdown 里先关一次会闪一下再重开。
    if (event.target === anchorEl || el.contains(event.target as Node)) return;
    closeEditorKeys();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeEditorKeys(true);
  };
  const onResize = (): void => closeEditorKeys();
  document.addEventListener('pointerdown', onPointer, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  off = () => {
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
  };
}
