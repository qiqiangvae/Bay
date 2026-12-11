import { EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { esc } from '../../format';
import { t } from '../../i18n';
import { frontMatterRange } from './markdown';

/**
 * YAML front matter：整块换成一张「属性」卡。
 *
 * 不做块级替换的话，`---` 会被 markdown 解析成一条分隔线、收尾那行被当成 setext 标题的下划线，
 * 结果是「标题: 值」变成正文里的一行大字——这是渲染口径里最明显的错位。跟表格同一个原因，
 * 跨行替换只能由 StateField 出块级装饰，所以这里单开一个字段。
 *
 * 实时态光标进这块就露源码（像表格一样），预览态一律是卡片。
 */

type Front = { from: number; to: number; endLine: number; rows: string[]; sig: string };

/** 认出 front matter 的绝对区间：只在第一行是 `---` 时才查下去，最多扫 60 行。编辑页的装饰也读它。 */
export type FrontBlock = { from: number; to: number; endLine: number; rows: string[] };

export function frontMatterBlock(state: EditorState): FrontBlock | null {
  if (state.doc.lines < 3 || state.doc.line(1).text.trim() !== '---') return null;
  const limit = Math.min(state.doc.lines, 60);
  const lines = ['---'];
  for (let i = 2; i <= limit; i++) lines.push(state.doc.line(i).text);
  const range = frontMatterRange(lines);
  if (!range) return null;
  return {
    from: state.doc.line(1).from,
    to: state.doc.line(range.end + 1).to,
    endLine: range.end + 1,
    rows: lines.slice(1, range.end),
  };
}

function frontOf(state: EditorState): Front | null {
  const block = frontMatterBlock(state);
  if (!block) return null;
  return { ...block, sig: `${block.from}:${block.to}:${block.rows.join('\u0001')}` };
}

/** 一行的 key / value；列表项之类没有 `:` 的行整行当值。 */
function splitRow(line: string): { key: string; value: string } | null {
  const text = line.trim();
  if (!text) return null;
  const at = text.search(/:/);
  if (at <= 0) return { key: '', value: text };
  return { key: text.slice(0, at).trim(), value: text.slice(at + 1).trim() };
}

class FrontWidget extends WidgetType {
  constructor(readonly rows: string[]) {
    super();
  }

  override eq(other: FrontWidget): boolean {
    return other.rows.length === this.rows.length && other.rows.every((row, i) => row === this.rows[i]);
  }

  override toDOM(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'cm-md-front';
    const head = document.createElement('div');
    head.className = 'hd';
    head.textContent = t('属性');
    box.append(head);
    const rows = this.rows.map(splitRow).filter((row): row is { key: string; value: string } => !!row);
    for (const row of rows) {
      const line = document.createElement('div');
      // 不用裸 `row`：文件列表有一条全局 `.row`（绝对定位），会把卡片每一行叠到同一个位置。
      line.className = 'fm-row';
      line.innerHTML =
        `<span class="k">${esc(row.key)}</span>` +
        `<span class="v">${row.value ? esc(row.value) : '<i class="nil">—</i>'}</span>`;
      box.append(line);
    }
    if (!rows.length) {
      box.classList.add('empty');
      const note = document.createElement('div');
      note.className = 'fm-row';
      note.innerHTML = `<span class="v">${t('这段 front matter 里没有键值行')}</span>`;
      box.append(note);
    }
    return box;
  }

  /** 点击交给 CodeMirror：光标落到卡片的位置上，实时态就露回源码。 */
  override ignoreEvent(): boolean {
    return false;
  }
}

function selectionInside(state: EditorState, front: Front, slack: boolean): boolean {
  // 卡片整块换成 17px 行盒后，浏览器跟光标位置对不上：点在图上的光标可能被吸到前一行末尾，
  // 或者卡片下一行——所以 `slack` 把卡片前后各一行也算作「在里面」，点了就一直是源码。
  const last = Math.min(state.doc.lines, front.endLine + (slack ? 1 : 0));
  return state.selection.ranges.some((range) => state.doc.lineAt(range.head).number <= last);
}

function decorations(state: EditorState, front: Front | null, rendered: boolean, slack: boolean): DecorationSet {
  const decos: Range<Decoration>[] = [];
  if (front && (rendered || !selectionInside(state, front, slack))) {
    decos.push(
      Decoration.replace({ block: true, widget: new FrontWidget(front.rows) }).range(front.from, front.to),
    );
  }
  return Decoration.set(decos, true);
}

type FrontState = { front: Front | null; deco: DecorationSet };

/** `slack`：整块 17px 行盒会吸附光标，前后两行上的光标也算「在里面」。 */
export function frontMatterField(rendered: boolean, slack = false) {
  return StateField.define<FrontState>({
    create: (state) => {
      const front = frontOf(state);
      return { front, deco: decorations(state, front, rendered, slack) };
    },
    update: (value, tr) => {
      if (tr.docChanged) {
        const front = frontOf(tr.state);
        return { front, deco: decorations(tr.state, front, rendered, slack) };
      }
      if (tr.selection) return { front: value.front, deco: decorations(tr.state, value.front, rendered, slack) };
      return value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
  });
}
