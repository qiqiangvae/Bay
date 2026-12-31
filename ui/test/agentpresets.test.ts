import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../src/i18n';
import {
  AGENT_PRESETS,
  agentCommandLabel,
  agentMenuHint,
  agentPaneLabel,
  agentRowHTML,
  agentRowState,
  agentStateText,
  availabilityOf,
  presetByCommand,
  type AgentLink,
} from '../src/agentpresets';

describe('内置 agent 列表', () => {
  it('四个内置项：Codex / Claude Code / DeepSeek Harness / OpenCode', () => {
    expect(AGENT_PRESETS.map((preset) => preset.name)).toEqual([
      'Codex',
      'Claude Code',
      'DeepSeek Harness',
      'OpenCode',
    ]);
    // 每条都得有命令，且都是走 stdio 的一条命令（不出现交互式容器）。
    for (const preset of AGENT_PRESETS) {
      expect(preset.command.trim()).toBeTruthy();
      expect(preset.note.trim()).toBeTruthy();
    }
  });

  it('每条命令都能认回自己，空格多少不影响', () => {
    for (const preset of AGENT_PRESETS) {
      expect(presetByCommand(preset.command)).toBe(preset);
      expect(presetByCommand(`  ${preset.command.replace(' ', '   ')}  `)).toBe(preset);
    }
  });

  it('对不上的命令算自定义，空命令算未配置', () => {
    expect(presetByCommand('my-agent --acp')).toBeUndefined();
    expect(presetByCommand('')).toBeUndefined();
    expect(agentCommandLabel('')).toBe('未配置');
    expect(agentCommandLabel('my-agent --acp')).toBe('自定义 · my-agent');
    expect(agentCommandLabel('dsh acp')).toBe('DeepSeek Harness');
  });
});

describe('面板头显示的名字', () => {
  it('内置项用用户认得的名字，自定义命令才退回 agent 自报的名字', () => {
    // 连上之后 agent 自报的是包名，不该顶掉「Claude Code」这个名字。
    expect(agentPaneLabel('npx -y @agentclientprotocol/claude-agent-acp', '@agentclientprotocol/claude-agent-acp')).toBe('Claude Code');
    expect(agentPaneLabel('npx -y @agentclientprotocol/codex-acp', '@agentclientprotocol/codex-acp')).toBe('Codex');
    // 自定义命令：用 agent 自报的名字（去掉 ACP 适配器后缀），没有就用命令。
    expect(agentPaneLabel('my-agent --acp', 'qwen-agent-acp')).toBe('qwen-agent');
    expect(agentPaneLabel('my-agent --acp', '')).toBe('自定义 · my-agent');
  });
});

describe('本机探测结果', () => {
  const command = (id: 'codex' | 'claude' | 'dsh' | 'opencode') =>
    AGENT_PRESETS.find((preset) => preset.id === id)!.command;

  it('没探到就是 unknown，探过但没命中是 missing', () => {
    expect(availabilityOf(command('dsh'), [])).toEqual({ state: 'unknown' });
    expect(availabilityOf('dsh acp', [{ command: 'dsh acp', resolved: '', node: '' }])).toEqual({
      state: 'missing',
      needsNode: false,
    });
  });

  it('npx 型缺少命中的是 Node，不是「那个包」', () => {
    const claude = command('claude');
    expect(availabilityOf(claude, [{ command: claude, resolved: '', node: '' }])).toEqual({
      state: 'missing',
      needsNode: true,
    });
    // npx 在、包不在本机是正常的：首次运行才下载。
    expect(availabilityOf(claude, [{ command: claude, resolved: '/usr/local/bin/npx', node: 'v22.1.0' }])).toEqual({
      state: 'downloads',
      node: 'v22.1.0',
    });
  });

  it('本机 CLI 命中就给绝对路径；自定义命令按本机 CLI 算', () => {
    expect(availabilityOf('dsh acp', [{ command: 'dsh acp', resolved: '/opt/homebrew/bin/dsh', node: '' }])).toEqual({
      state: 'installed',
      resolved: '/opt/homebrew/bin/dsh',
    });
    expect(
      availabilityOf('my-agent acp', [{ command: 'my-agent acp', resolved: '/Users/me/bin/my-agent', node: '' }]),
    ).toEqual({ state: 'installed', resolved: '/Users/me/bin/my-agent' });
  });

  const idle: AgentLink = { connected: false, connecting: false, sessionError: '', error: '' };
  const probe = (cmd: string, resolved: string, node = '') => [{ command: cmd, resolved, node }];

  it('没装 / 缺 Node / 首次会下载 / 已装：词只一个，细节进证据列', () => {
    const dsh = command('dsh');
    expect(agentRowState(dsh, false, idle, [])).toMatchObject({ word: '探测中', locked: true });
    expect(agentRowState(dsh, false, idle, probe(dsh, ''))).toMatchObject({ word: '本机没找到', locked: true });
    const claude = command('claude');
    // 缺的是 Node，不是那个包：状态词还是「本机没找到」，证据列说清楚缺什么。
    expect(agentRowState(claude, false, idle, probe(claude, ''))).toMatchObject({
      word: '本机没找到',
      detail: '缺 Node',
    });
    expect(agentRowState(claude, false, idle, probe(claude, '/usr/local/bin/npx', 'v22.1.0'))).toMatchObject({
      word: '首次使用会下载',
      mark: '',
      detail: 'Node 22.1.0',
      locked: false,
    });
    expect(agentRowState(dsh, false, idle, probe(dsh, '/opt/homebrew/bin/dsh'))).toMatchObject({
      word: '已装',
      detail: '/opt/homebrew/bin/dsh',
    });
  });

  it('开关亮着看握手结果：连接中 / 可用 / 需登录 / 连不上', () => {
    const claude = command('claude');
    const probes = probe(claude, '/usr/local/bin/npx', 'v22.1.0');
    expect(agentRowState(claude, true, { ...idle, connecting: true }, probes).word).toBe('连接中…');
    expect(agentRowState(claude, true, { ...idle, connected: true }, probes)).toMatchObject({
      word: '可用',
      mark: 'ok',
    });
    // 需登录：有登录命令就摆出来，别把 session/new 的协议报错甩给用户。
    expect(
      agentRowState(claude, true, { ...idle, connected: true, sessionError: 'auth required' }, probes),
    ).toMatchObject({ word: '需登录', mark: 'warn', detail: 'claude /login' });
    // 连不上：证据列只放首行，完整报错在 title 里。
    expect(
      agentRowState(claude, true, { ...idle, error: 'boom: no such command\nstack...' }, probes),
    ).toMatchObject({ word: '连不上', mark: 'bad', detail: 'boom: no such command', err: true });
  });

  it('行渲染：开关跟着当前走，没装的那个按不下去', () => {
    const dsh = command('dsh');
    const on = agentRowHTML(AGENT_PRESETS[2], true, { ...idle, connected: true });
    expect(on).toContain('class="switch on"');
    expect(on).toContain('data-agentswitch="dsh"');
    expect(on).toContain('可用');
    // 探测结果来自模块缓存：没有结果时一律 disabled，不给人一个按了没反应的开关。
    expect(agentRowHTML(AGENT_PRESETS[3], false, idle)).toContain('disabled');
    expect(dsh).toBeTruthy();
  });
});

describe('状态词跟着界面语言走', () => {
  afterEach(() => setLocale('zh-Hans'));

  // agentRowState 能吐的全部词（封闭枚举）：漏一个就是菜单里现一句中文。
  const WORDS = ['探测中', '本机没找到', '首次使用会下载', '已装', '连接中…', '可用', '需登录', '连不上'];

  it('英文界面下菜单 hint 一个中文字都没有：裸词与共享模板各一条', () => {
    setLocale('en');
    expect(agentMenuHint('已装', 0, 'Codex')).toBe('Installed');
    // 模板壳也要比：只比 word 会漏掉「· also used by …」仍留中文的情况。
    expect(agentMenuHint('连不上', 1, 'Claude Code')).toBe(
      'Can’t Connect · also used by 1 other Pane using Claude Code — it will disconnect too',
    );
    const han = /\p{Script=Han}/u;
    for (const word of WORDS) {
      expect(agentStateText(word)).not.toMatch(han);
      expect(agentMenuHint(word, 0, 'Codex')).not.toMatch(han);
      expect(agentMenuHint(word, 2, 'Codex')).not.toMatch(han);
    }
  });

  it('中文界面一字不变：裸词就是源文案，共享那句照旧', () => {
    expect(agentMenuHint('已装', 0, 'Codex')).toBe('已装');
    expect(agentMenuHint('连不上', 1, 'Claude Code')).toBe('连不上 · 另外 1 块面板也用 Claude Code，会一起断开');
  });

  it('源文案不翻：row.word 在英文界面下仍是中文，免得再翻一次', () => {
    setLocale('en');
    const idle: AgentLink = { connected: false, connecting: false, sessionError: '', error: '' };
    expect(agentRowState('dsh acp', false, idle, []).word).toBe('探测中');
  });
});
