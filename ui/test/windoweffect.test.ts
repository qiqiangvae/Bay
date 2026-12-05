import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 窗口材质只给玻璃主题：其它主题清空材质，别让系统渲染一层被不透明内容盖住的模糊。
 * 这里盯住「谁来调、调哪个」——具体材质由 Tauri 映射，不在这里重复断言。
 */
const { setEffects, clearEffects, calls } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    setEffects: vi.fn(async (config: unknown) => {
      calls.push(`set:${JSON.stringify(config)}`);
    }),
    clearEffects: vi.fn(async () => {
      calls.push('clear');
    }),
  };
});

vi.mock('@tauri-apps/api/window', async () => {
  const actual = await vi.importActual<typeof import('@tauri-apps/api/window')>('@tauri-apps/api/window');
  return {
    ...actual,
    getCurrentWindow: () => ({ setEffects, clearEffects }),
  };
});
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({}) }));

beforeEach(() => {
  calls.length = 0;
  setEffects.mockClear();
  clearEffects.mockClear();
});

describe('setWindowEffect', () => {
  it('玻璃档位下发液态玻璃 + 侧栏回退材质', async () => {
    const { ipc } = await import('../src/ipc');
    await ipc.setWindowEffect('regular');
    expect(clearEffects).not.toHaveBeenCalled();
    expect(setEffects).toHaveBeenCalledTimes(1);
    expect(calls[0]).toContain('liquidGlassRegular');
    expect(calls[0]).toContain('sidebar');
    // 圆角对上玻璃主题 .win 的 16px；interactive 让材质对交互有反应（macOS 27+）。
    expect(calls[0]).toContain('"radius":16');
    expect(calls[0]).toContain('"interactive":true');
  });

  it('非玻璃主题清空材质', async () => {
    const { ipc } = await import('../src/ipc');
    await ipc.setWindowEffect(null);
    expect(setEffects).not.toHaveBeenCalled();
    expect(clearEffects).toHaveBeenCalledTimes(1);
  });
});
