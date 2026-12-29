import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Entry, Page } from '../src/types';

// list.ts 经 state.ts 触达 ipc 与 DOM：在导入前垫一个最小宿主。
// `list_dir` 回一个真目录（按 requestId 认栏，走的还是列目录那两条落盘函数），其余调用一律空手。
const tree = new Map<string, Entry[]>();
const pending = new Map<string, string>();
/** state 是导入之后才有的：假后端在调用那一刻再取。 */
let stateOf = (): typeof import('../src/state') => {
  throw new Error('state 还没导入');
};
/** 假后端：记下这一层，下一拍把整层推回来再收尾。 */
const invoke = (cmd: string, args: { path?: string; requestId?: string }) => {
  if (cmd !== 'list_dir' || !args.path) return Promise.resolve(undefined);
  pending.set(args.requestId!, args.path);
  queueMicrotask(() => {
    const path = pending.get(args.requestId!);
    if (!path) return;
    pending.delete(args.requestId!);
    const state = stateOf();
    state.applyColumnChunk(args.requestId!, tree.get(path) ?? []);
    state.applyColumnEnd(args.requestId!);
  });
  return Promise.resolve(undefined);
};
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ onDragDropEvent: async () => () => {} }) }));
vi.mock('@tauri-apps/api/window', () => ({
  Effect: {},
  EffectState: {},
  getCurrentWindow: () => ({ onDragDropEvent: async () => () => {}, onThemeChanged: async () => () => {}, theme: async () => 'light' }),
}));

const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke },
});
vi.stubGlobal('document', { documentElement: { dataset }, querySelectorAll: () => [] });

let list: typeof import('../src/list');
let makeWorkspace: typeof import('../src/workspace').makeWorkspace;
let state: typeof import('../src/state');

beforeAll(async () => {
  list = await import('../src/list');
  state = await import('../src/state');
  ({ makeWorkspace } = await import('../src/workspace'));
  stateOf = () => state;
  state.store.home = '/Users/test';
});
const ROOT = '/Users/test/Projects';

/** 名字与路径分开给：`kindLabel` 按扩展名取图标与文案（和真条目一样）。 */
function entry(name: string, path: string, kind: Entry['kind'] = 'dir'): Entry {
  return { name, path, kind, size: 0, mtimeMs: 1, bornMs: 1 };
}

/** 面板视图（`state.viewOf` 那份运行期状态，含就地展开的几个字段）。 */
type SetView = ReturnType<typeof state.viewOf>;

const page = {
  id: 'p1',
  kind: 'dir',
  path: ROOT,
  pinned: false,
  pinPath: '',
  hist: [ROOT],
  idx: 0,
  mode: 'list',
  sort: { key: 'name', dir: 1 },
} as Page;

/** 一个目录 + 里面直接几条：翻展开时由假 ipc 按路径回。 */
function seed(path: string, kids: Entry[]): void {
  tree.set(path, kids);
  // 上一轮拉过的缓存也换掉：真 app 里「还没拉」才会去问假后端，这里直接覆盖。
  state.invalidateColumns();
}

/** 翻展开是一趟异步：拉回来之后这一层才接得上。 */
async function expand(view: SetView, ...paths: string[]): Promise<void> {
  view.expanded = new Set(paths);
  for (const path of paths) state.ensureColumnListing(path);
  await flush();
  // 到货时 state 会通知面板重画：真实入口里那一步会把接好的顺序先算一遍（这里没有面板，自己算）。
  list.visibleEntries(parentPage(view), view);
}

/** 等假 ipc 那几次 list_dir 都落地（它们各自 await 了一次 import）。 */
async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

/** 每个用例一块新面板：视图挂在 store 上，不复位就会接着上一份的展开集与缓存。 */
function freshView(id: string, entries: Entry[]): SetView {
  state.resetPageView(id);
  const view = state.viewOf(id);
  view.entries = entries;
  return view;
}
/** 这块面板所在的那一页：只关心排序口径，路径取自己那份历史。 */
function parentPage(view: SetView): Page {
  const root = view.entries[0]?.path.replace(/\/[^/]+$/, '') ?? ROOT;
  return { ...page, path: root, hist: [root] } as Page;
}

describe('列表里就地展开', () => {
  it('展开的目录把子项按层级接在它下面，子项自己排好；其余目录不动', async () => {
    seed(`${ROOT}/Bay`, [entry('zeta.ts', `${ROOT}/Bay/zeta.ts`, 'file'), entry('ui', `${ROOT}/Bay/ui`)]);
    const view = freshView('n1', [entry('Bay', `${ROOT}/Bay`), entry('notes.md', `${ROOT}/notes.md`, 'file')]);
    await expand(view, `${ROOT}/Bay`);

    const rows = list.visibleEntries(page, view);
    expect(rows.map((item) => item.name)).toEqual(['Bay', 'ui', 'zeta.ts', 'notes.md']);
    const recs = view.nested!.recs.map((rec) => [rec.key, rec.depth]);
    // 子层也照「目录在前」排：ui 是目录，排在 zeta.ts 前面。
    expect(recs).toEqual([
      ['Bay', 0],
      [`${ROOT}/Bay/ui`, 1],
      [`${ROOT}/Bay/zeta.ts`, 1],
      ['notes.md', 0],
    ]);
  });

  it('列表与不展开时一模一样：没有展开就不碰 sorted 本身', async () => {
    const view = freshView('n2', [entry('b.md', `${ROOT}/b.md`, 'file'), entry('a.md', `${ROOT}/a.md`, 'file')]);
    expect(list.visibleEntries(page, view).map((item) => item.name)).toEqual(['a.md', 'b.md']);
    expect(view.nested).toBeUndefined();
  });

  it('多级展开：孙子项排在它们父目录下面', async () => {
    seed(`${ROOT}/Bay`, [entry('ui', `${ROOT}/Bay/ui`)]);
    seed(`${ROOT}/Bay/ui`, [entry('src', `${ROOT}/Bay/ui/src`), entry('index.html', `${ROOT}/Bay/ui/index.html`, 'file')]);
    const view = freshView('n3', [entry('Bay', `${ROOT}/Bay`)]);
    await expand(view, `${ROOT}/Bay`, `${ROOT}/Bay/ui`);
    // 默认不置顶：每一层按名字混排（index.html 排在 src 前）。
    expect(list.visibleEntries(page, view).map((item) => item.name)).toEqual(['Bay', 'ui', 'index.html', 'src']);
  });

  it('过滤词只命中子项时，父目录也跟着展开——就近看到那一条', async () => {
    void seed(`${ROOT}/Bay`, [entry('state.ts', `${ROOT}/Bay/state.ts`, 'file'), entry('readme.md', `${ROOT}/Bay/readme.md`, 'file')]);
    const view = freshView('n4', [entry('Bay', `${ROOT}/Bay`), entry('other', `${ROOT}/other`)]);
    await expand(view, `${ROOT}/Bay`);
    view.query = 'state';
    // 过滤词只筛这一层；子项不是这一层的，只把父目录露出来（就近那一条也在名字里）。
    expect(list.visibleEntries(page, view).map((item) => item.name)).toEqual([]);
    view.query = 'bay';
    expect(list.visibleEntries(page, view).map((item) => item.name)).toEqual(['Bay', 'readme.md', 'state.ts']);
  });

  it('收起一支：它下面展开过的几级跟着收，只留真展开的那条路径', async () => {
    seed(`${ROOT}/Bay`, [entry('ui', `${ROOT}/Bay/ui`)]);
    seed(`${ROOT}/Bay/ui`, [entry('main.ts', `${ROOT}/Bay/ui/main.ts`, 'file')]);
    const view = freshView('n5', [entry('Bay', `${ROOT}/Bay`)]);
    await expand(view, `${ROOT}/Bay`, `${ROOT}/Bay/ui`);
    expect(list.visibleEntries(page, view).map((item) => item.name)).toEqual(['Bay', 'ui', 'main.ts']);
    view.expanded = new Set([`${ROOT}/Bay`]);
    expect(list.visibleEntries(page, view).map((item) => item.name)).toEqual(['Bay', 'ui']);
  });

  it('收起（计划里是原地删）：一早收掉的那一支不能留在顺序里', async () => {
    seed(`${ROOT}/Bay`, [entry('ui', `${ROOT}/Bay/ui`)]);
    seed(`${ROOT}/Bay/ui`, [entry('main.ts', `${ROOT}/Bay/ui/main.ts`, 'file')]);
    const view = freshView('n8', [entry('Bay', `${ROOT}/Bay`)]);
    await expand(view, `${ROOT}/Bay`, `${ROOT}/Bay/ui`);
    // main.ts 的 toggleExpand 就地在同一个 Set 上删：新旧两份展开集的「内容」一比还是一样。
    view.expanded!.delete(`${ROOT}/Bay/ui`);
    expect(list.visibleEntries(page, view).map((item) => item.name)).toEqual(['Bay', 'ui']);
  });

  it('点一下箭头：子项当场接上来；再点一下收起，子项跟着消失', async () => {
    seed(`${ROOT}/Bay`, [entry('ui', `${ROOT}/Bay/ui`)]);
    seed(`${ROOT}/Bay/ui`, [entry('main.ts', `${ROOT}/Bay/ui/main.ts`, 'file')]);
    const bay = entry('Bay', `${ROOT}/Bay`);
    // toggleExpand 只收「目录页 · 列表视图」：页面挂到 store 上，它才找得到这一页。
    const space = makeWorkspace('测试', 'blue', [ROOT]);
    state.store.workspaces = [space];
    state.store.wsIndex = 0;
    const id = space.pages[0].id;
    const real = space.pages[0];
    const view = freshView(id, [bay]);
    view.loaded = true;
    const names = () => list.visibleEntries(real, view).map((item) => item.name);

    state.toggleExpand(id, bay.path);
    // 点完那一下 rows 就重画了，但子目录还在拉：这份「只有父目录」的顺序会被缓存下来。
    expect(names()).toEqual(['Bay']);
    await flush();
    // 到货后 columnsChanged 再重画一次：这一次必须接上子项，不能吃上面那份缓存。
    expect(names()).toEqual(['Bay', 'ui']);

    state.toggleExpand(id, bay.path);
    await flush();
    expect(names()).toEqual(['Bay']);
  });

  it('选中的口径：子行按父路径 + 名字记，⌘A / 选中项都认得出它', async () => {
    const dir = entry('Bay', `${ROOT}/Bay`);
    seed(dir.path, [entry('a.md', `${dir.path}/a.md`, 'file')]);
    const view = freshView('n7', [dir]);
    await expand(view, dir.path);
    const rows = list.visibleEntries(page, view);
    const keys = rows.map((item) => list.entrySelectKey(view, item));
    expect(keys).toEqual(['Bay', `${dir.path}/a.md`]);

    // 选中子行：⌘A 之后再取选中项，里面就是那一个（拿名字去比的话这里会是空的）。
    view.sel = new Set(keys);
    expect(list.selectedEntries(page, view).map((item) => item.name)).toEqual(['Bay', 'a.md']);
    view.sel = new Set([`${dir.path}/a.md`]);
    expect(list.selectedEntries(page, view).map((item) => item.path)).toEqual([`${dir.path}/a.md`]);
  });

  it('← 收起一层：选中展开的父项收它自己；子行收父项并选回父行；没得收就不动', () => {
    // 1) 选中已展开的父项：收起它自己，选中还停在这行（顶层身份是名字）。
    expect(list.collapseOnLeft(new Set([`${ROOT}/Bay`]), 'Bay', ROOT, false, ROOT)).toEqual({
      expanded: undefined,
      sel: 'Bay',
    });
    // 2) 选中子行：收起所属父项、选中父行；上层的祖先不动（只收一层）。
    const deep = new Set([`${ROOT}/Bay`, `${ROOT}/Bay/ui`]);
    expect(list.collapseOnLeft(deep, `${ROOT}/Bay/ui/main.ts`, `${ROOT}/Bay/ui`, true, ROOT)).toEqual({
      expanded: new Set([`${ROOT}/Bay`]),
      sel: `${ROOT}/Bay/ui`,
    });
    // 子行的父项在顶层时，父行身份是名字。
    expect(list.collapseOnLeft(new Set([`${ROOT}/Bay`]), `${ROOT}/Bay/a.md`, `${ROOT}/Bay`, true, ROOT)).toEqual({
      expanded: undefined,
      sel: 'Bay',
    });
    // 3) 没有展开项、或者选中项不属于任何展开项：不动作。
    expect(list.collapseOnLeft(undefined, 'Bay', ROOT, false, ROOT)).toBeUndefined();
    expect(list.collapseOnLeft(new Set([`${ROOT}/Bay`]), 'notes.md', ROOT, false, ROOT)).toBeUndefined();
  });

  it('行：目录有箭头、文件没有；子行带缩进层级，身份按名字记', async () => {
    const dir = entry('Bay', `${ROOT}/Bay`);
    expect(list.rowHTML(dir, 0, false)).toContain('data-twirl="/Users/test/Projects/Bay"');
    expect(list.rowHTML(dir, 0, false, false, null, undefined, true)).toContain('class="tw on"');
    expect(list.rowHTML(entry('a.md', `${ROOT}/a.md`, 'file'), 0, false)).not.toContain('data-twirl');
    // 包按单个条目看，不给箭头。
    expect(list.rowHTML({ ...dir, name: 'Bay.app', isBundle: true }, 0, false)).not.toContain('data-twirl');

    const view = freshView('n6', [dir]);
    seed(dir.path, [entry('a.md', `${dir.path}/a.md`, 'file')]);
    await expand(view, dir.path);
    list.visibleEntries(page, view);
    const rec = view.nested!.recs.find((item) => item.key === `${dir.path}/a.md`)!;
    const html = list.rowHTML(rec.entry, 1, true, false, null, rec);
    expect(html).toContain('class="row zebra sel sub"');
    expect(html).toContain('--d:1');
    expect(html).toContain(`data-name="${dir.path}/a.md"`);
    expect(html).toContain(`data-col-dir="${dir.path}"`);
  });
});
