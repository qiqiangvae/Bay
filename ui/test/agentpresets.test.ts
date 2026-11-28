import { describe, expect, it } from 'vitest';
import { AGENT_PRESETS, agentCommandLabel, agentPaneLabel, presetByCommand } from '../src/agentpresets';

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
