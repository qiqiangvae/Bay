# Bay

macOS 文件管理器：像 Arc 一样用工作区与侧栏标签组织目录，像终端一样把多个目录切分到一屏对照；内置 Agent 与翻译。Rust + Tauri 2 写本体，界面交给系统自带的 WebView，安装包里不打包浏览器内核。

官网与下载：<https://bay.qiqiang.online>

## 亮点

- **一窗口多任务**：工作区 × 面板区 × 标签三层，切工作区整组换，不用开新窗口。
- **终端式分栏**：`⌘D` / `⌘⇧D` 在当前面板区里无限切，拖缝隙改比例，⤢ 把一块临时撑满。
- **键盘搬文件**：`F5` / `F6` 复制·移动到别的面板；文件剪贴板跨面板又与系统互通（能粘 Finder 的，也能粘给 Finder）；`⌘Z` 撤销 20 步，删掉的从废纸篓搬回。
- **面板里改文本**：Markdown 编辑 / 预览 / 实时三态——实时态把标题、列表、表格、front matter 与本地图片都排出来，编辑态也有源码上色；`⌘B` / `⇧⌘I` / `⌘K`、`⌘⌥1`–`⌘⌥6` 直接改格式，多光标、矩形选择与行操作与普通编辑器一致，右下角那枚悬浮「?」就地列出当前文件能用的键；大纲侧栏跟着正文走，表格能改单元格也能右键加删行列，图片从剪贴板或 Finder 拖进来即插引用；演示模式铺满窗口、放大正文并换成笔形光标（`⌘⇧P`），JSON 一键格式化，代码围栏按语言上色。不自动写盘，`⌘S` 才存，改过的正文另外留一份崩溃草稿，磁盘被外部改过当场挂横幅问你，换文件 / 关标签前先补存，CRLF 与 BOM 原样写回。
- **一张随手用的便签**：`⌥⌘N` 开一张临时文本纸，`⌘V` 直接贴、输入即自动保存，关标签、重启都在；觉得值得留就 `⌘S` 存成文件（名字与位置都确认，存完纸清空、接着贴下一段）。纸头上能换类型，Markdown / JSON 复用编辑页的预览、实时与格式化。
- **Agent 碰不到你的文件**：接任意外部 ACP 客户端（内置四个预设），选中即译、宽面板逐段对照；译文、圈文件、开面板都走 Bay 自己的 MCP 工具。
- **搜索剪枝**：用 fd 与 ripgrep 的 `ignore` 引擎，默认跳过 7 个依赖目录，规则可改，`.bayignore` 再叠一层。
- **11.5 MB**：不打包 Chromium；打开方式、取图标直调 AppKit，压解压交给 ditto / bsdtar，不拼 shell。
- **外观**：原生 / 液态玻璃 / Islands 三套皮肤 × 明暗，强调色可取色；应用图标四选一，文件图标三套主题，`.app` 用系统真图标。
- **界面语言**：简体中文 / English 两套文案（含系统菜单栏、错误提示与帮助文档），默认跟随 macOS 语言，设置里可锁定。

## 其他

侧栏固定 / 临时两区（文件夹与文本文件都能右键或拖进侧栏固定，固定文件点开就是它的编辑面板），双击 `⇧` 一个浮层找路径 · 文件 · 设置 · 命令、`⌘T` 新建面板区；列表 / 图标 / 分栏三档视图、列项可开关与拖动换序、空白处拉框多选（`⌘` 追加、`⇧` 扩展）、四档行高、字号、字重与字体均可调、排序过滤、面包屑与前进后退、实时刷新；复制 / 移动 / 重命名 / 删除、拖放（含与 Finder 互拖）、zip 与 tar 系列压解压可撤销、简介抽屉；Quick Look、Finder 中显示、`open -a Bay`、终端与任意 `.app` 打开；`.md` / `.markdown` 能把 Bay 设成系统默认打开方式（Finder「显示简介 → 打开方式 → 更改全部」），双击或别处点开直接进编辑页；菜单栏是原生那套（文件 / 显示 / 帮助），Bay 菜单里有检查更新与更新日志，更新后第一次启动自动打开它。工作区、面板区与全部设置落在应用支持目录，Agent 对话按面板存档、重启按需恢复；界面语言简体中文 / English，默认跟随系统，设置里可锁定，切了立刻生效。

## 安装

macOS 12 起，Intel 与 Apple 芯片同一份安装包。

```bash
brew install --cask qiqiangvae/bay/bay   # 升级：brew upgrade --cask bay
```

没有 Homebrew 就从 [Releases](https://github.com/qiqiangvae/Bay/releases) 下 `Bay_x.y.z_universal.dmg`，把 Bay 拖进「应用程序」。当前版本用自签证书签名、没有公证，从浏览器下载的 dmg 会被 Gatekeeper 拦下（提示「无法验证开发者」或「已损坏」都不是包坏了）：在「应用程序」里右键 Bay → 打开 → 再点「打开」，或在信任来源的前提下 `xattr -dr com.apple.quarantine /Applications/Bay.app`。brew 装的通常不带这个标记。

## 运行与测试

需要 macOS、Rust 工具链、Node 与 pnpm。

```bash
pnpm install
pnpm tauri dev     # 开发
cargo test         # 后端 150 项
pnpm test          # 前端 716 项（51 个文件）
```

废纸篓受 macOS「完全磁盘访问权限」管：没授权时废纸篓页给授权卡片。开发版从终端 / IDE 启动时，要授权那个启动它的应用。

## 文档

技术方案 [docs/architecture.md](docs/architecture.md)｜Agent 能调的工具与边界 [docs/mcp.md](docs/mcp.md)｜术语与决策 [GLOSSARY.md](GLOSSARY.md)、[docs/adr](docs/adr)｜交互原型 [docs/prototype/](docs/prototype)（入口 [bay-ui-prototype.html](docs/prototype/bay-ui-prototype.html)）
