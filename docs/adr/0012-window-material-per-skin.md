# 窗口材质与 alpha 跟随主题：只有液态玻璃需要那层模糊

> 状态：已接受　·　2026-11-30

窗口是 `transparent: true` 的（三套主题的圆角都靠它画出来），但**材质与 alpha 不是每套主题都该付**。这条把两者都收窄到只有一个主题：

- **窗口材质**：`applySkin` 只对 `glass` 下发 `setEffects`（液态玻璃 + 侧栏回退材质）；`native` 与 `islands` 调 `clearEffects`，不给系统材质。
- **侧栏 alpha**：`--sidebar` 由 `rgba(238, 238, 240, .74)` / `rgba(38, 38, 40, .74)` 改为不透明 `#eeeef0` / `#262628`。
- **侧栏 CSS 模糊**：`.sidebar` 基础样式里的 `backdrop-filter: blur(30px)` 删掉；玻璃主题在自己的块里本来就有 `--glass-blur-lg`，Islands 本来就是 `none`。

## 为什么

透明窗口上任何带 alpha 的区域，系统都要另开离屏合成层；系统材质（`NSVisualEffectView`）还要再占一块 GPU 表面。实测一次空闲状态（同一台机器、同版本、无 agent 会话）：

| 进程 | footprint | 主要构成 |
| --- | --- | --- |
| `Bay` | 47 MB | Malloc Small 21 MB、CG Image 8 MB |
| `WebContent` | 91–119 MB | `WebKit Malloc` 45–68 MB、`graphics (IOSurface)` 29–32 MB |
| GPU | 23 MB | 图层合成 |

`graphics` 与 GPU 两块就是材质 + 模糊 + 透明窗口的账。而：

- **原生皮肤**的窗口主体（`.win` / `.main` / `.panes` / `.pane`）早就是 `--bg` / `--list` 的不透明色，只有侧栏留了 74% alpha。侧栏透桌面是唯一还需要材质的地方；材质把桌面糊一遍，`.sidebar` 再 `blur(30px)` 糊第二遍，后一遍对观感没有贡献。
- **Islands** 的注释写着「缝隙里铺窗口底色（不透桌面）；卡片本身不透明」，侧栏是 `--island-card` 纯色、`backdrop-filter: none`。系统材质在这里被完全盖住，纯属白渲染。
- **玻璃**反过来：面板层 27% / 22%（Regular / Clear），底下垫的 chrome 72% / 62%，两层合成约 80% / 70%，透出的就是那层窗板材质（ADR-0004），材质与模糊都是它的设计本体，一分不能省。

## 考虑过的选项

- **保持现状**：观感最「原生」（侧栏能看到模糊的桌面），但每台机器常年多付 20–40 MB 图形内存，换来的只是一个半透明侧栏；不采用。
- **只清材质、保留侧栏 alpha**：系统材质没了，`rgba(...,.74)` 会直接透出**未模糊**的桌面，噪点与壁纸细节会穿过文字，观感明显变脏；不采用。
- **只保留 CSS 模糊、去掉系统材质**：能省系统材质那块 Metal 缓冲，但 CSS 那层 `blur(30px)` 的离屏缓冲照付，且 macOS 26 的液态玻璃色彩融合没了，原生感去一半；不采用。
- **连 `transparent` 一起关**：省得最彻底，但三套皮肤的窗口圆角（10 / 14 / 16px）与投影都靠透明窗口画，关掉就变直角矩形，等于砍掉一套设计语言；不采用。

## 后果

- **原生皮肤不再透出桌面**：侧栏是纯色，与 Islands 的差别回到结构本身（通栏 vs 卡片 + 缝）。愿意拿回半透明观感就是回滚 `--sidebar` 一处变量。
- `tauri.conf.json` 的 `windowEffects: sidebar` 保留：它只管从窗口创建到 `applySkin` 跑起来之间那一小段（首帧别闪成未模糊的桌面），JS 一启动就被 `applySkin` 覆盖。Idle 开销在覆盖之后归零。
- `transparent: true` 与系统圆角不动，所以窗口外那圈几像素仍是透明合成，这是省不掉的部分。
- 材质切换走 `core:window:allow-set-effects`（原本就为玻璃主题声明，`clearEffects` 用的是同一条权限），capability 不变。
- 玻璃那层材质带两个参数：`radius: 16` 对上玻璃主题 `.win` 的 16px 圆角（原生材质是铺满整窗的一整块，不给圆角，窗口四角露出来的是方的），`interactive: true` 让材质对交互有反应（macOS 27+ 才有这个属性，低版本自动忽略）。
- 视觉验收：原生 / Islands 各过一遍明暗，确认侧栏与正文、工具栏没有色差台阶；玻璃主题（Regular / Clear）回归一遍，材质与模糊必须与改动前一致，窗口四角要圆。
- 交互原型：[docs/prototype/bay-window-material-prototype.html](../prototype/bay-window-material-prototype.html)。

## 修订记录

- 2026-12-05：玻璃面板层的数字对齐现状（27% / 22%，chrome 72% / 62%），并记下原生材质的 radius / interactive 两个参数。
