import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  forgetResult,
  forgetResultsExcept,
  paintResult,
  resultDocOf,
  resultViewOf,
  selectPara,
  selectedParaOf,
  setResultDoc,
  setResultView,
} from '../src/result';

const PAGE = 'p_result';

function doc(paragraphs: { o: string; t: string }[] | null = null) {
  return { title: '译文 · 报告.pdf', text: '全文', paragraphs, langLabel: '简体中文', sourcePath: '/a.pdf' };
}

describe('结果面板的文档与视图', () => {
  beforeEach(() => forgetResult(PAGE));

  it('钉出结果时记下文档；没设视图时按宽度给默认（无面板就是译文）', () => {
    setResultDoc(PAGE, doc());
    expect(resultDocOf(PAGE)?.title).toBe('译文 · 报告.pdf');
    // 测试里没有真实面板，宽度取 0，落到「译文」。
    expect(resultViewOf(PAGE)).toBe('translate');
  });

  it('用户可以切到对照，切换会被记住', () => {
    setResultDoc(PAGE, doc([{ o: 'a', t: '甲' }]));
    setResultView(PAGE, 'compare');
    expect(resultViewOf(PAGE)).toBe('compare');
    setResultView(PAGE, 'translate');
    expect(resultViewOf(PAGE)).toBe('translate');
  });

  it('逐段选中只记一个下标，选同一段再点一次就取消', () => {
    setResultDoc(PAGE, doc([{ o: 'a', t: '甲' }, { o: 'b', t: '乙' }]));
    expect(selectedParaOf(PAGE)).toBe(-1);
    selectPara(PAGE, 1);
    expect(selectedParaOf(PAGE)).toBe(1);
    selectPara(PAGE, -1);
    expect(selectedParaOf(PAGE)).toBe(-1);
  });

  it('关掉结果面板时文档、视图与选中一起丢', () => {
    setResultDoc(PAGE, doc());
    setResultView(PAGE, 'compare');
    selectPara(PAGE, 0);
    forgetResult(PAGE);
    expect(resultDocOf(PAGE)).toBeUndefined();
    expect(selectedParaOf(PAGE)).toBe(-1);
    expect(resultViewOf(PAGE)).toBe('translate');
  });
});

describe('结果面板的宽度观察', () => {
  beforeEach(() => forgetResult(PAGE));
  afterEach(() => vi.unstubAllGlobals());

  it('面板 DOM 重画后 observer 换到新节点上，旧的那个断开', () => {
    class FakeObserver {
      static all: FakeObserver[] = [];
      observed: unknown[] = [];
      disconnected = false;
      constructor(_callback: ResizeObserverCallback) {
        FakeObserver.all.push(this);
      }
      observe(target: Element): void {
        this.observed.push(target);
      }
      disconnect(): void {
        this.disconnected = true;
      }
    }

    const box = { innerHTML: '' };
    const paneA = { clientWidth: 640, classList: { remove() {}, add() {} } };
    const paneB = { clientWidth: 420, classList: { remove() {}, add() {} } };
    let pane: unknown = paneA;
    vi.stubGlobal('document', {
      querySelector: (selector: string) =>
        selector.startsWith('.result-body') ? box : selector.startsWith('.pane') ? pane : null,
    });
    vi.stubGlobal('ResizeObserver', FakeObserver);
    setResultDoc(PAGE, doc([{ o: 'a', t: '甲' }]));

    paintResult(PAGE);
    expect(FakeObserver.all.length).toBe(1);
    expect(FakeObserver.all[0].observed).toEqual([paneA]);

    // 面板被整块重画：新节点必须重新挂上观察，否则档位不跟着宽度变。
    pane = paneB;
    paintResult(PAGE);
    expect(FakeObserver.all.length).toBe(2);
    expect(FakeObserver.all[0].disconnected).toBe(true);
    expect(FakeObserver.all[1].observed).toEqual([paneB]);
  });

  it('只丢掉不在场的结果面板', () => {
    setResultDoc('p_gone', doc());
    setResultDoc('p_keep', doc());
    forgetResultsExcept(new Set(['p_keep']));
    expect(resultDocOf('p_gone')).toBeUndefined();
    expect(resultDocOf('p_keep')?.title).toBe('译文 · 报告.pdf');
  });
});
