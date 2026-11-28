# 拖出到 Finder

## 目标

把 Bay 里的条目拖到 Finder、桌面或别的应用上。页内拖动已经能搬文件，这一轮补的是「越出窗口」的那一半。

## 一次手势，两段

1. **窗口内**：现有页内拖动不变（4px 阈值、幽灵、`data-drop` 落点、松手发 `fs_op`）。
2. **越界**：指针越出窗口内容区，或 `documentElement` 收到 `mouseleave`（两条信号谁先到谁生效），把这一拖交给系统拖放会话。

越界判定是纯函数 `ui/src/drag.ts` 的 `outsideWindow(x, y, w, h)`：`x <= 0 || y <= 0 || x >= w || y >= h`。贴内边缘不算（靠边的行、侧栏仍是落点），负坐标（WebKit 在窗口外继续派发时的取值）与恰好在边界上算。

## 交接

- 前端：撤掉幽灵与落点高亮、摘掉 `drag-lock`、状态区写「交给系统 · 移动/复制 N 项」，调 `drag_out(paths, ⌥)`。交接只做一次；之后不再画幽灵、不再找落点、松手也不发 `fs_op`。
- Rust（`src/platform/dragout.rs`）：`run_on_main_thread` → `NSWorkspace.iconForFile` 取系统图标（48pt）转 TIFF → `drag::start_drag(DragItem::Files, Image::Raw(TIFF), DragMode::Copy|Move)`。`drag` 自己合成 `NSEvent` 再调 `NSView.beginDraggingSessionWithItems`，所以不依赖「命令到的时候事件还在」。
- 修饰键：`⌥` → `DragMode::Copy`，否则 `Move`。`NSDragOperation` 只有一个掩码，越界那一刻定死，之后再按 `⌥` 无效。

## 交出去之后

系统只回报放没放下（`DragResult`），不回报放到了哪、是搬还是拷。因此：

- 不搬文件、不弹提示、不进撤销栈。
- `drag:end` 到达时收摊，并对源目录 `reloadMatching([dir])` 重列一次；实际变化由 fsevents 与重列体现，选中项里已消失的在 `onListingChanged` 里被剔掉。
- 会话活着时窗口收到的外来文件拖入一律忽略（自投防重）：否则拖出去又拖回来会被当成从 Finder 复制进来。
- 起不来（拿不到窗口 / 画不出图标）立刻发 `drag:end`，前端不会停在「交给系统」。

## 边界

- 搜索态不参与（结果行身份是完整路径，页内拖放的源按「面板目录 + 名字」拼）。
- 废纸篓页就是普通目录页，从里面拖出到 Finder 即还原。
- 多选拖出：多个条目共用同一个拖动框，拖影看起来只有一个图标，没有数量角标；数量只写在本窗口的状态条上。
- 不做的：自己合成拖影底图（角标）、拖出后核对结果、拖出进撤销栈。

## 验收

- `cargo test`（30）、`pnpm test`（136）、`cargo clippy --all-targets` 全绿。
- headless（`/tmp/bay-dragout-e2e.mjs`，假 `__TAURI_INTERNALS__` 驱动 ui/dist）：窗口内拖动不发 `drag_out`；越界发一次 `drag_out`（3 个绝对路径、`copy=false`）；越界后松手不发 `fs_op`；`drag:end` 后清状态并重列源目录；按住 `⌥` 越界时 `copy=true`；小幅拖动仍走页内。
- 手测（需要真机）：拖出到桌面 = 文件从源目录消失；`⌥` 拖出 = 原件保留；拖到邮件 = 附加；拖回窗口松手 = 什么都不发生；拖出中按 `Esc` = 取消。
