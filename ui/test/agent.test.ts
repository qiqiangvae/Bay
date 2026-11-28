import { beforeEach, describe, expect, it } from 'vitest';
import {
  addUserLine,
  applyUpdate,
  beginCard,
  cardOf,
  conversationOf,
  forgetConversation,
} from '../src/agent';

const PAGE = 'p_agent';
const REQ = 'req_1';

function update(kind: string, text = '', stopReason = '') {
  return applyUpdate({ requestId: REQ, kind, text, stopReason });
}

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

  it('思考过程不进卡片，工具调用只留最近一次', () => {
    const card = beginCard(PAGE, REQ, '翻译 · 报告.pdf', '简体中文');
    update('thought', '让我先读一下这个文件…');
    expect(card.text).toBe('');
    update('tool', 'Read file');
    expect(card.tool).toBe('Read file');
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

  it('用户提问与卡片在同一个会话里按顺序排', () => {
    addUserLine(PAGE, '翻译这个文件');
    beginCard(PAGE, REQ, '翻译 · 报告.pdf', '简体中文');
    const conv = conversationOf(PAGE);
    expect(conv.lines).toHaveLength(1);
    expect(conv.cards).toHaveLength(1);
    expect(conv.autoOpened).toBe(false);
  });

  it('关掉面板时连会话一起丢', () => {
    beginCard(PAGE, REQ, 't', '');
    forgetConversation(PAGE);
    expect(cardOf(REQ)).toBeUndefined();
    expect(conversationOf(PAGE).cards).toHaveLength(0);
  });
});
