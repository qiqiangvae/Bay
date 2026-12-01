import { beforeAll, describe, expect, it, vi } from 'vitest';

// update.ts 经 state.ts / dialogs.ts / ipc.ts 触达 window、document 与 Tauri 宿主，
// 在导入前垫好最小的一份（跟 settings.test.ts 同一套路）。
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: {
    metadata: { currentWindow: { label: 'main' } },
    invoke: async () => undefined,
  },
});
vi.stubGlobal('document', {
  documentElement: {
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
  },
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  createElement: () => ({ setAttribute() {}, style: {}, select() {}, remove() {} }),
  body: { append() {} },
  execCommand: () => true,
});
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#1f8f81' }));

let update: typeof import('../src/update');
/** 只换 fetch，别动上面那套 DOM stub：后面几条测试还要靠它渲染。 */
const realFetch = globalThis.fetch;
const stubRelease = (release: unknown) => vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => release }));

beforeAll(async () => {
  update = await import('../src/update');
});

describe('update', () => {
  it('compares release tags the same with or without the v prefix', () => {
    expect(update.compareVersions('v0.1.7', '0.1.6')).toBe(1);
    expect(update.compareVersions('0.1.6', 'v0.1.6')).toBe(0);
    expect(update.compareVersions('0.1.5', '0.1.6')).toBe(-1);
    // 位数不齐时缺的按 0 算：0.2 比 0.1.9 新
    expect(update.compareVersions('0.2', '0.1.9')).toBe(1);
    expect(update.compareVersions('v1.0.0', '0.9.9')).toBe(1);
  });

  it('keeps the about group empty until a check actually ran', () => {
    expect(update.updateRowHTML()).toBe('');
  });

  it('only calls it an update when the recorded version differs', () => {
    expect(update.isFreshUpdate('0.1.15', '0.1.16')).toBe(true);
    // 同一个版本重启，或者首次安装 / 重置设置后没有记录：都不开更新日志。
    expect(update.isFreshUpdate('0.1.16', '0.1.16')).toBe(false);
    expect(update.isFreshUpdate('', '0.1.16')).toBe(false);
    expect(update.isFreshUpdate('0.1.15', '')).toBe(false);
  });

  it('same version: says it is up to date instead of offering a download', async () => {
    stubRelease({
        tag_name: 'v0.1.6',
        html_url: 'https://github.com/qiqiangvae/Bay/releases/tag/v0.1.6',
        assets: [
          {
            name: 'Bay_0.1.6_universal.dmg',
            browser_download_url:
              'https://github.com/qiqiangvae/Bay/releases/download/v0.1.6/Bay_0.1.6_universal.dmg',
            size: 1000,
            digest: `sha256:${'a'.repeat(64)}`,
          },
        ],
    });
    update.setInstalledVersion('0.1.6');
    update.handleUpdateAction('check');
    await vi.waitFor(() => expect(update.updateRowHTML()).toContain('已是最新'));
    vi.stubGlobal('fetch', realFetch);
  });

  it('missing digest: refuses instead of downloading an unverified bundle', async () => {
    stubRelease({
        tag_name: 'v9.9.9',
        html_url: 'https://github.com/qiqiangvae/Bay/releases/tag/v9.9.9',
        assets: [
          {
            name: 'Bay_9.9.9_universal.dmg',
            browser_download_url:
              'https://github.com/qiqiangvae/Bay/releases/download/v9.9.9/Bay_9.9.9_universal.dmg',
            size: 1000,
          },
        ],
    });
    update.setInstalledVersion('0.1.6');
    update.handleUpdateAction('check');
    await vi.waitFor(() => expect(update.updateRowHTML()).toContain('没查成'));
    expect(update.updateRowHTML()).toContain('sha256');
    vi.stubGlobal('fetch', realFetch);
  });
  it('keeps the five newest notes, in order, skipping drafts', async () => {
    const list = [
      { tag_name: 'v9.0.0', draft: true, body: '## Bay 9.0.0', published_at: '2026-12-02T00:00:00Z' },
      ...Array.from({ length: 7 }, (_, i) => ({
        tag_name: `v0.2.${7 - i}`,
        body: `## Bay 0.2.${7 - i}`,
        published_at: '2026-12-01T03:04:05Z',
        assets: [
          {
            name: `Bay_0.2.${7 - i}_universal.dmg`,
            browser_download_url: `https://example.invalid/Bay_0.2.${7 - i}_universal.dmg`,
            size: 1000,
            digest: `sha256:${'a'.repeat(64)}`,
          },
        ],
      })),
    ];
    stubRelease(list);
    update.setInstalledVersion('0.2.7');
    update.handleUpdateAction('check');
    await vi.waitFor(() => expect(update.updateRowHTML()).toContain('已是最新'));
    const notes = update.releaseNotes();
    // 草稿不进来，最多留 5 版，新的在前
    expect(notes.map((note) => note.version)).toEqual(['0.2.7', '0.2.6', '0.2.5', '0.2.4', '0.2.3']);
    expect(notes[0].date).toBe('2026-12-01');
    vi.stubGlobal('fetch', realFetch);
  });

  it('newer release: shows it and starts downloading on its own', async () => {
    stubRelease({
        tag_name: 'v9.9.8',
        html_url: 'https://github.com/qiqiangvae/Bay/releases/tag/v9.9.8',
        assets: [
          {
            name: 'Bay_9.9.8_universal.dmg',
            browser_download_url:
              'https://github.com/qiqiangvae/Bay/releases/download/v9.9.8/Bay_9.9.8_universal.dmg',
            size: 1000,
            digest: `sha256:${'a'.repeat(64)}`,
          },
        ],
    });
    update.setInstalledVersion('0.1.6');
    update.handleUpdateAction('check');
    await vi.waitFor(() => expect(update.updateRowHTML()).toContain('v9.9.8 可用'));
    // 静默下载默认开：查到就直接进了下载态，用户只差最后点「安装」
    expect(update.updateRowHTML()).toContain('正在下载');
    vi.stubGlobal('fetch', realFetch);
  });

});
