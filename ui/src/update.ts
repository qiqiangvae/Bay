import { toast } from './dialogs';
import { esc, pretty } from './format';
import { t } from './i18n';
import { ipc } from './ipc';
import * as log from './log';
import { hooks, scheduleSave, store } from './state';
import { dropTask, patchTask, upsertTask } from './tasks';
import type { FsError, UpdateEnd, UpdateProgress } from './types';

/**
 * 「检查更新」的一整套状态：查 GitHub Release → 下 dmg → 安装。
 *
 * 一条 release 就是版本真相（Homebrew cask 也指它），所以这里不维护第二个版本文件。
 * 说明正文（`body`）也是 markdown，更新日志面板就渲染它——所以那一页不发新包也能是最新的。
 * 检查的入口只有三个：启动时静默一次（开关开着、一天一次）、菜单 / 设置里点按钮、
 * 打开更新日志且手头没有说明。不做定时轮询——未登录的 GitHub API 是每小时 60 次/IP。
 */

type Release = {
  version: string;
  /** 资产文件名，落盘时用它 */
  name: string;
  url: string;
  sha256: string;
  size: number;
};

type Phase = 'idle' | 'downloading' | 'downloaded' | 'dlfailed' | 'installing' | 'installed';

type State =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'latest' }
  | { kind: 'checkfailed'; message: string }
  | {
      kind: 'available';
      release: Release;
      phase: Phase;
      received: number;
      path: string;
      message: string;
    };

export const RELEASES_PAGE = 'https://github.com/qiqiangvae/Bay/releases/latest';
/** 版本列表页：「更早的版本」要的是整页，不是最新那一版的落地页。 */
export const RELEASES_LIST = 'https://github.com/qiqiangvae/Bay/releases';
/** 一次拿 5 版：更新日志铺开最近几版，而「要不要更新」只看第一条，仍是 1 次请求。 */
const API = 'https://api.github.com/repos/qiqiangvae/Bay/releases?per_page=5';
/** 应用内更新日志保留几版，更早的去 GitHub Releases。 */
export const NOTES_KEEP = 5;
const BREW_COMMAND = 'brew update && brew upgrade --cask bay';
/** 启动那次静默检查的最小间隔：一天一次，够发现新版本，也不会把 GitHub 的匿名配额打满。 */
const CHECK_INTERVAL = 24 * 60 * 60 * 1000;

/** 一版更新日志：版本号、日期与 GitHub 上那段 markdown。 */
export type ReleaseNote = { version: string; body: string; date: string };

/** 最近一次查到的几版说明：更新日志面板读它，与「装不装」无关。 */
let lastNotes: ReleaseNote[] = [];

let state: State = { kind: 'idle' };
/** 当前安装的版本，由 app_info 喂进来。 */
let installed = '';
/** 一次下载/安装的 id：进度与收尾都靠它认领。 */
let requestId = '';
/** 这一轮下载是不是后台（启动静默检查）拉起来的：是才在下完时弹那条「已下好」。 */
let background = false;

/** 有没有下好待安装的包：侧栏与设置页那两枚小点读它。 */
export function hasReadyUpdate(): boolean {
  return store.updateReady !== null;
}

export function setInstalledVersion(version: string): void {
  installed = version;
}

export function installedVersion(): string {
  return installed;
}

/** 更新日志面板的正文来源：最近一次查到的几版说明（新的在前）；没查过／没查成就是空数组。 */
export function releaseNotes(): ReleaseNote[] {
  return lastNotes;
}

/**
 * 启动时要不要自动开更新日志：上次记下的版本与当前版本不同才算更新。
 * 没有记录（首次安装 / 刚重置过设置）不算——那种情况下没有「上一版」可比。
 */
export function isFreshUpdate(last: string, current: string): boolean {
  return !!last && !!current && last !== current;
}

const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;
const errorText = (err: unknown): string =>
  typeof err === 'object' && err && 'message' in err
    ? String((err as FsError).message)
    : String(err);

export function compareVersions(a: string, b: string): number {
  const parts = (value: string) =>
    value
      .replace(/^v/i, '')
      .split('.')
      .map((piece) => Number.parseInt(piece, 10) || 0);
  const left = parts(a);
  const right = parts(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/* ------------------------------ 动作 ------------------------------ */

async function check(opts: { silent?: boolean } = {}): Promise<void> {
  if (state.kind === 'checking') return;
  // 正在下 / 正在装时再点一次检查：不打断手上这一轮，否则下载变孤儿、按钮也没了反馈。
  if (state.kind === 'available' && (state.phase === 'downloading' || state.phase === 'installing')) return;
  state = { kind: 'checking' };
  paint();
  // 请求发出前就记下时间：失败也照样退避一天，GitHub 不可达时不会每次启动都打一遍。
  store.updateCheckedAt = Date.now();
  scheduleSave();
  try {
    const response = await fetch(API, { headers: { Accept: 'application/vnd.github+json' } });
    if (!response.ok) {
      throw new Error(
        response.status === 403
          ? t('触发了 GitHub 的限流（未登录每小时 60 次），过一会儿再试')
          : t('GitHub 返回 {status}', { status: response.status }),
      );
    }
    type Asset = { name?: string; browser_download_url?: string; size?: number; digest?: string };
    type Json = {
      tag_name?: string;
      body?: string;
      published_at?: string;
      draft?: boolean;
      prerelease?: boolean;
      assets?: Asset[];
    };
    const raw = (await response.json()) as Json | Json[];
    // 列表接口按发布时间倒序；草稿与预发布不进更新日志，也不能拿来当「最新版」。
    const releases = (Array.isArray(raw) ? raw : [raw]).filter((item) => !item.draft && !item.prerelease);
    // 说明正文先记下：装不装、是不是最新，更新日志那一页都要能看。
    lastNotes = releases.slice(0, NOTES_KEEP).map((item) => ({
      version: String(item.tag_name ?? '').replace(/^v/i, ''),
      body: String(item.body ?? ''),
      date: String(item.published_at ?? '').slice(0, 10),
    }));
    hooks.docChanged('changelog');
    const data = releases[0];
    const version = String(data?.tag_name ?? '').replace(/^v/i, '');
    const asset = (data?.assets ?? []).find((item) => String(item.name ?? '').endsWith('.dmg'));
    if (!version || !asset?.name || !asset.browser_download_url) {
      throw new Error(t('这个 Release 里没有可用的 dmg'));
    }
    const newer = compareVersions(version, installed || '0.0.0') > 0;
    log.info('update.check', '查完了', [
      ['installed', installed],
      ['latest', version],
      ['has_update', newer ? 'true' : 'false'],
      ['silent', opts.silent ? 'true' : 'false'],
    ]);
    if (!newer) {
      state = { kind: 'latest' };
      // 已经是最新了，之前下好的那一版（比如装失败留下的）就没有意义了。
      if (store.updateReady) {
        store.updateReady = null;
        scheduleSave();
        paintHints();
      }
      paint();
      return;
    }
    const sha256 = String(asset.digest ?? '').replace(/^sha256:/, '');
    if (!sha256) throw new Error(t('Release 资产没给 sha256，不敢下'));
    state = {
      kind: 'available',
      release: {
        version,
        name: asset.name,
        url: asset.browser_download_url,
        sha256,
        size: asset.size ?? 0,
      },
      phase: 'idle',
      received: 0,
      path: '',
      message: '',
    };
    paint();
    // 静默下载开着：查到了就接着下，用户只需要最后点一次「安装」。
    if (store.updateAutoDownload) void download(!!opts.silent);
  } catch (err) {
    log.warn('update.check', '检查失败', [
      ['msg', log.redact(errorText(err))],
      ['silent', opts.silent ? 'true' : 'false'],
    ]);
    state = { kind: 'checkfailed', message: errorText(err) };
    paint();
  }
}

async function download(silent = false): Promise<void> {
  if (state.kind !== 'available' || !state.release) return;
  if (state.phase === 'downloading' || state.phase === 'installing') return;
  const release = state.release;
  background = silent;
  requestId = `update_${Date.now()}`;
  state = { ...state, phase: 'downloading', received: 0, message: '' };
  upsertTask({
    id: `update:${requestId}`,
    source: 'update',
    icon: 'down',
    title: t('下载更新 v{version}', { version: release.version }),
    sub: t('{got} / {total}', { got: mb(0), total: mb(release.size) }),
    done: 0,
    total: release.size,
    unit: 'bytes',
    startedAt: Date.now(),
  });
  paint();
  try {
    await ipc.updateDownload({
      url: release.url,
      name: release.name,
      sha256: release.sha256,
      total: release.size,
      requestId,
    });
  } catch (err) {
    state = { ...state, phase: 'dlfailed', message: errorText(err) };
    dropTask(`update:${requestId}`);
    paint();
  }
}

function cancel(): void {
  if (requestId) void ipc.cancelListing(requestId).catch(() => {});
}

function install(): void {
  if (state.kind !== 'available' || state.phase !== 'downloaded' || !state.path) return;
  const { path, release } = state;
  const id = requestId;
  state = { ...state, phase: 'installing', message: '' };
  paint();
  void ipc.updateInstall(path, id).catch((err) => {
    state = {
      kind: 'available',
      release,
      phase: 'dlfailed',
      received: 0,
      path,
      message: t('安装失败：{err}', { err: errorText(err) }),
    };
    paint();
  });
}

/** 复制走 main.ts 里那套 execCommand（WKWebView 上比 Clipboard API 稳）。 */
const copyButton = (): string =>
  `<button class="linkbtn" data-copytext="${esc(BREW_COMMAND)}">${t('复制命令')}</button>`;

/* ------------------------------ 事件 ------------------------------ */

export function onUpdateProgress(payload: UpdateProgress): void {
  if (payload.requestId !== requestId) return;
  if (state.kind !== 'available' || state.phase !== 'downloading') return;
  state = { ...state, received: payload.received };
  patchTask(`update:${payload.requestId}`, {
    done: payload.received,
    sub: t('{got} / {total}', { got: mb(payload.received), total: mb(state.release.size) }),
  });
  paint();
}

export function onUpdateEnd(payload: UpdateEnd): void {
  if (payload.requestId !== requestId) return;
  dropTask(`update:${payload.requestId}`);
  if (state.kind !== 'available') return;

  if (payload.kind === 'download') {
    if (!payload.error) {
      const path = payload.path ?? '';
      state = { ...state, phase: 'downloaded', received: state.release.size, path };
      const release = state.release;
      // 待安装包落盘：退出再进来直接从「已下好」接着来，不用重查重下。
      store.updateReady = {
        version: release.version,
        name: release.name,
        url: release.url,
        sha256: release.sha256,
        size: release.size,
        path,
      };
      scheduleSave();
      paintHints();
      paint();
      // 后台下载：一条带「安装」的提示就够，不弹窗、不挡操作。
      if (background) {
        background = false;
        toast(t('v{version} 已下好', { version: release.version }), { label: t('安装'), run: install });
      }
      return;
    }
    background = false;
    // 用户自己按的取消：回到可下载，不报红。
    if (payload.error.code === 'cancelled') {
      state = { ...state, phase: 'idle', received: 0 };
      paint();
      return;
    }
    state = { ...state, phase: 'dlfailed', message: payload.error.message };
    paint();
    return;
  }

  if (payload.error) {
    state = { ...state, phase: 'dlfailed', message: payload.error.message };
    paint();
    toast(t('安装失败：{err}', { err: payload.error.message }));
    return;
  }
  // 装成功了：待安装记录清掉，重启后不会还摆着一个已经装过的包。
  if (store.updateReady) {
    store.updateReady = null;
    scheduleSave();
    paintHints();
  }
  state = { ...state, phase: 'installed' };
  paint();
}

/* ------------------------------ 渲染 ------------------------------ */

const action = (act: string, label: string, primary = false): string =>
  `<button class="linkbtn${primary ? ' primary' : ''}" data-updateact="${act}">${label}</button>`;

/** 「更新说明」在应用里开更新日志面板，不再跳浏览器。 */
const notesButton = (): string => `<button class="linkbtn" data-updateact="notes">${t('更新说明 ›')}</button>`;

function availableRow(release: Release, phase: Phase, received: number, path: string, message: string): string {
  const percent = release.size ? Math.min(100, Math.round((received / release.size) * 100)) : 0;
  const head = `<b>${t('v{version} 可用', { version: esc(release.version) })}</b>`;
  let body = '';
  let acts = '';

  if (phase === 'downloading') {
    body =
      `<span class="desc">${t('正在下载 · {got} / {total}（{percent}%）', { got: mb(received), total: mb(release.size), percent })}</span>` +
      `<span class="dlbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%"></i></span>`;
    acts = action('cancel', t('取消'));
  } else if (phase === 'downloaded') {
    body =
      `<span class="desc">${t('已下到 <code>{path}</code>，点「安装」替换「应用程序」里的 Bay 并重启；设置保留。', { path: esc(pretty(path, store.home)) })}</span>`;
    acts =
      action('install', t('安装'), true) +
      action('reveal', t('在 Finder 中显示')) +
      action('download', t('重新下载'));
  } else if (phase === 'dlfailed') {
    body = `<span class="desc">${t('{msg}。可以重试，或者复制命令走 Homebrew。', { msg: esc(message || t('下载失败')) })}</span>`;
    acts = action('download', t('重试'), true) + copyButton() + notesButton();
  } else if (phase === 'installing') {
    body = `<span class="desc">${t('正在安装：挂载 dmg，替换「应用程序」里的 Bay.app。装完会自动重启，别关窗口。')}</span>`;
  } else if (phase === 'installed') {
    body = `<span class="desc">${t('装好了，正在重启 Bay…')}</span>`;
  } else {
    body =
      `<span class="desc">${t('Homebrew 装的：<code>{cmd}</code>；也可以直接下 dmg，装完把 Bay 拖进「应用程序」覆盖，设置保留。', { cmd: esc(BREW_COMMAND) })}</span>`;
    acts = action('download', t('下载 dmg'), true) + copyButton() + notesButton();
  }

  return `<div class="setrow col" data-update-row>${head}${body}<span class="rowacts">${acts}</span></div>`;
}


/** 状态行：空串＝什么都不显示（版本行下面不留空行）。 */
export function updateRowHTML(): string {
  if (state.kind === 'idle') return '';
  if (state.kind === 'checking') {
    return `<div class="setrow" data-update-row><span class="lbl"><span class="desc">${t('正在向 GitHub 查询最新版本…')}</span></span><span class="val">${t('检查中…')}</span></div>`;
  }
  if (state.kind === 'latest') {
    return `<div class="setrow" data-update-row><span class="lbl"><span class="desc">${t('已经是最新版本，没有要装的东西。')}</span></span><span class="val"><i class="dot" style="background:var(--ok)"></i>${t('已是最新')}</span></div>`;
  }
  if (state.kind === 'checkfailed') {
    return (
      `<div class="setrow" data-update-row><span class="lbl"><b>${t('没查成')}</b><span class="desc">${t('{msg}。也可以直接去 <code>github.com/qiqiangvae/Bay/releases</code> 看。', { msg: esc(state.message) })}</span></span>` +
      `<span class="rowacts">${action('check', t('重试'))}${action('notes', t('更新说明 ›'))}</span></div>`
    );
  }
  return availableRow(state.release, state.phase, state.received, state.path, state.message);
}

/** 只换版本行下面那一块：整页重绘会把别的模块的滚动与光标弄丢。 */
export function paintUpdateStatus(): void {
  // 文档页（帮助 / 更新日志）也是 .setbody：从菜单打开更新日志时这里在查更新，
  // 那一块不该把设置页的「更新状态」行长进来。
  const body = document.querySelector<HTMLElement>('.setbody:not(.docbody)');
  if (!body) return;
  const current = body.querySelector<HTMLElement>('[data-update-row]');
  const html = updateRowHTML();
  if (!html) {
    current?.remove();
    return;
  }
  if (current) {
    current.outerHTML = html;
    return;
  }
  body.querySelector<HTMLElement>('[data-update-anchor]')?.insertAdjacentHTML('afterend', html);
}

const paint = (): void => paintUpdateStatus();

/** 「有包待安装」的两枚小点：侧栏设置齿轮 + 设置索引「数据与关于」；翻到这一屏时不靠重绘。 */
function paintHints(): void {
  const on = hasReadyUpdate();
  for (const el of document.querySelectorAll<HTMLElement>('[data-update-ready-dot]')) el.hidden = !on;
  const gear = document.querySelector<HTMLElement>('[data-act="settings"]');
  if (!gear) return;
  const label = on ? `${t('设置 ⌘,')} · ${t('有更新可安装')}` : t('设置 ⌘,');
  gear.dataset.tip = label;
  gear.setAttribute('aria-label', label);
}

/* ------------------------------ 入口 ------------------------------ */

/**
 * 启动收尾调一次：先把上次下好的包摆出来，再按开关与限频决定要不要静默查一次。
 * 恢复放在前面，是为了「上次下好没装就退出」时不用等那一次网络请求。
 */
export async function startUpdateFlow(): Promise<void> {
  await restoreReady();
  if (!store.updateAutoDownload || !installed || state.kind !== 'idle') return;
  if (Date.now() - store.updateCheckedAt < CHECK_INTERVAL) return;
  void check({ silent: true });
}

/**
 * 待安装包还在不在：版本比当前新、dmg 也还在，才算。已经不新（装完了但没来得及清）
 * 或者 dmg 被删了，就当场清掉——不留一个点不掉的「安装」。
 */
async function restoreReady(): Promise<void> {
  const ready = store.updateReady;
  if (!ready) return;
  const newer = compareVersions(ready.version, installed || '0.0.0') > 0;
  const exists = newer && (await ipc.pathExists(ready.path).catch(() => false));
  if (!exists) {
    store.updateReady = null;
    scheduleSave();
    paintHints();
    return;
  }
  // 这一轮已经在查了（更新后首次启动会先开更新日志）：那一轮查到同一个版本会自己接上。
  if (state.kind !== 'idle') return;
  state = {
    kind: 'available',
    release: {
      version: ready.version,
      name: ready.name,
      url: ready.url,
      sha256: ready.sha256,
      size: ready.size,
    },
    phase: 'downloaded',
    received: ready.size,
    path: ready.path,
    message: '',
  };
  paintHints();
  paint();
}

/** 设置里把「静默下载更新」打开：已经查到却没下的立刻补下，什么都没查过就立刻查一次。 */
export function resumeAutoDownload(): void {
  if (state.kind === 'available') {
    if (state.phase === 'idle') void download(true);
    return;
  }
  if (state.kind === 'idle' || state.kind === 'latest' || state.kind === 'checkfailed') void check({ silent: true });
}

/** 设置页里带 `data-updateact` 的按钮都走这里。 */
export function handleUpdateAction(act: string): void {
  switch (act) {
    case 'check':
      void check();
      break;
    case 'download':
      void download();
      break;
    case 'cancel':
      cancel();
      break;
    case 'install':
      install();
      break;
    case 'reveal':
      if (state.kind === 'available' && state.path) void ipc.reveal(state.path).catch(() => {});
      break;
    default:
      break;
  }
}
