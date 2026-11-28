import { beforeAll, describe, expect, it, vi } from 'vitest';

// settings.ts 经 state.ts 触达 window/document（主题、保存定时器）；在导入前垫好最小 DOM。
const dataset: Record<string, string> = {};
vi.stubGlobal('window', {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  // 主题会换窗口材质（@tauri-apps/api 的 setEffects），给它一个最小的宿主
  __TAURI_INTERNALS__: {
    metadata: { currentWindow: { label: 'main' } },
    invoke: async (cmd: string, args?: { editor?: string }) =>
      cmd === 'external_apps'
        ? {
            terminals: [
              { id: 'com.apple.Terminal', name: 'Terminal' },
              { id: 'com.googlecode.iterm2', name: 'iTerm2' },
            ],
            // 模拟后端：只有还装着的「选过的应用」才在清单里。
            editors: args?.editor === 'dev.zed.Zed' ? [{ id: 'dev.zed.Zed', name: 'Zed' }] : [],
          }
        : undefined,
  },
});
vi.stubGlobal('document', {
  // applySizes 会把宽度、行高、字号写到 :root 的 CSS 变量上。
  documentElement: { dataset, style: { setProperty() {} } },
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

    for (const title of ['外观', '文件列表', '浏览', '外部应用', '文件操作', '数据与关于', '帮助']) {
      expect(html).toContain(`<h3>${title}</h3>`);
    }
    for (const key of ['skin', 'theme', 'defaultMode', 'defaultSort', 'pinPathStyle', 'conflict']) {
      expect(html).toContain(`data-set="${key}"`);
    }
    // 主题是三个预设；玻璃档位只在选中液态玻璃时才出现
    for (const skin of ['native', 'glass', 'islands']) {
      expect(html).toContain(`data-value="${skin}"`);
    }
    expect(html).not.toContain('data-set="glass"');
    // 应用图标：四个样式都在，默认「窗里是海」选中
    expect(html).toContain('data-set="icon"');
    for (const style of ['bay', 'blinds', 'leaf', 'cove']) {
      expect(html).toContain(`data-value="${style}"`);
    }
    expect(html).toContain('data-value="bay" title="窗里是海" aria-pressed="true" class="on"');
    // 当前样式放大摆出来，四种样式在托盘里挑
    expect(html).toContain('class="iconnow"');
    expect(html).toContain('class="iconopts"');
    // 文件图标：三套都在，默认内置；Catppuccin 没选中时不出现风味那一行
    expect(html).toContain('data-set="fileIcons"');
    for (const theme of ['bay', 'material', 'catppuccin']) {
      expect(html).toContain(`data-value="${theme}"`);
    }
    expect(html).not.toContain('data-set="catFlavor"');
    for (const key of ['showHidden', 'railStart']) {
      expect(html).toContain(`data-toggle="${key}"`);
    }
    // 默认固定标签分组：只有 5 个分项开关，没有总开关
    expect(html).toContain('<b>默认固定标签</b>');
    for (const key of ['locCloud', 'locHome', 'locNetwork', 'locVolumes', 'locTrash']) {
      expect(html).toContain(`data-toggle="${key}"`);
    }
    expect(html).not.toContain('data-toggle="showLocations"');
    // 文件列表分组：行间距 / 文字大小两档分段 + 字体输入框（自动探测的族名走下拉）
    for (const key of ['listDensity', 'listTextSize']) {
      expect(html).toContain(`data-set="${key}"`);
    }
    for (const label of ['紧凑', '宽松', '小', '大']) {
      expect(html).toContain(`>${label}</button>`);
    }
    expect(html).toContain('class="fontinput"');
    expect(html).toContain('placeholder="系统默认"');
    // 字体行只显示当前值，搜索与手输都在下拉里
    expect(html).toContain('readonly aria-label="字体"');
    expect(html).toContain('class="fontcaret"');
    expect(html).toContain('class="fontwarn" hidden');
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

  it('shows the flavor row only for Catppuccin and repaints when switched', () => {
    expect(settings.applySetting('fileIcons', 'catppuccin')).toBe(true);
    expect(state.store.fileIcons).toBe('catppuccin');
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-set="catFlavor"');
    for (const flavor of ['auto', 'latte', 'frappe', 'macchiato', 'mocha']) {
      expect(html).toContain(`data-value="${flavor}"`);
    }

    expect(settings.applySetting('catFlavor', 'frappe')).toBe(true);
    expect(state.store.catFlavor).toBe('frappe');
    expect(dataset.ctp).toBe('frappe');

    // 换回别的来源：风味行消失，data-ctp 也摘掉（Latte 色值不该留在别的图标集上）。
    expect(settings.applySetting('fileIcons', 'material')).toBe(true);
    expect(settings.settingsPaneHTML('p_settings')).not.toContain('data-set="catFlavor"');
    expect(dataset.ctp).toBeUndefined();
    settings.applySetting('fileIcons', 'bay');
    settings.applySetting('catFlavor', 'auto');
  });

  it('switches theme presets and shows the glass tier row only for glass', () => {
    expect(settings.applySetting('skin', 'glass')).toBe(true);
    expect(state.store.skin).toBe('glass');
    expect(dataset.skin).toBe('glass');
    expect(settings.settingsPaneHTML('p_settings')).toContain('data-set="glass"');

    expect(settings.applySetting('glass', 'clear')).toBe(false);
    expect(state.store.glass).toBe('clear');
    expect(dataset.glass).toBe('clear');

    expect(settings.applySetting('skin', 'islands')).toBe(true);
    expect(dataset.skin).toBe('islands');
    expect(settings.settingsPaneHTML('p_settings')).not.toContain('data-set="glass"');

    settings.applySetting('glass', 'regular');
    settings.applySetting('skin', 'native');
  });

  it('applies list density, text size and font', () => {
    // 行间距改了要重画（行的位置是按旧行高算的）
    expect(settings.applySetting('listDensity', 'comfy')).toBe(true);
    expect(state.store.listDensity).toBe('comfy');
    expect(state.rowHeight()).toBe(34);
    expect(settings.applySetting('listDensity', 'nope')).toBe(true);
    expect(state.store.listDensity).toBe('comfy');

    expect(settings.applySetting('listTextSize', 'large')).toBe(true);
    expect(state.store.listTextSize).toBe('large');
    expect(state.listFontSize()).toBe(14);

    // 字体值由字体选择器写进 store；设置页只负责把当前值摆出来。
    state.store.fontFamily = 'Songti SC';
    expect(state.listFontStack()).toContain('"Songti SC"');

    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('value="Songti SC"');
    expect(html).toContain('data-value="comfy" aria-pressed="true"');
    expect(html).toContain('data-value="large" aria-pressed="true"');
    state.store.fontFamily = '';
  });

  it('ignores unknown setting keys', () => {
    expect(settings.applySetting('nope', '1')).toBe(false);
  });

  it('外部应用分组写着当前终端与编辑器，没检测到时给提示', async () => {
    const apps = await import('../src/apps');
    state.store.terminalApp = 'com.googlecode.iterm2';
    state.store.editorApp = 'dev.zed.Zed';
    await apps.loadExternalApps(state.store.terminalApp, state.store.editorApp);

    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('<h3>外部应用</h3>');
    expect(html).toContain('data-appmenu="terminal"');
    expect(html).toContain('data-appmenu="editor"');
    // 行右侧的文案就是工具栏按钮会用的那个名字。
    expect(html).toContain('iTerm2');
    expect(html).toContain('Zed');

    // 选中的编辑器被卸载：清单里只有终端，编辑器行退回提示而不是空着。
    state.store.editorApp = 'com.example.gone';
    await apps.loadExternalApps(state.store.terminalApp, state.store.editorApp);
    expect(settings.settingsPaneHTML('p_settings')).toContain('未检测到，点这里选一个');
    state.store.editorApp = '';
  });

  it('reads and applies the fixed-label path abbreviation style', () => {
    expect(settings.applySetting('pinPathStyle', 'initial')).toBe(false);
    expect(state.store.pinPathStyle).toBe('initial');
    expect(settings.applySetting('pinPathStyle', 'nope')).toBe(false);
    expect(state.store.pinPathStyle).toBe('initial');
  });
});
