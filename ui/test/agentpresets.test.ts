import { describe, expect, it } from 'vitest';
import { AGENT_PRESETS, agentCommandLabel, presetByCommand } from '../src/agentpresets';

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
