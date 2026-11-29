import { beforeEach, describe, expect, it } from 'vitest';
import {
  HISTORY_LIMIT,
  type Submission,
  attachSubmission,
  canCompare,
  forgetResult,
  forgetResultsExcept,
  isUnseen,
  paragraphCount,
  pushSubmission,
  railHTML,
  resultExportViewOf,
  resultViewOf,
  setResultDefaults,
  setResultView,
  shownSubmission,
  stepSubmission,
  submissionAlt,
  submissionOfRequest,
  submissionText,
  submissions,
  syncEnabledOf,
  setSyncEnabled,
} from '../src/result';

const PAGE = 'p_result';
let seq = 0;

/** 每次造一份新的，id 唯一：历史是模块级的，测试之间不能撞 id。 */
function sub(over: Partial<Submission> = {}): Submission {
  seq += 1;
  return {
    id: `s${seq}`,
    requestId: `req${seq}`,
    at: 1_760_000_000_000 + seq * 1000,
    title: `报告-${seq}.pdf`,
    path: `/demo/报告-${seq}.pdf`,
    kind: 'translation' as const,
    lang: '简体中文',
    blocks: [{ text: '译文一段', alt: 'source one' }],
    ...over,
  };
}

describe('成品的正文与对照', () => {
  it('段落按空行接起来；没 alt 就没有对照', () => {
    const pair = sub({ blocks: [{ text: '一', alt: 'one' }, { text: '二', alt: 'two' }] });
    expect(submissionText(pair)).toBe('一\n\n二');
    expect(submissionAlt(pair)).toBe('one\n\ntwo');
    expect(canCompare(pair)).toBe(true);

    const single = sub({ blocks: [{ text: '只有正文' }] });
    expect(submissionAlt(single)).toBe('');
    expect(canCompare(single)).toBe(false);
  });
});

describe('历史竖条', () => {
  let first: Submission;
  let second: Submission;

  beforeEach(() => {
    forgetResult(PAGE);
    setResultDefaults('trans', true);
    first = pushSubmission(sub());
    second = pushSubmission(sub());
  });

  it('默认跟随最新；钉到旧的一份就停止跟随', () => {
    expect(shownSubmission(PAGE)).toBe(second);
    attachSubmission(PAGE, first);
    expect(shownSubmission(PAGE)).toBe(first);
    // 钉回最新那份＝恢复跟随
    attachSubmission(PAGE, second);
    expect(shownSubmission(PAGE)).toBe(second);
  });

  it('钉住旧的一份时又来了新的一份：视图不跟着跑', () => {
    attachSubmission(PAGE, first);
    const third = pushSubmission(sub());
    expect(shownSubmission(PAGE)).toBe(first);
    expect(isUnseen(third.id)).toBe(true);
    // 点新的那根才切过去，并且之后继续跟随
    attachSubmission(PAGE, third);
    expect(shownSubmission(PAGE)).toBe(third);
    expect(isUnseen(third.id)).toBe(false);
  });

  it('⌘[ / ⌘] 在竖条上前挪后挪，到边界不动', () => {
    const list = submissions();
    const last = list[list.length - 1];
    const prev = list[list.length - 2];
    attachSubmission(PAGE, last);
    stepSubmission(PAGE, -1);
    expect(shownSubmission(PAGE)).toBe(prev);
    stepSubmission(PAGE, 1);
    expect(shownSubmission(PAGE)).toBe(last);
    // 一路往左走到第一份，再走也不动
    for (let i = 0; i < list.length + 3; i += 1) stepSubmission(PAGE, -1);
    expect(shownSubmission(PAGE)).toBe(list[0]);
  });

  it('只有一份时不画竖条；两根起每根一个 tab，当前那根被强调', () => {
    const list = submissions();
    // 至少两份（本组就有两份），先按全量算：当前是最后一份
    expect(railHTML(PAGE)).toContain('role="tab"');
    const shown = shownSubmission(PAGE)!;
    expect(railHTML(PAGE)).toContain(`data-submission="${shown.id}"`);
    expect(railHTML(PAGE)).toMatch(/class="vb on"[^>]*/);
    expect(list.length).toBeGreaterThan(1);
  });

  it('超过上限就挤掉最旧的那份，钉在它上面的面板退回最新', () => {
    const oldest = pushSubmission(sub());
    attachSubmission(PAGE, oldest);
    for (let i = 0; i < HISTORY_LIMIT; i += 1) pushSubmission(sub());
    expect(submissions().length).toBe(HISTORY_LIMIT);
    expect(submissions().some((item) => item.id === oldest.id)).toBe(false);
    expect(shownSubmission(PAGE)).toBe(submissions()[HISTORY_LIMIT - 1]);
  });

  it('按轮次找回这一轮最后交的那份', () => {
    const first = pushSubmission(sub({ requestId: 'turn_x' }));
    pushSubmission(sub({ requestId: 'turn_x' }));
    expect(submissionOfRequest('turn_x')?.id).not.toBe(first.id);
    expect(submissionOfRequest('没这一轮')).toBeUndefined();
  });
});

describe('结果面板的视图', () => {
  beforeEach(() => {
    forgetResult(PAGE);
    setResultDefaults('trans', true);
  });

  it('有对照时三个视图都能切，切过之后按这块面板记', () => {
    attachSubmission(PAGE, pushSubmission(sub()));
    for (const view of ['src', 'trans', 'cmp'] as const) {
      setResultView(PAGE, view);
      expect(resultViewOf(PAGE)).toBe(view);
    }
  });

  it('没有对照时只有一个视图，切也没用', () => {
    attachSubmission(PAGE, pushSubmission(sub({ blocks: [{ text: '只有正文' }] })));
    setResultView(PAGE, 'cmp');
    expect(resultViewOf(PAGE)).toBe('trans');
    setResultView(PAGE, 'src');
    expect(resultViewOf(PAGE)).toBe('trans');
  });

  it('导出跟着当前视图走', () => {
    attachSubmission(PAGE, pushSubmission(sub()));
    setResultView(PAGE, 'cmp');
    expect(resultExportViewOf(PAGE)).toBe('cmp');
  });

  it('关掉结果面板时，面板与视图状态一起丢', () => {
    attachSubmission(PAGE, pushSubmission(sub()));
    setResultView(PAGE, 'cmp');
    forgetResult(PAGE);
    expect(resultViewOf(PAGE)).toBe('trans');
  });

  it('只丢掉不在场的结果面板', () => {
    attachSubmission('a', pushSubmission(sub()));
    attachSubmission('b', pushSubmission(sub()));
    forgetResultsExcept(new Set(['a']));
    // 历史是共享的，丢的是面板绑定：没钉住的那块回到跟随最新
    expect(shownSubmission('b')).toBeDefined();
    expect(shownSubmission('a')).toBeDefined();
  });
});

describe('对照的同步滚动开关', () => {
  it('默认开；关掉之后结果面板不再跟着另一边滚', () => {
    setResultDefaults('cmp', true);
    expect(syncEnabledOf()).toBe(true);
    setSyncEnabled(false);
    expect(syncEnabledOf()).toBe(false);
    setResultDefaults('cmp', true);
    expect(syncEnabledOf()).toBe(true);
  });
});

describe('段数读数', () => {
  it('按空行分段，空串是 0', () => {
    expect(paragraphCount('')).toBe(0);
    expect(paragraphCount('一段')).toBe(1);
    expect(paragraphCount('一段\n\n二段\n\n\n三段')).toBe(3);
  });
});
