# Bay

macOS 文件管理器：Arc 式工作区 + 侧栏标签，右侧是终端式方向分栏。

## 现在有什么

- **侧栏**：导航区（工作区切换、`⌘K` 前往路径）、固定区（固定标签 + 默认固定标签：iCloud 云盘 / 主目录 / 网络 / 挂载卷 / 废纸篓，开关在设置里）、一条分割线、临时区（临时标签 + 末尾一行「＋ 新建面板区」，`⌘T`）；底部条是工作区色点与设置齿轮；可收起成窄轨，右缘可拖动调宽（200–420px，宽度会记住）。
- **标签与面板区**：一个标签就是一块面板；同一面板区里的标签一起显示，`⌘D` 右侧分栏、`⌘⇧D` 下方分栏只在当前面板区里生效，面板数不设上限、按块等分，切完可以拖动两块之间的缝改比例（比例会记住）。临时区末尾的「新建面板区」行（`⌘T`）新建一个面板区，点标签切换面板区，同一时刻只显示当前面板区。侧栏标签可以拖动排序：固定区每条单独拖，临时区按面板区整组拖，跨区不拖；顺序会记住。
- **窗口工具栏**：内容区顶部固定一条统一快捷操作（顶栏空白处可拖动窗口、双击缩放），按对象分四组——新建文件夹 / 重命名 / 删除 ｜ 复制到（带目标菜单，`F5` / `F6`）｜ 右侧分栏 / 下方分栏 ｜ 列表·图标 / 排序 / 显示隐藏文件；复制路径（`⌘⇧C`）与过滤（`/`）在尾部 ⋯ 里。作用对象是焦点面板与其选中项，焦点在设置页时只留显示隐藏文件与 ⋯。每块面板自己的工具区只剩返回 / 前进 / 面包屑 / 过滤 / 面板菜单。
- **浏览**：列表 / 图标视图、按名称/修改日期/大小/种类排序、当前目录内过滤（`/`、`⌘F` 或面板菜单）、显示隐藏文件、面包屑与前进后退历史；列表表头三条竖缝可拖动改列宽（只作用于当前面板、重启回默认，名称列占满剩余）；列表行高、字号与字体可在设置里调（字体自动探测系统字体，下拉里可搜，也可手输，没装的退回系统默认）；偶数行带一层很浅的底色，行与行更好分；空目录给一屏空态，直接点「新建文件夹」。
- **搜索**：过滤框里按 `⌘↵`（过滤没命中时，空态里也有「在子目录中搜索」这一条）在当前目录下递归找名字。结果占据面板（名称 / 位置 / 修改日期 / 大小），默认跳过 `node_modules`、`.git`、`target` 等目录，底部说清跳了哪些并可「显示这些目录」只看这一次；被搜索目录里的 `.bayignore` 追加规则（语法同 `.gitignore`，不要求是 git 仓库）。`Esc` 退回目录。
- **文件操作**：复制 / 移动到另一个面板（`F5` / `F6`）、重命名（`↵`）、新建文件夹、移到废纸篓；带进度、可取消，同名冲突默认「保留两者」，替换是危险动作；同一目录里复制会变成「保留两者」（`报告 2.html`），剪切到原目录直接拦住。
- **文件剪贴板**：`⌘C` 复制、`⌘X` 剪切（条目变淡）、`⌘V` 粘贴到焦点面板的当前目录；跨标签、跨面板都行，剪切粘贴成功后剪贴板清空，复制保留。
- **拖放**：按住条目拖到另一块面板、目录行、侧栏标签、面包屑、废纸篓标签上松手就搬过去，默认移动、按住 `⌥` 复制，靠近列表边缘自动滚动；从 Finder 直接把文件拖进窗口就是复制进来；反过来把条目拖出窗口，这一拖就交给系统——之后由 Finder 或别的应用决定落地方式。右侧面板与侧栏在拖动时一起高亮可落点。
- **简介**：`⌘I` 或工具栏尾部「ⓘ」召出右侧抽屉卡片，跟着焦点面板的选中走——单文件看种类 / 大小 / 修改与创建时间 / 位置 / 权限，单文件夹点「计算」才遍历出总大小（可随时停止、结果记住），多选看合计，没有选中时看当前目录。浮层不占宽度，`Esc` 收起。
- **撤销**：`⌘Z` 撤销上一步文件操作（复制、移动、重命名、新建文件夹、移到废纸篓），删除会从废纸篓搬回原目录；操作完成的提示条上也有「撤销」。内存里保留 20 步，不跨重启，不做重做。
- **选择与键盘**：`⌘A` 全选、`⇧↑↓` 连选、`Home`/`End` 跳首尾、直接键入字母定位、`⌘↓` 打开；空格交系统 Quick Look 预览，再按一次关掉。
- **右键菜单**：行（含复制 / 剪切）、面板空白（含粘贴）、侧栏标签、工作区名各有自己的菜单——在新面板区 / 分栏中打开、复制·移动到指定面板、复制名称 / 路径、固定、在 Finder 中显示、在终端中打开、批量的废纸篓；显示方式与排序方式、配色收进子菜单，键盘 `↑↓` `↵` `→` `←` `Esc` 可用，不可用的动作不出现。
- **设置页**：`⌘,` 或侧栏底部齿轮打开，和目录页一样是独立标签，已打开就切过去、否则在当前面板区新增一块面板装它；主题（原生 / 液态玻璃 / Islands，玻璃另有 Regular / Clear 档）、明暗、强调色（预设色点 + 取色器自定义，选中底色与淡底自动派生）、应用图标、文件图标、文件列表行间距 / 文字大小 / 字体、默认固定标签（iCloud 云盘 / 主目录 / 网络 / 硬盘与卷 / 废纸篓）的开关、显示隐藏文件、新目录页默认视图与排序、启动收起侧栏、冲突默认策略、数据位置与版本、重置、快捷键说明。
- **应用图标**：四选一（窗里是海 / 百叶窗 / 月桂叶 / 括号湾），默认「窗里是海」；切换立刻反映到运行中的 Dock，Finder 里显示的仍是安装包自带的那个。
- **文件图标**：三选一——内置手绘那套（默认，10 个分类）、Material Icon Theme、Catppuccin Icons（MIT，四个风味：跟随亮暗的「跟随主题」或手动 Latte / Frappé / Macchiato / Mocha）。主题按文件名、扩展名、文件夹名认到具体技术栈，切换立即重绘列表与图标视图。
- **实时刷新**：正在显示的目录被外部改动后自动刷新。
- **持久化**：工作区、页面（目录页与设置页）、面板区、全部设置与拖出来的侧栏宽度 / 列表行高 / 字号 / 字体存在 `~/Library/Application Support/Bay/state.json`。
- **macOS 观感**：透明标题栏 + 侧栏毛玻璃。主题三选一——原生（现状）、液态玻璃（窗口与面板两层玻璃，26 上用原生材质、12–15 上自动降级为磨砂）、Islands（每块区域独立卡片）；明暗跟随系统或手选亮/暗，两根轴互不影响。

## 还没有

Finder 标签展示、与 Finder 的剪贴板互通、图标缩略图、多窗口、签名与公证；搜索态下只读（文件操作先退出搜索），拖出到 Finder 的那一拖不由本应用撤销。

## 运行

需要 macOS、Rust 工具链、Node 与 pnpm。

```bash
pnpm install
pnpm tauri dev     # 开发
pnpm tauri build   # 打包 .app / .dmg
```

文件图标数据是生成的：改了 `scripts/build-fileicons.mjs` 里的扩展名 / 文件名 / 文件夹名清单后跑 `pnpm fileicons`，它会重写 `ui/src/fileicons.data.ts` 与 `ui/src/ctp.css`。

## 测试

```bash
cargo test   # 后端：路径规则、列目录、复制/移动/重命名、卷去重
pnpm test    # 前端：面板树、面板区与工作区不变量、动作表与菜单场景
```

## 文档

- 技术方案：[docs/architecture.md](docs/architecture.md)
- 交互原型：[docs/prototype/bay-ui-prototype.html](docs/prototype/bay-ui-prototype.html)、[侧栏拖动排序](docs/prototype/bay-tab-drag-sort-prototype.html)、[侧栏拖动排序](docs/prototype/bay-tab-drag-sort-prototype.html)、[设置页](docs/prototype/bay-settings-page-prototype.html)、[右键菜单](docs/prototype/bay-context-menu-prototype.html)、[窗口工具栏](docs/prototype/bay-toolbar-prototype.html)、[拖动改尺寸](docs/prototype/bay-resize-prototype.html)、[文件剪贴板与撤销](docs/prototype/bay-file-clipboard-prototype.html)、[拖放](docs/prototype/bay-drag-drop-prototype.html)、[拖出到 Finder](docs/prototype/bay-drag-out-prototype.html)、[文件列表外观](docs/prototype/bay-list-appearance-prototype.html)、[强调色](docs/prototype/bay-accent-color-prototype.html)、[简介](docs/prototype/bay-inspector-prototype.html)
- UI 打磨对照原型（现状 / 建议）：[docs/prototype/bay-ui-polish-prototype.html](docs/prototype/bay-ui-polish-prototype.html)
- 主题（原生 / 液态玻璃 / Islands × 明暗）原型：[docs/prototype/bay-skin-themes-prototype.html](docs/prototype/bay-skin-themes-prototype.html)
- 术语与决策：[GLOSSARY.md](GLOSSARY.md)、[docs/adr](docs/adr)
