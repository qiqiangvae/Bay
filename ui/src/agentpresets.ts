/**
 * 内置 agent 列表：四个 ACP 实现各一条启动命令，剩下的一律走「自定义命令」。
 * 应用只会 `sh -c "<command>"` 起子进程、走 stdio 说 ACP，所以这里只存命令字符串。
 *
 * 这里也负责回答两个问题：本机装没装（`agent_probe`，几十毫秒、不起进程），
 * 以及「当前这个能不能连上」（看运行时握手结果）。两者的说法汇总在 agentRowState 里，
 * 设置页和面板空态共用同一条行渲染。
 */
import { esc } from './format';
import { t } from './i18n';
import { ipc, type AgentProbe } from './ipc';

export type AgentPresetId = 'codex' | 'claude' | 'dsh' | 'opencode';

export type AgentPreset = {
  id: AgentPresetId;
  name: string;
  /** 直接交给 `sh -c` 的命令。 */
  command: string;
  /** 设置页那一行的小字：装什么、坑在哪。 */
  note: string;
  /**
   * 这条命令怎么落地：
   * - `npx`：包由 npx 首次运行时自己下到 npm 缓存，用户不需要装；
   * - `local`：本机 CLI，用户必须自己装，Bay 只给可复制的安装命令。
   */
  kind: 'npx' | 'local';
  /** 本机没找到时给用户复制的安装命令；`npx` 型没有这一项。 */
  install?: string;
  /** 这个 agent 要在终端登录时给的那条命令（只有写预设的人知道它长什么样）。 */
  login?: string;
};

export const AGENT_PRESETS: AgentPreset[] = [
  {
    id: 'codex',
    name: 'Codex',
    command: 'npx -y @agentclientprotocol/codex-acp',
    note: '首次使用要下载，可能要等一两分钟。',
    kind: 'npx',
  },
  {
    id: 'claude',
    name: 'Claude Code',
    command: 'npx -y @agentclientprotocol/claude-agent-acp',
    note: '需要 Node 22 以上；登录要到终端里做。',
    kind: 'npx',
    login: 'claude /login',
  },
  {
    id: 'dsh',
    name: 'DeepSeek Harness',
    command: 'dsh acp',
    note: '先配置好模型服务，否则连不上。',
    kind: 'local',
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    command: 'opencode acp',
    note: '先在本机登录一次。',
    kind: 'local',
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
  if (!key) return t('未配置');
  return t('自定义 · {word}', { word: key.split(' ')[0] });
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

/** 一条命令在本机的落地情况。「能不能用」不在这里——那要真握手。 */
export type AgentAvailability =
  | { state: 'unknown' }
  /** PATH 上没有它；`needsNode` 说明缺的是 Node 而不是它自己。 */
  | { state: 'missing'; needsNode: boolean }
  /** npx 型：命令在，包首次运行时才下载。`node` 是 node 的版本输出。 */
  | { state: 'downloads'; node: string }
  /** 本机 CLI：落在哪个绝对路径。 */
  | { state: 'installed'; resolved: string };

/** 纯函数，方便测：给一批探测结果，回答这条命令在哪一档。 */
export function availabilityOf(command: string, probes: AgentProbe[]): AgentAvailability {
  const key = norm(command);
  if (!key) return { state: 'unknown' };
  const probe = probes.find((item) => norm(item.command) === key);
  if (!probe) return { state: 'unknown' };
  const preset = presetByCommand(command);
  if (!probe.resolved) return { state: 'missing', needsNode: preset?.kind === 'npx' };
  // 自定义命令按本机 CLI 算：没有「包里自带、首次运行再下」这回事。
  if (preset?.kind === 'npx') return { state: 'downloads', node: probe.node };
  return { state: 'installed', resolved: probe.resolved };
}

/** 开关亮着的那个 agent 的运行时握手结果；其余行只看本机探测。 */
export type AgentLink = { connected: boolean; connecting: boolean; sessionError: string; error: string };

/**
 * 一行的说法。点与词一一对应：实心绿＝能跑完，空心 accent＝要你去做一步，
 * 实心灰＝有但还没连，空心灰＝本机没有，实心红＝坏了。
 * `detail` 是「证据」列：路径 / Node 版本 / 登录命令 / 报错首行，只放一行。
 */
export type AgentRowState = {
  word: string;
  mark: '' | 'ok' | 'off' | 'warn' | 'bad';
  detail: string;
  /** 证据是报错，要标红。 */
  err: boolean;
  /** 本机没有（还在探测也算）：开关按不下去。 */
  locked: boolean;
};

const firstLine = (text: string): string => text.trim().split('\n')[0] ?? '';

/**
 * 状态词是中文源文案（封闭枚举），翻成当前界面语言只在渲染时做。
 * 设置页与面板头菜单都走这一处，别在调用点各包一层 `t()`。
 */
export function agentStateText(word: string): string {
  return t(word);
}

/** 面板头菜单一行右侧的说法：共享这条命令的面板会被一起牵连，先说清。 */
export function agentMenuHint(word: string, shared: number, name: string): string {
  const text = agentStateText(word);
  return shared
    ? t('{word} · 另外 {n} 块面板也用 {name}，会一起断开', { word: text, n: shared, name })
    : text;
}

/** 纯函数，方便测：这条命令在这一行该说什么。 */
export function agentRowState(
  command: string,
  current: boolean,
  link: AgentLink,
  probes: AgentProbe[],
): AgentRowState {
  const availability = availabilityOf(command, probes);
  const install = (): AgentRowState => {
    switch (availability.state) {
      case 'unknown':
        return { word: '探测中', mark: 'off', detail: '', err: false, locked: true };
      case 'missing':
        return {
          word: '本机没找到',
          mark: 'off',
          detail: availability.needsNode ? t('缺 Node') : '',
          err: false,
          locked: true,
        };
      case 'downloads':
        return {
          word: '首次使用会下载',
          mark: '',
          detail: availability.node ? `Node ${availability.node.replace(/^v/, '')}` : '',
          err: false,
          locked: false,
        };
      case 'installed':
        return { word: '已装', mark: '', detail: availability.resolved, err: false, locked: false };
    }
  };
  if (!current) return install();
  if (link.connecting) return { ...install(), word: '连接中…', locked: false };
  if (link.connected && link.sessionError) {
    // 握手通了、建会话失败：多半是没登录。登录命令只有预设知道，别猜。
    return {
      word: '需登录',
      mark: 'warn',
      detail: presetByCommand(command)?.login || firstLine(link.sessionError),
      err: false,
      locked: false,
    };
  }
  if (link.connected) return { word: '可用', mark: 'ok', detail: install().detail, err: false, locked: false };
  if (link.error) {
    return { word: '连不上', mark: 'bad', detail: firstLine(link.error), err: true, locked: false };
  }
  return install();
}

/**
 * 一行：名称 ｜ 证据 ｜ 状态 ｜ 开关。开关就是「用它」——同一时刻只有一行为真。
 * 设置页与面板空态都调它，别各写一份。
 */
export function agentRowHTML(preset: AgentPreset, current: boolean, link: AgentLink): string {
  const state = agentRowState(preset.command, current, link, probes);
  const copy = (text: string | undefined, label: string): string =>
    text ? `<button class="linkbtn" data-agentcopy="${esc(text)}">${label}</button>` : '';
  let action = '';
  if (state.err) action = `<button class="linkbtn" data-agentretry="1">${t('重试')}</button>`;
  else if (state.word === '需登录') action = copy(preset.login, t('登录命令'));
  else if (state.locked) action = copy(preset.install, t('安装命令'));
  const detail = state.detail ? ` title="${esc(state.detail)}"` : '';
  return (
    `<div class="agentrow${current ? ' on' : ''}">` +
    `<span class="nm">${esc(preset.name)}</span>` +
    `<span class="ev${state.err ? ' err' : ''}"${detail}><span class="t">${esc(state.detail)}</span>${action}</span>` +
    `<span class="stcol"><span class="st"><span class="adot ${state.mark}"></span>${esc(agentStateText(state.word))}</span></span>` +
    `<button class="switch${current ? ' on' : ''}" role="switch" aria-checked="${current}"` +
    ` aria-label="${esc(t('用 {name}', { name: preset.name }))}" data-agentswitch="${preset.id}"${state.locked ? ' disabled' : ''}></button>` +
    `</div>`
  );
}

let probes: AgentProbe[] = [];
let probing: Promise<AgentProbe[]> | null = null;
/** 上一次探测为什么没成；空串＝没失败。失败必须说出来，别让界面一直「正在探测…」。 */
let probeError = '';

/** 上一次探测的结果；还没探过就是空数组（界面据此显示「正在探测」）。 */
export function agentProbes(): AgentProbe[] {
  return probes;
}

/** 上一次探测的失败原因；空串＝没失败。老进程里没有 `agent_probe` 时就是它。 */
export function agentProbeError(): string {
  return probeError;
}

/**
 * 没有结果时才去探：进设置、开面板都调它。
 * 失败过就不再自动重试——按钮在那儿，用户点了才再试，免得一路戳一个坏掉的命令。
 */
export function ensureAgentProbes(extra: string[] = []): Promise<AgentProbe[]> {
  if (probes.length || probeError) return Promise.resolve(probes);
  return refreshAgentProbes(extra);
}

/**
 * 探一遍「装了没」。一次 shell 查完所有首 token，几十毫秒、不联网、不起 agent。
 * `refresh` 丢掉 PATH 缓存重探——装完 agent 再验证走的就是这条路。
 * `extra` 是自定义命令：内置项之外，选中的那条也要查。
 */
export function refreshAgentProbes(extra: string[] = [], refresh = false): Promise<AgentProbe[]> {
  if (refresh) probing = null;
  if (probing) return probing;
  const commands: string[] = [];
  for (const command of [...AGENT_PRESETS.map((preset) => preset.command), ...extra]) {
    const key = norm(command);
    if (key && !commands.some((item) => norm(item) === key)) commands.push(key);
  }
  probeError = '';
  probing = ipc
    .agentProbe(commands, refresh)
    .then((results) => {
      // 回了个空（重载中）：保留上一次的结果，别把界面打成「探测中」。
      if (Array.isArray(results)) probes = results;
      return probes;
    })
    .catch((error: unknown) => {
      // 后端没有这个命令（比如热重载进来的新界面配着旧进程）也会走到这里：
      // 留在「正在探测…」是最差的答案，把原因摆出来。
      probeError = error instanceof Error ? error.message : String(error);
      console.warn('[agent] 探测失败：', probeError);
      return probes;
    })
    .finally(() => {
      probing = null;
    });
  return probing;
}
