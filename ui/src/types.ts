/**
 * 页面有十种：目录页（浏览目录）、设置页（全局设置的视图）、会话页（所有 Agent 会话的总览）、
 * Agent 页（对话）、结果页（agent 产出的一个结果）、编辑页（一个文本文件的编辑面板）、
 * 文档页（帮助 / 更新日志，渲染 markdown）、欢迎页（拿不到目录时的落地页，输入路径后原地换成目录页）、
 * 便签页（一张临时文本纸）、Hosts 页（本机域名映射的分组工具）。
 * 只有目录页有历史与选中；编辑页有路径但只有一段：它不导航；欢迎页、文档页、便签页与 Hosts 页没有路径。
 * 便签页没有路径、带一个类型：正文与类型复用编辑页，存盘换成自动保存 + 存为文件。
 * 编辑页也可以被固定：固定住的就是那块编辑器本身（pinPath = 它打开的文件），关掉再点还是这个文件。
 */
export type PageKind = 'dir' | 'settings' | 'sessions' | 'agent' | 'translation' | 'editor' | 'doc' | 'welcome' | 'scratch' | 'hosts' | 'shell';
/** 文档页渲染哪一份：帮助（构建期打进来的 md）或更新日志（GitHub Release 的说明）。 */
export type DocId = 'help' | 'changelog';
/** 新建面板区（＋ / ⌘T）装什么：五种模式。 */
export type NewGroupMode = 'current' | 'home' | 'agent' | 'welcome' | 'path';
/** 编辑页的三种形态：纯源码 / 渲染只读 / 渲染 + 光标行走露源码。Markdown 才有三态。 */
export type EditorMode = 'edit' | 'preview' | 'live';
/** 便签的类型：跟编辑页的语法上色表同一个口径，纯文本是没有高亮那一档。 */
export type ScratchType = 'md' | 'json' | 'yaml' | 'toml' | 'config' | 'text';
/** Hosts 工具箱的一个分组：开关只决定是否写进 /etc/hosts，正文与组名都留在 hosts.json。 */
export type HostsGroup = { id: string; name: string; enabled: boolean; content: string };
/** hosts.json 的形状；`appliedBlock` 是上一次成功应用写进系统的块，用来认出外部改动。 */
export type HostsStore = { version: 1; groups: HostsGroup[]; appliedBlock?: string | null };
/** 从 /etc/hosts 读回来的状态：块内 / 块外 / 有没有块 / mtime。 */
export type HostsStatus = { block: string | null; outside: string; mtimeMs: number; hasBlock: boolean };
/** Hosts 页的编辑器形态：列表 / 源码；系统内容与分组共用。 */
export type HostsView = 'list' | 'source';
/** Shell 工具箱里的一份启动文件；`text` 是扫描时的全文，保存时整份写回。 */
export type ShellFile = {
  path: string;
  display: string;
  phase: string;
  exists: boolean;
  mtimeMs: number;
  hash: string;
  text: string;
  error?: string;
};
export type ShellInfo = { id: string; label: string; default: boolean; binary: string; files: ShellFile[] };
export type ShellScan = { defaultShell: string; shells: ShellInfo[]; problems: string[] };
/** 历史版本里的一行差异：add / del / ctx。 */
export type ShellDiffRow = { kind: 'add' | 'del' | 'ctx'; text: string };
export type ShellRevision = {
  id: string;
  shell: string;
  file: string;
  ts: number;
  trigger: 'save' | 'external' | 'baseline' | 'restore' | 'failed' | string;
  add: number;
  del: number;
  probeMs: number;
  pinned: boolean;
  ok: boolean;
  error: string;
  diff: ShellDiffRow[];
  snapshot?: string | null;
  hash: string;
  absent: boolean;
  current: boolean;
};
export type ShellSyntaxIssue = { file: string; ok: boolean; error: string };
export type ShellSecretIssue = { file: string; line: number; name: string };
export type ShellDiag = {
  startupMs: number;
  startupOk: boolean;
  startupError: string;
  pathTotal: number;
  pathDups: string[];
  syntax: ShellSyntaxIssue[];
  secrets: ShellSecretIssue[];
};
/** Shell 页停在哪个视图；文件视图与三个只读视图共用这一层。 */
export type ShellNavId = 'file' | 'diag' | 'order' | 'history';
/** 文档编辑方式：纯文本 / 只读渲染 / 渲染后直接编辑。 */
export type ShellMode = 'edit' | 'preview' | 'live';
export type SpaceColor = 'blue' | 'purple' | 'orange' | 'green' | 'pink';
export type SortKey = 'name' | 'mtime' | 'ctime' | 'size' | 'kind' | 'ext';
/** 列表里可开关、可拖动换位的列；名称列固定在最左，不在里面。 */
export type ListColumn = 'mtime' | 'ctime' | 'size' | 'kind' | 'ext';
export type ViewMode = 'list' | 'icons' | 'columns';
export type ThemeMode = 'system' | 'light' | 'dark';
/** 主题：结构与材质打包的预设。明暗是另一根轴，由 ThemeMode 表达。 */
export type Skin = 'native' | 'glass' | 'islands';
/** 液态玻璃的浓度档；只在 skin 是 glass 时有意义。 */
export type GlassTier = 'regular' | 'clear';
/** 演示模式的纸面档位：四档，亮暗两套各有一套底色与名字（色值在样式表的 --demo-bg-*，名字在 appearance.ts）。 */
export type DemoBg = 'paper' | 'warm' | 'mist' | 'graphite';
/** 应用图标：一款「窗外海」，三档渐变配色。只改运行中的 Dock，Finder 里那一个是安装包自带的。 */
export type AppIconPalette = 'new' | 'graphite' | 'paper';
/** 文件类型图标来源：内置手绘那套，或两个开源主题。 */
export type FileIconTheme = 'bay' | 'material' | 'catppuccin';
/** 界面操作图标：原来的手绘线条，或按角色上色的 Lucide 轮廓。 */
export type UiIconTheme = 'line' | 'lucide';
/** Catppuccin 的四个风味；auto 跟随亮暗（Latte / Mocha）。 */
export type CatFlavor = 'auto' | 'latte' | 'frappe' | 'macchiato' | 'mocha';
export type ConflictPolicy = 'ask' | 'replace' | 'skip';
/** 翻译完成后自动打开对照面板的位置：当前面板区右侧，或单独一个面板区。 */
export type CompareOpenPlace = 'group' | 'ownGroup';
/** 文件剪贴板：一批绝对路径加一个意图。只活在前端内存里，不写 state.json。 */
/** 文件剪贴板：pbCount 是写进系统剪贴板时的 changeCount，用来认出系统那份还是不是我们的。 */
export type Clipboard = { mode: 'copy' | 'cut'; paths: string[]; pbCount: number };
/** 侧栏固定标签第二块（当前路径）太长时的缩写方式。 */
export type PinPathStyle = 'fold' | 'initial' | 'ellipsis';
/** 文件列表的行间距：极致紧凑 / 紧凑 / 标准 / 宽松，对应四档行高。 */
export type ListDensity = 'ultra' | 'compact' | 'normal' | 'comfy';
/** 文件列表的文字大小：小 / 标准 / 大，对应三档字号。 */
export type ListTextSize = 'small' | 'normal' | 'large';
/** 文件列表的字重：细 / 常规 / 加粗，对应 400 / 500 / 600；500 是常规。 */
export type ListFontWeight = 'fine' | 'regular' | 'bold';
/** 焦点指示条画在面板的上边缘还是下边缘；默认下方。 */
export type PaneBar = 'bottom' | 'top';
/** 外部应用：终端或编辑器，按 bundle id 记住选择。 */
export type ExternalAppKind = 'terminal' | 'editor';
export type ExternalApp = { id: string; name: string };
/** 探测到的候选清单；已安装的才在列表里。 */
export type ExternalAppList = { terminals: ExternalApp[]; editors: ExternalApp[] };
/** 「打开方式」的一个候选：LaunchServices 认为它能打开这个条目。 */
export type OpenTarget = {
  bundle: string;
  name: string;
  /** 系统默认应用：置顶并在右侧标「默认」。 */
  default: boolean;
  /** `data:image/png;base64,` 开头的 16px 图标；空串表示没取到。 */
  icon: string;
};
export type EntryKind = 'dir' | 'file' | 'symlink';

export type Entry = {
  name: string;
  path: string;
  kind: EntryKind;
  size: number;
  mtimeMs: number;
  /** 创建时间；文件系统不给时为 0。 */
  bornMs: number;
  /** 下面几个的默认值是 null / false，Rust 侧序列化时省掉，读到就是 undefined。 */
  ext?: string | null;
  isHidden?: boolean;
  isBundle?: boolean;
  symlinkTarget?: string | null;
  targetIsDir?: boolean;
  readonly?: boolean;
  /**
   * 废纸篓里的条目才有：`.DS_Store` 记下的原路径。`null`＝系统没记下（本来就是放进废纸篓的），那一条还原不了。
   */
  trashFrom?: string | null;
};

export type FsErrorCode =
  | 'notFound'
  | 'permissionDenied'
  | 'notADirectory'
  | 'diskFull'
  | 'busy'
  | 'invalidPath'
  | 'cancelled'
  | 'tooLarge'
  | 'notText'
  | 'conflict'
  | 'io';

export type FsError = { code: FsErrorCode; message: string; path?: string };

/**
 * 编辑页读进来的一个文本文件。`text` 已去掉 BOM、行尾统一为 `\n`；
 * 写回时按 `eol` / `bom` 还原，`mtimeMs` 是读的那一刻，写回时拿它当冲突判据。
 */
export type TextFile = { text: string; eol: 'lf' | 'crlf'; bom: boolean; mtimeMs: number; size: number };

export type VolumeInfo = { name: string; path: string; available: number; total: number };

/** 一个包（.app 等）的系统图标：`icon` 是 data URL，取不到为空串。 */
export type BundleIcon = { path: string; icon: string };

/** 快捷位置（云盘 / 主目录 / 应用程序 / 网络 / 废纸篓）：没有容量，也不是卷；由后端探测，路径不存在的不返回。 */
export type PlaceInfo = { key: string; name: string; path: string };

/** 默认固定标签的来源：位置类入口，或一个挂载卷。用户自己固定的标签没有来源。 */
export type PageOrigin = 'place' | 'volume';

/** 页面：浏览状态全部在这里，布局树只引用 id。设置页没有路径与历史（path 为空串）。 */
export type Page = {
  id: string;
  kind: PageKind;
  path: string;
  pinned: boolean;
  /** 固定路径：固定那一刻的目录，或编辑页打开的那个文件，是固定标签的身份。未固定时为空串。 */
  pinPath: string;
  /** 固定名称：侧栏上的自定义名字；缺省时显示 pinPath 的末段。 */
  pinName?: string;
  /**
   * 关闭的固定标签仍属于这个组（组的稳定 id）。关闭只是变成未激活，不改归属；
   * 只有拖到别的组时才改。打开时清空。
   */
  closedGroup?: string;
  /**
   * 关闭的固定标签在本组内的位置：`closedBefore` 记排在哪个页面之前，
   * `closedAfter` 记排在哪个页面之后；两者二选一。锚页不在本组时排到组尾。
   */
  closedBefore?: string;
  closedAfter?: string;
  /** 默认固定标签的来源；有来源的标签由开关 / 卷插拔自动增删，用户固定的标签没有。 */
  origin?: PageOrigin;
  /**
   * 非目录页在侧栏上的身份：Agent 页是 `Agent: 会话标题`，结果页是 `译文: 文件名`。
   * 只活在内存里——会话与结果都不落盘，读回来的空壳按 kind 给默认名。
   */
  title?: string;
  hist: string[];
  idx: number;
  mode: ViewMode;
  sort: { key: SortKey; dir: 1 | -1 };
  /** 编辑页当前的三种形态；便签页也用它（同样的三态）。其余页面不读。 */
  editorMode?: EditorMode;
  /** 便签的类型；只对 kind === 'scratch' 有意义，其余页面不读。 */
  scratchType?: ScratchType;
  /** Agent 页绑定的启动命令：同一条命令的面板共用一个进程。空＝用设置里那条默认值。 */
  agent?: string;
  /** 文档页现在停在哪一篇（帮助 / 更新日志，同一页的两篇）；只对 kind === 'doc' 有意义。 */
  doc?: DocId;
};

/** 列表里可拖的列宽（px）；名称列总是吃掉剩余宽度，搜索态的「位置」是固定宽。 */
export type ColWidths = { mtime: number; ctime: number; size: number; kind: number; ext: number };

/** 新开目录页采用的初始视图与排序。 */
export type PageDefaults = { mode: ViewMode; sort: { key: SortKey; dir: 1 | -1 } };

export type LayoutNode =
  | { type: 'pane'; page: string }
  | { type: 'split'; dir: 'row' | 'col'; ratio: number; a: LayoutNode; b: LayoutNode };

/** 面板区：一棵面板树 + 它自己的颜色（侧栏标签的浅色底取自这里）。 */
export type GroupLayout = {
  /** 组的稳定身份：关闭的固定标签靠它记归属，组重排不换 id。 */
  id: string;
  color: SpaceColor;
  /** 组里没有打开的面板（只剩关闭的固定标签）时为 null；侧栏仍显示这一组。 */
  node: LayoutNode | null;
};

/**
 * ⌘⇧T 用的关闭快照：非固定标签关闭时从 `ws.pages` 里删掉，能重建它的只剩这些身份与落点，
 * 只活在内存里。agent / translation 关掉就连对话和结果一起没了，不入栈。
 */
export type ClosedTab = {
  kind: PageKind;
  path: string;
  /** 目录页的浏览状态：恢复后停在关闭前那一处，视图与排序也跟着回来。 */
  hist: string[];
  idx: number;
  mode: ViewMode;
  sort: { key: SortKey; dir: 1 | -1 };
  /** 编辑页 / 便签：关掉时的形态。 */
  editorMode?: EditorMode;
  /** 便签：类型（路径为空，形态和类型一起认是不是同一页）。 */
  scratchType?: ScratchType;
  /** 文档页：停在哪一篇。 */
  doc?: DocId;
  /** 关闭时所在组的 id；组已经不在了就落当前面板区末尾。 */
  groupId: string;
  /** 原组内排在哪个页面之前；空＝当时是组里最后一块。 */
  before?: string;
};

export type Workspace = {
  id: string;
  name: string;
  color: SpaceColor;
  pages: Page[];
  /** 面板区列表：每个面板区是一棵面板树，同一时刻只渲染 activeGroup 那一棵。 */
  groups: GroupLayout[];
  /** 当前面板区在 groups 里的下标。 */
  activeGroup: number;
  /** 当前接收键盘的面板（页面 id），一定在当前面板区里。 */
  focused: string;
  /** 上一次焦点的面板，F5/F6 的默认目标。 */
  prevFocus: string;
  /** 最近关闭的非固定标签（新的在后），只存内存不落盘。 */
  closedTabs: ClosedTab[];
};

/** 只活在前端的运行期视图状态，不持久化。 */
/**
 * 列表里就地展开出来的一条：`key` 是名字，`col` 是所在目录（列表那一层是空串）——两者一起认行。
 * 只用相对名字，不拿路径当身份：文件重命名了，老行还能认出自己、只换名字，不会从列表里消失。
 * `scan` 记这一条是不是「过滤词沿它探到底」走过的：判断缓存还认不认得住时只看这几条。
 */
export type NestRec = { entry: Entry; depth: number; key: string; col: string; scan?: number };

/** 接顺序时边走边攒的三样：画出来的条目（含层级）、每行的身份，以及还没拉到的目录。 */
export type NestBuild = { recs: NestRec[]; out: Entry[]; pending: Set<string> };
/** 搜索态：占据一个目录页的面板，退出后回到原来的目录列表。 */
export type SearchState = {
  query: string;
  running: boolean;
  /** 这一次搜索不剪目录（结果底部「显示这些目录」）。 */
  expanded: boolean;
  results: Entry[];
  /** 被剪掉的目录名（去重），只用于提示。 */
  skipped: string[];
  skippedCount: number;
  error?: FsError;
  req: string;
};

/** 列表滚动锚点：首可见条目的名字与它顶边到列表视口顶边的像素偏移。内容变了名字对不上，就用序号兜底。 */
export type ScrollAnchor = { name: string; index: number; offset: number };

export type PageView = {
  entries: Entry[];
  filtered: Entry[];
  loading: boolean;
  loaded: boolean;
  error?: FsError;
  total: number;
  sel: Set<string>;
  anchor?: string;
  query: string;
  scroll: number;
  pendingReq: number;
  /** 最近一次画行时的滚动锚点，落盘用。 */
  scrollAnchor?: ScrollAnchor;
  /** 读回来的滚动锚点，列表到货后落成 scrollTop 再清掉。 */
  restoreScroll?: ScrollAnchor;
  /** 原地重列时新内容先落这里，列完再整块换给 entries；空＝不是重列。 */
  staging?: Entry[];
  /** `visibleEntries` 的排序缓存：滚动、选中、过滤都读同一份顺序，别每次都重排（1 万条要 ~10ms）。 */
  sorted?: { src: Entry[]; len: number; query: string; key: SortKey; dir: number; top: boolean; out: Entry[] };
  search?: SearchState;
  /** 列表里就地展开的目录（记路径，展开到多深就记几条，子目录也是路径）。不落盘，换目录就清。 */
  expanded?: Set<string>;
  /** 过滤框正在敲字：先用上一份顺序顶一帧，等停下来再探子目录、重算。 */
  nestTyping?: boolean;
  /**
   * 与 `sorted` 配套：把展开目录的子项接进顺序的那份结果。
   * `hits` 是「因为过滤词才展开」的那几级（已展开的也在里面），`fixed` 是当时真正的展开集——
   * 一取出来那几条都还在，可以接着用；收掉几级只剪这张表，收起一整支才整棵重接。
   */
  nested?: {
    cache: NonNullable<PageView['sorted']>;
    /** 接好之后的结果：直接拿它当 `filtered` 与滚动高度算，别再用 `sorted.out`。 */
    out: Entry[];
    recs: NestRec[];
    hits: string[];
    query: string;
    fixed: Set<string>;
    /** `recs` 对应的「展开集」那一份对象：引用一变（展开 / 收起）就得重接，不能拿内容比对。 */
    of?: Set<string>;
    /** 算这份顺序时还没拉到的目录：有一条到货了，就得重接一遍（否则第一次展开永远是空的）。 */
    pending: Set<string>;
  };
};

export type ConflictDecision = 'skip' | 'replace' | 'rename';

export type AppInfo = { version: string; dataPath: string };

export type OpRequest =
  | { kind: 'copy'; sources: string[]; destDir: string; policy: ConflictPolicy }
  | { kind: 'move'; sources: string[]; destDir: string; policy: ConflictPolicy }
  | { kind: 'rename'; path: string; newName: string }
  | { kind: 'mkdir'; dir: string; name: string }
  | { kind: 'makeFile'; dir: string; name: string }
  | { kind: 'trash'; paths: string[] }
  | { kind: 'compress'; sources: string[]; destDir: string }
  | { kind: 'extract'; archive: string };

/** `target` 是这次正在创建的那一个落点（压缩包 / 解压目录）：它的名字是后端起的，前端据此给那一行打「进行中」。 */
export type OpProgress = {
  opId: string;
  phase: 'scan' | 'run';
  done: number;
  total: number;
  current: string | null;
  target: string | null;
};
export type OpConflict = { opId: string; source: string; dest: string; isDir: boolean };
export type OpDone = { opId: string; ok: boolean; cancelled: boolean; created: string[]; error?: FsError };

/** 应用内更新的下载进度（Rust 侧按临时文件大小轮询后推上来）。 */
export type UpdateProgress = { requestId: string; received: number; total: number };

/** 下载 / 安装的收尾：成功时下载那条带 dmg 的落点。 */
export type UpdateEnd = {
  requestId: string;
  kind: 'download' | 'install';
  path?: string;
  error?: FsError;
};
