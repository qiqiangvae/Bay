import type { Block } from './result';
import type { Entry } from './types';

/**
 * 翻译这条固定入口的纯逻辑：哪些条目能翻、缓存键怎么算、导出叫什么名字、
 * 正文怎么切成「原文 / 译文」两块、以及「完成后要不要自动开面板」。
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
 * 成品走 Bay 自己的 MCP 工具 `bay_translation` 提交（这样面板里段落与原文是成对的），
 * 工具用不上时退回 `<src>` / `<dst>` 标签——两条路都落成同一份成品。
 * 必须点名工具：实测写松了（只说「然后调用」）模型就只念工具名不动手。
 */
export function buildPrompt(path: string, lang: TranslateLang): string {
  const label = LANG_LABEL[lang];
  return [
    `把下面这个文件翻译成${label}：${path}`,
    '',
    `结果用工具 \`bay_translation\` 提交给 Bay：path 给上面这个路径，lang 给"${label}"，total 给总段数，`,
    'blocks 里每段一项：dst 是译文，src 是这一段对应的原文。可以分批提交，同一轮里的几次会合成一份。',
    '如果 bay_translation 不在直连工具里，先用 ToolSearch 找到它再调用。',
    '',
    '工具确实用不了时，按原文段落逐段输出，每段两行：',
    '<src>这一段的原文</src>',
    '<dst>这一段的译文</dst>',
    '段内不要换行；只输出这些标签，不要解释、不要加标题、不要代码围栏。',
  ].join('\n');
}

/** 卡片上显示的译文：取 `<dst>` 里的段，流式中还没闭合的最后一段也带上。 */
export function translatedText(raw: string): string {
  const parts: string[] = [];
  for (const match of raw.matchAll(/<dst>([\s\S]*?)(?:<\/dst>|$)/g)) parts.push(match[1].trim());
  // 模型没守格式就没有 `<dst>`：整篇当译文，但标签不外泄。
  if (!parts.length) return stripTags(raw).trim();
  return parts.filter(Boolean).join('\n\n');
}

/** 原文块：把所有 `<src>` 接起来。agent 没给原文时是空串——对照因此不可得，不假装有。 */
export function sourceText(raw: string): string {
  const parts: string[] = [];
  for (const match of raw.matchAll(/<src>([\s\S]*?)(?:<\/src>|$)/g)) parts.push(match[1].trim());
  return parts.filter(Boolean).join('\n\n');
}

/** 两块一起取：结果面板的三个视图都从这份派生。 */
export type Blocks = { source: string; target: string };
export function splitBlocks(raw: string): Blocks {
  return { source: sourceText(raw), target: translatedText(raw) };
}

/**
 * 兜底：把正文里的 `<src>` / `<dst>` 切成一段段（dst = 译文，src = 原文）。
 * 这是 `bay_translation` 没送到时唯一的路；模型连标签都没守就整篇当一段，标签不外泄。
 */
export function blocksFromRaw(raw: string): Block[] {
  const blocks: Block[] = [];
  let alt = '';
  for (const match of raw.matchAll(/<(src|dst)>([\s\S]*?)(?:<\/\1>|$)/g)) {
    const [, tag, body] = match;
    const text = body.trim();
    if (!text) continue;
    if (tag === 'src') {
      alt = text;
      continue;
    }
    blocks.push(alt ? { dst: text, src: alt } : { dst: text });
    alt = '';
  }
  if (blocks.length) return blocks;
  const whole = stripTags(raw).trim();
  return whole ? [{ dst: whole }] : [];
}

function stripTags(raw: string): string {
  return raw.replace(/<\/?(?:src|dst)>/g, '');
}

/** 侧栏标签上的会话标题：第一条指令的前 16 个字，没写过就是「新会话」。 */
export const SESSION_TITLE_MAX = 16;
export function sessionTitle(instruction: string): string {
  const line = instruction
    .split('\n')
    .map((item) => item.trim())
    .find((item) => item.length > 0);
  const plain = (line ?? '').replace(/[*`#>]/g, '').replace(/^[-\s]+/, '').trim();
  if (!plain) return '新会话';
  return plain.length > SESSION_TITLE_MAX ? `${plain.slice(0, SESSION_TITLE_MAX)}…` : plain;
}

/** 按空行分段；导出对照与段数读数共用。 */
export function paragraphList(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean);
}

/**
 * 导出对照用的 markdown：段数对得上就「原文段 + 引用块译文」交替，
 * 对不上（agent 没按段给）就两块各成一节，不硬凑配对。
 */
export function compareMarkdown(source: string, target: string, langLabel: string): string {
  const src = paragraphList(source);
  const dst = paragraphList(target);
  if (!src.length) return `${target.trim()}\n`;
  if (src.length === dst.length) {
    return src
      .map((para, index) => `${para}\n\n> ${dst[index].replace(/\n/g, '\n> ')}\n`)
      .join('\n');
  }
  return `# 原文\n\n${source.trim()}\n\n# ${langLabel}\n\n${target.trim()}\n`;
}

/** 批量执行时的标题：`翻译 · 3 个文件`。 */
export function batchLabel(count: number): string {
  return count > 1 ? `翻译 · ${count} 个文件` : '翻译';
}
