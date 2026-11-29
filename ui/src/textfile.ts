import type { EditorMode } from './types';

/**
 * 哪些文件算「文本类」——右键菜单要不要出现「用 Bay 编辑」、⌘↵ 认不认这一条，都问这里。
 *
 * 判定只认扩展名与几个固定文件名：每次右键去嗅探 8KB 会让菜单卡一下。
 * 真正的编码判定在 Rust 侧（`read_text`），判不过就退回只读说明卡。
 */
const TEXT_EXTS = new Set([
  'md', 'markdown', 'mdx', 'txt', 'text', 'log', 'json', 'jsonc', 'toml', 'yaml', 'yml', 'ini', 'conf', 'cfg',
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

/** 页面默认态：Markdown 用传进来的那档（设置页的默认值），其余文本固定「编辑」。 */
export function defaultEditorMode(path: string, markdownMode: EditorMode): EditorMode {
  return isMarkdownName(path) ? markdownMode : 'edit';
}
