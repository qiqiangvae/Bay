import { COLOR_ICONS, ICON_FITS } from './icons.color.data';
import { esc } from './format';
import type { Entry, UiIconTheme } from './types';

/**
 * 界面操作图标，两套图共用 class="g"，尺寸、旋转、镜像这些规则一套管两边：
 *   line   手绘的描边图，吃 currentColor（就是改造前那套）
 *   lucide Lucide 24px 的轮廓线，按角色上色（--ic-*）
 * 彩色数据由 scripts/build-uiicons.mjs 生成。文件类型图标在 fileicons.ts。
 */

const G = (p: string) => `<svg class="g" viewBox="0 0 16 16" aria-hidden="true">${p}</svg>`;

/** 线条那套（现在的样子）。运行时由 applyUiIconTheme 换成别的表的条目。 */
const LINE = {
  chevL: G('<path d="M10 3.4 5.2 8l4.8 4.6"/>'),
  chevR: G('<path d="M6 3.4 10.8 8 6 12.6"/>'),
  chevD: G('<path d="M3.6 6 8 10.4 12.4 6"/>'),
  grid: G('<rect x="2.4" y="2.4" width="4.6" height="4.6" rx="1"/><rect x="9" y="2.4" width="4.6" height="4.6" rx="1"/><rect x="2.4" y="9" width="4.6" height="4.6" rx="1"/><rect x="9" y="9" width="4.6" height="4.6" rx="1"/>'),
  list: G('<path d="M3 4h10M3 8h10M3 12h10"/>'),
  // 分栏视图：三块并排的面板，与「网格」的四块方形、「右侧分栏」的带加号面板区分开。
  columns: G('<rect x="1.9" y="3.1" width="3.4" height="9.8" rx="1"/><rect x="6.3" y="3.1" width="3.4" height="9.8" rx="1"/><rect x="10.7" y="3.1" width="3.4" height="9.8" rx="1"/>'),
  // 搬运：箭头进入右侧面板；目标由按钮菜单决定。
  transfer: G('<path d="M1.8 8h5.6M5.2 5.7 7.5 8l-2.3 2.3"/><rect x="9" y="3.2" width="5.2" height="9.6" rx="1.4"/>'),
  // 分栏：一块面板 + 分割线 + 新面板的加号，方向由分割线表达。
  splitR: G('<rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><path d="M8 3.1v9.8"/><path d="M11.05 6.8v2.4M9.85 8h2.4"/>'),
  splitD: G('<rect x="3.1" y="1.9" width="9.8" height="12.2" rx="1.7"/><path d="M3.1 8h9.8"/><path d="M6.8 11.05h2.4M8 9.85v2.4"/>'),
  more: G('<circle cx="3" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="13" cy="8" r="1.2" fill="currentColor" stroke="none"/>'),
  // 撑满 / 恢复：一对对角箭头，一支杆带一个折角；向外是撑满，向内是恢复。
  max: G('<path d="M9.4 6.6 13.2 2.8M13.2 2.8h-3.3M13.2 2.8v3.3M6.6 9.4 2.8 13.2M2.8 13.2h3.3M2.8 13.2v-3.3"/>'),
  restore: G('<path d="M13.2 2.8 10.1 5.9M10.1 5.9V2.8M10.1 5.9h3.1M2.8 13.2l3.1-3.1M5.9 10.1v3.1M5.9 10.1H2.8"/>'),
  close: G('<path d="M4.9 4.9 11.1 11.1M11.1 4.9 4.9 11.1"/>'),
  sort: G('<path d="M4 3v9.6M2.2 10.8 4 12.6l1.8-1.8"/><path d="M9 4h4.8M9 8h3.6M9 12h2.4"/>'),
  search: G('<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2 13.6 13.6"/>'),
  home: G('<path d="M2.6 7.6 8 2.8l5.4 4.8"/><path d="M4.2 7v6h7.6V7"/>'),
  /** 固定标签的标记：有组色的固定行才画，用来和同组的临时行分开。 */
  pin: G('<path d="M5.6 2.6h4.8v1.9l-1 1v2.4l1.7 2.1H3.9l1.7-2.1V5.5l-1-1z"/><path d="M8 9.9v3.5"/>'),
  /** 暂存区落点条：一只收东西的托盘，和「搬运」的箭头进入面板区分开。 */
  stage: G('<path d="M2.6 8.8h2.9l1 1.8h3l1-1.8h2.9"/><path d="M3.3 3h9.4l1.3 5.8v4.2H2V8.8z"/>'),
  // 应用程序：一枚圆角方块里四颗点，和「网格视图」的四块矩形区分开。
  apps: G('<rect x="2.4" y="2.4" width="11.2" height="11.2" rx="2.6"/><circle cx="6" cy="6" r=".9" fill="currentColor" stroke="none"/><circle cx="10" cy="6" r=".9" fill="currentColor" stroke="none"/><circle cx="6" cy="10" r=".9" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r=".9" fill="currentColor" stroke="none"/>'),
  disk: G('<rect x="2" y="4.2" width="12" height="7.6" rx="1.8"/><circle cx="11.2" cy="8" r="1"/>'),
  cloud: G('<path d="M4.9 11.6h6.6a2.3 2.3 0 0 0 .3-4.6 3.1 3.1 0 0 0-6-.8 2.4 2.4 0 0 0-.9 5.4Z"/>'),
  globe: G('<circle cx="8" cy="8" r="5.2"/><path d="M2.9 8h10.2"/><path d="M8 2.8c1.5 1.5 2.3 3.3 2.3 5.2S9.5 11.7 8 13.2c-1.5-1.5-2.3-3.3-2.3-5.2S6.5 4.3 8 2.8Z"/>'),
  folder: G('<path d="M2 5.6A1.6 1.6 0 0 1 3.6 4h2.6l1.2 1.6h5A1.6 1.6 0 0 1 14 7.2v4.2A1.6 1.6 0 0 1 12.4 13H3.6A1.6 1.6 0 0 1 2 11.4Z"/>'),
  // 齿轮是实心图形：路径属性直接覆盖 .g 的描边样式。
  gear: '<svg class="g gearf" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" stroke="none" fill-rule="evenodd" d="M13.20 6.97 14.96 7.25 14.96 8.75 13.20 9.03 12.41 10.94 13.45 12.39 12.39 13.45 10.94 12.41 9.03 13.20 8.75 14.96 7.25 14.96 6.97 13.20 5.06 12.41 3.61 13.45 2.55 12.39 3.59 10.94 2.80 9.03 1.04 8.75 1.04 7.25 2.80 6.97 3.59 5.06 2.55 3.61 3.61 2.55 5.06 3.59 6.97 2.80 7.25 1.04 8.75 1.04 9.03 2.80 10.94 3.59 12.39 2.55 13.45 3.61 12.41 5.06Z M10.6 8A2.6 2.6 0 1 0 5.4 8A2.6 2.6 0 1 0 10.6 8Z"/></svg>',
  folderPlus: G('<path d="M2 5.6A1.6 1.6 0 0 1 3.6 4h2.6l1.2 1.6h5A1.6 1.6 0 0 1 14 7.2v4.2A1.6 1.6 0 0 1 12.4 13H3.6A1.6 1.6 0 0 1 2 11.4Z"/><path d="M8 8.4v3.2M6.4 10h3.2"/>'),
  /** 新建文件：同一页纸的轮廓加一枚加号，和 folderPlus 是一对。 */
  filePlus: G('<path d="M3.4 2.6h5.4l3.8 3.8v6.9a.7.7 0 0 1-.7.7H4.1a.7.7 0 0 1-.7-.7z"/><path d="M8.8 2.6v3.8h3.8"/><path d="M8 8.5v3.4M6.3 10.2h3.4"/>'),
  /** 符号链接：两节相扣的链环，紧跟在种类文字后面当标识。 */
  link: G('<path d="M6.4 9.6 9.6 6.4"/><path d="M7.4 4.4 8.8 3a2.8 2.8 0 0 1 4 4l-1.4 1.4"/><path d="M8.6 11.6 7.2 13a2.8 2.8 0 0 1-4-4l1.4-1.4"/>'),
  plus: G('<path d="M8 3v10M3 8h10"/>'),
  pencil: G('<path d="M11.2 2.6 13.4 4.8 5.8 12.4 2.8 13.2 3.6 10.2Z"/>'),
  trash: G('<path d="M3.2 4.6h9.6M6.2 4.6V3.2h3.6v1.4M4.4 4.6l.6 8.2a1 1 0 0 0 1 .9h4a1 1 0 0 0 1-.9l.6-8.2"/>'),
  /** 还原：一条回头箭头，和 ⌘Z 的语义一致（废纸篓里 ⌘⌫ 就是「放回原处」）。 */
  undo: G('<path d="M3.4 7.2h6.2a3 3 0 0 1 0 6H6.2"/><path d="M6.2 4.4 3.4 7.2l2.8 2.8"/>'),
  /** 立即删除：一枚叉，和 trash 的垃圾桶分开。 */
  x: G('<path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/>'),
  // Agent：四角星；结果：一页带行线的文稿
  spark: G('<path d="M8 2.4 9.35 6.65 13.6 8 9.35 9.35 8 13.6 6.65 9.35 2.4 8 6.65 6.65Z"/>'),
  /** 编辑页：一页纸后面压着一支笔。 */
  doc: G('<path d="M3.2 2.4h6.2l3.2 3.2v7.6H3.2z"/><path d="M9.4 2.4v3.2h3.2"/><path d="M5.2 9.4h3"/>'),
  sheet: G('<rect x="3" y="2.5" width="10" height="11" rx="1.6"/><path d="M5.4 6h5.2M5.4 8.4h5.2M5.4 10.8h3.2"/>'),
  /** 插入图片：画框里一轮小太阳与一道山脊。 */
  image: G('<rect x="2" y="3.2" width="12" height="9.6" rx="1.8"/><circle cx="5.7" cy="6.4" r="1"/><path d="M2.7 11.2 6 8.3l2.1 1.9 2.1-1.8 3.1 2.8"/>'),
  /** 插入表格：外框 + 表头线 + 一条竖线，和「分栏」的三块区分开。 */
  table: G('<rect x="2" y="3.2" width="12" height="9.6" rx="1.6"/><path d="M2 6.4h12M7.2 6.4v6.4"/>'),
  /** 便签：一张折角的便条，与编辑页的「纸 + 笔」区分开。 */
  sticky: G('<path d="M3.2 2.6h9.6v6.6l-2.9 2.6H3.2z"/><path d="M12.8 9.2H9.9v3"/>'),
  /** 工具箱：带提手的工具盒，底栏左下角那枚入口。 */
  toolbox: G('<path d="M2.4 6.3h11.2v6.2a1.1 1.1 0 0 1-1.1 1.1H3.5a1.1 1.1 0 0 1-1.1-1.1z"/><path d="M5.9 6.3V4.6a1.1 1.1 0 0 1 1.1-1.1h1.9a1.1 1.1 0 0 1 1.1 1.1v1.7"/><path d="M2.4 9.3h11.2M6.6 9.3v1.4M9.4 9.3v1.4"/>'),
  /** Hosts：四角节点连到中心，和「网络」位置那枚地球区分开。 */
  hosts: G('<circle cx="8" cy="8" r="1.5"/><circle cx="3" cy="3.3" r="1.3"/><circle cx="13" cy="3.3" r="1.3"/><circle cx="3" cy="12.7" r="1.3"/><circle cx="13" cy="12.7" r="1.3"/><path d="M4.1 4.4 6.8 6.8M11.9 4.4 9.2 6.8M4.1 11.6 6.8 9.2M11.9 11.6 9.2 9.2"/>'),
  /** 系统内容：只读展示，用一把小锁和可编辑的分组区分开。 */
  lock: G('<rect x="3.2" y="7" width="9.6" height="6.6" rx="1.4"/><path d="M5.3 7V5.4a2.7 2.7 0 0 1 5.4 0V7"/><circle cx="8" cy="10.2" r=".7" fill="currentColor" stroke="none"/>'),
  /** 会话：带两行字的对话框，与 Agent 的星芒分开。 */
  convo: G('<path d="M3.4 3.2h9.2a1.5 1.5 0 0 1 1.5 1.5v4.6a1.5 1.5 0 0 1-1.5 1.5H7.9L4.7 13.2v-2.4H3.4a1.5 1.5 0 0 1-1.5-1.5V4.7a1.5 1.5 0 0 1 1.5-1.5Z"/><path d="M4.9 5.9h6.2M4.9 8.1h4"/>'),
  info: G('<circle cx="8" cy="8" r="5.4"/><circle cx="8" cy="5.4" r=".75" fill="currentColor" stroke="none"/><path d="M8 7.4v3.6"/>'),
  // 帮助用问号：info 那枚 ⓘ 已经是「简介」的了，两处都用同一个圆点圈会分不清。
  help: G('<circle cx="8" cy="8" r="5.4"/><path d="M6.35 6.4a1.7 1.7 0 0 1 3.3.5c0 1.2-1.65 1.35-1.65 2.3"/><circle cx="8" cy="11.4" r=".7" fill="currentColor" stroke="none"/>'),
  eye: G('<path d="M1.6 8S4 3.8 8 3.8 14.4 8 14.4 8 12 12.2 8 12.2 1.6 8 1.6 8Z"/><circle cx="8" cy="8" r="2"/>'),
  // 复制路径：两层文档
  copy: G('<rect x="5.4" y="2.6" width="8" height="8" rx="1.4"/><path d="M10.6 13.4H3.6a1 1 0 0 1-1-1V5.4"/>'),
  // 终端：窗口 + 提示符；编辑器：同一扇窗里一对尖括号
  terminal: G('<rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.9"/><path d="M4.6 6.2 6.6 8l-2 1.8M8.6 10h2.8"/>'),
  editor: G('<rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.9"/><path d="M6.4 6.2 4.6 8l1.8 1.8M9.6 6.2 11.4 8l-1.8 1.8"/>'),
  // 编辑页：格式化一条满行、一条折回来的半行；实时是闪电（编辑时即时看到结果）；
  // 大纲是三段缩进阶梯（层级）；演示是屏幕里播放。
  wrap: G('<path d="M2.6 3.6h10.8"/><path d="M2.6 7.8h6.2a2.4 2.4 0 0 1 0 4.8H6.2"/><path d="M7.8 11 6.2 12.6 7.8 14.2"/>'),
  bolt: G('<path d="M9.4 1.9 4.6 8.6h3.2L6.6 14.1 11.4 7.4H8.2Z"/>'),
  outline: G('<path d="M3 4h9.2M5.6 8h6.6M8.2 12h4"/>'),
  present: G('<rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><path d="M6.7 6.1 10.1 8 6.7 9.9Z"/>'),
  // 明暗：太阳 / 月亮；图标显示当前状态，点一下切到另一档。
  // 跟随系统没有「当前档」可言，用对半圆表示两档都跟；实心半边不带描边，否则内部会多一圈边。
  sun: G('<circle cx="8" cy="8" r="3"/><path d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1"/>'),
  auto: G('<circle cx="8" cy="8" r="5.2"/><path d="M8 2.8a5.2 5.2 0 0 0 0 10.4Z" fill="currentColor" stroke="none"/>'),
  // 设置页的「侧栏与标签」模块：一块面板，左边一列行
  sidebar: G('<rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><path d="M6.4 3.1v9.8"/><path d="M3.4 6.2h1M3.4 8.2h1M3.4 10.2h1"/>'),
  // 收起态顶栏左端那枚：与 index.html 里侧栏顶部那一枚同一份路径（那里是静态标记，抄不了这里），
  // 收起态由 CSS 镜像过来当「展开」用。
  railToggle: G('<path d="M1.9 3.9h9.7"/><path d="M1.9 8h6.8"/><path d="M1.9 12.1h9.7"/><path d="M13.8 4.1 10.9 8l2.9 3.9"/>'),
  /** 上下两条横栏：收起工具栏与状态栏。 */
  frame: G('<rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><path d="M1.9 5.9h12.2M1.9 10.1h12.2"/>'),
  moon: G('<path d="M13.2 10.1A5.6 5.6 0 0 1 5.9 2.8a5.6 5.6 0 1 0 7.3 7.3Z"/>'),
  // 发送：一个向上的箭头（回车即发）；生成中同一位置换成停止
  send: G('<path d="M8 13V3.4M4.4 7 8 3.4 11.6 7"/>'),
  stop: G('<rect x="4.6" y="4.6" width="6.8" height="6.8" rx="1.4"/>'),
  // 重试：一圈带箭头的回环
  rotate: G('<path d="M13 8a5 5 0 1 1-1.6-3.7"/><path d="M13 2.8v2.6h-2.6"/>'),
  // 导出：向下落到托盘
  down: G('<path d="M8 2.6v6.8M5.2 6.8 8 9.6l2.8-2.8"/><path d="M2.8 11.4v1.2a1.2 1.2 0 0 0 1.2 1.2h8a1.2 1.2 0 0 0 1.2-1.2v-1.2"/>'),
  // 存盘：软盘——右上切角 + 快门 + 标签，19px 下也认得出是软盘而不是一张卡片
  save: G('<path d="M3.2 2.6h6.6l2.6 2.6v8.2H3.2z"/><path d="M5.6 2.6v3.4h3.6V2.6"/><path d="M5.4 9.4h5.2v3.8H5.4z"/>'),
  // 翻译：两条对向的箭头
  translate: G('<path d="M2.6 5.4h6.6M7 3.2 9.2 5.4 7 7.6"/><path d="M13.4 10.6H6.8M9 8.4l-2.2 2.2L9 12.8"/>'),
  // 命令表：一根斜杠
  slashIcon: G('<path d="M9.6 2.8 6.4 13.2"/>'),
  // 欢迎页：罗盘（空白入口的落点）；大路径框左侧那枚定位准星
  compass: G('<circle cx="8" cy="8" r="5.4"/><path d="M10.1 5.9 8.8 8.8 5.9 10.1 7.2 7.2Z"/>'),
  locate: G('<path d="M2.6 8h2.1M11.3 8h2.1M8 2.6v2.1M8 11.3v2.1"/><circle cx="8" cy="8" r="3"/>'),
  check: G('<path d="M3.6 8.4 6.4 11l6-6.4"/>'),

  /* 右键菜单整列用的一批：动作表里每个动作都要取得到一枚，菜单行首才不会一边有一边没有。 */
  /** 打开：拐进目标里的箭头。 */
  open: G('<path d="M3.2 3.4v4.4a2.2 2.2 0 0 0 2.2 2.2h7.2"/><path d="M9.8 7.6 12.4 10 9.8 12.4"/>'),
  /** 剪切：剪刀，与「复制」的两层文档、暂存区的托盘分开。 */
  cut: G('<circle cx="4" cy="11.4" r="1.7"/><circle cx="4" cy="4.6" r="1.7"/><path d="M5.3 5.7 13.1 12.4M5.3 10.3 13.1 3.6"/>'),
  paste: G('<path d="M5.8 3.4H4.2a1 1 0 0 0-1 1v8.2a1 1 0 0 0 1 1h7.6a1 1 0 0 0 1-1V4.4a1 1 0 0 0-1-1h-1.6"/><path d="M6.2 2.2h3.6v2.4H6.2z"/>'),
  /** 新面板区 / 在新面板区中打开：一块面板加一枚加号。 */
  panelPlus: G('<rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><path d="M11.2 6.6v4M9.2 8.6h4"/>'),
  /** 单栏：只剩一块面板。 */
  single: G('<rect x="4.6" y="3.1" width="6.8" height="9.8" rx="1.7"/>'),
  /** 移动到：箭头从面板里出去（复制到是箭头进面板）。 */
  moveTo: G('<rect x="1.9" y="3.2" width="5" height="9.6" rx="1.4"/><path d="M8.6 8h5.2M11.4 5.8 13.6 8l-2.2 2.2"/>'),
  /** 压缩：带盖的盒子；解压是箭头从托盘里出来。 */
  compress: G('<rect x="2.4" y="4.4" width="11.2" height="9" rx="1.6"/><path d="M2.4 7.4h11.2"/><path d="M6.6 10h2.8"/>'),
  extract: G('<path d="M2.4 9.4v2.8a1.6 1.6 0 0 0 1.6 1.6h8a1.6 1.6 0 0 0 1.6-1.6V9.4"/><path d="M8 2.4v6.2M5.4 5 8 2.4 10.6 5"/>'),
  /** 复制名称：三行字；复制路径：框里一道斜线。 */
  copyName: G('<path d="M2.8 4.4h10.4M2.8 8h10.4M2.8 11.6h6"/>'),
  copyPath: G('<rect x="2.4" y="2.8" width="11.2" height="10.4" rx="1.6"/><path d="M9.4 5 6.6 11"/>'),
  filter: G('<path d="M2.6 3.4h10.8L9.4 8.4v4.2l-2.8-1.4V8.4z"/>'),
  /** 在 Finder 中显示：一块面板加一支往外走的箭头。 */
  reveal: G('<path d="M3.2 9.4v2.8a1.1 1.1 0 0 0 1.1 1.1h7.4a1.1 1.1 0 0 0 1.1-1.1V4.4a1.1 1.1 0 0 0-1.1-1.1H8.8"/><path d="M13.4 2.6 7.5 8.5M13.4 2.6H10M13.4 2.6v3.4"/>'),
  /** 标签菜单：切换到这个标签是面板加右箭头，关闭标签是面板加叉。 */
  openTab: G('<rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><path d="M5.4 8h5M8.2 5.8 10.4 8l-2.2 2.2"/>'),
  closeTab: G('<rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><path d="M6.3 6.2 9.7 9.6M9.7 6.2 6.3 9.6"/>'),
  /** 取消固定：同一枚图钉加一道斜线（固定与取消固定永远不同时出现，斜线只为读得出来）。 */
  pinOff: G('<path d="M5.6 2.6h4.8v1.9l-1 1v2.4l1.7 2.1H3.9l1.7-2.1V5.5l-1-1z"/><path d="M8 9.9v3.5"/><path d="M2.6 2.6 13.4 13.4"/>'),
  /** 显示方式：左半列表、右半图标。 */
  viewChoice: G('<path d="M2.6 4.6h4.4M2.6 8h4.4M2.6 11.4h4.4"/><rect x="9.2" y="3.4" width="4.2" height="3.6" rx="1"/><rect x="9.2" y="9" width="4.2" height="3.6" rx="1"/>'),
  /** 排序子菜单：名称 A–Z、修改是钟、创建是日历、大小是双向箭头、种类是圆加方、扩展名是标签；升序降序是上下箭头。 */
  sortName: G('<path d="M2 12 4.2 4l2.2 8M2.9 9.4h2.6"/><path d="M9.4 4h3.4l-3.4 8H13"/>'),
  sortMtime: G('<circle cx="8" cy="8" r="5.2"/><path d="M8 4.8V8l2.4 1.6"/>'),
  sortCtime: G('<rect x="2.4" y="3.6" width="11.2" height="9.8" rx="1.6"/><path d="M2.4 6.6h11.2M5.4 2.2v2.4M10.6 2.2v2.4"/>'),
  sortSize: G('<path d="M2.6 8h10.8M5.2 5.4 2.6 8l2.6 2.6M10.8 5.4 13.4 8l-2.6 2.6"/>'),
  sortKind: G('<circle cx="4.6" cy="8" r="2.6"/><rect x="8.2" y="5.4" width="5.2" height="5.2" rx="1.2"/>'),
  sortExt: G('<path d="M8.4 2.6h5v5L7.8 13.2 2.8 8.2z"/><circle cx="10.8" cy="5.4" r=".85"/>'),
  sortAsc: G('<path d="M8 12.8V3.6M4.8 6.8 8 3.6l3.2 3.2"/>'),
  sortDesc: G('<path d="M8 3.2v9.2M4.8 9.2 8 12.4l3.2-3.2"/>'),
  /** 翻译为：左边「文」字头、右边 A，几个语言子项共用。 */
  lang: G('<path d="M1.8 4h5.4M4.5 2.4V4M2.6 4c0 3.2 1.6 5.6 4.4 6.6M6.4 4c0 3.2-1.6 5.6-4.4 6.6"/><path d="M8.8 13.6 11.2 6.8l2.4 6.8M9.7 11.4h3"/>'),
  /** 字号三枚：左边一个 A，右边加大 / 减小 / 回到设置值。 */
  zoomIn: G('<path d="M2.2 12.8 5 4.4l2.8 8.4M3.1 10.2h3.8"/><path d="M12 9.8v4.2M9.9 11.9h4.2"/>'),
  zoomOut: G('<path d="M2.2 12.8 5 4.4l2.8 8.4M3.1 10.2h3.8"/><path d="M9.9 11.9h4.2"/>'),
  zoomReset: G('<path d="M2.2 12.8 5 4.4l2.8 8.4M3.1 10.2h3.8"/><path d="M14 11.6a2.3 2.3 0 1 1-.8-1.8"/><path d="M13.4 9.6v2.2h-2.2"/>'),
  /** 配色：四颗色点。 */
  palette: G('<circle cx="4.8" cy="5" r="1.5"/><circle cx="9.8" cy="4.2" r="1.5"/><circle cx="6.2" cy="10" r="1.5"/><circle cx="11.4" cy="8.6" r="1.5"/>'),
};

/** 线条表的 key；两套图按 key 取，缺彩色版的（新加的图标）就回落线条。 */
type IconKey = keyof typeof LINE;

/**
 * 长得一样的两套表：渲染处一律取 `I[key]`，所以哪套生效只由这里决定。
 * 换主题之后所有渲染函数拿到的就是新一套，不需要各自知道主题。
 */
export const I: Record<IconKey, string> = { ...LINE };

let uiIconTheme: UiIconTheme | null = null;

/** 单测里的 document 是半个桩（只有 dataset），真跑起来才有一整套。 */
const hasDom = (): boolean => typeof document !== 'undefined' && !!document.head;

/** 一进来就按默认那套填好，早于任何渲染：调用方不必记得先切一次。 */
applyUiIconTheme('lucide');

/** 切界面图标；返回 true 表示真的换了 —— 调用方据此整窗重绘（已经画出去的行不会自己变）。 */
export function applyUiIconTheme(theme: UiIconTheme): boolean {
  if (theme === uiIconTheme) return false;
  uiIconTheme = theme;
  const set = theme === 'lucide' ? COLOR_ICONS : null;
  for (const key of Object.keys(LINE) as IconKey[]) {
    // 彩色的颜色按 key 由样式表给，类名得跟着换；线条版原样，不带这类名。
    I[key] = set?.[key]?.replace('<svg class="g"', `<svg class="g g-${key}"`) ?? LINE[key];
  }
  // 单测跑在 node 里，只垫了半截 document；那里只验表的内容，不碰 DOM。
  // 属性值就是主题名：颜色规则靠它区分，粗细也靠它给两套不同的档。
  if (hasDom()) {
    if (theme === 'line') delete document.documentElement.dataset.uicolor;
    else document.documentElement.dataset.uicolor = theme;
  }
  return true;
}

/** 彩色版的角色分组：每组一个角色色，样式表里明暗各一档（--ic-*）。没列到的跟文字色。 */
export const COLOR_ROLES: [string, IconKey[]][] = [
  ['accent', ['spark', 'info', 'help', 'eye', 'compass', 'locate', 'check', 'sun', 'auto', 'moon', 'gear', 'palette', 'lang']],
  ['action', [
    'chevL', 'chevR', 'grid', 'list', 'columns', 'more', 'max', 'restore', 'sort', 'search', 'pin', 'stage',
    'splitR', 'splitD', 'transfer', 'disk', 'terminal', 'editor', 'doc', 'sheet', 'sticky', 'convo', 'copy', 'wrap',
    'bolt', 'outline', 'present', 'sidebar', 'railToggle', 'frame', 'send', 'stop', 'rotate', 'down', 'save',
    'translate', 'slashIcon', 'open', 'cut', 'paste', 'panelPlus', 'single', 'moveTo', 'compress', 'extract',
    'copyName', 'copyPath', 'filter', 'reveal', 'openTab', 'viewChoice', 'sortName', 'sortMtime', 'sortCtime',
    'sortSize', 'sortKind', 'sortExt', 'sortAsc', 'sortDesc', 'zoomIn', 'zoomOut', 'zoomReset', 'link',
    'pencil', 'undo', 'image', 'table',
    'toolbox',
  ]],
  ['create', ['folderPlus', 'filePlus', 'plus']],
  ['danger', ['trash', 'close', 'x', 'pinOff']],
  ['warn', ['folder']],
  ['space', ['cloud', 'globe', 'home', 'apps', 'hosts']],
  // 收起/展开、关标签这类纯导航：不抢颜色，跟文字同色。
  ['ink', ['chevD', 'closeTab', 'lock']],
];

/**
 * 彩色版在根节点挂 data-uicolor，颜色由这里按 key 生成：先全体跟文字色，角色那几条再按 key 覆盖。
 * 写成一条 <style> 而不是 style.css 里上百条手写规则——角色表只在上面这一处。
 */
const roleCSS =
  // 描边版：stroke 跟着文字色走（和改造前那条 1.3 线条一样），角色只换颜色。
  'html[data-uicolor] .g { stroke: currentColor; }\n' +
  // 和手绘线条（.g 的 1.3）对齐：stroke-width 作用在合成后的画布上，跟源图的 24 网格无关，
  // 所以这里直接写 1.3；彩色比黑色的对比低，细一点点就会显瘦，不再往下压。
  'html[data-uicolor] .g { stroke-width: 1.3; }\n' +
  // 工具栏 22px 那档原本是 1.05（1.3 在那档显胖），跟着提到 1.0。
  'html[data-uicolor] .wtoolbar .g { stroke-width: 1.0; }\n' +
  // 每枚自己带缩放系数，放大的那几枚连 1.3 的线也会跟着粗，这里按 1/fit 补回去，
  // 让 92 枚看起来是同一条线画的。
  Object.entries(ICON_FITS)
    .map(([k, fit]) =>
      `html[data-uicolor] .g-${k} { stroke-width: ${(1.3 / fit).toFixed(2)}; }` +
      `\nhtml[data-uicolor] .wtoolbar .g-${k} { stroke-width: ${(1.0 / fit).toFixed(2)}; }`)
    .join('\n') +
  '\n' +
  COLOR_ROLES.map(
    ([role, keys]) =>
      // 每条选择器都要带前缀：只给第一个加前缀的话，其余几条会变成裸的 .g-xxx，
      // 被上面那条「.g 跟文字色」盖掉——界面上一整批图标就全是灰的。
      `${keys.map((k) => `html[data-uicolor] .g-${k}`).join(',\n')} { stroke: var(--ic-${role}); }`,
  ).join('\n');
if (hasDom()) document.head.append(Object.assign(document.createElement('style'), { textContent: roleCSS }));

/** 默认固定标签与设置页「默认固定标签」分组共用这几枚图标：设置项和它控制的东西长得一样。 */
const PLACE_KEYS: Record<string, IconKey> = { cloud: 'cloud', home: 'home', apps: 'apps', network: 'globe', trash: 'trash' };
export const placeIcon = (place: string): string => I[PLACE_KEYS[place] ?? 'folder'];

const KINDS: Record<string, string> = {
  png: 'PNG 图像', jpg: 'JPEG 图像', jpeg: 'JPEG 图像', heic: 'HEIC 图像', gif: 'GIF 图像', svg: 'SVG 图像',
  pdf: 'PDF 文稿', md: 'Markdown 文稿', rs: 'Rust 源文件', ts: 'TypeScript 源文件', js: 'JavaScript 源文件',
  json: 'JSON 文稿', toml: 'TOML 文稿', zip: '压缩归档', dmg: '磁盘映像', mp4: 'MPEG-4 影片', mov: 'QuickTime 影片',
  mp3: 'MP3 音频', xlsx: 'Excel 工作表', xls: 'Excel 工作表', csv: 'CSV 文稿', sketch: 'Sketch 文稿',
  html: 'HTML 文稿', docx: 'Word 文稿', ipynb: 'Jupyter 笔记本', lock: '锁文件', fig: 'Figma 文稿',
};

/** 种类：符号链接写的也是目标真正的类型——「这是链接」由标识说，不占类型。 */
export function kindLabel(entry: Entry): string {
  if (entry.isBundle) return '应用程序';
  if (entry.kind === 'dir' || entry.targetIsDir) return '文件夹';
  const x = entry.ext;
  if (!x) return '文稿';
  return KINDS[x] ?? `${x.toUpperCase()} 文稿`;
}

/** 种类格：文字（太长就省略号）+ 链接标识；标识放在文字后面，截断只截文字。 */
export function kindHTML(entry: Entry): string {
  const label = `<span class="kt">${esc(kindLabel(entry))}</span>`;
  return entry.kind === 'symlink' ? `${label}${I.link}` : label;
}
