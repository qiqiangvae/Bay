import { describe, expect, it } from 'vitest';
import type { Entry } from '../src/types';
import {
  MAX_BATCH,
  autoOpen,
  batchLabel,
  blocksFromRaw,
  buildPrompt,
  cacheKey,
  canTranslate,
  canTranslateExt,
  compareMarkdown,
  TRANSLATE_RULES,
  exportName,
  hasTranslatedBlocks,
  sessionTitle,
  sourceText,
  splitBlocks,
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
      cacheKey('/a.pdf', 10, 100, 'zh-Hans', 'qwen', '改了规则'),
    ]) {
      expect(key).not.toBe(base);
    }
  });

  it('导出名是 `原名.语言码.md`', () => {
    expect(exportName('报告.pdf', 'zh-Hans')).toBe('报告.zh.md');
    expect(exportName('a.b.docx', 'en')).toBe('a.b.en.md');
    expect(exportName('README', 'ja')).toBe('README.ja.md');
  });

  it('只有打了 <dst> 的正文才算译文，普通回答不算', () => {
    expect(hasTranslatedBlocks('甲\n\n乙')).toBe(false);
    expect(hasTranslatedBlocks('<dst>甲</dst>')).toBe(true);
  });

  it('批量标题带数量', () => {
    expect(batchLabel(1)).toBe('译文');
    expect(batchLabel(3)).toBe('翻译 · 3 个文件');
    expect(MAX_BATCH).toBe(20);
  });
});

describe('完成后要不要自动开面板', () => {
  const base = { stopReason: 'end_turn' as const, hasResultPanel: false, userClosed: false };

  it('正常结束：没有面板就新开，有就复用', () => {
    expect(autoOpen(base)).toBe('create');
    expect(autoOpen({ ...base, hasResultPanel: true })).toBe('reuse');
  });

  it('取消与拒答不弹；截断仍算完成', () => {
    expect(autoOpen({ ...base, stopReason: 'cancelled' })).toBe('none');
    expect(autoOpen({ ...base, stopReason: 'refusal' })).toBe('none');
    // 截断仍是「完成了」，面板要开，只是头里会标一句被截断。
    expect(autoOpen({ ...base, stopReason: 'max_tokens' })).toBe('create');
  });

  it('手动关掉之后不再自动开', () => {
    expect(autoOpen({ ...base, userClosed: true })).toBe('none');
  });
});

describe('发给 agent 的 prompt 与段对解析', () => {
  it('每轮只发一行：目标语言 + 要翻的文件', () => {
    expect(buildPrompt('/Users/ada/报告.pdf', 'zh-Hans')).toBe('翻成简体中文：/Users/ada/报告.pdf');
    expect(buildPrompt('/Users/ada/a.md', 'en')).toBe('翻成英语：/Users/ada/a.md');
  });

  it('规则不在那条消息里：内置规则点名工具、要搜、留标签兜底', () => {
    // 规则进了系统提示词，消息只剩一行；两条接缝各自测。
    expect(TRANSLATE_RULES).not.toContain('{path}');
    expect(TRANSLATE_RULES).toContain('bay_translation');
    expect(TRANSLATE_RULES).toContain('ToolSearch');
    expect(TRANSLATE_RULES).toContain('<src>');
    expect(TRANSLATE_RULES).toContain('<dst>');
    // 原语言等于目标语言时统一改翻简体中文
    expect(TRANSLATE_RULES).toContain('原语言等于目标语言');
  });

  it('兜底切段：<src>/<dst> 配成一对，dst 是译文、src 是原文', () => {
    expect(blocksFromRaw('<src>A</src><dst>甲</dst><src>B</src><dst>乙</dst>')).toEqual([
      { dst: '甲', src: 'A' },
      { dst: '乙', src: 'B' },
    ]);
    // 没有原文的那段就没有 alt，对照退回单栏
    expect(blocksFromRaw('<dst>甲</dst><src>B</src><dst>乙</dst>')).toEqual([
      { dst: '甲' },
      { dst: '乙', src: 'B' },
    ]);
    // 流式中没闭合的最后一段也算
    expect(blocksFromRaw('<src>A</src><dst>甲')).toEqual([{ dst: '甲', src: 'A' }]);
  });

  it('兜底切段：模型没守格式就整篇一段，标签不外泄', () => {
    expect(blocksFromRaw('甲\n\n乙')).toEqual([{ dst: '甲\n\n乙' }]);
    expect(blocksFromRaw('<src>A</src>')).toEqual([{ dst: 'A' }]);
    expect(blocksFromRaw('   ')).toEqual([]);
  });

  it('取译文段：只留 <dst> 里的内容，流式中没闭合的段也算', () => {
    expect(translatedText('<src>A</src><dst>甲</dst><src>B</src><dst>乙')).toBe('甲\n\n乙');
    expect(translatedText('<src>A</src><dst>甲</dst>')).toBe('甲');
    // 没守格式就整篇当译文，不当成空。
    expect(translatedText('甲\n\n乙')).toBe('甲\n\n乙');
  });

  it('原文块：只留 <src> 的内容，流式中没闭合的也算', () => {
    expect(sourceText('<src>A</src><dst>甲</dst><src>B</src>')).toBe('A\n\nB');
    expect(sourceText('只有译文')).toBe('');
    expect(sourceText('<src>未闭合')).toBe('未闭合');
  });

  it('两块一起取：原文对不上段数也照给，不再要求一一配对', () => {
    const raw = '<src>A</src><dst>甲</dst><src>B</src><dst>乙</dst>';
    expect(splitBlocks(raw)).toEqual({ source: 'A\n\nB', target: '甲\n\n乙' });
    // 少两段也能各自成块：对照不再依赖段数一致。
    expect(splitBlocks('<src>A</src><dst>甲</dst><src>B</src>')).toEqual({ source: 'A\n\nB', target: '甲' });
  });

  it('没守格式时标签不外泄', () => {
    expect(translatedText('<src>A</src>')).toBe('A');
    expect(translatedText('<dst>甲')).toBe('甲');
    expect(translatedText('没有任何标签的整篇')).toBe('没有任何标签的整篇');
  });
});

describe('导出对照', () => {
  it('配对直接取 blocks：原文段 + 引用块译文交替', () => {
    const md = compareMarkdown([
      { dst: '甲', src: 'A' },
      { dst: '乙', src: 'B\nB2' },
    ]);
    expect(md).toBe('A\n\n> 甲\n\nB\nB2\n\n> 乙\n');
  });

  it('某段没原文就只出那一段译文，顺序不变', () => {
    expect(compareMarkdown([{ dst: '甲', src: 'A' }, { dst: '乙' }])).toBe('A\n\n> 甲\n\n乙\n');
  });

  it('一段原文都没有时就是纯译文，空段丢掉', () => {
    expect(compareMarkdown([{ dst: '甲' }, { dst: '  ' }, { dst: '乙' }])).toBe('甲\n\n乙\n');
    expect(compareMarkdown([])).toBe('');
  });
});

describe('会话标题', () => {
  it('取第一条指令的前 16 个字，超出补省略号', () => {
    expect(sessionTitle('翻译这个文件')).toBe('翻译这个文件');
    expect(sessionTitle('第一行\n第二行')).toBe('第一行');
    expect(sessionTitle('把报告里的商户服务章节翻成简体中文，术语按 GLOSSARY 统一')).toBe('把报告里的商户服务章节翻成简体中…');
  });

  it('空指令给「新会话」，markdown 标记不进标题', () => {
    expect(sessionTitle('')).toBe('新会话');
    expect(sessionTitle('   \n  ')).toBe('新会话');
    expect(sessionTitle('**重点** `code`')).toBe('重点 code');
    expect(sessionTitle('- 列表项')).toBe('列表项');
  });
});
