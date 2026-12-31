import './ctp.css';
import './style.css';
import 'katex/dist/katex.min.css';
import { ACTIONS, renameBlockedInSearch, saveKeyTarget, type ActionId } from './actions';
import { activeApp, externalApps, loadExternalApps, openTarget } from './apps';
import { setAppIconsListener } from './appicons';
import { resetConfirmVisible, showResetConfirm, toast, wireToast } from './dialogs';
import { clearsPreview, previewAction } from './preview';
import { dropCue, dropCursor, dropLabel, hitAt, inStageGuide, outsideWindow, resolveDrop, resolveOsDrop, type DropHit, type DropPlan } from './drag';
import { clipCount, effectiveClip, pastePlan } from './clip';
import { baseName, esc, expand, isWithin, joinPath, parentOf, pathKey, pretty, samePath } from './format';
import { enqueueConflict, forgetConflicts } from './conflicts';
import { startAgentIdleTimer, touchAgent } from './agentqueue';
import { runSelectAll } from './selectall';
import { wireFontPicker } from './fontpick';
import {
  events,
  ipc,
  type AgentHistoryEvent,
  type AgentPermission,
  type AgentPoint,
  type AgentOpen,
  type AgentTaskEvent,
  type AgentTranslation,
  type AgentUpdate,
  type FileDrop,
  type FsChanged,
} from './ipc';
import { t } from './i18n';
import { I } from './icons';
import { ensureHostsLoaded, flushHosts, hostsAction, hostsBadge, hostsPending, hostsSaveShortcut } from './hosts';
import { ensureShellLoaded, shellAction, shellDirty, shellSaveShortcut } from './shell';
import {
  closeToolbox,
  mountToolbox,
  placeToolbox,
  refreshToolbox,
  setToolboxTools,
  syncToolboxStatus,
  toggleToolbox,
  toolboxOpen,
} from './toolbox';
import * as log from './log';
import { gridRect, gridStep } from './gridnav';
import * as L from './layout';
import type { PaneDrop } from './layout';
import {
  HEAD_H,
  collapseOnLeft,
  createTypeahead,
  dropSearchPaths,
  entrySelectKey,
  isDirEntry,
  listedColumns,
  markFreshRows,
  revealScrollTop,
  selectAllTargets,
  selectedEntries,
  visibleEntries,
} from './list';
import { boxBetween, boxesHit, pickSelection, type Box } from './marquee';
import { branchDir, columnDirs, columnEntry, ownRow } from './columns';
import {
  commandNodes,
  paneMenu as paneMenuNodes,
  rowMenu as rowMenuNodes,
  sortItems,
  tabMenu as tabMenuNodes,
  transferMenu,
  workspaceMenu as workspaceMenuNodes,
  type MenuContext,
  type MenuNode,
  type MenuRun,
  type MenuTarget,
} from './menu';
import { closeMenu, menuOpen, menuSwallows, showMenu, wireMenus, type MenuEntry } from './menus';
import { paintDoc, switchDoc } from './doc';
import { demoKeydown, toggleDemo } from './demo';
import { imageZoomKeydown } from './editor/md/mdzoom';
import { createDoubleEnter } from './doubleenter';
import { clearMaximize, ensureMaximized, maximizedPane, moveMaximize, toggleMaximize } from './panehead';
import {
  animatePaneMaximize,
  animatePaneRestore,
  markBusy,
  paintClipboard,
  paintFocus,
  paintPane,
  paintPathbar,
  paintRows,
  paintSelection,
  paintToolbar,
  paneColWidthsOf,
  renderPanes,
  setPaneColWidth,
  wireToolbarCollapse,
} from './panes';
import { openToolbarEditor } from './toolbaredit';
import {
  applyEditorSettings,
  clearScratch,
  defaultEditorMode,
  discardDraft,
  editorFileChanged,
  editorHooks,
  editorStatus,
  editorTone,
  editorText,
  editorViewState,
  focusEditor,
  flushBeforeClose,
  flushBeforeQuit,
  flushEditor,
  formatDocument,
  insertReferences,
  insertImageFromPicker,
  insertTableAtCursor,
  jumpToOutline,
  keepMine,
  loadEditor,
  pruneEditors,
  reloadEditor,
  resetEditorZoom,
  restoreDraft,
  save as saveEditor,
  scratchTypeOf,
  setEditorMode,
  setScratchType,
  toggleOutline,
  toggleOutlineFold,
  writeScratch,
  zoomEditor,
} from './editor';
import {
  badFileName,
  isScratchType,
  loadScratch,
  scratchDefaultName,
  scratchLabel,
  scratchMarkdown,
  scratchMeta,
  scratchStampName,
  scratchVirtualPath,
  SCRATCH_DEFAULT_TYPE,
  SCRATCH_TYPES,
} from './scratch';
import { canEditText, isMarkdownName, opensInEditor } from './textfile';
import { dropTask, patchTask, setTaskListener, setTaskPopOpen, taskList, taskOf, taskPopOpen, taskPopHTML, upsertTask } from './tasks';
import { pageIcon, pageName, renderSidebar, renderStage, renderStatus } from './sidebar';
import {
  advanceTabSwitch,
  cancelTabSwitch,
  endTabSwitch,
  tabSwitchOpen,
  wireTabSwitch,
  type TabSwitchRow,
} from './tabswitch';
import { showEditorKeys } from './edkeys';
import { windowKeyInEditor } from './edpolicy';
import { handleUpdateAction, isFreshUpdate, onUpdateEnd, onUpdateProgress, releaseNotes, startUpdateFlow } from './update';
import {
  closeInspector,
  drawerClick,
  inspectorOpen,
  onMeasureEnd,
  onMeasureProgress,
  peekInspector,
  repaintInspector,
  syncInspector,
  toggleInspector,
} from './inspector';
import {
  applySetting,
  clearAlwaysShowHidden,
  commitNewGroupPath,
  editAlwaysShowHidden,
  editOpenPatterns,
  editSearchIgnore,
  editTranslateRules,
  effectiveTranslateRules,
  focusFirstSettingsResult,
  focusSettingsSearch,
  paintSettingsControls,
  resetAll,
  resetSearchIgnore,
  resetSettingsModule,
  resetTranslateRules,
  revealSetting,
  reorderListColumns,
  revealStateFile,
  setAgentCommand,
  setAppInfo,
  setSettingsFilter,
  stepKeepDays,
  setSettingsModule,
  toggleEditFamily,
  toggleListColumn,
  toggleSettingsEnv,
  toggleQuickLang,
  toggleSetting,
} from './settings';
import {
  applyAppIcon,
  applyChrome,
  applyColumnChunk,
  applyColumnEnd,
  applyDirChunk,
  applyDirEnd,
  applyFileIcons,
  applyUiIcons,
  applyLocale,
  applySearchChunk,
  applySearchEnd,
  applySizes,
  applySkin,
  applyTheme,
  alivePageIds,
  clampSidebarWidth,
  COL_WIDTH,
  defaultPlaceTabs,
  defaultWorkspaces,
  exitSearch,
  forgetRequest,
  hooks,
  invalidateColumns,
  isDark,
  isTrashPath,
  loadPage,
  NAME_COL_MIN,
  navigateDir,
  pageDefaults,
  pageAgent,
  pageForRequest,
  placeFlagFor,
  PLACE_FLAGS,
  pruneDeadListings,
  refreshPage,
  reloadMatching,
  resetPageView,
  restorePrefs,
  restoreVisited,
  restoreWorkspaces,
  rowHeight,
  scheduleReload,
  scheduleSave,
  showHiddenFiles,
  stageAdd,
  stageRemove,
  startSearch,
  store,
  type NavStep,
  type StagedRef,
  syncPlaceTabs,
  syncReduceTransparency,
  toFsError,
  toggleExpand,
  VIEW_MODES,
  viewOf,
  ws,
} from './state';
import { hideTip, hideTipIfStale, wireTips } from './tip';
import { closePalette, createDoubleShift, openPalette, paletteOpen, wirePalette } from './palette';
import {
  addRefs,
  addUserLine,
  agentCommands,
  agentConfigOptions,
  agentRuntimeOf,
  cardOf,
  clearTurns,
  isRunning,
  markAttention,
  queueTurn,
  runningRequestId,
  takeTurn,
  type QueuedTurn,
  applySteps,
  applyUpdate,
  clearPermission,
  closeFind,
  findHits,
  findOf,
  permissionOf,
  setPermission,
  hideSlashMenu,
  paintSlashMenu,
  agentReportsCommands,
  slashMatches,
  slashTable,
  toggleTool,
  toggleTray,
  beginCard,
  clearComposer,
  agentLink,
  armComposerSend,
  clearComposerArm,
  composerOf,
  conversationOf,
  conversationTitleOf,
  dropRef,
  dropCommand,
  forgetConversation,
  forgetConversationsExcept,
  hydrateHistory,
  pageIdOfCard,
  paintChat,
  parseSlashCommand,
  patchCard,
  setAgentRuntime,
  setComposerZoom,
  setDraft,
  setHistoryNotice,
  setRunningRequestId,
  takeCommand,
  trackPinned,
  configCategory,
  type Card,
} from './agent';
import {
  AGENT_PRESETS,
  agentCommandLabel,
  agentMenuHint,
  agentProbes,
  agentRowState,
  presetByCommand,
  presetCommand,
  refreshAgentProbes,
} from './agentpresets';
import { environmentFrom } from './prompt';
import { pendingSessionDelete, setPendingSessionDelete } from './sessions';
import {
  LANG_LABEL,
  MAX_BATCH,
  autoOpen,
  batchLabel,
  blocksFromRaw,
  buildPrompt,
  canTranslate,
  canTranslateExt,
  cacheKey,
  compareMarkdown,
  exportName,
  hasTranslatedBlocks,
  type TranslateLang,
} from './translate';
import {
  attachSubmission,
  canCompare,
  forgetResultsExcept,
  appendChunk,
  pushSubmission,
  dropSubmission,
  finishSubmission,
  paintResult,
  resultViewOf,
  setCompareLayout,
  setResultDefaults,
  setSyncEnabled,
  setResultView,
  type CompareLayout,
  shownSubmission,
  stepSubmission,
  submissionSrc,
  submissionOfId,
  submissionOfRequest,
  submissionText,
  type Submission,
} from './result';
import type { PlaceFlag } from './state';
import { buildUndo, pushUndo, type UndoEntry } from './undo';
import type {
  ColWidths,
  ConflictDecision,
  DocId,
  Entry,
  ExternalApp,
  ExternalAppKind,
  GroupLayout,
  OpConflict,
  OpDone,
  OpenTarget,
  OpProgress,
  OpRequest,
  Page,
  PageKind,
  PlaceInfo,
  ScratchType,
  ScrollAnchor,
  SortKey,
  SpaceColor,
  ViewMode,
  VolumeInfo,
  Workspace,
} from './types';
import {
  PALETTE,
  activateGroup,
  clonePage,
  closePage as closePageAction,
  curGroup,
  detachPins,
  displayedIds,
  duplicateWorkspace as duplicateWorkspaceAction,
  ensureInvariants,
  focusedPage,
  groupIndexOf,
  groupOrder,
  isDisplayed,
  isOpen,
  isSoloPage,
  makeAgentPage,
  makeEditorPage,
  makePage,
  makeWelcomePage,
  makeWorkspace,
  moveClosedPageTo,
  moveGroupTo,
  movePageTo,
  movePageToNewGroup,
  movePaneInGroup,
  newGroup as newGroupAction,
  openPathInNewGroup as openPathInNewGroupAction,
  openDoc as openDocAction,
  openSessions as openSessionsAction,
  openSettings as openSettingsAction,
  openTab as openTabAction,
  isDirPage,
  launchDirOf,
  openAgent,
  openDirPage,
  openEditorPage,
  openHosts,
  openShell,
  openScratch,
  openResultPage,
  pageById,
  paneCount,
  pinPage,
  pinPath as pinPathAction,
  pinPathTo,
  replacePage,
  reopenClosedTab as reopenClosedTabAction,
  setFocus,
  shellPageName,
  setGroupRatio,
  shownEditor,
  splitFocused as splitFocusedAction,
  splitToPath as splitToPathAction,
  switcherOrder,
  toSinglePanel,
  transferTarget,
  unpinPage,
  type CloseResult,
} from './workspace';

/** 面板菜单的可访问名：非目录页按 kind 说人话。 */
/** 未捕获的异常与 Promise 拒绝：只进日志，界面行为不变。 */
window.addEventListener('error', (event) => {
  log.error('ui.error', '未捕获异常', [
    ['kind', 'error'],
    ['msg', log.redact(event.message)],
    ['at', event.filename ? `${baseName(event.filename)}:${event.lineno}` : ''],
  ]);
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  log.error('ui.error', '未处理的 Promise 拒绝', [
    ['kind', 'rejection'],
    ['msg', log.redact(reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason))],
  ]);
});

const PANE_KIND_LABEL: Record<PageKind, string> = {
  dir: '面板',
  settings: '设置面板',
  sessions: '会话面板',
  agent: 'Agent 面板',
  translation: '结果面板',
  welcome: '欢迎面板',
  editor: '编辑面板',
  doc: '文档面板',
  scratch: '便签面板',
  hosts: 'Hosts 面板',
  shell: 'Shell 面板',
};

function paneKindLabel(page: Page): string {
  return t(PANE_KIND_LABEL[page.kind]);
}

/* ============================== 状态与渲染 ============================== */

function w(): Workspace {
  return ws();
}


function pageOf(pageId: string): Page | undefined {
  return pageById(w(), pageId);
}

function currentPage(): Page | undefined {
  return focusedPage(w());
}

/** 所有工作区里的 Agent 面板。 */
function agentPages(): Page[] {
  return store.workspaces.flatMap((workspace) => workspace.pages.filter((page) => page.kind === 'agent'));
}

/**
 * 老布局的 Agent 页没绑定命令：按设置里那条默认值写回一次，之后它自己说了算。
 * 新开的面板也走这条路——设置页那条命令是「新面板的默认值」。
 */
function pinUnboundAgentPages(): void {
  if (!store.agentCommand) return;
  for (const page of agentPages()) if (!page.agent) page.agent = store.agentCommand;
}

/** 这些面板用到的命令（外加设置里那条默认值）：探针要据此查自定义命令。 */
function agentCommandsInUse(): string[] {
  const commands = new Set<string>();
  for (const page of agentPages()) {
    const command = pageAgent(page);
    if (command) commands.add(command);
  }
  if (store.agentCommand) commands.add(store.agentCommand);
  return [...commands];
}

/** 用着这条命令、又不是这块面板的 Agent 面板有几块（换绑定时要说清会牵连谁）。 */
function sharedPanes(command: string, exceptId: string): number {
  if (!command) return 0;
  return agentPages().filter((page) => page.id !== exceptId && pageAgent(page) === command).length;
}

/** 最近用过的面板区（新的在前）：⌃Tab 浮层按它排。按引用记，组被重排 / 关掉都跟着走。 */
let recentGroups: GroupLayout[] = [];

/** 每次渲染时认一下当前面板区；不是同一块就压到最前。换工作区时旧组自然落选。 */
function noteActiveGroup(): void {
  const current = w().groups[w().activeGroup];
  if (!current || recentGroups[0] === current) return;
  recentGroups = [current, ...recentGroups.filter((group) => group !== current)];
}

/** 设置里选的外部应用；选中的应用被卸载了就回退到第一个可用项。 */
function chosenApp(kind: ExternalAppKind): ExternalApp | null {
  return activeApp(kind, kind === 'terminal' ? store.terminalApp : store.editorApp);
}

/** 列表里正打着「进行中」的那一条（后端报回来的落点）。 */
let busyPath: string | null = null;
/** 拖列宽松手后浏览器补的 click 不算点表头排序。 */
let suppressHeadClick = false;

function renderStatusBar(): void {
  // 只有工具栏真被重拼（宿主没了）才收气泡：内容没变时 paintToolbar 不动 DOM。
  hideTipIfStale();
  renderStatus(handOff?.label ?? dragHint ?? null);
  paintTaskPop();
  syncInspector();
  // 工具栏按钮的可用性跟着焦点面板与选中项走，选择/焦点变化都会落到这里。
  // 搬运目标与右键菜单同源：只算当前面板区里的目录面板；默认目标优先上次焦点。
  const page = currentPage();
  // 撑满时别的面板看不见，搬运目标与「面板数」都按只看得到的那一块算。
  const targets = page && page.kind === 'dir' && !maximizedPane() ? transferTargets(page) : [];
  const preferred = maximizedPane() ? null : transferTarget(w(), isTrashPage);
  const target = targets.find((t) => t.pageId === preferred) ?? targets[0] ?? null;
  paintToolbar(targets, target?.pageId ?? null);
  syncNativeMenu();
}

/** 浮层：任务两条以上、用户展开时才画；掉回一条时自动收起。 */
function paintTaskPop(): void {
  const el = document.getElementById('tasks');
  if (!el) return;
  const open = taskPopOpen();
  el.hidden = !open;
  if (!open) return;
  // 进度每 100ms 来一条，列表会被重画：把滚动位置带过去，别让人正翻着就跳回顶部。
  const scroll = el.querySelector<HTMLElement>('.tlist')?.scrollTop ?? 0;
  el.innerHTML = taskPopHTML();
  const list = el.querySelector<HTMLElement>('.tlist');
  if (list) list.scrollTop = scroll;
}

/** 点任务条目：跳到发起它的面板（Agent 任务就是那张卡片所在的面板）。 */
function jumpToTask(id: string): void {
  const task = taskOf(id);
  if (!task?.pageId) return;
  setTaskPopOpen(false);
  revealSession(task.pageId);
}

/**
 * 系统「显示」菜单的勾选源：焦点离开目录页时沿用最后一次的目录态，
 * 不把勾选清空——菜单反映的是「上一个看到的列表」。
 */
let menuDir = { view: 'list', sort: 'name', dir: 'asc' };
let menuFlagsSent = '';

/** 界面状态 → 原生菜单勾选。renderStatusBar 是状态汇合点，这里只做去重与转交。 */
function syncNativeMenu(): void {
  const page = currentPage();
  if (page?.kind === 'dir') {
    menuDir = {
      view: page.mode,
      sort: page.sort.key,
      dir: page.sort.dir === -1 ? 'desc' : 'asc',
    };
  }
  const flags = { ...menuDir, hidden: store.showHidden, dark: isDark() };
  const key = JSON.stringify(flags);
  if (key === menuFlagsSent) return;
  menuFlagsSent = key;
  void ipc.syncMenu(flags).catch(() => {});
}

/* ---- 对话存档：只给真显示出来的面板读 ---- */

/** 已经问过存档的面板：一块只问一次，读不出来就当没存过。 */
const historyAsked = new Set<string>();

/**
 * 眼下的 Agent 面板才读它那一份对话：没显示在眼前的留着，等它真被显示再读。
 * 启动时因此只碰当前工作区的那一两块，别的面板不进内存。
 */
function hydrateShownAgents(): void {
  const shown = displayedIds(w());
  const wanted = new Set(shown.filter((id) => pageOf(id)?.kind === 'agent'));
  // 会话页要在列表里给每一行一个真标题，所以它露出来时把全部 Agent 面板的存档都读上；
  // 不带会话页的那些面板照样等自己真被显示再读。
  const listings = shown.some((id) => pageOf(id)?.kind === 'sessions');
  if (listings) {
    // 会话页列的是所有工作区的会话，标题也就得把那份存档一起读上。
    for (const workspace of store.workspaces) {
      for (const page of workspace.pages) if (page.kind === 'agent') wanted.add(page.id);
    }
  }
  const pages = [...wanted].filter((id) => !historyAsked.has(id));
  if (!pages.length) return;
  for (const id of pages) historyAsked.add(id);
  void ipc
    .agentHistoryLoad(pages)
    .then((file) => {
      hydrateHistory(file, alivePageIds());
      for (const id of pages) paintChat(id);
      if (listings) renderPanes();
    })
    .catch(() => {});
}

/** `index.html` 里的固定文案：boot 写一次，切语言时由 `hooks.localeChanged` 重写。 */
function paintStaticChrome(): void {
  const drawer = document.getElementById('drawer');
  if (drawer) drawer.setAttribute('aria-label', t('简介'));
  const ihead = document.querySelector<HTMLElement>('.ihead');
  if (ihead) {
    const text = Array.from(ihead.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
    if (text) text.textContent = t('简介');
    const close = ihead.querySelector<HTMLElement>('#drawer-close');
    if (close) close.title = t('收起简介 Esc');
  }
  const pal = document.querySelector<HTMLElement>('#palette .pal');
  if (pal) pal.setAttribute('aria-label', t('搜索'));
  const palinput = document.querySelector<HTMLElement>('#palette .palinput');
  if (palinput) palinput.setAttribute('aria-label', t('搜索路径、文件、设置或命令'));
  const reset = document.getElementById('reset');
  if (reset) {
    const title = reset.querySelector('h2');
    if (title) title.textContent = t('重置所有设置？');
    const hint = reset.querySelector('p.fine');
    if (hint) {
      hint.innerHTML = t(
        '清空全部设置，重启 Bay 后回到默认。工作区、布局与磁盘上的文件都不受影响。',
      );
    }
    const cancel = reset.querySelector<HTMLElement>('[data-reset-no]');
    if (cancel) cancel.textContent = t('取消');
    const go = reset.querySelector<HTMLElement>('[data-reset-yes]');
    if (go) go.textContent = t('重置');
  }
}

/** 正在就地改名的那枚标签（输入框 + 当前输入）；侧栏重画时按它把输入框放回去。 */
let renaming: { pageId: string; value: string } | null = null;

function renderAll(): void {
  noteActiveGroup();
  pinUnboundAgentPages();
  const win = document.getElementById('win');
  win?.classList.toggle('rail', store.rail);
  applyChrome();
  // 同一个开关两个落点：展开时露侧栏顶部那枚、收起时露顶栏最左那枚（顶栏每次重画都现拼文案），
  // 两枚的气泡都跟着状态走——收起时都说「展开」，视觉上就是同一个开关换了个位置。
  const railLabel = store.rail ? t('展开侧栏 ⌘S') : t('收起侧栏 ⌘S');
  document.querySelectorAll<HTMLElement>('.sb-toggle, .tbrail').forEach((toggle) => {
    toggle.dataset.tip = railLabel;
    toggle.setAttribute('aria-label', railLabel);
  });
  // 常驻展开时，悬停预览那层浮层就没有意义了。
  if (!store.rail) win?.classList.remove('peek');
  hideTipIfStale();
  renderSidebar();
  placeToolbox();
  hydrateShownAgents();
  renderPanes();
  ensureListings();
  syncWatchers();
  renderStatusBar();
  scheduleSave();
}

/** 切面板区 / 切工作区时，重新列一次新露出来的面板目录：不在当前面板区时不监听，缓存可能已经过期。 */
let lastShown = '';

function ensureListings(): void {
  const workspace = w();
  const key = `${store.wsIndex}:${workspace.activeGroup}`;
  const switched = key !== lastShown;
  lastShown = key;
  for (const pageId of displayedIds(workspace)) {
    const page = pageOf(pageId);
    if (!isDirPage(page)) continue;
    const view = viewOf(pageId);
    if (!view.loading && !view.loaded) loadPage(pageId);
    else if (switched && view.loaded) scheduleReload(pageId);
  }
}

/**
 * 已订阅的目录：`pathKey` → 当时实际发出去的那个路径。
 *
 * 键必须归一化（NFC + 小写）：后端按 `cmp_key` 记账，同一目录的两种写法在后端是同一个键，
 * 第二次 `watch` 会被它当成重复订阅吞掉。这里若按原字符串比较，就会先 unwatch(a) 再 watch(b)，
 * 两次之后后端一条订阅都不剩，那个目录从此不再自动刷新（FSEvents 是 IgnoreSelf）。
 */
const watched = new Map<string, string>();

/**
 * 监听当前面板区各面板目录（外加 `/Volumes`）；分栏视图的祖先栏与预览栏也各是一栏内容，
 * 它们不在 `page.path` 上，得一起订阅，外部改动才不会让栏里停着旧列表。
 */
function syncWatchers(): void {
  const want = new Map<string, string>([['/Volumes', '/Volumes']]);
  for (const pageId of displayedIds(w())) {
    const page = pageOf(pageId);
    if (!page || page.kind !== 'dir') continue;
    want.set(pathKey(page.path), page.path);
    const view = viewOf(pageId);
    if (page.mode === 'columns' && !view.search) {
      for (const dir of columnDirs(page, view)) want.set(pathKey(dir), dir);
    }
  }
  for (const [key, path] of [...watched]) {
    if (!want.has(key)) {
      watched.delete(key);
      void ipc.unwatch(path).catch(() => {});
    }
  }
  for (const [key, path] of want) {
    if (!watched.has(key)) {
      watched.set(key, path);
      void ipc.watch(path).catch(() => {});
    }
  }
}

let watcherRaf = false;

/** 选中变化会换掉分栏的预览栏：合并到下一帧再对一次监听集合，连续移动选中不逐项发 IPC。 */
function scheduleWatcherSync(): void {
  if (watcherRaf) return;
  watcherRaf = true;
  requestAnimationFrame(() => {
    watcherRaf = false;
    syncWatchers();
  });
}

/** 新创建的条目在目标面板里选中；⌘⇧N 之后直接进入重命名。 */
const pendingSelect = new Map<string, { name: string; rename?: boolean }>();

/* ============================== 刷新动效 ============================== */

/** 系统要求减少动态效果时，脚本里驱动的位移、飞回与收尾一律不做（CSS 那边另有一条兜底）。 */
function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * 手动刷新的可见反馈：刷新图标转起来 + 那块面板顶上一条不定长进度线。
 * 本地目录往往十几毫秒就回来，动效至少留 `REFRESH_MIN_MS`，否则点了跟没点一样；
 * 8s 兜底，免得中途关掉标签、列取再也没回来时图标一直转。
 */
const REFRESH_MIN_MS = 320;
/** 与 style.css 里 `[data-wact="refresh"] .g` 的 `rot 0.8s` 同一个数：收尾要接着这个相位往下转。 */
const REFRESH_SPIN_MS = 800;
const REFRESH_MAX_MS = 8000;
let refreshPane = '';
let refreshAt = 0;
let refreshTimer = 0;

function refreshStarting(pageId: string): void {
  refreshPane = pageId;
  refreshAt = performance.now();
  document.getElementById('wtoolbar')?.classList.add('reloading');
  document.querySelector(`.pane[data-pane="${pageId}"]`)?.classList.add('refreshing');
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(refreshStop, REFRESH_MAX_MS);
}

/** 列完了：够 320ms 就撤，不够就补足再撤。只认被刷新的那一页，别的面板列完不算。 */
function refreshSettled(pageId: string): void {
  if (!refreshPane || refreshPane !== pageId) return;
  const wait = Math.max(0, REFRESH_MIN_MS - (performance.now() - refreshAt));
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(refreshStop, wait);
}

/**
 * 收尾：直接把动画摘掉的话，图标当场弹回竖直，而且基本停在随机角度（最短也有 320ms）。
 * 先把当前相位写成行内角度——动画还在时行内值不生效，所以摘 class 那一帧角度不变——
 * 再用同样角速度把这半圈走完，落回 0°：全程没有跳帧。
 */
function refreshStop(): void {
  refreshPane = '';
  window.clearTimeout(refreshTimer);
  const toolbar = document.getElementById('wtoolbar');
  const icon = toolbar?.querySelector<SVGElement>('[data-wact="refresh"] .g') ?? null;
  const phase = icon && !reducedMotion() ? (performance.now() - refreshAt) % REFRESH_SPIN_MS : 0;
  if (icon && phase) icon.style.transform = `rotate(${(phase / REFRESH_SPIN_MS) * 360}deg)`;
  toolbar?.classList.remove('reloading');
  // 按类名收，不按 data-pane：刷新途中换了标签，那块面板已经不是原来那一页了。
  document.querySelectorAll('.pane.refreshing').forEach((el) => el.classList.remove('refreshing'));
  if (!icon || !phase) return;
  // 落位前的这一帧得先量一次，浏览器才知道「从哪个角度出发」。
  void icon.getBoundingClientRect();
  const rest = Math.max(16, REFRESH_SPIN_MS - phase);
  icon.style.transition = `transform ${rest}ms linear`;
  icon.style.transform = 'rotate(360deg)';
  window.setTimeout(() => {
    icon.style.removeProperty('transform');
    icon.style.removeProperty('transition');
  }, rest + 20);
}

/**
 * 包的系统图标到货后重画：只碰目录页的行（保留滚动位置），正在就地重命名的那块跳过——
 * 图标晚一点到没关系，别把用户正在打的字冲掉。
 */
function repaintAppIcons(): void {
  for (const el of document.querySelectorAll<HTMLElement>('.pane[data-pane]')) {
    const pageId = el.dataset.pane;
    if (!pageId || el.querySelector('.ren')) continue;
    paintPane(pageId);
  }
  repaintInspector();
}

/** 祖先栏的列表到货 / 外部目录变了：只重画画着栏链的那几块目录面板。 */
function paintColumnPanes(): void {
  for (const pageId of displayedIds(w())) {
    const page = pageOf(pageId);
    if (page?.kind !== 'dir') continue;
    if (page.mode === 'columns') paintPane(pageId);
    // 列表里就地展开的几级也吃这份缓存：到货 / 刷新了得让它接上来（没有展开时这一步什么也不做）。
    else if (viewOf(pageId).expanded?.size) paintRows(pageId);
  }
}

let columnRaf = false;

/** 栏缓存的失效可能连着来（外部一轮改动、一次批量搬运）：合并到下一帧只重画一次。 */
function scheduleColumnRepaint(): void {
  if (columnRaf) return;
  columnRaf = true;
  requestAnimationFrame(() => {
    columnRaf = false;
    paintColumnPanes();
  });
}

function onListingChanged(pageId: string): void {
  const view = viewOf(pageId);
  // 目录列表是流式来的：预览栏要等这一批条目到了才知道选中目录是哪一个，到货后对一次监听。
  if (pageOf(pageId)?.mode === 'columns' && !view.search) scheduleWatcherSync();
  const want = pendingPick.get(pageId);
  if (want && view.loaded && !view.search) {
    pendingPick.delete(pageId);
    pickEntries(pageId, want);
  }
  if (view.search) {
    // 搜索也是流式的：批次只重画可见行，收尾那一次才整块重画。
    if (view.search.running) {
      scheduleStreamRepaint(pageId);
      return;
    }
    refreshSettled(pageId);
    paintPane(pageId);
    renderStatusBar();
    return;
  }
  if (!view.loaded) {
    // 流式列取：1 万条目 = 40 批，每批都重排 + 重画工具栏太贵，合并到下一帧。
    scheduleStreamRepaint(pageId);
    return;
  }
  refreshSettled(pageId);
  const pending = pendingSelect.get(pageId);
  if (pending) {
    pendingSelect.delete(pageId);
    view.sel = new Set([pending.name]);
    scrollToName(pageId, pending.name);
  } else {
    for (const name of [...view.sel]) {
      if (!view.entries.some((entry) => entry.name === name)) view.sel.delete(name);
    }
  }
  paintPane(pageId);
  // 重启回位必须等列表真画出来之后再落 scrollTop：之前内容还是空的，浏览器会把位置夹回 0。
  const restore = view.restoreScroll;
  if (restore && !pending && restoreScrollTo(pageId, restore)) view.restoreScroll = undefined;
  if (pending) {
    paintSelection(pageId);
    if (pending.rename) startRename(pageId, pending.name);
  }
  renderStatusBar();
}

/** 卷列表与快捷位置只在启动时取过一次；插拔卷、挂载磁盘映像后靠 `/Volumes` 的 fs:changed 重取。 */
function volumesSignature(volumes: VolumeInfo[], places: PlaceInfo[]): string {
  const v = volumes.map((item) => `${item.path} ${item.available}`).join('|');
  const p = places.map((item) => `${item.key} ${item.path}`).join('|');
  return `${v}#${p}`;
}

async function refreshVolumes(): Promise<void> {
  const [volumes, places] = await Promise.all([
    ipc.volumes().catch(() => null),
    ipc.places().catch(() => null),
  ]);
  if (!volumes || !places) return;
  if (volumesSignature(volumes, places) === volumesSignature(store.volumes, store.places)) return;
  store.volumes = volumes;
  store.places = places;
  if (syncPlaceTabs()) {
    prunePages();
    renderAll();
    return;
  }
  renderSidebar();
  renderStatusBar();
}

function onFsChanged(payload: FsChanged): void {
  // 变的是哪一级目录就丢掉那一栏的缓存：祖先栏是快照，重画时按需重拉。
  for (const dir of payload.dirs) {
    invalidateColumns(dir);
    editorFileChanged(dir);
  }
  if (payload.dirs.length) scheduleColumnRepaint();
  reloadMatching(payload.dirs);
  if (payload.dirs.some((dir) => samePath(dir, '/Volumes'))) void refreshVolumes();
}

function displayedPagesFor(dir: string): string[] {
  const out: string[] = [];
  for (const pageId of displayedIds(w())) {
    const page = pageOf(pageId);
    if (page && samePath(page.path, dir)) out.push(pageId);
  }
  return out;
}

function reloadByPath(dir: string): void {
  // 应用内操作是 IgnoreSelf，监听不会回报：这里主动作废这一级的栏缓存，分栏重画时再拉。
  invalidateColumns(dir);
  for (const pageId of displayedPagesFor(dir)) scheduleReload(pageId);
  scheduleColumnRepaint();
}

/** 能按名字选中新条目的面板：搜索态的行身份是路径，不参与按名字选中。 */
function nameSelectable(dir: string): string[] {
  return displayedPagesFor(dir).filter((pageId) => !viewOf(pageId).search);
}

function scrollToName(pageId: string, name: string): void {
  const page = pageOf(pageId);
  const listEl = document.querySelector<HTMLElement>(`.list[data-list="${pageId}"]`);
  if (!page || !listEl) return;
  const view = viewOf(pageId);
  const index = visibleEntries(page, view).findIndex((entry) => entrySelectKey(view, entry) === name);
  if (index < 0) return;
  const top = index * rowHeight() + HEAD_H;
  if (top < listEl.scrollTop + HEAD_H || top + rowHeight() > listEl.scrollTop + listEl.clientHeight) {
    listEl.scrollTop = Math.max(0, top - listEl.clientHeight / 2);
    viewOf(pageId).scroll = listEl.scrollTop;
  }
  paintRows(pageId);
}

/**
 * 落回上次的滚动位置：按名字找回那一条，名字没了就用存下的序号；
 * 内容变短或偏移越过底部时由浏览器夹到 maxScrollTop，底下不会露白。
 * 面板还没画出来时返回 false，等下一次列表到货再试。
 */
function restoreScrollTo(pageId: string, anchor: ScrollAnchor): boolean {
  const page = pageOf(pageId);
  const view = viewOf(pageId);
  const listEl = document.querySelector<HTMLElement>(`.list[data-list="${pageId}"]`);
  if (!page || !listEl || page.mode !== 'list' || view.search) return false;
  const items = view.filtered;
  if (!items.length) return false;
  const found = items.findIndex((entry) => entry.name === anchor.name);
  const index = Math.min(found >= 0 ? found : anchor.index, items.length - 1);
  const top = HEAD_H + index * rowHeight() + (found >= 0 ? anchor.offset : 0);
  const max = listEl.scrollHeight - listEl.clientHeight;
  view.scroll = listEl.scrollTop = Math.max(0, Math.min(top, max));
  paintRows(pageId);
  return true;
}

/* ============================== 导航 ============================== */

/** 进入搜索态（或「显示这些目录」重搜）：面板结构要变，重建这一块。 */
function beginSearch(pageId: string, query: string, expanded = false): void {
  const page = pageOf(pageId);
  if (!page || page.kind !== 'dir') return;
  if (!query.trim()) return;
  closePreview();
  startSearch(pageId, query, expanded);
  renderPanes();
  syncWatchers();
  renderStatusBar();
}

function leaveSearch(pageId: string): void {
  if (!viewOf(pageId).search) return;
  exitSearch(pageId);
  renderPanes();
  syncWatchers();
  renderStatusBar();
}

function clearSearchInput(pageId: string): void {
  const input = filterInput(pageId);
  if (input) input.value = '';
  collapseFilter(pageId);
}

function runNav(pageId: string, step: NavStep): void {
  const outcome = navigateDir(pageId, step);
  if (outcome.kind === 'none') return;
  if (outcome.kind === 'same') {
    paintSelection(pageId);
    renderStatusBar();
    return;
  }
  if (outcome.kind === 'exited') {
    renderPanes();
    syncWatchers();
    renderStatusBar();
    return;
  }
  closePreview();
  clearSearchInput(pageId);
  loadPage(pageId);
  // 退出搜索会换掉整块面板结构（搜索条 → 路径栏 + 目录列表）。
  if (outcome.exitedSearch) renderPanes();
  paintPathbar(pageId);
  renderSidebar();
  renderStatusBar();
  syncWatchers();
  scheduleSave();
}

function navigate(pageId: string, path: string, options: { force?: boolean } = {}): void {
  runNav(pageId, { kind: 'path', path, force: options.force });
}

function goBack(pageId: string): void {
  runNav(pageId, { kind: 'back' });
}

function goForward(pageId: string): void {
  runNav(pageId, { kind: 'forward' });
}

function goUp(pageId: string): void {
  runNav(pageId, { kind: 'up' });
}

/**
 * 快捷搜索的「在当前面板打开」：目录页就地导航；设置 / 欢迎 / 会话这些页换成目录页
 * （它们本来就没有目录，留在原地也「前往」不了）。
 * 焦点是编辑页时这一下等于把标签换掉——先补存，写不成就别换。
 */
async function openDirInFocus(path: string, force = false): Promise<void> {
  const page = currentPage();
  if (!page) return;
  if (page.kind === 'dir') {
    navigate(page.id, path);
    return;
  }
  const failed = (page.kind === 'editor' || page.kind === 'scratch') && !force ? await flushBeforeClose([page.id]) : [];
  if (failed.length) {
    askDiscard(failed, () => openDirInFocus(path, true));
    return;
  }
  replacePage(w(), page.id, makePage(path, false, pageDefaults()));
  renderAll();
  scheduleSave();
}

/** 已经切走的那块面板，列表到货后补一次选中：文件落到别处、或浮层里只定位时要「选中它」。 */
const pendingPick = new Map<string, string[]>();

/** 快捷搜索对文件按 ↵：只定位——进它所在目录并选中它，不打开。 */
async function revealFileInFocus(path: string): Promise<void> {
  const dir = parentOf(path);
  const name = baseName(path);
  await openDirInFocus(dir);
  const page = currentPage();
  if (!page || page.kind !== 'dir' || !samePath(page.path, dir)) return;
  // 列表还在读：挂着，等 onListingChanged 到货后补选中。
  if (!viewOf(page.id).loaded) {
    pendingPick.set(page.id, [name]);
    return;
  }
  pickEntries(page.id, [name]);
}

/** 选中这些条目并把第一条滚进视野：定位之后那一条得看得见。 */
function pickEntries(pageId: string, names: string[]): void {
  const page = pageOf(pageId);
  if (!page) return;
  const view = viewOf(pageId);
  const keys = visibleEntries(page, view).map((entry) => entrySelectKey(view, entry));
  const present = names.filter((name) => keys.includes(name));
  if (!present.length) return;
  view.sel = new Set(present);
  view.anchor = present[0];
  paintSelection(pageId);
  renderStatusBar();
  revealIndex(pageId, keys.indexOf(present[0]));
}

/** 快捷搜索把文件送到另一个位置：那个位置的目录里打开，列表到货后选中它。 */
function revealFileAt(path: string, where: 'split' | 'group'): void {
  const dir = parentOf(path);
  const page =
    where === 'split'
      ? splitToPathAction(w(), dir, pageDefaults(), 'row')
      : openPathInNewGroupAction(w(), dir, pageDefaults());
  if (!page) return;
  pendingPick.set(page.id, [baseName(path)]);
  renderAll();
}

/* ============================== 选择与打开 ============================== */

function findEntry(pageId: string, key: string): Entry | undefined {
  const page = pageOf(pageId);
  if (!page) return undefined;
  const view = viewOf(pageId);
  return visibleEntries(page, view).find((entry) => entrySelectKey(view, entry) === key);
}

/** 扩展名（小写、不含点）；没有就是空串。日志里只记类型，不记文件名。 */
function fileExt(name: string): string {
  const at = name.lastIndexOf('.');
  return at > 0 ? name.slice(at + 1).toLowerCase() : '';
}

function openEntry(pageId: string, name: string): void {
  const page = pageOf(pageId);
  const entry = findEntry(pageId, name);
  if (!page || !entry) return;
  const intoDir = (entry.kind === 'dir' && !entry.isBundle) || (entry.kind === 'symlink' && entry.targetIsDir);
  if (intoDir) {
    // 从搜索结果跳进某个目录 = 换回目录态；navigate 自己会先退出搜索并重建面板结构。
    navigate(pageId, entry.path);
    return;
  }
  // 「默认打开」：设置里放行的类型（或通配命中）直接进编辑页，其余交给系统默认应用。
  if (opensInEditor(entry.name, store.doubleClickEdit, store.doubleClickPatterns)) {
    openEditorAt(entry.path);
    return;
  }
  void ipc.openPath(entry.path).catch((error) => {
    const failure = toFsError(error);
    log.error('ui.open.path.fail', '打开失败', [['code', failure.code], ['ext', fileExt(entry.name)]]);
    toast(failure.message);
  });
}

/**
 * 分栏视图里点左边的栏：跳到那条分支。
 * 目录就进去（路径换成它）；文件进不去，就把路径换成它所在的那一栏再选中它——和列表里点它一样。
 */
function branchTo(pageId: string, colDir: string, name: string): void {
  const page = pageOf(pageId);
  if (!page || !isDirPage(page)) return;
  const entry = columnEntry(colDir, name);
  const target = entry ? branchDir(colDir, entry) : colDir;
  if (samePath(target, page.path)) return;
  navigate(pageId, target);
  if (target === colDir) selectEntry(pageId, name, {});
}

function selectEntry(pageId: string, name: string, modifiers: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean }): void {
  const page = pageOf(pageId);
  if (!page) return;
  const view = viewOf(pageId);
  const names = visibleEntries(page, view).map((entry) => entrySelectKey(view, entry));
  const anchor = view.anchor;
  if (modifiers.shiftKey && anchor && names.includes(anchor)) {
    const a = names.indexOf(anchor);
    const b = names.indexOf(name);
    const [start, end] = a < b ? [a, b] : [b, a];
    view.sel = new Set(names.slice(start, end + 1));
  } else if (modifiers.metaKey || modifiers.ctrlKey) {
    if (view.sel.has(name)) view.sel.delete(name);
    else view.sel.add(name);
    view.anchor = name;
  } else {
    view.sel = new Set([name]);
    view.anchor = name;
  }
  paintSelection(pageId);
  renderStatusBar();
}

function clearSelection(pageId: string): void {
  const view = viewOf(pageId);
  if (!view.sel.size) return;
  view.sel.clear();
  paintSelection(pageId);
  renderStatusBar();
}

/** ← 在列表视图里收起一层：收选中的展开目录，或收子行所属的父项并选回父行；没得收就不动。 */
function collapseSelection(pageId: string): void {
  const page = pageOf(pageId);
  const view = viewOf(pageId);
  if (!page || view.sel.size !== 1) return;
  const key = [...view.sel][0];
  const entry = findEntry(pageId, key);
  // 「是不是子行」参考 recs 这份渲染快照；取不到就说明不在当前展开树里，不动。
  const rec = entry ? view.nested?.recs.find((item) => item.entry === entry) : undefined;
  const next = entry && rec
    ? collapseOnLeft(view.expanded, key, parentOf(entry.path), rec.depth > 0, page.path)
    : undefined;
  if (!next) return;
  view.expanded = next.expanded;
  view.sel = new Set([next.sel]);
  view.anchor = next.sel;
  paintRows(pageId);
  const at = visibleEntries(page, view).findIndex((item) => entrySelectKey(view, item) === next.sel);
  if (at >= 0) revealIndex(pageId, at);
  renderStatusBar();
}

/** 把第 at 条滚到可见范围里，并记住滚动位置。 */
function revealIndex(pageId: string, at: number): void {
  const view = viewOf(pageId);
  const listEl = document.querySelector<HTMLElement>(`.list[data-list="${pageId}"]`);
  if (!listEl) return;
  if (pageOf(pageId)?.mode === 'icons' && !view.search) {
    // 图标块没有固定行高，直接量它自己在滚动容器里的位置。
    const tile = document.querySelector<HTMLElement>(`.list[data-list="${pageId}"] .rows`)?.children[at] as
      | HTMLElement
      | undefined;
    if (tile) {
      const top = tile.offsetTop;
      const bottom = top + tile.offsetHeight;
      if (top < listEl.scrollTop) listEl.scrollTop = top;
      else if (bottom > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bottom - listEl.clientHeight;
    }
    view.scroll = listEl.scrollTop;
    return;
  }
  // 分栏的竖向滚动在每栏自己的 .colrows 上（.list 只管横向）：只滚当前栏，用行的实测位置。
  // 调用方都是「先画后滚」，重画时贴回的旧 scrollTop 已经就位，这里写入的才是本次的新值。
  // 搜索态的栏链换成普通行（行滚在 .list 上），没有 .col.cur，就落回下面的列表公式。
  const body = pageOf(pageId)?.mode === 'columns' ? listEl.querySelector<HTMLElement>('.col.cur .colrows') : null;
  const row = body?.querySelectorAll<HTMLElement>('.row')[at];
  if (body && row) {
    const top = body.scrollTop + row.getBoundingClientRect().top - body.getBoundingClientRect().top;
    body.scrollTop = revealScrollTop(body.scrollTop, top, row.offsetHeight, body.clientHeight);
    return;
  }
  const top = at * rowHeight() + HEAD_H;
  if (top < listEl.scrollTop + HEAD_H) listEl.scrollTop = Math.max(0, top - HEAD_H);
  else if (top + rowHeight() > listEl.scrollTop + listEl.clientHeight)
    listEl.scrollTop = top + rowHeight() - listEl.clientHeight;
  view.scroll = listEl.scrollTop;
}

/** 按行移动选中；`extend` 是从锚点扩选（⇧↑↓），锚点不动、另一端走。 */
function moveSelection(delta: number, extend = false): void {
  const pageId = w().focused;
  const page = pageOf(pageId);
  if (!page) return;
  const view = viewOf(pageId);
  const items = visibleEntries(page, view);
  if (!items.length) return;
  const names = items.map((entry) => entrySelectKey(view, entry));
  // 一遍扫出选中项的下标。按名字逐个 `indexOf` 是 O(n²)：⌘A 之后按一下方向键要卡上百毫秒。
  const picked: number[] = [];
  for (let i = 0; i < names.length; i += 1) if (view.sel.has(names[i])) picked.push(i);
  const anchor = view.anchor ? names.indexOf(view.anchor) : -1;
  // `picked` 天然升序，首尾就是最小与最大。
  const first = picked[0];
  const last = picked[picked.length - 1];
  let at: number;
  if (extend && anchor >= 0 && picked.length) {
    // 跟着锚点远端走：锚点是上界时扩到下界，反之扩到上界。
    const moving = anchor === first ? last : first;
    at = Math.max(0, Math.min(names.length - 1, moving + delta));
    const [from, to] = anchor <= at ? [anchor, at] : [at, anchor];
    view.sel = new Set(names.slice(from, to + 1));
  } else {
    const base = picked.length ? (delta > 0 ? last : first) : delta > 0 ? -1 : 0;
    at = Math.max(0, Math.min(names.length - 1, base + delta));
    view.sel = new Set([names[at]]);
    view.anchor = names[at];
  }
  paintSelection(pageId);
  revealIndex(pageId, at);
  renderStatusBar();
}

/** 图标视图（非搜索）走网格；搜索结果是列表，仍用按下标的移动。 */
function tilesMode(pageId: string): boolean {
  return pageOf(pageId)?.mode === 'icons' && !viewOf(pageId).search;
}

/** 图标视图当前的列数：直接读 CSS 网格排出来的轨道数，不按 clientWidth 手算。 */
function tileColumns(pageId: string): number {
  const rowsEl = document.querySelector<HTMLElement>(`.list[data-list="${pageId}"] .rows.tiles`);
  if (!rowsEl) return 1;
  const tracks = getComputedStyle(rowsEl).gridTemplateColumns;
  if (!tracks || tracks === 'none') return 1;
  return Math.max(1, tracks.trim().split(/\s+/).length);
}

/**
 * 图标视图按网格移动。↑↓ 换行列不变，←→ 按顺序挪一格；
 * ⇧ 扩选取锚点与目标围成的矩形块（列表 / 分栏仍走顺序区间）。
 */
function moveGrid(dRow: number, dCol: number, extend = false): void {
  const pageId = w().focused;
  const page = pageOf(pageId);
  if (!page) return;
  const view = viewOf(pageId);
  const items = visibleEntries(page, view);
  if (!items.length) return;
  const names = items.map((entry) => entrySelectKey(view, entry));
  const cols = tileColumns(pageId);
  const picked: number[] = [];
  for (let i = 0; i < names.length; i += 1) if (view.sel.has(names[i])) picked.push(i);
  const anchor = view.anchor ? names.indexOf(view.anchor) : -1;
  let at: number;
  if (extend && anchor >= 0 && picked.length) {
    // 矩形块里锚点是一个角，游走端在斜对的那个角；从它继续走，扩选才成块。
    const anchorRow = Math.floor(anchor / cols);
    const anchorCol = anchor % cols;
    const minRow = Math.floor(picked[0] / cols);
    const maxRow = Math.floor(picked[picked.length - 1] / cols);
    let minCol = cols;
    let maxCol = 0;
    for (const i of picked) {
      minCol = Math.min(minCol, i % cols);
      maxCol = Math.max(maxCol, i % cols);
    }
    const movingRow = anchorRow === minRow ? maxRow : minRow;
    const movingCol = anchorCol === minCol ? maxCol : minCol;
    const moving = Math.min(movingRow * cols + movingCol, names.length - 1);
    at = gridStep(moving, dRow, dCol, cols, names.length);
    view.sel = new Set(gridRect(anchor, at, cols, names.length).map((i) => names[i]));
  } else {
    const from = picked.length ? (dRow > 0 || dCol > 0 ? picked[picked.length - 1] : picked[0]) : 0;
    at = gridStep(from, dRow, dCol, cols, names.length);
    view.sel = new Set([names[at]]);
    view.anchor = names[at];
  }
  paintSelection(pageId);
  revealIndex(pageId, at);
  renderStatusBar();
}

/** Home / End：跳到首尾；按住 ⇧ 从锚点扩到首尾。 */
function selectEdge(which: 'first' | 'last', extend = false): void {
  const pageId = w().focused;
  const page = pageOf(pageId);
  if (!page) return;
  const view = viewOf(pageId);
  const names = visibleEntries(page, view).map((entry) => entrySelectKey(view, entry));
  if (!names.length) return;
  const at = which === 'first' ? 0 : names.length - 1;
  const anchor = view.anchor && names.includes(view.anchor) ? names.indexOf(view.anchor) : -1;
  if (extend && anchor >= 0) {
    const [from, to] = anchor <= at ? [anchor, at] : [at, anchor];
    view.sel = new Set(names.slice(from, to + 1));
  } else {
    view.sel = new Set([names[at]]);
    view.anchor = names[at];
  }
  paintSelection(pageId);
  revealIndex(pageId, at);
  renderStatusBar();
}

/** ⌘A：「编辑 › 全选」与按键两条入口都只走这里，判据收在 runSelectAll 一处。 */
function selectAll(pageId: string): void {
  const page = pageOf(pageId);
  runSelectAll(page ? selectAllTargets(page, viewOf(pageId)) : null, {
    clearTextSelection: () => window.getSelection()?.removeAllRanges(),
    selectEntries: (names) => {
      const view = viewOf(pageId);
      view.sel = new Set(names);
      view.anchor = names[0];
      paintSelection(pageId);
      renderStatusBar();
    },
    // 结果页 / 文档页 / 会话页 / 设置页没有列表：整块正文交回 WebView 全选。
    selectWholePage: () => selectPaneText(pageId),
  });
}

/** 正文落点的挑选顺序：越具体的越前（对照态没有 .result-text，只有两块 .result-scroll，选原文那侧）。 */
const PANE_TEXT_SCOPES = ['.result-text', '.result-scroll', '.setbody', '.chat', '.sessbody'];

/** 把焦点面板的整块正文选成一段 Selection：只圈正文，不带侧面栏与面板头。 */
function selectPaneText(pageId: string): void {
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(pageId)}"]`);
  const scope = pane && PANE_TEXT_SCOPES.map((css) => pane.querySelector<HTMLElement>(css)).find(Boolean);
  const selection = window.getSelection();
  if (!scope || !selection) return;
  const range = document.createRange();
  range.selectNodeContents(scope);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** 键入定位：连打几个字符就在当前面板里跳到以它开头的一条（600ms 之后重新计数）。 */
const typeahead = createTypeahead(600);

function typeSelect(pageId: string, key: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  const view = viewOf(pageId);
  const rows = visibleEntries(page, view);
  const current = view.sel.size ? rows.findIndex((entry) => entrySelectKey(view, entry) === view.anchor) : -1;
  const at = typeahead.key(key, rows.map((entry) => entry.name), current, Date.now());
  if (at < 0) return;
  selectEntry(pageId, entrySelectKey(view, rows[at]), {});
  revealIndex(pageId, at);
}

/**
 * 空格预览：预览当前选中项；同一个文件再按一次关掉，换了文件就换成新的。
 * 开的是系统 Quick Look（另一个进程），前端只作缓存；面板有没有关掉以 Rust 侧的 pid 为准。
 */
let previewPath: string | null = null;
let previewPid: number | null = null;

function closePreview(): void {
  previewPath = null;
  previewPid = null;
  void ipc.previewClose().catch(() => {});
}

function openPreview(path: string): Promise<void> {
  previewPath = null;
  previewPid = null;
  return ipc
    .preview(path)
    .then((pid) => {
      previewPath = path;
      previewPid = pid;
    })
    .catch((error: unknown) => {
      previewPath = null;
      previewPid = null;
      toast(toFsError(error).message);
    });
}

async function togglePreview(pageId: string): Promise<void> {
  const name = firstName(pageId);
  const entry = name ? findEntry(pageId, name) : undefined;
  if (!entry) return;
  // 先问一次存活：Esc 关掉面板后前端没收到事件 / 事件还没到时，不能当成还开着。
  const pid = await ipc.previewPid().catch(() => null);
  if (previewAction(entry.path, previewPath, pid, previewPid) === 'close') {
    closePreview();
    return;
  }
  // 换了文件：Rust 的 show 会先关掉上一扇，这里只管开新的。
  await openPreview(entry.path);
}

/** 选中项的绝对路径：条目自带 path，搜索态也不会和面板目录拼错。 */
function selectionPaths(pageId: string): string[] {
  const page = pageOf(pageId);
  if (!page) return [];
  return selectedEntries(page, viewOf(pageId)).map((entry) => entry.path);
}

function firstName(pageId: string): string | null {
  const page = pageOf(pageId);
  const view = viewOf(pageId);
  if (!page || !view.sel.size) return null;
  const names = new Set(visibleEntries(page, view).map((entry) => entrySelectKey(view, entry)));
  for (const name of view.sel) if (names.has(name)) return name;
  return null;
}

/* ============================== 面板与标签 ============================== */

function setPaneFocus(pageId: string): void {
  const target = w();
  if (!isDisplayed(target, pageId) || target.focused === pageId) return;
  setFocus(target, pageId);
  // 撑满着的时候点了同区另一块（侧栏里那枚藏着的标签）：撑满跟着焦点走，别让人对着空气敲键盘。
  if (moveMaximize(pageId)) renderPanes();
  paintFocus();
  renderSidebar();
  renderStatusBar();
  scheduleSave();
}

function splitFocused(dir: 'row' | 'col'): void {
  const solo = currentPage();
  if (isSoloPage(solo)) {
    toast(t('{label}页独占一个面板区，不能在这里分栏', { label: solo ? shellPageName(solo) : '' }));
    return;
  }
  if (!splitFocusedAction(w(), dir)) return;
  renderAll();
}

/** 在当前面板区切一块面板装一个新目录（目录行右键「在右侧/下方分栏中打开」）。 */
function splitToPathAt(path: string, dir: 'row' | 'col'): void {
  if (!splitToPathAction(w(), path, pageDefaults(), dir)) return;
  renderAll();
}

/**
 * 打开编辑页：换那块临时编辑器的文件（它在别的面板区就挪过来），或者新分一块。
 * 固定住的编辑器是另一枚标签，永远不动它——往里面塞别的文件等于偷偷取消它的固定；
 * 焦点被固定编辑器占着又必须开新文件时（它只开自己那个文件、不让位），换成目录页再去开。
 */
async function openEditorAt(path: string, force = false): Promise<void> {
  const current = shownEditor(w());
  const failed = !force && current && !current.pinned && current.path !== path ? await flushBeforeClose([current.id]) : [];
  if (failed.length) {
    askDiscard(failed, () => openEditorAt(path, true));
    return;
  }
  const opened = openEditorPage(w(), path, defaultEditorMode(path));
  // 焦点被固定编辑页占着：它不让位，这块面板换成文件所在的目录，文件落到另一块（或新分的那块）编辑器里。
  if (opened.blocked) {
    const focused = focusedPage(w());
    if (focused) replacePage(w(), focused.id, makePage(parentOf(path), false, pageDefaults()));
  }
  const { page, created } = opened.blocked ? openEditorPage(w(), path, defaultEditorMode(path)) : opened;
  // 设置开着就撑满：每次打开都算——同区已开着时换文件复用那一块，也算一次打开。
  if (store.editorMaximize) ensureMaximized(page.id);
  // 复用那一块时，里面可能还开着上一个文件；同一个文件就不重读——重读会把撤销栈和光标清掉。
  const before = created ? undefined : editorViewState(page)?.path;
  renderAll();
  if (created) return;
  if (before !== path) void loadEditor(page.id, path, true);
  else flushEditor(page.id);
}

/** 补存没写成：告诉用户是哪一份，并留一个「明确放弃」的出口（不然那枚标签就关不掉了）。 */
function askDiscard(failed: readonly { path: string }[], run: () => void): void {
  const names = failed.map((item) => baseName(item.path)).filter(Boolean).join(t('、'));
  toast(names ? t('「{names}」还没存上，先处理存盘问题再关', { names }) : t('还有文件没存上，先处理存盘问题再继续'), {
    label: t('放弃修改'),
    run,
  });
}

/** ⌘↵ / 菜单「用 Bay 编辑」：只认单选、只认文本类。 */
function editSelected(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || !isDirPage(page)) return;
  const picked = selectedEntries(page, viewOf(pageId));
  if (!picked.length) {
    toast(t('先选一个文件，再按 ⌘↵'));
    return;
  }
  if (picked.length > 1) {
    toast(t('多选不开编辑面板：一次只开一个文件'));
    return;
  }
  const entry = picked[0];
  if (isDirEntry(entry)) {
    toast(t('目录不能在编辑面板里打开'));
    return;
  }
  if (!canEditText(entry.name, store.doubleClickEdit, store.doubleClickPatterns)) {
    toast(t('「{name}」不是文本文件，⌘↵ 只开能编辑的', { name: entry.name }));
    return;
  }
  openEditorAt(entry.path);
}

/** 目录行右键「在新面板区中打开」：新面板区里只有这个目录的临时标签。 */
function openInNewGroupAt(path: string): void {
  if (!openPathInNewGroupAction(w(), path, pageDefaults())) return;
  renderAll();
}

/**
 * 编辑页里点开一个本地链接：文本进新面板区的编辑页（不动手上这份），目录单开一块，
 * 其它文件交给系统默认应用。找不到就只提示——链接是正文写的，不替它猜。
 */
function openLocalLink(path: string): void {
  void (async () => {
    if (!(await ipc.pathExists(path).catch(() => false))) {
      toast(t('找不到文件：{path}', { path }));
      return;
    }
    if (await ipc.isDir(path).catch(() => false)) {
      openInNewGroupAt(path);
      return;
    }
    if (canEditText(baseName(path), store.doubleClickEdit, store.doubleClickPatterns)) {
      // 同一个文件已经开着就切过去，别再新开一块。
      const shown = w().pages.find((page) => page.kind === 'editor' && page.path === path);
      if (shown) {
        openTabAction(w(), shown.id);
        renderAll();
        return;
      }
      newGroupAction(w(), makeEditorPage(path, defaultEditorMode(path)));
      renderAll();
      return;
    }
    void ipc.openPath(path).catch((error) => toast(toFsError(error).message));
  })();
}

/**
 * 外部打开（Finder「打开方式」/ 其它应用「在访达中显示」、拖到 Dock 图标、`open -a Bay <路径>`、
 * 命令行 `Bay <路径>`）：目录开一块新面板区；能编辑的文本（Markdown 等，判据与「用 Bay 编辑」
 * 同一处）直接进编辑页；其余文件打开所在目录并选中它，同一目录的多条合成一块面板区多选。
 */
async function openFromOutside(): Promise<void> {
  const paths = await ipc.openPaths().catch(() => []);
  const picks = new Map<string, string[]>();
  for (const path of paths) {
    if (await ipc.isDir(path).catch(() => false)) {
      openInNewGroupAt(path);
      continue;
    }
    if (canEditText(baseName(path), store.doubleClickEdit, store.doubleClickPatterns)) {
      await openEditorAt(path);
      continue;
    }
    const dir = parentOf(path);
    const names = picks.get(dir) ?? [];
    names.push(baseName(path));
    picks.set(dir, names);
  }
  let opened = false;
  for (const [dir, names] of picks) {
    const page = openPathInNewGroupAction(w(), dir, pageDefaults());
    if (!page) continue;
    pendingPick.set(page.id, names);
    opened = true;
  }
  if (opened) renderAll();
}

/**
 * 侧栏末尾的「+」/⌘T：按设置里的模式造页面，插在当前面板区之后并切过去。
 * 任何页面上都能新建；拿不到目录（焦点不是目录页 / 自定义路径为空或不可用）就落欢迎页——它是兜底。
 */
async function newGroup(): Promise<void> {
  const current = currentPage();
  let page: Page;
  let note = '';
  switch (store.newGroupMode) {
    case 'agent':
      page = makeAgentPage();
      break;
    case 'welcome':
      page = makeWelcomePage();
      break;
    case 'home':
      page = makePage(store.home, false, pageDefaults());
      break;
    case 'path': {
      const target = store.newGroupPath;
      if (!target) page = makeWelcomePage();
      else if (await ipc.isDir(target).catch(() => false)) page = makePage(target, false, pageDefaults());
      else {
        page = makeWelcomePage();
        note = t('自定义路径不可用，打开欢迎页');
      }
      break;
    }
    default:
      page = current && isDirPage(current) ? clonePage(current) : makeWelcomePage();
  }
  newGroupAction(w(), page);
  renderAll();
  if (note) toast(note);
  // 别替人聚焦欢迎页的输入框：那个框一拿到焦点就转交 ⇧⇧ 浮层，自动聚焦就等于「新建即弹搜索」。
}

/**
 * 点侧栏标签：同区只切焦点，别区整块切过去，关掉的固定标签给它新建一个只有它的面板区。
 * 固定编辑页也一样——它就是一页编辑器，关掉再点回来装的还是固定时那个文件（pinPath）。
 */
function openTab(pageId: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  const wasFocused = w().focused === pageId;
  const action = openTabAction(w(), pageId);
  if (!action) return;
  if (!wasFocused) closePreview();
  if (action === 'focus') {
    paintFocus();
    renderSidebar();
    renderStatusBar();
    scheduleSave();
    return;
  }
  renderAll();

}

/** ⌘⇧T：按关闭的逆序恢复最近关掉的标签；空栈静默不动。 */
function reopenClosedTab(): void {
  const page = reopenClosedTabAction(w());
  if (!page) return;
  renderAll();
  toast(t('已恢复「{name}」', { name: pageLocation(page) }));
}

/** ⋯（现在是齿轮）/⌘,：设置页已打开就切过去聚焦，否则新建一个只装它的面板区。 */
function openSettings(): void {
  openSettingsAction(w());
  renderAll();
}

/** 侧栏底栏 / ⌘⇧A：会话页已打开就切过去聚焦，否则新建一个只装它的面板区。 */
function openSessionsPage(): void {
  openSessionsAction(w());
  renderAll();
}

/** 帮助 / 更新日志：各至多一块，已打开就切过去。 */
function openDocPage(doc: DocId): void {
  openDocAction(w(), doc);
  renderAll();
}

/* ============================== 便签 ============================== */

/** 正在开的那一次：连按两下 ⌥⌘N 时第二下等第一下，而不是叠着跑两遍。 */
let openingScratch: Promise<void> | null = null;

/**
 * ⌥⌘N：全应用一张便签。打开总落在当前面板区：已在当前区就聚焦，
 * 在别的面板区就整页搬过来（旧面板关掉，旧区空了收掉）；没有就在当前区开一块。
 * 跨工作区仍是切到它所在的工作区（页面按工作区归属），切过去后再按上面的规则落位。
 */
function openScratchPage(): Promise<void> {
  if (!openingScratch) {
    openingScratch = (async () => {
      closeScratchSave();
      for (const [index, workspace] of store.workspaces.entries()) {
        const page = workspace.pages.find((item) => item.kind === 'scratch');
        if (!page) continue;
        if (index !== store.wsIndex) switchWorkspace(index);
        const opened = openScratch(w(), page.scratchType ?? 'md', page.editorMode ?? 'edit');
        renderAll();
        focusEditor(opened.page.id);
        return;
      }
      const paper = await loadScratch();
      const type = isScratchType(paper.type) ? paper.type : SCRATCH_DEFAULT_TYPE;
      const opened = openScratch(w(), type, 'edit');
      renderAll();
      focusEditor(opened.page.id);
    })().finally(() => {
      openingScratch = null;
    });
  }
  return openingScratch;
}

/* ============================== Hosts ============================== */

/** 正在开的那一次：连点两下工具箱时第二下等第一下。 */
let openingHosts: Promise<void> | null = null;

/**
 * 工具箱 / Hosts 页：全应用一张，打开总落在当前面板区（规则同便签）。
 * 分组与系统状态先读上来，页一出现就能显示「待应用 / 已生效」，而不是先闪一帧空卡。
 */
function openHostsPage(): Promise<void> {
  if (!openingHosts) {
    openingHosts = (async () => {
      await ensureHostsLoaded();
      for (const [index, workspace] of store.workspaces.entries()) {
        const page = workspace.pages.find((item) => item.kind === 'hosts');
        if (!page) continue;
        if (index !== store.wsIndex) switchWorkspace(index);
        openHosts(w());
        renderAll();
        return;
      }
      openHosts(w());
      renderAll();
    })().finally(() => {
      openingHosts = null;
    });
  }
  return openingHosts;
}

/** 正在开的那一次 Shell 页：与 Hosts 同一条单例路径，先扫一遍再画。 */
let openingShell: Promise<void> | null = null;

function openShellPage(): Promise<void> {
  if (!openingShell) {
    openingShell = (async () => {
      // 重新打开时刷一次磁盘（外部可能改过）；有未保存改动就不刷，别把人写了一半的行冲掉。
      await ensureShellLoaded(!shellDirty());
      for (const [index, workspace] of store.workspaces.entries()) {
        const page = workspace.pages.find((item) => item.kind === 'shell');
        if (!page) continue;
        if (index !== store.wsIndex) switchWorkspace(index);
        openShell(w());
        renderAll();
        return;
      }
      openShell(w());
      renderAll();
    })().finally(() => {
      openingShell = null;
    });
  }
  return openingShell;
}

let scratchSaveEl: HTMLElement | null = null;
let scratchSaveOutside: ((event: MouseEvent) => void) | null = null;
let lastScratchDir = '';

/** 默认位置：便签旁边那块目录（优先上一次的焦点目录）→ 同组第一个目录 → 上次存过的位置 → 主目录。 */
function scratchSaveDir(workspace: Workspace): string {
  const prev = pageById(workspace, workspace.prevFocus);
  if (prev?.kind === 'dir') return prev.path;
  for (const page of workspace.pages) {
    if (page.kind === 'dir' && groupIndexOf(workspace, page.id) === workspace.activeGroup) return page.path;
  }
  return lastScratchDir || store.home;
}

function closeScratchSave(): void {
  if (scratchSaveOutside) {
    document.removeEventListener('mousedown', scratchSaveOutside, true);
    scratchSaveOutside = null;
  }
  scratchSaveEl?.remove();
  scratchSaveEl = null;
}

function scratchSaveError(message: string): void {
  const err = scratchSaveEl?.querySelector<HTMLElement>('[data-sc-err]');
  if (!err) return;
  err.textContent = message;
  err.hidden = false;
}

/** 便签存为文件：名字与位置都先给默认值、都让人确认——跟新建文件同一套习惯。 */
function openScratchSave(): void {
  const page = currentPage();
  if (!page || page.kind !== 'scratch') return;
  const text = editorText(page.id);
  if (!text.trim()) {
    toast(t('便签是空的，先粘贴点东西'));
    return;
  }
  closeScratchSave();
  const type = scratchTypeOf(page);
  const el = document.createElement('section');
  el.className = 'sc-save';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('存为文件'));
  el.innerHTML = `
    <h3>${esc(t('存为文件'))}</h3>
    <label><span>${esc(t('文件名'))}</span><input data-sc-name autocomplete="off" spellcheck="false"></label>
    <label><span>${esc(t('位置'))}</span><span class="sc-dirrow"><input data-sc-dir autocomplete="off" spellcheck="false"><button type="button" class="pick" data-sc-pick>${esc(t('选择…'))}</button></span></label>
    <p class="sc-hint">${esc(t('点「选择…」换位置。存好后便签会清空。'))}</p>
    <p class="sc-err" data-sc-err hidden></p>
    <div class="sc-acts"><button type="button" data-sc-cancel>${esc(t('取消'))}</button><button type="button" class="pri" data-sc-ok>${esc(t('存为文件'))}</button></div>`;
  document.body.appendChild(el);
  scratchSaveEl = el;
  const name = el.querySelector<HTMLInputElement>('[data-sc-name]')!;
  const dir = el.querySelector<HTMLInputElement>('[data-sc-dir]')!;
  name.value = scratchDefaultName(text, type);
  dir.value = pretty(scratchSaveDir(w()), store.home);
  void avoidScratchClash(name, type);
  // 存为文件是这一步唯一的焦点，落在窗口正中；贴边弹出容易跟面板内容抢视线。
  const width = 304;
  el.style.width = `${width}px`;
  el.style.left = `${Math.max(12, (window.innerWidth - width) / 2)}px`;
  el.style.top = `${Math.max(12, (window.innerHeight - el.offsetHeight) / 2)}px`;
  name.focus();
  name.select();
  el.querySelector('[data-sc-cancel]')?.addEventListener('click', () => closeScratchSave());
  el.querySelector('[data-sc-ok]')?.addEventListener('click', () => void submitScratchSave());
  el.querySelector('[data-sc-pick]')?.addEventListener('click', () => void pickScratchDir(type));
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submitScratchSave();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeScratchSave();
    }
  });
  scratchSaveOutside = (event: MouseEvent): void => {
    if (scratchSaveEl && !scratchSaveEl.contains(event.target as Node)) closeScratchSave();
  };
  document.addEventListener('mousedown', scratchSaveOutside, true);
}

/**
 * 预填的名字已经存在时换成一个不撞的：先用「便签 时间戳」，还撞就在扩展名前接 2、3……。
 * 查的是小卡此刻预填的那个位置；用户自己改过位置就以提交时那次校验为准（`write_text` 不覆盖）。
 */
async function avoidScratchClash(input: HTMLInputElement, type: ScratchType): Promise<void> {
  const el = scratchSaveEl;
  const wanted = input.value;
  const dir = expand(el?.querySelector<HTMLInputElement>('[data-sc-dir]')?.value.trim() ?? '', store.home);
  if (!dir.startsWith('/')) return;
  const folder = dir.replace(/\/+$/, '');
  const taken = (name: string): Promise<boolean> =>
    ipc.pathExists(`${folder}/${name}`).catch(() => false);
  if (!(await taken(wanted))) return;
  // 这一问的工夫里小卡关了，或者用户自己改了名字 / 位置，就别再动它。
  const live = scratchSaveEl;
  if (!live?.isConnected || input.value !== wanted) return;
  let candidate = scratchStampName(type);
  for (let n = 2; n < 100 && (await taken(candidate)); n++) {
    candidate = scratchStampName(type).replace(/(\.[^.]+)$/, ` ${n}$1`);
  }
  input.value = candidate;
  input.select();
}

/**
 * 位置栏的「选择…」：开系统目录面板挑一个文件夹，回填成路径；手打路径照旧可用。
 * 面板开着时小卡可能被关掉，回来了先认一遍它还挂在那儿没有。
 */
async function pickScratchDir(type: ScratchType): Promise<void> {
  const el = scratchSaveEl;
  const input = el?.querySelector<HTMLInputElement>('[data-sc-dir]');
  if (!el || !input) return;
  const start = expand(input.value.trim(), store.home);
  let picked: string | null;
  try {
    picked = await ipc.pickDirectory(start.startsWith('/') ? start : undefined);
  } catch (error) {
    scratchSaveError(toFsError(error).message);
    return;
  }
  if (!picked || !scratchSaveEl || scratchSaveEl !== el) return;
  input.value = pretty(picked, store.home);
  input.focus();
  // 换了位置，预填的名字要在新位置再查一次撞名。
  const name = el.querySelector<HTMLInputElement>('[data-sc-name]');
  if (name) void avoidScratchClash(name, type);
}

async function submitScratchSave(): Promise<void> {
  const page = currentPage();
  const el = scratchSaveEl;
  if (!page || page.kind !== 'scratch' || !el) return;
  const name = el.querySelector<HTMLInputElement>('[data-sc-name]')?.value.trim() ?? '';
  const rawDir = el.querySelector<HTMLInputElement>('[data-sc-dir]')?.value.trim() ?? '';
  const bad = badFileName(name);
  if (bad) return scratchSaveError(bad);
  const dir = expand(rawDir, store.home);
  if (!dir.startsWith('/')) return scratchSaveError(t('位置要写绝对路径'));
  if (!(await ipc.isDir(dir).catch(() => false))) return scratchSaveError(t('目标目录不存在'));
  const target = `${dir.replace(/\/+$/, '')}/${name}`;
  try {
    await ipc.writeText(target, editorText(page.id));
  } catch (error) {
    const failure = toFsError(error);
    scratchSaveError(failure.code === 'busy' ? t('同名文件已存在，换个名字') : failure.message);
    return;
  }
  lastScratchDir = dir;
  clearScratch(page.id);
  closeScratchSave();
  renderAll();
  focusEditor(page.id);
  toast(t('已存为 {path}', { path: pretty(target, store.home) }), {
    label: t('在 Finder 中显示'),
    run: () => void ipc.reveal(target).catch(() => {}),
  });
}

/** 换一张：清空但要给一条退路（正文已经存进 store 了，撤销再写回去）。 */
function freshScratch(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.kind !== 'scratch') return;
  const back = editorText(pageId);
  if (!back.trim()) {
    toast(t('已经是新的一张了'));
    return;
  }
  clearScratch(pageId);
  renderAll();
  focusEditor(pageId);
  toast(t('已换一张新便签'), {
    label: t('撤销'),
    run: () => {
      writeScratch(pageId, back);
      renderAll();
      focusEditor(pageId);
    },
  });
}

/** 类型菜单：当前项打勾，换完正文不动，只换高亮 / 可用动作 / 存盘扩展名。 */
function openScratchTypeMenu(anchor: HTMLElement, page: Page): void {
  const rect = anchor.getBoundingClientRect();
  const current = page.scratchType ?? 'md';
  const entries: MenuEntry[] = SCRATCH_TYPES.map((meta) => ({
    label: scratchLabel(meta.id),
    hint: `.${meta.ext}`,
    check: meta.id === current,
    act: () => {
      setScratchType(page.id, meta.id);
      renderAll();
      focusEditor(page.id);
      toast(
        t('类型：{name} · 存为文件时用 .{ext}', {
          name: scratchLabel(meta.id),
          ext: scratchMeta(meta.id).ext,
        }),
      );
    },
  }));
  showMenu(rect.left - 10, rect.bottom + 5, entries, t('换便签类型'));
}

/** 结构性改动（关标签、关面板区、删工作区）之后清一次：页面没了，它的目录缓存、对话与结果一起走。 */
function prunePages(): void {
  closeScratchSave();
  pruneDeadListings();
  const alive = alivePageIds();
  // 会话页那一行可能在别处被关掉了：等着确认删除的 id 不存在了就别再挂着。
  if (pendingSessionDelete() && !alive.has(pendingSessionDelete() ?? '')) setPendingSessionDelete(null);
  forgetConversationsExcept(alive);
  forgetResultsExcept(alive);
  pruneEditors(new Set(alive));
  stopOrphanedAgent();
}

/**
 * 一条命令没有面板再用了，就把它的进程收掉。连接与 ACP 会话跟着进程走、不跟页面走，
 * 留着它只会白占内存——界面上已经没有地方显示那份对话了。
 */
function stopOrphanedAgent(): void {
  const used = new Set<string>();
  for (const page of agentPages()) {
    const command = pageAgent(page);
    if (command) used.add(command);
  }
  for (const command of agentCommands()) {
    if (used.has(command)) continue;
    const runtime = agentRuntimeOf(command);
    if (!runtime.connected && !runtime.connecting) continue;
    void ipc.agentStop(command).catch(() => {});
    // 排队没发出去的轮次跟着作废：卡片已经随对话删掉，接着喂只会回「agent 未启动」。
    clearTurns(command);
    setAgentRuntime(command, {
      connected: false,
      connecting: false,
      name: '',
      config: [],
      commands: [],
      authMethods: [],
      sessionError: null,
      error: '',
      dir: '',
    });
  }
}

async function closeTab(pageId: string, force = false): Promise<void> {
  const failed = force ? [] : await flushBeforeClose([pageId]);
  if (failed.length) {
    askDiscard(failed, () => closeTab(pageId, true));
    return;
  }
  const closing = pageOf(pageId);
  const result = closePageAction(w(), pageId, store.home);
  if (!result) return;
  closePreview();
  // 用户亲手关掉结果面板：本会话别再自动把它弹回来，否则关不掉。
  if (closing?.kind === 'translation') markResultClosed();
  // 固定标签在关闭时已复位到固定路径；目录缓存、选择与过滤也一起清，重新打开按固定路径重列。
  if (result.removedPage.pinned) resetPageView(pageId);
  prunePages();
  renderAll();
  const message = closeMessage(result);
  if (message) toast(message);
}

/** 用户关过结果面板：所有 Agent 面板都别再自动打开（会话只有一份，口径一致）。 */
function markResultClosed(): void {
  for (const page of w().pages) {
    if (page.kind === 'agent') conversationOf(page.id).userClosed = true;
  }
}

function closeMessage(result: CloseResult): string {
  // 关标签本身看得见；只有「一个标签都不剩，自动开了 home」需要说一声。
  return result.homeOpened ? t('已关闭最后一个标签，打开了 home') : '';
}

/* ---- 会话页：跳过去 / 删掉 / 新开一块 ---- */

/** 会话页的一行：切到它所在的工作区与面板区，焦点直接落在那块 Agent 面板上。 */
function revealSession(pageId: string): void {
  for (let i = 0; i < store.workspaces.length; i++) {
    const target = store.workspaces[i];
    const index = groupIndexOf(target, pageId);
    if (index < 0) continue;
    if (i !== store.wsIndex) store.wsIndex = i;
    activateGroup(target, index, pageId);
    // 撑满着的时候跳过去：撑满跟着焦点走，免得人对着被藏起来的那一块找。
    moveMaximize(pageId);
    renderAll();
    return;
  }
}

/**
 * 删一行会话：先停这一轮（否则增量会往一块已经关掉的面板里写），再关那块面板。
 * 对话存档跟着页面走（`prunePages` → `forgetConversationsExcept`），不用在这里另删一次。
 */
async function deleteSession(pageId: string): Promise<void> {
  const target = store.workspaces.find((workspace) => pageById(workspace, pageId) !== undefined);
  const page = target ? pageById(target, pageId) : undefined;
  if (!target || page?.kind !== 'agent') return;
  setPendingSessionDelete(null);
  const command = pageAgent(page);
  const turn = runningRequestId(command);
  if (turn && pageIdOfCard(turn) === pageId) await stopTurn(command);
  if (!closePageAction(target, pageId, store.home)) return;
  prunePages();
  renderAll();
  toast(t('已删除会话，那块面板也关了'));
}

/** 会话页的「新会话」：新开一个只装 Agent 面板的面板区并跟过去；这块面板要的 agent 顺手拉起来。 */
function openNewSession(): void {
  const page = newGroupAction(w(), makeAgentPage());
  renderAll();
  if (pageAgent(page)) void ensureAgent(page);
}

/** 面板头那枚 ⤢ / ⤡：撑满 / 恢复当前面板区（焦点已由点按落在这块面板上）。 */
function maximizePane(pageId: string): void {
  const restoring = maximizedPane() === pageId;
  toggleMaximize(pageId);
  if (reducedMotion()) {
    renderAll();
    return;
  }
  if (restoring) {
    // 先把完整分栏画出来，紧接着摆起始态（同一帧，不闪），下一帧再补间回真实比例。
    renderAll();
    animatePaneRestore(pageId);
    return;
  }
  // 先在现有分栏上补间到满，动画结束再重画成单面板。
  if (!animatePaneMaximize(pageId, renderAll)) renderAll();
}

/** 面板头 chip 上的「显示全部」：把同区其它面板放回来。 */
function showAllPanes(): void {
  const pageId = maximizedPane();
  clearMaximize();
  renderAll();
  if (pageId && !reducedMotion()) animatePaneRestore(pageId);
}

async function toSinglePaneAction(force = false): Promise<void> {
  const failed = force ? [] : await flushBeforeClose(null);
  if (failed.length) {
    askDiscard(failed, () => toSinglePaneAction(true));
    return;
  }
  const pinnedBefore = displayedIds(w()).filter((id) => pageOf(id)?.pinned);
  if (!toSinglePanel(w())) return;
  for (const id of pinnedBefore) if (!isOpen(w(), id)) resetPageView(id);
  prunePages();
  renderAll();
}

// 侧栏重画之后把改名输入框放回去：renderSidebar 每次整块换 innerHTML，输入框与它的监听都跟着旧节点走。
// 监听在 main() 里挂：模块顶层只取一次 #sbnav，启动顺序一变就绑不上。
function watchSidebarRename(): void {
  const nav = document.getElementById('sbnav');
  if (!nav) return;
  new MutationObserver(() => restorePinRename(nav)).observe(nav, { childList: true });
}

function pinTab(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.pinned) return;
  pinPage(w(), pageId);
  renderSidebar();
  scheduleSave();
}

function unpinTab(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || !page.pinned) return;
  // 卷标签跟着卷走：取消固定留不住（下次挂载还会回来），标签菜单里也不给这一项。
  if (page.origin === 'volume') return;
  // 取消固定一个默认标签＝关掉对应开关，由同步统一从所有工作区收走。
  const flag = page.origin === 'place' ? placeFlagFor(page.pinPath) : null;
  if (flag) {
    store[flag] = false;
    syncPlaceTabs();
    prunePages();
    scheduleSave();
    renderAll();
    toast(t('已从侧栏移除，可在设置「默认固定标签」里加回'));
    return;
  }
  unpinPage(w(), pageId);
  renderSidebar();
  scheduleSave();
}

/** 默认固定标签开关：改一个字段，所有工作区的标签跟着增删；被关掉的标签可能占着面板区，整窗重画。 */
function togglePlaceTab(key: PlaceFlag): void {
  store[key] = !store[key];
  syncPlaceTabs();
  prunePages();
  scheduleSave();
  renderAll();
}

/**
 * 「固定到侧边栏」：文件夹与文件同一套去重与复用，只是文件先问一句它是不是文本——
 * 文件页就是编辑面板，能把二进制塞进去才有鬼。文本类按默认编辑态建。
 */
/** 拖进侧栏的落点：目标面板区 + 插到哪一行前（null = 块末尾）。 */
type PinAt = { group: number; before: string | null };

function pinPath(path: string, isFile = false, quiet = false, at?: PinAt): void {
  if (!path) return;
  const text = isFile && canEditText(baseName(path), store.doubleClickEdit, store.doubleClickPatterns);
  // 整批拖进来的文件夹一条都不是文件：不刷屏，固定完自然看得见。
  if (isFile && !text && !quiet) {
    toast(t('只固定文本类文件：「{name}」交给系统默认应用打开', { name: baseName(path) }));
    return;
  }
  if (at) {
    pinPathTo(w(), path, at.group, at.before, pageDefaults(), text ? defaultEditorMode(path) : undefined);
  } else {
    pinPathAction(w(), path, pageDefaults(), text ? defaultEditorMode(path) : undefined);
  }
  renderSidebar();
  // 新固定进来的那一行做一次 2px 上浮淡入：拖进侧栏松手看得出它落在哪。
  const page = w().pages.find((item) => item.pinned && item.pinPath === path);
  const row = page ? document.querySelector<HTMLElement>(`.page-item[data-page="${CSS.escape(page.id)}"]`) : null;
  if (row) {
    row.classList.add('enter');
    window.setTimeout(() => row.classList.remove('enter'), 260);
  }
  scheduleSave();
}

/** 右键固定标签 →「重命名」：就地输入；清空回默认名（固定路径末段），不改固定路径。 */
function startPinRename(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || !page.pinned || (page.kind !== 'dir' && page.kind !== 'editor')) return;
  // 行内输入要看得见：收起态先展开侧栏（窄轨里只有图标，没有行可改）。
  if (store.rail) {
    store.rail = false;
    renderAll();
  }
  const row = document.querySelector<HTMLElement>(`.page-item[data-page="${CSS.escape(pageId)}"]`);
  const nm = row?.querySelector<HTMLElement>('.nm');
  if (!nm) return;
  // 正在改名的那一枚记在模块级：侧栏整块重画时按它把输入框画回去（hooks.pinRename），
  // 所以这儿只要写下状态再重画一次，输入框和它的监听都由 restorePinRename 统一挂。
  renaming = { pageId, value: page.pinName ?? baseName(page.pinPath) };
  renderSidebar();
  const input = document.querySelector<HTMLInputElement>(`input.ren[data-renpin="${CSS.escape(pageId)}"]`);
  input?.focus();
  input?.select();
}

/** 一个输入框只挂一次监听：重画换掉节点，旧节点连着监听一起丢，新的这一枚重新挂。 */
const wiredPinRename = new WeakSet<HTMLInputElement>();

/** 改名的收尾键：Enter 存、Esc 弃、失焦也存；点输入框别冒到列表上把行换成打开。 */
function wirePinRename(input: HTMLInputElement, page: Page): void {
  if (wiredPinRename.has(input)) return;
  wiredPinRename.add(input);
  input.addEventListener('input', () => {
    if (renaming) renaming.value = input.value;
  });
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      commitPinRename(page, input.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      renaming = null;
      renderSidebar();
    }
  });
  input.addEventListener('click', (event) => event.stopPropagation());
  input.addEventListener('blur', () => commitPinRename(page, input.value));
}

/**
 * 侧栏重画之后把改名输入框接上监听（nav 与窄轨浮层各一份）。
 * 重画时 sidebar 已经按 `renaming` 把输入框画进 HTML 了，这里只给现成那枚挂监听，
 * 不再重建——重建会把已经敲进去的光标位置和选中都换掉。漂移行不画输入框，才在这里补建。
 */
function restorePinRename(nav: HTMLElement): void {
  if (!renaming) return;
  const page = pageOf(renaming.pageId);
  // 标签没了 / 不再固定了：改名随它结束，不带未存的改动。
  if (!page || !page.pinned) {
    renaming = null;
    return;
  }
  for (const host of [nav, document.getElementById('sbpeekscroll')]) {
    const nm = host?.querySelector<HTMLElement>(`.page-item[data-page="${CSS.escape(page.id)}"] .nm`);
    if (!nm) continue;
    const existing = nm.querySelector<HTMLInputElement>('input.ren');
    if (existing) {
      wirePinRename(existing, page);
      continue;
    }
    const hadFocus = document.activeElement instanceof HTMLInputElement && document.activeElement.dataset.renpin === page.id;
    const input = document.createElement('input');
    input.className = 'ren';
    input.dataset.renpin = page.id;
    input.value = renaming.value;
    input.spellcheck = false;
    nm.innerHTML = '';
    nm.appendChild(input);
    wirePinRename(input, page);
    if (hadFocus) {
      input.focus();
      input.select();
    }
  }
}

/** 改名收尾：存名字（清空回默认）并重画；`renaming` 先清空，重画才不会又把它放回去。 */
function commitPinRename(page: Page, raw: string): void {
  if (!renaming) return;
  renaming = null;
  const value = raw.trim();
  page.pinName = value && value !== baseName(page.pinPath) ? value : undefined;
  scheduleSave();
  renderSidebar();
}

function revealPath(path: string): void {
  void ipc.reveal(path).catch((error) => toast(toFsError(error).message));
}

/* ============================== 工作区 ============================== */

function switchWorkspace(index: number): void {
  if (index === store.wsIndex || !store.workspaces[index]) return;
  closePreview();
  store.wsIndex = index;
  // 上回留下的借位面板收掉：一个标签一块面板（换回这个工作区也一起清）。
  for (const workspace of store.workspaces) for (const page of detachPins(workspace)) resetPageView(page.id);
  renderAll();
}

/** ⌘1–9：按侧栏从上往下的组号切面板区，整块换内容；越界与当前项不动作。 */
function switchGroup(ordinal: number): void {
  const workspace = w();
  const index = groupOrder(workspace)[ordinal];
  if (index === undefined || index === workspace.activeGroup) return;
  closePreview();
  activateGroup(workspace, index);
  for (const page of detachPins(workspace)) resetPageView(page.id);
  renderAll();
}

/** ⌃Tab 浮层里的一行：一块面板区。焦点页优先取当前焦点，其余取组里第一块面板。 */
function tabSwitchRows(): TabSwitchRow[] {
  const workspace = w();
  const ordinals = new Map(groupOrder(workspace).map((index, at) => [index, at + 1]));
  return switcherOrder(workspace, recentGroups).map((index) => {
    const group = workspace.groups[index];
    const ids = L.paneIds(group.node);
    const focusId = index === workspace.activeGroup ? workspace.focused : ids[0];
    const page = pageById(workspace, focusId) ?? pageById(workspace, ids[0] ?? '');
    const ordinal = ordinals.get(index);
    return {
      index,
      color: group.color,
      ordinal: ordinal !== undefined && ordinal <= 9 ? ordinal : null,
      name: page ? pageName(page) : t('面板区 {n}', { n: index + 1 }),
      path: page ? pageLocation(page) : '',
      icon: page ? pageIcon(page) : I.folder,
      tabs: ids.length,
      current: index === workspace.activeGroup,
    };
  });
}

/** 浮层行里那行小字：目录 / 编辑页给路径，其余页面给说明。 */
function pageLocation(page: Page): string {
  if (page.kind === 'dir' || page.kind === 'editor') return pretty(page.path, store.home);
  if (page.kind === 'agent') return t('Agent 面板');
  return shellPageName(page);
}

/** 松开 ⌃ 后真正切过去：与 ⌘1–9 同一套换区收尾。 */
function activateSwitchedGroup(index: number): void {
  const workspace = w();
  if (index === workspace.activeGroup || !workspace.groups[index]) return;
  closePreview();
  activateGroup(workspace, index);
  for (const page of detachPins(workspace)) resetPageView(page.id);
  renderAll();
}

function newWorkspace(): void {
  const color = PALETTE[store.wsIndex % PALETTE.length];
  // 新工作区带同一套默认标签：主目录（关掉时就是第一个开着的默认标签）先打开，其余是关着的固定标签。
  const paths = defaultPlaceTabs().map((tab) => tab.path);
  const home = store.locHome && paths.includes(store.home) ? store.home : '';
  const workspace = makeWorkspace(
    t('工作区 {n}', { n: store.workspaces.length + 1 }),
    color,
    home ? [home, ...paths.filter((path) => path !== home)] : paths,
    [],
    pageDefaults(),
  );
  store.workspaces.push(workspace);
  store.wsIndex = store.workspaces.length - 1;
  syncPlaceTabs();
  renderAll();
  startWorkspaceRename();
}

function duplicateWorkspace(): void {
  const copy = duplicateWorkspaceAction(w());
  store.workspaces.splice(store.wsIndex + 1, 0, copy);
  store.wsIndex += 1;
  renderAll();
  toast(t('已复制为「{name}」', { name: copy.name }));
}

async function deleteWorkspace(force = false): Promise<void> {
  const failed = force ? [] : await flushBeforeClose(null);
  if (failed.length) {
    askDiscard(failed, () => deleteWorkspace(true));
    return;
  }
  if (store.workspaces.length <= 1) {
    toast(t('至少保留一个工作区'));
    return;
  }
  store.workspaces.splice(store.wsIndex, 1);
  if (store.wsIndex >= store.workspaces.length) store.wsIndex = store.workspaces.length - 1;
  // 整块工作区没了也是一次结构性删页：它的视图缓存、对话与独占的 agent 进程一起走。
  prunePages();
  renderAll();
  toast(t('工作区已删除'));
}

function startWorkspaceRename(): void {
  const nameEl = document.querySelector<HTMLElement>('.ws-name');
  if (!nameEl) return;
  const input = document.createElement('input');
  input.className = 'ren';
  input.value = w().name;
  input.style.fontWeight = '600';
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (save && value) w().name = value;
    renderSidebar();
    scheduleSave();
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
}

/* ============================== 文件操作 ============================== */

type OpMeta = {
  label: string;
  sources: string[];
  destDir?: string;
  renameAfter?: boolean;
  /** 原样留一份请求：撤销要靠它反推反向指令。 */
  op: OpRequest;
  /** 剪切粘贴成功之后清空剪贴板。 */
  clearsClipboard?: boolean;
  /** 从暂存区搬出去的那些：成功之后从暂存区里拿掉。 */
  clearsStaged?: string[];
  /** 撤销本身：不再入栈，完成提示也不加「完成」两个字。 */
  noUndo?: boolean;
  /** 操作收尾（成功、失败或没发出去）时回调，撤销靠它串行等待。 */
  onDone?: (done: OpDone | null) => void;
};

/** 撤销栈：每次成功操作压一条反向指令；不持久化（重启后旧路径多半已经没意义）。 */
let undoStack: UndoEntry[] = [];

const opMeta = new Map<string, OpMeta>();
/** 操作可能比 fs_op 回包更快结束，先把 done 存着，拿到 meta 后再收尾。 */
const earlyDone = new Map<string, OpDone>();

async function startOp(op: OpRequest, meta: OpMeta): Promise<void> {
  try {
    const { opId } = await ipc.fsOp(op);
    opMeta.set(opId, meta);
    // 进度可能先于回包到达，补上操作名与图标。
    if (taskOf(opTaskId(opId))) patchTask(opTaskId(opId), { title: meta.label, icon: opIcon(meta.op.kind) });
    const early = earlyDone.get(opId);
    if (early) {
      earlyDone.delete(opId);
      finishOp(early, meta);
    }
  } catch (error) {
    toast(toFsError(error).message);
    meta.onDone?.(null);
  }
}

/** 复制/移动选中的条目：targetId 由菜单指定，缺省用 F5/F6 的目标面板（prevFocus）。 */
function transferTo(moving: boolean, targetId?: string): void {
  const page = currentPage();
  if (!page) return;
  // 撑满时目标面板是藏着的：先把它们放回来，别把文件悄悄搬进看不见的面板。
  if (maximizedPane()) {
    clearMaximize();
    renderAll();
  }
  if (!isDirPage(page)) {
    toast(page.kind === 'settings' ? t('设置页没有文件可以搬运') : t('这块面板没有文件可以搬运'));
    return;
  }
  const id = targetId ?? transferTarget(w(), isTrashPage);
  if (!id) {
    toast(t('没有另一个面板可以接收'));
    return;
  }
  const targetPage = pageOf(id);
  const view = viewOf(page.id);
  if (!targetPage) return;
  if (!isDirPage(targetPage)) {
    toast(t('另一个面板没有目录'));
    return;
  }
  if (isTrashPage(targetPage)) {
    toast(t('废纸篓不能作为搬运目标'));
    return;
  }
  const sources = selectionPaths(page.id);
  if (!sources.length) {
    toast(t('先选中要搬运的项目'));
    return;
  }
  // 搜索结果可能来自别的目录：面板目录相同不代表源就在这个目录里。
  if (!view.search && samePath(page.path, targetPage.path)) {
    toast(t('两个面板是同一目录'));
    return;
  }
  for (const source of sources) {
    if (samePath(targetPage.path, source) || isWithin(targetPage.path, source)) {
      toast(t('不能把文件夹放进它自己内部'));
      return;
    }
  }
  const op: OpRequest = { kind: moving ? 'move' : 'copy', sources, destDir: targetPage.path, policy: store.conflict };
  void startOp(op, { label: moving ? t('移动') : t('复制'), sources, destDir: targetPage.path, op });
}

/** 一次剪贴板写入的序号：连续 ⌘C 时只让最后一次的结果落进状态。 */
let clipboardWriteSeq = 0;
let clipboardWritePending = false;

/** ⌘C / ⌘X：把焦点面板的选中项放进文件剪贴板，同时写进系统剪贴板（复制语义）。 */
function copySelection(mode: 'copy' | 'cut'): void {
  const page = currentPage();
  if (!page || page.kind !== 'dir') return;
  const paths = selectionPaths(page.id);
  if (!paths.length) {
    toast(t('先选中要搬运的项目'));
    return;
  }
  store.clipboard = { mode, paths, pbCount: store.systemClip?.changeCount ?? 0 };
  paintClipboard();
  renderStatusBar();
  toast(mode === 'cut' ? t('已剪切 {n} 项', { n: paths.length }) : t('已复制 {n} 项', { n: paths.length }));

  const seq = ++clipboardWriteSeq;
  clipboardWritePending = true;
  void ipc
    .clipboardWrite(paths)
    .then((snapshot) => {
      if (seq !== clipboardWriteSeq) return;
      clipboardWritePending = false;
      applySystemClip(snapshot);
      if (store.clipboard) store.clipboard = { ...store.clipboard, pbCount: snapshot.changeCount };
    })
    .catch(() => {
      if (seq !== clipboardWriteSeq) return;
      clipboardWritePending = false;
      // 写不进去：内部那份照用（用户刚复制的就是它），把 pbCount 对齐到当前系统计数，
      // 免得下一次轮询把它当成过期内容。
      const fallback = store.systemClip?.changeCount;
      if (store.clipboard && fallback !== undefined) {
        store.clipboard = { ...store.clipboard, pbCount: fallback };
      }
    });
}

/** 清空系统剪贴板：只在它仍是本应用写进去的那一份时调用（剪切粘贴成功后）。 */
function clearSystemClipboard(): void {
  const owned =
    !!store.clipboard &&
    !!store.systemClip &&
    store.clipboard.pbCount === store.systemClip.changeCount;
  store.clipboard = null;
  if (owned) {
    void ipc
      .clipboardWrite([])
      .then(applySystemClip)
      .catch(() => {});
  }
  paintClipboard();
  renderStatusBar();
}

/**
 * 便签上的粘贴：让 WebView 自己把剪贴板交给 CodeMirror（焦点、插入位置、换行、撤销栈都是它那套）。
 * 返回 false = 系统剪贴板里没有文字（比如只是一张图），调用方再说「便签只能贴文字」。
 */
function pasteTextIntoScratch(pageId: string): boolean {
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"]`);
  const host = pane?.querySelector<HTMLElement>('.ed-host');
  if (!host) return false;
  focusEditor(pageId);
  host.focus();
  return document.execCommand('paste');
}

/** ⌘V 在目录页：粘到焦点面板的当前目录。剪切到原目录直接拦下，复制到原目录交给 Rust 变「保留两者」。 */
async function pasteInto(): Promise<void> {
  const page = currentPage();
  // 便签是张纸：⌘V 落到光标处才算「贴」；目录页才是搬文件。
  if (page?.kind === 'scratch') {
    if (pasteTextIntoScratch(page.id)) return;
    toast(t('剪贴板里没有文字，便签只能贴文字'));
    return;
  }
  if (!page || page.kind !== 'dir') {
    toast(t('这一页没有目录可以粘贴'));
    return;
  }
  if (blockedByTrash(page, 'paste')) return;
  if (blockedBySearch(page.id, '粘贴')) return;
  // 系统剪贴板可能刚在别的应用里被改过：粘贴这一刻读一次，不吃轮询的旧快照。
  const fresh = await ipc.clipboardRead().catch(() => null);
  if (fresh) applySystemClip(fresh);
  const clip = effectiveClip(store.clipboard, store.systemClip);
  if (!clip) {
    toast(t('剪贴板里没有文件'));
    return;
  }
  const plan = pastePlan(clip, page.path);
  if ('blocked' in plan) {
    toast(t('已经在当前目录'));
    return;
  }
  const op: OpRequest = {
    kind: plan.kind,
    sources: plan.sources,
    destDir: page.path,
    policy: store.conflict,
  };
  void startOp(op, {
    label: plan.kind === 'move' ? t('移动') : t('复制'),
    sources: plan.sources,
    destDir: page.path,
    op,
    clearsClipboard: plan.clearsPasteboard,
  });
}

/* ============================== 暂存区 ============================== */

/** 入口行：点一下开 / 关卡片。空的时候不开——拖到入口行照样能存。 */
function toggleStage(): void {
  if (!store.staged.length) return;
  store.stageOpen = !store.stageOpen;
  renderStage();
}

/**
 * 存一批进暂存区：只记路径引用，不动文件。同路径不重复；
 * 「是不是目录」问一次后端，只为把图标挑对。
 */
async function stagePaths(paths: string[]): Promise<void> {
  const known = new Set(store.staged.map((item) => item.path));
  const fresh = [...new Set(paths)].filter((path) => !known.has(path));
  if (!fresh.length) {
    toast(t('已经在暂存区了'));
    return;
  }
  const refs = await Promise.all(
    fresh.map(async (path): Promise<StagedRef> => ({ path, dir: await ipc.isDir(path).catch(() => false) })),
  );
  // 等回包这段时间里可能又存过同一批：按最新列表再去一次重。
  const now = new Set(store.staged.map((item) => item.path));
  const add = refs.filter((item) => !now.has(item.path));
  if (!add.length) {
    toast(t('已经在暂存区了'));
    return;
  }
  const first = !store.staged.length;
  store.staged = stageAdd(store.staged, add).list;
  if (first) store.stageOpen = true;
  renderStage();
  toast(t('已存储 {n} 项到暂存区', { n: add.length }));
}

/** 行菜单「存储到暂存区」：焦点面板的选中项（搜索态下行身份是路径，`selectedEntries` 已经算好）。 */
function stageSelection(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.kind !== 'dir') return;
  const entries = selectedEntries(page, viewOf(pageId));
  if (entries.length) void stagePaths(entries.map((entry) => entry.path));
}

/** 从暂存区拿掉几条（不删磁盘上的文件）。 */
function unstagePaths(paths: string[]): void {
  store.staged = stageRemove(store.staged, paths);
  if (!store.staged.length) store.stageOpen = false;
  renderStage();
}

/** 卡片头部两枚按钮：整批复制 / 移动到焦点面板的目录。 */
function stageOut(mode: 'copy' | 'move', paths: string[]): void {
  const page = currentPage();
  if (!page || page.kind !== 'dir') {
    toast(t('这块面板没有目录'));
    return;
  }
  if (!paths.length) return;
  if (mode === 'move' && paths.every((path) => samePath(parentOf(path), page.path))) {
    toast(t('已经在当前目录'));
    return;
  }
  const op: OpRequest = { kind: mode, sources: paths, destDir: page.path, policy: store.conflict };
  void startOp(op, {
    label: mode === 'move' ? t('移动') : t('复制'),
    sources: paths,
    destDir: page.path,
    op,
    clearsStaged: mode === 'move' ? paths : undefined,
  });
}

/** changeCount 只会往上走：倒序到达的旧快照不许把快照退回去。 */
function applySystemClip(snapshot: { changeCount: number; paths: string[] }): void {
  if (store.systemClip && snapshot.changeCount < store.systemClip.changeCount) return;
  store.systemClip = snapshot;
}

/** 系统剪贴板变了：更新快照；内部那份的 changeCount 对不上就是过期，连剪切态一起清掉。 */
function onClipboardChanged(snapshot: { changeCount: number; paths: string[] }): void {
  applySystemClip(snapshot);
  // 自己的写入还在路上时不算过期：那次写入马上会把 changeCount 带回来。
  if (clipboardWritePending) return;
  if (store.clipboard && store.clipboard.pbCount !== snapshot.changeCount) {
    store.clipboard = null;
    paintClipboard();
    renderStatusBar();
  }
}

/** 编辑菜单的加速键：落到文件侧的那一半。文本侧由 Rust 沿响应链交给系统，不会走到这儿。 */
function onEditMenu(id: string): void {
  if (id === 'edit:copy') copySelection('copy');
  else if (id === 'edit:cut') copySelection('cut');
  else if (id === 'edit:paste') void pasteInto();
  else if (id === 'edit:undo') undoLast();
  // ⌘A 注册成了菜单项的 key equivalent，macOS 把它当作菜单动作，网页的 keydown 收不到：没有列表的
  // 页面（结果页 / 文档页 / 会话页 / 设置页）靠这一支才全选得上，否则菜单里永远挂着一个不生效的项。
  else if (id === 'edit:select-all') selectAll(w().focused);
}

/** 文件 / 显示里依赖目录页的项：在别的页面上点，只提示一句——菜单不为页面类型动态增删。 */
const APP_MENU_DIR_IDS = new Set([
  'app:new-folder',
  'app:new-file',
  'app:open',
  'app:open-terminal',
  'app:open-editor',
  'app:trash',
  'app:view-list',
  'app:view-icons',
  'app:view-columns',
  'app:sort-name',
  'app:sort-mtime',
  'app:sort-size',
  'app:sort-kind',
  'app:sort-asc',
  'app:sort-desc',
  'app:refresh',
  'app:hidden',
  'app:inspector',
  'app:split-row',
  'app:split-col',
]);

/** 系统菜单栏的 `app:` 项只是第二个入口：执行仍收口到 runMenu / runAction / 文档页。 */
function onAppMenu(id: string): void {
  const pageId = w().focused;
  if (APP_MENU_DIR_IDS.has(id) && pageOf(pageId)?.kind !== 'dir') {
    toast(t('当前页没有目录'));
    return;
  }
  switch (id) {
    case 'app:check-update':
      // 行为和设置页那行一样：检查结果仍显示在「更新状态」里，不弹窗。
      openSettings();
      setSettingsModule('data');
      handleUpdateAction('check');
      return;
    case 'app:changelog':
      openDocPage('changelog');
      // 这一页的正文就是 Release 说明；没查过就先查一次，空态只留给查失败。
      if (!releaseNotes().length) handleUpdateAction('check');
      return;
    case 'app:help':
      openDocPage('help');
      return;
    case 'app:new-folder':
      runAction('newFolder', pageId);
      return;
    case 'app:new-file':
      runAction('newFile', pageId);
      return;
    case 'app:new-group':
      runMenu('newGroup', undefined, pageId);
      return;
    case 'app:open':
      openFirst(pageId);
      return;
    case 'app:open-terminal':
      runAction('openTerminal', pageId);
      return;
    case 'app:open-editor':
      runAction('openEditor', pageId);
      return;
    case 'app:trash':
      runAction('trash', pageId);
      return;
    case 'app:close-tab':
      runMenu('closeTab', undefined, pageId);
      return;
    case 'app:view-list':
      runMenu('setView', 'list', pageId);
      return;
    case 'app:view-icons':
      runMenu('setView', 'icons', pageId);
      return;
    case 'app:view-columns':
      runMenu('setView', 'columns', pageId);
      return;
    case 'app:sort-name':
      runMenu('setSortKey', 'name', pageId);
      return;
    case 'app:sort-mtime':
      runMenu('setSortKey', 'mtime', pageId);
      return;
    case 'app:sort-size':
      runMenu('setSortKey', 'size', pageId);
      return;
    case 'app:sort-kind':
      runMenu('setSortKey', 'kind', pageId);
      return;
    case 'app:sort-asc':
      runMenu('setSortDir', '1', pageId);
      return;
    case 'app:sort-desc':
      runMenu('setSortDir', '-1', pageId);
      return;
    case 'app:refresh':
      runAction('refresh', pageId);
      return;
    case 'app:hidden':
      runAction('hidden', pageId);
      return;
    case 'app:inspector':
      runAction('inspector', pageId);
      return;
    case 'app:split-row':
      runAction('splitRow', pageId);
      return;
    case 'app:split-col':
      runAction('splitCol', pageId);
      return;
    case 'app:single':
      runMenu('single', undefined, pageId);
      return;
    case 'app:dark':
      runAction('toggleDark', pageId);
      return;
    default:
      return;
  }
}

/** 焦点进/出输入框时上报，菜单才知道 ⌘C / ⌘V 该给文本还是给文件。 */
let editingFocus = false;

function trackEditingFocus(): void {
  const sync = (): void => {
    const el = document.activeElement as HTMLElement | null;
    // 输入框还挂在文档里才算数：查找栏收起、面板重画会把聚焦的输入框直接移出 DOM，
    // 这时 WebKit 不补发 focusout，标记会一直停在 true 上，⌘C 从此只当复制文字。
    const editing = !!el && el.isConnected && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    if (editing === editingFocus) return;
    editingFocus = editing;
    void ipc.setEditingFocus(editing).catch(() => {});
  };
  document.addEventListener('focusin', sync, true);
  // focusout 时 activeElement 还没指向新目标，等一拍再算。
  document.addEventListener('focusout', () => window.setTimeout(sync, 0), true);
  // 但只有上面两条不够：任何一次点击 / 按键都照当前 DOM 重算一遍，别让标记卡死。
  document.addEventListener('pointerdown', () => window.setTimeout(sync, 0), true);
  document.addEventListener('keyup', sync, true);
}

/** 简介抽屉 / 状态栏 / 设置页的只读文字被框选时上报，⌘C 就知道该复制文字还是复制文件。 */
let textSelected = false;

function trackTextSelection(): void {
  const sync = (): void => {
    const selected = (window.getSelection()?.toString().trim().length ?? 0) > 0;
    if (selected === textSelected) return;
    textSelected = selected;
    void ipc.setTextSelection(selected).catch(() => {});
  };
  document.addEventListener('selectionchange', sync);
  // 框选一定以 mouseup 收尾；WkWebView 的 selectionchange 在只读文字上不一定报，靠这一手兜住。
  document.addEventListener('mouseup', sync);
}

/** ⌘Z / toast 上的「撤销」：把上一条反向指令按序当普通操作再跑一遍。失败的那条丢弃，还没跑的放回栈顶。 */
async function undoLast(): Promise<void> {
  const entry = undoStack.pop();
  if (!entry) {
    toast(t('没有可撤销的操作'));
    return;
  }
  const ops = Array.isArray(entry.inverse) ? entry.inverse : [entry.inverse];
  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    const sources =
      op.kind === 'copy' || op.kind === 'move'
        ? op.sources
        : op.kind === 'rename'
          ? [op.path]
          : op.kind === 'trash'
            ? op.paths
            : [];
    const done = await new Promise<OpDone | null>((resolve) =>
      void startOp(op, { label: entry.label, sources, op, noUndo: true, onDone: resolve }),
    );
    if (done?.ok) continue;
    // 失败那条可能已部分落盘、照旧丢弃；剩下没执行的按原顺序放回栈顶，再按 ⌘Z 接着撤。
    const rest = ops.slice(i + 1);
    if (rest.length) {
      undoStack = [...undoStack, { label: entry.label, inverse: rest.length === 1 ? rest[0] : rest }];
    }
    return;
  }
}

function transfer(moving: boolean): void {
  transferTo(moving);
}

/** 压缩：落点是面板当前目录（搜索态也一样），名字与重名由 Rust 侧定。 */
function compressSelection(pageId: string, lead: string): void {
  const page = pageOf(pageId);
  if (!page || !isDirPage(page)) return;
  if (blockedByTrash(page, 'compress')) return;
  const sources = selectedPaths(pageId, lead);
  if (!sources.length) {
    toast(t('先选中要压缩的项目'));
    return;
  }
  const op: OpRequest = { kind: 'compress', sources, destDir: page.path };
  void startOp(op, { label: t('压缩'), sources, destDir: page.path, op });
}

/** 解压：落点是压缩包旁边新建的同名目录，由 Rust 侧起名与剥目录。 */
function extractArchive(path: string): void {
  if (isTrashPath(parentOf(path))) {
    toast(t('废纸篓里不能解压'));
    return;
  }
  const op: OpRequest = { kind: 'extract', archive: path };
  void startOp(op, { label: t('解压'), sources: [path], op });
}

function trashSelection(pageId: string): void {
  if (!isDirPage(pageOf(pageId))) return;
  const paths = selectionPaths(pageId);
  if (!paths.length) {
    toast(t('先选中要删除的项目'));
    return;
  }
  const op: OpRequest = { kind: 'trash', paths };
  void startOp(op, { label: t('移到废纸篓'), sources: paths, op });
}

/**
 * 删除之后选中顺延：原来选中的那几行没了，接着选中它们后面的一行；删的是最后一行就落到上一行。
 * 只改选中集，等重列把删掉的名字剪掉，留下来的正好是这一行。
 */
function followTrashSelection(dir: string): void {
  for (const pageId of nameSelectable(dir)) {
    const page = pageOf(pageId);
    const view = viewOf(pageId);
    if (!page) continue;
    const names = visibleEntries(page, view).map((entry) => entrySelectKey(view, entry));
    const picked: number[] = [];
    for (let i = 0; i < names.length; i += 1) if (view.sel.has(names[i])) picked.push(i);
    if (!picked.length) continue;
    const after = names.slice(picked[picked.length - 1] + 1).find((key) => !view.sel.has(key));
    const next = after ?? names.slice(0, picked[0]).reverse().find((key) => !view.sel.has(key));
    if (!next) continue;
    view.sel = new Set([next]);
    view.anchor = next;
  }
}

/** 废纸篓里的条目：从面板视图里取（名字 → 条目），还原要用它们各自的原路径。 */
function trashSelectionEntries(pageId: string): Entry[] {
  const page = pageOf(pageId);
  if (!page || !isDirPage(page) || !isTrashPath(page.path)) return [];
  return selectedEntries(page, viewOf(pageId));
}

/**
 * 还原：把选中的条目搬回 `.DS_Store` 记的原目录。这一条走普通移动，同名冲突按设置里的冲突策略处理；
 * 没记下原位置的那几条跳过并提示，不打断其余的。
 */
async function restoreSelection(pageId: string): Promise<void> {
  const entries = trashSelectionEntries(pageId);
  if (!entries.length) {
    toast(t('先选中要还原的项目'));
    return;
  }
  const known = entries.filter((entry) => entry.trashFrom);
  const unknown = entries.length - known.length;
  if (!known.length) {
    toast(t('这些项目没有记下原位置，无法还原'));
    return;
  }
  try {
    const report = await ipc.fsRestore(known.map((entry) => entry.path), restoreConflict());
    // 还原成功的那几条压一条反向指令：⌘Z 把它们再移回废纸篓。
    if (report.restored.length) {
      undoStack = pushUndo(undoStack, {
        label: t('已移回废纸篓'),
        inverse: { kind: 'trash', paths: report.restored },
      });
    }
    for (const entry of known) reloadByPath(parentOf(entry.path));
    for (const path of report.restored) reloadByPath(parentOf(path));
    refreshTrash();
    const skipped = report.skipped.length + unknown;
    toast(
      report.restored.length
        ? skipped
          ? t('已还原 {n} 项，跳过 {skipped} 项', { n: report.restored.length, skipped })
          : t('已还原 {n} 项', { n: report.restored.length })
        : t('没有可还原的项目'),
    );
  } catch (error) {
    toast(toFsError(error).message);
  }
}

/** 立即删除：不经过废纸篓、不可撤销，先过一张确认卡。 */
async function deleteSelectionNow(pageId: string): Promise<void> {
  const paths = trashSelectionEntries(pageId).map((entry) => entry.path);
  if (!paths.length) {
    toast(t('先选中要删除的项目'));
    return;
  }
  const names = paths.map((path) => baseName(path));
  if (!(await askDelete(t('立即删除 {n} 项？', { n: paths.length }) + '|' + names.join('、'), t('立即删除')))) return;
  try {
    const report = await ipc.fsDelete(paths);
    followTrashSelection(parentOf(paths[0]));
    refreshTrash();
    toast(report.deleted.length ? t('已删除 {n} 项', { n: report.deleted.length }) : t('没有可删除的项目'));
  } catch (error) {
    toast(toFsError(error).message);
  }
}

/** 清空废纸篓：这一页看得见的全部永久删掉（过滤只影响看得到哪些），同样先确认。 */
async function emptyTrash(pageId: string): Promise<void> {
  const page = pageOf(pageId);
  if (!page || !isTrashPath(page.path)) return;
  const paths = visibleEntries(page, viewOf(pageId)).map((entry) => entry.path);
  if (!paths.length) {
    toast(t('废纸篓是空的'));
    return;
  }
  if (!(await askDelete(t('清空废纸篓？'), t('清空废纸篓')))) return;
  try {
    const report = await ipc.fsDelete(paths);
    refreshTrash();
    toast(t('已清空废纸篓（{n} 项）', { n: report.deleted.length }));
  } catch (error) {
    toast(toFsError(error).message);
  }
}

/** 还原时的同名冲突：沿用在设置里选的冲突策略（问 → 保留两者），「保留两者」是还原的默认问法。 */
function restoreConflict(): ConflictDecision {
  if (store.conflict === 'skip') return 'skip';
  if (store.conflict === 'replace') return 'replace';
  return 'rename';
}

/**
 * 确认卡：标题里用「|」隔开一句说明与要删的名字（`askDelete('标题|名字、名字', '立即删除')`）。
 * 点遮罩或 Esc 都是取消；只管废纸篓这两处，所以不挪进 dialogs.ts。
 */
function askDelete(text: string, confirmLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    const [title, detail = ''] = text.split('|');
    const overlay = document.getElementById('confirm');
    const card = document.getElementById('confirm-card');
    if (!overlay || !card) {
      resolve(false);
      return;
    }
    card.innerHTML = `<h2>${esc(title)}</h2>
      <p class="fine">${t('永久删除，不经过废纸篓，也不可撤销。')}</p>
      ${detail ? `<p class="confirm-names">${esc(detail)}</p>` : ''}
      <div class="card-actions">
        <button class="pbtn" data-confirm-no>${t('取消')}</button>
        <button class="pbtn danger" data-confirm-yes>${esc(confirmLabel)}</button>
      </div>`;
    overlay.classList.add('on');
    const done = (answer: boolean): void => {
      overlay.classList.remove('on');
      overlay.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
      resolve(answer);
    };
    const onClick = (event: MouseEvent): void => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-confirm-yes]')) done(true);
      else if (target.closest('[data-confirm-no]') || target === overlay) done(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      done(false);
    };
    overlay.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    card.querySelector<HTMLElement>('[data-confirm-no]')?.focus();
  });
}

/** 废纸篓页整体重列：入口在几个面板里时一起刷。 */
function refreshTrash(): void {
  const trash = store.places.find((item) => item.key === 'trash');
  if (trash) reloadByPath(trash.path);
}

function uniqueName(taken: Set<string>, name: string): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 2; n < 10000; n += 1) {
    const candidate = `${stem} ${n}${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
  return name;
}

/** 搜索态不是某个目录的视图：粘贴与新建这类以面板目录为目标的动作，先退出搜索。 */
function blockedBySearch(pageId: string, what: string): boolean {
  if (!viewOf(pageId).search) return false;
  toast(t('先按 Esc 退出搜索再{what}', { what: t(what) }));
  return true;
}

function isTrashPage(page: Page | undefined): boolean {
  return page?.kind === 'dir' && isTrashPath(page.path);
}

/** 废纸篓页不能新建 / 重命名 / 粘贴：落盘绕开系统废纸篓接口，条目没有原位置。 */
function blockedByTrash(page: Page | undefined, action: ActionId): boolean {
  if (!isTrashPage(page)) return false;
  const message =
    action === 'newFolder' || action === 'newFile'
      ? t('废纸篓里不能新建')
      : action === 'rename'
        ? t('废纸篓里不能重命名')
        : action === 'paste'
          ? t('废纸篓里不能粘贴')
          : action === 'compress'
            ? t('废纸篓里不能压缩')
            : action === 'extract'
              ? t('废纸篓里不能解压')
              : null;
  if (!message) return false;
  toast(message);
  return true;
}

/** 新建空文件：和新建文件夹同一条路——落点、唯一名、就地重命名都复用。 */
function newFile(pageId: string): void {
  const page = pageOf(pageId);
  if (!isDirPage(page)) return;
  if (blockedByTrash(page, 'newFile')) return;
  if (blockedBySearch(pageId, '新建文件')) return;
  const taken = new Set(viewOf(pageId).entries.map((entry) => entry.name));
  const name = uniqueName(taken, `${t('未命名')}.txt`);
  const op: OpRequest = { kind: 'makeFile', dir: page.path, name };
  void startOp(op, { label: t('新建文件'), sources: [], destDir: page.path, renameAfter: true, op });
}

function newFolder(pageId: string): void {
  const page = pageOf(pageId);
  if (!isDirPage(page)) return;
  if (blockedByTrash(page, 'newFolder')) return;
  // 新建出来的文件夹不在搜索结果里，先出去再说。
  if (blockedBySearch(pageId, '新建文件夹')) return;
  const taken = new Set(viewOf(pageId).entries.map((entry) => entry.name));
  const name = uniqueName(taken, t('未命名文件夹'));
  const op: OpRequest = { kind: 'mkdir', dir: page.path, name };
  void startOp(op, { label: t('新建文件夹'), sources: [], destDir: page.path, renameAfter: true, op });
}

function submitRename(pageId: string, path: string, newName: string): void {
  if (!newName || newName === baseName(path)) {
    paintPane(pageId);
    return;
  }
  const op: OpRequest = { kind: 'rename', path, newName };
  void startOp(op, { label: t('重命名'), sources: [path], op });
}

const measureCtx = document.createElement('canvas').getContext('2d');

/** 重命名框只包住文字：WebKit 没有 field-sizing，按自身字体量宽度，放不下时交给 flex 收缩。 */
function fitRename(input: HTMLInputElement): void {
  if (!measureCtx) return;
  const style = getComputedStyle(input);
  measureCtx.font = style.font;
  const text = measureCtx.measureText(input.value || ' ').width;
  input.style.width = `${Math.ceil(text + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) + 2}px`;
}

function startRename(pageId: string, key: string): void {
  const entry = findEntry(pageId, key);
  const page = pageOf(pageId);
  if (!page) return;
  // 分栏视图里祖先栏可能有一个同名行：只认这块面板自己的那一行（列表里就地展开的子行也算）。
  const rows = document.querySelectorAll<HTMLElement>(`.pane[data-pane="${pageId}"] [data-name="${CSS.escape(key)}"]`);
  const row = [...rows].find((el) => ownRow(page, el));
  const label = row?.querySelector<HTMLElement>('.nm, .tname');
  if (!entry || !row || !label) return;
  const input = document.createElement('input');
  input.className = 'ren';
  // 行的身份在目录态是名字、搜索态是路径；输入框里只放名字。
  input.value = entry.name;
  label.replaceWith(input);
  fitRename(input);
  input.addEventListener('input', () => fitRename(input));
  input.focus();
  // 文件只选主名、扩展名留着；目录没有扩展名这一说，整名全选。
  const dot = entry.kind === 'dir' ? -1 : entry.name.lastIndexOf('.');
  if (dot > 0) input.setSelectionRange(0, dot);
  else input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (save && value && value !== entry.name) submitRename(pageId, entry.path, value);
    else paintPane(pageId);
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
}

/* ============================== 操作事件 ============================== */

const opTaskId = (opId: string): string => `op:${opId}`;

function opIcon(kind: OpRequest['kind'] | undefined): keyof typeof I {
  switch (kind) {
    case 'move':
      return 'transfer';
    case 'rename':
      return 'pencil';
    case 'trash':
      return 'trash';
    case 'compress':
      return 'compress';
    case 'extract':
      return 'extract';
    case 'mkdir':
    case 'makeFile':
      return 'folder';
    default:
      return 'copy';
  }
}

function onOpProgress(progress: OpProgress): void {
  const meta = opMeta.get(progress.opId);
  const current = taskOf(opTaskId(progress.opId));
  upsertTask({
    id: opTaskId(progress.opId),
    source: 'op',
    icon: opIcon(meta?.op.kind),
    title: meta?.label ?? current?.title ?? t('操作'),
    sub: meta?.destDir ? t('到 {path}', { path: pretty(meta.destDir, store.home) }) : t('文件操作'),
    done: progress.done,
    total: progress.total,
    unit: 'bytes',
    scanning: progress.phase === 'scan',
    startedAt: Date.now(),
    cancel: () => void ipc.opCancel(progress.opId).catch(() => {}),
  });
  // 正在写的那一条也打上标识：zip / 解压目录是边写边进列表的，不然它看起来已经做完了。
  // 每 100ms 会来一条进度，只在落点换了的时候重画行。
  if (progress.target && meta && busyPath !== progress.target) {
    busyPath = progress.target;
    markBusy(progress.target, t('{label}中', { label: meta.label }));
  }
  renderStatusBar();
}

function onOpConflict(conflict: OpConflict): void {
  enqueueConflict(conflict, {
    waiting: (opId) => {
      patchTask(opTaskId(opId), { scanning: false });
      renderStatusBar();
    },
    asked: () => {},
  });
}

function onOpDone(done: OpDone): void {
  // 这条操作结束了：它后面还排着的冲突不用再问。
  forgetConflicts(done.opId);
  dropTask(opTaskId(done.opId));
  // 写完了（或半截已被删掉）：那一行回到正常长相。
  if (busyPath) {
    markBusy(busyPath, null);
    busyPath = null;
  }
  renderStatusBar();
  const meta = opMeta.get(done.opId);
  if (!meta) {
    earlyDone.set(done.opId, done);
    return;
  }
  opMeta.delete(done.opId);
  finishOp(done, meta);
}

function finishOp(done: OpDone, meta: OpMeta): void {
  if (!done.ok) {
    log.warn('ui.op.fail', '文件操作失败', [
      ['op', meta.op.kind],
      ['code', done.error?.code ?? 'cancelled'],
    ]);
    // 半途失败或取消时，已经落盘或已经搬走的那部分也要刷出来：监听是 IgnoreSelf，不会自己来。
    for (const source of meta.sources) reloadByPath(parentOf(source));
    for (const created of done.created) reloadByPath(parentOf(created));
    toast(
      done.cancelled ? t('{label}已取消', { label: meta.label }) : (done.error?.message ?? t('{label}失败', { label: meta.label })),
    );
    meta.onDone?.(done);
    return;
  }
  // 废纸篓的 created 是「废纸篓里的落点」，不是「新建了这些条目」，不能拿它做选中。
  if (done.created.length && meta.renameAfter && meta.op.kind !== 'trash') {
    const created = done.created[0];
    for (const pageId of nameSelectable(parentOf(created))) pendingSelect.set(pageId, { name: baseName(created), rename: true });
  } else if (done.created.length && meta.op.kind !== 'trash') {
    for (const created of done.created) {
      for (const pageId of nameSelectable(parentOf(created))) pendingSelect.set(pageId, { name: baseName(created) });
    }
  }
  const sourceDirs = new Set(meta.sources.map(parentOf));
  // 移到废纸篓之后选中顺延：先把选中集改到下一行，下面重列剪掉旧名字时正好留下它。
  if (meta.op.kind === 'trash') for (const dir of sourceDirs) followTrashSelection(dir);
  const dirs = new Set<string>(sourceDirs);
  if (meta.destDir) dirs.add(meta.destDir);
  for (const created of done.created) dirs.add(parentOf(created));
  // 搬 / 拷进目标目录的新行：第一次画出来时给个 2px 的入场（F5/F6 与拖动共用）。
  if (meta.destDir && (meta.op.kind === 'move' || meta.op.kind === 'copy') && done.created.length) markFreshRows(done.created);
  for (const dir of dirs) reloadByPath(dir);
  // 搜索态的行是结果条目：改名只改这一行的名字与路径，不重跑搜索（撤销的重命名同样走这里）。
  if (meta.op.kind === 'rename') renameInSearch(meta.op.path, meta.op.newName);
  // 删除、移动之后旧路径上的行已经没了：按 op 知道的旧路径摘掉，不做存在性扫描。
  else if (meta.op.kind === 'move' || meta.op.kind === 'trash') dropFromSearch(meta.sources);
  if (meta.clearsClipboard) clearSystemClipboard();
  if (meta.clearsStaged?.length) unstagePaths(meta.clearsStaged);
  // 只有这一步真的压进了反向指令才给 toast 上的「撤销」按钮，否则它会去撤更早的操作。
  const before = undoStack;
  if (!meta.noUndo) undoStack = pushUndo(undoStack, buildUndo(meta.op, done.created));
  const pushed = undoStack !== before;
  toast(meta.noUndo ? meta.label : t('{label}完成', { label: meta.label }), pushed ? { label: t('撤销'), run: undoLast } : undefined);
  meta.onDone?.(done);
}

/** 从所有搜索态面板里摘掉搬走／删掉的旧路径：搜索结果的路径是绝对的，对侧面板命中同一批也跟着摘。 */
function dropFromSearch(sources: string[]): void {
  const hit: string[] = [];
  for (const pageId of displayedIds(w())) if (dropSearchPaths(viewOf(pageId), sources)) hit.push(pageId);
  if (!hit.length) return;
  for (const pageId of hit) paintPane(pageId);
  renderStatusBar();
}

/** 改写搜索结果里的那一条：名字、路径与扩展名跟着变，选中集（存的是路径）跟着换。 */
function renameInSearch(path: string, newName: string): void {
  const next = joinPath(parentOf(path), newName);
  const dot = newName.lastIndexOf('.');
  for (const pageId of displayedIds(w())) {
    const view = viewOf(pageId);
    const entry = view.search?.results.find((item) => item.path === path);
    if (!entry) continue;
    entry.name = newName;
    entry.path = next;
    entry.ext = dot > 0 ? newName.slice(dot + 1) : null;
    if (view.sel.delete(path)) view.sel.add(next);
    if (view.anchor === path) view.anchor = next;
    paintPane(pageId);
  }
  renderStatusBar();
}

/* ============================== 翻译 ============================== */

/** 一轮 prompt 的排队：一条命令同时只跑一轮，队列与「在跑」都按命令记在 agent.ts。 */
function enqueueAgent(command: string, turn: QueuedTurn): void {
  queueTurn(command, turn);
  pumpAgentQueue(command);
}

/** 按命令各算各的：面板看不见、也没人说话时收掉进程（规则在 `agentqueue.ts`）。 */
function startIdleTimer(): void {
  startAgentIdleTimer({
    commands: () => agentCommands().filter((command) => agentRuntimeOf(command).connected),
    shown: agentPaneShown,
    stop: (command) => {
      void ipc.agentStop(command).catch(() => {});
      setAgentRuntime(command, { connected: false, name: '', config: [] });
      toast(t('空闲 10 分钟，已断开 agent；发消息会自动重连并恢复上文'));
      renderPanes();
    },
  });
}

/** 会话接回来了 / 只能新开：摆一条提示，发下一条消息就收。 */
function onAgentHistory(payload: AgentHistoryEvent): void {
  if (!payload.page) return;
  touchAgent(payload.agent);
  // 老布局的 Agent 页还没绑定命令：这次会话落地是它，顺手补上（跟设置里的默认值对齐）。
  const page = pageOf(payload.page);
  if (page?.kind === 'agent' && !page.agent && payload.agent) {
    page.agent = payload.agent;
    scheduleSave();
  }
  if (payload.restored) {
    setHistoryNotice(payload.page, {
      kind: 'restored',
      count: conversationOf(payload.page).items.filter((item) => item.kind === 'card').length,
    });
  } else if (payload.archived) {
    setHistoryNotice(payload.page, { kind: 'degraded' });
  } else {
    return;
  }
  paintChat(payload.page);
}

/** 把一轮标成失败：卡片上写原因，别让它永远停在「翻译中」。 */
function failRound(requestId: string, message: string): void {
  const pageId = applyUpdate({ requestId, kind: 'error', text: message, stopReason: '' });
  if (pageId) paintChat(pageId);
}

/**
 * 建会话时交给 agent 的那两段：环境说明写死，能力规则跟着设置走（空 = 内置那份）。
 * 合成与落位由 Rust 侧决定（支持 systemPrompt 就进系统提示词，否则前置到消息）。
 */
function promptParts(command: string): { environment: string; rules: string } {
  return {
    environment: environmentFrom(agentRuntimeOf(command).dir || store.home || '/'),
    rules: effectiveTranslateRules(),
  };
}

function pumpAgentQueue(command: string): void {
  const next = takeTurn(command);
  if (!next) return;
  touchAgent(command);
  setRunningRequestId(command, next.requestId);
  renderPanes();
  const { environment, rules } = promptParts(command);
  void ipc
    .agentPrompt(next.page, command, next.requestId, next.text, next.path, environment, rules)
    .catch((error: unknown) => {
      endTurn(command, next.requestId);
      failRound(next.requestId, String(error));
      pumpAgentQueue(command);
    });
}

/** 一轮结束：清掉这条命令「在跑」的标记，下一条才能发。 */
function endTurn(command: string, requestId: string): void {
  if (runningRequestId(command) === requestId) setRunningRequestId(command, null);
}

/** 停止这条命令当前这一轮：已出的内容保留，卡片由 done(cancelled) 收尾。 */
async function stopTurn(command: string): Promise<void> {
  const requestId = runningRequestId(command);
  if (!requestId) return;
  try {
    await ipc.agentCancel(command, requestId);
  } catch (error) {
    toast(String(error));
  }
}

/** 重试一张卡片：把同一句 prompt 再喂一次，卡片回到「准备中」。 */
function retryCard(requestId: string): void {
  const card = cardOf(requestId);
  const pageId = pageIdOfCard(requestId);
  if (!card || !pageId || !card.prompt) return;
  const page = pageOf(pageId);
  const command = page ? pageAgent(page) : store.agentCommand;
  if (!command) return;
  if (card.kind === 'translate' && store.cacheEnabled) translateCache.delete(cacheKeyOfRequest.get(requestId) ?? '');
  card.raw = '';
  card.text = '';
  card.error = '';
  card.tools = [];
  card.stopReason = '';
  card.truncated = false;
  delete card.progress;
  card.state = 'pending';
  card.startedAt = Date.now();
  card.endedAt = 0;
  enqueueAgent(command, { requestId, text: card.prompt, path: card.sourcePath, page: pageId });
  paintChat(pageId);
}

/** 改一项会话配置（模型 / 推理强度）：真正的枚举与默认值都在 agent 那边。 */
async function setAgentConfig(command: string, page: string, configId: string, value: string): Promise<void> {
  try {
    await ipc.agentConfigSet(page, command, configId, value);
  } catch (error) {
    toast(String(error));
  }
}

/** 用着这条命令的 Agent 面板在不在当前面板区里显示着。 */
function agentPaneShown(command: string): boolean {
  if (!command) return false;
  return displayedIds(w()).some((id) => {
    const page = pageOf(id);
    return page?.kind === 'agent' && pageAgent(page) === command;
  });
}

/** 配置项是当前这块面板的：菜单是从胶囊点开的，顺着 DOM 找回去。 */
function configPage(anchor: HTMLElement): string {
  const paneId = anchor.closest('[data-pane]')?.getAttribute('data-pane');
  if (paneId) return paneId;
  const focused = currentPage();
  return focused?.kind === 'agent' ? focused.id : '';
}

/** 会话配置项的菜单：这条命令的 agent 给什么列什么，勾当前值；分组之间画分隔线。 */
function configMenuAt(anchor: HTMLElement): void {
  const pageId = configPage(anchor);
  const page = pageOf(pageId);
  const command = page ? pageAgent(page) : store.agentCommand;
  const option = agentConfigOptions(command).find((item) => item.id === (anchor.dataset.config ?? ''));
  if (!option) return;
  const set = (value: string) => void setAgentConfig(command, pageId, option.id, value);
  const entries: MenuEntry[] = [];
  if (option.kind === 'boolean') {
    entries.push({ label: t('开'), check: option.current === 'true', act: () => set('true') });
    entries.push({ label: t('关'), check: option.current === 'false', act: () => set('false') });
  } else {
    let group = '';
    for (const value of option.options) {
      if (value.group && value.group !== group) {
        if (entries.length) entries.push({ sep: true });
        group = value.group;
      }
      entries.push({ label: value.name, check: value.value === option.current, act: () => set(value.value) });
    }
  }
  if (!entries.length) return;
  const rect = anchor.getBoundingClientRect();
  // 只有配置项这张菜单带第一行标题：可见的标题同时当菜单名，不再另传一份 aria-label。
  showMenu(rect.right - 220, rect.bottom + 4, entries, undefined, configCategory(option));
}

/** 正在连的命令：同一条命令第二次调用直接返回，不叠两个进程。 */
const agentConnecting = new Set<string>();

/**
 * 确保这块面板要的 agent 起着。露出 Agent 面板就调它——模型 / 推理强度这些配置项要建了会话才有，
 * 而会话是 agent 起来之后顺手建的，所以「面板看得见」就等于「该连上了」。
 * 不同命令各起各的，同一命令共用一份。
 */
async function ensureAgent(page: Page, options: { quiet?: boolean } = {}): Promise<boolean> {
  const command = pageAgent(page);
  if (!command) {
    if (!options.quiet) toast(t('先选一个 agent'));
    return false;
  }
  const runtime = agentRuntimeOf(command);
  if (runtime.connected) {
    touchAgent(command);
    return true;
  }
  if (agentConnecting.has(command)) return false;
  agentConnecting.add(command);
  // 目录只在拉起这一次定：之后怎么切目录、换会话，agent 都还是从这一处叫起来的。
  // 两处都用它——环境说明告诉它「你在哪」，会话 cwd 决定它的工具真的在哪干活。
  const dir = runtime.dir || launchDirOf(w(), store.home);
  setAgentRuntime(command, { dir, connecting: true });
  renderPanes();
  try {
    const { environment, rules } = promptParts(command);
    await ipc.agentStart(command, environment, rules, dir, page.id);
    setAgentRuntime(command, { connected: true, error: '' });
    return true;
  } catch (error) {
    const message = String(error);
    setAgentRuntime(command, { error: message });
    toast(message.split('\n')[0]);
    // 起不来最常见的原因就是命令不在 PATH 上（刚装完、或从 DMG 启动时 PATH 不全）：
    // 顺手重探一次，装完不用重启 Bay。
    void refreshAgentProbes([command], true).then(() => renderAll());
    return false;
  } finally {
    agentConnecting.delete(command);
    setAgentRuntime(command, { connecting: false });
    renderPanes();
  }
}

/** 拖到输入框上：只加引用，焦点回输入框，接着写指令——不替用户决定干什么。 */
function dropRefs(pageId: string, paths: string[]): void {
  const page = pageOf(pageId);
  if (!page || page.kind !== 'agent') return;
  addRefs(pageId, paths);
  renderPanes();
  document.querySelector<HTMLTextAreaElement>(`[data-composer="${pageId}"]`)?.focus();
}

/** 输入框发送：没有 agent 就照翻译那条路起一次；一条命令一轮一张卡片，串行发。 */
async function sendChat(pageId: string): Promise<void> {
  const page = pageOf(pageId);
  if (!page) return;
  // 不管从键盘还是发送键进来，都先把「等第二下」的外观收掉。
  zoomEnter.reset();
  clearComposerArm(pageId);
  const agentCommand = pageAgent(page);
  const composer = composerOf(pageId);
  const typed = composer.draft.trim();
  // 只有胶囊没有参数也算一条：/clear、/lang 本来就不带参数。
  if (!typed && !composer.command) {
    // 只引用了文件还没写指令：别发一个没有要求的请求出去。
    if (composer.refs.length) toast(t('写完指令再发送'));
    return;
  }
  if (!agentCommand) {
    toast(t('先选一个 agent'));
    return;
  }
  // 命令胶囊与后面写的参数拼回一行再解析：判定与发送用的是同一份解析。
  let text = composer.command ? `/${composer.command} ${typed}`.trim() : typed;
  const slash = parseSlashCommand(text);
  if (slash) {
    if (slash.name === 'clear') {
      clearComposer(pageId);
      await refreshConversation(pageId);
      return;
    }
    if (slash.name === 'lang') {
      clearComposer(pageId);
      renderPanes();
      toast(t('目标语言：{lang}（设置里改）', { lang: t(LANG_LABEL[store.translateLang]) }));
      return;
    }
    if (slash.name === 'translate') {
      const refs = [...composer.refs];
      // 有引用就翻这批文件；没有的话，命令后面那段文字自己就是原文，
      // 翻成设置里的目标语言，往下走普通对话那条路（成品照样进译文面板）。
      if (refs.length) {
        clearComposer(pageId);
        await translatePaths(refs, pageId);
        return;
      }
      if (!slash.args) {
        toast(t('翻文件就把文件拖进来当引用；翻文字就写在 /translate 后面'));
        return;
      }
      text = buildPrompt(slash.args, store.translateLang);
    } else if (
      agentReportsCommands(pageId) &&
      !slashTable(pageId).some((item) => item.from === 'agent' && item.name === slash.name)
    ) {
      toast(t('没有这个命令：/{name}', { name: slash.name }));
      return;
    }
    // agent 自己报过的命令（skill 也在里面）不归 Bay 管：`/name 参数` 原样发过去，
    // 它认得自己那份表，Bay 多解释一句反而会猜错。它压根不报（DSH 的 ACP）时也照发：
    // 拦下来只会把「它其实能认的 /skill-name」挡在门外。
  }
  if (!(await ensureAgent(page))) return;
  const refs = [...composer.refs];
  clearComposer(pageId);
  const prompt = refs.length
    ? `引用的文件（只给绝对路径，需要时自己读）：\n${refs.join('\n')}\n\n${text}`
    : text;
  const label = refs.length
    ? t('{text}\n（引用 {refs}）', { text, refs: refs.map((path) => baseName(path)).join(t('、')) })
    : text;
  addUserLine(pageId, label);
  const requestId = `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  beginCard(pageId, requestId, t('回答'), '', 'chat', '', prompt);
  paintChat(pageId);
  // 标签写身份：第一条指令决定这块面板叫什么。
  page.title = conversationTitleOf(pageId);
  renderAll();
  enqueueAgent(agentCommand, { requestId, text: prompt, page: pageId });
}

/**
 * 刷新对话：清空这块面板的记录，并让 agent 丢掉旧会话换成新的——这样上下文才真断，
 * 不是只把屏幕擦干净。面板头的回环按钮和 /clear 走同一条路；标签回到「新会话」。
 */
async function refreshConversation(pageId: string): Promise<void> {
  const page = pageOf(pageId);
  const agentCommand = page ? pageAgent(page) : store.agentCommand;
  // 正在生成时先停这一轮：不停的话旧会话的回答会继续往空对话里灌。
  if (isRunning(agentCommand)) await stopTurn(agentCommand);
  try {
    await ipc.agentNewSession(pageId, agentCommand);
  } catch (error) {
    toast(String(error));
  }
  // 会话已经在 Rust 侧丢掉了（那边连「这一轮在跑」一起清）：本地也照此记账，
  // 否则这一轮还占着队列，之后的翻译一条都发不出去。
  const abandoned = runningRequestId(agentCommand);
  if (abandoned) endTurn(agentCommand, abandoned);
  forgetConversation(pageId);
  conversationOf(pageId);
  if (page) page.title = '';
  renderAll();
  pumpAgentQueue(agentCommand);
}

/** 一次翻译的输入：只要名字与绝对路径，来源是选中项还是拖进来的文件都一样。 */
type TranslateItem = { name: string; path: string; size?: number; mtimeMs?: number };

/** 选中项里能翻的那些：行身份目录态是名字、搜索态是路径，统一按行身份挑。 */
function translateTargets(page: Page): Entry[] {
  if (page.kind !== 'dir') return [];
  return selectedEntries(page, viewOf(page.id)).filter(canTranslate);
}

/**
 * 翻译选中的文件。
 */
async function translateSelection(lang?: TranslateLang): Promise<void> {
  const page = currentPage();
  if (!page || page.kind !== 'dir') return;
  const targets = translateTargets(page);
  if (!targets.length) return;
  await translateItems(
    targets.map((entry) => ({ name: entry.name, path: entry.path, size: entry.size, mtimeMs: entry.mtimeMs })),
    lang,
  );
}

/** 空态里的「翻译选中的文件」：用任意一块目录面板里的选中项，不要求它当前是焦点。 */
async function translateFromAnySelection(): Promise<void> {
  for (const page of w().pages) {
    const targets = translateTargets(page);
    if (!targets.length) continue;
    await translateItems(
      targets.map((entry) => ({ name: entry.name, path: entry.path, size: entry.size, mtimeMs: entry.mtimeMs })),
    );
    return;
  }
  toast(t('先在目录里选中要翻译的文件'));
}

/** 拖进来的文件：路径来自 Finder 或页内拖动，按扩展名白名单过一遍再翻。 */
async function translatePaths(paths: string[], agentPane?: string): Promise<void> {
  const items = paths.map((path) => ({ name: baseName(path), path }));
  const translatable = items.filter((item) => {
    const dot = item.name.lastIndexOf('.');
    return canTranslateExt(dot > 0 ? item.name.slice(dot + 1) : null);
  });
  if (!translatable.length) {
    toast(t('这些文件不能翻译'));
    return;
  }
  await translateItems(translatable, undefined, agentPane);
}

/**
 * 真正发出去：把 Agent 面板露出来、确保 agent 起得来，然后逐个发 prompt。
 * 一次最多 MAX_BATCH 个，超了让人收窄，不静默排队。
 */
async function translateItems(items: TranslateItem[], lang?: TranslateLang, agentPane?: string): Promise<void> {
  if (items.length > MAX_BATCH) {
    toast(t('一次最多翻 {n} 个，先收窄选中', { n: MAX_BATCH }));
    return;
  }
  // 拖到哪块 Agent 面板上就用哪块；没有就当前面板区那块（没有则新开）。
  const host = agentPane ? pageOf(agentPane) : undefined;
  const agentPage = host && host.kind === 'agent' ? host : openAgent(w()).page;
  renderAll();
  const agentCommand = pageAgent(agentPage);
  if (!agentCommand) {
    // 面板就在眼前，让它露出来：四条探测结果可以直接点，不用再去设置页绕一圈。
    toast(t('先选一个 agent，选完再拖一次'));
    return;
  }
  if (!(await ensureAgent(agentPage))) return;

  const target = lang ?? store.translateLang;
  const label = batchLabel(items.length);
  addUserLine(agentPage.id, `${label} → ${items.map((item) => item.name).join(t('、'))}`);
  if (agentPage.title === undefined || agentPage.title === '') agentPage.title = conversationTitleOf(agentPage.id);
  for (const item of items) {
    const requestId = `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const prompt = buildPrompt(item.path, target);
    const key = cacheKeyFor(item, target, agentCommand);
    const hit = key && store.cacheEnabled ? translateCache.get(key) : undefined;
    const card = beginCard(
      agentPage.id,
      requestId,
      t('翻译 · {name}', { name: item.name }),
      t(LANG_LABEL[target]),
      'translate',
      item.path,
      prompt,
    );
    if (hit) {
      // 命中就别再花钱：直接摆出上次的结果，标「缓存」。
      card.raw = hit.raw;
      card.text = hit.text;
      card.state = 'cached';
      card.startedAt = Date.now();
      card.endedAt = Date.now();
      continue;
    }
    if (key) cacheKeyOfRequest.set(requestId, key);
    queueTurn(agentCommand, { requestId, text: prompt, path: item.path, page: agentPage.id });
  }
  paintChat(agentPage.id);
  renderAll();
  pumpAgentQueue(agentCommand);
}

/** 缓存键：路径 + 大小 + 修改时间 + 语言 + agent；拖进来的路径没有 size/mtime 就不缓存。 */
const translateCache = new Map<string, { raw: string; text: string }>();
const cacheKeyOfRequest = new Map<string, string>();

function cacheKeyFor(item: TranslateItem, lang: TranslateLang, command: string): string | null {
  if (item.size === undefined || item.mtimeMs === undefined) return null;
  // 规则也算输入：改了规则再翻同一份文件，不该秒出旧结果。
  const agent = agentRuntimeOf(command).name || command;
  return cacheKey(item.path, item.size, item.mtimeMs, lang, agent, effectiveTranslateRules());
}

/** 一轮翻译落地后记住它：同一个文件同一语言再翻就是秒出。 */
function rememberTranslation(requestId: string): void {
  const key = cacheKeyOfRequest.get(requestId);
  const card = cardOf(requestId);
  if (!key || !card || card.kind !== 'translate') return;
  translateCache.set(key, { raw: card.raw, text: card.text });
}

/** 结果面板的默认视图、排布与同步滚动：设置改了立刻生效，不用重启。 */
function syncResultDefaults(): void {
  setResultDefaults(store.resultView, store.compareSyncScroll, store.compareLayout);
}

/** 语言标签 → 语言码；对不上就按设置里的目标语言算文件名。 */
function langOfLabel(label: string): TranslateLang {
  const found = (Object.keys(LANG_LABEL) as TranslateLang[]).find((lang) => LANG_LABEL[lang] === label);
  return found ?? store.translateLang;
}

/** 目标目录里已经有的名字：从显示着这个目录的面板里取；取不到就空着，靠 Rust 那边拒绝覆盖。 */
function exportNamesIn(dir: string): Set<string> {
  for (const page of w().pages) {
    if (page.kind === 'dir' && samePath(page.path, dir)) return new Set(viewOf(page.id).entries.map((entry) => entry.name));
  }
  return new Set();
}

/** 把正文写到源文件旁边；同名就顺延一个名字，不覆盖 —— 写完可 ⌘Z 撤销。 */
async function exportBody(sourcePath: string, body: string, name: string): Promise<void> {
  if (!sourcePath) {
    toast(t('这条结果没有源文件，导出不了'));
    return;
  }
  const dir = parentOf(sourcePath);
  const unique = uniqueName(exportNamesIn(dir), name);
  const path = joinPath(dir, unique);
  try {
    await ipc.writeText(path, body);
  } catch (error) {
    toast(toFsError(error).message);
    return;
  }
  undoStack = pushUndo(undoStack, { label: t('已撤销导出'), inverse: { kind: 'trash', paths: [path] } });
  toast(t('已导出 {name}', { name: unique }), { label: t('撤销'), run: undoLast });
  reloadByPath(dir);
}

/** 导出名：有语言标签就带语言码，否则就叫标题。 */
function exportFileName(sub: Submission): string {
  const stem = sub.path ? baseName(sub.path) : sub.title || '译文';
  return sub.lang ? exportName(stem, langOfLabel(sub.lang)) : `${stem}.md`;
}

async function exportCard(card: Card): Promise<void> {
  const name = exportName(baseName(card.sourcePath), langOfLabel(card.sub));
  await exportBody(card.sourcePath, card.text, name);
}

/** 结果面板的「导出…」：导出**当前显示的那一份**，按设置决定译文还是对照。 */
/** 同一块结果面板的导出还在路上时，连按 ⌘S 或连点导出键只算一次。 */
const exportingResults = new Set<string>();

async function exportResult(pageId: string): Promise<void> {
  if (exportingResults.has(pageId)) return;
  exportingResults.add(pageId);
  try {
    const sub = shownSubmission(pageId);
    if (!sub) return;
    if (!sub.done) {
      toast(t('这一轮还没写完，等它结束再导出'));
      return;
    }
    if (!sub.path) {
      toast(t('这一份没有源文件：用复制，或让 agent 自己写盘'));
      return;
    }
    const main = submissionText(sub);
    const compare = store.exportView === 'cmp' && canCompare(sub);
    const body = compare ? compareMarkdown(sub.blocks) : main;
    await exportBody(sub.path, body, exportFileName(sub));
  } finally {
    exportingResults.delete(pageId);
  }
}

function copyResultAll(pageId: string): void {
  const sub = shownSubmission(pageId);
  if (!sub) return;
  const text = resultViewOf(pageId) === 'src' ? submissionSrc(sub) : submissionText(sub);
  toast(copyText(text) ? t('已复制全文') : t('复制失败'));
}

function revealResult(pageId: string): void {
  const sub = shownSubmission(pageId);
  if (!sub) return;
  if (!sub.path) {
    toast(t('这一份没有源文件，没得显示'));
    return;
  }
  void ipc.reveal(sub.path).catch((error) => toast(toFsError(error).message));
}

/** 把一份成品钉到一块结果面板上。 */
function showSubmission(pageId: string, sub: Submission): void {
  const page = pageOf(pageId);
  if (page) page.title = sub.title;
  attachSubmission(pageId, sub);
}

/** `⌘[` / `⌘]`：在历史竖条上前挪一份或后挪一份。 */
function stepRail(pageId: string, delta: number): void {
  stepSubmission(pageId, delta);
  const sub = shownSubmission(pageId);
  const page = pageOf(pageId);
  if (page && sub) page.title = sub.title;
  renderAll();
}

/**
 * 把卡片的结果钉成一块面板：一次一块，再钉就复用。
 * `⌥` 打开到新面板区，用来并排比两份。
 */
function openResultFromCard(requestId: string, ownArea = false): void {
  const card = cardOf(requestId);
  if (!card) return;
  const sub = submissionOfRequest(requestId) ?? submissionFromCard(card);
  if (!sub) return;
  const page = openResultPage(w(), ownArea ? 'ownGroup' : store.compareOpenPlace);
  showSubmission(page.id, sub);
  renderAll();
}

/** 卡片没走到过「一轮结束」时（例如更早的一轮）现从正文兜底造一份。 */
function submissionFromCard(card: Card): Submission | undefined {
  const blocks = blocksFromRaw(card.raw);
  if (!blocks.length) return undefined;
  return {
    id: `loose_${card.requestId}`,
    requestId: card.requestId,
    at: card.endedAt || Date.now(),
    title: baseName(card.sourcePath) || card.title,
    path: card.sourcePath,
    lang: card.sub,
    blocks,
    done: true,
  };
}

/** 授权请求落到对话末尾：答之前这一轮就卡在这儿。 */
function onAgentPermission(payload: AgentPermission): void {
  const pageId = pageIdOfCard(payload.requestId);
  if (!pageId) return;
  setPermission(pageId, {
    agent: payload.agent,
    permissionId: payload.permissionId,
    requestId: payload.requestId,
    title: payload.title,
    detail: payload.detail,
    options: payload.options,
  });
  paintChat(pageId);
}

/** agent 把成品交给了 Bay：进历史，开着的面板跟着换内容（不抢焦点、不改视图）。 */
function onAgentTranslation(payload: AgentTranslation): void {
  const card = cardOf(payload.requestId);
  const sub = appendChunk({
    id: payload.id,
    requestId: payload.requestId,
    title: payload.title || baseName(payload.path ?? '') || card?.title,
    path: payload.path ?? card?.sourcePath,
    lang: payload.lang ?? card?.sub,
    total: payload.total,
    blocks: payload.blocks,
  });
  if (applySteps(payload.requestId, payload.steps, payload.total ?? sub.total)) patchCard(payload.requestId);
  repaintOpenResults();
}

/** 指：滚到那几个文件所在的目录页，描边圈一下，2 秒后自己消失。 */
function onAgentPoint(payload: AgentPoint): void {
  const hit = pointAt(payload.paths);
  if (payload.note) toast(payload.note);
  void ipc.agentToolReply(payload.callId, { ok: true, hit }).catch(() => {});
}

/** 开：目录页或某份译文的面板。已经开着就切过去，不抢键盘焦点。 */
async function onAgentOpen(payload: AgentOpen): Promise<void> {
  const reply = openPanel(payload.target, payload.place);
  // 目录刚开出来时条目是异步读的：等它读完再回执，否则紧接着的 bay_point 会以为没开。
  if (reply.ok && !payload.target.startsWith('sub_')) await waitForEntries(payload.target);
  await ipc.agentToolReply(payload.callId, reply).catch(() => {});
}

/** 等某个目录的条目读回来（最多 ~1s）：空目录或读失败都不再等。 */
async function waitForEntries(dir: string): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    const pageId = dirPageShowing(dir);
    if (pageId && viewOf(pageId).entries.length) return;
    await new Promise((resolve) => window.setTimeout(resolve, 50));
  }
}

/** 工具提交的那份成品序列化成 `<src>/<dst>`：卡片、导出、缓存都从正文取，只有一处真相。 */
function serializeSubmission(sub: Submission): string {
  return sub.blocks
    .map((block) => (block.src ? `<src>${block.src}</src>\n<dst>${block.dst}</dst>` : `<dst>${block.dst}</dst>`))
    .join('\n\n');
}

/** 开着的、还在跟随最新的结果面板换成新内容；钉住旧份的不动。 */
function repaintOpenResults(): void {
  for (const id of displayedIds(w())) {
    const page = pageOf(id);
    if (page?.kind !== 'translation') continue;
    const sub = shownSubmission(id);
    if (sub) page.title = sub.title;
    paintResult(id);
  }
}

/** 把选择回给 agent：先送出去，再撤掉这张卡（送失败也只撤本地那张）。 */
async function answerPermission(pageId: string, permissionId: string, optionId: string): Promise<void> {
  const page = pageOf(pageId);
  // 授权来自哪个进程就回给哪个：换过绑定之后也不能把答案送到新 agent 那儿。
  const command = permissionOf(pageId)?.agent || (page ? pageAgent(page) : '');
  try {
    await ipc.agentPermission(command, permissionId, optionId);
  } catch (error) {
    toast(String(error));
  }
  if (permissionOf(pageId)?.permissionId === permissionId) clearPermission(pageId);
  paintChat(pageId);
}

/** ⌘F：在对话里找。查找条常驻在面板 HTML 里，这里只负责显形、聚焦、把上一次的词带回来。 */
function openFind(pageId: string): void {
  const state = findOf(pageId);
  state.open = true;
  state.index = 0;
  renderPanes();
  const input = document.querySelector<HTMLInputElement>(`[data-find="${pageId}"]`);
  input?.focus();
  input?.select();
  if (state.query.trim()) stepFind(pageId, 0);
}

function closeFindBar(pageId: string): void {
  closeFind(pageId);
  for (const hit of document.querySelectorAll('.chat > .hit')) hit.classList.remove('hit');
  renderPanes();
}

/** 跳到下一处（dir=±1）；dir=0 只刷新命中数与第一处，不动当前位置。 */
function stepFind(pageId: string, dir: number): void {
  const state = findOf(pageId);
  const hits = findHits(pageId);
  const counter = document.querySelector<HTMLElement>(`[data-findcnt="${pageId}"]`);
  const chat = document.querySelector<HTMLElement>(`.chat[data-chat="${pageId}"]`);
  if (!hits.length) {
    if (counter) counter.textContent = state.query.trim() ? t('无匹配') : '';
    return;
  }
  state.index = dir ? (state.index + dir + hits.length) % hits.length : Math.min(state.index, hits.length - 1);
  if (counter) counter.textContent = `${state.index + 1}/${hits.length}`;
  const target = chat?.children[hits[state.index]] as HTMLElement | undefined;
  if (!chat || !target) return;
  for (const hit of chat.querySelectorAll('.hit')) hit.classList.remove('hit');
  target.classList.add('hit');
  target.scrollIntoView({ block: 'nearest' });
}

/** 把一条命令补进输入框（不直接发送：参数还得人自己填）。 */
function applySlash(pageId: string, name: string): void {
  setDraft(pageId, `/${name}`);
  takeCommand(pageId);
  renderPanes();
  focusComposer(pageId);
}

/** 重画之后光标要回到输入框末尾：命令提成胶囊、引用删掉都会把 DOM 换掉。 */
function focusComposer(pageId: string): void {
  const box = document.querySelector<HTMLTextAreaElement>(`[data-composer="${pageId}"]`);
  if (!box) return;
  box.style.height = 'auto';
  box.style.height = `${Math.min(box.scrollHeight, 200)}px`;
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

/** 这块面板断了就重来一遍：还是它绑的那条启动命令，换的是进程。 */
function reconnectAgent(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.kind !== 'agent') return;
  if (!pageAgent(page)) {
    toast(t('先选一个 agent'));
    return;
  }
  void ensureAgent(page);
}

/** 这一轮已经由 Agent 自己通过 bay_progress 报过进度：被动兜底那条不再画。 */
const suppressedTurns = new Set<string>();

/** Agent 自己上报的进度：粒度由它定，Bay 只负责画；它说 done 或这一轮结束就清掉。 */
function onAgentTask(payload: AgentTaskEvent): void {
  suppressedTurns.add(payload.requestId);
  const path = `agent-report:${payload.requestId}:${payload.taskId}`;
  if (payload.state === 'done') {
    dropTask(path);
    return;
  }
  const pageId = pageIdOfCard(payload.requestId);
  const page = pageId ? pageOf(pageId) : undefined;
  const command = page ? pageAgent(page) : '';
  upsertTask({
    id: path,
    source: 'agent',
    icon: 'spark',
    title: payload.title,
    sub: payload.detail || t('Agent 任务'),
    done: payload.done,
    total: payload.total,
    unit: 'none',
    startedAt: Date.now(),
    pageId,
    cancel: command ? () => void stopTurn(command) : undefined,
  });
}

/** agent 的流式更新落到卡片上；一轮结束就喂这条命令的下一条。 */
function onAgentUpdate(payload: AgentUpdate): void {
  touchAgent(payload.agent);
  const pageId = applyUpdate(payload);
  if (payload.kind === 'tool' && payload.tool && !suppressedTurns.has(payload.requestId)) {
    // 被动兜底：一轮一条，标题取用户那句话，副标题跟着当前工具走。
    // Agent 自己用 bay_progress 上报时（suppressedTurns），这条就不出现。
    if (payload.tool.status === 'in_progress' || payload.tool.status === 'pending') {
      const card = cardOf(payload.requestId);
      const prompt = card?.prompt.trim().split('\n')[0] ?? '';
      upsertTask({
        id: `agent:${payload.agent}:${payload.requestId}`,
        source: 'agent',
        icon: 'spark',
        title: prompt || (card?.kind === 'translate' ? t('Agent 翻译') : t('Agent 任务')),
        sub: payload.tool.title || payload.tool.path || t('正在执行工具'),
        done: 0,
        total: 0,
        unit: 'none',
        startedAt: Date.now(),
        pageId: pageId ?? pageIdOfCard(payload.requestId),
        cancel: () => void stopTurn(payload.agent),
      });
    }
  }
  if (payload.kind === 'chunk' || payload.kind === 'tool') {
    // 流式只换这一张卡片：整块重画会把往上翻的位置和选中的字一起弄丢。
    patchCard(payload.requestId);
  } else if (pageId) {
    paintChat(pageId);
  }
  if (payload.kind === 'done' || payload.kind === 'error') {
    dropTask(`agent:${payload.agent}:${payload.requestId}`);
    const reportPrefix = `agent-report:${payload.requestId}:`;
    for (const task of taskList()) {
      if (task.id.startsWith(reportPrefix)) dropTask(task.id);
    }
    suppressedTurns.delete(payload.requestId);
    endTurn(payload.agent, payload.requestId);
    if (payload.kind === 'done' && payload.stopReason !== 'cancelled') rememberTranslation(payload.requestId);
    // 一轮收尾：正文兜底也能凑出一份成品（`bay_result` 送到了就用它，见承诺）。
    collectSubmission(payload.requestId);
    renderPanes();
    maybeAutoOpenResult(payload.requestId);
    pumpAgentQueue(payload.agent);
    // 回完的不是你正看着的那块面板：那枚标签行尾压一枚点，切回去才灭（清在 renderSidebar 里）。
    // 自己按了停止不算——你当时就盯着它。
    const watching = pageId === w().focused || (payload.kind === 'done' && payload.stopReason === 'cancelled');
    if (pageId && !watching) {
      markAttention(pageId);
      renderSidebar();
    }
  }
}

/**
 * 这一轮产出的成品进历史。工具提交的那份已经在历史里，这里只兜底正文标签；
 * 两者都没有就不记——空成就不该在竖条上占一根。
 */
function collectSubmission(requestId: string): void {
  const card = cardOf(requestId);
  const existing = submissionOfRequest(requestId);
  if (existing && !existing.done) {
    // 这一轮结束了：工具交的那份转完成态（进竖条、可导出），并写回卡片——
    // 复制 / 导出 / 缓存仍然从正文取。取消或失败的那份直接丢掉。
    if (card && (card.state === 'failed' || card.stopReason === 'cancelled')) {
      dropSubmission(requestId);
      delete card.progress;
      return;
    }
    finishSubmission(requestId);
    if (card) {
      card.raw = serializeSubmission(existing);
      card.text = submissionText(existing);
      delete card.progress;
    }
    return;
  }
  if (existing) return;
  if (!card || card.state === 'failed') return;
  // 正文兜底只认打了 `<dst>` 的译文：对话里的一句回答不是成品，不该进结果历史。
  if (!hasTranslatedBlocks(card.raw)) return;
  const sub = submissionFromCard(card);
  if (sub) pushSubmission(sub);
}

/**
 * 一轮结束后要不要把结果面板露出来：这一轮**有成品**就露出来，与请求从哪个入口发起无关。
 * 纯函数决定 create / reuse / none；`autoOpen` 只管「正常结束」和「用户关过就别再弹」。
 */
function maybeAutoOpenResult(requestId: string): void {
  const card = cardOf(requestId);
  const pageId = pageIdOfCard(requestId);
  const agentPage = pageId ? pageOf(pageId) : undefined;
  if (!card || !pageId || !agentPage) return;
  const sub = submissionOfRequest(requestId);
  if (!sub) return;
  const existing = existingResultPage();
  const decision = autoOpen({
    stopReason: card.stopReason,
    hasResultPanel: Boolean(existing),
    userClosed: conversationOf(pageId).userClosed,
  });
  if (decision === 'none') return;
  // 复用时不动焦点、不动面板区，只换内容；新建时也不抢焦点（用户可能正在挑下一个文件）。
  const page = existing ?? openResultPage(w(), store.compareOpenPlace, { focus: false });
  showSubmission(page.id, sub);
  renderAll();
}

/** 当前面板区里已经开着的结果面板：复用它，别越开越多。 */
function existingResultPage(): Page | undefined {
  for (const id of displayedIds(w())) {
    const page = pageOf(id);
    if (page?.kind === 'translation') return page;
  }
  return undefined;
}

/** 指的目标：按父目录分组，找显示着那个目录的目录页，滚到第一条可见处并圈上。 */
function pointAt(paths: string[]): number {
  const byDir = new Map<string, string[]>();
  for (const path of paths) {
    const dir = parentOf(path);
    const list = byDir.get(dir) ?? [];
    list.push(path);
    byDir.set(dir, list);
  }
  let hit = 0;
  for (const [dir, files] of byDir) {
    const pageId = dirPageShowing(dir);
    const page = pageId ? pageOf(pageId) : undefined;
    if (!pageId || !page) continue;
    const view = viewOf(pageId);
    const keys = new Set(files.map((path) => baseName(path)));
    const at = visibleEntries(page, view).findIndex((entry) => keys.has(entrySelectKey(view, entry)));
    if (at < 0) continue;
    revealIndex(pageId, at);
    renderAll();
    document.querySelectorAll<HTMLElement>(`.list[data-list="${pageId}"] .row`).forEach((row) => {
      if (!keys.has(row.dataset.name ?? '')) return;
      row.classList.add('ping');
      hit += 1;
      window.setTimeout(() => row.classList.remove('ping'), 2000);
    });
  }
  return hit;
}

/** 当前工作区里显示着某个目录的那一块目录页（比较时容忍末尾斜杠）。 */
function dirPageShowing(dir: string): string | undefined {
  const want = dir.replace(/\/+$/, '');
  for (const id of displayedIds(w())) {
    const page = pageOf(id);
    if (page?.kind === 'dir' && page.path.replace(/\/+$/, '') === want) return id;
  }
  return undefined;
}

/** 开的目标：`sub_...` 是某份译文的面板，其余按目录页处理。幂等，也不抢键盘焦点。 */
function openPanel(
  target: string,
  place: 'here' | 'beside',
): { ok: boolean; placed?: string; created?: boolean; error?: string } {
  const spot = place === 'beside' ? 'ownGroup' : 'group';
  if (target.startsWith('sub_')) {
    const sub = submissionOfId(target);
    if (!sub) return { ok: false, error: t('找不到这份译文（可能已经重启过 Bay）') };
    const open = existingResultPage();
    if (open) {
      if (!isDisplayed(w(), open.id)) openTab(open.id);
      showSubmission(open.id, sub);
      renderAll();
      return { ok: true, placed: 'here', created: false };
    }
    const page = openResultPage(w(), spot, { focus: false });
    showSubmission(page.id, sub);
    renderAll();
    return { ok: true, placed: place, created: true };
  }
  const open = dirPageShowing(target);
  if (open) {
    if (!isDisplayed(w(), open)) openTab(open);
    renderAll();
    return { ok: true, placed: 'here', created: false };
  }
  openDirPage(w(), target, spot);
  renderAll();
  return { ok: true, placed: place, created: true };
}

/* ============================== 菜单 ============================== */

/** 选中项里能翻的有几个：白名单命中的文件才算，目录与压缩包不算。 */
function translatableCount(page: Page): number {
  return translateTargets(page).length;
}

/** 搜索态不是某个目录的视图：这几项以面板目录为目标，键盘入口也在这里兜底。 */
const SEARCH_BLOCKED_ACTIONS: ActionId[] = ['paste', 'newFolder', 'newFile'];

/** 设置页没有目录、条目与视图：这些动作即使被键盘触发也不做任何事。 */
const DIR_ONLY_ACTIONS: ActionId[] = [
  'copyFiles',
  'cutFiles',
  'stageFiles',
  'paste',
  'newFolder',
  'newFile',
  'rename',
  'trash',
  'copyTo',
  'moveTo',
  'splitRow',
  'splitCol',
  'sort',
  'open',
  'openNewGroup',
  'openSplitRow',
  'openSplitCol',
  'copyName',
  'pinPath',
  'reveal',
  'terminal',
  'openTerminal',
  'openEditor',
  'viewChoice',
  'sortChoice',
  'filter',
  'refresh',
];

function filterBoxEl(pageId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"] .fbox`);
}

function filterInput(pageId: string): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(`.pane[data-pane="${pageId}"] .fbox input[data-search="${pageId}"]`);
}

/** 过滤：把这一格的过滤框展开叫起来（窄面板也走这里，不靠鼠标找输入框）。 */
function focusFilter(pageId: string): void {
  const box = filterBoxEl(pageId);
  const input = filterInput(pageId);
  if (!box || !input) return;
  box.classList.add('open');
  box.classList.remove('on');
  // 打开时框接管整条路径栏，面包屑让位——不然撑宽会把它们硬压掉近 150px。
  box.closest('.pathbar')?.classList.add('filtering');
  input.focus();
  input.select();
}

/** 过滤框收回：宽度还给路径；有词就留一个强调色 icon 当「过滤中」的记号。 */
function collapseFilter(pageId: string): void {
  const box = filterBoxEl(pageId);
  const input = filterInput(pageId);
  if (!box || !input) return;
  const word = input.value.trim();
  box.classList.remove('open');
  box.closest('.pathbar')?.classList.remove('filtering');
  box.classList.toggle('on', Boolean(word));
  const icon = box.querySelector<HTMLElement>('.ico');
  if (icon) icon.title = word ? t('过滤：{word}', { word }) : t('过滤 /');
}

/** 框内 Esc：清空过滤并收回（⌘↵ 的搜索态另走 leaveSearch）。 */
function clearFilter(pageId: string): void {
  const input = filterInput(pageId);
  if (!input) return;
  input.value = '';
  const view = viewOf(pageId);
  view.query = '';
  // 之前敲到一半、等缓冲的那一帧别在清空之后才落下来。
  view.nestTyping = false;
  input.blur();
  collapseFilter(pageId);
  paintRows(pageId);
  renderStatusBar();
}

function runAction(id: ActionId, pageId: string = w().focused, anchor?: HTMLElement): void {
  const page = pageOf(pageId);
  if (!page) return;
  // 非目录页没有目录、条目与视图，目录类动作直接忽略（工具栏已置灰，这里是键盘入口的兜底）。
  if (!isDirPage(page) && DIR_ONLY_ACTIONS.includes(id)) return;
  // 废纸篓页不能新建 / 重命名 / 粘贴：右键菜单、⇧⇧ 命令表与快捷键同口径，给一句提示而不是静默。
  if (blockedByTrash(page, id)) return;
  // 搜索态：这些动作要按「面板目录 + 名字」拼路径，而行里存的是完整路径——键盘入口在这里兜底。
  if (SEARCH_BLOCKED_ACTIONS.includes(id) && blockedBySearch(pageId, '做这个操作')) return;
  switch (id) {
    case 'copyPath':
      copyPaths(pageId);
      return;
    case 'translate':
      void translateSelection();
      return;
    case 'openAgent': {
      const opened = openAgent(w(), { focus: true }).page;
      renderAll();
      if (pageAgent(opened)) void ensureAgent(opened);
      return;
    }
    case 'copyFiles':
      copySelection('copy');
      return;
    case 'cutFiles':
      copySelection('cut');
      return;
    case 'stageFiles':
      stageSelection(pageId);
      return;
    case 'paste':
      void pasteInto();
      return;
    case 'newFolder':
      newFolder(pageId);
      return;
    case 'newFile':
      newFile(pageId);
      return;
    case 'rename':
      renameFirst(pageId);
      return;
    case 'trash':
      trashSelection(pageId);
      return;
    case 'restore':
      void restoreSelection(pageId);
      return;
    case 'deleteNow':
      void deleteSelectionNow(pageId);
      return;
    case 'emptyTrash':
      void emptyTrash(pageId);
      return;
    case 'copyTo':
      transfer(false);
      return;
    case 'moveTo':
      transfer(true);
      return;
    case 'splitRow':
      splitFocused('row');
      return;
    case 'splitCol':
      splitFocused('col');
      return;
    case 'sort':
      openSortMenu(anchor ?? document.querySelector<HTMLElement>('#wtoolbar [data-wact="sort"]'));
      return;
    case 'openTerminal': {
      const target = pageOf(pageId);
      if (target) openInApp('terminal', target.path);
      return;
    }
    case 'openEditor': {
      const target = pageOf(pageId);
      // 选中一个就打开选中的那条（文件或文件夹），否则打开面板的当前目录。
      const view = viewOf(pageId);
      const name = view.sel.size === 1 ? firstName(pageId) : null;
      const selected = name ? findEntry(pageId, name)?.path ?? null : null;
      if (target) openInApp('editor', openTarget('editor', target.path, selected, view.sel.size));
      return;
    }
    case 'toggleDark': {
      toggleTheme();
      return;
    }
    case 'filter':
      focusFilter(pageId);
      return;
    case 'hidden':
      showHiddenFiles(!store.showHidden);
      paintSettingsControls();
      renderStatusBar();
      return;
    case 'refresh': {
      // 搜索态里那块列表是搜索结果：重跑同一条搜索，而不是退回目录列表。
      invalidateColumns();
      const search = viewOf(pageId).search;
      refreshStarting(pageId);
      if (search) startSearch(pageId, search.query, search.expanded);
      else refreshPage(pageId);
      return;
    }
    case 'inspector':
      toggleInspector();
      return;
    case 'reveal': {
      const key = firstName(pageId);
      const entry = key ? findEntry(pageId, key) : undefined;
      revealPath(entry?.path ?? pageOf(pageId)?.path ?? '');
      return;
    }
    case 'terminal': {
      const key = firstName(pageId);
      const entry = key ? findEntry(pageId, key) : undefined;
      openInApp('terminal', entry?.path ?? pageOf(pageId)?.path ?? '');
      return;
    }
    default:
      return;
  }
}

/* ---------- 场景表 → 菜单项 ---------- */

function menuContext(page: Page, over: Partial<MenuContext> = {}): MenuContext {
  const view = viewOf(page.id);
  const search = Boolean(view.search);
  return {
    page,
    trash: isTrashPage(page),
    sel: search ? selectedEntries(page, view).length : view.sel.size,
    search,
    clip: clipCount(store.clipboard, store.systemClip),
    open: isOpen(w(), page.id),
    // 行菜单问的是右键那一条的路径；面板 / 标签 / 快速命令没有行，问当前路径。
    pinTaken: w().pages.some((other) => other.pinned && other.pinPath === (over.lead?.path ?? page.path)),
    leadPath: over.lead?.path,
    // 撑满时只看得到一块：面板菜单里的「单栏」与「复制到」都按这个口径收掉。
    panes: maximizedPane() ? 1 : paneCount(w()),
    showHidden: store.showHidden,
    inspector: inspectorOpen(),
    terminal: chosenApp('terminal')?.name ?? '',
    editor: chosenApp('editor')?.name ?? '',
    dark: isDark(),
    theme: store.theme,
    targets: maximizedPane() ? [] : transferTargets(page),
    translateEnabled: store.translateEnabled,
    translatable: translatableCount(page),
    quickLangs: store.translateQuickLangs,
    leadEdits: over.lead ? canEditText(over.lead.name, store.doubleClickEdit, store.doubleClickPatterns) : false,
    pageText: page.kind === 'scratch' ? editorText(page.id) : undefined,
    ...over,
  };
}

/** 复制/移动到哪些面板：当前面板区里除自己以外的目录面板，同目录排除、同路径只留一条。 */
function transferTargets(page: Page): MenuTarget[] {
  const seen = new Set([page.path]);
  const targets: MenuTarget[] = [];
  for (const id of displayedIds(w())) {
    if (id === page.id) continue;
    const other = pageOf(id);
    if (!other || other.kind !== 'dir' || isTrashPage(other) || seen.has(other.path)) continue;
    seen.add(other.path);
    targets.push({ pageId: other.id, label: `「${baseName(other.path)}」`, path: other.path });
  }
  return targets;
}

/** 行菜单要打开的路径：右键那一条 + 选中的其它条目（搜索态下 sel 里存的是完整路径）。 */
function selectedPaths(pageId: string, lead: string): string[] {
  const page = pageOf(pageId);
  if (!page) return [];
  const view = viewOf(pageId);
  const paths = visibleEntries(page, view)
    .filter((entry) => view.sel.has(entrySelectKey(view, entry)))
    .map((entry) => entry.path);
  if (!paths.includes(lead)) paths.unshift(lead);
  return paths;
}

/** 「打开方式」子菜单：应用列表现取，拿到前引擎先显示一行加载态。 */
function openWithEntry(pageId: string, path: string): MenuEntry {
  return {
    label: t('打开方式'),
    lazy: (fill) => {
      void ipc
        .openApps(path)
        .then((targets) => fill(openWithItems(pageId, path, targets)))
        .catch((error: unknown) => {
          toast(toFsError(error).message);
          fill([]);
        });
    },
  };
}

/** 默认应用在列表最前（后端排好），这里只负责带图标、标注与末尾的「其他…」。 */
function openWithItems(pageId: string, lead: string, targets: OpenTarget[]): MenuEntry[] {
  const items: MenuEntry[] = targets.map((target) => ({
    label: target.name,
    ...(target.default ? { hint: t('默认') } : {}),
    ...(target.icon ? { icon: `<img class="micon" src="${target.icon}" alt="">` } : {}),
    act: () => openPathsWith(pageId, lead, target.bundle),
  }));
  if (!items.length) return items;
  return [...items, { sep: true }, { label: t('其他…'), icon: I.more, act: () => void chooseAndOpenWith(pageId, lead) }];
}

/** 多选时用同一个应用把选中的条目逐个交给它打开。 */
function openPathsWith(pageId: string, lead: string, bundle: string): void {
  for (const path of selectedPaths(pageId, lead)) {
    void ipc.openWithApp(bundle, path).catch((error: unknown) => toast(toFsError(error).message));
  }
}

/** 「其他…」：系统面板挑任意应用，再把这一批条目交给它。 */
async function chooseAndOpenWith(pageId: string, lead: string): Promise<void> {
  const paths = selectedPaths(pageId, lead);
  if (!paths.length) return;
  try {
    const app = await ipc.chooseApp();
    if (!app) return;
    for (const path of paths) {
      void ipc.openWithApp(app.id, path).catch((error: unknown) => toast(toFsError(error).message));
    }
  } catch (error) {
    toast(toFsError(error).message);
  }
}

/** 场景描述 → 引擎要的菜单项；执行统一收口到 runMenu。 */
function toEntries(nodes: MenuNode[], pageId: string): MenuEntry[] {
  return nodes.map((node) => {
    if ('sep' in node) return { sep: true };
    // 打开方式的子菜单要问 LaunchServices，只有展开那一刻才知道列什么。
    if (node.run === 'openWith' && node.arg) return openWithEntry(pageId, node.arg);
    return {
      label: node.label,
      ...(node.hint ? { hint: node.hint } : {}),
      ...(node.check === undefined ? {} : { check: node.check }),
      ...(node.icon ? { icon: node.icon } : {}),
      ...(node.sub ? { sub: toEntries(node.sub, pageId) } : {}),
      act: () => runMenu(node.run, node.arg, pageId),
    };
  });
}

function showNodes(nodes: MenuNode[], pageId: string, x: number, y: number, label: string): void {
  showMenu(x, y, toEntries(nodes, pageId), label);
}

function rowMenu(pageId: string, name: string, x: number, y: number): void {
  const page = pageOf(pageId);
  const lead = findEntry(pageId, name);
  if (!page || !lead) return;
  showNodes(rowMenuNodes(menuContext(page, { lead })), pageId, x, y, t('文件'));
}

function paneMenu(pageId: string, x: number, y: number): void {
  const page = pageOf(pageId);
  if (!page) return;
  showNodes(paneMenuNodes(menuContext(page)), pageId, x, y, paneKindLabel(page));
}

function tabMenu(pageId: string, x: number, y: number): void {
  const page = pageOf(pageId);
  if (!page) return;
  showNodes(tabMenuNodes(menuContext(page)), pageId, x, y, t('标签'));
}

function workspaceMenu(x: number, y: number): void {
  showNodes(workspaceMenuNodes(w().color, store.workspaces.length > 1), w().focused, x, y, t('工作区'));
}

/** 工具栏空白处的右键：入口只有一条，编辑面板自己管分组与拖放。 */
function toolbarMenu(x: number, y: number): void {
  showMenu(x, y, [{ label: t('编辑工具栏…'), icon: I.pencil, act: () => openToolbarEditor() }], t('工具栏'));
}

/** 工具栏搬运控件的下拉：每个目标一条，复制与移动各一组。 */
function transferMenuAt(anchor: HTMLElement): void {
  const page = currentPage();
  if (!page) return;
  const rect = anchor.getBoundingClientRect();
  showNodes(transferMenu(menuContext(page)), page.id, rect.right - 210, rect.bottom + 4, t('复制或移动'));
}

/** 工具栏「排序」按钮：同一套排序项（键 + 方向两个单选组）。 */
function openSortMenu(anchor: HTMLElement | null): void {
  const page = currentPage();
  const rect = anchor?.getBoundingClientRect();
  if (!page || !rect) return;
  showMenu(rect.left - 60, rect.bottom + 4, toEntries(sortItems(page), page.id), t('排序方式'));
}

/**
 * 设置页那条命令只是**新面板的默认值**：改它不动已经在跑的进程，也不改已有面板的绑定。
 */
function applyAgentCommand(command: string): void {
  setAgentCommand(command);
  renderAll();
}

/**
 * 面板头的选择器：改的是**这一块面板**绑哪条命令。
 * 目标是内置项就换绑定；自定义命令去设置页改默认值（面板头没有输入框）。
 */
function agentMenuAt(anchor: HTMLElement): void {
  const pageId = paneIdOf(anchor);
  const page = pageId ? pageOf(pageId) : undefined;
  if (!page || page.kind !== 'agent') return;
  const current = presetByCommand(pageAgent(page));
  const entries: MenuEntry[] = [
    // 每项后面挂一句落地情况；共享这条命令的面板会被一起牵连，先说清。
    ...AGENT_PRESETS.map((preset) => {
      const shared = sharedPanes(preset.command, page.id);
      const word = agentRowState(preset.command, false, agentLink(), agentProbes()).word;
      const on = current?.id === preset.id;
      return {
        label: preset.name,
        hint: on ? t('这块面板在用') : agentMenuHint(word, shared, preset.name),
        check: on,
        act: () => bindAgent(page, preset.command),
      };
    }),
    // 设置里配的那条自定义命令（不是四个内置项之一）：留一条能直接绑到这块面板。
    ...(store.agentCommand && !presetByCommand(store.agentCommand)
      ? [
          {
            label: t('用默认值：{cmd}', { cmd: agentCommandLabel(store.agentCommand) }),
            check: pageAgent(page) === store.agentCommand,
            act: () => bindAgent(page, store.agentCommand),
          } as MenuEntry,
        ]
      : []),
    { sep: true },
    {
      label: t('自定义命令…'),
      hint: t('在设置里改默认值'),
      act: () => {
        openSettings();
        setSettingsModule('agent');
        renderAll();
        document.querySelector<HTMLInputElement>('[data-agentcmd]')?.focus();
      },
    },
  ];
  const rect = anchor.getBoundingClientRect();
  showMenu(rect.right - 220, rect.bottom + 4, entries, 'Agent');
}

/**
 * 换这一块面板的 agent：目标命令已有进程就复用；旧命令要是没面板再用了，就把它收掉。
 * 这块面板在旧进程上的会话身份作废（新进程上懒建新的），对话记录留着——新 agent 看不到上文。
 */
function bindAgent(page: Page, command: string): void {
  const old = pageAgent(page);
  if (!command || command === old) return;
  page.agent = command;
  // 这块面板的旧会话作废：存档里那条 session / cwd / agent 一起清掉，下一条消息在新进程上建新的。
  // 旧命令是共用的时候，它手上跑着的可能是**别的面板**那一轮——后端「丢会话」会连那一轮一起清，
  // 所以只在这一轮不是别人的时候才丢；存档里那条旧身份下次启动会按新命令自然换掉。
  const turn = runningRequestId(old);
  const busyElsewhere = Boolean(turn && pageIdOfCard(turn) !== page.id);
  if (old && !busyElsewhere) void ipc.agentNewSession(page.id, old).catch(() => {});
  if (old && !sharedPanes(old, page.id)) {
    void ipc.agentStop(old).catch(() => {});
    setAgentRuntime(old, {
      connected: false,
      connecting: false,
      name: '',
      config: [],
      commands: [],
      authMethods: [],
      sessionError: null,
      error: '',
      dir: '',
    });
  }
  scheduleSave();
  renderAll();
  // 面板就在屏幕上：按新命令立刻连一次，别让模型胶囊空着等人去点验证。
  void ensureAgent(page, { quiet: true });
}

/**
 * 设置页的开关：打开就是「新面板默认用它」，关掉就是清掉默认值。
 * 已经在跑的进程不动——面板各自的绑定在面板头里换。
 */
function toggleAgentSwitch(id: string): void {
  const preset = AGENT_PRESETS.find((item) => item.id === id);
  if (!preset) return;
  const on = presetByCommand(store.agentCommand)?.id === preset.id;
  applyAgentCommand(on ? '' : presetCommand(preset));
  // 老布局里没绑定命令的面板跟着默认值走；默认值一清，没面板再用的进程该收了。
  stopOrphanedAgent();
  renderAll();
}

function appMenuAt(kind: ExternalAppKind, anchor: HTMLElement): void {
  const apps = externalApps(kind);
  const chosen = chosenApp(kind)?.id ?? '';
  const entries: MenuEntry[] = [
    ...apps.map((app) => ({ label: app.name, check: app.id === chosen, act: () => void pickApp(kind, app) })),
    ...(apps.length ? [{ sep: true } as MenuEntry] : []),
    { label: t('选择其他应用…'), act: () => void chooseApp(kind) },
  ];
  const rect = anchor.getBoundingClientRect();
  showMenu(rect.right - 220, rect.bottom + 4, entries, kind === 'terminal' ? t('默认终端') : t('默认编辑器'));
}

/** 记住选择：只存 bundle id，再拉一次清单把显示名（自定义应用的名字也从这里来）。 */
async function pickApp(kind: ExternalAppKind, app: ExternalApp): Promise<void> {
  if (kind === 'terminal') store.terminalApp = app.id;
  else store.editorApp = app.id;
  scheduleSave();
  await loadExternalApps(store.terminalApp, store.editorApp);
  renderAll();
}

/** 目标语言：一个菜单行；7 个语言塞进分段控件会挤成两条。 */
function settingsLangMenuAt(anchor: HTMLElement): void {
  const entries: MenuEntry[] = (Object.keys(LANG_LABEL) as TranslateLang[]).map((lang) => ({
    label: t(LANG_LABEL[lang]),
    check: store.translateLang === lang,
    act: () => {
      applySetting('translateLang', lang);
      renderAll();
    },
  }));
  const rect = anchor.getBoundingClientRect();
  showMenu(rect.right - 170, rect.bottom + 4, entries, t('目标语言'));
}

/** 「在访达中显示」交给谁：写的是系统文件夹默认应用，重启后生效。 */
function finderMenuAt(anchor: HTMLElement): void {
  const entries: MenuEntry[] = [
    { label: t('访达'), check: !store.replaceFinder, act: () => void setReplaceFinder(false) },
    { label: 'Bay', check: store.replaceFinder, act: () => void setReplaceFinder(true) },
  ];
  const rect = anchor.getBoundingClientRect();
  showMenu(rect.right - 180, rect.bottom + 4, entries, t('「在访达中显示」使用'));
}

/** 写系统默认应用：失败要回退，不能让设置里显示的和系统里不一致。 */
async function setReplaceFinder(replace: boolean): Promise<void> {
  if (replace === store.replaceFinder) return;
  const before = store.replaceFinder;
  store.replaceFinder = replace;
  scheduleSave();
  renderAll();
  try {
    await ipc.setFolderHandler(replace);
  } catch (error) {
    store.replaceFinder = before;
    scheduleSave();
    renderAll();
    toast(toFsError(error).message);
    return;
  }
  // 重启前读回来仍是访达：状态条据此说「待重启」。
  store.folderIsBay = await ipc
    .folderHandler()
    .then((handler) => handler.isBay)
    .catch(() => store.folderIsBay);
  renderAll();
  toast(replace ? t('已写入系统设置：重启系统后生效') : t('已改回访达：重启系统后生效'));
}

/** 自定义应用：系统面板挑一个 .app；取消时什么都不做。 */
async function chooseApp(kind: ExternalAppKind): Promise<void> {
  try {
    const app = await ipc.chooseApp();
    if (app) await pickApp(kind, app);
  } catch (error) {
    toast(toFsError(error).message);
  }
}

/** 打开终端或编辑器：用设置里选中的应用打开目录；失败时把后端给的 stderr 当提示。 */
function openInApp(kind: ExternalAppKind, path: string): void {
  if (!path) return;
  const app = chosenApp(kind);
  if (!app) {
    toast(kind === 'editor' ? t('没有检测到编辑器，去设置里选一个') : t('没有检测到终端，去设置里选一个'));
    return;
  }
  void ipc.openWithApp(app.id, path).catch((error) => toast(toFsError(error).message));
}

/** 外观主键：直接切明暗；从「跟随系统」切到与当前观感相反的那一档。 */
function toggleTheme(): void {
  // 外观控件现在在侧栏底部：换了档，那枚主键的图标与文案要跟着变。
  if (applySetting('theme', isDark() ? 'light' : 'dark')) renderAll();
  else renderSidebar();
}

/** 菜单动作的执行口：场景表只给 id 与参数，状态与 IPC 都留在这里。 */
function runMenu(run: MenuRun, arg: string | undefined, pageId: string): void {
  const page = pageOf(pageId);
  const pagePath = page?.path ?? '';
  switch (run) {
    case 'editText':
      if (arg) openEditorAt(arg);
      return;
    case 'open': {
      if (!arg) return;
      // 菜单带的是绝对路径；行身份在目录态是名字，搜索态就是路径。
      openEntry(pageId, viewOf(pageId).search ? arg : baseName(arg));
      return;
    }
    case 'openNewGroup':
      if (arg) openInNewGroupAt(arg);
      return;
    case 'openSplitRow':
      if (arg) splitToPathAt(arg, 'row');
      return;
    case 'openSplitCol':
      if (arg) splitToPathAt(arg, 'col');
      return;
    case 'copyName':
      copyNames(pageId);
      return;
    case 'copyFiles':
      copySelection('copy');
      return;
    case 'cutFiles':
      copySelection('cut');
      return;
    case 'stageFiles':
      stageSelection(pageId);
      return;
    case 'paste':
      void pasteInto();
      return;
    case 'copyPath':
      copyPaths(pageId);
      return;
    case 'pinPath':
      if (arg) pinPath(arg);
      return;
    case 'pinPage':
      pinTab(pageId);
      return;
    case 'pinLead': {
      if (!arg) return;
      // 右键那一条可能是文件夹：按它自己的种类固定，与菜单可用性同一个判据；行被外部改掉就按文件处理。
      const lead = page ? visibleEntries(page, viewOf(pageId)).find((entry) => entry.path === arg) : undefined;
      pinPath(arg, !lead || !isDirEntry(lead));
      return;
    }
    case 'unpinPage':
      unpinTab(pageId);
      return;
    case 'renamePin':
      startPinRename(pageId);
      return;
    case 'pinCurrent':
      // 漂移中的固定标签：按它此刻的目录另开一枚固定标签，走行菜单固定同一个入口。
      if (pagePath) pinPath(pagePath);
      return;
    case 'openTab':
      openTab(pageId);
      return;
    case 'closeTab':
      closeTab(pageId);
      return;
    case 'sessionsList':
      openSessionsPage();
      return;
    case 'demoMode':
      toggleDemo(pageId);
      return;
    case 'insertImage':
      void insertImageFromPicker(pageId);
      return;
    case 'insertTable':
      insertTableAtCursor(pageId);
      return;
    case 'scratchSave':
      openScratchSave();
      return;
    case 'scratchFresh':
      freshScratch(pageId);
      return;
    case 'scratchCopy':
      copyScratch(pageId);
      return;
    case 'formatDoc':
      if (page?.kind === 'scratch') formatDocument(pageId, scratchVirtualPath(scratchTypeOf(page)));
      else formatDocument(pageId, pagePath);
      return;
    case 'zoomIn':
      zoomEditor(pageId, 1);
      return;
    case 'zoomOut':
      zoomEditor(pageId, -1);
      return;
    case 'zoomReset':
      resetEditorZoom(pageId);
      return;
    case 'newFolder':
      newFolder(pageId);
      return;
    case 'newFile':
      newFile(pageId);
      return;
    case 'rename':
      renameFirst(pageId);
      return;
    case 'trash':
      trashSelection(pageId);
      return;
    case 'restore':
      void restoreSelection(pageId);
      return;
    case 'deleteNow':
      void deleteSelectionNow(pageId);
      return;
    case 'emptyTrash':
      void emptyTrash(pageId);
      return;
    case 'newGroup':
      void newGroup();
      return;
    case 'splitRow':
      splitFocused('row');
      return;
    case 'splitCol':
      splitFocused('col');
      return;
    case 'single':
      toSinglePaneAction();
      return;
    case 'reveal':
      revealPath(arg ?? pagePath);
      return;
    case 'terminal':
      openInApp('terminal', arg ?? pagePath);
      return;
    case 'help':
      openDocPage('help');
      return;
    case 'changelog':
      openDocPage('changelog');
      return;
    case 'hidden':
    case 'refresh':
    case 'inspector':
      // 这三个动作在动作表里（工具栏也有入口），实现留在 runAction —— 菜单这条入口别漏。
      runAction(run, pageId);
      return;
    case 'copyTo':
      transferTo(false, arg);
      return;
    case 'moveTo':
      transferTo(true, arg);
      return;
    case 'compress':
      if (arg) compressSelection(pageId, arg);
      return;
    case 'extract':
      if (arg) extractArchive(arg);
      return;
    case 'translate':
      void translateSelection();
      return;
    case 'openAgent': {
      const opened = openAgent(w(), { focus: true }).page;
      renderAll();
      if (pageAgent(opened)) void ensureAgent(opened);
      return;
    }
    case 'translateTo':
      void translateSelection(arg as TranslateLang);
      return;
    case 'setView':
      setViewMode(pageId, VIEW_MODES.includes(arg as ViewMode) ? (arg as ViewMode) : 'list');
      return;
    case 'setSkin':
      if (arg) {
        if (applySetting('skin', arg)) renderAll();
        else renderStatusBar();
      }
      return;
    case 'setThemeMode':
      if (arg) {
        if (applySetting('theme', arg)) renderAll();
        else renderStatusBar();
      }
      return;
    case 'setFileIcons':
      if (arg) {
        if (applySetting('fileIcons', arg)) renderAll();
        else renderStatusBar();
      }
      return;
    case 'setSortKey':
      setSortKey(pageId, (arg as SortKey | undefined) ?? 'name');
      return;
    case 'setSortDir':
      setSortDir(pageId, arg === '-1' ? -1 : 1);
      return;
    case 'setColor':
      setWorkspaceColor((arg as SpaceColor | undefined) ?? 'blue');
      return;
    case 'workspaceRename':
      startWorkspaceRename();
      return;
    case 'workspaceDuplicate':
      duplicateWorkspace();
      return;
    case 'workspaceNew':
      newWorkspace();
      return;
    case 'workspaceDelete':
      deleteWorkspace();
      return;
    case 'viewChoice':
    case 'sortChoice':
      // 子菜单标题，只有展开行为，不会被真正执行。
      return;
    default:
      return;
  }
}

function setViewMode(pageId: string, mode: ViewMode): void {
  const page = pageOf(pageId);
  if (!page || page.mode === mode) return;
  page.mode = mode;
  // 就地展开只属于列表：换成图标 / 分栏就一起收起来。
  if (mode !== 'list') {
    const view = viewOf(pageId);
    view.expanded = undefined;
    view.nested = undefined;
  }
  paintPane(pageId);
  // 换到分栏（或从分栏换走）会改变要看住的目录集合：祖先栏与预览栏跟着进出监听。
  syncWatchers();
  renderStatusBar();
  scheduleSave();
}

function setSortKey(pageId: string, key: SortKey): void {
  const page = pageOf(pageId);
  if (!page) return;
  page.sort = { key, dir: page.sort.dir };
  paintPane(pageId);
  renderStatusBar();
  scheduleSave();
}

function setSortDir(pageId: string, dir: 1 | -1): void {
  const page = pageOf(pageId);
  if (!page) return;
  page.sort = { key: page.sort.key, dir };
  paintPane(pageId);
  renderStatusBar();
  scheduleSave();
}

function setWorkspaceColor(color: SpaceColor): void {
  w().color = color;
  renderSidebar();
  scheduleSave();
}

/** 点表头：同一键再点一次翻方向（菜单里改成显式的升序/降序两项）。 */
function toggleSort(pageId: string, key: SortKey): void {
  const page = pageOf(pageId);
  if (!page) return;
  page.sort = page.sort.key === key ? { key, dir: page.sort.dir === 1 ? -1 : 1 } : { key, dir: 1 };
  paintPane(pageId);
  renderStatusBar();
  scheduleSave();
}

/** WKWebView 里 execCommand 比 Clipboard API 稳。 */
function copyText(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.left = '-1000px';
  document.body.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  return copied;
}

/** 复制路径：有选中就复制选中项，没有就复制当前目录；编辑页这类页面复制自己的路径。 */
function copyPaths(pageId: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  if (!page.path) {
    toast(t('这个页面没有路径可复制'));
    return;
  }
  const picked = selectionPaths(pageId);
  const paths = picked.length ? picked : [page.path];
  if (!copyText(paths.join('\n'))) {
    toast(t('复制失败'));
    return;
  }
  toast(paths.length > 1 ? t('已复制 {n} 条路径', { n: paths.length }) : t('已复制路径'));
}

/** 便签的「复制全文」：正文整段进剪贴板，接着贴到别处去。 */
function copyScratch(pageId: string): void {
  const page = pageOf(pageId);
  if (!page || page.kind !== 'scratch') return;
  const text = editorText(pageId);
  if (!text.trim()) {
    toast(t('便签是空的，先粘贴点东西'));
    return;
  }
  if (!copyText(text)) {
    toast(t('复制失败'));
    return;
  }
  toast(t('已复制便签全文'));
}

function copyNames(pageId: string): void {
  const page = pageOf(pageId);
  if (!page) return;
  const names = selectedEntries(page, viewOf(pageId)).map((entry) => entry.name);
  if (!names.length) return;
  if (!copyText(names.join('\n'))) {
    toast(t('复制失败'));
    return;
  }
  toast(names.length > 1 ? t('已复制 {n} 个名称', { n: names.length }) : t('已复制名称'));
}

/* ============================== DOM 事件 ============================== */

function paneIdOf(element: Element | null): string | null {
  return element?.closest<HTMLElement>('.pane')?.dataset.pane ?? null;
}

function pathAction(pageId: string, action: string, anchor: HTMLElement): void {
  if (action.startsWith('ed-') || action.startsWith('scratch-')) {
    editorAction(pageId, action, anchor);
    return;
  }
  if (action === 'search-close') leaveSearch(pageId);
  else if (action === 'maximize') maximizePane(pageId);
  else if (action === 'close') closeTab(pageId);
  else if (action === 'back') goBack(pageId);
  else if (action === 'fwd') goForward(pageId);
  else if (action === 'more') {
    const rect = anchor.getBoundingClientRect();
    paneMenu(pageId, rect.left - 150, rect.bottom + 4);
  }
}

/** 编辑页 / 便签工具区那几个按钮。 */
function editorAction(pageId: string, action: string, anchor: HTMLElement): void {
  const page = pageOf(pageId);
  if (!page || (page.kind !== 'editor' && page.kind !== 'scratch')) return;
  const scratch = page.kind === 'scratch';
  if (action === 'scratch-type') {
    openScratchTypeMenu(anchor, page);
    return;
  }
  if (action === 'scratch-save') {
    openScratchSave();
    return;
  }
  if (action === 'scratch-fresh') {
    freshScratch(pageId);
    return;
  }
  if (action === 'ed-mode') {
    const mode = anchor.dataset.mode;
    if (mode === 'edit' || mode === 'preview' || mode === 'live') setEditorMode(pageId, mode);
    return;
  }
  if (action === 'ed-demo') {
    if (!scratch) toggleDemo(pageId);
    return;
  }
  if (action === 'ed-save') {
    if (scratch) openScratchSave();
    else void saveEditor(pageId);
    return;
  }
  if (action === 'ed-format') {
    formatDocument(pageId, scratch ? scratchVirtualPath(scratchTypeOf(page)) : page.path);
    return;
  }
  if (action === 'ed-keys') {
    // 右下角那枚「?」：贴着它开，浮层自己往上翻、处理外部点击与 Esc。
    showEditorKeys(anchor, scratch ? scratchMarkdown(scratchTypeOf(page)) : isMarkdownName(page.path), scratch);
    return;
  }
  if (action === 'ed-outline') {
    toggleOutline(pageId);
    return;
  }
  if (action === 'ed-outline-line') {
    jumpToOutline(pageId, Number(anchor.dataset.line ?? 0));
    return;
  }
  if (action === 'ed-outline-fold') {
    toggleOutlineFold(pageId, Number(anchor.dataset.index ?? -1));
    return;
  }
  // 其余 ed- 动作（补存草稿 / 载入磁盘 / 冲突 / 外部打开）只对文件编辑页有意义。
  if (scratch) return;
  if (action === 'ed-draft-restore') {
    restoreDraft(pageId);
    return;
  }
  if (action === 'ed-draft-drop') {
    discardDraft(pageId);
    return;
  }
  if (action === 'ed-reload') {
    reloadEditor(pageId);
    return;
  }
  if (action === 'ed-keep') {
    keepMine(pageId);
    return;
  }
  if (action === 'ed-external') {
    void ipc.openPath(page.path).catch((error) => {
      const failure = toFsError(error);
      log.error('ui.open.path.fail', '打开失败', [['code', failure.code], ['from', 'editor-head']]);
      toast(failure.message);
    });
    return;
  }
  if (action === 'ed-preview') {
    void openPreview(page.path);
    return;
  }
  if (action === 'more') {
    const rect = anchor.getBoundingClientRect();
    paneMenu(pageId, rect.left - 150, rect.bottom + 4);
  }
}

/** 分数条：按住两侧之间的缝拖动，改这一条切分的比例；松开才写盘。 */
function wireGripDrag(): void {
  document.addEventListener('pointerdown', (event) => {
    const grip = (event.target as HTMLElement).closest<HTMLElement>('.grip');
    if (!grip) return;
    const split = grip.closest<HTMLElement>('.split');
    const panes = document.getElementById('panes');
    if (!split || !panes) return;
    const cells = [...split.children].filter((child) => child.classList.contains('cell')) as HTMLElement[];
    if (cells.length !== 2) return;
    event.preventDefault();

    // 定位这条缝：从根往下每过一层记下走的是 0 还是 1（数 .cell，缝本身不算）。
    const path: number[] = [];
    let node: HTMLElement | null = split;
    while (node && node !== panes) {
      const cell = node.parentElement;
      if (!cell?.classList.contains('cell')) {
        node = node.parentElement;
        continue;
      }
      const parent = cell.parentElement;
      if (!parent?.classList.contains('split')) break;
      const siblings = [...parent.children].filter((child) => child.classList.contains('cell'));
      path.unshift(siblings.indexOf(cell));
      node = parent;
    }

    const vertical = split.classList.contains('v');
    const box = split.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const size = vertical ? box.height : box.width;
      if (size < 40) return;
      const at = ((vertical ? ev.clientY - box.top : ev.clientX - box.left) / size) * 100;
      cells[0].style.flex = `${at}`;
      cells[1].style.flex = `${100 - at}`;
      setGroupRatio(w(), path, at / 100);
    };
    const up = () => {
      grip.classList.remove('on');
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      scheduleSave();
    };
    grip.classList.add('on');
    grip.setPointerCapture(event.pointerId);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
  });
}

/* ========================= 面板头拖动 ========================= */

/**
 * 面板头那条抓手：把整块面板搬到同面板区的另一块上——中间互换，四边停靠到那一侧。
 * 落点只在指针底下那块面板里算：自己的面板、算出来几何没动的落点都不亮预览（不算落点）；
 * 松在面板区外、Esc、pointercancel 都是取消。拖动期间落点预览半块，松手才改树并写盘。
 */
function wirePaneDrag(): void {
  type Zone = PaneDrop;
  type PaneDrag = { page: string; src: HTMLElement; ghost: HTMLElement; box: HTMLElement | null; zone: Zone | null; target: string | null };

  let press: { page: string; el: HTMLElement; x: number; y: number } | null = null;
  let drag: PaneDrag | null = null;

  const ZONE_LABEL: Record<Zone, string> = {
    center: t('互换'),
    left: t('靠左'),
    right: t('靠右'),
    top: t('靠上'),
    bottom: t('靠下'),
  };

  /** 指针落在这块面板的哪一格：正中 50%×50% 互换，其余归最近的那条边。 */
  const zoneOf = (el: HTMLElement, x: number, y: number): Zone => {
    const r = el.getBoundingClientRect();
    const cx = x - r.left;
    const cy = y - r.top;
    if (Math.abs(cx - r.width / 2) < r.width * 0.25 && Math.abs(cy - r.height / 2) < r.height * 0.25) return 'center';
    return [
      ['left', cx],
      ['right', r.width - cx],
      ['top', cy],
      ['bottom', r.height - cy],
    ].sort((a, b) => (a[1] as number) - (b[1] as number))[0][0] as Zone;
  };

  /** 这一拖能落到哪块面板：不是自己那块、算出来真挪了东西才算。 */
  const dropAt = (x: number, y: number): { el: HTMLElement; zone: Zone } | null => {
    if (!drag) return null;
    const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('.pane');
    if (!hit || hit === drag.src || !hit.dataset.pane) return null;
    // 指针落在落点预览上时 elementFromPoint 拿到的是预览本身，认回它所在的那块面板。
    const target = hit.dataset.pane;
    const zone = zoneOf(hit, x, y) as Zone;
    const node = curGroup(w());
    if (!node) return null;
    const next = L.dockPane(node, drag.page, target, zone);
    if (!next || !L.layoutMoved(node, next)) return null;
    return { el: hit, zone };
  };

  const clearPreview = (): void => {
    drag?.box?.remove();
    if (drag) {
      drag.box = null;
      drag.zone = null;
      drag.target = null;
    }
  };

  const setPreview = (el: HTMLElement, zone: Zone): void => {
    if (!drag || (drag.box && drag.zone === zone && drag.box.parentElement === el)) return;
    clearPreview();
    const box = document.createElement('div');
    box.className = `dz ${zone}`;
    box.innerHTML = `<span>${esc(ZONE_LABEL[zone])}</span>`;
    el.append(box);
    drag.box = box;
    drag.zone = zone;
    // 先就位再淡入：opacity 过渡在 --d1 里，不从 0 起步会闪一下。
    requestAnimationFrame(() => box.classList.add('on'));
  };

  const placeGhost = (x: number, y: number): void => {
    if (!drag) return;
    drag.ghost.style.transform = `translate(${x + 14}px, ${y + 12}px)`;
  };

  const track = (event: PointerEvent): void => {
    placeGhost(event.clientX, event.clientY);
    const hit = dropAt(event.clientX, event.clientY);
    if (!hit) {
      clearPreview();
      drag?.ghost.classList.add('blocked');
      return;
    }
    drag?.ghost.classList.remove('blocked');
    setPreview(hit.el, hit.zone);
    if (drag) drag.target = hit.el.dataset.pane ?? null;
  };

  const begin = (event: PointerEvent): void => {
    if (!press) return;
    const page = pageOf(press.page);
    // 胶囊上的名字跟侧栏同一套：固定标签用固定名，目录页用末段，全局页用壳名。
    const name = page ? (page.pinned ? page.pinName || baseName(page.pinPath) : shellPageName(page)) : '';
    const ghost = document.createElement('div');
    ghost.className = 'pghost';
    ghost.innerHTML = `<span class="pg-n">${esc(name)}</span>`;
    document.body.append(ghost);
    document.documentElement.classList.add('pane-dragging');
    press.el.classList.add('pane-src');
    drag = { page: press.page, src: press.el, ghost, box: null, zone: null, target: null };
    placeGhost(event.clientX, event.clientY);
    requestAnimationFrame(() => ghost.classList.add('on'));
  };

  const finish = (): void => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey);
    document.documentElement.classList.remove('pane-dragging');
    drag?.ghost.remove();
    drag?.src.classList.remove('pane-src');
    clearPreview();
    drag = null;
    press = null;
  };

  function onMove(event: PointerEvent): void {
    if (!press) return;
    if (!drag) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < 4) return;
      begin(event);
    }
    track(event);
  }

  function onUp(): void {
    const page = drag?.page;
    const target = drag?.target;
    const zone = drag?.zone;
    finish();
    if (!page || !target || !zone) return;
    if (movePaneInGroup(w(), page, target, zone)) {
      renderPanes();
      renderSidebar();
      scheduleSave();
    }
  }

  function onCancel(): void {
    finish();
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !drag) return;
    event.preventDefault();
    finish();
  }

  const gripOf = (target: HTMLElement): HTMLElement | null =>
    target.closest<HTMLElement>('[data-pane-grip]')?.closest<HTMLElement>('.pane') ?? null;

  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.ctrlKey) return;
    const target = event.target as HTMLElement;
    if (!target.closest) return;
    const el = gripOf(target);
    if (!el) return;
    const page = el.dataset.pane;
    // 面板区里只剩这一块：没有可落的地方，别给抓手，也别起手。
    if (!page || displayedIds(w()).length < 2) return;
    event.preventDefault();
    closeMenu();
    setPaneFocus(page);
    press = { page, el, x: event.clientX, y: event.clientY };
    // 松手落在真正按下之后再算「结束」：目标面板里的按钮吃掉 pointerup 也不会让拖动卡住。
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
  });
}

/** 侧栏右缘拖宽：拖动只改 CSS 变量，松手才写盘。 */
function wireSidebarResize(): void {
  const handle = document.querySelector<HTMLElement>('.sb-resizer');
  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  if (!handle || !sidebar) return;
  handle.addEventListener('pointerdown', (event) => {
    // 窄轨下没有手柄，展开了才有宽度可拖。
    if (store.rail) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = store.sidebarWidth;
    handle.classList.add('on');
    sidebar.classList.add('resizing');
    const move = (ev: PointerEvent) => {
      store.sidebarWidth = clampSidebarWidth(startWidth + (ev.clientX - startX));
      // 只写侧栏自己这一条：applySizes 会把整套尺寸变量重写一遍，拖动时没必要。
      sidebar.style.setProperty('--sb-w', `${store.sidebarWidth}px`);
    };
    const up = () => {
      handle.classList.remove('on');
      sidebar.classList.remove('resizing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      scheduleSave();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}

/** 表头三条竖缝拖列宽：缝在左边那格的右缘，拖的是右边那一列（只动指针所在这块面板）。 */
function wireColumnResize(): void {
  document.addEventListener('pointerdown', (event) => {
    const seam = (event.target as HTMLElement).closest<HTMLElement>('.cseam');
    const key = seam?.dataset.cseam as keyof ColWidths | undefined;
    const pageId = seam?.closest<HTMLElement>('.pane')?.dataset.pane;
    const head = seam?.closest<HTMLElement>('.head');
    if (!seam || !key || !pageId || !head) return;
    event.preventDefault();
    const limits = COL_WIDTH[key];
    const startX = event.clientX;
    const widths = paneColWidthsOf(pageId);
    const startWidth = widths[key];
    // 只按这块面板当前显示的列算：关掉的列不占宽度。
    const others = listedColumns()
      .filter((id) => id !== key)
      .reduce((sum, id) => sum + widths[id], 0);
    // 列加起来不能挤掉名称列；面板太窄时按这一列自己的下限兜底。
    const pad = parseFloat(getComputedStyle(head).paddingRight) || 0;
    const room = head.clientWidth - pad - NAME_COL_MIN - others;
    const max = Math.max(limits.min, Math.min(limits.max, Math.round(room)));
    seam.classList.add('on');
    const move = (ev: PointerEvent) => {
      const next = Math.round(startWidth - (ev.clientX - startX));
      setPaneColWidth(pageId, key, Math.max(limits.min, Math.min(max, next)));
    };
    const up = () => {
      seam.classList.remove('on');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      // 拖完松手浏览器还会补一个 click（目标是表头单元格），别让它顺手把排序翻个面。
      suppressHeadClick = true;
      window.setTimeout(() => {
        suppressHeadClick = false;
      }, 0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}

/* ============================ 空白处框选 ============================ */

/** 起框阈值：挪不到这么多像素就松手，那一下是「点空白」，照旧清空选择。 */
const MARQ_HIT = 3;
/** 指针进到列表上下缘这么多像素内开始自动滚动。 */
const MARQ_EDGE = 24;
/** 贴边时一帧最多滚这么多像素，离边缘越远越慢。 */
const MARQ_SPEED = 18;

/**
 * 框选松手（或 Esc 取消）后浏览器补的那一下 click 不是「点空白」，别让它把刚选好的清掉。
 * 不用定时器复位：Esc 到松手之间可能隔很久，定时器先跑掉就白设了。下一次按下时清（见 wireMarquee）。
 */
let marqueeSettled = false;

function sameKeys(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const key of a) if (!b.has(key)) return false;
  return true;
}

/**
 * 在列表 / 磁贴的空白处按下拖动框选：框住谁谁选中，⌘ 追加、⇧ 从锚点扩展，拖到上下缘自动滚动，Esc 放弃。
 * 分栏视图不做——那一栏的「选中」决定右边开哪一栏，语义和框选打架。
 * 位置一律换算成列表内容坐标：这样滚动时框和条目一起走，指针不动也不会脱节。
 */
function wireMarquee(): void {
  type Drag = {
    pageId: string;
    list: HTMLElement;
    box: HTMLElement;
    /** 列表当前顺序（框选要给 ⇧ 判断区间，不能拿 Map 的遍历顺序代替）。 */
    order: string[];
    /** 条目位置，内容坐标。起框量一次，之后只补新出现的行（虚滚动会边走边加）。 */
    rects: Map<string, Box>;
    origin: { x: number; y: number };
    fromX: number;
    fromY: number;
    lastX: number;
    lastY: number;
    base: Set<string>;
    anchor?: string;
    add: boolean;
    extend: boolean;
    moved: boolean;
    dirty: boolean;
    /** 上一次量位置时的 scrollTop：滚了才可能有新行进来，其余帧不重复量。 */
    seen: number;
    /** 上一帧滚过：行是下一帧才重画的，得再量一次才能收到刚露出来的那些。 */
    repaint: boolean;
    raf: number;
  };

  let drag: Drag | null = null;

  function contentPoint(list: HTMLElement, x: number, y: number): { x: number; y: number } {
    const rect = list.getBoundingClientRect();
    return { x: x - rect.left + list.scrollLeft, y: y - rect.top + list.scrollTop };
  }

  function measure(d: Drag): void {
    const rect = d.list.getBoundingClientRect();
    for (const el of d.list.querySelectorAll<HTMLElement>('[data-name]')) {
      const key = el.dataset.name ?? '';
      if (d.rects.has(key)) continue;
      const b = el.getBoundingClientRect();
      d.rects.set(key, {
        l: b.left - rect.left + d.list.scrollLeft,
        t: b.top - rect.top + d.list.scrollTop,
        r: b.right - rect.left + d.list.scrollLeft,
        b: b.bottom - rect.top + d.list.scrollTop,
      });
    }
  }

  function paint(d: Drag): void {
    const box = boxBetween(d.origin, contentPoint(d.list, d.lastX, d.lastY));
    d.box.style.transform = `translate(${box.l}px, ${box.t}px)`;
    d.box.style.width = `${box.r - box.l}px`;
    d.box.style.height = `${box.b - box.t}px`;
    const view = viewOf(d.pageId);
    const next = pickSelection({
      hits: boxesHit(d.order, d.rects, box),
      order: d.order,
      anchor: d.anchor,
      add: d.add,
      extend: d.extend,
      base: d.base,
    });
    if (sameKeys(view.sel, next)) return;
    view.sel = next;
    paintSelection(d.pageId);
    renderStatusBar();
  }

  function frame(d: Drag): void {
    if (drag !== d) return;
    d.raf = requestAnimationFrame(() => frame(d));
    const rect = d.list.getBoundingClientRect();
    const above = d.lastY - rect.top;
    const below = rect.bottom - d.lastY;
    const dir = above < MARQ_EDGE ? -1 : below < MARQ_EDGE ? 1 : 0;
    if (dir) {
      const depth = Math.max(0, dir < 0 ? above : below);
      const speed = Math.max(3, Math.round(MARQ_SPEED * (1 - depth / MARQ_EDGE)));
      d.list.scrollTop += dir * speed; // 到顶到底由浏览器夹住，没动就是没动
    }
    const at = d.list.scrollTop;
    const scrolled = at !== d.seen;
    // 指针没动、也没滚（含拖到一半自己滚的）就什么都不用重算。
    if (!d.dirty && !scrolled && !d.repaint) return;
    d.dirty = false;
    if (scrolled || d.repaint) measure(d);
    d.repaint = scrolled;
    if (scrolled) d.seen = at;
    paint(d);
  }

  function stop(d: Drag, restore: boolean): void {
    drag = null;
    cancelAnimationFrame(d.raf);
    d.box.remove();
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey);
    if (restore) {
      // Esc：还原按下之前的选择。
      viewOf(d.pageId).sel = new Set(d.base);
      paintSelection(d.pageId);
      renderStatusBar();
    }
    if (d.moved) marqueeSettled = true;
  }

  function onMove(event: PointerEvent): void {
    const d = drag;
    if (!d) return;
    d.lastX = event.clientX;
    d.lastY = event.clientY;
    d.dirty = true;
    if (d.moved) return;
    if (Math.hypot(event.clientX - d.fromX, event.clientY - d.fromY) < MARQ_HIT) return;
    d.moved = true;
    // 空手起框等于「点空白再拉」：先把原来的选择清掉，框到的从零开始算。⌘ / ⇧ 起框才保留。
    if (!d.add && !d.extend) clearSelection(d.pageId);
    d.raf = requestAnimationFrame(() => frame(d));
  }

  function onUp(): void {
    if (drag) stop(drag, false);
  }

  function onCancel(): void {
    if (drag) stop(drag, true);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !drag) return;
    event.preventDefault();
    stop(drag, true);
  }

  document.addEventListener('pointerdown', (event) => {
    // 新的按下就是新手势：上一次留下的「吞 click」标记到此为止。
    marqueeSettled = false;
    if (event.button !== 0 || drag) return;
    const target = event.target as HTMLElement;
    if (!target.closest) return;
    const list = target.closest<HTMLElement>('.list');
    if (!list) return;
    // 按在条目上还是拖文件，按在表头上还是排序 / 拖列宽，空态与按钮各有各的活。
    if (target.closest('[data-name], .head, .emptywrap, button, input, textarea')) return;
    const pageId = paneIdOf(list);
    const page = pageId ? pageOf(pageId) : undefined;
    if (!pageId || !isDirPage(page) || page.mode === 'columns') return;
    const view = viewOf(pageId);
    event.preventDefault();
    setPaneFocus(pageId);
    const box = document.createElement('div');
    box.className = 'marq';
    list.append(box);
    const d: Drag = {
      pageId,
      list,
      box,
      order: visibleEntries(page, view).map((entry) => entrySelectKey(view, entry)),
      rects: new Map(),
      origin: contentPoint(list, event.clientX, event.clientY),
      fromX: event.clientX,
      fromY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      base: new Set(view.sel),
      anchor: view.anchor,
      add: event.metaKey || event.ctrlKey,
      extend: event.shiftKey,
      moved: false,
      dirty: true,
      seen: list.scrollTop,
      repaint: false,
      raf: 0,
    };
    drag = d;
    measure(d);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
  });
}

/* ========================= 侧栏标签拖动排序 ========================= */

/**
 * 侧栏标签：固定标签按固定先后单条排序（锚行连同它那串同组标签一起走），
 * 没有固定标签的面板区按区整段排序（组内行序不动）。落点只认同一段，跨段一律不落；
 * 拖完松手那一刻的点击不当成「切标签」。
 * 松手才写 state.json：固定标签顺序 = pages 里固定标签的先后，面板区顺序 = groups 的顺序。
 */
function wireTabDrag(): void {
  type TabDrag = {
    id: string;
    row: HTMLElement;
    nav: HTMLElement;
    ghost: HTMLElement;
    grab: number;
    line: HTMLElement;
    over: boolean;
    closed: boolean;
    canSplit: boolean;
    create: boolean;
    target: { group: number; before: string | null } | null;
    srcRect: DOMRect;
  };

  let press: { id: string; row: HTMLElement; closed: boolean; x: number; y: number } | null = null;
  let drag: TabDrag | null = null;
  let suppressTabClick = false;
  let scrollDir = 0;
  let scrollRaf = 0;
  let lastEv: PointerEvent | null = null;

  const navOf = (): HTMLElement | null => document.getElementById('sbnav');

  /** 「新建面板区」入口：标签拖到它上面＝把这枚标签摘出来单独成组。 */
  const addButton = (): HTMLElement | null => navOf()?.querySelector<HTMLElement>('.page-add') ?? null;
  const clearAddCue = (): void => {
    addButton()?.classList.remove('armed', 'drop-new');
    drag?.ghost.classList.remove('over-new');
  };

  const placeGhost = (clientY: number): void => {
    if (!drag) return;
    drag.ghost.style.left = `${drag.srcRect.left}px`;
    drag.ghost.style.width = `${drag.srcRect.width}px`;
    drag.ghost.style.top = `${clientY - drag.grab}px`;
  };

  /** 指针落在哪两行之间：目标面板区 + 插到哪一行前（null = 该面板区末尾）。关闭行只占位，不当锚。 */
  const dropAt = (clientY: number): { group: number; before: string | null; y: number } | null => {
    const nav = navOf();
    if (!nav || !press) return null;
    const rows = [...nav.querySelectorAll<HTMLElement>('.tabblock .page-item[data-page]')].filter(
      (el) => el !== press?.row && !el.classList.contains('is-closed'),
    );
    if (!rows.length) return null;
    let hit: { el: HTMLElement; before: boolean } | null = null;
    for (const el of rows) {
      const rect = el.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        hit = { el, before: true };
        break;
      }
      hit = { el, before: false };
    }
    if (!hit) return null;
    const block = hit.el.closest<HTMLElement>('.tabblock');
    const group = Number(block?.dataset.group);
    if (!block || !Number.isInteger(group)) return null;
    const inBlock = [...block.querySelectorAll<HTMLElement>('.page-item[data-page]')].filter(
      (el) => !el.classList.contains('is-closed'),
    );
    const at = inBlock.indexOf(hit.el);
    const before = hit.before ? hit.el.dataset.page ?? null : inBlock[at + 1]?.dataset.page ?? null;
    const y = hit.before ? hit.el.getBoundingClientRect().top : hit.el.getBoundingClientRect().bottom;
    return { group, before, y };
  };

  const edgeDir = (ev: PointerEvent): number => {
    const nav = navOf();
    if (!nav) return 0;
    const box = nav.getBoundingClientRect();
    if (ev.clientY < box.top + 22) return -1;
    if (ev.clientY > box.bottom - 22) return 1;
    return 0;
  };

  const scrollTick = (): void => {
    const nav = navOf();
    if (!drag || !lastEv || !nav || !scrollDir) return;
    const before = nav.scrollTop;
    nav.scrollTop += scrollDir * 8;
    if (nav.scrollTop !== before) hover(lastEv);
    scrollRaf = requestAnimationFrame(scrollTick);
  };

  const begin = (): void => {
    if (!press) return;
    // 开始拖动时把已有的文字选区收掉：从空白处起手的拖动不再带着上一次的蓝色选中。
    window.getSelection()?.removeAllRanges();
    const nav = navOf();
    if (!nav) {
      press = null;
      return;
    }
    const box = press.row.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'tab-ghost';
    const clone = press.row.cloneNode(true) as HTMLElement;
    // 幽灵不带行内才知道的附件：× 是悬浮才出现的，组号是「此刻」的位置，拖动中都不该跟着走。
    clone.querySelectorAll('.pageclose, .gkey').forEach((el) => el.remove());
    clone.classList.remove('tab-src');
    ghost.append(clone);
    const line = document.createElement('div');
    line.className = 'tab-line';
    document.body.append(ghost);
    nav.append(line);
    document.body.classList.add('tab-dragging');
    press.row.classList.add('tab-src');
    // 原组里还有别的打开标签时才接「单独成组」：只剩这一枚时等于没变。
    const canSplit = !press.closed && (press.row.closest('.tabblock')?.querySelectorAll('.page-item[data-page]:not(.is-closed)').length ?? 0) > 1;
    drag = { id: press.id, row: press.row, nav, ghost, grab: press.y - box.top, line, over: false, closed: press.closed, canSplit, create: false, target: null, srcRect: box };
    if (canSplit) addButton()?.classList.add('armed');
    placeGhost(press.y);
    requestAnimationFrame(() => ghost.classList.add('on'));
  };

  const hover = (ev: PointerEvent): void => {
    if (!drag) return;
    lastEv = ev;
    placeGhost(ev.clientY);
    const box = drag.nav.getBoundingClientRect();
    const inside =
      ev.clientX >= box.left - 24 && ev.clientX <= box.right + 24 && ev.clientY >= box.top - 12 && ev.clientY <= box.bottom + 12;
    if (!inside) {
      drag.over = false;
      drag.target = null;
      drag.create = false;
      drag.line.classList.remove('on');
      addButton()?.classList.remove('drop-new');
      drag.ghost.classList.remove('over-new');
      return;
    }
    // 「新建面板区」入口是特殊落点：松手把这枚标签摘出来单独成组。
    const add = addButton();
    const addBox = add?.getBoundingClientRect();
    if (
      add &&
      addBox &&
      drag.canSplit &&
      ev.clientX >= addBox.left - 4 &&
      ev.clientX <= addBox.right + 4 &&
      ev.clientY >= addBox.top - 4 &&
      ev.clientY <= addBox.bottom + 4
    ) {
      drag.over = true;
      drag.create = true;
      drag.target = null;
      drag.line.classList.remove('on');
      add.classList.add('drop-new');
      drag.ghost.classList.add('over-new');
      return;
    }
    add?.classList.remove('drop-new');
    drag.ghost.classList.remove('over-new');
    drag.create = false;
    const at = dropAt(ev.clientY);
    drag.over = at !== null;
    drag.target = at ? { group: at.group, before: at.before } : null;
    if (!at) {
      drag.line.classList.remove('on');
      return;
    }
    const navBox = drag.nav.getBoundingClientRect();
    const y = at.y - navBox.top - 1;
    const line = drag.line;
    if (!line.classList.contains('on')) {
      // 第一次露出：先就位（关掉过渡）再淡入，之后换落点才滑。
      line.style.transition = 'none';
      line.style.transform = `translateY(${y}px)`;
      void line.offsetHeight;
      line.style.transition = '';
      line.classList.add('on');
    } else {
      line.style.transform = `translateY(${y}px)`;
    }
  };

  const captureRows = (): Map<string, number> => {
    const map = new Map<string, number>();
    for (const el of document.querySelectorAll<HTMLElement>('#sbnav .tabblock .page-item[data-page]')) {
      const id = el.dataset.page;
      if (id) map.set(id, el.getBoundingClientRect().top);
    }
    return map;
  };

  /** 重画之后让每行从旧位置滑到新位置：跨块换位时看得出它从哪去了哪。 */
  const flipRows = (before: Map<string, number>): void => {
    if (reducedMotion()) return;
    for (const el of document.querySelectorAll<HTMLElement>('#sbnav .tabblock .page-item[data-page]')) {
      const id = el.dataset.page;
      const old = id ? before.get(id) : undefined;
      if (old === undefined) continue;
      const dy = old - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 0.5) continue;
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      void el.offsetHeight;
      requestAnimationFrame(() => {
        el.classList.add('flip-move');
        el.style.transition = '';
        el.style.transform = '';
        window.setTimeout(() => {
          el.classList.remove('flip-move');
          el.style.transform = '';
        }, 220);
      });
    }
  };

  /** 取消 / 没挪：幽灵飞回原来那一行再淡掉。 */
  const flyBack = (state: TabDrag): void => {
    const ghost = state.ghost;
    ghost.classList.remove('on');
    if (reducedMotion()) {
      ghost.remove();
      return;
    }
    const box = ghost.getBoundingClientRect();
    ghost.classList.add('flying');
    ghost.style.transform = `translate(${state.srcRect.left - box.left}px, ${state.srcRect.top - box.top}px) scale(1)`;
    window.setTimeout(() => ghost.remove(), 180);
  };

  /** 落位：幽灵在原地收掉，列表那一下由 FLIP 接上。 */
  const dismissTabGhost = (ghost: HTMLElement): void => {
    ghost.classList.remove('on');
    if (reducedMotion()) {
      ghost.remove();
      return;
    }
    window.setTimeout(() => ghost.remove(), 180);
  };

  const finish = (apply: boolean): void => {
    cancelAnimationFrame(scrollRaf);
    const state = drag;
    drag = null;
    press = null;
    scrollDir = 0;
    lastEv = null;
    if (!state) return;
    state.line.classList.remove('on');
    window.setTimeout(() => state.line.remove(), 200);
    document.body.classList.remove('tab-dragging');
    state.row.classList.remove('tab-src');
    state.ghost.classList.remove('over-new');
    clearAddCue();
    const changed =
      apply && state.create
        ? movePageToNewGroup(w(), state.id)
        : apply && state.over && state.target
          ? state.closed
            ? moveClosedPageTo(w(), state.id, state.target.group, state.target.before)
            : movePageTo(w(), state.id, state.target.group, state.target.before)
          : false;
    if (!changed) {
      flyBack(state);
      return;
    }
    // 真的挪了位置，松手后紧跟的那次 click 会顺手切标签：吞掉一次。
    suppressTabClick = true;
    window.setTimeout(() => {
      suppressTabClick = false;
    }, 400);
    const before = captureRows();
    renderSidebar();
    flipRows(before);
    dismissTabGhost(state.ghost);
    scheduleSave();
  };

  document.addEventListener('pointerdown', (event) => {
    // 新的按下说明上一条拖动已经过去：拖完那次会被吞的 click 到此为止。
    suppressTabClick = false;
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, .pageclose, [data-newgroup]')) return;
    const row = target.closest<HTMLElement>('#sbnav .tabblock .page-item[data-page]');
    if (!row?.dataset.page) return;
    press = { id: row.dataset.page, row, closed: row.classList.contains('is-closed'), x: event.clientX, y: event.clientY };
  });

  document.addEventListener('pointermove', (event) => {
    if (!press) return;
    if (!drag) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) <= 4) return;
      begin();
    }
    if (!drag) return;
    hover(event);
    const next = edgeDir(event);
    if (next !== scrollDir) {
      scrollDir = next;
      cancelAnimationFrame(scrollRaf);
      if (scrollDir) scrollRaf = requestAnimationFrame(scrollTick);
    }
  });

  document.addEventListener('pointerup', (event) => {
    if (!drag) {
      press = null;
      return;
    }
    hover(event);
    finish(true);
  });

  document.addEventListener('pointercancel', () => finish(false));
  window.addEventListener('blur', () => finish(false));
  // Esc 取消：还在原位，松手也不会落。
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !drag) return;
    finish(false);
    event.stopPropagation();
  }, true);
  // 拖动松手后紧跟的那次 click 会切标签：拦掉。
  document.addEventListener('click', (event) => {
    if (!suppressTabClick) return;
    suppressTabClick = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);

  /* ---------- 分割线：整组拖动排序 ---------- */

  type GroupDrag = {
    from: number;
    sep: HTMLElement;
    block: HTMLElement;
    ghost: HTMLElement;
    line: HTMLElement;
    /** undefined = 没有落点；null = 落到末尾。 */
    target: number | null | undefined;
    grab: number;
  };

  let groupPress: { from: number; sep: HTMLElement; x: number; y: number } | null = null;
  let groupDrag: GroupDrag | null = null;

  /** 落点：指针在哪一块的上半区就插到它之前；都不在块上就落到末尾。 */
  const groupDropAt = (clientY: number): { before: number | null; y: number } | null => {
    const nav = navOf();
    if (!nav) return null;
    const blocks = [...nav.querySelectorAll<HTMLElement>('.tabblock[data-group]')];
    if (!blocks.length) return null;
    const navBox = nav.getBoundingClientRect();
    let before: number | null = null;
    let y = 0;
    for (const block of blocks) {
      const rect = block.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        before = Number(block.dataset.group);
        y = rect.top - navBox.top - 1;
        break;
      }
      y = rect.bottom - navBox.top - 1;
    }
    return { before, y };
  };

  const beginGroupDrag = (state: { from: number; sep: HTMLElement }, clientY: number): void => {
    const nav = navOf();
    const block = state.sep.nextElementSibling as HTMLElement | null;
    if (!nav || !block) return;
    window.getSelection()?.removeAllRanges();
    const count = block.querySelectorAll('.page-item[data-page]:not(.is-closed)').length;
    const key = w().groups.length > 1 && state.from < 9 ? `<kbd class="gkey">⌘${state.from + 1}</kbd>` : '';
    const ghost = document.createElement('div');
    ghost.className = 'group-ghost';
    ghost.innerHTML = `${key}<span>${esc(t('面板区 {n} · {m} 个标签', { n: state.from + 1, m: count }))}</span>`;
    ghost.style.left = `${state.sep.getBoundingClientRect().left}px`;
    ghost.style.top = `${clientY - 14}px`;
    const line = document.createElement('div');
    line.className = 'tab-line';
    document.body.append(ghost);
    nav.append(line);
    document.body.classList.add('group-dragging');
    state.sep.classList.add('tab-src');
    block.classList.add('tab-src');
    groupDrag = { from: state.from, sep: state.sep, block, ghost, line, target: undefined, grab: 14 };
    requestAnimationFrame(() => ghost.classList.add('on'));
  };

  const finishGroup = (apply: boolean): void => {
    const state = groupDrag;
    groupDrag = null;
    groupPress = null;
    if (!state) return;
    state.line.remove();
    state.ghost.remove();
    state.sep.classList.remove('tab-src');
    state.block.classList.remove('tab-src');
    document.body.classList.remove('group-dragging');
    const changed = apply && state.target !== undefined ? moveGroupTo(w(), state.from, state.target) : false;
    if (!changed) return;
    suppressTabClick = true;
    window.setTimeout(() => {
      suppressTabClick = false;
    }, 400);
    const before = captureRows();
    renderSidebar();
    flipRows(before);
    scheduleSave();
  };

  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const sep = (event.target as HTMLElement).closest<HTMLElement>('#sbnav .tabsep[data-grouphandle]');
    if (!sep) return;
    const from = Number(sep.dataset.grouphandle);
    if (!Number.isInteger(from)) return;
    groupPress = { from, sep, x: event.clientX, y: event.clientY };
  });

  document.addEventListener('pointermove', (event) => {
    if (!groupPress) return;
    if (!groupDrag) {
      if (Math.hypot(event.clientX - groupPress.x, event.clientY - groupPress.y) <= 4) return;
      beginGroupDrag(groupPress, event.clientY);
    }
    if (!groupDrag) return;
    groupDrag.ghost.style.top = `${event.clientY - groupDrag.grab}px`;
    // 与标签拖动同一条边界：指针离开侧栏太远就当作没有落点。
    const box = navOf()?.getBoundingClientRect();
    const inside =
      box && event.clientX >= box.left - 24 && event.clientX <= box.right + 24 && event.clientY >= box.top - 12 && event.clientY <= box.bottom + 12;
    const at = inside ? groupDropAt(event.clientY) : null;
    groupDrag.target = at ? at.before : undefined;
    if (!at) {
      groupDrag.line.classList.remove('on');
      return;
    }
    groupDrag.line.style.transform = `translateY(${at.y}px)`;
    groupDrag.line.classList.add('on');
  });

  document.addEventListener('pointerup', () => finishGroup(true));
  document.addEventListener('pointercancel', () => finishGroup(false));
  window.addEventListener('blur', () => finishGroup(false));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !groupDrag) return;
    finishGroup(false);
    event.stopPropagation();
  }, true);
}

/* ========================= 显示列的胶囊拖动排序 ========================= */

/**
 * 设置 › 文件列表里那排「显示列」胶囊：点一下开 / 关，按住拖一个到别的位置换先后。
 * 拖起的那枚换成跟着指针走的幽灵，本体留在原位（透明、占着位置），其余胶囊用 FLIP 滑到新位置；
 * 拖动中顺序只活在本地，松手才写 state.json。Esc / 指针被系统拿走 / 窗口失焦都算取消。
 */
function wireColumnDrag(): void {
  type Press = { el: HTMLElement; x: number; y: number };
  type Drag = { el: HTMLElement; box: HTMLElement; ghost: HTMLElement; offX: number; offY: number; order: string[] };
  const HIT = 4;
  let press: Press | null = null;
  let drag: Drag | null = null;
  let swallowClick = false;

  const chipsOf = (box: HTMLElement): HTMLElement[] => [...box.querySelectorAll<HTMLElement>('[data-col]')];

  const rectsOf = (box: HTMLElement): Map<HTMLElement, { left: number; top: number }> => {
    const map = new Map<HTMLElement, { left: number; top: number }>();
    for (const chip of chipsOf(box)) {
      const rect = chip.getBoundingClientRect();
      map.set(chip, { left: rect.left, top: rect.top });
    }
    return map;
  };

  /** 指针落在哪个缝：按视觉顺序（换行后先上后左）逐个比中线。 */
  const slotAt = (box: HTMLElement, x: number, y: number, skip: HTMLElement): number => {
    const chips = chipsOf(box).filter((chip) => chip !== skip);
    for (let i = 0; i < chips.length; i += 1) {
      const rect = chips[i].getBoundingClientRect();
      if (y < rect.top) return i;
      if (y <= rect.bottom && x < rect.left + rect.width / 2) return i;
    }
    return chips.length;
  };

  /** 其余胶囊从旧位置滑到新位置（FLIP）；拖着的那枚留在原位透明，不跟着滑。 */
  const flip = (box: HTMLElement, before: Map<HTMLElement, { left: number; top: number }>, skip: HTMLElement): void => {
    if (reducedMotion()) return;
    for (const chip of chipsOf(box)) {
      if (chip === skip) continue;
      const old = before.get(chip);
      if (!old) continue;
      const now = chip.getBoundingClientRect();
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      chip.style.transition = 'none';
      chip.style.transform = `translate(${dx}px, ${dy}px)`;
      void chip.offsetWidth;
      requestAnimationFrame(() => {
        chip.style.transition = '';
        chip.style.transform = '';
      });
    }
  };

  const begin = (event: PointerEvent): void => {
    if (!press) return;
    const box = press.el.closest<HTMLElement>('[data-cols]');
    if (!box) return;
    const rect = press.el.getBoundingClientRect();
    const ghost = press.el.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('data-col');
    ghost.className = `${press.el.className} ghost`;
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    document.body.append(ghost);
    void ghost.offsetWidth;
    ghost.classList.add('lift');
    press.el.classList.add('src');
    box.classList.add('dragging');
    // 抓点按按下那一刻算：拖起来不按第一次 move 的位置跳一下。
    drag = { el: press.el, box, ghost, offX: press.x - rect.left, offY: press.y - rect.top, order: [...store.listColumnOrder] };
    ghost.style.left = `${event.clientX - drag.offX}px`;
    ghost.style.top = `${event.clientY - drag.offY}px`;
  };

  const finish = (apply: boolean): void => {
    const state = drag;
    drag = null;
    if (!state) return;
    state.box.classList.remove('dragging');
    state.el.classList.remove('src');
    // 幽灵收缩淡出，与真正落位的那枚交接。
    state.ghost.classList.remove('lift');
    state.ghost.classList.add('drop');
    window.setTimeout(() => state.ghost.remove(), 160);
    if (!apply) {
      renderAll();
      return;
    }
    // 拖完紧跟的那次 click 不是「点一下开关」：拦掉，别让松手顺手关掉一列。
    swallowClick = true;
    window.setTimeout(() => {
      swallowClick = false;
    }, 300);
    reorderListColumns(state.order);
    renderAll();
  };

  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    const chip = target.closest ? target.closest<HTMLElement>('.setbody [data-col]') : null;
    if (!chip) return;
    press = { el: chip, x: event.clientX, y: event.clientY };
  });

  document.addEventListener('pointermove', (event) => {
    if (press && !drag) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) <= HIT) return;
      begin(event);
    }
    if (!drag) return;
    const { el, box, ghost, offX, offY } = drag;
    ghost.style.left = `${event.clientX - offX}px`;
    ghost.style.top = `${event.clientY - offY}px`;
    const rest = chipsOf(box).filter((chip) => chip !== el);
    const at = rest[slotAt(box, event.clientX, event.clientY, el)] ?? null;
    if (el.nextElementSibling === at) return;
    const before = rectsOf(box);
    box.insertBefore(el, at);
    drag.order = chipsOf(box).map((chip) => chip.dataset.col ?? '');
    flip(box, before, el);
  });

  document.addEventListener('pointerup', () => {
    press = null;
    finish(true);
  });
  const cancel = (): void => {
    press = null;
    finish(false);
  };
  document.addEventListener('pointercancel', cancel);
  window.addEventListener('blur', cancel);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !drag) return;
    event.preventDefault();
    press = null;
    finish(false);
  }, true);
  document.addEventListener('click', (event) => {
    if (!swallowClick) return;
    swallowClick = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);
}

/* ============================== 拖放 ============================== */

type DragState = { pageId: string; dir: string; names: string[]; paths: string[]; isDir: boolean; fromStage?: boolean };

let press: { pageId: string; name: string; stage?: string; x: number; y: number } | null = null;
let dragging: DragState | null = null;
let dragGhost: HTMLElement | null = null;
let dropHover: HTMLElement | null = null;
let suppressClick = false;
let altHeld = false;
/** 拖动中最后一次指针位置：修饰键变化时用它原地重算落点，不必等指针再动。 */
let dragAt = { x: 0, y: 0 };
/** 卡片是「拖到侧栏下方」自动弹开的：指针离开暂存区就收回去，标签行重新露出来。 */
let stageAuto = false;
/** 已经交给系统的那一拖：指针归系统，本应用只等 `drag:end` 收摊。 */
let handOff: { dirs: string[]; label: string } | null = null;
/** 拖动中状态栏右侧的那句「松手做什么」：没有落点时不写，别让状态栏替用户猜。 */
let dragHint: string | null = null;
/** 文件拖进侧栏那一刻的落点（目标面板区 + 行间位置），松手时用它把固定标签插进去。 */
let pinDropAt: PinAt | null = null;

/**
 * 拖影：单选拖一个文件/文件夹时给真图标（从源行克隆，`.app` 的系统图标也走这里）；
 * 多选才退回文案胶囊。图标本体不另画，保证和行里是同一枚。
 */
function buildGhost(single: boolean, iconHTML: string): HTMLElement {
  const ghost = document.createElement('div');
  ghost.className = `drag-ghost${single ? ' single' : ''}`;
  ghost.innerHTML = single
    ? `<i><span class="ic">${iconHTML}</span><b class="cap"><span class="captx"></span></b></i>`
    : '<i><span class="tx"></span></i>';
  document.body.appendChild(ghost);
  return ghost;
}

/** 胶囊换字：旧字淡出、新字淡入；连着换几次只认最后一次。 */
let ghostLabelToken = 0;
function setGhostLabel(label: HTMLElement, text: string): void {
  if (label.textContent === text) return;
  const token = ++ghostLabelToken;
  label.classList.add('swap');
  window.setTimeout(() => {
    if (token !== ghostLabelToken) return;
    label.textContent = text;
    label.classList.remove('swap');
  }, 80);
}

/** 单选拖影下面那枚动作药丸：没落点就整枚收起，有落点才写字。 */
function setGhostCue(text: string): void {
  const ghost = dragGhost;
  if (!ghost) return;
  ghost.classList.toggle('nocue', !text);
  const label = ghost.querySelector<HTMLElement>('.captx');
  if (label && text) setGhostLabel(label, text);
}

/** 收掉拖影：淡出后再从 DOM 摘掉，别在松手那一帧硬消失。 */
function dismissGhost(): void {
  const ghost = dragGhost;
  dragGhost = null;
  if (!ghost) return;
  ghost.classList.remove('on');
  window.setTimeout(() => ghost.remove(), 200);
}

/**
 * 拖到侧栏下方那一带就把卡片弹出来当落点——不必瞄准入口那一行。
 * 标签行与「＋ 新建面板区」有自己的落点，仍让它们优先。
 */
function guideStage(x: number, y: number, hit: DropHit | null, el: HTMLElement | null): boolean {
  if (hit?.stage || el?.closest('.page-item[data-page]')) return false;
  if (document.elementFromPoint(x, y)?.closest('.page-add')) return false;
  // 从暂存区里拖出来的条目不再落回暂存区：这一带对它不是落点，别把卡片弹出来。
  if (dragging?.fromStage) return false;
  const stage = document.getElementById('stage');
  const side = document.querySelector<HTMLElement>('.sidebar');
  if (!stage || !side) return false;
  if (!inStageGuide(x, y, side.getBoundingClientRect(), stage.getBoundingClientRect())) return false;
  if (!store.stageOpen) {
    store.stageOpen = true;
    stageAuto = true;
    // 空暂存区也得把卡片撑开：第一次拖入时没有别的落点可看。
    renderStage(store.staged.length === 0);
  } else if (store.staged.length === 0 && !stage.querySelector('.stage-shelf.open')) {
    renderStage(true);
  }
  return true;
}

/** 指针是不是正压在暂存区（入口行或展开的卡片）上。关着 / 收起中的卡片不算。 */
function overStage(x: number, y: number): boolean {
  return ['.stage-shelf.open', '.stage-entry'].some((selector) => {
    const node = document.querySelector<HTMLElement>(selector);
    if (!node) return false;
    const rect = node.getBoundingClientRect();
    return rect.height > 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  });
}

/** 自动弹开的卡片在指针离开暂存区之后收回去，底下的标签行重新能当落点。 */
function settleStage(x: number, y: number): void {
  if (!stageAuto || !store.stageOpen || overStage(x, y)) return;
  store.stageOpen = false;
  stageAuto = false;
  renderStage();
}

/**
 * 拖到 Agent 面板上时把落点选择器露出来（翻译 / OCR），离开就收。
 * `x` 为 null 表示这一拖结束了。
 */
function paintAgentDrop(x: number | null, y = 0): void {
  const hit = x === null ? null : (document.elementFromPoint(x, y) as HTMLElement | null);
  // 落在输入框上是在「引用文件」，不是进面板选能力：这时不压浮层，让输入框自己亮。
  const under = hit && !hit.closest('[data-drop-ref]') ? hit.closest<HTMLElement>('.pane.agent') : null;
  for (const pane of document.querySelectorAll<HTMLElement>('.pane.agent')) {
    const overlay = pane.querySelector<HTMLElement>('[data-agentdrop]');
    if (!overlay) continue;
    const show = pane === under;
    // 浮层只盖对话区：输入框那块要露出来，拖到上面是「引用文件」。
    if (show) overlay.style.bottom = `${pane.querySelector<HTMLElement>('.composer')?.offsetHeight ?? 0}px`;
    if (overlay.hidden !== !show) overlay.hidden = !show;
  }
}

function setDropHover(node: HTMLElement | null): void {
  if (dropHover && dropHover !== node) dropHover.classList.remove('drop-hot');
  dropHover = node;
  node?.classList.add('drop-hot');
}

/**
 * 拖拽期间的指针样式。`.drag-lock` 那条规则先把整页压成普通箭头，这里只挂「复制 / 别名」
 * 两档——搬走与没落点都回普通箭头，跟 macOS 一致。松手随 `.drag-lock` 一起摘掉。
 */
function setDragCursor(plan: DropPlan | null): void {
  const root = document.documentElement;
  const cursor = dropCursor(plan);
  root.classList.toggle('cursor-copy', cursor === 'copy');
  root.classList.toggle('cursor-alias', cursor === 'alias');
}

/**
 * 侧栏这一块的落点提示：整栏洗底（`.grab`，起拖时挂上）、固定插入位、暂存落点条与入口换字。
 * 落点是 `pin` / `stage` 时才亮对应那一处；指针在暂存上时把洗底让出去。
 */
function paintSidebarCue(plan: DropPlan | null): void {
  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  const stage = document.getElementById('stage');
  sidebar?.classList.toggle('stage-hot', plan?.action === 'stage');
  if (!stage) return;
  const handling = plan?.action === 'stage';
  stage.classList.toggle('over', handling);
  // 卡片开着时落点条让位给卡片本身（它才是那一下的落点）。
  stage.classList.toggle('shelf-open', !!stage.querySelector('.stage-shelf.open'));
  const hint = stage.querySelector<HTMLElement>('.stage-hint');
  const tip = stage.querySelector<HTMLElement>('.stage-tip');
  if (hint) hint.hidden = handling || store.staged.length > 0;
  if (tip) tip.hidden = !handling;
}

/** 起拖 / 收摊：洗底与落点条只在拖动期间挂。 */
function setSidebarDragging(on: boolean): void {
  document.getElementById('stage')?.classList.toggle('armed', on);
  if (!on) paintSidebarCue(null);
}

/** 落点条贴在入口行上沿：按两者的实际位置写一条 CSS 变量，别把底栏高度写死。 */
function placeDropBand(): void {
  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  const entry = document.querySelector<HTMLElement>('.stage-entry');
  if (!sidebar || !entry) return;
  const bottom = sidebar.getBoundingClientRect().bottom - entry.getBoundingClientRect().top + 4;
  sidebar.style.setProperty('--band-bottom', `${Math.round(bottom)}px`);
}

/** 文件拖到侧栏时按行间位置算落点；与标签拖动同一套：目标块 + 目标行之前（null = 块末尾）。 */
function sidebarPinAt(clientY: number): { group: number; before: string | null; y: number } | null {
  const nav = document.getElementById('sbnav');
  if (!nav) return null;
  const rows = [...nav.querySelectorAll<HTMLElement>('.tabblock .page-item[data-page]')].filter(
    (el) => !el.classList.contains('is-closed'),
  );
  if (!rows.length) return null;
  const navBox = nav.getBoundingClientRect();
  let hit: { el: HTMLElement; before: boolean } | null = null;
  for (const el of rows) {
    const rect = el.getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      hit = { el, before: true };
      break;
    }
    hit = { el, before: false };
  }
  if (!hit) return null;
  const block = hit.el.closest<HTMLElement>('.tabblock');
  const group = Number(block?.dataset.group);
  if (!block || !Number.isInteger(group)) return null;
  const inBlock = [...block.querySelectorAll<HTMLElement>('.page-item[data-page]')].filter(
    (el) => !el.classList.contains('is-closed'),
  );
  const at = inBlock.indexOf(hit.el);
  const before = hit.before ? hit.el.dataset.page ?? null : inBlock[at + 1]?.dataset.page ?? null;
  const y = hit.before ? hit.el.getBoundingClientRect().top : hit.el.getBoundingClientRect().bottom;
  return { group, before, y: y - navBox.top - 1 };
}

let pinDropLine: HTMLElement | null = null;
/** 文件拖到侧栏时的落点线：与标签拖动共用 .tab-line 的样子。 */
function showPinDrop(at: { y: number } | null): void {
  if (!at) {
    pinDropLine?.classList.remove('on');
    return;
  }
  const nav = document.getElementById('sbnav');
  if (!nav) return;
  if (!pinDropLine) {
    pinDropLine = document.createElement('div');
    pinDropLine.className = 'tab-line';
    nav.append(pinDropLine);
  }
  pinDropLine.style.transform = `translateY(${at.y}px)`;
  pinDropLine.classList.add('on');
}

/** 被拖的那一条在行里长什么样（图标 HTML）；拖进侧栏时用它拼一枚和标签行一样的幽灵。 */
let dragLeadIcon = '';
let pinTabGhost: HTMLElement | null = null;

/** 拖进侧栏列表时，把文件拖影换成与标签拖动同一枚行幽灵；离开列表再换回来。 */
function showPinTabGhost(y: number): void {
  const nav = document.getElementById('sbnav');
  if (!nav || !dragging) return;
  if (!pinTabGhost) {
    pinTabGhost = document.createElement('div');
    pinTabGhost.className = 'tab-ghost pin-ghost';
    pinTabGhost.innerHTML =
      '<div class="page-item"><span class="g"></span>' +
      '<span class="nm"><span class="pn"></span></span>' +
      `<span class="pinmark">${I.pin}</span></div>`;
    document.body.append(pinTabGhost);
  }
  const box = nav.getBoundingClientRect();
  const name = dragging.names[0] + (dragging.names.length > 1 ? ` 等 ${dragging.names.length} 项` : '');
  const icon = pinTabGhost.querySelector<HTMLElement>('.g');
  const label = pinTabGhost.querySelector<HTMLElement>('.pn');
  if (icon && dragLeadIcon) icon.innerHTML = dragLeadIcon;
  if (label && label.textContent !== name) label.textContent = name;
  pinTabGhost.style.left = `${box.left + 10}px`;
  pinTabGhost.style.width = `${box.width - 20}px`;
  pinTabGhost.style.top = `${y - 16}px`;
  pinTabGhost.classList.add('on');
  if (dragGhost) dragGhost.style.display = 'none';
}

function hidePinTabGhost(): void {
  pinTabGhost?.classList.remove('on');
  if (dragGhost) dragGhost.style.display = '';
}

function dropPinTabGhost(): void {
  pinTabGhost?.remove();
  pinTabGhost = null;
  if (dragGhost) dragGhost.style.display = '';
}

function moveGhost(x: number, y: number): void {
  if (dragGhost) dragGhost.style.transform = `translate(${x + 14}px, ${y + 10}px)`;
}

/** 更新高亮与幽灵文案，返回这一刻的落点计划。 */
function updateHover(x: number, y: number): DropPlan | null {
  if (!dragging) return null;
  paintAgentDrop(x, y);
  let { hit, el } = hitAt(x, y);
  if (guideStage(x, y, hit, el)) {
    hit = { stage: true };
    el = document.querySelector<HTMLElement>('.stage-shelf') ?? document.getElementById('stage');
  } else {
    settleStage(x, y);
    if (!store.stageOpen) ({ hit, el } = hitAt(x, y));
  }
  const plan = resolveDrop(
    hit,
    { paneId: dragging.pageId, paths: dragging.paths, staging: dragging.fromStage },
    altHeld,
  );
  setDropHover(plan ? el : null);
  paintSidebarCue(plan);
  // 落进侧栏列表：按行间位置给一条和标签拖动一样的落点线，松手把固定标签插在这里。
  let at: { group: number; before: string | null; y: number } | null = null;
  if (plan?.action === 'pin') {
    const under = document.elementFromPoint(x, y);
    if (under?.closest('#sbnav')) at = sidebarPinAt(y);
  }
  pinDropAt = at ? { group: at.group, before: at.before } : null;
  showPinDrop(at);
  if (at) showPinTabGhost(y);
  else hidePinTabGhost();
  const ghost = dragGhost;
  if (ghost) {
    const trash = plan?.action === 'trash';
    if (ghost.classList.contains('single')) {
      // 单选只有图标：⌥ 复制由指针说（系统的 copy 指针自带加号），拖影上不再重复挂 + 角标，
      // 否则同一处出现两个加号。废纸篓只换危险描边，图标本色不动；
      // 下面那枚小字说清松手做什么（没落点时整枚收起）。
      ghost.classList.toggle('danger', !!trash);
      setGhostCue(dropCue(plan, altHeld));
    } else {
      const label = ghost.querySelector('.tx');
      if (label instanceof HTMLElement) setGhostLabel(label, dropLabel(plan, dragging.names.length, altHeld));
      ghost.classList.toggle('danger', !!trash);
    }
  }
  // 状态栏也跟一句：松开时的那句话，和拖影是同一份文案。
  const hint = plan ? dropLabel(plan, dragging.names.length, altHeld) : null;
  if (hint !== dragHint) {
    dragHint = hint;
    renderStatusBar();
  }
  setDragCursor(plan);
  return plan;
}

function startDrag(pageId: string, name: string, x: number, y: number): void {
  const page = pageOf(pageId);
  if (!page || page.kind !== 'dir') return;
  const view = viewOf(pageId);
  const names = view.sel.has(name) ? [...view.sel] : [name];
  if (!view.sel.has(name)) {
    view.sel = new Set(names);
    paintSelection(pageId);
    renderStatusBar();
  }
  // 源目录仍是面板的目录（搜索态就是搜索根）：同一目录不算落点这条判断不变。
  // isDir 只给侧栏固定用：拖进侧栏的是文件夹还是文件，决定固定成目录页还是文件页。
  const paths = selectionPaths(pageId);
  const lead = findEntry(pageId, name);
  const isDir = names.length === 1 && !!lead && (lead.kind === 'dir' || (lead.kind === 'symlink' && !!lead.targetIsDir));
  dragging = { pageId, dir: page.path, names, paths, isDir };
  dragHint = null;
  // 抽屉盖住的那块面板仍然是落点：拖动期间它退到 pointer-events: none。
  peekInspector(true);
  // 按下之后的头几像素 WebKit 可能已经起了个文字选区：锁住页面并清掉它。
  document.documentElement.classList.add('drag-lock');
  setSidebarDragging(true);
  placeDropBand();
  window.getSelection()?.removeAllRanges();
  for (const n of names) {
    document.querySelectorAll(`.pane[data-pane="${pageId}"] [data-name="${CSS.escape(n)}"]`).forEach((el) => el.classList.add('dragging'));
  }
  const row = document.querySelector<HTMLElement>(`.pane[data-pane="${pageId}"] [data-name="${CSS.escape(name)}"]`);
  const single = names.length === 1;
  dragLeadIcon = single ? (row?.querySelector<HTMLElement>('.ficon, img')?.outerHTML ?? '') : '';
  dragGhost = buildGhost(single, dragLeadIcon);
  const label = dragGhost.querySelector('.tx');
  if (label) label.textContent = dropLabel(null, names.length, altHeld);
  // 单选拖影先不写字：第一次 pointermove 算出落点再决定那枚小字出不出。
  if (single) dragGhost.classList.add('nocue');
  moveGhost(x, y);
  requestAnimationFrame(() => dragGhost?.classList.add('on'));
}

/**
 * 从暂存区卡片里拖出：暂存条目没有源面板（可能来自不同目录），
 * 所以只带路径出去，落点判断按「暂存的这一批」算。
 */
function startStageDrag(path: string, x: number, y: number): void {
  const ref = store.staged.find((item) => item.path === path);
  if (!ref) return;
  dragging = { pageId: '', dir: '', names: [baseName(path)], paths: [path], isDir: ref.dir, fromStage: true };
  peekInspector(true);
  // 按下之后的头几像素 WebKit 可能已经起了个文字选区：锁住页面并清掉它。
  document.documentElement.classList.add('drag-lock');
  window.getSelection()?.removeAllRanges();
  const row = [...document.querySelectorAll<HTMLElement>('.stage-row')].find((el) => el.dataset.stagePath === path);
  row?.classList.add('dragging');
  dragLeadIcon = row?.querySelector<HTMLElement>('.stage-ic')?.innerHTML ?? '';
  dragGhost = buildGhost(true, dragLeadIcon);
  const label = dragGhost.querySelector('.tx');
  if (label) label.textContent = dropLabel(null, 1, altHeld);
  moveGhost(x, y);
  requestAnimationFrame(() => dragGhost?.classList.add('on'));
}

function endDrag(keepStage = false): void {
  stageAuto = false;
  dragHint = null;
  pinDropAt = null;
  showPinDrop(null);
  dropPinTabGhost();
  paintAgentDrop(null);
  peekInspector(false);
  setSidebarDragging(false);
  document.documentElement.classList.remove('drag-lock');
  setDragCursor(null);
  document.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
  setDropHover(null);
  dismissGhost();
  // 拖动中自动撑开的空卡片拖完收回；有东西（或正好落进暂存区）就留给人看。
  if (!keepStage && store.staged.length === 0 && store.stageOpen) {
    store.stageOpen = false;
    renderStage();
  }
  dragging = null;
  press = null;
  renderStatusBar();
}

/**
 * 越出窗口：把这一拖交给系统拖放会话。只交一次，之后本应用不再看指针。
 * 交出去之后不搬文件、不提示：实际搬没搬、搬到哪，只有系统和目录监知不知道。
 */
function handOffDrag(): void {
  const drag = dragging;
  if (!drag || handOff) return;
  // 搜索结果的真实父目录可能不是面板目录：交出去之后两边都要重列。
  handOff = {
    dirs: [...new Set([drag.dir, ...drag.paths.map(parentOf)].filter(Boolean))],
    label: t('交给系统 · {action} {n} 项', { action: altHeld ? t('复制') : t('移动'), n: drag.names.length }),
  };
  setDropHover(null);
  paintAgentDrop(null);
  setSidebarDragging(false);
  dragHint = null;
  dismissGhost();
  document.documentElement.classList.remove('drag-lock');
  setDragCursor(null);
  renderStatusBar();
  void ipc.dragOut(drag.paths, altHeld).catch(endHandOff);
}

/** 系统拖放会话结束（放下或取消）：收摊，并让源目录重列一次。 */
function endHandOff(): void {
  const dirs = handOff?.dirs ?? [];
  handOff = null;
  endDrag();
  reloadMatching(dirs);
  renderStatusBar();
}

/** 列表靠近上下边缘时自动滚：拖动到长目录的中段也能继续走。 */
function autoScroll(x: number, y: number): void {
  const list = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('.list');
  if (!list) return;
  const rect = list.getBoundingClientRect();
  if (y < rect.top + 24) list.scrollTop -= 10;
  else if (y > rect.bottom - 24) list.scrollTop += 10;
}

function dropInto(plan: DropPlan, drag: DragState, pinAt?: PinAt | null): void {
  if (plan.action === 'stage') {
    // 只记路径：攒的时候不动文件，出栈才走真的复制 / 移动。
    void stagePaths(drag.paths);
    return;
  }
  if (plan.action === 'pin') {
    // 文件夹整批固定；文件一次只钉拖起来那一条，其余的留在列表里不动。
    pinDropped(drag.paths, drag.isDir, pinAt ?? undefined);
    return;
  }
  if (plan.action === 'insert') {
    insertReferences(plan.editorPane ?? w().focused, drag.paths);
    return;
  }
  if (plan.action === 'translate') {
    void translatePaths(drag.paths, plan.agentPane);
    return;
  }
  if (plan.action === 'reference') {
    dropRefs(plan.agentPane ?? w().focused, drag.paths);
    return;
  }
  if (plan.action === 'trash') {
    const op: OpRequest = { kind: 'trash', paths: drag.paths };
    void startOp(op, { label: t('移到废纸篓'), sources: drag.paths, op, clearsStaged: drag.fromStage ? drag.paths : undefined });
    return;
  }
  const moving = plan.action === 'move';
  const op: OpRequest = { kind: moving ? 'move' : 'copy', sources: drag.paths, destDir: plan.destDir, policy: store.conflict };
  void startOp(op, {
    label: moving ? t('移动') : t('复制'),
    sources: drag.paths,
    destDir: plan.destDir,
    op,
    clearsStaged: drag.fromStage && moving ? drag.paths : undefined,
  });
}

function wireDrag(): void {
  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea')) return;
    // 暂存区里的那条：拖出去按页内拖动同一套（默认移动、按住 ⌥ 复制）。
    const staged = target.closest<HTMLElement>('.stage-shelf [data-stage-path]');
    if (staged?.dataset.stagePath && !target.closest('[data-stageremove]')) {
      press = { pageId: '', name: '', stage: staged.dataset.stagePath, x: event.clientX, y: event.clientY };
      altHeld = event.altKey;
      return;
    }
    const row = target.closest<HTMLElement>('.pane [data-name]');
    const pageId = paneIdOf(row);
    if (!row || !pageId) return;
    // 分栏视图里左边那些栏是「我走过的上级」的快照，不是当前目录的行：不从这里起拖。
    const rowPage = pageOf(pageId);
    if (rowPage && !ownRow(rowPage, row)) {
      press = null;
      return;
    }
    press = { pageId, name: row.dataset.name ?? '', x: event.clientX, y: event.clientY };
    altHeld = event.altKey;
  });

  document.addEventListener('pointermove', (event) => {
    altHeld = event.altKey;
    if (!dragging && press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) {
      if (press.stage) startStageDrag(press.stage, event.clientX, event.clientY);
      else startDrag(press.pageId, press.name, event.clientX, event.clientY);
    }
    if (!dragging) return;
    if (handOff) {
      event.preventDefault();
      return;
    }
    // 落在边界之外：窗口里已经没有本应用能接的落点了。
    if (outsideWindow(event.clientX, event.clientY, window.innerWidth, window.innerHeight)) {
      handOffDrag();
      event.preventDefault();
      return;
    }
    dragAt = { x: event.clientX, y: event.clientY };
    moveGhost(event.clientX, event.clientY);
    updateHover(event.clientX, event.clientY);
    autoScroll(event.clientX, event.clientY);
    event.preventDefault();
  });

  const finish = (event: PointerEvent): void => {
    if (!dragging) {
      press = null;
      return;
    }
    // 交出去以后松手是系统的事，这里只管等 `drag:end`。
    if (handOff) return;
    const plan = updateHover(event.clientX, event.clientY);
    const at = pinDropAt;
    const drag = dragging;
    endDrag(plan?.action === 'stage');
    // 拖动结束后紧跟的那次 click 会把选中打回一个，吞掉（400ms 是兜底，正常由 click 自己清）。
    suppressClick = true;
    window.setTimeout(() => { suppressClick = false; }, 400);
    if (plan) dropInto(plan, drag, at);
  };
  document.addEventListener('pointerup', finish);
  document.addEventListener('pointercancel', finish);
  // ⌥ 决定「复制还是移动」，但指针不动时收不到 pointer 事件：单独听修饰键重算一次，
  // 否则按住 ⌥ 指针和拖影不会变，松手还可能按旧状态把文件搬走。
  const syncAlt = (event: KeyboardEvent): void => {
    if (event.key !== 'Alt' || !dragging || handOff) return;
    if (altHeld === event.altKey) return;
    altHeld = event.altKey;
    updateHover(dragAt.x, dragAt.y);
  };
  document.addEventListener('keydown', syncAlt);
  document.addEventListener('keyup', syncAlt);

  document.addEventListener('click', (event) => {
    if (!suppressClick) return;
    suppressClick = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);

  // 拖到窗口外松手 / 窗口失焦：没有 pointerup 可收，直接收摊（交出去的那一拖由 `drag:end` 收）。
  window.addEventListener('blur', () => {
    if (!handOff) endDrag();
  });

  // WebKit 不一定把越界的坐标报上来（也可能只报 mouseleave）：两条路都挂，先到先交。
  document.documentElement.addEventListener('mouseleave', () => {
    if (dragging && !handOff) handOffDrag();
  });

  // Esc 取消拖动：capture 阶段拦下，别再触发「清空选中」。
  // 交出去之后 Esc 归系统的拖放会话，这里只负责别让它顺手清空选中。
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !dragging) return;
    if (!handOff) endDrag();
    event.stopPropagation();
  }, true);
}

/**
 * 拖进侧栏的条目：文件夹整批固定；文件只钉拖起来那一条（没有「第几条」可认，多选文件就只认第一个）。
 * 外部拖入的文件夹是文件得回头问后端——拖入侵是先拿路径再看内容。
 */
function pinDropped(paths: string[], isDir?: boolean, at?: PinAt): void {
  // 整批文件夹只有全部没固定过才算「新固定」；文件只钉拖起来那一条，重复就只提示一句。
  const lead = isDir === false || isDir === undefined ? paths.slice(0, 1) : paths;
  const pinnedAll = lead.every((path) => w().pages.some((page) => page.pinned && page.pinPath === path));
  // 没有落点、且都已经固定：不动；有落点就把已固定的那枚也移到落点（和拖标签一致）。
  if (!at && pinnedAll) {
    toast(t('已在侧边栏'));
    return;
  }
  // 落到某一行之前时倒着插：每次都插在同一个锚点前，倒序处理完读起来才是正序。
  const order = at && at.before !== null ? [...paths].reverse() : paths;
  if (isDir) {
    for (const path of order) pinPath(path, false, paths.length > 1, at);
    if (at) renderAll();
    return;
  }
  const first = paths[0];
  if (isDir === false) {
    pinPath(first, true, false, at);
    if (at) renderAll();
    return;
  }
  void ipc
    .isDir(first)
    .catch(() => false)
    .then((dir) => {
      pinPath(first, !dir, false, at);
      if (at) renderAll();
    });
}

/** 从 Finder 拖入：走 Tauri 的原生事件，永远是复制。 */
function wireFileDrop(): void {
  let announced: string[] = [];
  // 这一次外部拖入还活着没有。drop 之后 WebKit 还会继续送 over，不能凭着坐标把浮层又拉起来。
  let osDrag = false;
  try {
    // 拿不到 webview 句柄时只剩页内拖动；正常启动不会走到这儿。
    void events
    .fileDrop((event: FileDrop) => {
      // 自己这一拖正由系统接管：窗口这时收到的外来拖入就是它自己，别再复制一份。
      if (handOff) return;
      if (event.type === 'leave') {
        osDrag = false;
        setDropHover(null);
        paintAgentDrop(null);
        showPinDrop(null);
        setSidebarDragging(false);
        if (stageAuto) {
          store.stageOpen = false;
          stageAuto = false;
          renderStage();
        }
        return;
      }
      if (event.type === 'enter') {
        osDrag = true;
        announced = event.paths;
        setSidebarDragging(true);
        placeDropBand();
      }
      if (!osDrag) return;
      paintAgentDrop(event.x, event.y);
      let { hit, el } = hitAt(event.x, event.y);
      if (guideStage(event.x, event.y, hit, el)) {
        hit = { stage: true };
        el = document.querySelector<HTMLElement>('.stage-shelf') ?? document.getElementById('stage');
      } else {
        settleStage(event.x, event.y);
        if (!store.stageOpen) ({ hit, el } = hitAt(event.x, event.y));
      }
      const plan = resolveOsDrop(hit);
      setDropHover(plan ? el : null);
      paintSidebarCue(plan);
      const under = document.elementFromPoint(event.x, event.y);
      const at = plan?.action === 'pin' && under?.closest('#sbnav') ? sidebarPinAt(event.y) : null;
      showPinDrop(at);
      if (event.type !== 'drop') return;
      osDrag = false;
      setDropHover(null);
      paintAgentDrop(null);
      showPinDrop(null);
      setSidebarDragging(false);
      const paths = event.paths.length ? event.paths : announced;
      if (!plan || !paths.length) return;
      stageAuto = false;
      if (plan.action === 'stage') {
        void stagePaths(paths);
        return;
      }
      if (plan.action === 'pin') {
        pinDropped(paths, undefined, at ? { group: at.group, before: at.before } : undefined);
        return;
      }
      if (plan.action === 'insert') {
        insertReferences(plan.editorPane ?? w().focused, paths);
        return;
      }
      if (plan.action === 'translate') {
        void translatePaths(paths, plan.agentPane);
        return;
      }
      if (plan.action === 'reference') {
        dropRefs(plan.agentPane ?? w().focused, paths);
        return;
      }
      if (plan.action === 'trash') {
        const op: OpRequest = { kind: 'trash', paths };
        void startOp(op, { label: t('移到废纸篓'), sources: paths, op });
        return;
      }
      const op: OpRequest = { kind: 'copy', sources: paths, destDir: plan.destDir, policy: store.conflict };
      void startOp(op, { label: t('复制'), sources: paths, destDir: plan.destDir, op });
    })
    .catch(() => {});
  } catch {
    // 同上：拖入是增强，不该让启动失败。
  }
  // 兜底：WebKit 默认会把拖到窗口上的文件当成导航。
  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => event.preventDefault());
}

function wireUiEvents(): void {
  // 任务登记表变了就重画状态栏（通知在同一帧内合并）。
  setTaskListener(renderStatusBar);

  // 编辑浮层改了工具栏布局：真实工具栏按新的组序 / 组内序重画一次。
  document.addEventListener('bay:toolbar-layout', () => renderStatusBar());

  wireDrag();
  wireGripDrag();
  wirePaneDrag();
  wireSidebarResize();
  wireColumnResize();
  wireMarquee();
  wireTabDrag();
  wireColumnDrag();
  // 捕获阶段：表格单元格会吞掉自己身上的 mousedown（实时态靠它挡住 CodeMirror 挪光标），
  // 冒泡阶段收不到，点表格就切不了面板焦点。
  document.addEventListener(
    'mousedown',
    (event) => {
      const target = event.target as HTMLElement;
      const pane = target.closest<HTMLElement>('.pane');
      const pageId = pane?.dataset.pane;
      if (pageId) setPaneFocus(pageId);
      // 点过滤 icon 不抢框里的焦点：否则 mousedown 先失焦收回，同一下的 click 就变成「重新展开」，再点也收不起来。
      if (target.closest('[data-fopen]')) event.preventDefault();
    },
    true,
  );

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    // 任务浮层是瞬态卡片：点外面任何地方先收起，但不吞掉这次点击。
    if (taskPopOpen() && !target.closest('#tasks') && !target.closest('#status')) setTaskPopOpen(false);
    // 编辑浮层有自己的拖拽与点击语义，别让窗口级的分发（工具栏动作、面板焦点等）接过去。
    if (target.closest('#tbedit')) return;

    // 暂存区：入口行开 / 关卡片，卡片里的单删与批量按钮。
    if (target.closest('[data-stagetoggle]')) {
      toggleStage();
      return;
    }
    const stageRemoveBtn = target.closest<HTMLElement>('[data-stageremove]');
    if (stageRemoveBtn) {
      unstagePaths([stageRemoveBtn.dataset.stageremove ?? '']);
      return;
    }
    const stageAct = target.closest<HTMLElement>('[data-stageact]');
    if (stageAct) {
      const act = stageAct.dataset.stageact;
      if (act === 'close') {
        store.stageOpen = false;
        renderStage();
      } else if (act === 'clear') {
        store.staged = [];
        store.stageOpen = false;
        renderStage();
      } else if (act === 'copy' || act === 'move') {
        stageOut(act, store.staged.map((item) => item.path));
      }
      return;
    }

    const agentMenuBtn = target.closest<HTMLElement>('[data-agentmenu]');
    if (agentMenuBtn) {
      agentMenuAt(agentMenuBtn);
      return;
    }

    const configChip = target.closest<HTMLElement>('[data-config]');
    if (configChip) {
      configMenuAt(configChip);
      return;
    }

    const agentSwitch = target.closest<HTMLElement>('[data-agentswitch]');
    if (agentSwitch) {
      void toggleAgentSwitch(agentSwitch.dataset.agentswitch ?? '');
      return;
    }

    if (target.closest('[data-agentretry]')) {
      // 连不上时的那颗重试：有面板用着默认命令就重连那块面板；没有就只重探一次。
      const host = agentPages().find((page) => pageAgent(page) === store.agentCommand);
      if (host) void ensureAgent(host, { quiet: true }).then(() => renderAll());
      else void refreshAgentProbes(agentCommandsInUse(), true).then(() => renderAll());
      return;
    }

    if (target.closest('[data-agentprobe]')) {
      // 装完 agent 再点这里：丢掉 PATH 缓存重探一次，不用重启 Bay。
      void refreshAgentProbes(agentCommandsInUse(), true).then(() => {
        renderAll();
        toast(t('已重新探测'));
      });
      return;
    }

    const copyBtn = target.closest<HTMLElement>('[data-agentcopy]');
    if (copyBtn) {
      toast(copyText(copyBtn.dataset.agentcopy ?? '') ? t('已复制') : t('复制失败'));
      return;
    }

    const refDrop = target.closest<HTMLElement>('[data-refdrop]');
    if (refDrop) {
      const pageId = refDrop.closest<HTMLElement>('.pane')?.dataset.pane ?? '';
      dropRef(pageId, refDrop.dataset.refdrop ?? '');
      renderPanes();
      return;
    }

    const commandDrop = target.closest<HTMLElement>('[data-commanddrop]');
    if (commandDrop) {
      const pageId = commandDrop.closest<HTMLElement>('.pane')?.dataset.pane ?? '';
      dropCommand(pageId);
      renderPanes();
      focusComposer(pageId);
      return;
    }


    const editFam = target.closest<HTMLElement>('[data-editfam]');
    if (editFam) {
      toggleEditFamily(editFam.dataset.editfam ?? '');
      renderAll();
      return;
    }

    const quickLang = target.closest<HTMLElement>('[data-quicklang]');
    if (quickLang) {
      toggleQuickLang((quickLang.dataset.quicklang ?? '') as TranslateLang);
      renderAll();
      return;
    }

    // 显示列：点一下开 / 关（拖动排序那一下的 click 已经被吞掉了，见 wireColumnDrag）。
    const colChip = target.closest<HTMLElement>('.setbody [data-col]');
    if (colChip) {
      toggleListColumn(colChip.dataset.col ?? '');
      renderAll();
      return;
    }

    const finderRow = target.closest<HTMLElement>('[data-findermenu]');
    if (finderRow) {
      finderMenuAt(finderRow);
      return;
    }

    const appRow = target.closest<HTMLElement>('[data-appmenu]');
    if (appRow) {
      appMenuAt(appRow.dataset.appmenu === 'editor' ? 'editor' : 'terminal', appRow);
      return;
    }

    const langRow = target.closest<HTMLElement>('[data-langmenu]');
    if (langRow) {
      settingsLangMenuAt(langRow);
      return;
    }

    // 设置页 › 外观 › 工具栏按钮：和右键工具栏打开同一个编辑浮层。
    if (target.closest('[data-tbedit]')) {
      openToolbarEditor();
      return;
    }

    const clearSettings = target.closest<HTMLElement>('[data-setclear]');
    if (clearSettings) {
      setSettingsFilter('');
      focusSettingsSearch();
      return;
    }
    const suggestSettings = target.closest<HTMLElement>('[data-setsuggest]');
    if (suggestSettings) {
      setSettingsFilter(suggestSettings.dataset.setsuggest ?? '');
      focusSettingsSearch();
      return;
    }
    const resetPage = target.closest<HTMLElement>('[data-setreset]');
    if (resetPage) {
      const id = resetPage.dataset.setreset ?? '';
      const name = resetSettingsModule(id);
      if (name) {
        // 只有「侧栏与标签」会动默认固定标签；其它模块别顺手把用户关掉的标签补回来。
        if (id === 'sidebar') {
          syncPlaceTabs();
          prunePages();
        }
        // 默认值清空后，没面板再用的那条命令的进程也该收了。
        if (id === 'agent') stopOrphanedAgent();
        renderAll();
        toast(t('已恢复「{name}」的默认值', { name: t(name) }));
      }
      return;
    }

    const moduleBtn = target.closest<HTMLElement>('[data-setmod]');
    if (moduleBtn) {
      const id = moduleBtn.dataset.setmod ?? '';
      setSettingsModule(id);
      // 进 Agent 那页：重探一次（清掉 PATH 缓存，刚装完的立刻能认出来）。
      // 开关亮着的那条只是新面板的默认值，不替用户起进程。
      if (id === 'agent') {
        void refreshAgentProbes(agentCommandsInUse(), true).then(() => renderAll());
      }
      return;
    }

    const settingBtn = target.closest<HTMLElement>('.setbody [data-set]');
    if (settingBtn) {
      if (applySetting(settingBtn.dataset.set ?? '', settingBtn.dataset.value ?? '')) {
        syncResultDefaults();
        renderAll();
      }
      return;
    }
    if (target.closest('[data-ignore-reset]')) {
      resetSearchIgnore();
      return;
    }
    if (target.closest('[data-alwaysclear]')) {
      clearAlwaysShowHidden();
      return;
    }
    if (target.closest('[data-promptreset]')) {
      resetTranslateRules();
      return;
    }
    if (target.closest('[data-envmore]')) {
      toggleSettingsEnv();
      return;
    }
    const updateAct = target.closest<HTMLElement>('[data-updateact]');
    if (updateAct) {
      const act = updateAct.dataset.updateact ?? '';
      // 更新说明不跳浏览器：在应用里开更新日志面板，那一页渲染的就是这段说明。
      if (act === 'notes') openDocPage('changelog');
      else handleUpdateAction(act);
      return;
    }
    // 正文里的外链交给系统浏览器；页内锚点（文档目录）交给浏览器自己滚。
    const anchor = target.closest<HTMLAnchorElement>('a[href]');
    if (anchor) {
      const href = anchor.getAttribute('href') ?? '';
      if (/^https?:/i.test(href)) {
        event.preventDefault();
        void ipc.openUrl(href).catch(() => {});
        return;
      }
    }
    const copyTextBtn = target.closest<HTMLElement>('[data-copytext]');
    if (copyTextBtn) {
      toast(copyText(copyTextBtn.dataset.copytext ?? '') ? t('已复制') : t('复制失败'));
      return;
    }
    const switchBtn = target.closest<HTMLElement>('.setbody [data-toggle]');
    if (switchBtn) {
      const key = switchBtn.dataset.toggle ?? '';
      if (PLACE_FLAGS.includes(key as PlaceFlag)) togglePlaceTab(key as PlaceFlag);
      else {
        toggleSetting(key);
        // 隐藏文件开关会改窗口工具栏那枚按钮的文案
        renderStatusBar();
      }
      return;
    }
    const keepStep = target.closest<HTMLElement>('.setbody [data-keepdays]');
    if (keepStep) {
      stepKeepDays(Number(keepStep.dataset.keepdays));
      return;
    }
    if (target.closest('[data-reveal-state]')) {
      revealStateFile();
      return;
    }
    if (target.closest('[data-reset-state]')) {
      showResetConfirm(true);
      return;
    }
    if (target.closest('[data-help]')) {
      openDocPage('help');
      return;
    }
    if (target.closest('[data-reset-no]')) {
      showResetConfirm(false);
      return;
    }
    if (target.closest('[data-reset-yes]')) {
      showResetConfirm(false);
      void resetAll().then((ok) => toast(ok ? t('已恢复默认设置，重启 Bay 生效') : t('重置失败')));
      return;
    }
    if (target.closest('#reset') && !target.closest('.card')) {
      showResetConfirm(false);
      return;
    }

    const wsButton = target.closest<HTMLElement>('[data-ws]');
    if (wsButton) {
      const value = wsButton.dataset.ws ?? '';
      if (value === 'new') newWorkspace();
      else switchWorkspace(Number(value));
      return;
    }

    // 显示方式是三段控件：直接切换焦点面板，不走动作表。
    const viewButton = target.closest<HTMLElement>('[data-wview]');
    if (viewButton) {
      const mode = viewButton.dataset.wview as ViewMode;
      setViewMode(w().focused, VIEW_MODES.includes(mode) ? mode : 'list');
      return;
    }

    if (target.closest('#drawer-close')) {
      closeInspector();
      return;
    }
    if (drawerClick(target)) return;

    // 会话页：整行跳过去、行尾删除（二次确认就在行内）、页头新开一块 Agent 面板。
    const sessJump = target.closest<HTMLElement>('[data-sessjump]');
    if (sessJump) {
      revealSession(sessJump.dataset.sessjump ?? '');
      return;
    }
    const sessDel = target.closest<HTMLElement>('[data-sessdel]');
    if (sessDel) {
      setPendingSessionDelete(sessDel.dataset.sessdel ?? '');
      renderPanes();
      return;
    }
    const sessCancel = target.closest<HTMLElement>('[data-sesscancel]');
    if (sessCancel) {
      setPendingSessionDelete(null);
      renderPanes();
      return;
    }
    const sessOk = target.closest<HTMLElement>('[data-sessok]');
    if (sessOk) {
      void deleteSession(sessOk.dataset.sessok ?? '');
      return;
    }
    if (target.closest('[data-sessnew]')) {
      openNewSession();
      return;
    }

    // 面板里就地做的四件小事：授权、工具行展开、命令表、查找条、重连。
    const pane = target.closest<HTMLElement>('.pane[data-pane]');
    const paneId = pane?.dataset.pane ?? '';
    const permAct = target.closest<HTMLElement>('[data-permact]');
    if (permAct) {
      void answerPermission(paneId, permAct.dataset.permact ?? '', permAct.dataset.option ?? '');
      return;
    }
    const trayHead = target.closest<HTMLElement>('[data-trayreq]');
    if (trayHead) {
      toggleTray(trayHead.dataset.trayreq ?? '');
      patchCard(trayHead.dataset.trayreq ?? '');
      return;
    }
    const toolRow = target.closest<HTMLElement>('[data-toolreq]');
    if (toolRow) {
      toggleTool(toolRow.dataset.toolreq ?? '', toolRow.dataset.toolid ?? '');
      patchCard(toolRow.dataset.toolreq ?? '');
      return;
    }
    const slashRow = target.closest<HTMLElement>('[data-slash]');
    if (slashRow) {
      applySlash(paneId, slashRow.dataset.slash ?? '');
      return;
    }
    const findStep = target.closest<HTMLElement>('[data-findstep]');
    if (findStep) {
      stepFind(paneId, Number(findStep.dataset.findstep));
      return;
    }
    if (target.closest('[data-findclose]')) {
      closeFindBar(paneId);
      return;
    }
    if (target.closest('[data-agentreconnect]')) {
      reconnectAgent(paneId);
      return;
    }
    const cardOpen = target.closest<HTMLElement>('[data-cardopen]');
    if (cardOpen) {
      // `⌥` 打开到新面板区：并排比两份成品时用。
      openResultFromCard(cardOpen.dataset.cardopen ?? '', event.altKey);
      return;
    }
    const railBar = target.closest<HTMLElement>('[data-submission]');
    if (railBar?.dataset.submission) {
      const pane = railBar.closest<HTMLElement>('.pane[data-pane]');
      const pageId = pane?.dataset.pane;
      const sub = submissionOfId(railBar.dataset.submission);
      if (pageId && sub) {
        showSubmission(pageId, sub);
        const page = pageOf(pageId);
        if (page) page.title = sub.title;
        renderAll();
      }
      return;
    }
    const cardCopy = target.closest<HTMLElement>('[data-cardcopy]');
    if (cardCopy) {
      const card = cardOf(cardCopy.dataset.cardcopy ?? '');
      if (card) toast(copyText(card.text) ? t('已复制译文') : t('复制失败'));
      return;
    }
    const cardExport = target.closest<HTMLElement>('[data-cardexport]');
    if (cardExport) {
      const card = cardOf(cardExport.dataset.cardexport ?? '');
      if (card) void exportCard(card);
      return;
    }
    const cardRetry = target.closest<HTMLElement>('[data-cardretry]');
    if (cardRetry) {
      retryCard(cardRetry.dataset.cardretry ?? '');
      return;
    }
    const cardStop = target.closest<HTMLElement>('[data-cardstop]');
    if (cardStop) {
      const page = pageOf(paneId);
      if (page) void stopTurn(pageAgent(page));
      return;
    }
    const zoomBtn = target.closest<HTMLElement>('[data-zoom]');
    if (zoomBtn) {
      const pageId = zoomBtn.dataset.zoom ?? '';
      setComposerZoom(pageId, !composerOf(pageId).zoom);
      return;
    }
    const send = target.closest<HTMLElement>('[data-send]');
    if (send) {
      const pageId = send.dataset.send ?? '';
      const host = pageOf(pageId);
      const command = host ? pageAgent(host) : store.agentCommand;
      if (isRunning(command)) void stopTurn(command);
      else void sendChat(pageId);
      return;
    }
    const viewBtn = target.closest<HTMLElement>('[data-resultview]');
    if (viewBtn) {
      const pane = viewBtn.closest<HTMLElement>('.pane[data-pane]');
      const pageId = pane?.dataset.pane;
      const view = viewBtn.dataset.resultview;
      if (pageId && (view === 'src' || view === 'trans' || view === 'cmp')) {
        setResultView(pageId, view);
        paintResult(pageId);
      }
      return;
    }
    const splitBtn = target.closest<HTMLElement>('[data-split]');
    if (splitBtn) {
      const pane = splitBtn.closest<HTMLElement>('.pane[data-pane]');
      const pageId = pane?.dataset.pane;
      const layout = splitBtn.dataset.split as CompareLayout | undefined;
      if (pageId && (layout === 'rows' || layout === 'cols')) {
        setCompareLayout(pageId, layout);
        paintResult(pageId);
      }
      return;
    }
    const syncBtn = target.closest<HTMLElement>('[data-sync]');
    if (syncBtn) {
      const pane = syncBtn.closest<HTMLElement>('.pane[data-pane]');
      const pageId = pane?.dataset.pane;
      store.compareSyncScroll = !store.compareSyncScroll;
      setSyncEnabled(store.compareSyncScroll);
      scheduleSave();
      if (pageId) paintResult(pageId);
      return;
    }
    const blockCopy = target.closest<HTMLElement>('[data-blockcopy]');
    if (blockCopy) {
      const pane = blockCopy.closest<HTMLElement>('.pane[data-pane]');
      const pageId = pane?.dataset.pane ?? '';
      const sub = shownSubmission(pageId);
      if (sub) {
        const text = blockCopy.dataset.blockcopy === 'src' ? submissionSrc(sub) : submissionText(sub);
        toast(copyText(text) ? t('已复制') : t('复制失败'));
      }
      return;
    }
    const toolbarButton = target.closest<HTMLElement>('[data-wact]');
    if (toolbarButton) {
      const action = toolbarButton.dataset.wact ?? '';
      const targetId = toolbarButton.dataset.wtarget;
      // 工具栏在面板外面，拿不到 .pane：面板专属键的作用对象永远是焦点面板。
      const pageId = w().focused;
      if (action === 'transfer') transferMenuAt(toolbarButton);
      // 主键复制到 tooltip 写明的那个默认目标，而不是再算一次 prevFocus。
      else if (action === 'copyTo' && targetId) transferTo(false, targetId);
      // 编辑 / Agent / 结果 / 会话页的专属键：动作实现还在各自的面板模块里，这里只转交。
      else if (action.startsWith('ed-') || action.startsWith('scratch-')) editorAction(pageId, action, toolbarButton);
      else if (action.startsWith('hosts-')) hostsAction(action, toolbarButton.dataset.hview);
      else if (action.startsWith('shell-')) shellAction(action, toolbarButton.dataset.mode);
      else if (action === 'openScratch') void openScratchPage();
      else if (action === 'agentnew') void refreshConversation(pageId);
      else if (action === 'result-export') void exportResult(pageId);
      else if (action === 'result-copy') copyResultAll(pageId);
      else if (action === 'result-reveal') revealResult(pageId);
      else if (action === 'sessnew') openNewSession();
      else if (action in ACTIONS) runAction(action as ActionId, pageId, toolbarButton);
      return;
    }

    const actionEl = target.closest<HTMLElement>('[data-act]');
    if (actionEl) {
      const action = actionEl.dataset.act;
      const rect = actionEl.getBoundingClientRect();
      if (action === 'rail') {
        toggleRail();
      } else if (action === 'toolbox') {
        toggleToolbox();
      } else if (action === 'edit') {
        openToolbarEditor();
      } else if (action === 'search') {
        openPalette();
      } else if (action === 'wsmenu') {
        workspaceMenu(rect.left, rect.bottom + 4);
      } else if (action === 'settings') {
        openSettings();
      } else if (action === 'sessions') {
        openSessionsPage();
      } else if (action === 'help') {
        openDocPage('help');
      } else if (action === 'chrome') {
        toggleChrome();
      }
      return;
    }

    const cancelButton = target.closest<HTMLElement>('[data-op-cancel]');
    if (cancelButton) {
      const opId = cancelButton.dataset.opCancel;
      if (opId) void ipc.opCancel(opId).catch(() => {});
      return;
    }

    // 状态栏任务槽位与浮层：展开 / 取消 / 跳到发起它的面板。
    const taskMore = target.closest<HTMLElement>('[data-task-more]');
    if (taskMore) {
      setTaskPopOpen(!taskPopOpen());
      return;
    }
    const taskCancel = target.closest<HTMLElement>('[data-task-cancel]');
    if (taskCancel) {
      taskOf(taskCancel.dataset.taskCancel ?? '')?.cancel?.();
      return;
    }
    const taskJump = target.closest<HTMLElement>('[data-task-jump]');
    if (taskJump) {
      jumpToTask(taskJump.dataset.taskJump ?? '');
      return;
    }

    // 空目录的空态：点按钮就是新建文件夹（和 ⌘⇧N 同一件事）。
    // 过滤没命中时的入口：拿过滤词去递归搜索。
    const searchStart = target.closest<HTMLElement>('[data-search-start]');
    if (searchStart) {
      const pageId = paneIdOf(searchStart);
      if (pageId) beginSearch(pageId, viewOf(pageId).query);
      return;
    }
    const emptyNew = target.closest<HTMLElement>('[data-empty-new]');
    if (emptyNew) {
      const pageId = paneIdOf(emptyNew.closest('.pane'));
      if (pageId) {
        if (emptyNew.dataset.emptyNew === 'file') newFile(pageId);
        else newFolder(pageId);
      }
      return;
    }

    // 废纸篓没有「完全磁盘访问权限」：授权卡上的两枚按钮。
    const openFda = target.closest<HTMLElement>('[data-open-fda]');
    if (openFda) {
      void ipc
        .openFullDiskAccess()
        .catch(() => toast(t('没能打开系统设置，请手动到「系统设置 › 隐私与安全性 › 完全磁盘访问权限」里允许 Bay')));
      return;
    }
    const trashRetry = target.closest<HTMLElement>('[data-trash-retry]');
    if (trashRetry) {
      const pageId = paneIdOf(trashRetry.closest('.pane'));
      if (pageId) loadPage(pageId);
      return;
    }

    const revealSearch = target.closest<HTMLElement>('[data-search-reveal]');
    if (revealSearch) {
      const pageId = paneIdOf(revealSearch);
      const state = pageId ? viewOf(pageId).search : undefined;
      if (pageId && state) beginSearch(pageId, state.query, !state.expanded);
      return;
    }

    const closeButton = target.closest<HTMLElement>('.pageclose');
    if (closeButton) {
      closeTab(closeButton.dataset.closepage ?? '');
      return;
    }
    if (target.closest('[data-newgroup]')) {
      void newGroup();
      return;
    }
    const pageItem = target.closest<HTMLElement>('.page-item');
    if (pageItem?.dataset.page) {
      openTab(pageItem.dataset.page);
      return;
    }
    const crumb = target.closest<HTMLElement>('[data-crumb]');
    if (crumb?.dataset.crumb) {
      const pageId = paneIdOf(crumb);
      if (pageId) navigate(pageId, crumb.dataset.crumb);
      return;
    }
    if (target.closest('[data-restore-panes]')) {
      showAllPanes();
      return;
    }
    const filterButton = target.closest<HTMLElement>('[data-fopen]');
    if (filterButton) {
      const pageId = paneIdOf(filterButton);
      if (pageId) {
        if (filterButton.closest('.fbox')?.classList.contains('open')) collapseFilter(pageId);
        else focusFilter(pageId);
      }
      return;
    }
    // 文档页索引顶上的分段控件：帮助 / 更新日志换篇。
    const docPage = target.closest<HTMLElement>('.doccut button[data-doc]');
    if (docPage) {
      const pageId = paneIdOf(docPage);
      if (pageId) {
        switchDoc(pageId, docPage.dataset.doc as DocId);
        scheduleSave();
      }
      return;
    }
    const paneAction = target.closest<HTMLElement>('[data-pact]');
    if (paneAction) {
      const pageId = paneIdOf(paneAction);
      if (pageId) pathAction(pageId, paneAction.dataset.pact ?? '', paneAction);
      return;
    }
    const sortHead = target.closest<HTMLElement>('[data-sort]');
    if (sortHead?.dataset.sort) {
      // 刚拖完列宽的那个 click 不算点表头（见 wireColumnResize）。
      if (suppressHeadClick) {
        suppressHeadClick = false;
        return;
      }
      const pageId = paneIdOf(sortHead);
      if (pageId) toggleSort(pageId, sortHead.dataset.sort as SortKey);
      return;
    }
    const row = target.closest<HTMLElement>('.row, .tile');
    if (row?.dataset.name) {
      const pageId = paneIdOf(row);
      if (pageId) {
        // 行首那枚折叠箭头：就地展开 / 收起，不换选中、不换路径。
        const twirl = target.closest<HTMLElement>('[data-twirl]');
        if (twirl && pageOf(pageId)?.mode === 'list') {
          toggleExpand(pageId, twirl.dataset.twirl ?? '');
          paintRows(pageId);
          // 收起的那一支下面可能正选着子行：抽屉跟着刷新后的行走，别留着已经不画的那一条。
          syncInspector();
          setPaneFocus(pageId);
          return;
        }
        // 分栏里点祖先栏的行是「跳到那条分支」；列表里的子行就是这块面板的行，照常选中。
        const page = pageOf(pageId);
        const branch = page && !ownRow(page, row) ? row.dataset.colDir : undefined;
        if (branch) branchTo(pageId, branch, row.dataset.name);
        else selectEntry(pageId, row.dataset.name, event);
        setPaneFocus(pageId);
      }
      return;
    }
    if (target.closest('.list')) {
      const pageId = paneIdOf(target.closest('.pane'));
      // 框选松手那一下也会落到这里：那不算点空白，选中项得留着。
      if (marqueeSettled) marqueeSettled = false;
      else if (pageId) clearSelection(pageId);
    }
  });

  document.addEventListener('dblclick', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('.ws-name')) {
      startWorkspaceRename();
      return;
    }
    const row = target.closest<HTMLElement>('.row, .tile');
    if (row?.dataset.name) {
      const pageId = paneIdOf(row);
      // 分栏左栏的项在第一次点击时就把路径换掉了，双击不该再去开已经不在的这一项。
      const page = pageId ? pageOf(pageId) : undefined;
      if (pageId && page && ownRow(page, row)) {
        // 这一条是排查「双击没反应」的第一现场：有它、后端没有 open.path.call，说明 IPC 没到。
        const entry = findEntry(pageId, row.dataset.name);
        log.info('ui.open.dblclick', '双击条目', [
          ['kind', entry?.kind ?? ''],
          ['ext', entry ? fileExt(entry.name) : ''],
          ['editor', String(entry ? opensInEditor(entry.name, store.doubleClickEdit, store.doubleClickPatterns) : false)],
          ['view', pageOf(pageId)?.mode ?? ''],
        ]);
        openEntry(pageId, row.dataset.name);
      }
    }
  });

  // 右键全窗口接管：每个区域有自己的场景，没有专属菜单的区域只吞掉系统菜单。
  document.addEventListener('contextmenu', (event) => {
    const target = event.target as HTMLElement;
    // 菜单开着：窗口里其它地方右键也只收起菜单，不另开一张。
    if (menuSwallows(target)) {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (!target.closest) return;
    if (target.closest('input, textarea')) return;
    event.preventDefault();
    closeMenu();

    // 工具栏上（空白处与按钮都算）右键：只给一条「编辑工具栏…」。
    if (target.closest('#wtoolbar')) {
      toolbarMenu(event.clientX, event.clientY);
      return;
    }

    const pageItem = target.closest<HTMLElement>('.page-item');
    if (pageItem?.dataset.page) {
      tabMenu(pageItem.dataset.page, event.clientX, event.clientY);
      return;
    }
    const wsTitle = target.closest<HTMLElement>('.ws-title');
    if (wsTitle) {
      workspaceMenu(event.clientX, event.clientY);
      return;
    }
    const row = target.closest<HTMLElement>('.row, .tile');
    if (row?.dataset.name) {
      const pageId = paneIdOf(row);
      if (!pageId) return;
      setPaneFocus(pageId);
      // 分栏左栏的项：右键也是「跳到那条分支」，不拿它当当前目录里的条目开菜单。
      const rowPage = pageOf(pageId);
      if (rowPage && !ownRow(rowPage, row)) {
        branchTo(pageId, row.dataset.colDir ?? '', row.dataset.name);
        return;
      }
      if (!viewOf(pageId).sel.has(row.dataset.name)) selectEntry(pageId, row.dataset.name, {});
      rowMenu(pageId, row.dataset.name, event.clientX, event.clientY);
      return;
    }
    const pane = target.closest<HTMLElement>('.pane');
    if (pane?.dataset.pane) {
      const pageId = pane.dataset.pane;
      setPaneFocus(pageId);
      // 空白处右键先清选中：菜单里的动作不再指向上一批选中项。
      if (pageOf(pageId)?.kind === 'dir') clearSelection(pageId);
      paneMenu(pageId, event.clientX, event.clientY);
    }
  });

  document.addEventListener('change', (event) => {
    const target = event.target as HTMLElement | null;
    if (target instanceof HTMLInputElement && target.dataset.agentcmd) {
      applyAgentCommand(target.value);
    }
    // 自定义路径：失焦 / ⏎ 提交，存展开后的绝对路径；回显用 ~ 缩写。
    if (target instanceof HTMLInputElement && target.dataset.newgrouppath) {
      commitNewGroupPath(target.value);
      target.value = store.newGroupPath ? pretty(store.newGroupPath, store.home) : '';
    }
  });

  document.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    // 设置里的滑块（如非焦点面板压暗）：拖动时即时生效，只换 CSS 变量、不重画页面。
    if (input.dataset.range) {
      applySetting(input.dataset.range, input.value);
      return;
    }
    // 强调色的取色器：拖动时即时生效，色点、色块与 hex 由设置页自己同步。
    if (input.dataset.accentpick) {
      applySetting('accent', input.value);
      return;
    }
    // 搜索的全局过滤规则：边打边存，只影响下一次搜索。
    if (input.dataset.searchignore) {
      editSearchIgnore(input.value);
      return;
    }
    // 「始终显示的隐藏项」：边打边存，停下后重列已显示的目录页。
    if (input.dataset.alwaysshow) {
      editAlwaysShowHidden(input.value);
      return;
    }
    // 双击直接编辑的通配规则：边打边存，只影响下一次打开。
    if (input.dataset.editpats) {
      editOpenPatterns(input.value);
      return;
    }
    // 翻译规则：边打边存，建会话时作为系统提示词交给 agent。
    if (input.dataset.translateprompt) {
      editTranslateRules(input.value);
      return;
    }
    // 设置页的搜索框在索引与页头各一个：输入只换结果与索引计数，不重画面板。
    if (input.dataset.setfilter) {
      setSettingsFilter(input.value);
      return;
    }
    if (!input.classList.contains('search')) return;
    const pageId = input.dataset.search;
    if (!pageId) return;
    const view = viewOf(pageId);
    if (view.expanded?.size) {
      // 展开着的列表：先用旧顺序顶一帧（每敲一个字都探一遍子目录会卡），停下来再重算。
      view.nestTyping = true;
      window.clearTimeout(nestTypingTimer);
      nestTypingTimer = window.setTimeout(() => {
        view.nestTyping = false;
        paintRows(pageId);
        renderStatusBar();
      }, NEST_TYPING_MS);
    }
    view.query = input.value;
    paintRows(pageId);
    renderStatusBar();
  });

  // 过滤框失焦就收回，宽度还给路径；有词的痕迹留在 icon 上。
  document.addEventListener('focusout', (event) => {
    const input = event.target as HTMLInputElement;
    if (!input.dataset?.search) return;
    const next = (event as FocusEvent).relatedTarget as Node | null;
    if (next && input.closest('.fbox')?.contains(next)) return;
    collapseFilter(input.dataset.search);
  });

  document.addEventListener(
    'scroll',
    (event) => {
      const el = event.target as HTMLElement;
      if (!el.classList?.contains('list')) return;
      const pageId = el.dataset.list;
      if (!pageId) return;
      viewOf(pageId).scroll = el.scrollTop;
      scheduleRowsRepaint(pageId);
      // 锚点由 paintRows 顺手更新；停手 400ms 才落盘（写入按内容去重）。
      scheduleSave();
    },
    true,
  );

  // 输入框跟着内容长高，最多 200px（再长就自己滚）；草稿存进会话状态，重画面板不会丢。
  document.addEventListener('input', (event) => {
    const box = (event.target as HTMLElement).closest?.<HTMLTextAreaElement>('[data-composer]');
    if (!box) return;
    const pageId = box.dataset.composer ?? '';
    setDraft(pageId, box.value);
    // 打全一条认识的命令就提成胶囊：命令名从正文里摘走，光标落在剩下的参数上。
    if (takeCommand(pageId)) {
      renderPanes();
      focusComposer(pageId);
      return;
    }
    const composer = composerOf(pageId);
    // 放大态的高度由 CSS 定，textarea 自己滚；行内高度只服务「随内容长」的常规态。
    if (composer.zoom) {
      zoomEnter.other();
      clearComposerArm(pageId);
    } else {
      box.style.height = 'auto';
      box.style.height = `${Math.min(box.scrollHeight, 200)}px`;
    }
    // 只改发送键的可用态：整块重画会把光标和输入法打断。
    const send = document.querySelector<HTMLButtonElement>(`[data-send="${pageId}"]`);
    const host = pageOf(pageId);
    const command = host ? pageAgent(host) : store.agentCommand;
    if (send && !isRunning(command)) {
      send.disabled = !(box.value.trim() || composer.refs.length || composer.command);
    }
    paintSlashMenu(pageId);
  });

  // 查找框：边打边找，命中数写在右边。
  document.addEventListener('input', (event) => {
    const input = (event.target as HTMLElement).closest?.<HTMLInputElement>('[data-find]');
    if (!input) return;
    const pageId = input.dataset.find ?? '';
    const state = findOf(pageId);
    state.query = input.value;
    state.index = 0;
    stepFind(pageId, 0);
  });

  // 空态里的三件能做的事
  document.addEventListener('click', (event) => {
    const start = (event.target as HTMLElement).closest<HTMLElement>('[data-estart]');
    if (!start) return;
    const pane = start.closest<HTMLElement>('.pane[data-pane]');
    const pageId = pane?.dataset.pane ?? '';
    const what = start.dataset.estart;
    if (what === 'translate') {
      void translateFromAnySelection();
      return;
    }
    const box = document.querySelector<HTMLTextAreaElement>(`[data-composer="${pageId}"]`);
    if (what === 'command' && box) {
      box.value = '/';
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    box?.focus();
  });

  // 欢迎页那个大输入框：拿到焦点就弹浮层——它自己不是搜索框，浮层才是。点它＝点搜索。
  document.addEventListener('focusin', (event) => {
    if (paletteOpen()) return;
    const input = (event.target as HTMLElement).closest?.<HTMLInputElement>('[data-welcome-input]');
    if (input) openPalette('all', input.value.trim());
  });
  wirePalette({
    currentDir: () => {
      const page = currentPage();
      return page && page.kind === 'dir' ? page.path : null;
    },
    currentEntries: () => {
      const page = currentPage();
      return page && page.kind === 'dir' ? viewOf(page.id).entries : [];
    },
    navigateTo: openDirInFocus,
    splitTo: (path) => {
      // 设置页 / 会话页独占一个面板区：与 ⌘D 同一条拒绝，别从这里绕过去
      const solo = currentPage();
      if (isSoloPage(solo)) {
        toast(t('{label}页独占一个面板区，不能在这里分栏', { label: solo ? shellPageName(solo) : '' }));
        return;
      }
      splitToPathAt(path, 'row');
    },
    newGroupAt: openInNewGroupAt,
    revealFile: (path, where) => {
      if (where === 'current') void revealFileInFocus(path);
      else revealFileAt(path, where);
    },
    openSetting: (mod, title) => {
      openSettings();
      revealSetting(mod, title);
    },
    commands: () => {
      const page = currentPage();
      return page ? commandNodes(menuContext(page), PALETTE_COMMANDS) : [];
    },
    runCommand: (id) => runAction(id, w().focused),
    toast,
  });
  wireTabSwitch({ rows: tabSwitchRows, commit: activateSwitchedGroup });

  // 对话区的滚动位置：贴底才跟着新内容滚，往上翻不动。
  document.addEventListener(
    'scroll',
    (event) => {
      const box = event.target as HTMLElement | null;
      const pageId = box?.dataset?.chat;
      if (pageId) trackPinned(pageId);
    },
    true,
  );

  document.addEventListener('keydown', onKeyDown);

  // ⌃ 松开才真正切换（快速点一下也走这里）；keyup 可能收不到，失焦兜底取消。
  window.addEventListener('keyup', (event) => {
    if (event.key === 'Control' && tabSwitchOpen()) endTabSwitch();
  });
  window.addEventListener('blur', () => {
    if (tabSwitchOpen()) cancelTabSwitch();
  });
}

const rowsRaf = new Set<string>();

/** 过滤框敲字的缓冲：停下这么久才去探子目录、重算就地展开后的顺序。 */
const NEST_TYPING_MS = 180;
let nestTypingTimer = 0;

function scheduleRowsRepaint(pageId: string): void {
  if (rowsRaf.has(pageId)) return;
  rowsRaf.add(pageId);
  requestAnimationFrame(() => {
    rowsRaf.delete(pageId);
    paintRows(pageId);
  });
}

let statusRaf = false;

/**
 * 流式列取 / 搜索期间每帧刷新一次：可见行跟着长，状态条跟上项数。
 * 工具栏不跟着每批重建——按钮的可用性只看焦点与选中项，跟进来多少条目无关。
 */
function scheduleStreamRepaint(pageId: string): void {
  scheduleRowsRepaint(pageId);
  if (statusRaf) return;
  statusRaf = true;
  requestAnimationFrame(() => {
    statusRaf = false;
    renderStatus(handOff?.label ?? dragHint ?? null);
  });
}

function toggleRail(): void {
  store.rail = !store.rail;
  renderAll();
}

/** 工具栏与状态栏一起收：侧栏底部那颗按钮与设置里的开关走同一个状态。 */
function toggleChrome(): void {
  store.hideChrome = !store.hideChrome;
  renderAll();
}

/** 收起态的悬停预览：指针停在图标上 320ms 浮出一张只装标签行的卡，移开收回；不动 store.rail。
 *  只认图标区（.sb-railwrap）：伸向顶栏控件时不该被浮层顶掉。 */
function wireRailPeek(): void {
  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  const rail = document.querySelector<HTMLElement>('.sb-railwrap');
  const win = document.getElementById('win');
  if (!sidebar || !rail || !win) return;
  let timer = 0;
  const close = (): void => {
    window.clearTimeout(timer);
    win.classList.remove('peek');
  };
  rail.addEventListener('mouseenter', () => {
    if (!store.rail) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      // 拖标签排序时指针一直停在侧栏里，这时候别把轨换成浮层。
      if (document.body.classList.contains('tab-dragging')) return;
      // 卡里第一行与第一枚图标块同一个 y（两边的内边与节拍在 CSS 里对齐），
      // 轨滚过就把滚动位置带过去，行才对得上。
      const list = document.getElementById('sbpeekscroll');
      const railList = rail.querySelector<HTMLElement>('.sb-rail');
      if (list && railList) list.scrollTop = railList.scrollTop;
      win.classList.add('peek');
      hideTip();
    }, 320);
  });
  sidebar.addEventListener('mouseleave', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(close, 160);
  });
  // 浮层里点任何东西都回到轨：它只是「临时看一眼」，常驻展开仍然是那枚按钮 / ⌘S（编辑面板里 ⌘S 让位给保存）。
  sidebar.addEventListener('click', close);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
}

/** 选中项只有一个时才改名（行内输入框一次只认一个名字）；搜索态的目录结果不改。 */
function renameFirst(pageId: string): void {
  const view = viewOf(pageId);
  if (view.sel.size !== 1) return;
  if (blockedByTrash(pageOf(pageId), 'rename')) return;
  const key = firstName(pageId);
  const entry = key ? findEntry(pageId, key) : undefined;
  if (!entry) return;
  if (renameBlockedInSearch(!!view.search, isDirEntry(entry))) {
    toast(t('搜索结果里不能重命名文件夹'));
    return;
  }
  if (key) startRename(pageId, key);
}

/** ⌘↓ / ⌘O：打开选中的那一条。 */
function openFirst(pageId: string): void {
  const name = firstName(pageId);
  if (name) openEntry(pageId, name);
}

/** 「命令」组收哪些动作：不挑右键那一行的窗口级动作；文案与可用性仍走动作表。 */
const PALETTE_COMMANDS: ActionId[] = [
  'newGroup',
  'splitRow',
  'splitCol',
  'newFolder',
  'newFile',
  'rename',
  'trash',
  'copyPath',
  'copyFiles',
  'paste',
  'refresh',
  'openTerminal',
  'openEditor',
  'openAgent',
  'inspector',
  'reveal',
  'toggleDark',
  'hidden',
  'help',
  'changelog',
];

/** 放大态输入框的 ⏎ 要连按两次才发送；两记间隔超过这个值就重新从第一记算。 */
const ZOOM_ENTER_MS = 500;

/** 放大态的连按判定：整个窗口一份——同一时刻只可能在一块输入框里按 ⏎。 */
const zoomEnter = createDoubleEnter(ZOOM_ENTER_MS);

/** ⇧⇧ 的判定状态：整个窗口一份。 */
const doubleShift = createDoubleShift();

function onKeyDown(event: KeyboardEvent): void {
  // ⌃Tab 会话开着时键盘归它：Tab 走一格、Esc 取消，其它键吃掉等松开 ⌃。
  if (tabSwitchOpen()) {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelTabSwitch();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      // 不做反向：⇧Tab 只吃掉，不往回走。
      if (!event.shiftKey) advanceTabSwitch();
    } else {
      event.preventDefault();
    }
    return;
  }
  // 图片放大浮层开着时键盘先归它：Esc 关、0 适合窗口、⌘+ / ⌘− 缩放。
  // 放在演示之前：演示里浮层开着时 Esc 应当先关浮层，而不是退出演示。
  if (imageZoomKeydown(event)) return;
  // 演示态先吃自己的键：Esc 退出、⌘+ / ⌘− 调字号；其余按键演示里没有可操作的东西。
  if (demoKeydown(event)) return;
  // ⇧⇧ 只负责「开」，关是 Esc 或点浮层外面。
  // 不做开/关切换：keydown 一旦被重复派发（多个监听器、输入法合成的连发），
  // 切换式逻辑会开一下又自己关掉，症状就是「按了没反应」。
  if (doubleShift.key(event, performance.now())) {
    event.preventDefault();
    openPalette();
    return;
  }
  if (event.key !== 'Shift') doubleShift.other();
  // 浮层开着时键盘归它（输入框有焦点）；焦点万一不在输入框，Esc 仍要能关。
  if (paletteOpen()) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
    }
    return;
  }
  // 任务浮层：Esc 收起，跟页面里的其它瞬态浮层同一套。
  if (event.key === 'Escape' && taskPopOpen()) {
    event.preventDefault();
    setTaskPopOpen(false);
    return;
  }
  // ⌃Tab：第一下摆好「上一块」，松开才切；按住不放才露浮层（见 tabswitch.ts）。
  if (event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'Tab') {
    event.preventDefault();
    advanceTabSwitch();
    return;
  }
  const target = event.target as HTMLElement;
  // ⌘⇧P 进 / 出演示：编辑页里焦点在 CodeMirror 上也认。
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'p') {
    event.preventDefault();
    toggleDemo(w().focused);
    return;
  }
  // 光标在编辑器里：编辑器优先。窗口只接自己确实有、而编辑器不占的键（白名单见 edpolicy.ts）；
  // 其余一律还给编辑器——打字、⏎、Space、方向键、Esc、F5/F6，以及 ⌘D / ⌘I / ⌘F / ⌘↑↓ / ⌘[ ] / ⌘⌫ / ⌘Z / ⌘A。
  if (target.closest?.('.cm-editor') && !windowKeyInEditor(event)) return;
  // Agent 输入框：⏎ 发送、⇧⏎ 换行，其余按键都留给输入框自己。
  const composer = target.closest?.('[data-composer]') as HTMLTextAreaElement | null;
  if (composer) {
    const pageId = composer.dataset.composer ?? '';
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      openFind(pageId);
      return;
    }
    // 命令胶囊是一整块：光标停在参数最前面时，一个退格把它整条删掉。
    if (event.key === 'Backspace' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (composerOf(pageId).command && composer.selectionStart === 0 && composer.selectionEnd === 0) {
        event.preventDefault();
        dropCommand(pageId);
        renderPanes();
        focusComposer(pageId);
        return;
      }
    }
    // 命令表铺着的时候，方向键选项、Tab / ⏎ 补齐，Esc 收起来。
    // ↑/↓ 走的是整张表（连 agent 报的一百多条），浮层自己把选中项滚进视野。
    const slash = slashMatches(composer.value, slashTable(pageId));
    if (slash.length) {
      const state = findOf(pageId);
      const picked = Math.min(state.slash, slash.length - 1);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        state.slash = (picked + (event.key === 'ArrowDown' ? 1 : -1) + slash.length) % slash.length;
        paintSlashMenu(pageId);
        return;
      }
      const exact = composer.value === `/${slash[picked].name}`;
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !exact)) {
        event.preventDefault();
        applySlash(pageId, slash[picked].name);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        hideSlashMenu(pageId);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.metaKey) {
      event.preventDefault();
      const zoomed = composerOf(pageId);
      // 放大态：正在写长文本，一记 ⏎ 只「点亮」——抖一下发送键，窗口内的第二记才真发出去。
      if (zoomed.zoom) {
        const hasSomething = Boolean(zoomed.draft.trim() || zoomed.refs.length || zoomed.command);
        if (!hasSomething) return; // 没东西可发，连「要发了」的信号都不给
        const verdict = zoomEnter.key('Enter', performance.now(), event.isComposing);
        if (verdict === 'pass') return; // 输入法确认候选的那记不算
        if (verdict === 'arm') {
          armComposerSend(pageId, ZOOM_ENTER_MS);
          return;
        }
      }
      zoomEnter.reset();
      clearComposerArm(pageId);
      void sendChat(pageId);
      return;
    }
    // Esc：这块面板的命令在跑就停它，否则只把焦点交出去。
    if (event.key === 'Escape') {
      event.preventDefault();
      const host = pageOf(pageId);
      const command = host ? pageAgent(host) : store.agentCommand;
      if (isRunning(command)) void stopTurn(command);
      else composer.blur();
    }
    return;
  }
  // 设置页「自定义路径」的输入框：⏎ 提交并失焦（失焦会触发 change，走同一条提交）。
  const groupPathInput = target.closest?.('[data-newgrouppath]') as HTMLInputElement | null;
  if (groupPathInput && event.key === 'Enter') {
    event.preventDefault();
    groupPathInput.blur();
    return;
  }
  const findInput = target.closest?.<HTMLInputElement>('[data-find]');
  if (findInput) {
    const pageId = findInput.dataset.find ?? '';
    if (event.key === 'Enter') {
      event.preventDefault();
      stepFind(pageId, event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeFindBar(pageId);
      return;
    }
    return;
  }
  const inInput = target.matches?.('input, textarea');
  // 过滤框里的 ⌘↵：把当前输入拿去递归搜索（过滤本身不动）。
  if (inInput && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    const input = target as HTMLInputElement;
    if (input.dataset.search) {
      event.preventDefault();
      beginSearch(input.dataset.search, input.value);
      input.blur();
      return;
    }
  }
  if (event.key === 'Escape') {
    if (toolboxOpen()) {
      closeToolbox();
      return;
    }
    if (pendingSessionDelete()) {
      setPendingSessionDelete(null);
      renderPanes();
      return;
    }
    if (menuOpen()) {
      closeMenu();
      return;
    }
    if (inspectorOpen()) {
      closeInspector();
      return;
    }
    if (resetConfirmVisible()) {
      showResetConfirm(false);
      return;
    }
    const findBar = document.querySelector<HTMLElement>('[data-findbar]:not([hidden])');
    if (findBar) {
      closeFindBar(findBar.dataset.findbar ?? '');
      return;
    }
    if (inInput) {
      const input = target as HTMLInputElement;
      if (input.dataset.setfilter) {
        if (input.value) setSettingsFilter('');
        else input.blur();
        return;
      }
      if (input.dataset.search) clearFilter(input.dataset.search);
      else input.blur();
      return;
    }
    // 焦点落在某条结果上时，Esc 也先退出结果页、回到这一条所在的模块。
    if (pageOf(w().focused)?.kind === 'settings' && document.querySelector('.searchrows')) {
      setSettingsFilter('');
      focusSettingsSearch();
      return;
    }
    if (viewOf(w().focused).search) {
      leaveSearch(w().focused);
      return;
    }
    closePreview();
    clearSelection(w().focused);
    return;
  }
  if (inInput) {
    const input = target as HTMLInputElement;
    // 设置页的 ⌘F 不管焦点落在哪个输入里都回到搜索框。
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f' && (input.dataset.setfilter || input.closest('.setbody'))) {
      event.preventDefault();
      focusSettingsSearch();
      return;
    }
    // Hosts 页的 ⌘S 是「应用」：焦点在列表字段或源码里时也照常走，和编辑页 ⌘S 存盘同一个手势。
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && input.closest('[data-heditor]')) {
      event.preventDefault();
      void hostsSaveShortcut();
      return;
    }
    // Shell 页的 ⌘S 是保存当前分组：焦点在别名 / 变量输入框里时也照常走。
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && input.closest('.pane.shell')) {
      event.preventDefault();
      shellSaveShortcut();
      return;
    }
    // 搜索框里 ↓ / ↵ 直接进第一条结果，不让 Tab 依次穿过索引。
    if (
      input.dataset.setfilter &&
      !event.isComposing &&
      (event.key === 'ArrowDown' || event.key === 'Enter') &&
      input.value.trim()
    ) {
      event.preventDefault();
      focusFirstSettingsResult();
    }
    return;
  }

  const pageId = w().focused;
  // Ctrl+1–9 切工作区；⌘1–9 留给面板区（在下面的 meta 分支里），两个修饰键不共用。
  if (event.ctrlKey && !event.metaKey && /^[1-9]$/.test(event.key)) {
    switchWorkspace(Number(event.key) - 1);
    event.preventDefault();
    return;
  }
  const meta = event.metaKey || event.ctrlKey;
  if (meta) {
    const key = event.key.toLowerCase();
    // ⌘⇧T 放最前：下面的 ⌘T 新建面板区只看字母，先接住它。
    if (event.shiftKey && key === 't') {
      event.preventDefault();
      reopenClosedTab();
    }
    else if (event.code === 'Comma') openSettings();
    else if (event.altKey && !event.shiftKey && key === 'n') void openScratchPage();
    else if (event.shiftKey && key === 'a') openSessionsPage();
    else if (event.shiftKey && key === 'd') splitFocused('col');
    else if (event.shiftKey && key === 'n') newFolder(pageId);
    else if (key === 'n') newFile(pageId);
    else if (event.shiftKey && key === 'c') runAction('copyPath', pageId);
    else if (event.shiftKey && event.code === 'Period') {
      showHiddenFiles(!store.showHidden);
      paintSettingsControls();
      renderStatusBar();
    }
    // 焦点面板是编辑页时 ⌘S 是存盘；结果页导出当前这一份；Hosts 页是应用；Shell 页保存分组；
    // 别的页面仍是收起 / 展开侧栏，⌘\ 到处都能收。
    else if (key === 's') {
      const target = saveKeyTarget(pageOf(pageId)?.kind);
      if (target === 'save') void saveEditor(pageId);
      else if (target === 'export') void exportResult(pageId);
      else if (target === 'hosts') void hostsSaveShortcut();
      else if (target === 'shell') shellSaveShortcut();
      else toggleRail();
    }
    else if (event.code === 'Backslash') toggleRail();
    else if (key === 't') void newGroup();
    // ⌘A 正常由菜单 key equivalent 接走，这一支只在它没接住时兜底：两条入口都只调 selectAll，
    // 判据只有一份，留两支也不会各自跑偏。
    else if (key === 'a') {
      event.preventDefault();
      selectAll(pageId);
    }
    else if (key === 'f') {
      // 设置页的搜索框、agent 面板的「在对话里找」、目录页的过滤框各归各的。
      if (pageOf(pageId)?.kind === 'settings') {
        event.preventDefault();
        focusSettingsSearch();
      } else if (pageOf(pageId)?.kind === 'agent') openFind(pageId);
      else focusFilter(pageId);
    } else if (key === 'r') {
      // Agent 面板的 ⌘R 是「重连焦点面板的 agent」，其余页面落到刷新列表。
      if (pageOf(pageId)?.kind === 'agent') reconnectAgent(pageId);
      else runAction('refresh', pageId);
    } else if (key === 'd') splitFocused('row');
    // 编辑页的字号加减：三态都算，所以放在窗口级（预览态焦点常常不在编辑器里）。
    // '=' 是 macOS 上 ⌘= 的本键，'+' 是它按 ⇧ 的结果；小键盘另有一条 code。
    else if ((pageOf(pageId)?.kind === 'editor' || pageOf(pageId)?.kind === 'scratch') && (key === '+' || key === '=' || event.code === 'NumpadAdd')) {
      zoomEditor(pageId, 1);
    } else if ((pageOf(pageId)?.kind === 'editor' || pageOf(pageId)?.kind === 'scratch') && (key === '-' || key === '_' || event.code === 'NumpadSubtract')) {
      zoomEditor(pageId, -1);
    } else if ((pageOf(pageId)?.kind === 'editor' || pageOf(pageId)?.kind === 'scratch') && key === '0') {
      resetEditorZoom(pageId);
    } else if (/^[1-9]$/.test(key)) switchGroup(Number(key) - 1);
    else if (key === 'w') closeTab(pageId);
    else if (key === '[') {
      // 结果面板里 ⌘[ / ⌘] 是翻历史竖条，不是前进后退。
      if (pageOf(pageId)?.kind === 'translation') stepRail(pageId, -1);
      else goBack(pageId);
    } else if (key === ']') {
      if (pageOf(pageId)?.kind === 'translation') stepRail(pageId, 1);
      else goForward(pageId);
    }
    else if (key === 'arrowup') goUp(pageId);
    else if (event.key === 'Enter') {
      // 输入框里的 ⌘↵ 已经交给上面那支（过滤框＝递归搜索），这里只认列表焦点。
      if (!inInput) editSelected(pageId);
    }
    else if (key === 'arrowdown' || key === 'o') openFirst(pageId);
    // ⌘⌫ 在废纸篓里是「放回原处」，⌥⌘⌫ 是「立即删除」——两处含义跟 Finder 对齐。
    else if (key === 'backspace') {
      const p = pageOf(pageId);
      if (p?.kind === 'dir' && isTrashPath(p.path)) {
        if (event.altKey) void deleteSelectionNow(pageId);
        else void restoreSelection(pageId);
      } else trashSelection(pageId);
    }
    else if (key === 'i') toggleInspector();
    else return;
    event.preventDefault();
    return;
  }

  switch (event.key) {
    // 图标视图按网格走：↑↓ 换行、←→ 挪一格。
    case 'ArrowDown':
      if (tilesMode(pageId)) moveGrid(1, 0, event.shiftKey);
      else moveSelection(1, event.shiftKey);
      break;
    case 'ArrowUp':
      if (tilesMode(pageId)) moveGrid(-1, 0, event.shiftKey);
      else moveSelection(-1, event.shiftKey);
      break;
    // 分栏视图里左右是「换一栏」：← 收一栏（回上一级），→ 进选中的目录。
    // 图标视图按网格挪一格；列表视图里 → 就地展开选中的那个目录，← 收起一层（选中父行）。
    case 'ArrowLeft': {
      if (tilesMode(pageId)) {
        moveGrid(0, -1, event.shiftKey);
        break;
      }
      const page = pageOf(pageId);
      if (page?.mode === 'list' && !viewOf(pageId).search) {
        collapseSelection(pageId);
        return;
      }
      if (page?.mode !== 'columns') return;
      goUp(pageId);
      break;
    }
    case 'ArrowRight': {
      const view = viewOf(pageId);
      if (tilesMode(pageId)) {
        moveGrid(0, 1, event.shiftKey);
        break;
      }
      if (pageOf(pageId)?.mode === 'list' && !view.search) {
        if (view.sel.size !== 1) return;
        const entry = findEntry(pageId, [...view.sel][0]);
        if (!entry || !isDirEntry(entry) || entry.isBundle) return;
        if (!view.expanded?.has(entry.path)) {
          toggleExpand(pageId, entry.path);
          paintRows(pageId);
        }
        return;
      }
      if (pageOf(pageId)?.mode !== 'columns') return;
      const name = firstName(pageId);
      const entry = name ? findEntry(pageId, name) : undefined;
      if (entry && isDirEntry(entry)) openEntry(pageId, name!);
      break;
    }
    case 'Home':
      selectEdge('first', event.shiftKey);
      break;
    case 'End':
      selectEdge('last', event.shiftKey);
      break;
    case 'Enter':
      renameFirst(pageId);
      break;
    case 'F2':
      renameFirst(pageId);
      break;
    case ' ':
      void togglePreview(pageId);
      break;
    case 'F5':
      transfer(false);
      break;
    case 'F6':
      transfer(true);
      break;
    case '/':
      focusFilter(pageId);
      break;
    default:
      // 键入定位：不带修饰键的单个可打印字符，跳到以它开头的那一条。
      if (event.key.length === 1 && !event.altKey) {
        typeSelect(pageId, event.key);
        break;
      }
      return;
  }
  event.preventDefault();
}

/* ============================== 启动 ============================== */

async function boot(): Promise<void> {
  const started = performance.now();
  // 换语言只要重写静态 HTML 的文案并清掉菜单勾选缓存：动态部分由调用方的 renderAll 重画。
  hooks.localeChanged = () => {
    paintStaticChrome();
    menuFlagsSent = '';
    refreshToolbox();
  };
  store.home = await ipc.homeDir();
  log.setHome(store.home);
  // 系统首选语言也在这里取一次：`locale` 是 system 时按它解析界面语言。
  store.systemLang = await ipc.systemLanguage().catch(() => '');
  store.volumes = await ipc.volumes().catch(() => []);
  store.places = await ipc.places().catch(() => []);
  // 系统剪贴板先读一次：不等 500ms 轮询，启动后第一次 ⌘V 就能粘 Finder 里复制的文件。
  store.systemClip = await ipc.clipboardRead().catch(() => null);
  const saved = await ipc.loadState().catch(() => null);
  const legacy = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : null;
  const restoredPrefs = saved ? restorePrefs(saved) : false;
  if (saved && !restoredPrefs) {
    log.warn('state.restore.degrade', '设置读不回来，已备份', [['part', 'prefs']]);
    // 读不回来的那份先留一份：接着用默认值启动，写回时会把原文件整个盖掉。
    await ipc.backupState('state').catch(() => {});
  }
  // 布局与访问记录各有独立文件；老版本把它们存在 state.json 里，独立文件读不到时回退到旧档（迁移）。
  const savedLayout = await ipc.loadWorkspaces().catch(() => null);
  const layout = savedLayout ?? (legacy && Array.isArray(legacy.workspaces) ? legacy : null);
  const restoredLayout = layout ? restoreWorkspaces(layout) : false;
  if (layout && layout === savedLayout && !restoredLayout) {
    log.warn('state.restore.degrade', '布局读不回来，已备份', [['part', 'layout']]);
    await ipc.backupState('workspaces').catch(() => {});
  }
  const savedVisited = await ipc.loadVisited().catch(() => null);
  const visited = savedVisited ?? (legacy && Array.isArray(legacy.visited) ? legacy : null);
  if (visited) restoreVisited(visited);
  if (!restoredLayout) store.workspaces = defaultWorkspaces();
  // 从旧档迁出来的那两份还没落过盘：写一次，之后 state.json 里不再带它们。
  if ((!savedLayout && layout) || (!savedVisited && visited)) scheduleSave();
  for (const workspace of store.workspaces) ensureInvariants(workspace, store.home);
  syncPlaceTabs();
  // 语言先定下来：下面所有绘制（含异步回调里的）都按它走。
  applyLocale();
  // 对话存档不在这儿拉：哪块 Agent 面板真显示出来，renderAll 才去读它那一份。
  startIdleTimer();
  hooks.pinRename = (pageId) => (renaming?.pageId === pageId ? renaming.value : undefined);
  watchSidebarRename();
  hooks.editorLine = (pageId) => {
    const page = pageOf(pageId);
    return page && (page.kind === 'editor' || page.kind === 'scratch') ? editorStatus(page) : '';
  };
  hooks.editorTone = (pageId) => {
    const page = pageOf(pageId);
    return page && (page.kind === 'editor' || page.kind === 'scratch') ? editorTone(page) : '';
  };
  // Hosts：结构变了整块重画；只是正文里敲字时只刷工具栏 / 状态区 / 工具箱角标，编辑区不重建。
  hooks.hostsChanged = () => {
    renderSidebar();
    refreshToolbox();
    renderPanes();
    renderStatusBar();
  };
  hooks.hostsStatusChanged = () => {
    syncToolboxStatus();
    renderStatusBar();
  };
  // Shell：结构 / 扫描 / 历史变了整块重画；正文里敲字只刷工具栏、侧栏与状态区。
  hooks.shellChanged = () => {
    renderSidebar();
    refreshToolbox();
    renderPanes();
    renderStatusBar();
  };
  hooks.shellStatusChanged = () => {
    syncToolboxStatus();
    renderStatusBar();
    paintToolbar();
  };
  mountToolbox();
  setToolboxTools([
    {
      id: 'scratch',
      icon: () => I.sticky,
      name: () => t('便签'),
      keyHint: '⌥⌘N',
      open: () => void openScratchPage(),
    },
    {
      id: 'hosts',
      icon: () => I.hosts,
      name: () => 'Hosts',
      badge: hostsBadge,
      dirty: hostsPending,
      open: () => void openHostsPage(),
    },
    {
      id: 'shell',
      icon: () => I.terminal,
      name: () => 'Shell',
      open: () => void openShellPage(),
    },
  ]);
  editorHooks.repaint = renderStatusBar;
  editorHooks.toast = toast;
  editorHooks.openLocalPath = openLocalLink;
  store.rail = store.railStart;
  applySizes();
  applyTheme();
  syncResultDefaults();
  applySkin();
  // 玻璃的「减少透明度」跟着系统设置走：启动问一次，之后每次切回窗口再问一次。
  void syncReduceTransparency();
  window.addEventListener('focus', () => void syncReduceTransparency());
  // 窗口失焦时原生材质会退成非激活态，CSS 的镜面也跟着收一档；回到窗口再立起来。
  const markInactive = (on: boolean): void => {
    document.documentElement.toggleAttribute('data-inactive', on);
  };
  window.addEventListener('blur', () => markInactive(true));
  window.addEventListener('focus', () => markInactive(false));
  applyAppIcon();
  applyFileIcons();
  applyUiIcons();
  const info = await ipc.appInfo().catch(() => null);
  let justUpdated = false;
  if (info) {
    setAppInfo(info);
    // 版本变了（应用内安装、brew 升级、手动换 dmg 都算）就把这一版的更新日志开到眼前；
    // 首次安装没有上一版可比，只把当前版本记下来。
    justUpdated = isFreshUpdate(store.lastVersion, info.version);
    store.lastVersion = info.version;
  }
  // 系统现在给「文件夹」用的默认应用：设置页据此说「已生效 / 待重启」。
  store.folderIsBay = await ipc
    .folderHandler()
    .then((handler) => handler.isBay)
    .catch(() => false);
  // 终端/编辑器的候选清单：22 次 LaunchServices 探测，不挡首帧——探测完补一次工具栏。
  void loadExternalApps(store.terminalApp, store.editorApp).then(() => renderStatusBar());

  hooks.listingChanged = onListingChanged;
  hooks.columnsChanged = paintColumnPanes;
  // 分栏预览栏的目录跟着选中走：合并到下一帧对一次监听集合。
  hooks.selectionChanged = scheduleWatcherSync;
  hooks.fileIconsChanged = () => renderPanes();
  hooks.editorSettingsChanged = () => applyEditorSettings();
  // 查完成更新：显示着更新日志的那块面板换正文；面板没开就什么都不发生。
  hooks.docChanged = (doc) => {
    for (const page of w().pages) if (page.kind === 'doc' && page.doc === doc) paintDoc(page.id, doc as DocId);
  };
  hooks.settingsChanged = paintSettingsControls;
  // 包（.app 等）的系统图标是后到的：到一批只重画行与简介，行里原地换上真图标。
  setAppIconsListener(repaintAppIcons);
  hooks.inspectorChanged = () => renderStatusBar();
  wireToast();
  wireMenus();
  wireFileDrop();
  trackEditingFocus();
  trackTextSelection();
  wireFontPicker();
  wireUiEvents();
  wireToolbarCollapse();
  wireTips();
  wireRailPeek();

  await events.agentStatus((payload) => {
    const command = payload.agent;
    setAgentRuntime(command, {
      connected: payload.connected,
      name: payload.name,
      // 进程没了，agent 报上来的模型 / 推理强度 / 命令表也跟着作废。
      config: payload.connected ? agentRuntimeOf(command).config : [],
      commands: payload.connected ? agentRuntimeOf(command).commands : [],
      authMethods: payload.authMethods,
      sessionError: payload.sessionError,
      // 断连不等于「不可用」：只有真去连过、真失败了，才把原因留给设置页那一行。
      error: payload.connected ? '' : agentRuntimeOf(command).error,
    });
    // 进程没了：这条命令那一轮再也等不到 done / error，得在这里收尾，否则它的队列永远堵着。
    if (!payload.connected) {
      const turn = runningRequestId(command);
      if (turn) {
        failRound(turn, payload.message || t('agent 已断开'));
        endTurn(command, turn);
      }
      pumpAgentQueue(command);
    }
    paintToolbar();
    renderPanes();
  }).catch(() => {});
  // 会话配置项随 session/new 一起来；之后 agent 改了也会推。
  await events.agentConfig((payload) => {
    setAgentRuntime(payload.agent, { config: payload.config });
    renderPanes();
  }).catch(() => {});
  // 斜杠命令表（skill 也在里面）：会话建好就报一次，之后变了再报。输入框里的那张表跟着它走。
  await events.agentCommands((payload) => {
    setAgentRuntime(payload.agent, { commands: payload.commands });
    renderPanes();
  }).catch(() => {});
  // 页面重载时事件已经过去了：向 Rust 要一次每个进程的当前状态与配置项。
  await ipc.agentStatus()
    .then((statuses) => {
      for (const status of Array.isArray(statuses) ? statuses : []) {
        const command = status.agent ?? status.command ?? '';
        if (!command) continue;
        setAgentRuntime(command, {
          connected: status.connected,
          name: status.name,
          config: status.connected ? agentRuntimeOf(command).config : [],
          commands: status.connected ? agentRuntimeOf(command).commands : [],
          authMethods: status.authMethods,
          sessionError: status.sessionError,
        });
        // 重载后卡片全没了，Rust 那边却还留着一轮在跑：这张卡永远不会有人收尾，
        // 不丢掉的话之后每条 prompt（含每次重试）都被「上一轮还没结束」挡死。会话一起换新的。
        if (status.connected && status.turn) {
          void ipc.agentNewSession(pageIdOfCard(status.turn) ?? '', command).catch(() => {});
        }
        if (!status.connected) continue;
        void ipc
          .agentConfig(command)
          .then((config) => {
            if (config.length) setAgentRuntime(command, { config });
          })
          .catch(() => {});
        void ipc
          .agentCommands(command)
          .then((commands) => {
            if (commands.length) setAgentRuntime(command, { commands });
          })
          .catch(() => {});
      }
    })
    .catch(() => {});
  // 探一次「本机装了哪些 agent」：几十毫秒、不起进程。设置页与面板空态都读这份缓存。
  void refreshAgentProbes(agentCommandsInUse()).then(() => renderAll());
  // 恢复出来的布局里如果有 Agent 面板：直接把各自的 agent 拉起来，模型 / 推理强度才有的选。
  await events.agentUpdate((payload) => onAgentUpdate(payload)).catch(() => {});
  await events.agentTask((payload) => onAgentTask(payload)).catch(() => {});
  await events.agentHistory((payload) => onAgentHistory(payload)).catch(() => {});
  await events.agentPermission((payload) => onAgentPermission(payload)).catch(() => {});
  await events.agentTranslation((payload) => onAgentTranslation(payload)).catch(() => {});
  await events.agentPoint((payload) => onAgentPoint(payload)).catch(() => {});
  await events.agentOpen((payload) => onAgentOpen(payload)).catch(() => {});
  // 订阅挂齐之后再拉 agent：`agent:history` 是「这次会话接回来没有」，发早了会被错过。
  for (const id of displayedIds(w())) {
    const page = pageOf(id);
    if (page?.kind === 'agent') void ensureAgent(page, { quiet: true });
  }

  await events.dirChunk((payload) => {
    if (applyColumnChunk(payload.requestId, payload.entries)) return;
    const pageId = pageForRequest(payload.requestId);
    if (!pageId) return;
    if (String(viewOf(pageId).pendingReq) !== payload.requestId) return;
    applyDirChunk(pageId, payload.entries);
  });
  await events.dirEnd((payload) => {
    if (applyColumnEnd(payload.requestId, payload.error)) return;
    const pageId = pageForRequest(payload.requestId);
    if (!pageId) return;
    // 过期批次的收尾也要清掉映射，否则它一直留在表里。
    const stale = String(viewOf(pageId).pendingReq) !== payload.requestId;
    forgetRequest(payload.requestId);
    if (stale) return;
    applyDirEnd(pageId, payload.total, payload.error);
  });
  await events.searchChunk((payload) => {
    const pageId = pageForRequest(payload.requestId);
    if (!pageId) return;
    applySearchChunk(pageId, payload.requestId, payload.entries);
  });
  await events.searchEnd((payload) => {
    const pageId = pageForRequest(payload.requestId);
    if (!pageId) return;
    applySearchEnd(pageId, payload.requestId, payload.skipped, payload.skippedCount, payload.error);
    forgetRequest(payload.requestId);
  });
  await events.fsChanged(onFsChanged);
  // 面板自己关掉了（Esc）：只在关的还是当前这扇窗时才清前端记录，晚到的旧 pid 不动新窗。
  await events.previewClosed((pid) => {
    if (!clearsPreview(pid, previewPid)) return;
    previewPath = null;
    previewPid = null;
  });
  await events.opProgress(onOpProgress);
  await events.opConflict(onOpConflict);
  await events.opDone(onOpDone);
  await events.editAction(onEditMenu);
  await events.appAction(onAppMenu);
  await events.clipboardChanged(onClipboardChanged);
  // 自动清理删掉了东西：废纸篓页重列一次（别的页面看着的是别的目录，不受影响）。
  await events.trashChanged(() => refreshTrash()).catch(() => {});
  await events.dragEnd(endHandOff);
  await events.measureProgress(onMeasureProgress);
  await events.measureEnd(onMeasureEnd);
  await events.updateProgress(onUpdateProgress);
  await events.updateEnd(onUpdateEnd);
  // Rust 侧只在真的挡住了关窗时才发这一条：窗口不会动，得告诉用户为什么。
  await events.closeBlocked(() => toast(t('还有文件操作在进行，等它完成或取消后再退出')));
  // 关窗 / ⌘Q 都被 Rust 拦成这一条：补存完再放行，不弹确认框。
  let leaving = false;
  await events.exitRequested(async () => {
    if (leaving) return;
    leaving = true;
    if (shellDirty()) {
      let discard = true;
      try {
        discard = window.confirm(t('Shell 页有未保存的改动，退出会丢掉它们。仍要退出吗？'));
      } catch {
        // WebView 不支持同步确认时不要把人锁在“退不出去”的状态。
        discard = true;
      }
      if (!discard) {
        leaving = false;
        return;
      }
    }
    const failed = await flushBeforeQuit();
    await flushHosts();
    leaving = false;
    if (failed.length) {
      // 退回编辑页，让冲突条留在眼前：退出不能替用户把没写成的正文丢掉。
      const name = baseName(failed[0].path);
      toast(
        failed[0].conflict
          ? t('{name}在磁盘上已改动，没能存回去，修好再退出', { name })
          : t('{name}存盘失败，修好再退出', { name }),
      );
      return;
    }
    await ipc.quitApp();
  });
  await events.openPaths(() => {
    void openFromOutside();
  }).catch(() => {});

  renderAll();
  scheduleSave();
  // 更新后的第一次启动：把更新日志开到眼前。正文是这一版的 Release 说明，
  // 启动时手头还没有就先查一次（查不到就落那一页自己的空态，不影响别的页面）。
  if (justUpdated) {
    openDocPage('changelog');
    if (!releaseNotes().length) handleUpdateAction('check');
  }
  // 更新：先把上次下好的包摆出来；开关开着且过了一天，再静默查一次。
  void startUpdateFlow();
  // 冷启动时 Finder 送来的那一批，在前端起来之前就排上了：启动收尾再取一次。
  void openFromOutside();
  log.info('ui.boot', '启动完成', [
    ['pages', String(store.workspaces.reduce((n, w) => n + w.pages.length, 0))],
    ['groups', String(store.workspaces.reduce((n, w) => n + w.groups.length, 0))],
    ['ms', String(Math.round(performance.now() - started))],
  ]);
}

void boot().catch((error) => {
  console.error(error);
  log.error('ui.boot.fail', '启动失败', [['msg', log.redact(String(error))]]);
  toast(t('启动失败：{error}', { error: String(error) }));
});
