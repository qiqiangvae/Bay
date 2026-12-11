import { beforeEach, describe, expect, it, vi } from 'vitest';

const { bundleIcons } = vi.hoisted(() => ({ bundleIcons: vi.fn() }));
vi.mock('../src/ipc', () => ({ ipc: { bundleIcons: (...args: unknown[]) => bundleIcons(...args) } }));

type AppIcons = typeof import('../src/appicons');
let icons: AppIcons;
let repaints = 0;

const app = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  path: `/Applications/${name}`,
  kind: 'dir' as const,
  size: 0,
  mtimeMs: 0,
  bornMs: 0,
  isBundle: true,
  ...extra,
});

/** 一拍队列 + 一次 await：flush 是 microtask 里发起的异步请求。 */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(async () => {
  vi.resetModules();
  bundleIcons.mockReset();
  bundleIcons.mockResolvedValue([]);
  repaints = 0;
  icons = await import('../src/appicons');
  icons.setAppIconsListener(() => {
    repaints += 1;
  });
});

describe('app icons', () => {
  it('leaves non-bundle entries to the theme icons', async () => {
    expect(icons.appIconHTML(app('a', { isBundle: false }), 32)).toBeNull();
    await settle();
    expect(bundleIcons).not.toHaveBeenCalled();
  });

  it('leaves symlinks to bundles on the theme icon', async () => {
    expect(icons.appIconHTML(app('Bay.app', { kind: 'symlink', targetIsDir: true }), 32)).toBeNull();
    await settle();
    expect(bundleIcons).not.toHaveBeenCalled();
  });

  it('asks once per batch, dedupes, and swaps in the real icon when it lands', async () => {
    bundleIcons.mockResolvedValue([
      { path: '/Applications/Safari.app', icon: 'data:image/png;base64,AA' },
      { path: '/Applications/Utilities/../Zed.app', icon: '' },
    ]);
    // 一帧里渲染三行（同一个包出现两次）：先都退回主题图标，请求合并成一次。
    expect(icons.appIconHTML(app('Safari.app'), 32)).toBeNull();
    expect(icons.appIconHTML(app('Safari.app'), 32)).toBeNull();
    expect(icons.appIconHTML(app('Utilities/../Zed.app'), 32)).toBeNull();
    await settle();

    expect(bundleIcons).toHaveBeenCalledTimes(1);
    const [paths, px] = bundleIcons.mock.calls[0] as [string[], number];
    expect(px).toBe(32);
    expect(new Set(paths)).toEqual(
      new Set(['/Applications/Safari.app', '/Applications/Utilities/../Zed.app']),
    );
    // 到齐后重绘一次；真图标进了缓存，取不到的继续返回 null（退回主题图标）。
    expect(repaints).toBe(1);
    expect(icons.appIconHTML(app('Safari.app'), 32)).toContain('<img class="ficon"');
    expect(icons.appIconHTML(app('Utilities/../Zed.app'), 32)).toBeNull();
    // 再渲染不会重问。
    await settle();
    expect(bundleIcons).toHaveBeenCalledTimes(1);
  });

  it('keeps the two sizes apart and never retries a failed batch', async () => {
    bundleIcons.mockRejectedValueOnce(new Error('ipc down'));
    expect(icons.appIconHTML(app('Safari.app'), 32)).toBeNull();
    expect(icons.appIconHTML(app('Safari.app'), 96)).toBeNull();
    await settle();

    // 尺寸不同 → 两批，各带自己的 px。
    expect(bundleIcons).toHaveBeenCalledTimes(2);
    expect((bundleIcons.mock.calls[0] as [string[], number])[1]).toBe(32);
    expect((bundleIcons.mock.calls[1] as [string[], number])[1]).toBe(96);
    // 失败过的不再重问，也不会重绘。
    expect(repaints).toBe(0);
    expect(icons.appIconHTML(app('Safari.app'), 32)).toBeNull();
    await settle();
    expect(bundleIcons).toHaveBeenCalledTimes(2);
  });
});

describe('app icon cache', () => {
  it('keeps at most a thousand icons and drops the least recently used', async () => {
    bundleIcons.mockImplementation(async (paths: string[]) =>
      paths.map((path) => ({ path, icon: `data:image/png;base64,${path.length}` })),
    );
    // 第一批 1000 个，第二批 2 个：缓存超上限后最旧的那条要被丢掉。
    const first = Array.from({ length: 1000 }, (_, i) => app(`a${i}`));
    for (const entry of first) icons.appIconHTML(entry, 32);
    await settle();
    expect(bundleIcons).toHaveBeenCalledTimes(4); // 每批最多 256 个

    icons.appIconHTML(app('b0'), 32);
    icons.appIconHTML(app('b1'), 32);
    await settle();

    // a0 已经被挤出去：再问一次会重新发请求。
    bundleIcons.mockClear();
    icons.appIconHTML(app('a0'), 32);
    await settle();
    expect(bundleIcons).toHaveBeenCalledTimes(1);
  });
});
