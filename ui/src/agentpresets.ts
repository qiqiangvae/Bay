/**
 * 内置 agent 列表：四个 ACP 实现各一条启动命令，剩下的一律走「自定义命令」。
 * 应用只会 `sh -c "<command>"` 起子进程、走 stdio 说 ACP，所以这里只存命令字符串——
 * 装没装、要不要登录、PATH 找不找得到，都由那条命令自己决定。
 */
export type AgentPresetId = 'codex' | 'claude' | 'dsh' | 'opencode';

export type AgentPreset = {
  id: AgentPresetId;
  name: string;
  /** 直接交给 `sh -c` 的命令。 */
  command: string;
  /** 设置页那一行的小字：装什么、坑在哪。 */
  note: string;
};

export const AGENT_PRESETS: AgentPreset[] = [
  {
    id: 'codex',
    name: 'Codex',
    command: 'npx -y @agentclientprotocol/codex-acp',
    note: '官方适配器，包内自带 Codex 二进制；首次 npx 要下载一大坨，会卡几十秒到几分钟。',
  },
  {
    id: 'claude',
    name: 'Claude Code',
    command: 'npx -y @agentclientprotocol/claude-agent-acp',
    note: '要 Node 22 以上。登录只能在终端里做（claude /login），Bay 没法替你在进程内完成。',
  },
  {
    id: 'dsh',
    name: 'DeepSeek Harness',
    command: 'dsh acp',
    note: '先在自己的配置里配好 provider；默认路由不可用时 session/new 会报 NO_ADAPTER。',
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    command: 'opencode acp',
    note: '先跑一次 opencode auth login；cwd 必须是绝对路径。',
  },
];

/** 命令比对：只抹掉多余空白，不改大小写（命令是大小写敏感的东西）。 */
function norm(command: string): string {
  return command.replace(/\s+/g, ' ').trim();
}

/** 当前命令对应哪一条内置项；对不上就是自定义。 */
export function presetByCommand(command: string): AgentPreset | undefined {
  const key = norm(command);
  if (!key) return undefined;
  return AGENT_PRESETS.find((preset) => norm(preset.command) === key);
}

/** 设置页 Agent 行显示的名字：内置项给名字，自定义给命令的首个词，未配置给「未配置」。 */
export function agentCommandLabel(command: string): string {
  const preset = presetByCommand(command);
  if (preset) return preset.name;
  const key = norm(command);
  if (!key) return '未配置';
  return `自定义 · ${key.split(' ')[0]}`;
}

/** 选中某个内置项时的命令。 */
export function presetCommand(preset: AgentPreset): string {
  return preset.command;
}

/** 面板上显示的名字：去掉 ACP 适配器后缀，`deepseek-harness-acp` → `deepseek-harness`。 */
export function agentDisplayName(name: string): string {
  return name.replace(/-acp$/i, '');
}

/**
 * 面板头显示的名字：先认内置项（Codex / Claude Code 这些是用户认得的名字），
 * 自定义命令才退回 agent 自报的名字。
 */
export function agentPaneLabel(command: string, runtimeName: string): string {
  const preset = presetByCommand(command);
  if (preset) return preset.name;
  return agentDisplayName(runtimeName) || agentCommandLabel(command);
}
