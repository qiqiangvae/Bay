import { t } from './i18n';
import { ipc } from './ipc';
import { error as logError } from './log';
import type { ScratchType } from './types';

/**
 * 便签的类型表：跟编辑页的语法上色表同一个口径（`textfile.ts` 的 `HIGHLIGHT_EXTS` + 纯文本），
 * 不为便签另装 parser。`ext` 只用于「存为文件」的默认扩展名与虚拟文件名（给编辑页判语言用）。
 */
export type ScratchMeta = {
  id: ScratchType;
  /** 中文源文案，进 `t()`；Markdown / JSON 这类名字两种语言同形。 */
  label: string;
  ext: string;
  markdown: boolean;
  format: 'markdown' | 'json' | null;
};

export const SCRATCH_TYPES: readonly ScratchMeta[] = [
  { id: 'md', label: 'Markdown', ext: 'md', markdown: true, format: 'markdown' },
  { id: 'json', label: 'JSON', ext: 'json', markdown: false, format: 'json' },
  { id: 'yaml', label: 'YAML', ext: 'yaml', markdown: false, format: null },
  { id: 'toml', label: 'TOML', ext: 'toml', markdown: false, format: null },
  { id: 'config', label: '配置', ext: 'ini', markdown: false, format: null },
  { id: 'text', label: '纯文本', ext: 'txt', markdown: false, format: null },
];

export const SCRATCH_DEFAULT_TYPE: ScratchType = 'md';
/** 存为文件的默认位置兜底：同组目录 / 上次存过的位置都没有时要问人，这里只用来判断「有没有」。 */
export const SCRATCH_NAME_FALLBACK = '便签';
/** 预填文件名最多取第一行的前这么多个字符：再长就不是「取第一行」而是「截一段」。 */
const NAME_MAX_CHARS = 24;
/** 后端还没回 `limit` 时（读坏了 / 老版本）的兜底，与 Rust `MAX_SCRATCH_CHARS` 同一个数。 */
const MAX_SCRATCH_CHARS_FALLBACK = 8 * 1024 * 1024;

export function isScratchType(value: unknown): value is ScratchType {
  return SCRATCH_TYPES.some((meta) => meta.id === value);
}

export function scratchMeta(type: ScratchType): ScratchMeta {
  return SCRATCH_TYPES.find((meta) => meta.id === type) ?? SCRATCH_TYPES[0];
}

export function scratchLabel(type: ScratchType): string {
  return t(scratchMeta(type).label);
}

export function scratchExt(type: ScratchType): string {
  return scratchMeta(type).ext;
}

export function scratchMarkdown(type: ScratchType): boolean {
  return scratchMeta(type).markdown;
}

/** 编辑页按扩展名判语言、判三态：便签给它一个没有目录的虚拟文件名，正文仍在内存 / store 里。 */
export function scratchVirtualPath(type: ScratchType): string {
  return `${SCRATCH_NAME_FALLBACK}.${scratchExt(type)}`;
}

/** 文件名里不能出现的字符，和新建文件那边一个口径（见 `pathutil`），这里只做预填。 */
const BAD_NAME = /[\\/:*?"<>|]/g;

/** 第一行当默认文件名；首行是 `{` / `[`（结构化文本）时退回时间戳。 */
export function scratchDefaultName(text: string, type: ScratchType): string {
  const first = text.split('\n').map((line) => line.trim()).find((line) => line.length > 0) ?? '';
  let base = /^[\[{]/.test(first)
    ? ''
    : first
        .replace(/^#+\s*/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(BAD_NAME, '-')
        .replace(/[{}\[\],:"]/g, ' ')
        .trim();
  base = base.replace(/\s+/g, ' ').slice(0, NAME_MAX_CHARS).replace(/[.\s]+$/, '');
  return base ? `${base}.${scratchExt(type)}` : scratchStampName(type);
}

/**
 * 「存为文件」对一个文件名的判决：空、带路径分隔符、带其它非法字符都算不行。
 * 预填与提交走这一条，别让两处各有一套（原来预填清掉 `:`，提交只挡 `/`）。
 */
export function badFileName(name: string): string {
  if (!name) return t('给文件起个名字');
  if (name.includes('/')) return t('文件名里不能有 /');
  // 带 /g 的正则 `test` 会记住上次的位置：不许直接拿 BAD_NAME 判，另起一条不带 g 的。
  if (/[\\/:*?"<>|]/.test(name)) return t('文件名里不能有 \\ / : * ? " < > | 这些字符');
  return '';
}

/** 撞名时换成「便签 2026-12-06 1933」这样的时间戳名字（同一口径的兜底名）。 */
export function scratchStampName(type: ScratchType): string {
  return `${SCRATCH_NAME_FALLBACK} ${stamp()}.${scratchExt(type)}`;
}

function stamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/* ============================== 便签 store ============================== */

export type ScratchPaper = { text: string; type: ScratchType };

let cache: ScratchPaper | null = null;
/** 这张纸的字符上限，跟 Rust `MAX_SCRATCH_CHARS` 同一个数；读回来以后以它为准。 */
let limit = MAX_SCRATCH_CHARS_FALLBACK;
let loading: Promise<ScratchPaper> | null = null;

/** 正文超没超上限。前端按同一把尺先判，不让一次注定失败的写跑到后端再回错。 */
export function scratchTooLarge(text: string): boolean {
  return [...text].length > limit;
}

export function scratchLimit(): number {
  return limit;
}

/** 便签正文与类型：读一次存着，换页 / 重开都从这里拿；写成功才更新缓存。 */
export async function loadScratch(): Promise<ScratchPaper> {
  if (cache) return cache;
  if (!loading) {
    loading = ipc
      .scratchRead()
      .then((stored) => {
        if (stored?.limit) limit = stored.limit;
        cache = {
          text: stored?.text ?? '',
          type: isScratchType(stored?.type) ? stored.type : SCRATCH_DEFAULT_TYPE,
        };
        return cache;
      })
      .catch(() => {
        // 读不回来就当空纸：这是恢复入口，不该因为它打断打开便签。
        cache = { text: '', type: SCRATCH_DEFAULT_TYPE };
        return cache;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

/** 最近一次读回 / 写下的那张纸；没加载过就是 null。 */
export function scratchPaper(): ScratchPaper | null {
  return cache;
}

/** 便签页上的类型以页面为准，这里只把最近一份记住，给下一次新建便签当默认值。 */
export function setScratchPaper(paper: ScratchPaper): void {
  cache = paper;
}

/**
 * 写着的那一份：同一时刻最多一次写在路上，路上来的新正文只留最后一份，
 * 写完再接着写。原来每次 `void saveScratch()` 各写各的，两次并发落地就能把新正文盖回旧的。
 */
let writing: { text: string; type: ScratchType } | null = null;
let pumping: Promise<void> | null = null;

function pump(): Promise<void> {
  if (pumping) return pumping;
  pumping = (async () => {
    try {
      while (writing) {
        const next = writing;
        writing = null;
        await ipc.scratchWrite(next.text, next.type);
        cache = next;
      }
    } finally {
      pumping = null;
    }
  })();
  return pumping;
}

/** 写这张纸。返回「这一次真的落地了」的那次写：中途被更新的一份顶替时，等到它写完才兑现。 */
export function saveScratch(paper: ScratchPaper): Promise<void> {
  writing = paper;
  return pump();
}

/** 有没有写下还没落地的正文（状态区据此说「自动保存中…」）。 */
export function scratchPending(): boolean {
  return pumping !== null;
}

/** 退出前把攒着的那一份写完：只等写，不再往后排。失败照旧往上抛，由调用方报。 */
export async function flushScratch(): Promise<void> {
  if (!pumping) return;
  try {
    await pumping;
  } catch (error) {
    logError('scratch.write', '便签自动保存失败', [['code', (error as { code?: string })?.code ?? '']]);
    throw error;
  }
}