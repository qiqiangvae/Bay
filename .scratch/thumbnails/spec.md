# 缩略图

## 目标

图片、视频、PDF、文档这类条目在列表与图标视图里显示内容缩略图，不再清一色类型图标；系统生成不了就回落类型图标（三套主题图标照旧）。预览本身仍走系统 Quick Look，这条只影响列表里的那一枚小图标。

## 范围

- 生成交给系统 `QLThumbnailGenerator`（QuickLookThumbnailing 框架），不自造解码器、不做扩展名白名单——能不能出缩略图由系统决定。
- 显示位置与尺寸（盒子不变，零布局改动）：
  - 列表行：16px 盒子，按 2× 生成 32px。
  - 图标视图：38px 盒子，按 2× 生成 76px。
- 不给缩略图：文件夹（保留主题文件夹图标）、包（保留应用图标）、取不到结果的任何条目。

## 机制

- 新增命令 `thumbnail { path, px } -> { dataUrl }`：`async`；主线程建请求，`QLThumbnailGenerator.generateBestRepresentationForRequest`，completion 取 `NSImage` → 离屏位图 → PNG → `data:image/png;base64,`；1.5s 没回来或失败返回空串。
  - 依赖加 `objc2-quick-look-thumbnailing 0.3`（与现有 objc2 0.3 同线）与 `block2 0.6`（completion 是 block）。
  - 「画到离屏位图 + PNG + base64」从 `platform/apps.rs` 抽成 `platform/raster.rs` 共用，不写第二份。
- 前端 `ui/src/thumbs.ts`：
  - 缓存键 `path|mtimeMs|size|px`，内存 LRU（约 400 条），只活在会话里；失败也记一笔（不重试），mtime 变了自然失效。
  - 队列并发 3、按 key 去重；请求只在条目进入可视区时发——列表本来只渲染可见行，图标视图用 IntersectionObserver（根是滚动容器，DOM 重画后重绑）。
  - 命中缓存时把内联 SVG 换成 `<img class="ficon thumb" src=…>`：沿用 `.ficon` 的尺寸与 `.cut` 的淡出，不加新样式规则；未命中先画类型图标，到货后就地替换这一行的图标节点，不整块重画。
- 生成期间不画骨架、不转圈：先给类型图标，到货替换。缩略图是锦上添花，不为它加状态。

## 契约

| 命令 | 入参 | 返回 | 说明 |
| --- | --- | --- | --- |
| `thumbnail` | `{ path, px }` | `{ dataUrl }` | 失败 / 超时 / 非文件 → `dataUrl` 为空串 |

落地时命令 38 → 39，架构文档 §8 的表与计数一并改。

## 边界

- 不做缩略图开关：真嫌慢再加设置行，现在不预留字段。
- 不写磁盘缓存：QuickLook 自己按 URL 缓存，进程内 LRU 只挡重复请求。
- iCloud 占位文件由系统返回占位图或失败，失败即回落，本改动不加下载逻辑。
- 不修「图标视图一次性渲染全部条目」这个已知问题（架构 §14），只保证**只有可视区的瓦片会请求缩略图**。
- 不改空格预览（仍是 `qlmanage -p` 的系统面板）。

## 验收

- 单测：`thumbs` 的缓存键、LRU 淘汰、按 key 去重、并发上限、失败不重试、mtime 变化失效。
- 手测（demo 图 / 视频 / PDF 与 200 个文件的目录）：滚动时只有新进入可视区的行发请求、快速滚动不堆请求；暗色与三套主题图标混排时盒子对齐；列表三种行高（24 / 28 / 34px）下 16px 盒子不溢出；图标视图窄面板换行后缩略图不错位；右键「打开方式」等原有图标路径不受影响。

## 落地时同步改的文档

- `docs/architecture.md` §6（`platform/raster.rs`、`ui/src/thumbs.ts`）、§8（命令数）、§9（新增缩略图流程）、§14（已知开销）、§17（M4「图标缩略图」）。
- `README.md`「还没有」里删掉「图标缩略图」。
