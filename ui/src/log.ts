//! 前端诊断日志：只写本机、失败静默。
//!
//! 口径见 `.scratch/diagnostics-log/spec.md`：路径、正文、剪贴板内容、token 一律不传，
//! 只传事件名、类型、错误码与计数。Rust 侧 `app_log` 命令只负责转写。

import { ipc } from './ipc';

let home = '';

/** boot 拿到家目录后调一次：之后 `redact` 能把路径里的用户名缩成 `~`。 */
export function setHome(value: string): void {
  home = value;
}

/** 错误文本进日志前的处理：压成一行、家目录缩成 `~`、超过 160 字截断。 */
export function redact(text: string): string {
  const flat = text.replace(/\s+/g, ' ');
  const shown = home.length > 1 ? flat.split(home).join('~') : flat;
  return shown.length > 160 ? `${shown.slice(0, 160)}…` : shown;
}

export function info(tag: string, msg: string, fields: [string, string][] = []): void {
  write('inf', tag, msg, fields);
}

export function warn(tag: string, msg: string, fields: [string, string][] = []): void {
  write('wrn', tag, msg, fields);
}

export function error(tag: string, msg: string, fields: [string, string][] = []): void {
  write('err', tag, msg, fields);
}

function write(level: 'inf' | 'wrn' | 'err', tag: string, msg: string, fields: [string, string][]): void {
  // 日志本身失败不能再记日志，也不再打扰用户。
  void ipc.appLog(level, tag, msg, fields).catch(() => {});
}
