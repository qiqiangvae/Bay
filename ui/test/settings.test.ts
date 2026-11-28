import { beforeAll, describe, expect, it, vi } from 'vitest';

// settings.ts 经 state.ts 触达 window/document（主题、保存定时器）；在导入前垫好最小 DOM。
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
});
vi.stubGlobal('document', {
  documentElement: { dataset },
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
});

let settings: typeof import('../src/settings');
let state: typeof import('../src/state');

beforeAll(async () => {
  settings = await import('../src/settings');
  state = await import('../src/state');
  const { makeWorkspace } = await import('../src/workspace');
  state.store.home = '/Users/test';
  state.store.workspaces = [makeWorkspace('测试', 'blue', ['/Users/test'])];
  state.store.wsIndex = 0;
});

describe('settings page', () => {
  it('renders every setting group and reads values from the store', () => {
    settings.setAppInfo({ version: '0.1.1', statePath: '/Users/test/Library/Application Support/Bay/state.json' });
    const html = settings.settingsPaneHTML('p_settings');

    for (const title of ['外观', '浏览', '文件操作', '数据与关于', '帮助']) {
      expect(html).toContain(`<h3>${title}</h3>`);
    }
    for (const key of ['theme', 'defaultMode', 'defaultSort', 'pinPathStyle', 'conflict']) {
      expect(html).toContain(`data-set="${key}"`);
    }
    // 应用图标：四个样式都在，默认「窗里是海」选中
    expect(html).toContain('data-set="icon"');
    for (const style of ['bay', 'blinds', 'leaf', 'cove']) {
      expect(html).toContain(`data-value="${style}"`);
    }
    expect(html).toContain('data-value="bay" title="窗里是海" aria-pressed="true" class="on"');
    // 当前样式放大摆出来，四种样式在托盘里挑
    expect(html).toContain('class="iconnow"');
    expect(html).toContain('class="iconopts"');
    for (const key of ['showHidden', 'railStart']) {
      expect(html).toContain(`data-toggle="${key}"`);
    }
    // 「位置」分组：总开关在标题层，分项在下级卡片里
    expect(html).toContain('<b>位置</b>');
    for (const key of ['showLocations', 'locCloud', 'locHome', 'locNetwork', 'locVolumes', 'locTrash']) {
      expect(html).toContain(`data-toggle="${key}"`);
    }
    expect(html).toContain('class="setrows subrows"');
    // 过滤框在面板头部，命中行的标题与说明
    expect(html).toContain('data-setfilter="1"');
    // 构建方式不给用户看
    expect(html).not.toContain('非沙盒');
    expect(html).toContain('~/Library/Application Support/Bay/state.json');
    expect(html).toContain('0.1.1');
    // 设置页没有路径栏与列表：不该出现面包屑或行容器
    expect(html).not.toContain('pathbar');
    expect(html).not.toContain('class="list"');
  });

  it('applies theme without a page redesign', () => {
    expect(settings.applySetting('theme', 'dark')).toBe(false);
    expect(state.store.theme).toBe('dark');
    expect(dataset.theme).toBe('dark');

    expect(settings.applySetting('theme', 'light')).toBe(false);
    expect(dataset.theme).toBe('light');
  });

  it('ignores unknown setting keys', () => {
    expect(settings.applySetting('nope', '1')).toBe(false);
  });

  it('reads and applies the fixed-label path abbreviation style', () => {
    expect(settings.applySetting('pinPathStyle', 'initial')).toBe(false);
    expect(state.store.pinPathStyle).toBe('initial');
    expect(settings.applySetting('pinPathStyle', 'nope')).toBe(false);
    expect(state.store.pinPathStyle).toBe('initial');
  });
});
