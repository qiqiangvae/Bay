import { ipc } from './ipc';
import type { ExternalApp, ExternalAppKind, ExternalAppList } from './types';

/**
 * 外部应用（终端 / 编辑器）的探测缓存。
 * 这里只认 bundle id 与清单，不读全局状态：调用方把设置里存的选择传进来。
 * 启动时探测一次，换应用时再拉一次；设置页与工具栏共用。
 */
let installed: ExternalAppList = { terminals: [], editors: [] };

export function externalApps(kind: ExternalAppKind): ExternalApp[] {
  return kind === 'terminal' ? installed.terminals : installed.editors;
}

/** 选中的应用已不在清单里（卸载、换机）就退到第一个可用项；编辑器可能一个都没有。 */
export function resolveApp(chosen: string, list: ExternalApp[]): ExternalApp | null {
  return list.find((app) => app.id === chosen) ?? list[0] ?? null;
}

export function activeApp(kind: ExternalAppKind, chosen: string): ExternalApp | null {
  return resolveApp(chosen, externalApps(kind));
}

/** 拉一次清单：把设置里存的 bundle id 一起传给后端，自定义应用才解析得到名字。 */
export async function loadExternalApps(chosenTerminal: string, chosenEditor: string): Promise<void> {
  try {
    installed = await ipc.externalApps(chosenTerminal, chosenEditor);
  } catch (error) {
    console.error('探测外部应用失败', error);
  }
}
