import { t } from './i18n';
import { ipc } from './ipc';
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
  base = base.replace(/\s+/g, ' ').slice(0, 24).replace(/[.\s]+$/, '');
  return `${base || `${SCRATCH_NAME_FALLBACK} ${stamp()}`}.${scratchExt(type)}`;
}

function stamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/* ============================== 便签 store ============================== */

export type ScratchPaper = { text: string; type: ScratchType };

let cache: ScratchPaper | null = null;
let loading: Promise<ScratchPaper> | null = null;

/** 便签正文与类型：读一次存着，换页 / 重开都从这里拿；写成功才更新缓存。 */
export async function loadScratch(): Promise<ScratchPaper> {
  if (cache) return cache;
  if (!loading) {
    loading = ipc
      .scratchRead()
      .then((stored) => {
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

export async function saveScratch(paper: ScratchPaper): Promise<void> {
  await ipc.scratchWrite(paper.text, paper.type);
  cache = paper;
}
