import { beforeEach, describe, expect, it } from 'vitest';

// agent.ts 经 state.ts 读 store / window：在导入前垫好最小 DOM 与 Tauri 宿主。
(globalThis as unknown as { window: unknown }).window = {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } }, invoke: async () => undefined },
};

const {
  addUserLine,
  cardOf,
  chatHTML,
  conversationOf,
  forgetConversation,
  historyItemsOf,
  hydrateHistory,
  setHistoryNotice,
} = await import('../src/agent');

const PAGE = 'p_hist';
const ALIVE = new Set([PAGE]);

function cardOfState(over: Record<string, unknown> = {}) {
  return {
    requestId: 'r1',
    kind: 'chat',
    title: '回答',
    sub: '',
    state: 'done',
    raw: 'done',
    text: 'done',
    tools: [],
    trayOpen: false,
    error: '',
    stopReason: '',
    truncated: false,
    sourcePath: '',
    prompt: '问题',
    startedAt: 1,
    endedAt: 2,
    ...over,
  };
}

describe('对话存档恢复', () => {
  beforeEach(() => forgetConversation(PAGE));

  it('只恢复还活着的面板，死掉的页不去占坑', () => {
    hydrateHistory(
      {
        index: { [PAGE]: { session: 's1' }, p_dead: { session: 's2' } },
        items: {
          [PAGE]: [{ kind: 'line', line: { role: 'user', text: 'hi' } }],
          p_dead: [{ kind: 'line', line: { role: 'user', text: 'x' } }],
        },
      },
      ALIVE,
    );
    expect(conversationOf(PAGE).items).toHaveLength(1);
    expect(conversationOf('p_dead').items).toHaveLength(0);
  });

  it('在跑的卡片恢复成已中断，工具筐一律收起', () => {
    hydrateHistory(
      {
        index: { [PAGE]: { session: 's1' } },
        items: {
          [PAGE]: [
            {
              kind: 'card',
              card: cardOfState({
                state: 'streaming',
                tools: [
                  {
                    id: 't1',
                    title: 'Read',
                    kind: 'read',
                    status: 'in_progress',
                    path: '/tmp/a',
                    output: '',
                    open: true,
                  },
                ],
              }),
            },
          ],
        },
      },
      ALIVE,
    );
    const item = conversationOf(PAGE).items[0];
    if (item.kind !== 'card') throw new Error('应该是卡片');
    expect(item.card.state).toBe('stopped');
    expect(item.card.stopReason).toBe('interrupted');
    expect(item.card.tools[0].open).toBe(false);
    // 卡片进过 requestId 索引：恢复之后还能被流式更新 / 重试找到。
    expect(cardOf('r1')).toBe(item.card);
  });

  it('坏条目跳过，缺字段也不会把面板搞崩', () => {
    hydrateHistory(
      {
        index: { [PAGE]: { session: 's1' } },
        items: {
          [PAGE]: [
            null,
            { nope: 1 },
            { kind: 'card', card: {} },
            { kind: 'line', line: { role: 'agent', text: '还在' } },
          ],
        },
      },
      ALIVE,
    );
    const items = conversationOf(PAGE).items;
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('line');
  });

  it('恢复提示只解释一次：发出下一条消息就收', () => {
    setHistoryNotice(PAGE, { kind: 'restored', count: 3 });
    expect(chatHTML(PAGE)).toContain('已恢复上次会话');
    expect(chatHTML(PAGE)).toContain('轮对话');
    expect(chatHTML(PAGE)).toContain('<b>3</b>');

    addUserLine(PAGE, '接着改');
    expect(chatHTML(PAGE)).not.toContain('已恢复上次会话');
    expect(chatHTML(PAGE)).toContain('接着改');
  });

  it('接不上历史时说清楚模型看不到上文', () => {
    setHistoryNotice(PAGE, { kind: 'degraded' });
    expect(chatHTML(PAGE)).toContain('上面只是记录，不会接着聊');
  });
});

describe('存档的体积上限', () => {
  const PAGE2 = 'p_big';

  beforeEach(() => forgetConversation(PAGE2));

  it('只留最近 200 条，老的丢掉', () => {
    for (let i = 0; i < 250; i += 1) addUserLine(PAGE2, `第 ${i} 句`);
    const items = historyItemsOf(PAGE2);
    expect(items).toHaveLength(200);
    const first = items[0];
    if (first.kind !== 'line') throw new Error('应该是文字行');
    expect(first.line.text).toBe('第 50 句');
  });

  it('工具输出与卡片正文超长时截断，并写明截了多少', () => {
    const longText = 'x'.repeat(200_000);
    hydrateHistory(
      {
        index: { [PAGE2]: { session: 's1' } },
        items: {
          [PAGE2]: [
            {
              kind: 'card',
              card: cardOfState({
                requestId: 'r_big',
                raw: longText,
                text: longText,
                tools: [
                  {
                    id: 't1',
                    title: 'Read',
                    kind: 'read',
                    status: 'completed',
                    path: '/tmp/big',
                    output: 'y'.repeat(50_000),
                    open: true,
                  },
                ],
              }),
            },
          ],
        },
      },
      new Set([PAGE2]),
    );
    const item = historyItemsOf(PAGE2)[0];
    if (item.kind !== 'card') throw new Error('应该是卡片');
    expect(item.card.text.length).toBeLessThan(200_000);
    expect(item.card.text).toContain('存档截断');
    expect(item.card.tools[0].output.length).toBeLessThan(50_000);
    expect(item.card.tools[0].output).toContain('存档截断');
    expect(item.card.tools[0].open).toBe(false);
  });
});
