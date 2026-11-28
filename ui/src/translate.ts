import type { Entry } from './types';

/**
 * 翻译这条固定入口的纯逻辑：哪些条目能翻、缓存键怎么算、导出叫什么名字、
 * 对照按面板宽度分到哪一档、以及「完成后要不要自动开面板」。
 * 会话与 IPC 不在这里（见 agent 面板的渲染与 main.ts 的编排）。
 */

/** 目标语言：设置里选一个，`翻译为 ▸` 临时覆盖一次。 */
export const TRANSLATE_LANGS = ['zh-Hans', 'zh-Hant', 'en', 'ja', 'ko', 'fr', 'de'] as const;
export type TranslateLang = (typeof TRANSLATE_LANGS)[number];

export const LANG_LABEL: Record<TranslateLang, string> = {
  'zh-Hans': '简体中文',
  'zh-Hant': '繁体中文',
  en: '英语',
  ja: '日语',
  ko: '韩语',
  fr: '法语',
  de: '德语',
};

/** 导出文件名里用的语言码。 */
export const LANG_CODE: Record<TranslateLang, string> = {
  'zh-Hans': 'zh',
  'zh-Hant': 'zh-Hant',
  en: 'en',
  ja: 'ja',
  ko: 'ko',
  fr: 'fr',
  de: 'de',
};

/**
 * 能翻的类型白名单。图片交给 agent 先 OCR 再译；压缩包、音视频不在里面——
 * 不在白名单的条目连菜单项都不出现，免得点了才发现不支持。
 */
const TRANSLATABLE_EXTS = new Set([
  'txt', 'md', 'markdown', 'rst', 'rtf',
  'pdf', 'doc', 'docx', 'odt', 'pages',
  'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'key',
  'html', 'htm', 'xml', 'json', 'yaml', 'yml', 'epub',
  'png', 'jpg', 'jpeg', 'heic', 'tif', 'tiff', 'webp',
]);

export function canTranslateExt(ext: string | null): boolean {
  return ext !== null && TRANSLATABLE_EXTS.has(ext.toLowerCase());
}

export function canTranslate(entry: Entry): boolean {
  if (entry.kind === 'dir') return false;
  return canTranslateExt(entry.ext);
}

/** 一次最多翻多少个：超了让人收窄，而不是静默排队几百个任务。 */
export const MAX_BATCH = 20;

/** 缓存键：路径 + size + mtime + 目标语言 + agent；任一变化即失效。只在本次运行内有效。 */
export function cacheKey(path: string, size: number, mtimeMs: number, lang: TranslateLang, agent: string): string {
  return `${path}|${size}|${mtimeMs}|${lang}|${agent}`;
}

/**
 * 导出名：`报告.pdf` → `报告.zh.md`。译文一律落成 markdown——
 * 标点、段落、标题都是它比纯文本更能保住的，源扩展名对译文没有意义。
 */
export function exportName(sourceName: string, lang: TranslateLang): string {
  const dot = sourceName.lastIndexOf('.');
  const stem = dot > 0 ? sourceName.slice(0, dot) : sourceName;
  return `${stem}.${LANG_CODE[lang]}.md`;
}

/** 对照的分档阈值：看面板宽度，不看窗口（同区多面板时一块可能只有 370px）。 */
export const TIER_WIDE = 640;
export const TIER_MID = 420;

export type Tier = 'wide' | 'mid' | 'narrow';

export function tierFor(width: number): Tier {
  if (width >= TIER_WIDE) return 'wide';
  if (width >= TIER_MID) return 'mid';
  return 'narrow';
}

/** 打开结果面板时落在哪个视图：宽面板看对照，窄面板先看译文。 */
export function defaultResultView(width: number): 'translate' | 'compare' {
  return width >= TIER_WIDE ? 'compare' : 'translate';
}

export type StopReason = 'end_turn' | 'max_tokens' | 'cancelled' | 'refusal' | string;

export type AutoOpenArgs = {
  /** 只有固定入口发起的请求才自动开；对话里手打的请求不弹面板。 */
  entry: 'fixed' | 'chat';
  stopReason: StopReason;
  /** 本会话是否已经有结果面板。 */
  hasResultPanel: boolean;
  /** 本会话是否已经自动开过一次。 */
  openedThisSession: boolean;
  /** 用户是否手动关掉过结果面板。 */
  userClosed: boolean;
};

/**
 * 一轮结束后要不要动结果面板。`reuse` = 更新已有的那块，`create` = 新开一块，
 * `none` = 什么都不做。窗口宽度不够时照常开，视图自己会落到「译文」。
 */
export function autoOpen(args: AutoOpenArgs): 'reuse' | 'create' | 'none' {
  if (args.entry !== 'fixed') return 'none';
  if (args.stopReason !== 'end_turn' && args.stopReason !== 'max_tokens') return 'none';
  if (args.userClosed) return 'none';
  if (args.openedThisSession && !args.hasResultPanel) return 'none';
  return args.hasResultPanel ? 'reuse' : 'create';
}

/**
 * 发给 agent 的第一条消息：只要路径与目标语言，文件内容由 agent 自己读。
 * ACP 没有结构化结果，所以段对用标签约定在正文里要——这是「对照」唯一不依赖协议的取数方式。
 */
export function buildPrompt(path: string, lang: TranslateLang): string {
  const label = LANG_LABEL[lang];
  return [
    `把下面这个文件翻译成${label}：${path}`,
    '',
    '按原文段落逐段输出，每段两行：',
    '<src>这一段的原文</src>',
    '<dst>这一段的译文</dst>',
    '段内不要换行；只输出这些标签，不要解释、不要加标题、不要代码围栏。',
  ].join('\n');
}

/** 对照用的段落对。 */
export type Para = { o: string; t: string };

/** 卡片上显示的译文：取 `<dst>` 里的段，流式中还没闭合的最后一段也带上。 */
export function translatedText(raw: string): string {
  const parts: string[] = [];
  for (const match of raw.matchAll(/<dst>([\s\S]*?)(?:<\/dst>|$)/g)) parts.push(match[1].trim());
  // 没按标签回（模型没守格式）就整篇当译文，对照自然不可用。
  if (!parts.length) return raw.trim();
  return parts.filter(Boolean).join('\n\n');
}

/**
 * 从正文里取「原文段 ↔ 译文段」。段数对不上就不给对照——错位对齐比没有对照更糟。
 * 流式中还没闭合的段不算。
 */
export function parseSegments(raw: string): Para[] | null {
  const sources = [...raw.matchAll(/<src>([\s\S]*?)<\/src>/g)].map((m) => m[1].trim());
  const targets = [...raw.matchAll(/<dst>([\s\S]*?)<\/dst>/g)].map((m) => m[1].trim());
  if (!sources.length || sources.length !== targets.length) return null;
  return sources.map((o, i) => ({ o, t: targets[i] }));
}

/** 批量执行时的标题：`翻译 · 3 个文件`。 */
export function batchLabel(count: number): string {
  return count > 1 ? `翻译 · ${count} 个文件` : '翻译';
}
