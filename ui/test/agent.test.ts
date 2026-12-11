import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// agent.ts 经 state.ts 读 store / window：在导入前垫好最小 DOM 与 Tauri 宿主。
(globalThis as unknown as { window: unknown }).window = {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
};

const {
  addRefs,
  addUserLine,
  agentRuntimeOf,
  agentPaneHTML,
  applyUpdate,
  beginCard,
  cardOf,
  chatHTML,
  clearComposer,
  findHits,
  findOf,
  permissionOf,
  queueTurn,
  runningRequestId,
  setAgentRuntime,
  setPermission,
  setRunningRequestId,
  takeTurn,
  parseSlashCommand,
  dropCommand,
  takeCommand,
  agentReportsCommands,
  slashMatches,
  slashRowsHTML,
  slashTable,
  toggleTool,
  toggleTray,
  trayOf,
  composerOf,
  conversationOf,
  dropRef,
  forgetConversation,
  forgetConversationsExcept,
  setDraft,
} = await import('../src/agent');
const { store } = await import('../src/state');

const PAGE = 'p_agent';

const { makeWorkspace } = await import('../src/workspace');

/** agent 报上来的一份命令表：名字带 `-` 与 `:` 各一条，另有一条带参数提示。 */
const AGENT_COMMANDS = [
  { name: 'code-review', description: '看这批改动' },
  { name: 'handoff', description: '交接给下一段会话', hint: '下一段会话用来干什么' },
  { name: 'mcp:github.create_issue', description: '在 GitHub 上开一条 issue' },
  // 和内置重名：菜单里只留内置那条。
  { name: 'clear', description: 'agent 也想叫这个名字' },
];

/** 一块绑了 agent 的面板：命令表按面板取，所以得真有一页在布局里。 */
function agentPage(command: string): string {
  const ws = makeWorkspace('测试', 'blue', ['/a']);
  const page = ws.pages[0];
  page.kind = 'agent';
  page.path = '';
  page.agent = command;
  store.workspaces = [ws];
  store.wsIndex = 0;
  return page.id;
}
const REQ = 'req_1';

function update(kind: string, text = '', stopReason = '') {
  return applyUpdate({ requestId: REQ, kind, text, stopReason });
}

describe('输入框的草稿与引用', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('引用去重、可以单个移除、发完清空', () => {
    addRefs(PAGE, ['/tmp/a.md', '/tmp/b.pdf']);
    addRefs(PAGE, ['/tmp/a.md']);
    expect(composerOf(PAGE).refs).toEqual(['/tmp/a.md', '/tmp/b.pdf']);

    dropRef(PAGE, '/tmp/a.md');
    expect(composerOf(PAGE).refs).toEqual(['/tmp/b.pdf']);

    setDraft(PAGE, '总结这两页');
    expect(composerOf(PAGE).draft).toBe('总结这两页');

    clearComposer(PAGE);
    expect(composerOf(PAGE)).toEqual({ draft: '', refs: [], command: '', slashOff: false, zoom: false });
  });
});

describe('翻译卡片的状态与流式', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('新卡片是准备中，正文增量累积并进入翻译中', () => {
    const card = beginCard(PAGE, REQ, '翻译 · 报告.pdf', '简体中文');
    expect(card.state).toBe('pending');

    expect(update('chunk', '第三季度')).toBe(PAGE);
    expect(update('chunk', '营收增长')).toBe(PAGE);
    const after = cardOf(REQ)!;
    expect(after.text).toBe('第三季度营收增长');
    expect(after.state).toBe('streaming');
  });

  it('对话卡片正文原样保留，翻译卡片只留译文段', () => {
    const chat = beginCard(PAGE, 'req_chat', '回答', '', 'chat');
    applyUpdate({ requestId: 'req_chat', kind: 'chunk', text: '第一段', stopReason: '' });
    expect(chat.text).toBe('第一段');
    expect(chat.kind).toBe('chat');

    beginCard(PAGE, 'req_tr', '翻译 · 报告.pdf', '简体中文', 'translate', '/tmp/报告.pdf');
    applyUpdate({ requestId: 'req_tr', kind: 'chunk', text: '<src>A</src><dst>甲</dst>', stopReason: '' });
    expect(cardOf('req_tr')!.text).toBe('甲');
    expect(cardOf('req_tr')!.sourcePath).toBe('/tmp/报告.pdf');
  });

  it('思考过程不进卡片、也不要求重绘；工具调用按 id 合并在同一行', () => {
    const card = beginCard(PAGE, REQ, '翻译 · 报告.pdf', '简体中文');
    // null＝没有要重画的东西：整块重绘很贵，看不见的增量不该触发。
    expect(update('thought', '让我先读一下这个文件…')).toBe(null);
    expect(card.text).toBe('');
    expect(card.tools).toHaveLength(0);

    // 同一次工具调用的增量更新：后面的字段补上，前面的不丢。
    applyUpdate({
      requestId: REQ,
      kind: 'tool',
      text: '',
      stopReason: '',
      tool: { id: 'call-1', title: '读取 报告.pdf', kind: 'read', status: 'in_progress', path: '/tmp/报告.pdf' },
    });
    applyUpdate({
      requestId: REQ,
      kind: 'tool',
      text: '',
      stopReason: '',
      tool: { id: 'call-1', status: 'completed', output: '24 页' },
    });
    expect(card.tools).toHaveLength(1);
    expect(card.tools[0]).toMatchObject({
      title: '读取 报告.pdf',
      kind: 'read',
      status: 'completed',
      path: '/tmp/报告.pdf',
      output: '24 页',
    });

    // 另一件工具：新起一行。
    applyUpdate({ requestId: REQ, kind: 'tool', text: '', stopReason: '', tool: { id: 'call-2', title: '跑脚本', kind: 'execute' } });
    expect(card.tools.map((row) => row.id)).toEqual(['call-1', 'call-2']);
    expect(card.state).toBe('streaming');
  });

  it('结束分三种：正常、被取消、被截断', () => {
    const normal = beginCard(PAGE, 'r1', '翻译 · a.pdf', '简体中文');
    applyUpdate({ requestId: 'r1', kind: 'done', text: '', stopReason: 'end_turn' });
    expect(normal.state).toBe('done');
    expect(normal.truncated).toBe(false);

    const stopped = beginCard(PAGE, 'r2', '翻译 · b.pdf', '简体中文');
    applyUpdate({ requestId: 'r2', kind: 'done', text: '', stopReason: 'cancelled' });
    expect(stopped.state).toBe('stopped');

    const cut = beginCard(PAGE, 'r3', '翻译 · c.pdf', '简体中文');
    applyUpdate({ requestId: 'r3', kind: 'done', text: '', stopReason: 'max_tokens' });
    expect(cut.state).toBe('done');
    expect(cut.truncated).toBe(true);
  });

  it('失败保留 agent 的原始错误，不翻译成「翻译失败」', () => {
    const card = beginCard(PAGE, REQ, '翻译 · 报告.pdf', '简体中文');
    update('error', 'auth_required: 请先在终端登录');
    expect(card.state).toBe('failed');
    expect(card.error).toContain('auth_required');
  });

  it('不认识的请求号或事件类型一律不动', () => {
    expect(applyUpdate({ requestId: 'nope', kind: 'chunk', text: 'x', stopReason: '' })).toBeNull();
    beginCard(PAGE, REQ, 't', '');
    expect(update('plan_update', 'x')).toBeNull();
  });

  it('用户提问与卡片按发生顺序交叉排，不是先把话排完', () => {
    addUserLine(PAGE, '第一句');
    beginCard(PAGE, REQ, '回答一', '');
    addUserLine(PAGE, '第二句');
    beginCard(PAGE, 'req_2', '回答二', '');

    expect(conversationOf(PAGE).items.map((item) => item.kind)).toEqual(['line', 'card', 'line', 'card']);

    const html = chatHTML(PAGE);
    const at = (needle: string) => html.indexOf(needle);
    expect(at('第一句')).toBeGreaterThanOrEqual(0);
    expect(at('第一句')).toBeLessThan(at('data-card="req_1"'));
    expect(at('data-card="req_1"')).toBeLessThan(at('第二句'));
    expect(at('第二句')).toBeLessThan(at('data-card="req_2"'));
    expect(conversationOf(PAGE).userClosed).toBe(false);
  });

  it('关掉面板时连会话一起丢', () => {
    beginCard(PAGE, REQ, 't', '');
    forgetConversation(PAGE);
    expect(cardOf(REQ)).toBeUndefined();
    expect(conversationOf(PAGE).items).toHaveLength(0);
  });
});

describe('卡片动作条', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('只留图标：文字进气泡与 aria-label，按钮里不再有字', () => {
    beginCard(PAGE, REQ, '翻译 · 报告.pdf', '简体中文');
    applyUpdate({ requestId: REQ, kind: 'done', text: '季度营收环比增长 12%。', stopReason: 'end_turn' });

    const html = chatHTML(PAGE);
    const acts = html.slice(html.indexOf('class="card-acts"'));

    // 四个按钮，里头只有一枚 svg；文案全在 data-tip / aria-label 上。
    const buttons = acts.match(/<button[\s\S]*?<\/button>/g) ?? [];
    expect(buttons).toHaveLength(4);
    for (const button of buttons) {
      const tag = button.slice(0, button.indexOf('>') + 1);
      expect(tag).toContain('data-tip="');
      expect(tag).toContain('aria-label="');
      expect(button.slice(tag.length)).toMatch(/^<svg[\s\S]*<\/svg><\/button>$/);
    }
    expect(acts).toContain('data-tip="在面板中打开"');
    expect(acts).toContain('data-sub="⌥ 点击开到新面板区"');
    expect(acts).toContain('data-tip="复制"');
    expect(acts).toContain('data-tip="导出"');
    expect(acts).toContain('data-tip="重试"');
  });
});

describe('工具行与授权卡', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('工具行能展开收起', () => {
    beginCard(PAGE, REQ, '回答', '', 'chat');
    applyUpdate({ requestId: REQ, kind: 'tool', text: '', stopReason: '', tool: { id: 'c1', title: '读取 a.md' } });
    toggleTool(REQ, 'c1');
    expect(cardOf(REQ)!.tools[0].open).toBe(true);
    toggleTool(REQ, 'c1');
    expect(cardOf(REQ)!.tools[0].open).toBe(false);
  });

  it('授权卡按选项画按钮，答完就撤；一轮收尾也会撤', () => {
    beginCard(PAGE, REQ, '回答', '', 'chat');
    setPermission(PAGE, {
      agent: 'npx -y @agentclientprotocol/claude-agent-acp',
      permissionId: 'perm_1',
      requestId: REQ,
      title: '写入 报告.zh.md',
      detail: '/tmp/报告.zh.md',
      options: [
        { optionId: 'allow-once', name: '允许一次', kind: 'allow_once' },
        { optionId: 'reject', name: '拒绝', kind: 'reject_once' },
      ],
    });
    // 卡片头这时候读「等你确认」，不是「生成中」。
    const html = chatHTML(PAGE);
    expect(html).toContain('等你确认');
    expect(html).toContain('写入 报告.zh.md');
    expect(html).toContain('data-option="allow-once"');
    expect(html).toContain('data-option="reject"');
    // 允许类做主按钮，拒绝类靠边。
    expect(html).toContain('class="pbtn pri"');
    expect(html).toContain('class="pbtn quiet gap"');

    // 一轮结束时不管答没答都撤掉，避免挂着一张过期的卡。
    applyUpdate({ requestId: REQ, kind: 'done', text: '', stopReason: 'end_turn' });
    expect(permissionOf(PAGE)).toBeNull();
    expect(chatHTML(PAGE)).not.toContain('class="perm"');
  });
});

describe('工具筐', () => {
  beforeEach(() => forgetConversation(PAGE));

  function call(id: string, title: string, kind = 'read', status = 'completed'): void {
    applyUpdate({ requestId: REQ, kind: 'tool', text: '', stopReason: '', tool: { id, title, kind, status } });
  }

  it('一条调用不出筐，两条以上收成一行，默认收起', () => {
    beginCard(PAGE, REQ, '回答', '', 'chat');
    call('c1', '读取 a.md');
    expect(chatHTML(PAGE)).not.toContain('class="tray"');

    call('c2', '运行 python3 x.py', 'execute');
    const html = chatHTML(PAGE);
    expect(html).toContain('class="tray"');
    expect(html).toContain('2 次工具调用');
    expect(html).toContain('读 1 · 运行 1');
    expect(html).toContain('aria-expanded="false"');
    // 收起时不铺行：行是 DOM，流式每重建一次都要白解析一遍。
    expect(html).not.toContain('class="traybody"');
    expect(html).not.toContain('data-toolid=');
  });

  it('点筐头展开、再点收起；筐里的行照样能各自展开', () => {
    beginCard(PAGE, REQ, '回答', '', 'chat');
    call('c1', '读取 a.md');
    call('c2', '读取 b.md');
    expect(trayOf(cardOf(REQ)!.tools)!.count).toBe(2);

    toggleTray(REQ);
    let html = chatHTML(PAGE);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('data-open="1"');
    expect(html).toContain('class="traybody"');
    expect(chatHTML(PAGE)).toContain('data-toolid="c1"');

    toggleTray(REQ);
    html = chatHTML(PAGE);
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('class="traybody"');
  });

  it('筐头写正在跑的那条；都停了只在有失败时点名；bay 工具算「交付」', () => {
    beginCard(PAGE, REQ, '回答', '', 'chat');
    call('c1', '读取 a.md');
    call('c2', '运行 python3 x.py', 'execute', 'in_progress');
    let html = chatHTML(PAGE);
    // 筐头点名正在跑的那条（带转圈）；行收着不铺，所以状态字不在 DOM 里。
    expect(html).toContain('<span class="st"><span class="spin"></span>运行 python3 x.py</span>');
    expect(html).toContain('运行 python3 x.py');

    call('c2', '运行 python3 x.py', 'execute', 'completed');
    // 完成态右侧不写字：mix 后面直接就是 chevron。
    expect(chatHTML(PAGE)).toContain('<span class="mix">读 1 · 运行 1</span><span class="ch">');

    call('c3', '读取 b.md', 'read', 'failed');
    call('c4', 'bay: bay_translation', 'other');
    const tray = trayOf(cardOf(REQ)!.tools)!;
    expect(tray.failed).toBe(1);
    expect(tray.mix).toBe('读 2 · 运行 1 · 交付 1');
    expect(chatHTML(PAGE)).toContain('1 失败');
  });
});

describe('查找与命令表', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('查找按条目跳：一句话、一张卡、一条授权都算', () => {
    addUserLine(PAGE, '把这份报告翻译一下');
    beginCard(PAGE, REQ, '回答', '', 'chat');
    applyUpdate({ requestId: REQ, kind: 'chunk', text: '报告里共有 24 段', stopReason: '' });
    addUserLine(PAGE, '再看附录');
    expect(findHits(PAGE)).toEqual([]);

    findOf(PAGE).query = '报告';
    expect(findHits(PAGE)).toEqual([0, 1]);

    findOf(PAGE).query = '附录';
    expect(findHits(PAGE)).toEqual([2]);

    findOf(PAGE).query = '没有这句';
    expect(findHits(PAGE)).toEqual([]);
  });

  it('命令表只认打了一半的命令：/tr 命中，带参数就收起来', () => {
    expect(slashMatches('/tr').map((command) => command.name)).toEqual(['translate']);
    expect(slashMatches('/').map((command) => command.name)).toEqual(['translate', 'lang', 'clear']);
    expect(slashMatches('/translate ')).toEqual([]);
    expect(slashMatches('翻译这个文件')).toEqual([]);
    expect(slashMatches('/nope')).toEqual([]);
  });

  it('agent 报的命令接在内置三条后面，重名的让给内置', () => {
    const page = agentPage('claude');
    setAgentRuntime('claude', { connected: true, commands: AGENT_COMMANDS });
    expect(slashTable(page).map((command) => command.name)).toEqual([
      'translate',
      'lang',
      'clear',
      'code-review',
      'handoff',
      'mcp:github.create_issue',
    ]);
    // 内置那三条标 Bay，agent 报的标 agent：发送时走哪条路由它决定。
    expect(slashTable(page)[0]).toMatchObject({ from: 'bay' });
    expect(slashTable(page)[3]).toMatchObject({ from: 'agent', hint: undefined });
    expect(slashTable(page)[4]).toMatchObject({ from: 'agent', hint: '下一段会话用来干什么' });
  });

  it('没连上就不带 agent 那份：进程没了，它报的表一起作废', () => {
    const page = agentPage('claude');
    setAgentRuntime('claude', { connected: true, commands: AGENT_COMMANDS });
    setAgentRuntime('claude', { connected: false });
    expect(slashTable(page).map((command) => command.name)).toEqual(['translate', 'lang', 'clear']);
  });

  it('先给名字前缀命中的，再给名字里含的，最后给描述里含的', () => {
    const page = agentPage('claude');
    setAgentRuntime('claude', { connected: true, commands: AGENT_COMMANDS });
    const table = slashTable(page);
    expect(slashMatches('/code', table).map((command) => command.name)).toEqual(['code-review']);
    expect(slashMatches('/mcp', table).map((command) => command.name)).toEqual([
      'mcp:github.create_issue',
    ]);
    // 描述命中：只写了「交接」两个字也找得到 handoff。
    expect(slashMatches('/交接', table).map((command) => command.name)).toEqual(['handoff']);
  });

  it('整张表都铺出来（靠浮层滚动，不截断）；agent 一条没报时也说出来', () => {
    const page = agentPage('claude');
    const many = Array.from({ length: 12 }, (_, index) => ({
      name: `skill-${index}`,
      description: `第 ${index} 个 skill`,
    }));
    setAgentRuntime('claude', { connected: true, commands: many });
    const rows = slashRowsHTML(page, '/');
    // 12 条 + 内置 3 条：全画出来，↑/↓ 才能走到最后一行。
    expect(rows.match(/data-slash=/g)).toHaveLength(15);
    expect(rows).not.toContain('还有');

    setAgentRuntime('claude', { connected: true, commands: [] });
    expect(slashRowsHTML(page, '/')).toContain('没有命令列表，照样可以打 / 命令');
  });

  it('报过命令表才拦下未知命令；一条没报时由 agent 自己认', () => {
    const page = agentPage('claude');
    // 报过：表外的名字发送时要拦（打错的别发出去）。
    setAgentRuntime('claude', { connected: true, commands: AGENT_COMMANDS });
    expect(agentReportsCommands(page)).toBe(true);
    // 没报（DSH 的 ACP 就是这样）：不拦，`/名字` 原样发过去。
    setAgentRuntime('claude', { connected: true, commands: [] });
    expect(agentReportsCommands(page)).toBe(false);
    // 没连上当然不算报过。
    setAgentRuntime('claude', { connected: false });
    expect(agentReportsCommands(page)).toBe(false);
  });
});

describe('命令解析', () => {
  it('命令后面的参数留得住', () => {
    expect(parseSlashCommand('/translate 你好')).toEqual({ name: 'translate', args: '你好' });
    expect(parseSlashCommand('/translate 翻成英文：hello world')).toEqual({
      name: 'translate',
      args: '翻成英文：hello world',
    });
    expect(parseSlashCommand('/lang en')).toEqual({ name: 'lang', args: 'en' });
    expect(parseSlashCommand('/nope x')).toEqual({ name: 'nope', args: 'x' });
  });

  it('光打命令名就是没有参数', () => {
    expect(parseSlashCommand('/translate')).toEqual({ name: 'translate', args: '' });
    expect(parseSlashCommand('/translate ')).toEqual({ name: 'translate', args: '' });
  });

  it('多行原文整段带上，只去掉首尾空白', () => {
    expect(parseSlashCommand('/translate  第一段\n\n第二段  ')).toEqual({
      name: 'translate',
      args: '第一段\n\n第二段',
    });
  });

  it('不是命令就返回空', () => {
    expect(parseSlashCommand('翻译这个文件')).toBeNull();
    expect(parseSlashCommand('/ translate 你好')).toBeNull();
  });
});

describe('命令胶囊', () => {
  beforeEach(() => clearComposer(PAGE));

  it('打全一条认识的命令就提成胶囊，剩下的字当参数', () => {
    setDraft(PAGE, '/translate 你好');
    expect(takeCommand(PAGE)).toBe(true);
    expect(composerOf(PAGE).command).toBe('translate');
    expect(composerOf(PAGE).draft).toBe('你好');
  });

  it('打了一半、或不认识的名字不当命令', () => {
    setDraft(PAGE, '/tra');
    expect(takeCommand(PAGE)).toBe(false);
    setDraft(PAGE, '/nope 你好');
    expect(takeCommand(PAGE)).toBe(false);
    expect(composerOf(PAGE).command).toBe('');
    expect(composerOf(PAGE).draft).toBe('/nope 你好');
  });

  it('已经在胶囊里的命令不会被后面的字再提一次', () => {
    setDraft(PAGE, '/lang');
    expect(takeCommand(PAGE)).toBe(true);
    setDraft(PAGE, '/clear');
    expect(takeCommand(PAGE)).toBe(false);
    expect(composerOf(PAGE).command).toBe('lang');
  });

  it('画成一块带底的标签，退格删掉它时参数留着', () => {
    setDraft(PAGE, '/translate 你好');
    takeCommand(PAGE);
    const html = agentPaneHTML(PAGE, 'Codex', true, 'live', false, '');
    expect(html).toContain('class="ref cmd"');
    expect(html).toContain('data-commanddrop="1"');
    expect(html).toContain('要翻的文字');

    dropCommand(PAGE);
    expect(composerOf(PAGE).command).toBe('');
    expect(composerOf(PAGE).draft).toBe('你好');
    expect(agentPaneHTML(PAGE, 'Codex', true, 'live', false, '')).not.toContain('data-commanddrop');
  });

  it('和正文同一行：坐在输入框前面，不跟引用挤一排', () => {
    setDraft(PAGE, '/translate 你好');
    takeCommand(PAGE);
    addRefs(PAGE, ['/tmp/a.md']);
    const html = agentPaneHTML(PAGE, 'Codex', true, 'live', false, '');
    const refsRow = html.slice(html.indexOf('class="refs"'), html.indexOf('class="cline"'));
    expect(refsRow).toContain('a.md');
    expect(refsRow).not.toContain('ref cmd');
    expect(html.indexOf('class="cline"')).toBeLessThan(html.indexOf('class="ref cmd"'));
    expect(html.indexOf('class="ref cmd"')).toBeLessThan(html.indexOf('data-composer'));
  });
});

describe('输入框放大', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('放大键常驻，放大态多一个类、换向内的图标和一句连按提示', () => {
    const plain = agentPaneHTML(PAGE, 'Codex', true, 'live', false, '');
    expect(plain).toContain('data-zoom');
    expect(plain).not.toContain('class="composer zoom"');
    expect(plain).toContain('放大输入框');
    expect(plain).not.toContain('连按两次');

    composerOf(PAGE).zoom = true;
    const zoomed = agentPaneHTML(PAGE, 'Codex', true, 'live', false, '');
    expect(zoomed).toContain('class="composer zoom"');
    expect(zoomed).toContain('还原输入框');
    expect(zoomed).toContain('放大中：⏎ 连按两次发送');
  });

  it('提示位常驻，空着时不占高度：不放大就没有字', () => {
    const html = agentPaneHTML(PAGE, 'Codex', true, 'live', false, '');
    expect(html).toContain('data-cfhint');
    expect(html).toContain('<span class="cfhint" data-cfhint="' + PAGE + '"></span>');
  });
});

describe('会话配置项的胶囊', () => {
  afterEach(() => setAgentRuntime('claude', { config: [] }));

  it('只印当前值，类别退到悬停提示与菜单第一行', () => {
    const page = agentPage('claude');
    setAgentRuntime('claude', {
      connected: true,
      config: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          kind: 'select',
          current: 'fast',
          options: [{ group: '', value: 'fast', name: 'Default (recommended)' }],
        },
        { id: 'ultracode', name: 'Ultracode', category: 'other', kind: 'boolean', current: 'false', options: [] },
      ],
    });

    const html = agentPaneHTML(page, 'claude', true, 'live', false, '');
    expect(html).toContain('<span class="val">Default (recommended)</span>');
    expect(html).toContain('<span class="val">关</span>');
    // 类别只留在悬停提示里（菜单第一行由 configMenuAt 用同一份 configCategory 写）。
    expect(html).toContain('title="Model"');
    expect(html).toContain('title="Ultracode"');
    expect(html).not.toContain('class="cat"');
    expect(html).not.toContain('>模型<');
  });
});

describe('刷新对话按钮', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('在窗口工具栏上，面板头不再放这一枚', () => {
    expect(agentPaneHTML(PAGE, 'Codex', true, 'live', false, '')).not.toContain('data-agentnew');
    // 置灰的判断还是同一份对话：工具栏从 conversationOf 读「有没有内容」。
    expect(conversationOf(PAGE).items).toHaveLength(0);
    addUserLine(PAGE, '翻译这个文件');
    expect(conversationOf(PAGE).items.length).toBeGreaterThan(0);
  });
});

describe('空态按「设过默认 agent 没」分', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('设过但还没连上：正文不要求再选一次', () => {
    const html = agentPaneHTML(PAGE, 'DeepSeek Harness', true, 'idle', false, '');
    expect(html).not.toContain('选一个 agent');
    expect(html).not.toContain('data-agentswitch');
  });

  it('没设过：给的还是那张选择表', () => {
    const html = agentPaneHTML(PAGE, '未配置', false, 'idle', false, '');
    expect(html).toContain('选一个 agent');
  });
});

describe('会话归属', () => {
  it('只丢掉不在场的会话，关标签不影响还开着的', () => {
    addUserLine('p_gone', '这句跟着标签一起走');
    addUserLine('p_keep', '这句留下');
    forgetConversationsExcept(new Set(['p_keep']));
    expect(conversationOf('p_keep').items).toHaveLength(1);
    expect(conversationOf('p_gone').items).toHaveLength(0);
  });
});

describe('按命令分进程', () => {
  const CLAUDE = 'npx -y @agentclientprotocol/claude-agent-acp';
  const CODEX = 'npx -y @agentclientprotocol/codex-acp';

  it('两条命令各有一份运行期，互不覆盖', () => {
    setAgentRuntime(CLAUDE, { connected: true, name: 'claude', config: [] });
    setAgentRuntime(CODEX, { connected: false, name: 'codex', sessionError: 'auth_required' });

    expect(agentRuntimeOf(CLAUDE).connected).toBe(true);
    expect(agentRuntimeOf(CLAUDE).name).toBe('claude');
    expect(agentRuntimeOf(CODEX).connected).toBe(false);
    expect(agentRuntimeOf(CODEX).sessionError).toBe('auth_required');
    // 后写的那条不会盖掉前一条。
    setAgentRuntime(CODEX, { connected: true, name: 'codex' });
    expect(agentRuntimeOf(CLAUDE).connected).toBe(true);
  });

  it('同一条命令一次只跑一轮，第二块面板排队；不同命令各跑各的', () => {
    const turn = (requestId: string, page: string) => ({ requestId, text: requestId, page });
    queueTurn(CLAUDE, turn('c1', 'pane_a'));
    queueTurn(CLAUDE, turn('c2', 'pane_b'));
    queueTurn(CODEX, turn('x1', 'pane_c'));

    expect(takeTurn(CLAUDE)?.requestId).toBe('c1');
    setRunningRequestId(CLAUDE, 'c1');
    // 同命令还在跑：第二块面板的请求排着，不并行。
    expect(takeTurn(CLAUDE)).toBeUndefined();
    // 另一条命令不受影响。
    expect(takeTurn(CODEX)?.requestId).toBe('x1');
    setRunningRequestId(CODEX, 'x1');
    expect(runningRequestId(CODEX)).toBe('x1');

    // 这一轮收尾，队列接着喂。
    setRunningRequestId(CLAUDE, null);
    expect(takeTurn(CLAUDE)?.requestId).toBe('c2');
    setRunningRequestId(CLAUDE, null);
    setRunningRequestId(CODEX, null);
  });
});
