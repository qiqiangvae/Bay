import { beforeAll, describe, expect, it, vi } from 'vitest';

// demo.ts 经 editor / state 摸到 @tauri-apps/api 与 DOM；这里只测那个纯键位映射，垫最小宿主即可。
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', {
  documentElement: { dataset, style: {} },
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
});

let demo: typeof import('../src/demo');

beforeAll(async () => {
  demo = await import('../src/demo');
});

/** 只喂判定要看的字段。 */
const key = (fields: { key: string; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean }) =>
  ({ metaKey: false, shiftKey: false, altKey: false, ctrlKey: false, ...fields }) as KeyboardEvent;

describe('演示里的字号键', () => {
  it('⌘+ 带着 ⇧ 也得认：多数布局上 + 就是 ⇧ 打出来的（实为 ⌘⇧=）', () => {
    expect(demo.demoFontDelta(key({ key: '+', metaKey: true, shiftKey: true }))).toBe(1);
    expect(demo.demoFontDelta(key({ key: '=', metaKey: true }))).toBe(1);
  });

  it('⌘− 与 ⌘_ 都算缩小', () => {
    expect(demo.demoFontDelta(key({ key: '-', metaKey: true }))).toBe(-1);
    expect(demo.demoFontDelta(key({ key: '_', metaKey: true, shiftKey: true }))).toBe(-1);
  });

  it('没 ⌘ / 带 ⌥ / 别的键都不归它', () => {
    expect(demo.demoFontDelta(key({ key: '=' }))).toBeNull();
    expect(demo.demoFontDelta(key({ key: '=', metaKey: true, altKey: true }))).toBeNull();
    expect(demo.demoFontDelta(key({ key: 'p', metaKey: true, shiftKey: true }))).toBeNull();
  });
});
