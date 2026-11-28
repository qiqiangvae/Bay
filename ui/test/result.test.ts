import { beforeEach, describe, expect, it } from 'vitest';
import {
  forgetResult,
  forgetResultsExcept,
  paragraphCount,
  resultDocOf,
  resultExportViewOf,
  resultViewOf,
  setResultDefaults,
  setResultDoc,
  setResultView,
  syncEnabledOf,
  setSyncEnabled,
} from '../src/result';

const PAGE = 'p_result';

function doc(over: Partial<Parameters<typeof setResultDoc>[1]> = {}) {
  return {
    title: '译文: 报告.pdf',
    target: '全文',
    source: 'source text',
    langLabel: '简体中文',
    sourcePath: '/a.pdf',
    ...over,
  };
}

describe('结果面板的文档与视图', () => {
  beforeEach(() => {
    forgetResult(PAGE);
    setResultDefaults('trans', true);
  });

  it('钉出结果时记下身份；没切过视图就按设置的默认视图', () => {
    setResultDoc(PAGE, doc());
    expect(resultDocOf(PAGE)?.title).toBe('译文: 报告.pdf');
    expect(resultViewOf(PAGE)).toBe('trans');

    setResultDefaults('cmp', true);
    forgetResult(PAGE);
    setResultDoc(PAGE, doc());
    expect(resultViewOf(PAGE)).toBe('cmp');
  });

  it('三个视图都能切，切过之后按这块面板记', () => {
    setResultDoc(PAGE, doc());
    for (const view of ['src', 'trans', 'cmp'] as const) {
      setResultView(PAGE, view);
      expect(resultViewOf(PAGE)).toBe(view);
    }
  });

  it('没有原文时原文与对照都不成立，退回译文——不给点了没用的按钮', () => {
    setResultDoc(PAGE, doc({ source: '' }));
    setResultView(PAGE, 'cmp');
    expect(resultViewOf(PAGE)).toBe('trans');
    setResultView(PAGE, 'src');
    expect(resultViewOf(PAGE)).toBe('trans');
  });

  it('导出跟着当前视图走', () => {
    setResultDoc(PAGE, doc());
    setResultView(PAGE, 'cmp');
    expect(resultExportViewOf(PAGE)).toBe('cmp');
  });

  it('关掉结果面板时文档、视图一起丢', () => {
    setResultDoc(PAGE, doc());
    setResultView(PAGE, 'cmp');
    forgetResult(PAGE);
    expect(resultDocOf(PAGE)).toBeUndefined();
    expect(resultViewOf(PAGE)).toBe('trans');
  });

  it('只留下还在场的结果', () => {
    setResultDoc('a', doc());
    setResultDoc('b', doc());
    forgetResultsExcept(new Set(['a']));
    expect(resultDocOf('a')).toBeDefined();
    expect(resultDocOf('b')).toBeUndefined();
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
