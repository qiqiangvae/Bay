# QExp

macOS 文件管理器：Arc 式工作区 + 侧栏标签，右侧是终端式方向分栏。

## 现在有什么

- **侧栏**：导航区（工作区切换、`⌘K` 前往路径）、固定区（固定标签）、位置区（iCloud 云盘 / 主目录 / 网络 / 挂载卷 / 废纸篓，可在设置里整体或逐项关闭）、一条分割线、临时区（临时标签 + 末尾的「新建面板区」）；可收起成窄轨。
- **标签与面板区**：一个标签就是一块面板；同一面板区里的标签一起显示，`⌘D` 右侧分栏、`⌘⇧D` 下方分栏只在当前面板区里生效，面板数不设上限、按块等分。临时区末尾的新建入口新建一个面板区，点标签切换面板区，同一时刻只显示当前面板区；侧栏顺序固定。
- **窗口工具栏**：内容区顶部固定一条统一快捷操作——复制路径（`⌘⇧C`）、新建文件夹、重命名、删除、复制/移动到另一个面板、右侧/下方分栏、视图、排序、显示隐藏文件，作用对象是焦点面板与其选中项。每块面板自己的工具区只剩返回 / 前进 / 面包屑 / 过滤 / 面板菜单。
- **浏览**：列表 / 图标视图、按名称/修改日期/大小/种类排序、当前目录内过滤、显示隐藏文件、面包屑与前进后退历史。
- **文件操作**：复制 / 移动到另一个面板（`F5` / `F6`）、重命名、新建文件夹、移到废纸篓；带进度、可取消，同名冲突可选跳过 / 保留两者 / 替换。
- **设置页**：`⌘,` 或侧栏底部齿轮打开，和目录页一样是独立标签，已打开就切过去、否则在当前面板区新增一块面板装它；主题、位置区显隐（总开关与分项）、显示隐藏文件、新目录页默认视图与排序、启动收起侧栏、冲突默认策略、数据位置与版本、重置、快捷键说明。
- **实时刷新**：正在显示的目录被外部改动后自动刷新。
- **持久化**：工作区、页面（目录页与设置页）、面板区与全部设置存在 `~/Library/Application Support/QExp/state.json`。
- **macOS 观感**：透明标题栏 + 侧栏毛玻璃；主题可跟随系统或手选亮/暗。

## 还没有

目录搜索、Quick Look 预览、信息面板、Finder 标签展示、分割线拖拽调比例、拖出到 Finder、多窗口、签名与公证。

## 运行

需要 macOS、Rust 工具链、Node 与 pnpm。

```bash
pnpm install
pnpm tauri dev     # 开发
pnpm tauri build   # 打包 .app / .dmg
```

## 测试

```bash
cargo test   # 后端：路径规则、列目录、复制/移动/重命名、卷去重
pnpm test    # 前端：面板树、面板区与工作区不变量
```

## 文档

- 技术方案：[docs/architecture.md](docs/architecture.md)
- 交互原型：[docs/prototype/qexp-ui-prototype.html](docs/prototype/qexp-ui-prototype.html)、[设置页](docs/prototype/qexp-settings-page-prototype.html)
- UI 打磨对照原型（现状 / 建议）：[docs/prototype/qexp-ui-polish-prototype.html](docs/prototype/qexp-ui-polish-prototype.html)
- 术语与决策：[GLOSSARY.md](GLOSSARY.md)、[docs/adr](docs/adr)
