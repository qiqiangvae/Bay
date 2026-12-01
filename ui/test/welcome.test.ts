import { beforeAll, describe, expect, test, vi } from 'vitest';

// welcome.ts 经 state / icons 触达 window 与 document；在导入前垫一个最小宿主。
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
});
vi.stubGlobal('document', { documentElement: { dataset: {}, style: { setProperty() {} } }, querySelectorAll: () => [], addEventListener() {} });

let welcome: typeof import('../src/welcome');

beforeAll(async () => {
  welcome = await import('../src/welcome');
});

describe('welcomeTarget', () => {
  test('路径形态：~ 展开、结尾斜杠去掉、根还是 /', () => {
    expect(welcome.welcomeTarget('~/Documents', '/Users/test')).toBe('/Users/test/Documents');
    expect(welcome.welcomeTarget('/Applications/', '/Users/test')).toBe('/Applications');
    expect(welcome.welcomeTarget('/', '/Users/test')).toBe('/');
    expect(welcome.welcomeTarget('~', '/Users/test')).toBe('/Users/test');
  });

  test('不是路径的字给 null：那是搜索词，交给 ⇧⇧ 浮层', () => {
    expect(welcome.welcomeTarget('Documents', '/Users/test')).toBeNull();
    expect(welcome.welcomeTarget('设置', '/Users/test')).toBeNull();
    expect(welcome.welcomeTarget('./x', '/Users/test')).toBeNull();
  });
});
