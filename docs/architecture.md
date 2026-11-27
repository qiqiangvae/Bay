# QExp 技术架构设计

> 形态：Arc 式工作区与侧边栏 + 终端式方向分栏。左侧栏分导航区、固定区、临时区；右侧是面板，面板上方是工具区，窗口底部是状态区。

## 1. 背景与定位

Finder 没有标签页与分栏的组合，跨目录搬运要反复开关窗口。Arc 给出的组织方式是：一个网页就是一个侧栏标签，空间（Space）打包整套上下文，主区域只呈现内容。终端（iTerm2 / VS Code）给出的操作方式是：`⌘D` 竖着切一刀、`⌘⇧D` 横着切一刀，分栏是一棵可以长出来的树。

QExp 把两者合起来：**目录页 = Arc 的网页标签**，摆在侧边栏；右侧是一棵面板树，默认只有一个面板，按需向右、向下切分。一个工作区 = 打开的目录页（固定的与临时的）+ 它们当前的布局树与配色。

交互原型：`docs/prototype/qexp-ui-docs/prototype.html`（数据全部虚构，只验证交互形态，不是产品代码）。

## 2. 目标与非目标

**目标**

- 目录页：任何打开的目录都是侧栏里的一个条目，带 `pinned` 标记，保留自己的历史、选中、排序、视图模式。
- 方向分栏：`⌘D` 右侧分栏、`⌘⇧D` 下方分栏，新面板复制当前目录并接走焦点；面板数上限默认 4，可在设置里改成 2/4/6/8。
- 侧边栏三区：导航区（应用名、工作区、前往输入）、固定区（固定标签 + 系统卷）、临时区（临时标签）。
- 右侧：每个面板一条工具区，窗口底部一条 22px 状态区。
- 工作区：`⌘1`–`⌘9` 或底部色点切换，各自保留页面集合与布局树。
- 文件操作（复制、移动、重命名、新建、删除到废纸篓）可取消、有进度、冲突可决策。
- 目录变化实时反映；macOS 观感（毛玻璃、系统强调色、暗色模式）。

**非目标（v1）**

- 不做 Arc 的自动归档、标签推荐、工作区智能排序。
- 不做超过上限的分栏（默认 4，可配置）、不做多窗口、工作区级 profile、云同步。
- 不做分割线拖拽调整比例（M4）、不做全盘内容索引（v2 接 Spotlight）。

## 3. 产品结构

```
工作区（Workspace）
├── pages[]     目录页：pinned + 目录 + 历史 + 选中 + 排序 + 视图模式
├── layout      面板树：pane(页面) | split(方向, 比例, 左/上, 右/下)
├── focused     当前接收键盘与侧栏操作的面板（page id）
├── prevFocus   上一个焦点面板（F5/F6 的默认目标）
└── color       工作区配色
```

**概念映射**

| Arc / 终端 | QExp |
| --- | --- |
| 网页标签 | 目录页（一个打开着的目录） |
| Space | 工作区 |
| Pinned tabs | 固定标签（固定区，`pinned=true`） |
| 未固定的标签 | 临时标签（临时区） |
| `⌘D` / `⌘⇧D` 分屏 | 右侧 / 下方分栏（复制当前页） |
| Split View 的一块 | 面板 |

**左侧栏结构（自上而下）**

```
┌ 左侧栏 ──────────────────┐
│ 导航区                    │
│   ● ● ●  QExp       «     │  交通灯 + 应用名 + 收起侧栏
│   ● Aurora          ⌄     │  工作区（色点；点开切换/重命名/配色）
│   ⌕ 前往路径…       ⌘K    │
│                           │
│ 固定区 2              +   │  固定标签：📌，没有 ×
│   📌 桌面                  │
│   📌 Aurora                │
│   位置                     │  系统卷
│   💽 Macintosh HD         │
│   💽 备份盘                │
│                           │
│ 临时区 1              +   │  临时标签：×，可关闭
│     Pictures          ×   │
│                           │
│ ● ● ● +           ⋯      │  工作区切换点 + 新建 + 设置
└───────────────────────────┘
```

**右侧结构**：工具区（面板上方）→ 面板（1 到上限个）→ 状态区（窗口底部 22px）。

**术语**

- **面板**：右侧的目录内容区，1 到上限个，地位完全对等，没有「主面板」。
- **工具区**：每个面板上方的一条，承载返回/前进/面包屑/搜索/视图/右切/下切/排序/更多。
- **状态区**：窗口底部约 22px，只读展示焦点面板路径、项数与选中数、工作区、面板数、可用容量。

**规则**

- 所有面板地位相同：任意一个面板都能点中、切分、关闭，切分以焦点面板为基准，切分永远基于当前焦点。
- **默认单面板**。`⌘D` 右切、`⌘⇧D` 下切，都**复制当前页**（`A` → `A1`/`A2`），原页与其它页完全不动；新面板接走焦点。面板数达到上限后拒绝并提示。
- **固定标签**（`pinned=true`）在固定区：带 📌、没有 ×；`⌘W` 只关面板，标签保留；要它消失只能「取消固定」，取消后落到临时区。
- **临时标签**在临时区：带 ×；`⌘W` 关面板时连标签一起关闭（面板是它的唯一入口）。
- **拖动合并**：把标签拖到另一个标签上，会在目标标签所在面板旁边切出新面板；只改布局树，不改页面内容。
- 点击侧栏里已显示的标签 = 把焦点切过去；点击未显示的标签 = 替换焦点面板里的页面。
- 复制/移动需要两个面板；单面板时 `F5`/`F6` 提示先分栏，目标面板 = `prevFocus`，右键菜单直接写明目标目录名。

## 4. 技术决策

| 决策点 | 结论 | 理由 |
| --- | --- | --- |
| 桌面框架 | Tauri 2，Rust 主进程 + WKWebView | 要 macOS 原生质感（毛玻璃、系统控件、拖放）又要 Rust 的逻辑。egui/iced 复刻系统材质与拖放的成本高于收益；纯 AppKit（objc2）迭代太慢。 |
| 前端 | Vite + TypeScript，无框架，手写渲染 | 界面是侧栏 + 1–4 个列表 + 对话框；列表用虚拟滚动自己管 DOM 比框架 diff 更可控。 |
| 导航模型 | 侧边栏承载全部导航；右侧固定为「工具区 → 面板 → 状态区」 | Arc 的直接映射；面板不重复放标签栏，标签只在侧栏。 |
| 分栏模型 | 二叉树布局，节点是「面板」或「横向/纵向切分」，叶子数默认上限 4（设置可改 2/4/6/8） | 与终端一致：右切、下切可以继续嵌套，才能表达「主目录 + 右侧对照 + 下方目标」这类真实搬文件布局。 |
| 页面模型 | 页面拥有全部浏览状态与 `pinned` 标记，布局树只引用页面 id | 分栏/合并只是改树；固定是标签属性，和「书签表」不是一个概念。 |
| 状态归属 | 前端状态，Rust 不感知 | 切工作区、分栏、切页都是内存操作，没有系统调用。 |
| 持久化 | `~/Library/Application Support/QExp/state.json`，原子写 | 一份 JSON 存全部工作区（页面与 pinned、布局树、配色）与窗口尺寸。 |
| 目录读取 | `std::fs::read_dir` + `symlink_metadata`，事件分批推送 | 单目录不需并行扫描；分批让 5 万条目的目录第一批 50ms 内上屏。 |
| 排序/过滤 | 前端 | 排序要全量条目，前端已有；Rust 不维护视图状态。 |
| 监听 | FSEvents（`fsevents` crate），200ms 去抖 | 省 CPU，能拿到精确的受影响目录；只监听布局树里正在显示的目录（1 到上限个）。 |
| 文件操作 | 自建操作队列 + 手写分块复制 | `std::fs::copy` 无进度回调；`clonefile` 同卷零拷贝；队列保证同目标目录串行、全局并发 2。 |
| 删除 | `NSFileManager.trashItemAtURL` | 系统负责跨卷废纸篓、同名处理、写 `.DS_Store`。 |
| 搜索 v1 | 自建 BFS，限深、限量、可取消 | 无索引依赖；v2 接 Spotlight。 |
| 预览 v1 | 自渲染文本/图片/元数据；Quick Look 排 M3 | `QLPreviewPanel` 要挂 NSWindow 响应链，需单独验证。 |
| 图标 | 前端按类型内置 SVG；系统缩略图排 M4 | 每个文件调 `NSWorkspace.icon(forFile:)` 成本高且缓存难管。 |
| 分发 | 非沙盒 + Developer ID 签名 + 公证 | 沙盒拿不到 `~/Library`、外接卷；文件管理器必须全盘可读写。 |
| 窗口 | v1 单窗口 | 工作区 + 分栏已覆盖多窗口的主要用途。 |

## 5. 总体架构

```
┌────────────────────────────── WKWebView（前端） ──────────────────────────────┐
│ 左侧栏                              │ 右侧                                    │
│  导航区 / 固定区 / 临时区           │  工具区 + 面板（1 到上限） + 状态区      │
│                                                                                │
│  前端状态仓库：workspaces[] → pages[] + layout 树（唯一所有者，Rust 不参与）   │
└────────────────────────────────────┬───────────────────────────────────────────┘
                        IPC：命令（请求/响应）+ 事件（流式）
┌────────────────────────────────────┴───────────────────────────────────────────┐
│ Rust 主进程                                                                    │
│  app/  commands.rs（薄壳）· events.rs（事件）· state.rs（操作队列/监听注册表）   │
│  core/ browse.rs（列目录/条目/卷）· ops.rs（复制/移动/重命名/删除 + 进度）      │
│        watch.rs（FSEvents）· search.rs（BFS）· pathutil.rs · error.rs           │
│  platform/ trash.rs · workspace.rs · volumes.rs（objc2）                        │
└────────────────────────────────────┬───────────────────────────────────────────┘
                      macOS：文件系统 / FSEvents / LaunchServices / TCC
```

**职责边界**：前端持有全部视图状态（工作区、页面、布局树、焦点、选中、排序），Rust 只接受绝对路径、返回条目、执行操作。页面与分栏的增删改不产生任何 IPC。

## 6. 代码结构

单 crate，前端拆模块：

```
QExp/
├── Cargo.toml / tauri.conf.json / build.rs
├── src/
│   ├── main.rs                # 启动、窗口（毛玻璃 Sidebar 效果）、菜单、快捷键
│   ├── app/{commands,events,state}.rs
│   ├── core/{browse,ops,watch,search,pathutil,error}.rs
│   └── platform/{trash,workspace,volumes}.rs
├── ui/
│   ├── index.html
│   └── src/
│       ├── state.ts           # 仓库：workspaces / pages / layout 的读写入口
│       ├── layout.ts          # 纯函数：切分、删除、替换、焦点、可配置上限（单测目标）
│       ├── workspace.ts       # 纯函数：工作区新建/复制/切换/迁移
│       ├── sidebar.ts         # 导航区、固定区、临时区、位置、工作区切换点
│       ├── panes.ts           # 布局树渲染与路径栏
│       ├── list.ts            # 行渲染、虚拟滚动、选择、内联重命名
│       ├── menus.ts / dialogs.ts / ipc.ts
│       └── main.ts            # 启动、事件绑定、快捷键
├── docs/architecture.md
└── docs/prototype/qexp-ui-docs/prototype.html
```

依赖：`tauri 2`、`tokio`、`serde`/`serde_json`、`fsevents 3`、`objc2` + `objc2-foundation` + `objc2-app-kit`、`unicode-normalization`、`alphanumeric-sort`、`thiserror`；前端 devDependency 仅 `vitest`（测 layout/workspace 纯函数）。

## 7. 数据模型

### 7.1 Rust

```rust
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,          // 原始名字（NFD 原样）
    pub path: String,          // 绝对路径
    pub kind: EntryKind,       // dir | file | symlink
    pub size: u64,             // 目录为 0
    pub mtime_ms: i64,
    pub ext: Option<String>,   // 小写无点
    pub is_hidden: bool,
    pub is_bundle: bool,       // .app/.bundle/.framework 等
    pub symlink_target: Option<String>,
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
  color: SpaceColor;
  pages: Page[];        // 固定与临时共用一个数组，靠 pinned 分类
  layout: LayoutNode;
  focused: string;      // page id
  prevFocus: string;    // 上一个焦点页，F5/F6 的默认目标
};

type LayoutNode =
  | { type: 'pane'; page: string }
  | { type: 'split'; dir: 'row' | 'col'; ratio: number; a: LayoutNode; b: LayoutNode };

type Page = {
  id: string;
  path: string;
  pinned: boolean;      // true → 固定区；false → 临时区
  hist: string[];  idx: number;
  sel: string[];   query: string;
  mode: 'list' | 'icons';
  sort: { key: 'name' | 'mtime' | 'size' | 'kind'; dir: 1 | -1 };
};
```

不变量：

- 布局树叶子（面板）数量恒为 1 到上限；`focused` 与 `prevFocus` 必须是某个叶子的页面，且 `focused` 所在叶子一定在树里。
- 一个页面最多出现在一个面板里；分栏是**复制页面**，不是把同一页面放两处。
- 固定标签（`pinned=true`）只能通过「取消固定」离开固定区；关面板不删它。
- 临时标签（`pinned=false`）随面板关闭而删除，也可以直接用 × 关闭。
- 固定区末端的「位置」（系统卷）不是页面，不参与标签状态。
- 页面只属于所在工作区；工作区复制后两棵树互不共享节点。

### 7.3 `state.json`

```json
{
  "version": 1,
  "window": { "w": 1280, "h": 820, "sidebarWidth": 246 },
  "activeWorkspaceId": "ws_aurora",
  "workspaces": [
    {
      "id": "ws_aurora",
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
        { "id": "p_1", "path": "~/Desktop", "pinned": true, "idx": 0, "hist": ["~/Desktop"],
          "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_2", "path": "~/Projects/Aurora", "pinned": true, "idx": 0, "hist": ["~/Projects/Aurora"],
          "mode": "list", "sort": { "key": "name", "dir": 1 } },
        { "id": "p_3", "path": "~/Downloads", "pinned": false, "idx": 0, "hist": ["~/Downloads"],
          "mode": "list", "sort": { "key": "mtime", "dir": -1 } },
        { "id": "p_4", "path": "~/Pictures", "pinned": false, "idx": 0, "hist": ["~/Pictures"],
          "mode": "list", "sort": { "key": "name", "dir": 1 } }
      ]
    }
  ]
}
```

路径以 `~` 前缀存储，启动时展开；选中项与滚动位置不持久化；`ratio` 为 v1 固定 0.5，M4 支持拖拽后写入真实比例。

## 8. IPC 契约

| 命令 | 入参 | 返回 | 说明 |
| --- | --- | --- | --- |
| `list_dir` | `{ path, showHidden, requestId }` | `{}` | 结果走 `dir:chunk` / `dir:end` |
| `cancel` | `{ requestId }` | `{}` | 丢弃后续批次 |
| `watch` / `unwatch` | `{ path }` | `{}` | 幂等，引用计数 |
| `fs_op` | `{ op: OpRequest }` | `{ opId }` | 异步，结果走 `op:*` |
| `op_cancel` | `{ opId }` | `{}` | 块边界停止 |
| `op_resolve` | `{ opId, decision, applyToAll }` | `{}` | skip / replace / rename |
| `search` | `{ root, query, maxResults }` | `{ requestId }` | 结果走 `search:*` |
| `volumes` | `{}` | `VolumeInfo[]` | 挂载卷 + 可用容量 |
| `open_path` / `reveal_in_finder` / `quick_look` | `{ path }` | `{}` | NSWorkspace / QL |
| `save_state` | `{ state }` | `{}` | 整份写回（窗口/工作区状态） |

```rust
pub enum OpRequest {
    Copy  { sources: Vec<String>, dest_dir: String, policy: ConflictPolicy },
    Move  { sources: Vec<String>, dest_dir: String, policy: ConflictPolicy },
    Rename { path: String, new_name: String },
    Mkdir { dir: String, name: String },
    Trash { paths: Vec<String> },
}
```

事件：`dir:chunk`、`dir:end`、`fs:changed`、`op:progress`、`op:conflict`、`op:done`、`search:chunk`、`search:end`，载荷同前，均带 `requestId`/`opId`。

**没有任何命令与工作区、页面、布局树、选中项相关**：这些状态永远只活在前端。

## 9. 关键流程

### 9.1 列目录

1. 目录页导航 → 新 `requestId` → 清空该页列表并显示加载态，旧请求标记过期。
2. Rust `read_dir`，每 256 条组装 `Entry` 发一批；隐藏过滤在 Rust 做。
3. 前端按当前排序增量插入；选中项按文件名保留；`dir:end` 后更新计数与状态栏。

### 9.2 监听与刷新

- 监听集合 = 布局树里所有叶子的目录（1 到上限个）。切页、分栏、关面板、切工作区时差量 `unwatch` / `watch`；引用计数避免同一目录重复订阅。
- FSEvents 回调把事件路径映射为受影响目录，200ms 聚合后发 `fs:changed`；前端只刷新匹配可见面板的列表，保留选中与滚动。

### 9.3 复制 / 移动

1. 需要两个面板：单面板时提示先分栏。目标面板 = `prevFocus`（上一次焦点的面板），右键菜单标题里直接写目标目录名。
2. 前端拒绝「源 = 目标」与「目标是源的子目录」。
3. 预扫描总量（`op:progress.phase = scan`），同名时按 `policy` 触发 `op:conflict` 挂起该 op，等 `op_resolve`。
4. 单文件同卷走 `clonefile`，失败回退 1MiB 分块读写；每 100ms 或每 8MiB 发进度。
5. 目录递归合并；移动 = 同卷 rename / 跨卷 copy + trash。
6. `op:done` 后刷新目标面板并选中新条目；取消不回滚已写入部分。

### 9.4 重命名

校验非空、不含 `/`、不含 `:`、≤255 字节；只改大小写时走「临时名 → 目标名」两步（大小写不敏感卷）。

### 9.5 搜索

v1 对当前页目录向下 BFS，深度 8、结果 5000、命中按「名字包含」（不区分大小写，NFC 归一化后比较）；每 200 条一批，结束时报告是否截断。v2 换 `mdfind`。

### 9.6 废纸篓

`NSFileManager.trashItemAtURL`，成功后从列表移除，失败映射 `PermissionDenied`；不提供撤销（系统废纸篓可恢复）。

### 9.7 分栏、关面板与标签

- **右侧分栏（`⌘D`）**：复制焦点页为 `A2`（同路径、同历史位置、`pinned` 继承），焦点叶子替换成 `split(dir=row)`，`focused = A2`。原页与其它页完全不动。
- **下方分栏（`⌘⇧D`）**：同上，`dir=col`。可以继续嵌套，直到面板数上限。
- **关面板（`⌘W` / 工具区菜单「关闭面板」）**：删掉焦点叶子，兄弟子树顶上；只剩一个面板时不允许。
  - 标签是**固定**的：页面留在 `pages`，固定区不变。
  - 标签是**临时**的：页面一并从 `pages` 删除，临时区少一条。
- **关标签**：只有临时标签有 ×（或右键「关闭标签」）。固定标签没有 ×，右键只有「取消固定」与「固定到侧边栏」之外的常规项。
- **固定 / 取消固定**：`pinned=true` 时移到固定区（此后 `⌘W` 只关面板）；`pinned=false` 时落到临时区，从此可用 × 关闭。固定区「+」= 把当前标签置为固定；目录行右键「固定到侧边栏」= 有该目录的页就标记，没有就新建一条未显示的固定标签。
- **拖动合并**：把标签 `X` 拖到标签 `Y` 上 → 若 `Y` 没显示先在焦点面板打开 `Y`；若 `X` 正在显示先摘掉它的面板（页面保留）；然后在 `Y` 所在面板向右切一个面板放 `X`。
- **回单面板**：`layout = pane(focused)`，其它页面留在 `pages`。
- **切页**：点击已显示的标签 = 聚焦；点击未显示的标签 = 替换焦点面板里的页面。
- **复制目标**：`prevFocus` 每次焦点变化时更新；`F5`/`F6` 与右键菜单都用它。
- **切工作区**：整套 `pages`（含 pinned）/ `layout` / `focused` / `prevFocus` 随工作区切换；只重建当前工作区的监听集合。
- **状态区**：焦点、路径、选中、工作区、面板数变化时重绘，只读。
- 以上都是纯内存状态迁移，`layout.ts` / `workspace.ts` 里实现为纯函数，`vitest` 覆盖不变量。

### 9.8 启动恢复

读 `state.json` → 校验并展开路径 → 校验布局树（叶子数 1 到上限、页面都存在）→ 恢复 `activeWorkspaceId`。树不合法时降级成「单面板 + 焦点页」；版本不识别或文件损坏时用单工作区默认状态覆盖，并把原文件备份为 `state.json.bak`。

## 10. 侧边栏与面板交互

| 区域 | 交互 |
| --- | --- |
| 导航区 · 工作区 | 点开菜单：重命名、复制工作区、配色、删除；双击直接改名 |
| 导航区 · 前往 | `⌘K` 聚焦；支持 `~`、绝对路径、相对当前目录；`↵` 在焦点面板打开，`Esc` 清空 |
| 固定区 | 标签带 📌、无 ×；点击聚焦/替换焦点面板；右键「放到右侧分栏 / 取消固定」；`+` 把当前标签固定；末端的「位置」是系统卷，点击在焦点面板打开 |
| 临时区 | 标签带 ×；点击聚焦/替换；右键「放到右侧分栏 / 固定到侧边栏 / 关闭标签」；`+` 新建目录页 |
| 工具区 | 每个面板自己的：返回/前进/面包屑/搜索/切换视图/右侧分栏/下方分栏/排序/更多 |
| 状态区 | 只读：焦点面板路径、项数与选中数、工作区、面板数、可用容量 |

快捷键：`⌘1`–`⌘9` 切工作区、`⌘D` 右侧分栏、`⌘⇧D` 下方分栏、`⌘W` 关面板（固定标签保留，临时标签一并关闭）、`⌘T` 新建目录页、`⌘[`/`⌘]` 后退/前进、`⌘↑` 上级、`⌘K` 前往、`⌘\` 收起侧栏、`⌘⇧N` 新建文件夹、`F2` 重命名、`F5`/`F6` 复制/移动到 `prevFocus` 面板、`⌘⌫` 废纸篓、`⌘⇧.` 显示隐藏、`/` 聚焦该面板搜索、`Esc` 取消。

## 11. macOS 平台细节

| 问题 | 处理 |
| --- | --- |
| 大小写不敏感、HFS+ 返回 NFD | 路径比较先 NFC 归一化再小写折叠；展示用原始名字。 |
| 隐藏文件 | 点开头或 `st_flags & UF_HIDDEN`；`⌘⇧.` 切换。 |
| 包（.app 等） | 按单条目展示，双击交给系统，右键「显示包内容」进 `Contents`。 |
| 符号链接 | `symlink_metadata` 取本身信息，列表显示箭头与目标；导航默认跟随。 |
| iCloud 占位文件 | 查 `NSURLUbiquitousItemDownloadingStatusKey`，未下载时触发下载并显示云图标。 |
| TCC 权限 | 被拒时映射 `EPERM`，提示并深链「完全磁盘访问权限」设置页。 |
| 卷 | `NSFileManager.mountedVolumeURLs`；容量用 `VolumeAvailableCapacityForImportantUsageKey`。 |
| 扩展属性（Finder 标签） | `com.apple.metadata:_kMDItemUserTags`；复制必须保留 xattr（`std::fs::copy` 不保留，用 `copyfile(3)` 或手动读写）。 |
| 只读条目 | 禁用重命名/删除菜单，仍由系统错误兜底。 |
| 非 UTF-8 文件名 | macOS 保证有效 UTF-8；解码失败跳过并记日志。 |

## 12. 并发、取消与一致性

- 操作队列按目标目录分桶串行，全局并发 2；每个 op 有取消标志，块边界生效。
- 目录监听与操作完成都会触发刷新：同一目录 100ms 内合并一次。
- 前端请求带单调递增 `requestId`，晚到批次丢弃；页面切换（替换叶子里的页面）时该页旧请求全部作废。
- 布局树是不可变结构：切分/删除/替换都返回新树，避免两个面板读到半更新状态。

## 13. 安全边界

- 命令入口统一校验：绝对路径、不含 NUL、源存在；目标不得位于源子树内。
- 不跟随符号链接写入（目标是链接时替换链接本身）。
- `open_path` 只接受已列出的真实路径，不经 shell。
- 非沙盒因此 WebView 只加载本地打包资源，禁止外部导航。

## 14. 性能预算

| 场景 | 目标 |
| --- | --- |
| 1 万条目目录首屏（首批 256 条） | < 150 ms |
| 列表滚动 | 60 fps（固定行高 + 虚拟滚动） |
| 4 面板布局整体渲染 | < 30 ms |
| 侧边栏 50 个目录页 | 滚动不掉帧；超过一屏时虚拟滚动 |
| 目录外部变化 → 可见列表更新 | < 300 ms |
| 切换工作区 | < 50 ms |
| 复制 1 GB 单文件 | UI 不卡；进度 100 ms 粒度 |
| 冷启动到可交互 | < 800 ms |

## 15. 打包与分发

`tauri build` 出 universal binary；`Info.plist` 补 `NSDesktopFolderUsageDescription`、`NSDocumentsFolderUsageDescription`、`NSDownloadsFolderUsageDescription`、`NSRemovableVolumesUsageDescription`；Developer ID 签名 + `notarytool` 公证 + dmg；首次启动引导授予「完全磁盘访问权限」。自动更新不在 v1。

## 16. 测试策略

- `core` 单测：`pathutil`（归一化比较、父子判断、冲突命名）、重命名校验、搜索过滤。
- 集成测试：`tempfile` 造目录，覆盖复制（clonefile 回退）、移动、递归删除、大小写重命名。
- 前端纯函数（vitest）：布局树与标签分类的不变量 —— 叶子数 1 到上限、`focused`/`prevFocus` 必在树里、同一页面不重复出现、切分后新叶子位置正确、删面板后兄弟顶上且焦点回退、关固定标签的面板不改 `pages`、关临时标签的面板同时删页面、固定/取消固定只在两区之间迁移标签、拖动合并只改树、工作区复制后两棵树互不共享节点。
- 交互层手测清单：单面板→右切→下切→触上限、关固定标签的面板后标签仍在侧栏、切页、工作区切换后布局恢复、F5 目标正确、冲突弹窗、取消操作、外部改动刷新。
- 性能基准：2 万条目目录首屏与滚动帧率；4 个面板同时渲染 4 个千级目录。

## 17. 里程碑

| 阶段 | 内容 | 验收标准 |
| --- | --- | --- |
| M0 骨架 | Tauri 窗口 + 侧边栏 + 单面板 + IPC | 能列家目录并显示在侧栏页面列表里 |
| M1 浏览 | 工作区（切换/新建/持久化）、固定区与临时区、右切/下切/关面板/可配置上限、排序、监听、快捷键 | 三个工作区来回切，页面与布局树完整恢复；外部改动 300ms 内可见 |
| M2 操作 | 复制/移动/重命名/新建/废纸篓、进度、冲突、取消 | 两个面板搬 100 个文件不出错，可中途取消 |
| M3 检索与预览 | 目录搜索、信息面板、Quick Look、Finder 标签、包处理 | 搜索可取消；空格触发 Quick Look |
| M4 打磨 | 分割线拖拽调比例、拖放（含拖出）、图标视图、缩略图、多窗口、性能 | 1 万条目流畅，可拖到 Finder |

## 18. 风险与未决

- **窄面板信息密度**：4 面板时单个面板只有约 1/2 宽度的一半，路径栏会挤。对策：路径栏按容器宽度收缩（隐藏搜索框、面包屑折叠），M1 实测 4 面板下的可读性。
- **`⌘D`/`⌘⇧D` 与系统快捷键冲突**：Chrome 等应用用 `⌘D` 做书签、`⌘⇧D` 切标签分组，macOS 全局没有冲突，但要在菜单里同时提供入口，避免用户记不住。
- **F5/F6 的目标不直观**：多面板时「另一个面板」不唯一，用 `prevFocus` 并在右键菜单里写明目标目录名；M1 观察是否需要「发送到 ▸ 选面板」的菜单。
- **布局树持久化**：树结构写进 `state.json` 后，升级若改了节点字段需要迁移；启动校验失败时降级为单面板，不做复杂迁移。
- **WKWebView 大列表性能**：虚拟滚动 + 固定行高；4 个面板同时渲染可能掉帧，必要时给非焦点面板降低渲染优先级。
- **拖出到 Finder**：需 `NSView.beginDraggingSessionWithItems`，M4 单独验证，失败降级为「在 Finder 中显示」。
- **Quick Look 面板**：`QLPreviewPanel` 依赖响应链，需实测；兜底自渲染预览。

## 修订记录

- 2026-11-27：首版架构；同日改为 Arc 式工作区 + 侧边栏；再改为终端式方向分栏（右切 `⌘D` / 下切 `⌘⇧D`，布局树最多 4 个面板，侧栏无左右栏概念）。
- 2026-11-27：取消主面板概念（所有面板等同、以焦点面板切分）；面板上限改为可配置。
- 2026-11-27：关面板行为按标签类型区分 —— 固定标签只关面板保留标签，临时标签连标签一起关闭。
- 2026-11-27：对齐区域术语（导航区/固定区/临时区、工具区/面板/状态区），固定改为标签属性 `pinned`，固定区合并原「固定目录」与「打开的页面」。
