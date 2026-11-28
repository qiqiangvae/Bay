# QExp 技术架构

> 形态：Arc 式工作区与侧边栏 + 终端式方向分栏。左侧栏分导航区、固定区、临时区；右侧每个面板上方是工具区，窗口底部是状态区。
>
> 状态：M0–M2 与设置页已实现（骨架、浏览、文件操作、设置）。M3（检索与预览）与 M4（打磨）只有设计，未实现。

## 1. 背景与定位

Finder 没有「标签页 + 分栏」的组合，跨目录搬运要反复开关窗口。Arc 给出的组织方式是：一个网页就是一个侧栏标签，空间（Space）打包整套上下文，主区域只呈现内容。终端（iTerm2 / VS Code）给出的操作方式是：`⌘D` 竖着切一刀、`⌘⇧D` 横着切一刀，分栏是一棵可以长出来的树。

QExp 把两者合起来：侧边栏里的每个条目都是一个**页面**，页面有两种——浏览目录的**目录页**，与承载全局配置的**设置页**；右侧是一棵面板树，默认只有一个面板，按需向右、向下切分。一个工作区 = 打开着的页面（固定的与临时的）+ 它们当前的布局树与配色。

交互原型（数据全部虚构，只验证交互形态，不是产品代码）：
- `docs/prototype/qexp-ui-prototype.html`：工作区、侧栏、分栏、列表的形态。
- `docs/prototype/qexp-settings-page-prototype.html`：设置页（其中侧栏底部的 `⋯` 菜单已被设置页取代）。

## 2. 目标与非目标

**目标（v1）**

- 目录页：任何打开的目录都是侧栏里的一个条目，带 `pinned` 标记，保留自己的历史、选中、排序、视图模式。
- 方向分栏：`⌘D` 右侧分栏、`⌘⇧D` 下方分栏，新面板复制当前目录并接走焦点；面板数上限默认 4，可在设置里改成 2/4/6/8。
- 侧边栏三区：导航区（应用名、工作区、前往输入）、固定区（固定标签 + 系统卷）、临时区（临时标签）。
- 右侧：每个面板一条工具区，窗口底部一条 22px 状态区。
- 工作区：`⌘1`–`⌘9` 或底部色点切换，各自保留页面集合与布局树。
- 设置页：作为标签打开（`⌘,` 或侧栏底部齿轮），承载主题、面板上限、隐藏文件、新目录页默认视图与排序、启动收起侧栏、冲突默认策略、数据位置与版本、重置、快捷键说明；每个工作区至多一个。
- 文件操作（复制、移动、重命名、新建、删除到废纸篓）可取消、有进度、冲突可决策。
- 目录变化实时反映；macOS 观感（毛玻璃、系统强调色、暗色模式）。

**非目标（v1）**

- 不做 Arc 的自动归档、标签推荐、工作区智能排序。
- 不做超过上限的分栏、不做多窗口、工作区级 profile、云同步。
- 不做分割线拖拽调整比例（M4）、不做全盘内容索引（v2 接 Spotlight）。

**MVP 切片**：M0 骨架 + M1 浏览 + M2 文件操作。M3（目录搜索、信息面板、Quick Look、Finder 标签、包内容）与 M4（拖拽比例、图标缩略图、多窗口）按 §17 保留为后续里程碑，代码里没有占位实现。

## 3. 产品结构

```
工作区（Workspace）
├── pages[]     页面：kind=dir 的目录页（pinned + 目录 + 历史 + 排序 + 视图）或 kind=settings 的设置页
├── layout      面板树：pane(页面) | split(方向, 比例, 左/上, 右/下)
├── focused     当前接收键盘与侧栏操作的面板（page id）
├── prevFocus   上一个焦点面板（F5/F6 的默认目标）
└── color       工作区配色
```

**概念映射**

| Arc / 终端 | QExp |
| --- | --- |
| 网页标签 | 页面：目录页（一个打开着的目录）或设置页 |
| 设置 / 偏好设置 | 设置页（`kind=settings`，侧栏里的一个标签） |
| Space | 工作区 |
| Pinned tabs | 固定标签（固定区，`pinned=true`） |
| 未固定的标签 | 临时标签（临时区） |
| `⌘D` / `⌘⇧D` 分屏 | 右侧 / 下方分栏（复制当前页） |
| Split View 的一块 | 面板 |

**左侧栏结构（自上而下）**

```
┌ 左侧栏 ──────────────────┐
│ 导航区                    │
│   ● ● ●  QExp       «     │  系统交通灯 + 应用名 + 收起侧栏
│   ● Aurora          ⌄     │  工作区（色点；点开切换/重命名/配色）
│   ⌕ 前往路径…       ⌘K    │
│                           │
│ 固定区 2              +   │  固定标签：📌，没有 ×
│   📌 桌面                  │
│   📌 Aurora               │
│   位置                     │  系统卷
│   💽 Macintosh HD         │
│   💽 备份盘                │
│                           │
│ 临时区 2              +   │  临时标签：×，可关闭
│     Pictures          ×   │
│   ⚙ 设置              ×   │  设置页（齿轮图标）
│                           │
│ ● ● ● +           ⚙      │  工作区切换点 + 新建 + 设置
└───────────────────────────┘
```

**右侧结构**：工具区（面板上方）→ 面板（1 到上限个）→ 状态区（窗口底部 22px）。

**术语**

- **页面**：侧栏里的一条标签，是布局树唯一能引用的东西；分目录页与设置页两种。
- **目录页**：一个打开着的目录，带路径、前进后退历史、排序与视图模式。
- **设置页**：全局设置的视图，没有路径与历史，不参与文件操作；图标是齿轮，名称固定「设置」。
- **面板**：右侧的内容区，1 到上限个，地位完全对等，没有「主面板」。
- **工具区**：每个面板上方的一条，承载返回/前进/面包屑/过滤/视图/右切/下切/排序/更多；设置页的位置换成极简头部。
- **状态区**：窗口底部约 22px，只读展示焦点面板路径、项数与选中数、进行中的操作、工作区、面板数、可用容量。

**规则**

- 所有面板地位相同：任意一个面板都能点中、切分、关闭，切分以焦点面板为基准。
- **默认单面板**。`⌘D` 右切、`⌘⇧D` 下切，都**复制当前页**：同路径、同历史位置、同样的视图与排序，但副本是**临时标签**（关面板时一起消失，侧栏不会每切一次就多一条固定标签）。原页与其它页完全不动；新面板接走焦点。面板数达到上限后拒绝并提示。
- **固定标签**（`pinned=true`）在固定区：带 📌、没有 ×；`⌘W` 只关面板，标签保留；要它消失只能「取消固定」，取消后落到临时区。
- **临时标签**在临时区：带 ×；`⌘W` 关面板时连标签一起关闭（面板是它的唯一入口）。
- **拖动合并**：把标签拖到另一个标签上，会在目标标签所在面板旁边切出新面板；只改布局树，不改页面内容。
- 点击侧栏里已显示的标签 = 把焦点切过去；点击未显示的标签 = 替换焦点面板里的页面。
- 复制/移动需要两个面板；单面板时 `F5`/`F6` 提示先分栏，目标面板 = `prevFocus`，右键菜单直接写明目标目录名。
- **设置页**：`⌘,` 或侧栏底部齿轮打开，默认作为临时标签替换焦点面板；每个工作区至多一个，再点只聚焦。`⌘D`/`⌘⇧D` 拒绝复制它，要并排用标签右键「放到右侧分栏」。焦点在设置页时目录类操作与快捷键全部失效，状态区显示 `⚙ 设置` 而不是路径与容量。
- 「单栏」只在面板工具区的「更多」菜单里（设置页的面板菜单同样有）。

## 4. 技术决策

| 决策点 | 结论 | 理由 |
| --- | --- | --- |
| 桌面框架 | Tauri 2（Rust 主进程 + WKWebView），`macosPrivateApi` 打开透明窗口与窗口效果 | 要 macOS 原生质感（毛玻璃、系统控件）又要 Rust 的逻辑。egui/iced 复刻系统材质的成本高于收益；纯 AppKit（objc2）迭代太慢。 |
| 窗口观感 | `titleBarStyle: Overlay` + `hiddenTitle` + `transparent` + `windowEffects: sidebar`；侧栏在导航区顶部留 74px 灯位给系统交通灯，正文不透明 | Overlay 让 webview 铺满整窗，交通灯落在导航区内部（与原型一致）；侧栏下面是 `NSVisualEffectView`，滚动正文仍是普通绘制，避免整套界面跟着背景噪点抖动。 |
| 前端 | Vite + TypeScript，无框架，手写渲染 + 固定行高虚拟滚动（列表视图） | 界面是侧栏 + 1–4 个列表 + 对话框；列表行高固定 28px，只渲染可见窗口内的几十行，比框架 diff 更可控。 |
| 导航模型 | 侧边栏承载全部导航；右侧固定为「工具区 → 面板 → 状态区」 | Arc 的直接映射；面板不重复放标签栏，标签只在侧栏。 |
| 分栏模型 | 二叉树布局，节点是「面板」或「横向/纵向切分」，叶子数默认上限 4（设置可改 2/4/6/8） | 与终端一致：右切、下切可以继续嵌套，才能表达「主目录 + 右侧对照 + 下方目标」这类真实搬文件布局。 |
| 页面模型 | 页面拥有全部浏览状态与 `pinned` 标记，布局树只引用页面 id | 分栏/合并只是改树；固定是标签属性，和「书签表」不是一个概念。 |
| 设置页形态 | `Page` 加 `kind: 'dir' \| 'settings'`，设置页复用侧栏、布局树、焦点、`⌘W`、持久化 | 与「设置也是独立标签」一致；另立概念会让布局树叶子出现两种类型（ADR-0001）。代价是遍历页面的代码要按 kind 分岔。 |
| 主题 | 默认跟随系统（`prefers-color-scheme`），显式选择时用 `html[data-theme]` 覆盖同一套 CSS 变量 | 不引入第二套配色、切换只改一个属性；媒体查询兜底保证首帧就是系统外观。 |
| 设置项归属 | 全部全局一份，存在 `state.json` 顶层；工作区只保留自己的名称与配色 | 没有任何需求指向「按工作区配置」；少一层存储与界面标注。 |
| 状态归属 | 前端状态，Rust 不感知 | 切工作区、分栏、切页都是内存操作，没有系统调用。 |
| 持久化 | `~/Library/Application Support/QExp/state.json`，整份原子写（临时文件 + rename） | 一份 JSON 存全部工作区（页面与 pinned、布局树）与全局设置（主题、面板上限、隐藏文件、默认视图与排序、启动收起侧栏、冲突策略）；读回时逐字段校验，坏一处只降级那一处。 |
| 目录读取 | `std::fs::read_dir` + `symlink_metadata`，每 256 条一批推送 | 单目录不需并行扫描；分批让大目录第一批尽快上屏。 |
| 排序/过滤 | 前端 | 排序要全量条目，前端已有；Rust 不维护视图状态。 |
| 监听 | `fsevents` crate（FSEvents 原生绑定），200ms 去抖 + `IgnoreSelf` | 省 CPU，能拿到精确的受影响目录；本进程自己的操作由 `op:done` 触发刷新，不重复刷。 |
| 文件操作 | 独立线程执行 + 手写分块复制，同卷 `clonefile` 零拷贝，操作全局串行 | `std::fs::copy` 无进度回调；`clonefile` 同卷瞬间完成且保留 xattr/时间戳。串行是为了不让两个操作同时写同一个目标目录（冲突弹窗期间后续操作在队列里等着）。 |
| 删除 | `NSFileManager.trashItemAtURL` | 系统负责跨卷废纸篓、同名处理、`.DS_Store`。 |
| 打开/定位 | `NSWorkspace.openURL` / `selectFile:inFileViewerRootedAtPath:` | 不经 shell，交给系统默认应用。 |
| 搜索 v1 | 目录内按名字过滤（前端，已实现）；向下 BFS 检索排 M3 | 面板上的搜索框先解决「这个目录里找东西」；跨目录检索需要取消与截断语义，单独做。 |
| 预览 v1 | Quick Look 排 M3 | `QLPreviewPanel` 要挂 NSWindow 响应链，需单独验证。 |
| 图标 | 前端按类型内置 SVG；系统缩略图排 M4 | 每个文件调 `NSWorkspace.icon(forFile:)` 成本高且缓存难管。 |
| 分发 | 非沙盒 + Developer ID 签名 + 公证（M4 之前只本地构建） | 沙盒拿不到 `~/Library`、外接卷；文件管理器必须全盘可读写。 |
| 窗口 | v1 单窗口 | 工作区 + 分栏已覆盖多窗口的主要用途。 |
| 构建配置 | `[profile.dev] incremental = false`、`debug = "line-tables-only"`，依赖 `debug = false` | Tauri 依赖图有 444 个 crate，dev 默认给每个依赖带全量 DWARF：一套 debug 产物 1.7G。关增量后 `rcgu.o` 从 0.36G 降到 0.05G、整套 1.3G，只改本 crate 的重建时间不变（增量本来就只作用于本 crate）。代价是调试只剩行号级信息，需要看变量时临时 `CARGO_PROFILE_DEV_DEBUG=2`。 |

## 5. 总体架构

```
┌────────────────────────────── WKWebView（前端） ──────────────────────────────┐
│ 左侧栏                              │ 右侧                                    │
│  导航区 / 固定区 / 临时区           │  工具区 + 面板（1 到上限） + 状态区      │
│                                                                                │
│  前端状态仓库：workspaces[] → pages[]（kind=dir|settings）+ 布局树与全局设置    │
│  运行期视图：每个目录页一份 entries / 选中 / 过滤词 / 滚动位置（不持久化）     │
└────────────────────────────────────┬───────────────────────────────────────────┘
                        IPC：命令（请求/响应）+ 事件（流式）
┌────────────────────────────────────┴───────────────────────────────────────────┐
│ Rust 主进程                                                                    │
│  app/  commands.rs（命令薄壳）· events.rs（事件载荷）· state.rs（操作表/监听/锁）│
│  core/ browse.rs（列目录）· ops.rs（复制/移动/重命名/新建/废纸篓 + 进度/冲突）  │
│        watch.rs（FSEvents）· pathutil.rs（NFC/父子/命名规则）· error.rs         │
│  platform/ trash.rs · reveal.rs · volumes.rs（objc2）                          │
└────────────────────────────────────┬───────────────────────────────────────────┘
                      macOS：文件系统 / FSEvents / LaunchServices / TCC
```

**职责边界**：前端持有全部视图状态（工作区、页面、布局树、焦点、选中、排序），Rust 只接受绝对路径、返回条目、执行操作。页面与分栏的增删改不产生任何 IPC。

## 6. 代码结构

单 crate + 前端独立构建：

```
QExp/
├── Cargo.toml / build.rs / tauri.conf.json / tsconfig.json / vite.config.ts
├── capabilities/default.json   # Tauri 2 权限：core:default（事件监听等）
├── icons/                      # 应用图标（tauri icon 生成）
├── src/
│   ├── main.rs                 # 启动、菜单、命令注册
│   ├── app/{commands,events,state}.rs
│   ├── core/{browse,ops,watch,pathutil,error}.rs
│   └── platform/{trash,reveal,volumes}.rs
├── ui/
│   ├── index.html
│   └── src/
│       ├── types.ts             # 前后端共享的数据形状
│       ├── ipc.ts               # 命令/事件封装
│       ├── state.ts             # 仓库：工作区/页面/视图缓存、持久化、列目录数据流
│       ├── layout.ts            # 纯函数：切分、删除、替换、校验（单测目标）
│       ├── workspace.ts         # 纯函数：页面/标签/工作区迁移（单测目标）
│       ├── settings.ts          # 设置页：分组行、控件与副作用（主题/上限/重置）
│       ├── sidebar.ts           # 导航区、固定区、临时区、位置、状态区
│       ├── panes.ts             # 布局树渲染、工具区、虚拟滚动入口
│       ├── list.ts              # 排序、过滤、行/瓦片 HTML
│       ├── menus.ts / dialogs.ts
│       ├── icons.ts / format.ts
│       ├── style.css
│       └── main.ts              # 动作编排、事件绑定、快捷键
├── ui/test/{layout,workspace,settings}.test.ts
├── GLOSSARY.md                  # 领域术语（页面/目录页/设置页/区域）
├── docs/architecture.md
├── docs/adr/0001-settings-page-as-a-page-kind.md
└── docs/prototype/{qexp-ui-prototype,qexp-settings-page-prototype}.html
```

依赖：`tauri 2`（`macos-private-api`）、`serde`/`serde_json`、`fsevents 0.1`、`objc2 0.6` + `objc2-foundation 0.3` + `objc2-app-kit 0.3`、`libc`、`unicode-normalization`、`thiserror`、`tokio`（runtime）；前端 devDependency 只有 `vite`、`typescript`、`vitest`、`@tauri-apps/api`、`@tauri-apps/cli`。

## 7. 数据模型

### 7.1 Rust

```rust
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,          // 原始名字（NFD 原样）
    pub path: String,          // 绝对路径
    pub kind: EntryKind,       // dir | file | symlink
    pub size: u64,             // 目录与符号链接为 0
    pub mtime_ms: i64,
    pub ext: Option<String>,   // 小写无点；点开头的文件为 None
    pub is_hidden: bool,       // 点开头或 st_flags & UF_HIDDEN
    pub is_bundle: bool,       // .app/.bundle/.framework 等，按单条目展示
    pub symlink_target: Option<String>,
    pub target_is_dir: bool,   // 符号链接指向目录时，双击按「进入目录」处理
    pub readonly: bool,
}

pub enum EntryKind { Dir, File, Symlink }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsError { pub code: ErrorCode, pub message: String, pub path: Option<String> }

pub enum ErrorCode {
    NotFound, PermissionDenied, NotADirectory, DiskFull,
    Busy, InvalidPath, Cancelled, Io,
}
```

### 7.2 前端（TypeScript）

```ts
type Workspace = {
  id: string;
  name: string;
  color: SpaceColor;     // blue | purple | orange | green | pink
  pages: Page[];         // 固定与临时共用一个数组，靠 pinned 分类
  layout: LayoutNode;
  focused: string;       // page id
  prevFocus: string;     // 上一个焦点页，F5/F6 的默认目标
};

type LayoutNode =
  | { type: 'pane'; page: string }
  | { type: 'split'; dir: 'row' | 'col'; ratio: number; a: LayoutNode; b: LayoutNode };

type Page = {
  id: string;
  kind: 'dir' | 'settings';  // settings 没有路径与历史，path 为空串
  path: string;
  pinned: boolean;      // true → 固定区；false → 临时区
  hist: string[];  idx: number;
  mode: 'list' | 'icons';
  sort: { key: 'name' | 'mtime' | 'size' | 'kind'; dir: 1 | -1 };
};

// 运行期视图状态，不持久化、不进 Workspace
type PageView = {
  entries: Entry[]; filtered: Entry[];
  loading: boolean; loaded: boolean; error?: FsError; total: number;
  sel: Set<string>; anchor?: string; query: string; scroll: number;
  pendingReq: number;
};
```

不变量（`layout.ts` / `workspace.ts` 保证，vitest 覆盖）：

- 布局树叶子（面板）数量恒为 1 到上限；`focused` 与 `prevFocus` 必须是某个叶子的页面，且 `focused` 所在叶子一定在树里。
- 一个页面最多出现在一个面板里；分栏是**复制页面**，不是把同一页面放两处。
- 固定标签（`pinned=true`）只能通过「取消固定」离开固定区；关面板不删它。
- 临时标签（`pinned=false`）随面板关闭而删除，也可以直接用 × 关闭。
- 固定区末端的「位置」（系统卷）不是页面，不参与标签状态。
- 页面只属于所在工作区；工作区复制后两棵树、两组页面互不共享。
- 设置页每个工作区至多一个：它不监听目录、不做 `F5`/`F6` 的复制目标、不能被 `⌘D`/`⌘⇧D` 复制；关面板与关标签按临时标签的规则处理。

### 7.3 `state.json`

```json
{
  "version": 1,
  "activeWorkspaceId": "ws_1",
  "maxPanes": 4,
  "showHidden": false,
  "theme": "system",
  "defaultMode": "list",
  "defaultSort": "name",
  "railStart": false,
  "conflict": "ask",
  "workspaces": [
    {
      "id": "ws_1",
      "name": "Aurora",
      "color": "blue",
      "focused": "p_3",
      "prevFocus": "p_1",
      "layout": {
        "type": "split", "dir": "row", "ratio": 0.5,
        "a": { "type": "pane", "page": "p_1" },
        "b": {
          "type": "split", "dir": "col", "ratio": 0.5,
          "a": { "type": "pane", "page": "p_2" },
          "b": { "type": "pane", "page": "p_3" }
        }
      },
      "pages": [
        { "id": "p_1", "kind": "dir", "path": "~/Desktop", "pinned": true, "hist": ["~/Desktop"],
          "idx": 0, "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_2", "kind": "dir", "path": "~/Projects/Aurora", "pinned": true, "hist": ["~/Projects/Aurora"],
          "idx": 0, "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_3", "kind": "dir", "path": "~/Downloads", "pinned": false, "hist": ["~/Downloads"],
          "idx": 0, "mode": "icons", "sort": { "key": "mtime", "dir": -1 } },
        { "id": "p_4", "kind": "settings", "pinned": false }
      ]
    }
  ]
}
```

路径以 `~` 前缀存储，启动时展开；设置页只存 `id` / `kind` / `pinned`。选中的条目、过滤词、滚动位置、窗口尺寸都不持久化。

## 8. IPC 契约

| 命令 | 入参 | 返回 | 说明 |
| --- | --- | --- | --- |
| `home_dir` | `{}` | `String` | 展开 `~` 与展示家目录用 |
| `volumes` | `{}` | `VolumeInfo[]` | 启动卷 + `/Volumes` 下的卷，按设备号去重，带可用容量 |
| `is_dir` | `{ path }` | `bool` | 前往输入框的即时校验 |
| `list_dir` | `{ path, showHidden, requestId }` | `{}` | 结果走 `dir:chunk` / `dir:end` |
| `cancel` | `{ requestId }` | `{}` | 丢弃后续批次 |
| `watch` / `unwatch` | `{ path }` | `{}` | 幂等，按路径去重 |
| `fs_op` | `{ op: OpRequest }` | `{ opId }` | 异步，结果走 `op:*` |
| `op_cancel` | `{ opId }` | `{}` | 块边界停止，同时唤醒冲突等待 |
| `op_resolve` | `{ opId, decision, applyToAll }` | `bool` | skip / replace / rename |
| `open_path` / `reveal_in_finder` | `{ path }` | `{}` | NSWorkspace |
| `save_state` / `load_state` | `{ state }` / `{}` | `{}` / `Value \| null` | 整份写回 / 读回；损坏时备份为 `state.json.bak` |
| `app_info` | `{}` | `{ version, statePath }` | 设置页的「数据与关于」 |
| `reset_state` | `{}` | `{}` | 删除 `state.json` 与 `.bak`；前端随后停止写回，重启生效 |

```rust
pub enum OpRequest {
    Copy   { sources: Vec<String>, dest_dir: String, policy: ConflictPolicy },
    Move   { sources: Vec<String>, dest_dir: String, policy: ConflictPolicy },
    Rename { path: String, new_name: String },
    Mkdir  { dir: String, name: String },
    Trash  { paths: Vec<String> },
}
```

事件：`dir:chunk`、`dir:end`、`fs:changed`、`op:progress`、`op:conflict`、`op:done`，载荷均带 `requestId` / `opId`。

**没有任何命令与工作区、页面、布局树、选中项相关**：这些状态永远只活在前端。

Tauri 2 的权限由 `capabilities/default.json` 给出（`core:default`，事件监听需要它）；自定义命令不受 capability 限制。

## 9. 关键流程

### 9.1 列目录

1. 目录页导航 → 新 `requestId` → 清空该页列表并显示加载态，旧请求标记过期。
2. Rust `read_dir`，每 256 条组装 `Entry` 发一批；隐藏过滤（点开头 / `UF_HIDDEN`）在 Rust 做；取消标志每批检查一次。
3. 前端只接收当前 `pendingReq` 的批次，按当前排序重排并重画可见窗口；`dir:end` 后更新计数与状态栏。

### 9.2 监听与刷新

- 监听集合 = 布局树里所有叶子的目录（1 到上限个）。切页、分栏、关面板、切工作区时差量 `unwatch` / `watch`。
- 订阅集合变化时重建一条 FSEvents 流（200ms 去抖，`IgnoreSelf`）；回调把事件路径映射为受影响目录，发 `fs:changed`。
- 前端只刷新路径匹配且正在显示的页面，保留选中（按文件名保留存在项）与滚动位置；同一目录 120ms 内合并刷新。

### 9.3 复制 / 移动

1. 需要两个面板：单面板时提示先分栏。目标面板 = `prevFocus`（上一次焦点的面板），右键菜单标题里直接写目标目录名。
2. 前端拒绝「源 = 目标」与「目标是源的子目录」；Rust 入口再校验一次（绝对路径、源存在、目标不落在源子树内）。
3. 预扫描总量（`op:progress.phase = scan`）。同名时按 `policy` 决定：`ask` 发 `op:conflict` 挂起该 op 等 `op_resolve`；`replace` 覆盖；`skip` 跳过。
4. 目录与目录同名时**递归合并**，冲突留到具体文件再问。
5. 单文件同卷走 `clonefile`，失败后小文件用 `fs::copy`（内部即 `copyfile`，元数据完整），大文件 1MiB 分块并每 100ms 或每 8MiB 报进度，结束时补权限、时间戳与扩展属性（Finder 标签）。
6. 移动 = 同卷 `rename`；跨卷（`EXDEV`）走复制 + 删除源。
7. `op:done` 后刷新源/目标目录并选中新条目；取消不回滚已写入部分。所有文件操作在 Rust 侧串行执行（全局一把锁），保证不会有两个操作同时写同一个目标目录。

### 9.4 重命名

校验非空、不含 `/`、不含 `:`、≤255 字节；同名目标已存在时报错。只改大小写（NFC + 小写折叠后相同）时走「临时名 → 目标名」两步，适配大小写不敏感卷。

### 9.5 废纸篓

`NSFileManager.trashItemAtURL`，成功后刷新列表；失败按 NSError 映射 `NotFound` / `PermissionDenied` / `Io`。不提供撤销（系统废纸篓可恢复）。

### 9.6 分栏、关面板与标签

- **右侧分栏（`⌘D`）**：复制焦点页（同路径、同历史、同视图与排序）为临时标签，焦点叶子替换成 `split(dir=row)`，`focused = 副本`。原页与其它页完全不动。
- **下方分栏（`⌘⇧D`）**：同上，`dir=col`。可以继续嵌套，直到面板数上限。
- **关面板（`⌘W` / 工具区菜单「关闭面板」）**：删掉焦点叶子，兄弟子树顶上；只剩一个面板时不允许。
  - 页面是**固定**的：页面留在 `pages`，固定区不变。
  - 页面是**临时**的：页面一并从 `pages` 删除，临时区少一条。
- **关标签**：只有临时标签有 ×（或右键「关闭标签」）。固定标签没有 ×，右键只有「取消固定」「放到右侧分栏」「在 Finder 中显示」。
- **固定 / 取消固定**：`pinned=true` 时移到固定区（此后 `⌘W` 只关面板）；`pinned=false` 时落到临时区，从此可用 × 关闭。固定区「+」= 把当前页置为固定；目录行右键「固定到侧边栏」= 有该目录的页就标记，没有就新建一条未显示的固定标签。
- **拖动合并**：把标签 `X` 拖到标签 `Y` 上 → 若 `Y` 没显示先在焦点面板打开 `Y`；若 `X` 正在显示先摘掉它的面板（页面保留）；然后在 `Y` 所在面板向右切一个面板放 `X`。
- **回单面板**：`layout = pane(focused)`，其它页面留在 `pages`。
- **切页**：点击已显示的标签 = 聚焦；点击未显示的标签 = 替换焦点面板里的页面。
- **复制目标**：`prevFocus` 每次焦点变化时更新；`F5`/`F6` 与右键菜单都用它。
- **切工作区**：整套 `pages`（含 pinned）/ `layout` / `focused` / `prevFocus` 随工作区切换；只重建当前工作区的监听集合。
- **状态区**：焦点、路径、选中、工作区、面板数、进行中的操作变化时重绘，只读。
- 以上都是纯内存状态迁移，`layout.ts` / `workspace.ts` 里实现为纯函数，`vitest` 覆盖不变量。

### 9.7 设置页

- **打开**：`⌘,` 或侧栏底部齿轮。工作区里没有设置页就新建一条临时标签、替换焦点面板（原目录页留在侧栏）；已有但没显示同样替换焦点面板；已显示则只聚焦。每工作区至多一个。
- **关闭**：标签 `×`、设置面板头部 `×`、`⌘W`。多面板时关面板并删掉这条临时页面；单面板时关标签、焦点回落到相邻目录页（与临时目录页同规则）。固定下来的设置标签只关面板。
- **分栏**：`⌘D`/`⌘⇧D` 对设置页拒绝并提示；要并排走标签右键「放到右侧分栏」，此时设置页不复制，只是换个面板。
- **守卫**：焦点在设置页时，`⌘[`/`⌘]`/`⌘↑`/`⌘⌫`/`⌘⇧N`/`F2`/`↵`/`↑`/`↓`/`/` 静默失效；`⌘K` 提交时提示「设置页没有目录」，`F5`/`F6` 提示没有文件可搬，`⌘T` 提示没有当前目录。状态区换成 `⚙ 设置` + 工作区 + 面板数，不显示路径、项数与容量。
- **落库**：改动立即生效并写入 `state.json`（400ms 合并）。面板上限变化后对所有工作区重新校验布局树；主题只切 `html[data-theme]`；隐藏文件开关重列所有目录面板；默认视图与排序只影响之后新建的目录页。
- **重置**：确认浮层 → Rust 删 `state.json` 与 `state.json.bak` → 前端冻结保存（清掉已排队的写回）→ 提示重启生效。

### 9.8 启动恢复

读 `state.json` → 逐段校验：版本必须是 1；工作区、页面、布局树任何一段不合法就只降级那一段（未知页面、重复页面、超出上限的叶子被丢弃，单叶子切分折叠）；`focused` / `prevFocus` 不在树里时退回第一个叶子。页面缺 `kind` 时按目录页读入，设置页的 `path`/`hist` 由 `kind` 补齐。全局设置逐项校验，非法值各回默认：主题 `system`、视图 `list`、排序 `name`、启动不收起侧栏、冲突「每次询问」。启动后按 `theme` 写 `html[data-theme]`、按 `railStart` 定侧栏初始宽度。整份不可用时回到「单工作区 + 家目录固定 + 桌面临时」。版本不识别或 JSON 损坏时把原文件备份为 `state.json.bak` 再写默认状态。

## 10. 交互与快捷键

| 区域 | 交互 |
| --- | --- |
| 导航区 · 工作区 | 点开菜单：重命名、复制工作区、新建工作区、配色、删除；双击直接改名 |
| 导航区 · 前往 | `⌘K` 聚焦；支持 `~`、绝对路径、相对当前目录；`↵` 在焦点面板打开并归还焦点，`Esc` 清空 |
| 固定区 | 标签带 📌、无 ×；点击聚焦/替换焦点面板；右键「放到右侧分栏 / 取消固定 / 在 Finder 中显示」；`+` 把当前页固定；末端的「位置」是系统卷，点击在焦点面板打开 |
| 临时区 | 标签带 ×；点击聚焦/替换；右键「放到右侧分栏 / 固定到侧边栏 / 关闭标签」；`+` 新建目录页；设置页也在这一区（齿轮图标，名称固定「设置」） |
| 设置页 | 极简头部（齿轮 + 设置 + 关闭）下面是分组设置行：外观（主题）、布局（面板上限）、浏览（隐藏文件、默认视图、默认排序、启动收起侧栏）、文件操作（冲突处理）、数据与关于（数据位置、版本、重置）、帮助（快捷键与说明）；面板宽小于 440px 时说明文字收起、控件换行 |
| 侧栏底部 | 工作区切换点 + 新建工作区 + 齿轮（打开设置页 `⌘,`） |
| 工具区 | 每个面板自己的：返回/前进/面包屑/过滤/切换视图/右侧分栏/下方分栏/排序/更多；窄面板自动隐藏过滤框 |
| 状态区 | 只读：焦点面板路径、项数与选中数、操作进度（带取消）、工作区、面板数、可用容量 |
| 收起侧栏 | `⌘\` 在 246px 与 92px 之间切换；92px 是能兜住系统交通灯的最小宽度 |

快捷键：`⌘,` 打开设置页、`⌘1`–`⌘9` 切工作区、`⌘D` 右侧分栏、`⌘⇧D` 下方分栏、`⌘W` 关面板、`⌘T` 新建目录页、`⌘[`/`⌘]` 后退/前进、`⌘↑` 上级、`⌘K` 前往、`⌘\` 收起侧栏、`⌘⇧N` 新建文件夹、`F2` 重命名、`F5`/`F6` 复制/移动到 `prevFocus` 面板、`⌘⌫` 废纸篓、`⌘⇧.` 显示隐藏、`/` 聚焦该面板过滤框、`↑`/`↓` 移动选中、`↵` 打开、`Esc` 取消选择/关浮层。

右键菜单：行上（打开、在新目录页中打开、在右侧分栏中打开、复制/移动到「目标目录」、重命名、固定到侧边栏、在 Finder 中显示、移到废纸篓）、面板空处（新建目录页、新建文件夹、右侧/下方分栏、关闭面板、单栏、固定当前目录、显示隐藏文件、在 Finder 中显示）、设置面板空处（单栏、关闭面板、快捷键与说明）、标签上（在当前面板打开、放到右侧分栏、固定/取消固定、关闭标签；目录页另有在 Finder 中显示）。

## 11. macOS 平台细节

| 问题 | 处理 |
| --- | --- |
| 大小写不敏感、HFS+ 返回 NFD | 路径比较先 NFC 归一化再小写折叠；展示用原始名字；Rust 侧重命名判定同一规则。 |
| 隐藏文件 | 点开头或 `st_flags & UF_HIDDEN`；`⌘⇧.` 切换后重新列目录。 |
| 包（.app 等） | 按单条目展示（`isBundle`），双击交给系统打开。 |
| 符号链接 | `symlink_metadata` 取本身信息，列表带链接图标与目标提示；指向目录时双击进入。 |
| 只读条目 | 条目带 `readonly`，提示里标注；重命名/删除仍由系统错误兜底。 |
| TCC 权限 | 被拒时映射 `EPERM`/`EACCES` 为 `PermissionDenied`，状态栏提示具体路径。 |
| 卷 | `/Volumes` 目录枚举 + `statfs` 容量，按设备号去重（启动卷也在 `/Volumes` 下出现一次）。 |
| 主题 | 默认只靠 `prefers-color-scheme`；用户显式选亮/暗时写 `html[data-theme]` 覆盖同一套 CSS 变量，系统外观变化监听会跟随刷新（选「跟随系统」时）。 |
| 扩展属性（Finder 标签） | 分块复制后 `listxattr`/`getxattr`/`setxattr` 尽力复制；`clonefile` 与 `fs::copy` 路径自带。 |
| 非 UTF-8 文件名 | macOS 保证有效 UTF-8；解码失败跳过该条。 |
| iCloud 占位文件、Finder 标签展示、系统缩略图 | M3/M4，未实现。 |

## 12. 并发、取消与一致性

- 文件操作在独立线程执行，全局串行；每个 op 有取消标志，块边界与每个条目之间检查。
- 冲突等待用 100ms 超时轮询，既能被 `op_resolve` 唤醒，也能被 `op_cancel` 立即打断。
- 目录监听与操作完成都会触发刷新：同一页面 120ms 内合并一次；本进程自己的写入由 `IgnoreSelf` 屏蔽，避免刚打出的内联重命名被重绘冲掉。
- 前端请求带单调递增 `requestId`，晚到批次丢弃；页面导航/替换时该页旧请求全部作废。
- 布局树是不可变结构：切分/删除/替换都返回新节点，避免两个面板读到半更新状态。
- `fs_op` 的回包可能晚于 `op:done`：前端把早到的 `done` 暂存，拿到 `opId → 元信息` 后再收尾（刷新、选中、内联重命名）。

## 13. 安全边界

- 命令入口统一校验：绝对路径、不含 NUL、源存在；目标不得位于源子树内。
- 不跟随符号链接写入（目标是链接时替换链接本身）。
- `open_path` / `reveal_in_finder` 只接受已存在路径，不经 shell。
- 非沙盒，因此 WebView 只加载本地打包资源（`frontendDist`），`security.csp` 保持关闭但无外部导航。

## 14. 性能预算

| 场景 | 目标 | 现状 |
| --- | --- | --- |
| 1 万条目目录首屏（首批 256 条） | < 150 ms | 流式分批 + 虚拟滚动 |
| 列表滚动 | 60 fps（固定行高 28px） | 只重画可见窗口，滚动用 rAF 合并 |
| 4 面板布局整体渲染 | < 30 ms | 结构变化才重建 DOM |
| 侧边栏 50 个目录页 | 滚动不掉帧 | 侧栏条目量级小，未做虚拟滚动 |
| 目录外部变化 → 可见列表更新 | < 300 ms | FSEvents 200ms 去抖 + 120ms 合并 |
| 切换工作区 | < 50 ms | 纯内存迁移 |
| 复制 1 GB 单文件 | UI 不卡；进度 100 ms 粒度 | 分块复制 + 进度事件 |
| 冷启动到可交互 | < 800 ms | 读取 state 后立即渲染，列表异步填充 |

图标视图当前一次性渲染全部条目（不做虚拟滚动），超大目录切到图标视图会变慢；列表视图不受影响。

## 15. 打包与分发

`tauri build` 出 `.app` / `.dmg`；`bundle.macOS.minimumSystemVersion = 12.0`；release 用默认 profile（无调试信息），`.app` 约 11MB、dmg 约 2.9MB；`Info.plist` 需补 `NSDesktopFolderUsageDescription`、`NSDocumentsFolderUsageDescription`、`NSDownloadsFolderUsageDescription`、`NSRemovableVolumesUsageDescription`（TCC 提示文案）。Developer ID 签名 + `notarytool` 公证、universal binary、自动更新都不在 MVP 内。

## 16. 测试策略

- Rust 单测（20 个）：`pathutil`（NFC/大小写比较、父子判断、命名校验、冲突命名）、`browse`（隐藏过滤、包与扩展名、错误码映射）、`ops`（目录树复制、移动、跳过/覆盖策略、进子树拒绝、重命名与大小写重命名、mkdir、取消）、`volumes`（启动卷与设备号去重）、`watch`（受影响目录映射）。
- 前端纯函数（36 个）：布局树切分/删除/替换/校验/上限；工作区与标签不变量（叶子数、焦点回退、固定/临时标签迁移、拖动合并只改树、关闭面板与标签的页面归属、工作区复制互不共享）；设置页（单例、拒绝分栏、关标签回落到目录页、复制工作区保留 kind、默认视图与排序、设置页上 ⌘T 无目标）；设置页渲染输出与 `applySetting` 的副作用（含扩展名/版本行、不出现路径栏与列表）。
- 交互层手测清单：单面板 → 右切 → 下切 → 触上限、关固定标签的面板后标签仍在侧栏、临时标签随面板关闭、切页、切工作区后布局恢复、`F5`/`F6` 目标正确、冲突弹窗三选项、取消操作、外部改动刷新、亮/暗色、`⌘\` 收起侧栏；设置页用 `⌘,` 与齿轮打开后替换焦点面板、再点只聚焦、`⌘W` 在单面板下关标签回落到目录页、在设置页上按目录快捷键无反应、主题三档即时生效、面板上限改小后布局收敛、重置后重启回到默认。

## 17. 里程碑

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| M0 骨架 | Tauri 窗口 + 侧边栏 + 单面板 + IPC | 已完成 |
| M1 浏览 | 工作区（切换/新建/持久化）、固定区与临时区、右切/下切/关面板/可配置上限、排序、过滤、视图切换、监听、快捷键 | 已完成 |
| M2 操作 | 复制/移动/重命名/新建/废纸篓、进度、冲突、取消 | 已完成 |
| 设置页 | 页面 `kind=settings`：`⌘,`/齿轮打开、主题、面板上限、隐藏文件、默认视图与排序、启动收起侧栏、冲突策略、数据位置与版本、重置、快捷键说明 | 已完成（0.1.2） |
| M3 检索与预览 | 目录向下 BFS 搜索、信息面板、Quick Look、Finder 标签、包处理 | 未开始 |
| M4 打磨 | 分割线拖拽调比例、拖放（含拖出）、图标缩略图、多窗口、签名公证、性能 | 未开始 |

## 18. 风险与未决

- **窄面板信息密度**：多面板时单个面板只有约 1/2 宽度的一半，路径栏会挤。对策：过滤框按容器宽度隐藏（`@container`），面包屑靠 max-width 截断；4 面板下的可读性仍要实测。
- **`⌘D`/`⌘⇧D` 与系统快捷键冲突**：macOS 全局没有冲突，但其它应用的肌肉记忆可能误导；工具区按钮一直可见，作为兜底入口。
- **F5/F6 的目标不直观**：多面板时「另一个面板」不唯一，用 `prevFocus` 并在右键菜单里写明目标目录名；观察是否需要「发送到 ▸ 选面板」。
- **键盘功能键**：部分用户把 F1–F12 设成媒体键，`F2`/`F5`/`F6` 会被系统吃掉；右键菜单提供同样的入口。
- **布局树持久化**：树结构写进 `state.json` 后，升级若改了节点字段需要迁移；启动校验失败时降级为单面板，不做复杂迁移。
- **图标视图**：一次性渲染全部条目，超大目录会慢；需要时再补虚拟滚动。
- **拖出到 Finder**：需 `NSView.beginDraggingSessionWithItems`，M4 单独验证，失败降级为「在 Finder 中显示」。
- **Quick Look 面板**：`QLPreviewPanel` 依赖响应链，需实测；兜底自渲染预览。
- **设置页占满单面板**：默认替换焦点面板，在单面板工作区里等于全屏；关闭后回落到相邻目录页。若实测别扭，再考虑「另开一个面板」的打开方式。
- **重置后的会话**：重置只删文件并冻结保存，本次会话里的改动不会落盘；提示文案已写「重启生效」，但不能阻止用户继续操作。
- **主题覆盖**：`html[data-theme]` 与 `prefers-color-scheme` 两套来源必须保持同一份变量清单，新增颜色变量时要三处齐改。

## 修订记录

- 2026-11-27：首版架构；同日改为 Arc 式工作区 + 侧边栏；再改为终端式方向分栏（右切 `⌘D` / 下切 `⌘⇧D`，布局树最多 4 个面板，侧栏无左右栏概念）。
- 2026-11-27：取消主面板概念（所有面板等同、以焦点面板切分）；面板上限改为可配置。
- 2026-11-27：关面板行为按标签类型区分 —— 固定标签只关面板保留标签，临时标签连标签一起关闭。
- 2026-11-27：对齐区域术语（导航区/固定区/临时区、工具区/面板/状态区），固定改为标签属性 `pinned`。
- 2026-11-27：M0–M2 落地：补 capabilities、去掉窗口尺寸持久化、分栏副本改为临时标签、文件操作全局串行、监听加 `IgnoreSelf`、IPC 与 state 结构按实现校准，M3/M4 标为未开始。
- 2026-11-28：标题栏改为 Overlay，交通灯落回导航区内；侧栏收起宽度改为 92px 以兜住灯位（0.1.1）。
- 2026-11-28：dev profile 关增量、只保留行号调试信息、依赖不带调试信息，一套 debug 产物从 1.7G 降到 1.3G。
- 2026-11-28：新增独立设置页（页面 `kind=dir|settings`），`⌘,`/齿轮打开，`⋯` 菜单移除、单栏移入面板更多菜单（0.1.2）。
