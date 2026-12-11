import type { EditorState, TransactionSpec } from '@codemirror/state';

/**
 * Markdown 的格式化命令：只算「该死哪一段、换成什么」，不碰视图。
 *
 * 命令层（editor/index.ts 的键位）拿返回的 `TransactionSpec` 直接 dispatch；返回 null 表示这一下不改正文，
 * 按键交回 CodeMirror。这样纯逻辑能单测，也不用为每条命令抄一遍游标换算。
 */

/** 行内标记的两颗：选中就裹上，已经裹着就拆掉；光标空着就插一对、光标停在中间。 */
export function toggleInline(state: EditorState, mark: string): TransactionSpec | null {
  const { from, to } = state.selection.main;
  const selected = state.sliceDoc(from, to);

  // 选区里连标记一起选中（双击选中的常见结果）：直接拆。
  if (selected.length >= mark.length * 2 && selected.startsWith(mark) && selected.endsWith(mark)) {
    return {
      changes: [
        { from, to: from + mark.length, insert: '' },
        { from: to - mark.length, to, insert: '' },
      ],
      selection: { anchor: from, head: to - mark.length * 2 },
      userEvent: 'input.wrap',
    };
  }

  // 选区两侧就是标记（`**|文字|**` 这种）：拆掉两颗，选中正文。
  const outer = state.sliceDoc(Math.max(0, from - mark.length), from) === mark &&
    state.sliceDoc(to, Math.min(state.doc.length, to + mark.length)) === mark;
  if (outer) {
    return {
      changes: [
        { from: from - mark.length, to: from, insert: '' },
        { from: to, to: to + mark.length, insert: '' },
      ],
      selection: { anchor: from - mark.length, head: to - mark.length },
      userEvent: 'input.wrap',
    };
  }

  if (from === to) {
    return {
      changes: { from, insert: mark + mark },
      selection: { anchor: from + mark.length },
      userEvent: 'input.wrap',
    };
  }
  return {
    changes: { from, to, insert: `${mark}${selected}${mark}` },
    selection: { anchor: from + mark.length, head: to + mark.length },
    userEvent: 'input.wrap',
  };
}

/**
 * 把光标所在行设成第 `level` 级标题；已经是这一级就去掉（回车空行也能设）。
 * 只认行首 3 个空格以内的 `#`，与 markdown 自己的判据一致。
 */
export function setHeading(state: EditorState, level: number): TransactionSpec | null {
  const { from } = state.selection.main;
  const line = state.doc.lineAt(from);
  const hit = /^ {0,3}(#{1,6})[ \t]+/.exec(line.text);
  if (hit && hit[1].length === level) {
    return {
      changes: { from: line.from, to: line.from + hit[0].length, insert: '' },
      userEvent: 'input.heading',
    };
  }
  const prefix = `${'#'.repeat(level)} `;
  if (hit) {
    // 光标原来压在这串 `#` 里就跟着落到新前缀之后；在正文里就按长短差平移。
    const afterPrefix = line.from + hit[0].length;
    const pos = from <= afterPrefix ? line.from + prefix.length : from + prefix.length - hit[0].length;
    return {
      changes: { from: line.from, to: afterPrefix, insert: prefix },
      selection: { anchor: Math.max(line.from, pos) },
      userEvent: 'input.heading',
    };
  }
  return {
    changes: { from: line.from, insert: prefix },
    selection: { anchor: from + prefix.length },
    userEvent: 'input.heading',
  };
}

/** 选中文字变成 `[文字](地址)`，并把 `url` 占位符选中，直接打字就能替换；没选中就插空的。 */
export function insertLink(state: EditorState): TransactionSpec | null {
  const { from, to } = state.selection.main;
  const label = state.sliceDoc(from, to);
  const text = `[${label}](url)`;
  const start = from + 1 + label.length + 2;
  return {
    changes: { from, to, insert: text },
    selection: { anchor: start, head: start + 3 },
    userEvent: 'input.link',
  };
}

/**
 * 在光标处插一个图片引用；`dest` 已按 markdown 的口径写好（带空格时是 `<…>`），插入后选中它。
 * `block` 为真时前后是半行文字就补空行，让图独占一段（面板里挑图走这条；行内命令不补）。
 */
export function insertImage(state: EditorState, dest: string, block = false): TransactionSpec {
  const { from, to } = state.selection.main;
  const head = state.doc.lineAt(from);
  const end = state.doc.lineAt(to);
  const lead = block && state.sliceDoc(head.from, from).trim() ? '\n\n' : '';
  const tail = block && state.sliceDoc(to, end.to).trim() ? '\n\n' : '';
  const text = `![](${dest})`;
  const at = from + lead.length + 4;
  return {
    changes: { from, to, insert: `${lead}${text}${tail}` },
    selection: { anchor: at, head: at + dest.length },
    userEvent: 'input.image',
    scrollIntoView: true,
  };
}

/** 插入表格的模板：空表头 + 一行表体，光标落在第一格。 */
export const TABLE_TEMPLATE = ['|  |  |  |', '| --- | --- | --- |', '|  |  |  |'].join('\n');

/**
 * 在光标处插一张 3 列空表；前后都是半行文字时补空行让它独占一段（与贴图同一个口径）。
 * 光标落在表头第一格（`| ` 之后），接着直接打就是表头文字。
 */
export function insertTable(state: EditorState): TransactionSpec {
  const { from, to } = state.selection.main;
  const head = state.doc.lineAt(from);
  const end = state.doc.lineAt(to);
  const lead = state.sliceDoc(head.from, from).trim() ? '\n\n' : '';
  const tail = state.sliceDoc(to, end.to).trim() ? '\n\n' : '';
  const insert = `${lead}${TABLE_TEMPLATE}${tail}`;
  return {
    changes: { from, to, insert },
    selection: { anchor: from + lead.length + 2 },
    userEvent: 'input.table',
  };
}

/** 光标所在行现在几级标题（0 = 不是标题），右键菜单的勾选用它。 */
export function headingLevelOf(state: EditorState): number {
  const line = state.doc.lineAt(state.selection.main.from);
  const hit = /^ {0,3}(#{1,6})[ \t]+/.exec(line.text);
  return hit ? hit[1].length : 0;
}

/**
 * 敲完开头那行围栏按回车，自动补一个空行和收尾行：光标落在空行里，直接开始写。
 *
 * 只在「这一行是开头、而全文里还没有它对应的收尾」时补——已经有一段代码在写、或者下面
 * 已经有收尾行，回车就照常换行，不替你改结构。缩进跟着开口行，收尾用同样的标记。
 */
export function continueFence(state: EditorState): TransactionSpec | null {
  const { from, to } = state.selection.main;
  if (from !== to) return null;
  const line = state.doc.lineAt(from);
  if (from !== line.to) return null;

  const open = /^(\s{0,3})(`{3,}|~{3,})(.*)$/.exec(line.text);
  if (!open) return null;
  const marker = open[2];
  const char = marker[0];

  // 这一行之前有没有一段还没收尾的围栏：有的话这就是正文，回车照常。
  let inside = false;
  let fenceChar: string | null = null;
  let fenceLen = 0;
  for (let n = 1; n < line.number; n++) {
    const text = state.doc.line(n).text;
    const hit = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    if (!hit) continue;
    if (!inside) {
      inside = true;
      fenceChar = hit[1][0];
      fenceLen = hit[1].length;
    } else if (hit[1][0] === fenceChar && hit[1].length >= fenceLen && !hit[2].trim()) {
      inside = false;
      fenceChar = null;
      fenceLen = 0;
    }
  }
  if (inside) return null;

  // 后面已经有收尾行：这一行只是既有代码块的开口，不该再补一条。
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const text = state.doc.line(n).text;
    const hit = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(text);
    if (hit && hit[1][0] === char && hit[1].length >= marker.length) return null;
  }

  return {
    changes: { from: line.to, insert: `\n\n${open[1]}${marker}` },
    selection: { anchor: line.to + 1 },
    userEvent: 'input',
  };
}
