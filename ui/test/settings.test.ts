import { beforeEach, beforeAll, describe, expect, it, vi } from 'vitest';
import helpEn from '../src/docs/help.en.md?raw';
import helpZh from '../src/docs/help.md?raw';
import { ACCENT_PRESETS } from '../src/accent';
import { agentStateText } from '../src/agentpresets';
import { DEMO_BG_LABEL, DEMO_BG_LABEL_DARK } from '../src/appearance';
import { setLocale } from '../src/i18n';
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
  documentElement: { dataset, style: rootStyle, hasAttribute: () => false },
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
});

let settings: typeof import('../src/settings');
let state: typeof import('../src/state');
const realFetch = globalThis.fetch;

beforeAll(async () => {
  settings = await import('../src/settings');
  state = await import('../src/state');
  const { makeWorkspace } = await import('../src/workspace');
  state.store.home = '/Users/test';
  state.store.workspaces = [makeWorkspace('测试', 'blue', ['/Users/test'])];
  state.store.wsIndex = 0;
});

beforeEach(() => {
  // 模块和过滤词都只活在会话里；每个用例从「外观」干净开局。
  settings.setSettingsModule('appearance');
  settings.setSettingsFilter('');
});

describe('设置页 = 四组索引 + 单模块内容', () => {
  it('九个模块各是一个索引项，默认只渲染「外观」这一页', () => {
    const html = settings.settingsPaneHTML('p_settings');
    const modules: [string, string][] = [
      ['appearance', '外观'],
      ['list', '文件列表'],
      ['sidebar', '侧栏与标签'],
      ['search', '搜索'],
      ['agent', 'Agent'],
      ['translate', '翻译与结果'],
      ['editor', '编辑器'],
      ['apps', '应用与操作'],
      ['data', '数据与关于'],
    ];
    for (const [id, name] of modules) {
      expect(html).toContain(`data-setmod="${id}"`);
      expect(html).toContain(`title="${name}"`);
    }
    for (const caption of ['显示', '行为', '能力', '系统']) {
      expect(html).toContain(`<div class="navcap">${caption}</div>`);
    }
    // 当前模块只在条件成立的那一项上；内容只画这一页。
    expect(html).toContain('data-setmod="appearance" title="外观" aria-current="page"');
    expect(html).toContain('<div class="setinner" data-mod="appearance">');
    expect(html).not.toContain('<div class="setinner" data-mod="search">');
    expect(html).toContain('<h2>外观</h2>');
    expect(html).toContain('窗口的材质、明暗与图标');
    // 搜索框在索引顶部与页头各一份；窄面板由 CSS 决定显示哪一个。
    expect(html.match(/data-setfilter="1"/g)?.length).toBe(2);
    expect(html).toContain('class="navsearch"');
    expect(html).toContain('class="headsearch"');
    expect(html).toContain('data-setclear');
    // 分组标题是正文色，说明另起一行；不再是卡片里的灰色小标题。
    for (const title of ['窗口', '结构与材质', '图标']) {
      expect(html).toContain(`<h3 class="grptitle">${title}</h3>`);
    }
    expect(html).toContain('class="pageedit" data-setedit hidden');
  });

  it('换模块只换内容与索引选中态', () => {
    const search = settings.settingsPaneHTML('p_settings');
    expect(search).not.toContain('data-searchignore');

    settings.setSettingsModule('search');
    const switched = settings.settingsPaneHTML('p_settings');
    expect(switched).toContain('<h2>搜索</h2>');
    expect(switched).toContain('data-searchignore="1"');
    expect(switched).not.toContain('data-set="listDensity"');
    expect(switched).toContain('data-setmod="search" title="搜索" aria-current="page"');
    expect(switched).toContain('data-setmod="appearance" title="外观"');
    expect(switched).not.toContain('data-setmod="appearance" title="外观" aria-current="page"');

    settings.setSettingsModule('list');
    const list = settings.settingsPaneHTML('p_settings');
    expect(list).toContain('<h2>文件列表</h2>');
    expect(list).toContain('data-set="listDensity"');
    expect(list).not.toContain('data-searchignore');
    // 显示列：五枚胶囊按顺序摆好，亮着的是列表里出现的列（默认开修改日期 / 大小 / 种类）。
    expect(list).toContain('data-cols');
    expect(list).toContain('data-col="ctime" aria-pressed="false"');
    expect(list).toContain('data-col="mtime" aria-pressed="true"');

    settings.setSettingsModule('nope');
    expect(settings.settingsPaneHTML('p_settings')).toContain('<h2>文件列表</h2>');
  });

  it('搜索 = 结果页：跨模块、按组带路径、空结果给建议', () => {
    settings.setSettingsFilter('终端');
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('<h2>搜索结果</h2>');
    expect(html).toContain('「终端」·');
    expect(html).toContain('个模块');
    expect(html).toContain('class="setrows searchrows"');
    expect(html).toContain('默认终端');
    expect(html).toContain('class="crumb"');
    // 有命中：索引显示计数；没命中的模块变淡；不再标「当前模块」。
    expect(html).toContain('class="navhits"');
    expect(html).toContain('data-dim="1"');
    expect(html).not.toContain('aria-current="page"');

    settings.setSettingsFilter('zzz');
    const empty = settings.settingsPaneHTML('p_settings');
    expect(empty).toContain('找不到「zzz」');
    expect(empty).toContain('data-setsuggest');
    expect(empty).not.toContain('class="searchrows"');

    settings.setSettingsFilter('');
    expect(settings.settingsPaneHTML('p_settings')).toContain('<h2>外观</h2>');
  });

  it('搜索认另一种语言：中文界面搜 terminal、英文界面搜中文都能命中', () => {
    settings.setSettingsFilter('terminal');
    const zh = settings.settingsPaneHTML('p_settings');
    expect(zh).toContain('setrows searchrows');
    expect(zh).toContain('默认终端');

    setLocale('en');
    try {
      settings.setSettingsFilter('终端');
      const en = settings.settingsPaneHTML('p_settings');
      expect(en).toContain('setrows searchrows');
      expect(en).toContain('Default Terminal');
    } finally {
      setLocale('zh-Hans');
      settings.setSettingsFilter('');
    }
  });

  it('改过的行有标记，页头可一键恢复本页', () => {
    settings.resetSettingsModule('appearance');
    expect(settings.settingsPaneHTML('p_settings')).toContain('<span class="pageedit" data-setedit hidden>');
    expect(settings.settingsPaneHTML('p_settings')).not.toContain('<i class="modot"></i>');

    settings.applySetting('theme', 'dark');
    const changed = settings.settingsPaneHTML('p_settings');
    expect(changed).toContain('1 项已改动');
    expect(changed).toContain('<i class="modot"></i>');

    expect(settings.resetSettingsModule('appearance')).toBe('外观');
    expect(state.store.theme).toBe('system');
    const reset = settings.settingsPaneHTML('p_settings');
    expect(reset).toContain('<span class="pageedit" data-setedit hidden>');
    expect(reset).not.toContain('<i class="modot"></i>');
  });

  it('恢复本页不碰系统级设置：访达默认应用不在恢复范围里', () => {
    state.store.replaceFinder = true;
    settings.resetSettingsModule('apps');
    expect(state.store.replaceFinder).toBe(true);
    state.store.replaceFinder = false;
    state.store.terminalApp = 'com.googlecode.iterm2';
    expect(settings.resetSettingsModule('apps')).toBe('应用与操作');
    expect(state.store.terminalApp).toBe('');
  });
});

describe('各模块内容', () => {
  it('访达行按系统默认应用与偏好说待重启 / 已生效', () => {
    state.store.replaceFinder = false;
    state.store.folderIsBay = false;
    settings.setSettingsModule('apps');
    expect(settings.settingsPaneHTML('p_settings')).toContain('「在访达中显示」由访达处理');
    state.store.replaceFinder = true;
    expect(settings.settingsPaneHTML('p_settings')).toContain('待重启');
    state.store.folderIsBay = true;
    expect(settings.settingsPaneHTML('p_settings')).toContain('已生效');
    state.store.replaceFinder = false;
    expect(settings.settingsPaneHTML('p_settings')).toContain('已改回访达');
    state.store.folderIsBay = false;
  });

  it('外观：主题、明暗、强调色、图标；玻璃与 Catppuccin 风味只在相关档位出现', () => {
    settings.resetSettingsModule('appearance');
    let html = settings.settingsPaneHTML('p_settings');
    for (const key of ['skin', 'theme', 'accent', 'iconPalette', 'fileIcons']) {
      expect(html).toContain(`data-set="${key}"`);
    }
    for (const skin of ['native', 'glass', 'islands']) expect(html).toContain(`data-value="${skin}"`);
    for (const palette of ['new', 'graphite', 'paper']) expect(html).toContain(`data-value="${palette}"`);
    expect(html).toContain('data-value="new" title="新的" aria-pressed="true" class="on"');
    expect(html).not.toContain('data-set="icon"');
    expect(html).not.toContain('data-set="glass"');
    expect(html).not.toContain('data-set="catFlavor"');
    expect(html).not.toContain('src="undefined"');

    expect(settings.applySetting('skin', 'glass')).toBe(true);
    expect(settings.settingsPaneHTML('p_settings')).toContain('data-set="glass"');
    expect(settings.applySetting('glass', 'clear')).toBe(false);
    expect(state.store.glass).toBe('clear');

    expect(settings.applySetting('fileIcons', 'catppuccin')).toBe(true);
    expect(settings.settingsPaneHTML('p_settings')).toContain('data-set="catFlavor"');
    for (const flavor of ['auto', 'latte', 'frappe', 'macchiato', 'mocha']) {
      expect(settings.settingsPaneHTML('p_settings')).toContain(`data-value="${flavor}"`);
    }
    settings.resetSettingsModule('appearance');
  });

  it('强调色：预设 + 取色器，写入三个 CSS 变量', () => {
    settings.applySetting('accent', '');
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-set="accent" data-value=""');
    for (const preset of ACCENT_PRESETS) expect(html).toContain(`data-set="accent" data-value="${preset.hex}"`);
    expect(html).toContain('data-accentpick="1"');
    expect(html).toContain('>内置<');

    expect(settings.applySetting('accent', '#0A6CFF')).toBe(false);
    expect(state.store.accent).toBe('#0a6cff');
    expect(cssVars).toMatchObject({
      '--accent': '#0a6cff',
      '--accent-sel': '#00398f',
      '--accent-soft': 'rgba(10, 108, 255, 0.13)',
    });

    settings.applySetting('theme', 'dark');
    expect(cssVars['--accent-soft']).toBe('rgba(10, 108, 255, 0.2)');
    settings.applySetting('theme', 'system');

    expect(settings.applySetting('accent', '')).toBe(false);
    for (const name of ['--accent', '--accent-sel', '--accent-soft']) expect(cssVars[name]).toBeUndefined();
    expect(settings.applySetting('accent', '#zz')).toBe(false);
    expect(state.store.accent).toBe('');
  });

  it('文件列表：行距、字号、字体与新目录页默认值', () => {
    settings.setSettingsModule('list');
    expect(settings.settingsPaneHTML('p_settings')).toContain('class="fontinput"');
    expect(settings.settingsPaneHTML('p_settings')).toContain('placeholder="系统默认"');

    expect(settings.applySetting('listDensity', 'ultra')).toBe(true);
    expect(state.rowHeight()).toBe(20);
    expect(settings.settingsPaneHTML('p_settings')).toContain('>20px</span>');
    expect(settings.applySetting('listDensity', 'comfy')).toBe(true);
    expect(state.rowHeight()).toBe(34);
    expect(settings.settingsPaneHTML('p_settings')).toContain('>34px</span>');
    expect(settings.applySetting('listDensity', 'nope')).toBe(true);
    expect(state.store.listDensity).toBe('comfy');

    expect(settings.applySetting('listTextSize', 'large')).toBe(true);
    expect(state.listFontSize()).toBe(14);
    expect(settings.settingsPaneHTML('p_settings')).toContain('>14px</span>');

    expect(settings.applySetting('listFontWeight', 'regular')).toBe(true);
    expect(state.listFontWeight()).toBe(500);
    expect(cssVars['--list-fw']).toBe('500');
    expect(settings.settingsPaneHTML('p_settings')).toContain('>500</span>');
    expect(settings.applySetting('listFontWeight', 'bold')).toBe(true);
    expect(state.listFontWeight()).toBe(600);
    expect(cssVars['--list-fw']).toBe('600');
    expect(settings.settingsPaneHTML('p_settings')).toContain('>600</span>');
    expect(settings.applySetting('listFontWeight', 'nope')).toBe(true);
    expect(state.store.listFontWeight).toBe('bold');

    state.store.fontFamily = 'Songti SC';
    expect(state.listFontStack()).toContain('"Songti SC"');
    expect(settings.settingsPaneHTML('p_settings')).toContain('value="Songti SC"');
    state.store.fontFamily = '';

    for (const key of ['defaultMode', 'defaultSort']) {
      expect(settings.settingsPaneHTML('p_settings')).toContain(`data-set="${key}"`);
    }
    settings.resetSettingsModule('list');
  });

  it('文件列表：始终显示的隐藏项名单、计数与清空', () => {
    state.store.alwaysShowHidden = '';
    settings.setSettingsModule('list');
    let html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-alwaysshow="1"');
    expect(html).toContain('没填：没有例外');

    settings.editAlwaysShowHidden('.env*\r\n.ssh');
    expect(state.store.alwaysShowHidden).toBe('.env*\n.ssh');
    html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('2 条规则');

    settings.clearAlwaysShowHidden();
    expect(state.store.alwaysShowHidden).toBe('');
    expect(settings.settingsPaneHTML('p_settings')).toContain('没填：没有例外');
  });

  it('新建面板区：五选一，选自定义路径才露出路径行', () => {
    settings.setSettingsModule('sidebar');
    state.store.newGroupMode = 'current';
    state.store.newGroupPath = '';
    let html = settings.settingsPaneHTML('p_settings');
    for (const id of ['current', 'home', 'agent', 'welcome', 'path']) {
      expect(html).toContain(`data-set="newGroupMode" data-value="${id}"`);
    }
    expect(html).not.toContain('data-newgrouppath');

    expect(settings.applySetting('newGroupMode', 'welcome')).toBe(true);
    expect(state.store.newGroupMode).toBe('welcome');
    expect(settings.applySetting('newGroupMode', 'bogus')).toBe(true);
    expect(state.store.newGroupMode).toBe('welcome');

    settings.applySetting('newGroupMode', 'path');
    html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-newgrouppath');
    settings.commitNewGroupPath('~/Projects/Aurora');
    expect(state.store.newGroupPath).toBe('/Users/test/Projects/Aurora');
    settings.commitNewGroupPath('relative/nope');
    expect(state.store.newGroupPath).toBe('/Users/test/Projects/Aurora');
    settings.commitNewGroupPath('');
    expect(state.store.newGroupPath).toBe('');
    settings.resetSettingsModule('sidebar');
  });

  it('默认固定标签六个开关与侧栏两条', () => {
    settings.setSettingsModule('sidebar');
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-toggle="railStart"');
    expect(html).toContain('data-set="pinPathStyle"');
    expect(html).toContain('data-toggle="pinHideDriftName"');
    for (const key of ['locCloud', 'locHome', 'locApps', 'locNetwork', 'locVolumes', 'locTrash']) {
      expect(html).toContain(`data-toggle="${key}"`);
    }
    expect(html).not.toContain('data-toggle="showLocations"');
    expect(html).toContain('<b>iCloud 云盘</b>');
    expect(html).toContain('<b>废纸篓</b>');
  });

  it('搜索：全局规则文本框、计数与恢复默认', () => {
    settings.setSettingsModule('search');
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-toggle="skipSearchNoise"');
    expect(html).toContain('data-searchignore="1"');
    expect(html).toContain('data-ignore-reset="1"');
    expect(html).toContain('node_modules/');
    expect(html).toContain('7 条规则');
    expect(html).toContain('class="modnote"');
    expect(html).toContain('.bayignore');

    settings.editSearchIgnore('*.log\r\n!keep.log');
    expect(state.store.searchIgnore).toBe('*.log\n!keep.log');
    settings.resetSearchIgnore();
    expect(state.store.searchIgnore).toBe(state.DEFAULT_SEARCH_IGNORE);
  });

  it('Agent：设置页自己的行、状态与证据；环境说明只读折叠', () => {
    settings.setSettingsModule('agent');
    state.store.agentCommand = '';
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('class="setagent');
    expect(html).toContain('data-agentswitch');
    expect(html).toContain('data-agentcmd="1"');
    expect(html).toContain('class="adot');
    expect(html).toContain('环境说明');
    expect(html).toContain('你在 Bay 里工作');
    expect(html).toContain('<pre class="envnote">');
    expect(html).toContain('data-envmore="1"');
    expect(html).toContain('只读');
    // 默认只用原生的四列 Agent 表，不复用面板空态的 4 列布局。
    expect(html).not.toContain('<div class="agentrow');
  });

  it('Agent 状态词跟菜单同源：英文界面下设置页与面板头菜单都不留中文', () => {
    settings.setSettingsModule('agent');
    setLocale('en');
    try {
      const html = settings.settingsPaneHTML('p_settings');
      // 菜单那条 hint 走的就是 agentStateText；两边同一个词同一句英文。
      const stwords = [...html.matchAll(/<span class="st"><span class="adot [^"]*"><\/span>([^<]*)<\/span>/g)].map(
        (m) => m[1],
      );
      expect(stwords.length).toBeGreaterThan(0);
      for (const word of stwords) expect(word).not.toMatch(/\p{Script=Han}/u);
      expect(stwords).toContain(agentStateText('探测中'));
    } finally {
      setLocale('zh-Hans');
    }
  });

  it('翻译与结果：总开关、语言菜单、规则、结果面板与缓存', () => {
    settings.setSettingsModule('translate');
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-toggle="translateEnabled"');
    expect(html).toContain('启用翻译');
    expect(html).toContain('data-langmenu="1"');
    expect(html).toContain('简体中文');
    for (const lang of ['zh-Hans', 'zh-Hant', 'en', 'ja', 'ko', 'fr', 'de']) {
      expect(html).toContain(`data-quicklang="${lang}"`);
    }
    expect(html).toContain('data-translateprompt="1"');
    expect(html).toContain('data-promptreset="1"');
    expect(html).toContain('翻译时发出的文字');
    expect(html).toContain('data-set="compareOpenPlace"');
    expect(html).toContain('data-set="resultView"');
    for (const view of ['src', 'trans', 'cmp']) expect(html).toContain(`data-set="resultView" data-value="${view}"`);
    for (const layout of ['cols', 'rows']) expect(html).toContain(`data-set="compareLayout" data-value="${layout}"`);
    expect(html).toContain('data-toggle="compareSyncScroll"');
    expect(html).toContain('data-set="exportView" data-value="cmp"');
    expect(html).toContain('data-toggle="cacheEnabled"');
    // 总开关在卡片第一行；不是分组头里那颗。
    expect(html).not.toContain('class="grpctl"');
  });

  it('翻译关掉只变淡后面的分项，开关自己仍可点', () => {
    settings.setSettingsModule('translate');
    state.store.translateEnabled = true;
    settings.toggleSetting('translateEnabled');
    expect(state.store.translateEnabled).toBe(false);
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('class="setrows off" data-setoff="translateEnabled"');
    expect(html).toContain('data-toggle="translateEnabled"');
    settings.toggleSetting('translateEnabled');
    expect(settings.settingsPaneHTML('p_settings')).not.toContain('class="setrows off"');
  });

  it('编辑器：三态、类型芯片、通配与扩展名 details', () => {
    settings.setSettingsModule('editor');
    state.store.doubleClickEdit = [];
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-set="editorMode"');
    for (const family of ['md', 'text', 'data', 'config', 'code']) {
      expect(html).toContain(`data-editfam="${family}"`);
    }
    expect(html).toContain('data-editpats="1"');
    expect(html).toContain('<details class="extmore">');
    expect(html).toContain('Markdown');
    expect(html).toContain('打开编辑页时撑满面板区');
    expect(html).toContain('data-toggle="editorMaximize"');
  });

  it('编辑器：打开编辑页时撑满面板区可开关', () => {
    settings.setSettingsModule('editor');
    state.store.editorMaximize = false;
    settings.toggleSetting('editorMaximize');
    expect(state.store.editorMaximize).toBe(true);
    expect(settings.settingsPaneHTML('p_settings')).toMatch(/class="switch on"[^>]*data-toggle="editorMaximize"/);
    settings.toggleSetting('editorMaximize');
    expect(state.store.editorMaximize).toBe(false);
  });

  it('编辑器：演示背景可选，挑的档写进偏好', () => {
    settings.setSettingsModule('editor');
    const html = settings.settingsPaneHTML('p_settings');
    for (const bg of ['paper', 'warm', 'mist', 'graphite']) {
      expect(html).toContain(`data-set="demoBg" data-value="${bg}"`);
    }
    expect(settings.applySetting('demoBg', 'mist')).toBe(false);
    expect(state.store.demoBg).toBe('mist');
    expect(settings.settingsPaneHTML('p_settings')).toMatch(/class="swatch on"[^>]*data-value="mist"/);
    // 不认识的档位不写进去。
    settings.applySetting('demoBg', 'bogus');
    expect(state.store.demoBg).toBe('mist');
    settings.applySetting('demoBg', 'paper');
    expect(state.store.demoBg).toBe('paper');
  });

  it('演示背景：亮暗两套四档名字不重样，按当前明暗各取一套', () => {
    const light = Object.values(DEMO_BG_LABEL);
    const dark = Object.values(DEMO_BG_LABEL_DARK);
    expect(light).toHaveLength(4);
    expect(dark).toHaveLength(4);
    expect(light.filter((name) => dark.includes(name))).toEqual([]);
    settings.setSettingsModule('editor');
    state.store.theme = 'dark';
    const darkHtml = settings.settingsPaneHTML('p_settings');
    expect(darkHtml).toContain('title="夜墨"');
    expect(darkHtml).not.toContain('title="纸白"');
    state.store.theme = 'system';
    const lightHtml = settings.settingsPaneHTML('p_settings');
    expect(lightHtml).toContain('title="纸白"');
    expect(lightHtml).not.toContain('title="夜墨"');
  });

  it('外部应用与冲突处理；未检测到时给提示', async () => {
    settings.setSettingsModule('apps');
    const apps = await import('../src/apps');
    state.store.terminalApp = 'com.googlecode.iterm2';
    state.store.editorApp = 'dev.zed.Zed';
    await apps.loadExternalApps(state.store.terminalApp, state.store.editorApp);

    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('<h3 class="grptitle">外部应用</h3>');
    expect(html).toContain('data-appmenu="terminal"');
    expect(html).toContain('data-appmenu="editor"');
    expect(html).toContain('iTerm2');
    expect(html).toContain('Zed');
    expect(html).toContain('data-findermenu="1"');
    expect(html).toContain('data-set="conflict"');

    state.store.editorApp = 'com.example.gone';
    await apps.loadExternalApps(state.store.terminalApp, state.store.editorApp);
    expect(settings.settingsPaneHTML('p_settings')).toContain('未检测到，点这里选一个');
    state.store.editorApp = '';
    state.store.terminalApp = '';
  });

  it('数据与关于：位置、版本、静默下载与说明', () => {
    settings.setAppInfo({ version: '0.1.6', dataPath: '/Users/test/Library/Application Support/Bay' });
    settings.setSettingsModule('data');
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('~/Library/Application Support/Bay');
    expect(html).toContain('data-reveal-state="1"');
    expect(html).toContain('data-reset-state="1"');
    expect(html).toContain('<h3 class="grptitle">关于</h3>');
    expect(html).toContain('0.1.6');
    expect(html).toContain('data-updateact="check"');
    expect(html).toContain('data-update-anchor');
    expect(html).toContain('data-toggle="updateAutoDownload"');
    expect(html).toContain('data-help="1"');
    expect(html).not.toContain('data-update-row');
  });

  it('有下好待安装的包：索引「数据与关于」带一枚小点', () => {
    settings.setSettingsModule('data');
    expect(settings.settingsPaneHTML('p_settings')).toContain('data-update-ready-dot hidden></i>');

    state.store.updateReady = {
      version: '0.2.2',
      name: 'Bay_0.2.2_universal.dmg',
      url: 'https://github.com/qiqiangvae/Bay/releases/download/v0.2.2/Bay_0.2.2_universal.dmg',
      sha256: 'a'.repeat(64),
      size: 1,
      path: '/Users/test/Downloads/Bay_0.2.2_universal.dmg',
    };
    const html = settings.settingsPaneHTML('p_settings');
    expect(html).toContain('data-update-ready-dot></i>');
    expect(html).not.toContain('data-update-ready-dot hidden');
    state.store.updateReady = null;
  });

  it('环境下拉与翻译规则：可改、可恢复默认', () => {
    settings.setSettingsModule('translate');
    expect(state.store.translateRules).toBe('');
    expect(settings.effectiveTranslateRules()).toBe(TRANSLATE_RULES);

    settings.editTranslateRules('术语按 GLOSSARY 统一');
    expect(state.store.translateRules).toBe('术语按 GLOSSARY 统一');
    expect(settings.effectiveTranslateRules()).toBe('术语按 GLOSSARY 统一');

    settings.resetTranslateRules();
    expect(state.store.translateRules).toBe('');
    expect(settings.effectiveTranslateRules()).toBe(TRANSLATE_RULES);
  });

  it('翻译语言与结果面板的值只认合法项', () => {
    expect(settings.applySetting('translateLang', 'ja')).toBe(false);
    expect(state.store.translateLang).toBe('ja');
    expect(settings.applySetting('translateLang', 'klingon')).toBe(false);
    expect(state.store.translateLang).toBe('ja');

    settings.applySetting('compareOpenPlace', 'ownGroup');
    expect(state.store.compareOpenPlace).toBe('ownGroup');
    settings.applySetting('compareOpenPlace', 'nope');
    expect(state.store.compareOpenPlace).toBe('group');

    settings.applySetting('resultView', 'cmp');
    settings.applySetting('resultView', 'nope');
    expect(state.store.resultView).toBe('trans');

    settings.applySetting('compareLayout', 'rows');
    expect(state.store.compareLayout).toBe('rows');
    settings.applySetting('compareLayout', 'nope');
    expect(state.store.compareLayout).toBe('cols');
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
    state.store.translateQuickLangs = ['zh-Hans', 'en', 'ja'];
  });

  it('启动命令去掉控制字符，空串即未配置', () => {
    settings.setAgentCommand('  npx   -y  qwen-acp  ');
    expect(state.store.agentCommand).toBe('npx -y qwen-acp');
    settings.setAgentCommand('');
    expect(state.store.agentCommand).toBe('');
  });

  it('静默下载开关默认开；一打开就立刻查一次', () => {
    const fetchSpy = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchSpy);
    state.store.updateAutoDownload = true;
    settings.toggleSetting('updateAutoDownload');
    expect(state.store.updateAutoDownload).toBe(false);
    // 关掉只是不再静默查：不发起任何请求。
    expect(fetchSpy).not.toHaveBeenCalled();
    settings.toggleSetting('updateAutoDownload');
    expect(state.store.updateAutoDownload).toBe(true);
    // 打开＝立刻查一次，开关当场有反应。
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    vi.stubGlobal('fetch', realFetch);
  });

  it('「漂走后隐去固定名称」是布尔开关：点一下取反', () => {
    state.store.pinHideDriftName = false;
    settings.toggleSetting('pinHideDriftName');
    expect(state.store.pinHideDriftName).toBe(true);
    settings.toggleSetting('pinHideDriftName');
    expect(state.store.pinHideDriftName).toBe(false);
  });

  it('未知设置键不改变状态', () => {
    expect(settings.applySetting('nope', '1')).toBe(false);
  });
});

describe('显示列', () => {
  it('点一下开 / 关；关掉正在排序的那一列时，那一页回落到名称升序', () => {
    state.store.listColumnOrder = ['mtime', 'ctime', 'size', 'kind', 'ext'];
    state.store.listColumnHidden = [];
    const page = state.store.workspaces[0].pages[0];
    page.sort = { key: 'ctime', dir: -1 };
    // 关掉创建日期：列藏起来，按它排的那一页回落到名称升序（否则顺序按一个看不见的列排着）。
    settings.toggleListColumn('ctime');
    expect(state.store.listColumnHidden).toEqual(['ctime']);
    expect(page.sort).toEqual({ key: 'name', dir: 1 });
    settings.toggleListColumn('ctime');
    expect(state.store.listColumnHidden).toEqual([]);
  });

  it('拖动换先后：去重、缺的补到末尾，顺序永远是完整一份', () => {
    state.store.listColumnOrder = ['mtime', 'ctime', 'size', 'kind', 'ext'];
    settings.reorderListColumns(['ext', 'size', 'ext']);
    expect(state.store.listColumnOrder).toEqual(['ext', 'size', 'mtime', 'ctime', 'kind']);
    settings.reorderListColumns(['mtime', 'ctime', 'size', 'kind', 'ext']);
  });

  it('只在设置里认这五个 id：别的字符串不落进偏好', () => {
    state.store.listColumnHidden = [];
    settings.toggleListColumn('name');
    settings.toggleListColumn('nope');
    expect(state.store.listColumnHidden).toEqual([]);
  });
});

describe('帮助里的设置路径', () => {
  // 帮助文档里写的「设置 › 模块 › 分组[ › 行]」必须能在设置页里逐字找到，
  // 否则用户按帮助去找会落到不存在的入口。
  const checkDoc = (file: string, text: string, prefix: RegExp) => {
    const hits = settings.settingsHits();
    const known = [
      ...new Set(hits.map((hit) => hit.moduleName)),
      ...new Set(hits.map((hit) => `${hit.moduleName} › ${hit.group}`)),
      ...new Set(hits.map((hit) => `${hit.moduleName} › ${hit.group} › ${hit.title}`)),
    ].sort((a, b) => b.length - a.length); // 长的先试：「数据与关于」不能被当成「数据」
    const bad: string[] = [];
    for (const match of text.matchAll(prefix)) {
      const lineEnd = text.indexOf('\n', match.index);
      const rest = text.slice(match.index + match[0].length, lineEnd < 0 ? undefined : lineEnd).replaceAll('*', '');
      const hit = known.find((path) => rest.startsWith(path));
      const dangling = hit ? rest.startsWith(' › ', hit.length) : true;
      if (!hit || dangling) bad.push(rest.split(/[。；;,，]/)[0]);
    }
    expect(bad, `${file} 里指向了设置中不存在的路径`).toEqual([]);
  };

  it('中文帮助的模块 › 分组 › 行都在设置里真实存在', () => {
    setLocale('zh-Hans');
    checkDoc('help.md', helpZh, /(?<!系统)设置 › /g); // 「系统设置 › …」是 macOS 的路径，不查
  });

  it('英文帮助的模块 › 分组 › 行都在设置里真实存在', () => {
    setLocale('en');
    try {
      checkDoc('help.en.md', helpEn, /(?<!System )Settings › /g);
    } finally {
      setLocale('zh-Hans');
    }
  });
});
