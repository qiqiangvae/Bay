import { t } from './i18n';
import type { Block } from './result';
import type { Entry } from './types';

/**
 * 翻译这条能力的纯逻辑：哪些条目能翻、缓存键怎么算、导出叫什么名字、正文怎么切成
 * 「原文 / 译文」两块、导出对照怎么拼、以及一轮结束后要不要露面板。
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

export function canTranslateExt(ext: string | null | undefined): boolean {
  return !!ext && TRANSLATABLE_EXTS.has(ext.toLowerCase());
}

export function canTranslate(entry: Entry): boolean {
  if (entry.kind === 'dir') return false;
  return canTranslateExt(entry.ext);
}

/** 一次最多翻多少个：超了让人收窄，而不是静默排队几百个任务。 */
export const MAX_BATCH = 20;

/** 缓存键：路径 + size + mtime + 目标语言 + agent + 规则；任一变化即失效。只在本次运行内有效。 */
export function cacheKey(
  path: string,
  size: number,
  mtimeMs: number,
  lang: TranslateLang,
  agent: string,
  rules = '',
): string {
  return `${path}|${size}|${mtimeMs}|${lang}|${agent}|${rules}`;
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
  stopReason: StopReason;
  /** 本会话是否已经有结果面板。 */
  hasResultPanel: boolean;
  /** 用户是否手动关掉过结果面板。 */
  userClosed: boolean;
};

/**
 * 一轮结束后要不要动结果面板：只看这一轮有没有成品（调用方先确认过），与请求从哪个入口
 * 发起无关——右键翻译和对话里打一句都是同一条路。`reuse` = 更新已有的那块，
 * `create` = 新开一块，`none` = 什么都不做。窗口宽度不够时照常开，视图自己会落到「译文」。
 */
export function autoOpen(args: AutoOpenArgs): 'reuse' | 'create' | 'none' {
  if (args.stopReason !== 'end_turn' && args.stopReason !== 'max_tokens') return 'none';
  if (args.userClosed) return 'none';
  return args.hasResultPanel ? 'reuse' : 'create';
}

/**
 * 翻译这条能力的**默认规则**：建会话时作为系统提示词的一部分交给 agent。
 * 设置里可以整段改掉（空值回落到这一份）。内容只写「怎么交付」——
 * 环境是什么、手上有哪几个工具，都在 `prompt.ts` 的共用环境说明里。
 */
export const TRANSLATE_RULES = [
  '你在 Bay 里做翻译。用户消息只给两样东西：一个文件路径，或者要翻的原文，外加目标语言。',
  '',
  '· 结果用 `bay_translation` 提交：dst 是译文、src 是对应的原文，total 给总段数，lang 用消息里那个语言标签，path 用消息里那个路径。可以分批提交，同一轮里的几次合成一份。',
  '· `bay_translation` 不在直连工具里时，先用 ToolSearch 找到它。',
  '· 原语言等于目标语言时（要翻成英语，原文本来就是英语），一律改翻成简体中文。',
  '· 段落一一对应：不合并、不拆分、不加标题、不解释。',
  '· 工具确实用不了：按段落输出 <src>…</src> / <dst>…</dst>，段内不换行。',
  '· 文件你自己读，别把原文整段贴回对话。',
].join('\n');

/**
 * 一轮翻译发出去的那条用户消息：只有目标语言与要翻的东西——文件路径，或者原文本身
 * （`/translate` 后面写的文字、对话里贴的一段都走这里）。规则不在这条消息里重复，
 * 它在系统提示词里（见 `TRANSLATE_RULES`）。
 */
export function buildPrompt(source: string, lang: TranslateLang): string {
  return `翻成${LANG_LABEL[lang]}：${source}`;
}

/** 卡片上显示的译文：取 `<dst>` 里的段，流式中还没闭合的最后一段也带上。 */
export function translatedText(raw: string): string {
  const parts: string[] = [];
  for (const match of raw.matchAll(/<dst>([\s\S]*?)(?:<\/dst>|$)/g)) parts.push(match[1].trim());
  // 模型没守格式就没有 `<dst>`：整篇当译文，但标签不外泄。
  if (!parts.length) return stripTags(raw).trim();
  return parts.filter(Boolean).join('\n\n');
}

/** 正文里有没有显式的 `<dst>`：没有就说明这一轮不是译文（普通回答），别当成品。 */
export function hasTranslatedBlocks(raw: string): boolean {
  return /<dst>/.test(raw);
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
  if (!plain) return t('新会话');
  return plain.length > SESSION_TITLE_MAX ? `${plain.slice(0, SESSION_TITLE_MAX)}…` : plain;
}

/** 按空行分段：对话卡片的段数读数用（工具提交的段数取自 `sub.blocks`）。 */
export function paragraphList(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean);
}

/**
 * 导出对照用的 markdown：「原文段 + 引用块译文」交替。配对直接取 `blocks`——
 * 段本来就是「一个 dst 配它自己的 src」，不再从正文按空行重切；某段没 src
 * 就只有那一段出译文，绝不按位置硬凑。
 */
export function compareMarkdown(blocks: Block[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    const dst = block.dst.trim();
    if (!dst) continue;
    const src = (block.src ?? '').trim();
    parts.push(src ? `${src}\n\n> ${dst.replace(/\n/g, '\n> ')}\n` : `${dst}\n`);
  }
  return parts.join('\n');
}

/** 批量执行时的标题：`翻译 · 3 个文件`。 */
export function batchLabel(count: number): string {
  return count > 1 ? t('翻译 · {n} 个文件', { n: count }) : t('译文');
}
