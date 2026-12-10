import { esc } from './format';
import { t } from './i18n';
import type { ConflictDecision, ShellDiffRow } from './types';

let toastTimer: number | undefined;
/** toast 上那个按钮的动作（只有文件操作完成后的「撤销」会用到）。 */
let toastAction: (() => void) | null = null;

export type ToastAction = { label: string; run: () => void };

function hideToast(): void {
  const el = document.getElementById('toast');
  el?.classList.remove('on');
  toastAction = null;
}

export function toast(message: string, action?: ToastAction): void {
  const el = document.getElementById('toast');
  const text = el?.querySelector<HTMLElement>('.toast-text');
  const button = el?.querySelector<HTMLButtonElement>('.toast-act');
  if (!el || !text || !button) return;
  text.textContent = message;
  toastAction = action?.run ?? null;
  button.hidden = !action;
  if (action) button.textContent = action.label;
  el.classList.add('on');
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => {
      el.classList.remove('on');
      toastAction = null;
    },
    action ? 3600 : 2000,
  );
}

/** 按钮只装一次：文案与动作每次由 toast() 换，监听不跟着 DOM 重建跑。 */
export function wireToast(): void {
  const button = document.querySelector<HTMLButtonElement>('#toast .toast-act');
  if (!button || button.dataset.wired) return;
  button.dataset.wired = '1';
  button.addEventListener('click', () => {
    const run = toastAction;
    hideToast();
    run?.();
  });
}

export function showResetConfirm(show: boolean): void {
  document.getElementById('reset')?.classList.toggle('on', show);
}

export function resetConfirmVisible(): boolean {
  return document.getElementById('reset')?.classList.contains('on') ?? false;
}

export type HostsApplyAnswer = { ok: boolean; flush: boolean };

/** Hosts 分组保存前的确认卡：写几个分组、几条记录、块外保留几行，再问要不要刷 DNS。 */
export function askHostsApply(info: {
  groups: number;
  entries: number;
  lines: number;
  group?: string;
}): Promise<HostsApplyAnswer> {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirm');
    const card = document.getElementById('confirm-card');
    if (!overlay || !card) {
      resolve({ ok: false, flush: false });
      return;
    }
    const summary =
      info.groups > 0
        ? t('{head} · {count}，{tail}', {
            head: t('将写入 {n} 个启用分组', { n: info.groups }),
            count: t('{n} 条记录', { n: info.entries }),
            tail: t('保留管理块以外的 {n} 行。', { n: info.lines }),
          })
        : t('没有启用的分组；应用后会清空 Bay 管理块，块外内容保持不变。');
    const title = info.group
      ? t('保存分组「{name}」？', { name: info.group })
      : t('应用到 /etc/hosts？');
    card.innerHTML = `<h2>${esc(title)}</h2>
      <p class="fine">${esc(summary)}</p>
      ${info.group ? `<p class="fine">${t('会重拼整段 Bay 管理块，所有启用分组按当前文本一起写入。')}</p>` : ''}
      <label class="checkline"><input type="checkbox" data-hflush checked> ${t('应用后刷新 DNS')}</label>
      <p class="fine">${t('继续后 macOS 会要求管理员授权。Bay 只替换自己的管理块，块外内容不动，也不会读取你的密码。')}</p>
      <div class="card-actions">
        <button class="pbtn" data-hosts-no>${t('取消')}</button>
        <button class="pbtn primary" data-hosts-yes>${t('继续')}</button>
      </div>`;
    overlay.classList.add('on');

    const done = (answer: HostsApplyAnswer): void => {
      overlay.classList.remove('on');
      overlay.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
      window.setTimeout(() => {
        if (!overlay.classList.contains('on')) card.innerHTML = '';
      }, 120);
      resolve(answer);
    };
    const onClick = (event: MouseEvent): void => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-hosts-yes]')) {
        const flush = card.querySelector<HTMLInputElement>('[data-hflush]')?.checked ?? true;
        done({ ok: true, flush });
      } else if (target.closest('[data-hosts-no]') || target === overlay) {
        done({ ok: false, flush: false });
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      done({ ok: false, flush: false });
    };
    overlay.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    card.querySelector<HTMLElement>('[data-hosts-no]')?.focus();
  });
}

export type ConflictAnswer = { decision: ConflictDecision; applyToAll: boolean };

/** Shell 保存 / 恢复前的确认卡：标题、说明、行级 diff，再问继续还是取消。 */
export function askShellConfirm(info: {
  title: string;
  summary: string;
  diff: ShellDiffRow[];
  confirmLabel: string;
  danger?: boolean;
  extra?: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirm');
    const card = document.getElementById('confirm-card');
    if (!overlay || !card) {
      resolve(false);
      return;
    }
    const rows = info.diff
      .slice(0, 200)
      .map((row) => {
        const mark = row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ' ';
        return `<div class="sdl ${row.kind}">${mark} ${esc(row.text)}</div>`;
      })
      .join('');
    card.innerHTML = `<h2>${esc(info.title)}</h2>
      <p class="fine">${esc(info.summary)}</p>
      ${rows ? `<div class="shell-diff">${rows}</div>` : ''}
      ${info.extra ? `<p class="fine">${esc(info.extra)}</p>` : ''}
      <div class="card-actions">
        <button class="pbtn" data-shell-no>${t('取消')}</button>
        <button class="pbtn ${info.danger ? 'danger' : 'primary'}" data-shell-yes>${esc(info.confirmLabel)}</button>
      </div>`;
    overlay.classList.add('on');

    const done = (answer: boolean): void => {
      overlay.classList.remove('on');
      overlay.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
      window.setTimeout(() => {
        if (!overlay.classList.contains('on')) card.innerHTML = '';
      }, 120);
      resolve(answer);
    };
    const onClick = (event: MouseEvent): void => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-shell-yes]')) done(true);
      else if (target.closest('[data-shell-no]') || target === overlay) done(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      done(false);
    };
    overlay.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    card.querySelector<HTMLElement>('[data-shell-no]')?.focus();
  });
}

/** 删 Hosts 分组：只删工具箱里的这段定义，系统管理块等下次应用才变。 */
export function askHostsDeleteGroup(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirm');
    const card = document.getElementById('confirm-card');
    if (!overlay || !card) {
      resolve(false);
      return;
    }
    card.innerHTML = `<h2>${t('删除分组「{name}」？', { name: esc(name) })}</h2>
      <p class="fine">${t('分组里的内容会一起删掉，不能撤销；系统 /etc/hosts 里的管理块要等下次应用才会更新。')}</p>
      <div class="card-actions">
        <button class="pbtn" data-hgroup-no>${t('取消')}</button>
        <button class="pbtn danger" data-hgroup-yes>${t('删除')}</button>
      </div>`;
    overlay.classList.add('on');

    const done = (answer: boolean): void => {
      overlay.classList.remove('on');
      overlay.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
      window.setTimeout(() => {
        if (!overlay.classList.contains('on')) card.innerHTML = '';
      }, 120);
      resolve(answer);
    };
    const onClick = (event: MouseEvent): void => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-hgroup-yes]')) done(true);
      else if (target.closest('[data-hgroup-no]') || target === overlay) done(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      done(false);
    };
    overlay.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    card.querySelector<HTMLElement>('[data-hgroup-no]')?.focus();
  });
}

/** 冲突弹窗：跳过 / 保留两者 / 替换，可选「应用于全部」。 */
export function askConflict(info: { sourceName: string; destDir: string; isDir: boolean }): Promise<ConflictAnswer> {
  return new Promise((resolve) => {
    const overlay = document.getElementById('conflict');
    if (!overlay) {
      resolve({ decision: 'skip', applyToAll: false });
      return;
    }
    const where = `<code>${esc(info.destDir)}</code>`;
    overlay.innerHTML = `<div class="card">
        <h2>${t('目标位置已有同名项目')}</h2>
        <div class="conflict-name">${esc(info.sourceName)}</div>
        <div class="conflict-row">${info.isDir ? t('文件夹已存在于 {path}', { path: where }) : t('项目已存在于 {path}', { path: where })}</div>
        <div class="card-actions">
          <label class="checkline"><input type="checkbox" data-all> ${t('应用于全部')}</label>
          <button class="pbtn" data-decide="skip">${t('跳过')}</button>
          <button class="pbtn primary" data-decide="rename">${t('保留两者')}</button>
          <button class="pbtn danger" data-decide="replace">${t('替换')}</button>
        </div>
      </div>`;
    overlay.classList.add('on');

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const button = target.closest<HTMLElement>('[data-decide]');
      if (!button) return;
      const decision = (button.dataset.decide ?? 'skip') as ConflictDecision;
      const applyToAll = overlay.querySelector<HTMLInputElement>('[data-all]')?.checked ?? false;
      cleanup();
      resolve({ decision, applyToAll });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cleanup();
        resolve({ decision: 'skip', applyToAll: false });
      }
    };
    const cleanup = () => {
      overlay.classList.remove('on');
      overlay.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
      // 卡片收 110ms 再拆 DOM，出场才有收势；这期间又弹了下一个冲突就留给它，别把新卡片清掉。
      window.setTimeout(() => {
        if (!overlay.classList.contains('on')) overlay.innerHTML = '';
      }, 120);
    };
    overlay.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
  });
}
