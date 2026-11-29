import { describe, expect, it } from 'vitest';
import {
  AGENT_PRESETS,
  agentCommandLabel,
  agentPaneLabel,
  availabilityOf,
  availabilityText,
  presetByCommand,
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

  it('状态词两边共用一份：缺 Node 与没装不是同一句话', () => {
    expect(availabilityText({ state: 'missing', needsNode: true }).text).toBe('没有 Node');
    expect(availabilityText({ state: 'missing', needsNode: false }).text).toBe('本机没找到');
    expect(availabilityText({ state: 'downloads', node: 'v22.1.0' })).toEqual({
      mark: 'off',
      text: '首次使用会下载',
      detail: 'Node 22.1.0',
    });
    expect(availabilityText({ state: 'installed', resolved: '/opt/homebrew/bin/dsh' }).mark).toBe('ok');
  });
});
