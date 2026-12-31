import { describe, expect, it } from 'vitest';
import {
  colsTemplate,
  createTypeahead,
  dropSearchPaths,
  emptyHTML,
  headHTML,
  revealScrollTop,
  rowHTML,
  scrollAnchorFor,
  searchHeadHTML,
  searchRowHTML,
  selectAllTargets,
  selectedEntries,
  tileHTML,
  visibleEntries,
} from '../src/list';
import { sortEntries } from '../src/list';
import { rowHeight, store } from '../src/state';
import type { Entry, ListColumn, Page, PageView } from '../src/types';

const entry: Entry = {
  name: 'a.txt',
  path: '/Users/ada/Desktop/a.txt',
  kind: 'file',
  size: 12,
  mtimeMs: 0,
  bornMs: 0,
  ext: 'txt',
  isHidden: false,
  isBundle: false,
  symlinkTarget: null,
  targetIsDir: false,
  readonly: false,
};

const dir: Entry = { ...entry, name: '项目', kind: 'dir', ext: null, path: '/Users/ada/Desktop/项目' };

describe('种类列', () => {
  it('符号链接写目标真正的类型，链环跟在后面', () => {
    const fileLink: Entry = { ...entry, name: '照片', kind: 'symlink', ext: 'heic', symlinkTarget: 'photo.heic' };
    expect(rowHTML(fileLink, 0, false)).toMatch(/<div class="c-kind"><span class="kt">HEIC 图像<\/span><svg/);
    const dirLink: Entry = { ...fileLink, name: '项目副本', ext: null, targetIsDir: true };
    expect(rowHTML(dirLink, 0, false)).toContain('<span class="kt">文件夹</span>');
    const appLink: Entry = { ...fileLink, name: '应用副本', ext: 'app', isBundle: true, targetIsDir: true };
    expect(rowHTML(appLink, 0, false)).toContain('<span class="kt">应用程序</span>');
    // 普通文件没有这枚标识。
    expect(rowHTML(entry, 0, false)).not.toContain('<div class="c-kind"><span class="kt">TXT 文稿</span><svg');
  });
});

describe('进行中的条目标识', () => {
  it('行与瓦片都换成转圈 + 文案，大小列不再显示旧尺寸', () => {
    const row = rowHTML(dir, 0, false, false, '压缩中');
    expect(row).toContain(' busy');
    expect(row).toContain('<i class="spin"');
    expect(row).toContain('>压缩中<');
    const tile = tileHTML(dir, false, false, '解压中');
    expect(tile).toContain(' busy');
    expect(tile).toContain('class="tbusy">解压中<');
    // 不传就没这回事：写完了的条目和普通的没有区别。
    expect(rowHTML(dir, 0, false)).not.toContain('busy');
    expect(tileHTML(dir, false)).not.toContain('tbusy');
  });
});

describe('拖放落点', () => {
  it('目录行与瓦片带 data-drop，文件不带', () => {
    expect(rowHTML(dir, 0, false)).toContain('data-drop data-drop-dir="/Users/ada/Desktop/项目"');
    expect(tileHTML(dir, false)).toContain('data-drop data-drop-dir="/Users/ada/Desktop/项目"');
    expect(rowHTML(entry, 0, false)).not.toContain('data-drop');
    // 指向目录的符号链接也当目录。
    const link: Entry = { ...entry, name: '快捷方式', kind: 'symlink', targetIsDir: true, path: '/Users/ada/Desktop/快捷方式' };
    expect(rowHTML(link, 0, false)).toContain('data-drop');
  });

  it('搜索结果里的目录行也是落点，文件行不是', () => {
    expect(searchRowHTML(dir, 0, false, '项', '/Users/ada')).toContain('data-drop data-drop-dir="/Users/ada/Desktop/项目"');
    expect(searchRowHTML(entry, 0, false, 'a', '/Users/ada')).not.toContain('data-drop');
  });
});

function view(over: Partial<PageView> = {}): PageView {
  return {
    entries: [],
    filtered: [],
    loading: false,
    loaded: true,
    total: 0,
    sel: new Set(),
    query: '',
    scroll: 0,
    pendingReq: 0,
    ...over,
  };
}

function searchView(results: Entry[], sel: string[]): PageView {
  return view({
    search: { query: 'q', running: false, expanded: false, results, skipped: [], skippedCount: 0, req: 'r1' },
    sel: new Set(sel),
  });
}

const page = {
  id: 'p1',
  kind: 'dir',
  path: '/Users/ada/Desktop',
  pinned: false,
  pinPath: '',
  hist: ['/Users/ada/Desktop'],
  idx: 0,
  mode: 'list',
  sort: { key: 'name', dir: 1 },
} as Page;

describe('选中项', () => {
  it('目录态按名字选中，搜索态按路径选中——同名文件分得开', () => {
    const desktop: Entry = { ...entry, name: 'a.txt', path: '/Users/ada/Desktop/a.txt' };
    const other: Entry = { ...entry, name: 'a.txt', path: '/Users/ada/Desktop/sub/a.txt' };
    expect(selectedEntries(page, view({ entries: [desktop], sel: new Set(['a.txt']) }))).toEqual([desktop]);
    expect(selectedEntries(page, searchView([desktop, other], ['/Users/ada/Desktop/sub/a.txt']))).toEqual([other]);
  });
});

describe('⌘A 全选', () => {
  it('非目录页不接管（不清残留选区），⌘A 留给 WebView 选整块正文', () => {
    const rows = view({ entries: [entry, dir] });
    for (const kind of ['translation', 'doc', 'agent', 'settings', 'editor', 'sessions', 'welcome'] as const) {
      expect(selectAllTargets({ ...page, kind }, rows)).toBeNull();
    }
  });

  it('目录页接管：每一行按同一个身份口径给出 key', () => {
    const b: Entry = { ...entry, name: 'b.txt', path: '/Users/ada/Desktop/b.txt' };
    expect(selectAllTargets(page, view({ entries: [b, entry] }))).toEqual(['a.txt', 'b.txt']);
  });

  it('列表为空 / 加载中 / 搜索无结果也接管，用空数组表示没得选', () => {
    expect(selectAllTargets(page, view())).toEqual([]);
    expect(selectAllTargets(page, view({ loading: true }))).toEqual([]);
    expect(selectAllTargets(page, searchView([], []))).toEqual([]);
  });
});

describe('删除或移动后摘搜索结果', () => {
  const at = (path: string) => ({ ...entry, name: path.slice(path.lastIndexOf('/') + 1), path });

  it('删一条：那一行消失，选中集按路径重映射', () => {
    const view = searchView([at('/d/a'), at('/d/b'), at('/d/c')], ['/d/a', '/d/b']);
    expect(dropSearchPaths(view, ['/d/b'])).toBe(true);
    expect(view.search!.results.map((e) => e.path)).toEqual(['/d/a', '/d/c']);
    expect(view.sel).toEqual(new Set(['/d/a']));
  });

  it('删最后一条：结果与选中一起清空', () => {
    const view = searchView([at('/d/a')], ['/d/a']);
    view.anchor = '/d/a';
    expect(dropSearchPaths(view, ['/d/a'])).toBe(true);
    expect(view.search!.results).toEqual([]);
    expect(view.sel.size).toBe(0);
    expect(view.anchor).toBeUndefined();
  });

  it('多选删：一次摘掉多条，没删的选中不动', () => {
    const view = searchView([at('/d/a'), at('/d/b'), at('/d/c'), at('/d/d')], ['/d/a', '/d/b', '/d/c']);
    expect(dropSearchPaths(view, ['/d/a', '/d/c'])).toBe(true);
    expect(view.search!.results.map((e) => e.path)).toEqual(['/d/b', '/d/d']);
    expect(view.sel).toEqual(new Set(['/d/b']));
  });

  it('移动：大小写不同的同一个路径也算旧路径', () => {
    const view = searchView([at('/Users/Ada/Desktop/a.txt'), at('/Users/Ada/Desktop/b.txt')], []);
    expect(dropSearchPaths(view, ['/users/ada/desktop/A.TXT'])).toBe(true);
    expect(view.search!.results.map((e) => e.path)).toEqual(['/Users/Ada/Desktop/b.txt']);
  });

  it('移动目录：它下面的命中一并摘掉，软链的其他路径不受影响', () => {
    const view = searchView([at('/d/sub/a.txt'), at('/d/real/a.txt'), at('/d/link/a.txt')], []);
    expect(dropSearchPaths(view, ['/d/sub/'])).toBe(true);
    expect(view.search!.results.map((e) => e.path)).toEqual(['/d/real/a.txt', '/d/link/a.txt']);
  });

  it('没有命中旧路径就什么都不动', () => {
    const results = [at('/d/a')];
    const view = searchView(results, ['/d/a']);
    expect(dropSearchPaths(view, ['/d/x'])).toBe(false);
    expect(view.search!.results).toBe(results);
    expect(view.sel).toEqual(new Set(['/d/a']));
  });
});

describe('行间区分', () => {
  it('交替底色按真实索引落在行上，搜索行也一样', () => {
    expect(rowHTML(entry, 0, false)).toContain('class="row"');
    expect(rowHTML(entry, 1, false)).toContain('class="row zebra"');
    expect(rowHTML(entry, 2, false)).not.toContain('zebra');
    expect(rowHTML(entry, 1, true)).toContain('class="row zebra sel"');
    expect(searchRowHTML(entry, 1, false, 'a.txt', '/Users/ada/Desktop')).toContain('searchrow zebra');
    expect(searchRowHTML(entry, 0, false, 'a.txt', '/Users/ada/Desktop')).not.toContain('zebra');
    // 图标视图里没有行，瓦片不带底色类
    expect(tileHTML(entry, false)).not.toContain('zebra');
  });
});

describe('剪切态', () => {
  it('只有命中的条目带 cut 类，选中态照旧', () => {
    expect(rowHTML(entry, 0, false, true)).toContain('class="row cut"');
    expect(rowHTML(entry, 0, true, true)).toContain('class="row sel cut"');
    expect(rowHTML(entry, 0, false)).toContain('class="row"');
    expect(tileHTML(entry, false, true)).toContain('class="tile cut"');
    expect(tileHTML(entry, true, true)).toContain('class="tile sel cut"');
    // 搜索结果行同样淡一档，剪切态在搜索态里也看得见。
    expect(searchRowHTML(entry, 0, false, 'a', '/Users/ada', true)).toContain('searchrow cut');
  });
});

describe('空目录空态', () => {
  it('两枚按钮：新建文件夹与新建文件各带一个落点值', () => {
    const html = emptyHTML(view());
    expect(html).toContain('data-empty-new="folder"');
    expect(html).toContain('data-empty-new="file"');
    expect(html).toContain('⌘⇧N');
    expect(html).toContain('⌘N');
  });
});

describe('废纸篓页', () => {
  it('条目在名字后面带一行原目录；拿不到原路径时标「原位置未知」', () => {
    const known: Entry = { ...entry, name: 'a.txt', path: '/Users/ada/.Trash/a.txt', trashFrom: '/Users/ada/Desktop/a.txt' };
    // 测试里没设家目录：原目录按绝对路径原样显示。
    expect(rowHTML(known, 0, false)).toContain('→ /Users/ada/Desktop');
    const unknown: Entry = { ...known, name: 'b.txt', path: '/Users/ada/.Trash/b.txt', trashFrom: null };
    expect(rowHTML(unknown, 0, false)).toContain('原位置未知');
  });

  it('普通目录的条目没有这一行', () => {
    expect(rowHTML(entry, 0, false)).not.toContain('class="from"');
  });

  it('空态说「废纸篓是空的」，不给新建入口', () => {
    const html = emptyHTML(view(), false, '/Users/ada/.Trash', '/Users/ada/.Trash');
    expect(html).toContain('废纸篓是空的');
    expect(html).not.toContain('data-empty-new');
  });
});

describe('废纸篓的 TCC 授权态', () => {
  const denied = {
    code: 'permissionDenied' as const,
    message: 'Operation not permitted (os error 1)',
    path: '/Users/ada/.Trash',
  };

  it('废纸篓目录被 TCC 拒时给授权卡，不是一行系统原文', () => {
    const html = emptyHTML(view({ error: denied }), false, '/Users/ada/.Trash');
    expect(html).toContain('需要「完全磁盘访问权限」');
    expect(html).toContain('data-trash-retry="1"');
    expect(html).toContain('data-open-fda="1"');
    expect(html).not.toContain('Operation not permitted');
  });

  it('别的目录的 PermissionDenied 仍按原文显示——那可能是真的没权限', () => {
    const html = emptyHTML(
      view({ error: { ...denied, path: '/Users/ada/Library/Mail' } }),
      false,
      '/Users/ada/.Trash',
    );
    expect(html).toContain('Operation not permitted');
    expect(html).not.toContain('完全磁盘访问权限');
  });
});

describe('排序缓存', () => {
  it('同一个目录反复取用只排一次；内容、过滤词、排序变了才重排', () => {
    const a: Entry = { ...entry, name: 'b.txt' };
    const b: Entry = { ...entry, name: 'a.txt' };
    const v = view({ entries: [a, b] });

    const first = visibleEntries(page, v);
    expect(first.map((item) => item.name)).toEqual(['a.txt', 'b.txt']);
    // 同一份：滚动、选中每帧都来取，不能每次重排、也不该每次新开数组。
    expect(visibleEntries(page, v)).toBe(first);

    // 流式列取是原地追加 → 长度变了必须看见新的。
    v.entries.push({ ...entry, name: 'c.txt' });
    expect(visibleEntries(page, v).map((item) => item.name)).toEqual(['a.txt', 'b.txt', 'c.txt']);

    // 换过滤词 → 过滤并重排。
    v.query = 'c';
    expect(visibleEntries(page, v).map((item) => item.name)).toEqual(['c.txt']);

    // 换排序方向 → 顺序跟着反转。
    v.query = '';
    const reversed = { ...page, sort: { key: 'name', dir: -1 } } as Page;
    expect(visibleEntries(reversed, v).map((item) => item.name)).toEqual(['c.txt', 'b.txt', 'a.txt']);

    // 整块换掉 entries（重列落盘）也是新的。
    v.entries = [{ ...entry, name: 'z.txt' }];
    expect(visibleEntries(page, v).map((item) => item.name)).toEqual(['z.txt']);
  });
});

describe('列项', () => {
  const ORDER: ListColumn[] = ['mtime', 'ctime', 'size', 'kind', 'ext'];
  const setColumns = (order: ListColumn[], hidden: ListColumn[]): void => {
    store.listColumnOrder = order;
    store.listColumnHidden = hidden;
  };

  it('顺序与开关都按设置来：关掉的不出现，搜索态「位置」顶上种类那一格', () => {
    setColumns(['size', 'mtime', 'ctime', 'kind', 'ext'], ['ctime', 'ext']);
    const row = rowHTML(entry, 0, false);
    // 名称 → 大小 → 修改日期 → 种类
    expect(row).toMatch(/c-name.*c-size.*c-mtime.*c-kind/s);
    expect(row).not.toContain('c-ctime');
    expect(row).not.toContain('c-ext');

    const search = searchRowHTML(entry, 0, false, '', '/Users/ada/Desktop');
    expect(search).toMatch(/c-name.*c-loc.*c-size.*c-mtime/s);
    // 搜索态里「种类」让给「位置」，不重复出现。
    expect(search).not.toContain('c-kind');
    setColumns(ORDER, ['ctime', 'ext']);
  });

  it('创建日期拿不到时是横杠；文件夹与无扩展名的扩展名格留空', () => {
    setColumns(['ctime', 'ext'], []);
    expect(rowHTML({ ...entry, bornMs: 0 }, 0, false)).toContain('<div class="c-ctime">—</div>');
    expect(rowHTML(dir, 0, false)).toContain('<div class="c-ext"></div>');
    expect(rowHTML(entry, 0, false)).toContain('<div class="c-ext">txt</div>');
    setColumns(ORDER, ['ctime', 'ext']);
  });

  it('全关只剩名称：行只剩名字格，表头也只剩一格、没有列宽手柄', () => {
    setColumns(ORDER, ORDER);
    expect(rowHTML(entry, 0, false)).not.toMatch(/c-mtime|c-ctime|c-size|c-kind|c-ext/);
    const head = headHTML(page);
    expect(head).toContain('data-sort="name"');
    expect(head).not.toContain('cseam');
    setColumns(ORDER, ['ctime', 'ext']);
  });

  it('表头按列配置拼格：每格都能点排序，手柄拖的是右邻居', () => {
    setColumns(['kind', 'ctime', 'size'], ['ctime']);
    const head = headHTML(page);
    expect(head).toMatch(/data-sort="name".*data-sort="kind".*data-sort="size"/s);
    // 名称的手柄拖「种类」，种类的手柄拖「大小」；最后一格没有手柄。
    expect(head).toContain('data-cseam="kind"');
    expect(head).toContain('data-cseam="size"');
    expect(head.match(/<i class="cseam"/g)).toHaveLength(2);
    // 搜索表头：名称 + 位置 + 勾选列（种类让位）。
    expect(searchHeadHTML()).not.toContain('种类');
    expect(searchHeadHTML()).toContain('位置');
    setColumns(ORDER, ['ctime', 'ext']);
  });

  it('轨道模板跟着列项走：搜索态名称下限宽一些、多一格固定宽的位置', () => {
    setColumns(['size', 'mtime'], []);
    expect(colsTemplate()).toBe('minmax(170px, 1fr) var(--c-size) var(--c-mtime)');
    expect(colsTemplate(true)).toBe('minmax(200px, 1fr) var(--c-loc) var(--c-size) var(--c-mtime)');
    setColumns(ORDER, ['ctime', 'ext']);
  });

  it('创建日期与扩展名也能排：拿不到时间的排在升序最前，文件夹的扩展名是空串', () => {
    const a: Entry = { ...entry, name: 'a.txt', bornMs: 300, ext: 'txt' };
    const b: Entry = { ...entry, name: 'b.png', bornMs: 0, ext: 'png' };
    const byTime = sortEntries([a, b].slice(), { key: 'ctime', dir: 1 }, false);
    expect(byTime.map((item) => item.name)).toEqual(['b.png', 'a.txt']);
    const byExt = sortEntries([a, b].slice(), { key: 'ext', dir: 1 }, false);
    // 扩展名按字母：png 排在 txt 前面。
    expect(byExt.map((item) => item.name)).toEqual(['b.png', 'a.txt']);
  });
});

describe('把一条滚进可视范围', () => {
  const h = 20;
  const viewport = 300;
  it('本来就看得见就原样返回', () => {
    expect(revealScrollTop(100, 200, h, viewport)).toBe(100);
    expect(revealScrollTop(0, 0, h, viewport)).toBe(0);
  });

  it('在上边缘之外：滚到行顶上方留一条行高，不越过 0', () => {
    expect(revealScrollTop(300, 310, h, viewport)).toBe(310 - h);
    expect(revealScrollTop(0, 0, h, viewport)).toBe(0);
  });

  it('在下边缘之外：滚到行底下方留一条行高', () => {
    expect(revealScrollTop(100, 400, h, viewport)).toBe(400 + 2 * h - viewport);
    // 到底了就由浏览器夹住，这里只给目标值。
    expect(revealScrollTop(0, 280, h, viewport)).toBe(280 + 2 * h - viewport);
  });
});

describe('滚动锚点', () => {
  it('首可见那条的名字 + 相对它顶边的偏移，位置在顶部时偏移是负的表头高', () => {
    const items = [entry, dir, { ...entry, name: 'z.txt' }];
    const rh = rowHeight();
    const at = (scroll: number, filtered = items) => scrollAnchorFor({ filtered, scroll } as unknown as PageView);
    expect(at(0)).toEqual({ name: entry.name, index: 0, offset: -24 });
    expect(at(24 + rh * 2 + 5)).toEqual({ name: 'z.txt', index: 2, offset: 5 });
    // 越过最后一条时序号夹到最后一条（滚动到底时浏览器本来也不给人多滚）。
    expect(at(24 + rh * 3 + 1)).toEqual({ name: 'z.txt', index: 2, offset: rh + 1 });
    expect(at(100, [])).toBeUndefined();
  });
});

describe('文件夹置顶', () => {
  // 名字故意交叉：文件是 a / c，文件夹是 b / d。
  const dirB: Entry = { ...dir, name: 'b', path: '/Users/ada/Desktop/b', mtimeMs: 100 };
  const dirD: Entry = { ...dir, name: 'd', path: '/Users/ada/Desktop/d', mtimeMs: 300 };
  const fileC: Entry = { ...entry, name: 'c', mtimeMs: 400 };
  const fileA: Entry = { ...entry, name: 'a', mtimeMs: 200 };
  const all = [dirB, fileC, dirD, fileA];

  const names = (sort: Page['sort'], foldersOnTop: boolean): string[] =>
    sortEntries(all.slice(), sort, foldersOnTop).map((item) => item.name);

  it('按名称：开关开着文件夹在前（降序也仍在前）；关掉跟文件一起按名称混排', () => {
    expect(names({ key: 'name', dir: 1 }, true)).toEqual(['b', 'd', 'a', 'c']);
    expect(names({ key: 'name', dir: -1 }, true)).toEqual(['d', 'b', 'c', 'a']);
    expect(names({ key: 'name', dir: 1 }, false)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('按修改时间：开关开着也不影响，文件夹按自己的时间跟文件混排', () => {
    expect(names({ key: 'mtime', dir: 1 }, true)).toEqual(['b', 'a', 'd', 'c']);
    expect(names({ key: 'mtime', dir: -1 }, true)).toEqual(['c', 'd', 'a', 'b']);
  });

  it('值相同的按名称兜底，不随读取顺序跳', () => {
    const same: Entry[] = [
      { ...entry, name: 'b.txt', mtimeMs: 5 },
      { ...dir, name: 'c-dir', path: '/Users/ada/Desktop/c-dir', mtimeMs: 5 },
      { ...entry, name: 'a.txt', mtimeMs: 5 },
    ];
    expect(sortEntries(same, { key: 'mtime', dir: 1 }, true).map((item) => item.name)).toEqual(['a.txt', 'b.txt', 'c-dir']);
  });

  it('开关一变排序缓存就作废：按名称排时刚打开置顶就重排', () => {
    const v = view({ entries: all.slice() });
    store.foldersOnTop = false;
    expect(visibleEntries(page, v).map((item) => item.name)).toEqual(['a', 'b', 'c', 'd']);
    store.foldersOnTop = true;
    expect(visibleEntries(page, v).map((item) => item.name)).toEqual(['b', 'd', 'a', 'c']);
    store.foldersOnTop = false;
  });
});

describe('键入定位', () => {
  const typeahead = (names: string[]) => {
    const t = createTypeahead(600);
    return (key: string, current: number, now: number) => t.key(key, names, current, now);
  };

  it('同字母重按照顺序往下跳，到最后一条绕回第一条', () => {
    const key = typeahead(['s1', 's2', 's3']);
    expect(key('s', -1, 1000)).toBe(0);
    expect(key('s', 0, 1100)).toBe(1);
    expect(key('s', 1, 1200)).toBe(2);
    expect(key('s', 2, 1300)).toBe(0);
  });

  it('从当前选中项的下一行找起；选中项已不在列表里就从第一条起', () => {
    const key = typeahead(['a', 'b1', 'b2']);
    expect(key('b', 0, 1000)).toBe(1);
    expect(key('a', 99, 2000)).toBe(0);
  });

  it('没命中的字母不动也不污染缓冲：按 q 再按 s 立刻命中', () => {
    const key = typeahead(['s1', 's2']);
    expect(key('q', -1, 1000)).toBe(-1);
    expect(key('s', -1, 1100)).toBe(0);
  });

  it('打错一个字母后 600ms 内还能接着拼前缀', () => {
    const key = typeahead(['star', 'steady']);
    expect(key('s', -1, 1000)).toBe(0);
    expect(key('x', 0, 1050)).toBe(-1);
    expect(key('t', 0, 1100)).toBe(1); // 缓冲仍是 "s"，续成 "st"
  });

  it('正好 600ms 仍算续前缀；超过才从这一键重新起头', () => {
    const keep = typeahead(['a1', 'ax2', 'x3']);
    expect(keep('a', -1, 1000)).toBe(0);
    expect(keep('x', 0, 1600)).toBe(1); // "ax" → ax2；若重开就成 "x" → x3

    const reset = typeahead(['ax1', 'x2', 'ax2']);
    expect(reset('a', -1, 1000)).toBe(0);
    expect(reset('x', 0, 1700)).toBe(1); // "x" → x2；若续成 "ax" 就是 ax2
  });

  it('大小写不敏感', () => {
    expect(typeahead(['S1'])( 's', -1, 1000)).toBe(0);
  });
});
