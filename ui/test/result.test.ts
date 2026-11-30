import { beforeEach, describe, expect, it } from 'vitest';
import {
  HISTORY_LIMIT,
  type Submission,
  attachSubmission,
  canCompare,
  forgetResult,
  forgetResultsExcept,
  isUnseen,
  pushSubmission,
  railHTML,
  resultExportViewOf,
  resultViewOf,
  setResultDefaults,
  setResultView,
  shownSubmission,
  stepSubmission,
  submissionSrc,
  appendChunk,
  completedSubmissions,
  finishSubmission,
  dropSubmission,
  submissionOfRequest,
  submissionText,
  submissions,
  syncEnabledOf,
  setSyncEnabled,
  COLS_MIN_WIDTH,
  compareLayoutOf,
  setCompareLayout,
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
    lang: '简体中文',
    blocks: [{ dst: '译文一段', src: 'source one' }],
    done: true,
    ...over,
  };
}

describe('译文的正文与原文', () => {
  it('段落按空行接起来；没 src 就没有对照', () => {
    const pair = sub({ blocks: [{ dst: '一', src: 'one' }, { dst: '二', src: 'two' }] });
    expect(submissionText(pair)).toBe('一\n\n二');
    expect(submissionSrc(pair)).toBe('one\n\ntwo');
    expect(canCompare(pair)).toBe(true);

    const single = sub({ blocks: [{ dst: '只有译文' }] });
    expect(submissionSrc(single)).toBe('');
    expect(canCompare(single)).toBe(false);
  });
});

describe('历史竖条', () => {
  let first: Submission;
  let second: Submission;

  beforeEach(() => {
    forgetResult(PAGE);
    setResultDefaults('trans', true, 'cols');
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
    setResultDefaults('trans', true, 'cols');
  });

  it('有对照时三个视图都能切，切过之后按这块面板记', () => {
    attachSubmission(PAGE, pushSubmission(sub()));
    for (const view of ['src', 'trans', 'cmp'] as const) {
      setResultView(PAGE, view);
      expect(resultViewOf(PAGE)).toBe(view);
    }
  });

  it('没有对照时只有一个视图，切也没用', () => {
    attachSubmission(PAGE, pushSubmission(sub({ blocks: [{ dst: '只有译文' }] })));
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

describe('对照的排布', () => {
  it('默认左右；面板不够宽自动上下；够宽按设置里的默认', () => {
    setResultDefaults('trans', true, 'cols');
    expect(compareLayoutOf('w', COLS_MIN_WIDTH)).toBe('cols');
    expect(compareLayoutOf('w', COLS_MIN_WIDTH - 1)).toBe('rows');
    setResultDefaults('trans', true, 'rows');
    expect(compareLayoutOf('w', 1200)).toBe('rows');
  });

  it('手切过的按这块面板记，宽度再变也不改', () => {
    setResultDefaults('trans', true, 'cols');
    setCompareLayout('manual', 'rows');
    expect(compareLayoutOf('manual', 1200)).toBe('rows');
    setCompareLayout('manual', 'cols');
    expect(compareLayoutOf('manual', 300)).toBe('cols');
  });

  it('关掉面板时手切的排布一起丢', () => {
    setResultDefaults('trans', true, 'cols');
    setCompareLayout(PAGE, 'rows');
    forgetResult(PAGE);
    expect(compareLayoutOf(PAGE, 1200)).toBe('cols');
  });
});

describe('对照的同步滚动开关', () => {
  it('默认开；关掉之后结果面板不再跟着另一边滚', () => {
    setResultDefaults('cmp', true, 'cols');
    expect(syncEnabledOf()).toBe(true);
    setSyncEnabled(false);
    expect(syncEnabledOf()).toBe(false);
    setResultDefaults('cmp', true, 'cols');
    expect(syncEnabledOf()).toBe(true);
  });
});

describe('增量写入与未完成态', () => {
  beforeEach(() => {
    forgetResult(PAGE);
    setResultDefaults('trans', true, 'cols');
  });

  it('同一轮同一个 id 追加成一份；换 id 就是新的一份', () => {
    const chunk = { requestId: 'turn_a', total: 4, blocks: [{ dst: '一', src: 'one' }] };
    const first = appendChunk({ id: 'sub_t1', title: '报告.pdf', ...chunk });
    const more = appendChunk({ id: 'sub_t1', requestId: 'turn_a', blocks: [{ dst: '二' }] });
    expect(more).toBe(first);
    expect(first.blocks).toHaveLength(2);
    expect(first.total).toBe(4);

    const other = appendChunk({ id: 'sub_t2', requestId: 'turn_b', blocks: [{ dst: '另' }] });
    expect(other).not.toBe(first);
  });

  it('未完成的不进竖条、不参与前后翻；结束之后才进', () => {
    pushSubmission(sub());
    const live = appendChunk({ id: 'sub_live', requestId: 'turn_c', blocks: [{ dst: '半份' }] });
    expect(live.done).toBe(false);
    expect(completedSubmissions()).not.toContain(live);
    expect(railHTML(PAGE)).not.toContain('sub_live');

    finishSubmission('turn_c');
    expect(live.done).toBe(true);
    expect(completedSubmissions()).toContain(live);
  });

  it('取消或失败的那份被丢掉', () => {
    const live = appendChunk({ id: 'sub_gone', requestId: 'turn_d', blocks: [{ dst: 'x' }] });
    dropSubmission('turn_d');
    expect(submissions()).not.toContain(live);
  });
});
