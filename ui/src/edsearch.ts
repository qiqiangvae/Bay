import { EditorState, type Extension, type Text } from '@codemirror/state';
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  SearchQuery,
  search,
  selectMatches,
  setSearchQuery,
} from '@codemirror/search';
import { EditorView, runScopeHandlers, type Panel, type ViewUpdate } from '@codemirror/view';
import { t, uiLang } from './i18n';
import { I } from './icons';

/**
 * 编辑页的查找替换栏。
 *
 * CodeMirror 自带那块面板是浏览器原生的输入框、按钮和勾选框，一排英文，两行常驻，
 * 而且读不出「有没有找到」。这里只换面板（`search({createPanel})`）：查询对象与
 * findNext / replaceNext / replaceAll / selectMatches 全照用，替换逻辑一行不重写。
 * 形制跟 Agent 对话那条查找条同一套：30px 一行、20px 图标键、等宽计数。
 */

/** 数到这么多就不再数：命中铺满全文时，计数不该比跳转还慢。 */
const COUNT_LIMIT = 1000;
/** 连打时把计数压到一帧之后：大文件里每个键都扫一遍会拖住打字。 */
const COUNT_DELAY = 60;

/** main 把 toast 接进来：这一层不直接依赖外层渲染。 */
export const findHooks = { toast: (_text: string) => {} };

export type MatchScan = { total: number; current: number; capped: boolean; invalid: boolean };

/**
 * 数一遍命中。`current` 是光标所在（或之后最近）那一处在 1..total 里的位置：
 * 光标没停在任何命中上时也总有个说得通的 n，界面上才不用写 `-/7`。
 */
export function scanMatches(doc: Text, query: SearchQuery, from: number, to: number): MatchScan {
  if (!query.search) return { total: 0, current: 0, capped: false, invalid: false };
  if (!query.valid) return { total: 0, current: 0, capped: false, invalid: true };
  let total = 0;
  let here = 0;
  let next = 0;
  const cursor = query.getCursor(doc);
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    const { from: start, to: end } = step.value;
    total++;
    // 光标停在命中末尾算「下一处」（与 findNext 一致），停在别处则报后面最近的一处。
    if (!here && start <= to && end > from) here = total;
    if (!next && start >= from) next = total;
    if (total >= COUNT_LIMIT) break;
  }
  return { total, current: here || next || (total ? 1 : 0), capped: total >= COUNT_LIMIT, invalid: false };
}

/* ============================== 面板 ============================== */

type Toggle = 'case' | 're' | 'word';

const TOGGLES: { key: Toggle; label: string; title: string }[] = [
  { key: 'case', label: 'Aa', title: '区分大小写' },
  { key: 're', label: '.*', title: '正则表达式' },
  { key: 'word', label: '词', title: '全词匹配' },
];

function elt<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  return node;
}

function button(cls: string, label: string, title: string): HTMLButtonElement {
  const node = elt('button', cls);
  node.type = 'button';
  node.title = title;
  node.setAttribute('aria-label', label);
  return node;
}

/** 开着的面板：栏已经在开的时候再按 ⌥⌘F，要它就地展开替换行，而不是重开一块。 */
let live: FindPanel | null = null;

class FindPanel implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  private readonly view: EditorView;
  private readonly field: HTMLInputElement;
  private readonly repl: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly toggles = new Map<Toggle, HTMLButtonElement>();
  private readonly row2: HTMLElement;
  private readonly chev: HTMLButtonElement;
  private readonly steps: HTMLButtonElement[];
  private readonly replaces: HTMLButtonElement[];
  private timer = 0;
  private total = 0;

  constructor(view: EditorView) {
    this.view = view;
    live = this;
    const query = getSearchQuery(view.state);

    const row = elt('div', 'efrow');
    this.chev = button('efbtn efchev', t('展开替换'), t('替换 ⌥⌘F'));
    this.chev.innerHTML = I.chevR;
    this.chev.setAttribute('aria-expanded', 'false');
    row.append(this.chev);

    this.field = elt('input', 'efin');
    this.field.type = 'text';
    this.field.name = 'search';
    // CodeMirror 靠这个记号在「栏开着再按 ⌘F」时找到输入框，回来全选。
    this.field.setAttribute('main-field', 'true');
    this.field.setAttribute('aria-label', t('查找'));
    this.field.placeholder = t('在本文件中查找');
    this.field.autocomplete = 'off';
    this.field.spellcheck = false;
    this.field.value = query.search;
    row.append(this.field);

    this.count = elt('span', 'efcnt');
    this.count.setAttribute('aria-live', 'polite');
    row.append(this.count);

    const opts = elt('span', 'efopts');
    opts.setAttribute('role', 'group');
    opts.setAttribute('aria-label', t('匹配方式'));
    for (const item of TOGGLES) {
      const btn = button('efopt', t(item.title), t(item.title));
      btn.textContent = t(item.label);
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => this.toggle(item.key));
      this.toggles.set(item.key, btn);
      opts.append(btn);
    }
    row.append(opts);

    const nav = elt('span', 'efnav');
    const sep = elt('span', 'efsep');
    nav.append(sep);
    const prev = button('efbtn efup', t('上一处'), t('上一处 ⇧⏎'));
    prev.innerHTML = I.chevD;
    prev.addEventListener('click', () => this.step(false));
    const next = button('efbtn', t('下一处'), t('下一处 ⏎'));
    next.innerHTML = I.chevD;
    next.addEventListener('click', () => this.step(true));
    const pick = button('efbtn', t('选中全部匹配'), t('选中全部匹配 ⌥⏎'));
    pick.innerHTML = I.grid;
    pick.addEventListener('click', () => this.pickAll());
    const close = button('efbtn', t('关闭'), t('关闭 Esc'));
    close.textContent = '×';
    close.addEventListener('click', () => closeSearchPanel(this.view));
    nav.append(prev, next, pick, close);
    row.append(nav);
    this.steps = [prev, next, pick];

    this.row2 = elt('div', 'efrow efrep');
    this.row2.hidden = true;
    this.repl = elt('input', 'efin');
    this.repl.type = 'text';
    this.repl.name = 'replace';
    this.repl.setAttribute('aria-label', t('替换'));
    this.repl.placeholder = t('替换为');
    this.repl.autocomplete = 'off';
    this.repl.spellcheck = false;
    this.repl.value = query.replace;
    const one = button('eftext', t('替换'), t('替换这一处 ⏎'));
    one.textContent = t('替换');
    one.addEventListener('click', () => this.replaceOne());
    const all = button('eftext', t('全部替换'), t('全部替换'));
    all.textContent = t('全部替换');
    all.addEventListener('click', () => this.replaceEverything());
    this.row2.append(this.repl, one, all);
    this.replaces = [one, all];

    this.dom = elt('div', 'cm-panel ed-find');
    this.dom.append(row, this.row2);
    this.dom.addEventListener('keydown', (event) => this.keydown(event));
    this.field.addEventListener('input', () => this.commit());
    this.repl.addEventListener('input', () => this.commit());
    this.chev.addEventListener('click', () => this.showReplace(this.row2.hidden));

    // 只读（预览态）没有可替换的东西：角标与替换行都不出。
    if (view.state.readOnly) this.chev.hidden = true;
  }

  /** 面板刚挂上来时把光标放进输入框：⌘F 之后直接就能打字。 */
  mount(): void {
    this.field.focus();
    this.field.select();
    this.paint();
  }

  update(update: ViewUpdate): void {
    // 别处改了查询（栏开着又按 ⌘F，把选区当查询）：输入框与开关跟上它，别各说各的。
    const query = getSearchQuery(update.state);
    if (document.activeElement !== this.field && this.field.value !== query.search) this.field.value = query.search;
    if (document.activeElement !== this.repl && this.repl.value !== query.replace) this.repl.value = query.replace;
    this.toggles.get('case')?.setAttribute('aria-pressed', String(query.caseSensitive));
    this.toggles.get('re')?.setAttribute('aria-pressed', String(query.regexp));
    this.toggles.get('word')?.setAttribute('aria-pressed', String(query.wholeWord));
    this.schedule();
  }

  destroy(): void {
    clearTimeout(this.timer);
    if (live === this) live = null;
  }

  /** 展开 / 收起替换行；`aria-expanded` 给读屏，三角形靠 CSS 跟着它转。只读态不给开。 */
  showReplace(open: boolean): void {
    if (open && this.view.state.readOnly) return;
    this.row2.hidden = !open;
    this.chev.setAttribute('aria-expanded', String(open));
    if (open) {
      this.repl.focus();
      this.repl.select();
    }
  }

  private commit(patch: Partial<{ caseSensitive: boolean; regexp: boolean; wholeWord: boolean }> = {}): void {
    const query = getSearchQuery(this.view.state);
    this.view.dispatch({
      effects: setSearchQuery.of(
        new SearchQuery({
          search: this.field.value,
          replace: this.repl.value,
          caseSensitive: query.caseSensitive,
          regexp: query.regexp,
          wholeWord: query.wholeWord,
          ...patch,
        }),
      ),
    });
    this.schedule();
  }

  private toggle(key: Toggle): void {
    const query = getSearchQuery(this.view.state);
    const on = key === 'case' ? query.caseSensitive : key === 're' ? query.regexp : query.wholeWord;
    this.commit(key === 'case' ? { caseSensitive: !on } : key === 're' ? { regexp: !on } : { wholeWord: !on });
  }

  private step(forward: boolean): void {
    if (forward) findNext(this.view);
    else findPrevious(this.view);
  }

  private pickAll(): void {
    if (!this.total) return;
    selectMatches(this.view);
    findHooks.toast(t('已选中 {n} 处匹配', { n: this.total }));
  }

  private replaceOne(): void {
    if (!this.total) return;
    replaceNext(this.view);
  }

  private replaceEverything(): void {
    if (!this.total) return;
    // 只读态（预览）里 replaceAll 会被 CodeMirror 直接拒掉；别在这儿报「已替换」骗人。
    const replaced = this.total;
    if (!replaceAll(this.view)) return;
    findHooks.toast(t('已替换 {n} 处', { n: replaced }));
  }

  private keydown(event: KeyboardEvent): void {
    if (runScopeHandlers(this.view, event, 'search-panel')) {
      event.preventDefault();
      return;
    }
    // ⏎ 在查找框里＝下一处，在替换框里＝换掉这一处再跳到下一处。
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (event.target === this.repl) this.replaceOne();
    else this.step(!event.shiftKey);
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.paint(), COUNT_DELAY);
  }

  /** 计数与可用态：这条栏里唯一有颜色的信息就是「第几处」。 */
  private paint(): void {
    const state = this.view.state;
    const query = getSearchQuery(state);
    const scan = scanMatches(state.doc, query, state.selection.main.from, state.selection.main.to);
    this.total = scan.total;
    this.count.classList.toggle('err', scan.invalid);
    if (scan.invalid) this.count.textContent = t('正则无效');
    else if (!query.search) this.count.textContent = '';
    else if (!scan.total) this.count.textContent = t('无匹配');
    else this.count.innerHTML = `<b>${scan.current}</b>/${scan.total}${scan.capped ? '+' : ''}`;
    const dead = !scan.total;
    // 替换按钮在只读态（预览）一律灰掉：开不了替换行，即便开了也不该能点。
    for (const btn of this.steps) btn.disabled = dead;
    for (const btn of this.replaces) btn.disabled = dead || state.readOnly;
  }
}

/* ============================== 接进编辑器 ============================== */

/**
 * 编辑页的查找：`⌘F` 打开，`⌥⌘F` 打开并展开替换行。
 * 栏已经开着时只把焦点送回输入框（CodeMirror 靠 `main-field` 找它）。
 */
export function openFind(view: EditorView, replace = false): void {
  openSearchPanel(view);
  if (replace && live && !view.state.readOnly) live.showReplace(true);
}

/** 读屏与朗读用的中文文案：CodeMirror 自己播报「第几处」「已替换 N 处」「跳到第几行」都走这里。英文界面直接用 CodeMirror 自带的英文。 */
const PHRASES: Record<string, string> = {
  Find: '查找',
  Replace: '替换为',
  next: '下一处',
  previous: '上一处',
  all: '选中全部',
  'match case': '区分大小写',
  regexp: '正则表达式',
  'by word': '全词匹配',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'current match': '当前匹配',
  'on line': '在第 $ 行',
  'replaced match on line $': '已替换第 $ 行的匹配',
  'replaced $ matches': '已替换 $ 处',
  'Go to line': '跳到行',
  go: '跳转',
};

/** 这条栏 + 朗读文案（中文表；英文界面吃 CodeMirror 自带的英文）。 */
export function findBar(): readonly Extension[] {
  const extensions: Extension[] = [search({ createPanel: (view) => new FindPanel(view) })];
  if (uiLang() !== 'en') extensions.push(EditorState.phrases.of(PHRASES));
  return extensions;
}
