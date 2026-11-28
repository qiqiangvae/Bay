import { esc } from './format';
import type { ConflictDecision } from './types';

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

export function showHelp(show: boolean): void {
  document.getElementById('help')?.classList.toggle('on', show);
}

export function helpVisible(): boolean {
  return document.getElementById('help')?.classList.contains('on') ?? false;
}

export function showResetConfirm(show: boolean): void {
  document.getElementById('reset')?.classList.toggle('on', show);
}

export function resetConfirmVisible(): boolean {
  return document.getElementById('reset')?.classList.contains('on') ?? false;
}

export type ConflictAnswer = { decision: ConflictDecision; applyToAll: boolean };

/** 冲突弹窗：跳过 / 保留两者 / 替换，可选「应用于全部」。 */
export function askConflict(info: { sourceName: string; destDir: string; isDir: boolean }): Promise<ConflictAnswer> {
  return new Promise((resolve) => {
    const overlay = document.getElementById('conflict');
    if (!overlay) {
      resolve({ decision: 'skip', applyToAll: false });
      return;
    }
    overlay.innerHTML = `<div class="card">
        <h2>目标位置已有同名项目</h2>
        <div class="conflict-name">${esc(info.sourceName)}</div>
        <div class="conflict-row">${info.isDir ? '文件夹' : '项目'}已存在于 <code>${esc(info.destDir)}</code></div>
        <div class="card-actions">
          <label class="checkline"><input type="checkbox" data-all> 应用于全部</label>
          <button class="pbtn" data-decide="skip">跳过</button>
          <button class="pbtn primary" data-decide="rename">保留两者</button>
          <button class="pbtn danger" data-decide="replace">替换</button>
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
      overlay.innerHTML = '';
      overlay.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
    };
    overlay.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
  });
}
