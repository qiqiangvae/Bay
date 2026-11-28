import { esc } from './format';
import type { ConflictDecision } from './types';

let toastTimer: number | undefined;

export function toast(message: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('on');
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('on'), 2000);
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
