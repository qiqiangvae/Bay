import type { EditorMode } from './types';

/**
 * 哪些文件算「文本类」——右键菜单要不要出现「用 Bay 编辑」、⌘↵ 认不认这一条，都问这里。
 *
 * 判定只认扩展名与几个固定文件名：每次右键去嗅探 8KB 会让菜单卡一下。
 * 真正的编码判定在 Rust 侧（`read_text`），判不过就退回只读说明卡。
 */
const TEXT_EXTS = new Set([
  'md', 'markdown', 'mdx', 'txt', 'text', 'log', 'json', 'jsonc', 'toml', 'yaml', 'yml', 'ini', 'conf', 'cfg', 'properties',
  'csv', 'tsv', 'xml', 'html', 'htm', 'css', 'scss', 'less', 'sass', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'vue',
  'svelte', 'sh', 'bash', 'zsh', 'fish', 'py', 'rb', 'pl', 'lua', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'm', 'mm',
  'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'sql', 'r', 'dart', 'tex', 'srt', 'env',
]);

/** 没有扩展名但显然是文本的那几个文件名。 */
const TEXT_NAMES = new Set([
  'Makefile', 'Dockerfile', 'LICENSE', 'README', 'CHANGELOG', 'Procfile', '.gitignore', '.gitattributes', '.bayignore', '.env',
]);

export function isTextName(name: string): boolean {
  if (TEXT_NAMES.has(name)) return true;
  const dot = name.lastIndexOf('.');
  return dot > 0 && TEXT_EXTS.has(name.slice(dot + 1).toLowerCase());
}

export function isMarkdownName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.mdx');
}

export function isJsonName(name: string): boolean {
  return name.toLowerCase().endsWith('.json');
}

/** 有没有「格式化」这条：Markdown 整理空白与表格，JSON 重排缩进。工具栏与面板菜单都问这一处。 */
export function isFormattable(name: string): boolean {
  return isMarkdownName(name) || isJsonName(name);
}

/** 页面默认态：Markdown 用传进来的那档（设置页的默认值），其余文本固定「编辑」。 */
export function defaultEditorMode(path: string, markdownMode: EditorMode): EditorMode {
  return isMarkdownName(path) ? markdownMode : 'edit';
}

/* ============================== 语法上色 ============================== */

/**
 * 编辑页按哪种语法上色。只覆盖「经常改的那几类」数据与配置——Bay 是快速编辑的地方，不是写代码的 IDE，
 * 其余文本保持纯文本，也就免了为几十门语言各装一个 parser。判定只认扩展名，跟 `isTextName` 一个口径。
 */
export type HighlightKind = 'md' | 'json' | 'yaml' | 'toml' | 'config';

const HIGHLIGHT_EXTS: Record<HighlightKind, string[]> = {
  md: ['md', 'markdown', 'mdx'],
  json: ['json'],
  yaml: ['yaml', 'yml'],
  toml: ['toml'],
  // ini / conf / cfg / properties 是同一种「键 = 值」形状，共用同一个流式模式。
  config: ['ini', 'conf', 'cfg', 'properties'],
};

export const HIGHLIGHT_LABEL: Record<HighlightKind, string> = {
  md: 'Markdown',
  json: 'JSON',
  yaml: 'YAML',
  toml: 'TOML',
  config: '配置',
};

const KIND_BY_EXT = new Map<string, HighlightKind>();
for (const kind of Object.keys(HIGHLIGHT_EXTS) as HighlightKind[]) {
  for (const ext of HIGHLIGHT_EXTS[kind]) KIND_BY_EXT.set(ext, kind);
}

export function highlightKind(name: string): HighlightKind | undefined {
  return KIND_BY_EXT.get(extOf(name));
}

/* ============================== 「双击直接编辑」的类型族 ============================== */

/** 设置页里给「哪些文件双击就进 Bay 编辑器」挑的几大类；通配规则补细枝末节。 */
export type EditFamily = 'md' | 'text' | 'data' | 'config' | 'code';

export const EDIT_FAMILIES: EditFamily[] = ['md', 'text', 'data', 'config', 'code'];

export const EDIT_FAMILY_LABEL: Record<EditFamily, string> = {
  md: 'Markdown',
  text: '纯文本',
  data: '数据',
  config: '配置',
  code: '代码',
};

export const EDIT_FAMILY_EXTS: Record<EditFamily, string[]> = {
  md: ['md', 'markdown', 'mdx'],
  text: ['txt', 'text', 'log', 'srt'],
  data: ['json', 'jsonc', 'csv', 'tsv', 'xml'],
  config: ['yaml', 'yml', 'toml', 'ini', 'conf', 'cfg', 'properties', 'env'],
  code: [
    'html', 'htm', 'css', 'scss', 'less', 'sass', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'vue', 'svelte',
    'sh', 'bash', 'zsh', 'fish', 'py', 'rb', 'pl', 'lua', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'm', 'mm',
    'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'sql', 'r', 'dart', 'tex',
  ],
};

/** 没有扩展名、但归属明确的几个固定文件名。 */
const EDIT_FAMILY_NAMES: Partial<Record<EditFamily, string[]>> = {
  text: ['LICENSE', 'README', 'CHANGELOG'],
  config: ['Makefile', 'Dockerfile', 'Procfile', '.env', '.gitignore', '.gitattributes', '.bayignore'],
};

export function isEditFamily(value: string): value is EditFamily {
  return EDIT_FAMILIES.includes(value as EditFamily);
}

function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** 通配：一行一条，`*` 任意串、`?` 一个字符，不区分大小写，只匹配文件名（不含目录）。 */
export function matchesOpenPattern(name: string, patterns: string): boolean {
  const lower = name.toLowerCase();
  return patterns.split('\n').some((line) => {
    const pattern = line.trim().toLowerCase();
    if (!pattern) return false;
    let body = '';
    for (const ch of pattern) {
      if (ch === '*') body += '.*';
      else if (ch === '?') body += '.';
      else body += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${body}$`).test(lower);
  });
}

/** 双击 / `⌘↓` / `⌘O` 这条「默认打开」逻辑：设置里选中的类型族，或通配规则命中。 */
export function opensInEditor(name: string, families: readonly EditFamily[], patterns: string): boolean {
  if (matchesOpenPattern(name, patterns)) return true;
  const ext = extOf(name);
  return families.some((family) => EDIT_FAMILY_EXTS[family].includes(ext) || (EDIT_FAMILY_NAMES[family] ?? []).includes(name));
}

/** 能不能用 Bay 编辑（右键「用 Bay 编辑」与 `⌘↵` 的可用性）：文本类白名单，或上面那套设置放宽。 */
export function canEditText(name: string, families: readonly EditFamily[], patterns: string): boolean {
  return isTextName(name) || opensInEditor(name, families, patterns);
}
