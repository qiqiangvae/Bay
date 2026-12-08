import { esc } from './format';
import { I } from './icons';
import { t } from './i18n';

/**
 * ⌃+Tab 的「最近面板区」浮层。
 *
 * 第一下只摆好选中项（最近使用的第二块），页面不动；松开 ⌃ 才真正切。
 * 快速点一下就走这条路，浮层不出现；按住超过 HOLD_MS（或按第二下）才把浮层露出来，
 * 之后 Tab 只移动选中项，松开再切。不做反向。
 */

/** 浮层里的一行是一块面板区，不是单枚标签。 */
export type TabSwitchRow = {
  /** 该面板区在 ws.groups 里的下标；提交时原样交回 host。 */
  index: number;
  color: string;
  /** 侧栏上的 ⌘N 组号；第 10 块及以后没有，给 null。 */
  ordinal: number | null;
  /** 焦点标签的显示名、路径与图标。 */
  name: string;
  path: string;
  icon: string;
  /** 这块面板区里有几枚标签。 */
  tabs: number;
  /** 是不是当前面板区（第一行）。 */
  current: boolean;
};

export type TabSwitchHost = {
  /** 第一下按下时现取一次，顺序已经排好（当前面板区在第一行）。 */
  rows: () => TabSwitchRow[];
  /** 松开 ⌃ 时切过去；下标来自 TabSwitchRow.index。 */
  commit: (index: number) => void;
};

type Session = {
  rows: TabSwitchRow[];
  index: number;
  shown: boolean;
  timer: number | null;
};

/** 按住这么久还没松手才露浮层：快速点一下不应该看见它。 */
const HOLD_MS = 250;

let host: TabSwitchHost | null = null;
let session: Session | null = null;

let shell: HTMLElement | null = null;
let headEl: HTMLElement | null = null;
let listEl: HTMLElement | null = null;
let footEl: HTMLElement | null = null;

export const tabSwitchOpen = (): boolean => session !== null;

export function wireTabSwitch(next: TabSwitchHost): void {
  host = next;
}

/**
 * 每次 ⌃Tab 都走这里：第一下建会话、选中上一块；第二下如果浮层还没露就立刻露出来
 * 并往前走一格；浮层露着之后每下只移动选中项。
 */
export function advanceTabSwitch(): void {
  if (!host) return;
  if (!session) {
    const rows = host.rows();
    if (rows.length < 2) return;
    build();
    session = {
      rows,
      index: 1,
      shown: false,
      timer: window.setTimeout(showTabSwitch, HOLD_MS),
    };
    return;
  }
  if (!session.shown) {
    session.index = (session.index + 1) % session.rows.length;
    showTabSwitch();
    return;
  }
  session.index = (session.index + 1) % session.rows.length;
  render();
}

/** 松开 ⌃：这时才真正切换（快速点一下也走这里，只是浮层没露过）。 */
export function endTabSwitch(): void {
  if (!session) return;
  const row = session.rows[session.index];
  close();
  host?.commit(row.index);
}

/** Esc / 失焦：关掉浮层，停在原面板区；页面从没切过。 */
export function cancelTabSwitch(): void {
  if (!session) return;
  close();
}

function showTabSwitch(): void {
  if (!session || session.shown) return;
  session.shown = true;
  clearTimer();
  render();
  shell?.classList.add('on');
}

function clearTimer(): void {
  if (session?.timer !== null && session?.timer !== undefined) {
    window.clearTimeout(session.timer);
    session.timer = null;
  }
}

function close(): void {
  clearTimer();
  session = null;
  shell?.classList.remove('on');
}

/** 取 HTML 里那份骨架并接一次事件：节点在 HTML 里，WebView 才会在首帧把它画出来。 */
function build(): void {
  if (shell) return;
  shell = document.getElementById('tabswitch');
  if (!shell) throw new Error('缺少 #tabswitch 骨架');
  headEl = shell.querySelector<HTMLElement>('.tswhead');
  listEl = shell.querySelector<HTMLElement>('.tswlist');
  footEl = shell.querySelector<HTMLElement>('.tswfoot');
  // 点浮层外面＝取消（和快捷搜索同一套）。
  shell.addEventListener('mousedown', (event) => {
    if (event.target === shell) cancelTabSwitch();
  });
}

function render(): void {
  const snapshot = session;
  if (!snapshot || !headEl || !listEl || !footEl) return;
  shell?.querySelector<HTMLElement>('.tsw')?.setAttribute('aria-label', t('切换面板区'));
  listEl.setAttribute('aria-label', t('最近面板区'));
  headEl.innerHTML = `${I.openTab}<span class="tswtitle">${t('最近面板区')}</span><span class="tswsub">${t('按最近使用排序')}</span>`;
  listEl.innerHTML = snapshot.rows
    .map((row, index) => {
      const sel = index === snapshot.index;
      return `<div class="tswrow${sel ? ' sel' : ''}" data-gc="${row.color}" role="option" aria-selected="${sel}">
        <span class="tswdot"></span>
        ${row.ordinal === null ? '' : `<kbd class="tswkey">⌘${row.ordinal}</kbd>`}
        <span class="tswg">${row.icon}</span>
        <span class="tswnm">${esc(row.name)}</span>
        <span class="tswpath">${esc(row.path)}</span>
        <span class="tswmeta">${t('{n} 个标签', { n: row.tabs })}</span>
        ${row.current ? `<span class="tswcur">${t('当前')}</span>` : ''}
      </div>`;
    })
    .join('');
  footEl.innerHTML = `<span><b>Tab</b>${t('下一个')}</span><span><b>Esc</b>${t('取消')}</span><span class="sp"></span><span><b>⌃</b>${t('松开切换')}</span>`;
}
