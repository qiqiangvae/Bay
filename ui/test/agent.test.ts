import { beforeEach, describe, expect, it } from 'vitest';
import {
  addRefs,
  addUserLine,
  applyUpdate,
  beginCard,
  cardOf,
  chatHTML,
  clearComposer,
  composerOf,
  conversationOf,
  dropRef,
  forgetConversation,
  forgetConversationsExcept,
  setDraft,
} from '../src/agent';

const PAGE = 'p_agent';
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
    expect(composerOf(PAGE)).toEqual({ draft: '', refs: [] });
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
    expect(conversationOf(PAGE).autoOpened).toBe(false);
  });

  it('关掉面板时连会话一起丢', () => {
    beginCard(PAGE, REQ, 't', '');
    forgetConversation(PAGE);
    expect(cardOf(REQ)).toBeUndefined();
    expect(conversationOf(PAGE).items).toHaveLength(0);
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
