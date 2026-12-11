import { describe, expect, it, vi } from 'vitest';

// 这一份专测「启动那一轮」：静默检查的开关与限频、待安装包的重启恢复。
// update.ts 经 state.ts / dialogs.ts / ipc.ts 触达 window、document 与 Tauri 宿主，先垫最小的一份。
const dataset: Record<string, string> = {};
let invokeImpl: (cmd: string, args?: Record<string, unknown>) => unknown = async () => undefined;
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: {
    metadata: { currentWindow: { label: 'main' } },
    invoke: async (cmd: string, args?: Record<string, unknown>) => invokeImpl(cmd, args),
  },
});
vi.stubGlobal('document', {
  documentElement: { dataset, style: { setProperty() {}, removeProperty() {} } },
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  createElement: () => ({ setAttribute() {}, style: {}, select() {}, remove() {} }),
  body: { append() {} },
  execCommand: () => true,
});
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#1f8f81' }));

const realFetch = globalThis.fetch;
const DAY = 24 * 60 * 60 * 1000;
const SHA = 'a'.repeat(64);

/** 一条只够走完「查到新版本」的 Release 列表。 */
const releases = (tag: string) => [
  {
    tag_name: tag,
    assets: [
      {
        name: `Bay_${tag.slice(1)}_universal.dmg`,
        browser_download_url: `https://github.com/qiqiangvae/Bay/releases/download/${tag}/Bay_${tag.slice(1)}_universal.dmg`,
        size: 1000,
        digest: `sha256:${SHA}`,
      },
    ],
  },
];

const readyOf = (version: string) => ({
  version,
  name: `Bay_${version}_universal.dmg`,
  url: `https://github.com/qiqiangvae/Bay/releases/download/v${version}/Bay_${version}_universal.dmg`,
  sha256: SHA,
  size: 1000,
  path: `/Users/test/Downloads/Bay_${version}_universal.dmg`,
});

/**
 * 每个用例一份全新的模块：update.ts 里那个「查到哪一版」的私有状态不会跨用例串味儿。
 * 注意 store 也要从这一份新 state 里拿，别留模块级的旧引用。
 */
async function fresh() {
  vi.resetModules();
  const state = await import('../src/state');
  const mod = await import('../src/update');
  state.store.home = '/Users/test';
  state.store.updateAutoDownload = true;
  state.store.updateCheckedAt = 0;
  state.store.updateReady = null;
  invokeImpl = async () => undefined;
  mod.setInstalledVersion('0.1.6');
  return { state, mod };
}

const stubFetch = () => {
  const spy = vi.fn(async () => ({ ok: true, json: async () => releases('v9.9.6') }));
  vi.stubGlobal('fetch', spy);
  return spy;
};

describe('启动那一轮', () => {
  it('距上次检查超过一天：静默查一次，查到就自己下', async () => {
    const { state, mod } = await fresh();
    state.store.updateCheckedAt = Date.now() - DAY - 1000;
    const fetchSpy = stubFetch();

    await mod.startUpdateFlow();

    await vi.waitFor(() => expect(mod.updateRowHTML()).toContain('正在下载'));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    // 请求发出前就把时间记下了：失败也照样退避一天。
    expect(Date.now() - state.store.updateCheckedAt).toBeLessThan(5000);
    vi.stubGlobal('fetch', realFetch);
  });

  it('一天内查过：这次启动不再打扰 GitHub', async () => {
    const { state, mod } = await fresh();
    state.store.updateCheckedAt = Date.now() - 60 * 1000;
    const fetchSpy = stubFetch();

    await mod.startUpdateFlow();

    expect(fetchSpy).not.toHaveBeenCalled();
    // 没查过就不会把「已是最新」这种结论摆出来。
    expect(mod.updateRowHTML()).toBe('');
    vi.stubGlobal('fetch', realFetch);
  });

  it('开关关着：不查也不下', async () => {
    const { state, mod } = await fresh();
    state.store.updateAutoDownload = false;
    state.store.updateCheckedAt = 0;
    const fetchSpy = stubFetch();

    await mod.startUpdateFlow();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mod.updateRowHTML()).toBe('');
    vi.stubGlobal('fetch', realFetch);
  });

  it('上次下好没装：不发请求，直接把「已下好」摆回来', async () => {
    const { state, mod } = await fresh();
    state.store.updateCheckedAt = 0; // 就算过了期也不查：手头已经有包了
    state.store.updateReady = readyOf('9.9.6');
    invokeImpl = async (cmd) => (cmd === 'path_exists' ? true : undefined);
    const fetchSpy = stubFetch();

    await mod.startUpdateFlow();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mod.updateRowHTML()).toContain('已下到');
    expect(mod.hasReadyUpdate()).toBe(true);
    vi.stubGlobal('fetch', realFetch);
  });

  it('dmg 被删了：待安装记录丢掉，不摆一个装不了的「安装」', async () => {
    const { state, mod } = await fresh();
    state.store.updateCheckedAt = Date.now(); // 一天内查过：不再触发网络
    state.store.updateReady = readyOf('9.9.6');
    invokeImpl = async (cmd) => (cmd === 'path_exists' ? false : undefined);

    await mod.startUpdateFlow();

    expect(state.store.updateReady).toBeNull();
    expect(mod.hasReadyUpdate()).toBe(false);
    expect(mod.updateRowHTML()).toBe('');
  });

  it('待安装的版本不比当前新：判定成已经装过，清掉记录', async () => {
    const { state, mod } = await fresh();
    mod.setInstalledVersion('9.9.6');
    state.store.updateCheckedAt = Date.now();
    state.store.updateReady = readyOf('9.9.6');
    invokeImpl = async (cmd) => (cmd === 'path_exists' ? true : undefined);

    await mod.startUpdateFlow();

    expect(state.store.updateReady).toBeNull();
    expect(mod.updateRowHTML()).toBe('');
  });

  it('后台下完：待安装包写进 store，重启后还能接着装', async () => {
    const { state, mod } = await fresh();
    const now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    stubFetch();

    await mod.startUpdateFlow();
    await vi.waitFor(() => expect(mod.updateRowHTML()).toContain('正在下载'));

    mod.onUpdateEnd({
      requestId: `update_${now}`,
      kind: 'download',
      path: '/Users/test/Downloads/Bay_9.9.6_universal.dmg',
    });

    expect(state.store.updateReady).toEqual({
      version: '9.9.6',
      name: 'Bay_9.9.6_universal.dmg',
      url: 'https://github.com/qiqiangvae/Bay/releases/download/v9.9.6/Bay_9.9.6_universal.dmg',
      sha256: SHA,
      size: 1000,
      path: '/Users/test/Downloads/Bay_9.9.6_universal.dmg',
    });
    expect(mod.hasReadyUpdate()).toBe(true);
    expect(mod.updateRowHTML()).toContain('已下到');
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', realFetch);
  });
});