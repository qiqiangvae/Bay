# Bay

macOS 文件管理器：像 Arc 一样用工作区与侧栏标签组织目录，像终端一样把多个目录切分到一屏对照；内置 Agent 与翻译。Rust + Tauri 2 写本体，界面交给系统自带的 WebView 渲染，安装包里不打包浏览器内核。

官网与下载：<https://bay.qiqiang.online>

## 亮点

- **一个窗口装下多套并行任务**：工作区 × 面板区 × 标签三层——切工作区就是整组页面换掉，不用重开窗口；一个标签就是一块面板，同一面板区的标签一起显示。
- **终端式的方向分栏**：`⌘D` 右侧、`⌘⇧D` 下方，只在当前面板区里切，数量不设上限，按块等分、拖缝隙改比例、⤢ 把一块临时撑满（不写盘，重启回分栏）。每块面板都是完整的文件管理器，不是缩小的预览。
- **键盘搬文件，还带撤销**：`F5` / `F6` 推到别的面板；文件剪贴板跨面板 `⌘C` / `⌘X` / `⌘V`，并且与系统剪贴板互通——Finder 里复制的东西能直接粘进来，Bay 里复制的也能粘给 Finder；`⌘Z` 撤销 20 步，删掉的会从废纸篓搬回原处。
- **在面板里直接改文本**：右键「用 Bay 编辑」或 `⌘↵`，文件在右侧新面板打开。Markdown 有编辑 / 预览 / 实时三态，JSON 一键格式化，JSON / YAML / TOML / ini 按语法上色；不自动写盘，`⌘S` 才存，磁盘上的文件被外部改过会问你「载入磁盘」还是「保留我的」；换行符与 BOM 原样写回。
- **Agent 在面板里，碰不到你的文件**：接任意外部 ACP 客户端（内置 Codex / Claude Code / DeepSeek Harness / OpenCode 四个预设，装没装、能不能连一行一个词），模型与推理强度由 Agent 报上来、面板里直接换。选中文件右键即译，宽面板下原文 / 译文逐段对照。译文、在你眼前圈出文件、开一块面板都走 Bay 自己的 MCP 工具——Agent 只能让东西出现，不碰文件、不改选中。
- **搜索的剪枝按 ripgrep 那套**：递归找名字用 `ignore` crate（fd 与 ripgrep 的引擎），默认跳过 `node_modules` / `.git` / `target` 等 7 项，规则是 gitignore 语法、可改可清空；目录里的 `.bayignore` 再叠一层，不要求是 git 仓库。结果占据面板，行就是文件本身，选中就能改名、删除、搬运。
- **装的是 11.0 MB**：不打包 Chromium，界面借系统自带 WebView；打开方式与取图标直接调 AppKit，压解压交给系统的 ditto / bsdtar，不拼 shell。
- **三套皮肤加一套图标体系**：原生 / 液态玻璃 / Islands 与明暗两根轴；强调色有预设色点，也能用取色器自定义；应用图标四选一，文件图标三套主题（内置手绘 / Material / Catppuccin 四风味），`.app` 例外——用系统给的真图标。

## 其他能力

- **侧栏**：固定 / 临时两区，可收成窄轨、右缘拖宽（200–420px，会记住）；`⌘K` 直达路径，`⌘T` 新建面板区（当前路径 / 主目录 / Agent / 欢迎页 / 自定义），拿不到目录时落欢迎页。
- **浏览**：列表 / 图标视图、按名称 / 修改日期 / 大小 / 种类排序、目录内过滤、显示隐藏文件、面包屑与前进后退、外部改动实时刷新；表头拖列宽，行高 / 字号 / 字体可调。
- **文件**：复制 / 移动 / 重命名 / 新建 / 移到废纸篓（有进度、可取消，同名冲突不悄悄覆盖）、拖放（页内、从 Finder 拖入、拖出到 Finder）、压缩与解压（zip 与 tar / gz / bz2 / xz，重名自动 `名字 2`、从不覆盖、可撤销）、简介抽屉（文件夹总大小按需计算，可随时停）。
- **深度融入 macOS**：空格 Quick Look、Finder 中显示、Finder「打开方式」里用 Bay 打开文件夹（也认 `open -a Bay <目录>`）、终端 / 任意 `.app` 打开、与 Finder 互拖、透明标题栏与毛玻璃。
- **设置与数据**：`⌘,` 打开设置页（它自己就是一个标签）；工作区、面板区、全部设置与各种尺寸存在应用支持目录，Agent 会话与结果页只在内存里。

## 还没有

Finder 标签展示、图片 / PDF 的内容缩略图、多窗口、签名与公证；压缩包只认 zip 与 tar / gz / bz2 / xz 系列，需要密码的包与 7z / rar 暂不支持；搜索态里不能粘贴与新建文件夹（要先退出搜索）；拖出到 Finder 的那一拖交给系统之后不由本应用撤销；Agent 一个进程一次只跑一轮，不做多会话并存，结果页内容不落盘。编辑面板里 Markdown 的图片、表格只按源码显示（图片要开 `asset:` 协议白名单），任务框不可点，也没有大纲侧栏。

## 安装

macOS 12 起，Intel 与 Apple 芯片是同一份安装包。

```bash
brew install --cask qiqiangvae/bay/bay   # 升级：brew upgrade --cask bay
```

没有 Homebrew 就从 [Releases](https://github.com/qiqiangvae/Bay/releases) 下 `Bay_x.y.z_universal.dmg`，打开后把 Bay 拖进「应用程序」。

当前版本没有 Apple 签名与公证：从浏览器下载的 dmg 带隔离标记，双击会被 Gatekeeper 拦下（提示「无法验证开发者」或「已损坏」，都不是包本身坏了），需要在「应用程序」里**右键点 Bay → 打开 → 再点一次「打开」**；brew 装的通常不带这个标记。已经被拦过的，也可以到「系统设置 → 隐私与安全性」页面底部点「仍要打开」，或在信任来源的前提下执行 `xattr -dr com.apple.quarantine /Applications/Bay.app`。

## 运行

需要 macOS、Rust 工具链、Node 与 pnpm。

```bash
pnpm install
pnpm tauri dev     # 开发
pnpm tauri build   # 打包 .app / .dmg
```

废纸篓的内容由 macOS 的「完全磁盘访问权限」（TCC）管着：没给这项权限时，废纸篓页显示授权卡片，带一个去系统设置的入口。开发版从 IDE / 终端启动时，TCC 认的是启动它的应用，要给那个应用授权；打包版给 `Bay.app`。

## 测试

```bash
cargo test   # 后端 103 项
pnpm test    # 前端 370 项（29 个文件）
```

## 文档

- 技术方案：[docs/architecture.md](docs/architecture.md)
- Agent 能调的工具（MCP 出口：交译文、圈文件、开面板，以及它们各自的边界）：[docs/mcp.md](docs/mcp.md)
- 术语与决策：[GLOSSARY.md](GLOSSARY.md)、[docs/adr](docs/adr)
- 交互原型：[docs/prototype/](docs/prototype)（入口 [bay-ui-prototype.html](docs/prototype/bay-ui-prototype.html)）
