import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ACCENT_PRESETS } from '../src/accent';
import { TRANSLATE_RULES } from '../src/translate';

// settings.ts 经 state.ts 触达 window/document（主题、保存定时器）；在导入前垫好最小 DOM。
const dataset: Record<string, string> = {};
// 强调色会往 :root 写三个 CSS 变量（没设时摘掉），记下来断言。
const cssVars: Record<string, string> = {};
const rootStyle = {
  setProperty: (name: string, value: string) => {
    cssVars[name] = value;
  },
  removeProperty: (name: string) => {
    delete cssVars[name];
  },
};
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
// 取色器显示「当前生效的强调色」，要从 :root 读回来；测试里给个固定值。
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#1f8f81' }));
vi.stubGlobal('document', {
  // applySizes 会把宽度、行高、字号写到 :root 的 CSS 变量上。
  documentElement: { dataset, style: rootStyle },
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
  it('访达行按系统默认应用与偏好说待重启 / 已生效', () => {
    state.store.replaceFinder = false;
    state.store.folderIsBay = false;
    expect(settings.settingsPaneHTML('p_settings')).toContain('「在访达中显示」由访达处理');
    state.store.replaceFinder = true;
    expect(settings.settingsPaneHTML('p_settings')).toContain('待重启');
    state.store.folderIsBay = true;
    expect(settings.settingsPaneHTML('p_settings')).toContain('已生效');
    state.store.replaceFinder = false;
    expect(settings.settingsPaneHTML('p_settings')).toContain('已改回访达');
    state.store.folderIsBay = false;
  });

  it('renders every setting group and reads values from the store', () => {
    settings.setAppInfo({ version: '0.1.1', statePath: '/Users/test/Library/Application Support/Bay/state.json' });
    const html = settings.settingsPaneHTML('p_settings');

    // 七个模块各是一页，导航一项对应一页；默认开「外观」，其它收着
    for (const [id, name] of [
      ['appearance', '外观'],
      ['list', '文件列表'],
      ['sidebar', '侧栏与标签'],
      ['search', '搜索'],
      ['agents', 'Agents 与能力'],
      ['apps', '应用与操作'],
      ['data', '数据与关于'],
    ]) {
      expect(html).toContain(`data-setmod="${id}"`);
      expect(html).toContain(`data-mod="${id}"`);
      expect(html).toContain(`<h2>${name}</h2>`);
    }
    expect(html).toContain('<section class="mod" data-mod="appearance">');
    expect(html).toContain('<section class="mod hide" data-mod="search">');
    // 卡片内的分组小标题
    for (const title of ['结构与材质', '图标', '列表', '新开的目录页', '侧栏', '过滤规则', '文件操作', '数据', '关于']) {
      expect(html).toContain(`<h3>${title}</h3>`);
    }
    // Agent 与环境说明都是「标题 + 说明」的分组头，说明写在标题那一层
    for (const title of ['Agent', '环境说明']) {
      expect(html).toContain(`<b>${title}</b>`);
    }
    for (const key of ['skin', 'theme', 'defaultMode', 'defaultSort', 'pinPathStyle', 'conflict']) {
      expect(html).toContain(`data-set="${key}"`);
    }
    // 主题是三个预设；玻璃档位只在选中液态玻璃时才出现
    for (const skin of ['native', 'glass', 'islands']) {
      expect(html).toContain(`data-value="${skin}"`);
    }
    expect(html).not.toContain('data-set="glass"');
    // 应用图标：四个形状都在，默认「窗外海」选中
    expect(html).toContain('data-set="icon"');
    for (const style of ['bay', 'blinds', 'leaf', 'cove']) {
      expect(html).toContain(`data-value="${style}"`);
    }
    expect(html).toContain('data-value="bay" title="窗外海" aria-pressed="true" class="on"');
    // 当前组合放大摆出来，形状在托盘里挑
    expect(html).toContain('class="iconnow"');
    expect(html).toContain('class="iconopts"');
    // 图标配色：五档都在，默认纸白；配色行排在形状行上面（先配色后形状）
    expect(html).toContain('data-set="iconPalette"');
    for (const palette of ['graphite', 'paper', 'peach', 'mint', 'teal']) {
      expect(html).toContain(`data-value="${palette}"`);
    }
    expect(html).toContain('data-value="paper" title="纸白" aria-pressed="true" class="on"');
    expect(html.indexOf('data-set="iconPalette"')).toBeLessThan(html.indexOf('data-set="icon"'));
    // 二十张缩略图都得有 src：少一张就是一个空格子（glob 没匹配上时会是 undefined）
    expect(html).toContain('data-palettes="1"');
    expect(html).not.toContain('src="undefined"');
    expect(html).not.toContain('src=""');
    // 文件图标：三套都在，默认内置；Catppuccin 没选中时不出现风味那一行
    expect(html).toContain('data-set="fileIcons"');
    for (const theme of ['bay', 'material', 'catppuccin']) {
      expect(html).toContain(`data-value="${theme}"`);
    }
    expect(html).not.toContain('data-set="catFlavor"');
    for (const key of ['showHidden', 'railStart']) {
      expect(html).toContain(`data-toggle="${key}"`);
    }
    // 面板改版后的三组：能力 / 结果面板 / 缓存
    for (const title of ['Agent', '翻译', '结果面板', '缓存']) {
      expect(html).toContain(title);
    }
    // 结果面板：默认视图三档 + 同步滚动开关 + 导出默认两档
    expect(html).toContain('data-set="resultView"');
    for (const view of ['src', 'trans', 'cmp']) {
      expect(html).toContain(`data-set="resultView" data-value="${view}"`);
    }
    expect(html).toContain('data-toggle="compareSyncScroll"');
    expect(html).toContain('data-set="exportView" data-value="cmp"');
    expect(html).toContain('data-toggle="cacheEnabled"');
    // 旧的「按宽度分档」说法不该还留在设置里
    expect(html).not.toContain('窄面板照常打开');
    // 默认固定标签分组：只有分项开关，没有总开关
    expect(html).toContain('<b>默认固定标签</b>');
    for (const key of ['locCloud', 'locHome', 'locApps', 'locNetwork', 'locVolumes', 'locTrash']) {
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

  it('设置项按模块分开，换模块只换内容', () => {
    const html = settings.settingsPaneHTML('p_settings');
    const section = (id: string): string => {
      const start = html.indexOf(`data-mod="${id}"`);
      return html.slice(start, html.indexOf('</section>', start));
    };
    // 每一项只出现在自己那一页：搜索的规则文本不落进「文件列表」，列表档位也不落进「搜索」
    expect(section('search')).toContain('data-searchignore="1"');
    expect(section('search')).not.toContain('data-set="listDensity"');
    expect(section('list')).toContain('data-set="listDensity"');
    expect(section('list')).not.toContain('data-searchignore="1"');
    expect(section('apps')).toContain('data-appmenu="terminal"');
    expect(section('apps')).toContain('data-set="conflict"');
    expect(section('agents')).toContain('data-toggle="translateEnabled"');
    expect(section('sidebar')).toContain('data-toggle="locTrash"');
    expect(section('data')).toContain('data-reset-state="1"');
    // 只解释、不可操作的事在卡片外面，不再伪装成一行设置
    expect(section('search')).toContain('class="modnote"');

    // 换模块：那一页打开、其它收着
    settings.setSettingsModule('search');
    const switched = settings.settingsPaneHTML('p_settings');
    expect(switched).toContain('<section class="mod" data-mod="search">');
    expect(switched).toContain('<section class="mod hide" data-mod="appearance">');
    expect(switched).toContain('data-setmod="search" title="搜索" aria-current="page"');
    // 不认识的 id 不动
    settings.setSettingsModule('nope');
    expect(settings.settingsPaneHTML('p_settings')).toContain('<section class="mod" data-mod="search">');
    settings.setSettingsModule('appearance');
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

  it('renders the accent row and paints a picked color into CSS variables', () => {
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-set="accent"');
    // 首枚是内置海青：值就是空串，选它等于回到默认
    expect(html).toContain('data-set="accent" data-value=""');
    for (const preset of ACCENT_PRESETS) {
      expect(html).toContain(`data-set="accent" data-value="${preset.hex}"`);
    }
    // 取色器与当前值：默认显示「内置」
    expect(html).toContain('data-accentpick="1"');
    expect(html).toContain('>内置<');

    expect(settings.applySetting('accent', '#0A6CFF')).toBe(false);
    expect(state.store.accent).toBe('#0a6cff');
    expect(cssVars).toMatchObject({
      '--accent': '#0a6cff',
      '--accent-sel': '#00398f',
      '--accent-soft': 'rgba(10, 108, 255, 0.13)',
    });

    // 换明暗：淡底的透明档跟着重算，色点不动
    settings.applySetting('theme', 'dark');
    expect(cssVars['--accent-soft']).toBe('rgba(10, 108, 255, 0.2)');
    settings.applySetting('theme', 'system');

    // 回到默认：三个内联变量摘掉，样式表里那对海青回来
    expect(settings.applySetting('accent', '')).toBe(false);
    expect(state.store.accent).toBe('');
    for (const name of ['--accent', '--accent-sel', '--accent-soft']) {
      expect(cssVars[name]).toBeUndefined();
    }

    // 不是 #rrggbb 的一律当没设
    expect(settings.applySetting('accent', '#zz')).toBe(false);
    expect(state.store.accent).toBe('');
  });

  it('新建面板区：五种模式单选，选自定义路径才露出路径行', () => {
    state.store.newGroupMode = 'current';
    state.store.newGroupPath = '';
    let html = settings.settingsPaneHTML('p_settings');
    for (const id of ['current', 'home', 'agent', 'welcome', 'path']) {
      expect(html).toContain(`data-set="newGroupMode" data-value="${id}"`);
    }
    expect(html).not.toContain('data-newgrouppath');

    // 点一下「欢迎页」：模式存下来、整页重绘（applySetting 返回 true）。
    expect(settings.applySetting('newGroupMode', 'welcome')).toBe(true);
    expect(state.store.newGroupMode).toBe('welcome');
    expect(settings.applySetting('newGroupMode', 'bogus')).toBe(true);
    expect(state.store.newGroupMode).toBe('welcome');

    settings.applySetting('newGroupMode', 'path');
    html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-newgrouppath');
    // 路径只存展开后的绝对路径；不是绝对路径就不收，留空＝欢迎页。
    settings.commitNewGroupPath('~/Projects/Aurora');
    expect(state.store.newGroupPath).toBe('/Users/test/Projects/Aurora');
    settings.commitNewGroupPath('relative/nope');
    expect(state.store.newGroupPath).toBe('/Users/test/Projects/Aurora');
    settings.commitNewGroupPath('');
    expect(state.store.newGroupPath).toBe('');
    state.store.newGroupMode = 'current';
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
    expect(html).toContain('<b>外部应用</b>');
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

  it('搜索分组带全局规则文本框与恢复默认', () => {
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('<h2>搜索</h2>');
    expect(html).toContain('data-toggle="skipSearchNoise"');
    expect(html).toContain('data-searchignore="1"');
    expect(html).toContain('data-ignore-reset="1"');
    // 默认值就是原来那 7 个目录名
    expect(html).toContain('node_modules/');
    expect(html).toContain('7 条规则');

    // 边打边存：换行统一，只改规则本身。
    settings.editSearchIgnore('*.log\r\n!keep.log');
    expect(state.store.searchIgnore).toBe('*.log\n!keep.log');
    settings.resetSearchIgnore();
    expect(state.store.searchIgnore).toBe(state.DEFAULT_SEARCH_IGNORE);
  });

  it('环境说明只读展示，翻译规则可改、可恢复默认', () => {
    const html = settings.settingsPaneHTML('p_settings');
    // 环境说明是段只读文字，不是输入框；规则才是多行输入。
    expect(html).toContain('环境说明');
    expect(html).toContain('你在 Bay 里工作');
    expect(html).toContain('<pre class="envnote">');
    expect(html).toContain('data-translateprompt="1"');
    expect(html).toContain('data-promptreset="1"');
    expect(html).toContain('每轮发出去的用户消息');

    // 没改过＝内置那份。
    expect(state.store.translateRules).toBe('');
    expect(settings.effectiveTranslateRules()).toBe(TRANSLATE_RULES);

    settings.editTranslateRules('术语按 GLOSSARY 统一');
    expect(state.store.translateRules).toBe('术语按 GLOSSARY 统一');
    expect(settings.effectiveTranslateRules()).toBe('术语按 GLOSSARY 统一');

    settings.resetTranslateRules();
    expect(state.store.translateRules).toBe('');
    expect(settings.effectiveTranslateRules()).toBe(TRANSLATE_RULES);
  });

  it('reads and applies the fixed-label path abbreviation style', () => {
    expect(settings.applySetting('pinPathStyle', 'initial')).toBe(false);
    expect(state.store.pinPathStyle).toBe('initial');
    expect(settings.applySetting('pinPathStyle', 'nope')).toBe(false);
    expect(state.store.pinPathStyle).toBe('initial');
  });
});

describe('Agent 与翻译设置', () => {
  it('目标语言与自动打开的位置都只认合法值', () => {
    expect(settings.applySetting('translateLang', 'ja')).toBe(false);
    expect(state.store.translateLang).toBe('ja');
    expect(settings.applySetting('translateLang', 'klingon')).toBe(false);
    expect(state.store.translateLang).toBe('ja');

    settings.applySetting('compareOpenPlace', 'ownGroup');
    expect(state.store.compareOpenPlace).toBe('ownGroup');
    settings.applySetting('compareOpenPlace', 'nope');
    expect(state.store.compareOpenPlace).toBe('group');
  });

  it('能力开关是取反', () => {
    const before = state.store.translateEnabled;
    settings.toggleSetting('translateEnabled');
    expect(state.store.translateEnabled).toBe(!before);
  });

  it('常用语言点一下加入 / 取消，最多三项', () => {
    state.store.translateQuickLangs = ['zh-Hans', 'en', 'ja'];

    settings.toggleQuickLang('ko');
    expect(state.store.translateQuickLangs).toEqual(['en', 'ja', 'ko']);

    settings.toggleQuickLang('en');
    expect(state.store.translateQuickLangs).toEqual(['ja', 'ko']);

    settings.toggleQuickLang('ja');
    settings.toggleQuickLang('ko');
    expect(state.store.translateQuickLangs).toEqual([]);
  });

  it('启动命令去掉控制字符，空串即未配置', () => {
    settings.setAgentCommand('  npx   -y  qwen-acp  ');
    expect(state.store.agentCommand).toBe('npx -y qwen-acp');
    settings.setAgentCommand('');
    expect(state.store.agentCommand).toBe('');
  });
});

describe('更新设置', () => {
  it('「关于」里有版本行、检查更新按钮与静默下载开关', () => {
    settings.setAppInfo({ version: '0.1.6', statePath: '/Users/test/Library/Application Support/Bay/state.json' });
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('<b>版本</b>');
    expect(html).toContain('data-updateact="check"');
    expect(html).toContain('data-update-anchor');
    expect(html).toContain('data-toggle="updateAutoDownload"');
    // 没检查过的时候不塞状态行：版本行下面不留空卡片
    expect(html).not.toContain('data-update-row');
  });

  it('静默下载开关默认开，取反后写回 store', () => {
    state.store.updateAutoDownload = true;
    settings.toggleSetting('updateAutoDownload');
    expect(state.store.updateAutoDownload).toBe(false);
    settings.toggleSetting('updateAutoDownload');
    expect(state.store.updateAutoDownload).toBe(true);
  });
});
