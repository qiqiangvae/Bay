export interface SlashBlock {
  id: string;
  icon: string;
  label: string;
  hint: string;
  snippet: string;
  keywords: string[];
}

/**
 * `/` 菜单的块模板。标签直接写中文（界面源文案就是键），关键字中英都留一份。
 *
 * `${cursor}` 会被删掉并成为插入后的光标位置；`${cursor:Label}` 插入 Label 并选中它。
 */
export const SLASH_BLOCKS: SlashBlock[] = [
  { id: 'h1', icon: 'H1', label: '标题 1', hint: '# 标题', snippet: '# ${cursor}', keywords: ['h1', 'heading', 'title', '标题'] },
  { id: 'h2', icon: 'H2', label: '标题 2', hint: '## 标题', snippet: '## ${cursor}', keywords: ['h2', 'heading', 'subtitle', '标题'] },
  { id: 'h3', icon: 'H3', label: '标题 3', hint: '### 标题', snippet: '### ${cursor}', keywords: ['h3', 'heading', '标题'] },
  { id: 'bullet', icon: '•', label: '无序列表', hint: '- 项目', snippet: '- ${cursor}', keywords: ['bullet', 'list', 'ul', '列表', '无序'] },
  { id: 'numbered', icon: '1.', label: '有序列表', hint: '1. 项目', snippet: '1. ${cursor}', keywords: ['numbered', 'ordered', 'ol', '列表', '有序', '编号'] },
  { id: 'todo', icon: '☐', label: '任务', hint: '- [ ] 待办', snippet: '- [ ] ${cursor}', keywords: ['todo', 'task', 'checkbox', '任务', '待办'] },
  { id: 'quote', icon: '❝', label: '引用', hint: '> 引用', snippet: '> ${cursor}', keywords: ['quote', 'blockquote', '引用'] },
  { id: 'code', icon: '{}', label: '代码块', hint: '```', snippet: '```\n${cursor}\n```', keywords: ['code', 'fence', 'pre', '代码', '围栏'] },
  { id: 'table', icon: '▦', label: '表格', hint: '3×3', snippet: '| ${cursor} |  |\n| --- | --- |\n|  |  |', keywords: ['table', 'grid', '表格'] },
  { id: 'math', icon: '∑', label: '公式块', hint: '$$', snippet: '$$\n${cursor}\n$$', keywords: ['math', 'latex', 'formula', '公式', '数学'] },
  { id: 'mermaid', icon: '◇', label: 'Mermaid', hint: '```mermaid', snippet: '```mermaid\n${cursor}\n```', keywords: ['mermaid', 'diagram', 'flowchart', '图表', '流程图'] },
  { id: 'divider', icon: '—', label: '分隔线', hint: '---', snippet: '---\n${cursor}', keywords: ['divider', 'rule', 'hr', '分隔线'] },
  { id: 'callout', icon: '!', label: '提示块', hint: '> [!NOTE]', snippet: '> [!NOTE]\n> ${cursor}', keywords: ['callout', 'note', 'tip', '提示', '注意'] },
];

export interface ExpandedSnippet {
  text: string;
  cursorOffset: number;
  selectionLength?: number;
}

/** 展开 `${selection}` / `${cursor}` / `${cursor:Label}`；没有选区时 `${selection}` 当成光标。 */
export function expandSnippet(snippet: string, selection: string): ExpandedSnippet {
  const SELECTION_TOKEN = '${selection}';
  const CURSOR_TOKEN = '${cursor}';
  let template = snippet;

  if (template.includes(SELECTION_TOKEN)) {
    if (selection.length > 0) {
      template = template.split(SELECTION_TOKEN).join(selection);
    } else {
      const index = template.indexOf(SELECTION_TOKEN);
      template =
        template.slice(0, index) +
        CURSOR_TOKEN +
        template.slice(index + SELECTION_TOKEN.length).split(SELECTION_TOKEN).join('');
    }
  }

  const placeholder = /\$\{cursor:([^}]*)\}/.exec(template);
  if (placeholder) {
    const text = template.slice(0, placeholder.index) + placeholder[1] + template.slice(placeholder.index + placeholder[0].length);
    return { text, cursorOffset: placeholder.index, selectionLength: placeholder[1].length };
  }

  const cursorIndex = template.indexOf(CURSOR_TOKEN);
  if (cursorIndex >= 0) {
    return { text: template.slice(0, cursorIndex) + template.slice(cursorIndex + CURSOR_TOKEN.length), cursorOffset: cursorIndex };
  }
  return { text: template, cursorOffset: template.length };
}

/** 多行块插在缩进行里时，后续行跟着缩进，别把块甩出列表项。 */
export function indentExpandedSnippet(expanded: ExpandedSnippet, indent: string): ExpandedSnippet {
  if (!indent || !expanded.text.includes('\n')) return expanded;
  const beforeCursor = expanded.text.slice(0, expanded.cursorOffset);
  const newlinesBefore = beforeCursor.split('\n').length - 1;
  const text = expanded.text.split('\n').join(`\n${indent}`);
  return { ...expanded, text, cursorOffset: expanded.cursorOffset + newlinesBefore * indent.length };
}

/** 按 id / 标签 / 关键字打分；空查询保持目录顺序。 */
export function filterBlocks(blocks: SlashBlock[], query: string): SlashBlock[] {
  if (!query) return blocks.slice();
  const q = query.toLowerCase();
  const scored: Array<{ block: SlashBlock; score: number; index: number }> = [];
  blocks.forEach((block, index) => {
    const id = block.id.toLowerCase();
    const label = block.label.toLowerCase();
    let score = 0;
    if (id === q) score = Math.max(score, 1500);
    else if (id.startsWith(q)) score = Math.max(score, 1000);
    else if (id.includes(q)) score = Math.max(score, 500);
    if (label.startsWith(q)) score = Math.max(score, 300);
    else if (label.includes(q)) score = Math.max(score, 100);
    for (const keyword of block.keywords) {
      const k = keyword.toLowerCase();
      if (k === q) score = Math.max(score, 600);
      else if (k.startsWith(q)) score = Math.max(score, 400);
      else if (k.includes(q)) score = Math.max(score, 200);
    }
    if (score > 0) scored.push({ block, score, index });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.block);
}
