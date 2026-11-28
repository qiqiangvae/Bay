import { describe, expect, it } from 'vitest';
import type { Entry } from '../src/types';
import {
  MAX_BATCH,
  autoOpen,
  batchLabel,
  buildPrompt,
  cacheKey,
  canTranslate,
  canTranslateExt,
  defaultResultView,
  exportName,
  parseSegments,
  tierFor,
  translatedText,
} from '../src/translate';

function entry(over: Partial<Entry> = {}): Entry {
  return {
    name: '报告.pdf',
    path: '/Users/ada/报告.pdf',
    kind: 'file',
    size: 1024,
    mtimeMs: 1000,
    bornMs: 0,
    ext: 'pdf',
    isHidden: false,
    isBundle: false,
    symlinkTarget: null,
    targetIsDir: false,
    readonly: false,
    ...over,
  };
}

describe('可翻译的类型', () => {
  it('文档、表格、网页、电子书与图片都能翻', () => {
    for (const ext of ['pdf', 'docx', 'xlsx', 'html', 'epub', 'png', 'jpeg', 'md', 'txt']) {
      expect(canTranslateExt(ext)).toBe(true);
    }
  });

  it('压缩包、音视频与无扩展名不出现', () => {
    expect(canTranslateExt('zip')).toBe(false);
    expect(canTranslateExt('mp4')).toBe(false);
    expect(canTranslateExt(null)).toBe(false);
    expect(canTranslate(entry({ ext: 'zip', name: 'a.zip' }))).toBe(false);
  });

  it('文件夹不算，扩展名大小写不敏感', () => {
    expect(canTranslate(entry({ kind: 'dir', ext: null }))).toBe(false);
    expect(canTranslateExt('PDF')).toBe(true);
  });
});

describe('缓存与导出名', () => {
  it('缓存键含路径、大小、时间、语言与 agent，任一变化即换键', () => {
    const base = cacheKey('/a.pdf', 10, 100, 'zh-Hans', 'qwen');
    expect(cacheKey('/a.pdf', 10, 100, 'zh-Hans', 'qwen')).toBe(base);
    for (const key of [
      cacheKey('/b.pdf', 10, 100, 'zh-Hans', 'qwen'),
      cacheKey('/a.pdf', 11, 100, 'zh-Hans', 'qwen'),
      cacheKey('/a.pdf', 10, 101, 'zh-Hans', 'qwen'),
      cacheKey('/a.pdf', 10, 100, 'ja', 'qwen'),
      cacheKey('/a.pdf', 10, 100, 'zh-Hans', 'other'),
    ]) {
      expect(key).not.toBe(base);
    }
  });

  it('导出名是 `原名.语言码.md`', () => {
    expect(exportName('报告.pdf', 'zh-Hans')).toBe('报告.zh.md');
    expect(exportName('a.b.docx', 'en')).toBe('a.b.en.md');
    expect(exportName('README', 'ja')).toBe('README.ja.md');
  });

  it('批量标题带数量', () => {
    expect(batchLabel(1)).toBe('翻译');
    expect(batchLabel(3)).toBe('翻译 · 3 个文件');
    expect(MAX_BATCH).toBe(20);
  });
});

describe('对照分档', () => {
  it('按面板宽度分三档，边界值归到下限那一档', () => {
    expect(tierFor(900)).toBe('wide');
    expect(tierFor(640)).toBe('wide');
    expect(tierFor(639)).toBe('mid');
    expect(tierFor(420)).toBe('mid');
    expect(tierFor(419)).toBe('narrow');
    expect(tierFor(320)).toBe('narrow');
  });

  it('宽面板打开时直接落对照，窄面板先看译文', () => {
    expect(defaultResultView(800)).toBe('compare');
    expect(defaultResultView(500)).toBe('translate');
  });
});

describe('完成后要不要自动开面板', () => {
  const base = { entry: 'fixed' as const, stopReason: 'end_turn', hasResultPanel: false, openedThisSession: false, userClosed: false };

  it('固定入口正常结束：没有面板就新开，有就复用', () => {
    expect(autoOpen(base)).toBe('create');
    expect(autoOpen({ ...base, hasResultPanel: true })).toBe('reuse');
  });

  it('对话里手打的请求不弹面板', () => {
    expect(autoOpen({ ...base, entry: 'chat' })).toBe('none');
  });

  it('取消、拒答与截断以外的异常不弹', () => {
    expect(autoOpen({ ...base, stopReason: 'cancelled' })).toBe('none');
    expect(autoOpen({ ...base, stopReason: 'refusal' })).toBe('none');
    // 截断仍是「完成了」，面板要开，只是头里会标一句被截断。
    expect(autoOpen({ ...base, stopReason: 'max_tokens' })).toBe('create');
  });

  it('手动关掉之后不再自动开；一个会话最多自动开一次', () => {
    expect(autoOpen({ ...base, userClosed: true })).toBe('none');
    expect(autoOpen({ ...base, openedThisSession: true })).toBe('none');
    expect(autoOpen({ ...base, openedThisSession: true, hasResultPanel: true })).toBe('reuse');
  });
});

describe('发给 agent 的 prompt 与段对解析', () => {
  it('只给路径与目标语言，并要求按 <src> / <dst> 逐段回', () => {
    const text = buildPrompt('/Users/ada/报告.pdf', 'zh-Hans');
    expect(text).toContain('/Users/ada/报告.pdf');
    expect(text).toContain('简体中文');
    expect(text).toContain('<src>');
    expect(text).toContain('<dst>');
  });

  it('取译文段：只留 <dst> 里的内容，流式中没闭合的段也算', () => {
    expect(translatedText('<src>A</src><dst>甲</dst><src>B</src><dst>乙')).toBe('甲\n\n乙');
    expect(translatedText('<src>A</src><dst>甲</dst>')).toBe('甲');
    // 没守格式就整篇当译文，不当成空。
    expect(translatedText('甲\n\n乙')).toBe('甲\n\n乙');
  });

  it('段对：段数一致才给对照，错位不给', () => {
    const raw = '<src>A</src><dst>甲</dst><src>B</src><dst>乙</dst>';
    expect(parseSegments(raw)).toEqual([{ o: 'A', t: '甲' }, { o: 'B', t: '乙' }]);
    expect(parseSegments('<src>A</src><dst>甲</dst><src>B</src>')).toBeNull();
    expect(parseSegments('只有译文')).toBeNull();
  });
});
