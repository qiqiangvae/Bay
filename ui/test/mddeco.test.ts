import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { describe, expect, it } from 'vitest';
import { markdownDecorations, pointerLineField } from '../src/editor/md/mddeco';

const DOC = ['# 一级标题', '', '普通段落里 **加粗**、*斜体* 与 `代码`。', '', '> 引用一行'].join('\n');

type Marker = { text: string; open: boolean };

/** 只取「标记」那类装饰（收起的/露出的），行装饰不在这个测试的关注范围里。 */
function markersOf(state: EditorState, rendered = false): Marker[] {
  const set = markdownDecorations(state, [{ from: 0, to: state.doc.length }], rendered, '/tmp');
  const out: Marker[] = [];
  for (let iter = set.iter(); iter.value; iter.next()) {
    const cls = iter.value.spec.class as string | undefined;
    if (cls !== 'cm-mark-open' && cls !== 'cm-mark-hidden') continue;
    out.push({ text: state.sliceDoc(iter.from, iter.to), open: cls === 'cm-mark-open' });
  }
  return out;
}

function stateAt(cursor: number): EditorState {
  return EditorState.create({
    doc: DOC,
    selection: { anchor: cursor },
    extensions: [markdown({ base: markdownLanguage }), pointerLineField],
  });
}

const markers = (cursor: number, rendered = false): Marker[] => markersOf(stateAt(cursor), rendered);

/** 一段文字里的第 n 个字的位置（中文按 UTF-16 一个单位算，这里够用）。 */
function pos(needle: string, offset: number): number {
  const at = DOC.indexOf(needle);
  expect(at).toBeGreaterThan(-1);
  return at + offset;
}

describe('markdown 标记的露出粒度', () => {
  it('光标压在加粗正文里：整行的行内标记都收着，只有加粗是加粗', () => {
    const list = markers(pos('加粗', 1));
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((marker) => !marker.open)).toBe(true);
  });

  it('光标贴着开口的 **：成对的两颗一起露，不会只剩半截源码', () => {
    const list = markers(pos('加粗', -2));
    expect(list.filter((marker) => marker.open)).toEqual([
      { text: '**', open: true },
      { text: '**', open: true },
    ]);
  });

  it('预览态一颗都不露', () => {
    expect(markers(pos('加粗', 1), true).every((marker) => !marker.open)).toBe(true);
  });

  it('行级标记按行：光标在标题行里，# 露；光标挪到段落行，# 收起', () => {
    const onHeading = markers(1).filter((marker) => marker.text.startsWith('#'));
    expect(onHeading).toEqual([{ text: '# ', open: true }]);
    const offHeading = markers(pos('普通段落', 2)).filter((marker) => marker.text.startsWith('#'));
    expect(offHeading).toEqual([{ text: '# ', open: false }]);
  });
});

describe('成对标记的露出', () => {
  it('`[123]`：光标在 3 与 ] 之间时两颗方括号一起露，不会只剩 `123]`', () => {
    const open = allDecos(stateWith('[123]', 4))
      .filter((deco) => deco.cls === 'cm-mark-open')
      .map((deco) => deco.text);
    expect(open).toEqual(['[', ']']);
  });

  it('`[123]`：光标在正文中间时整段收起', () => {
    expect(allDecos(stateWith('[123]', 2)).filter((deco) => deco.cls === 'cm-mark-open')).toEqual([]);
  });

  it('行内链接贴着收尾方括号：整条源码（含地址）一起露，不会只剩多余的括号', () => {
    const doc = '[文字](https://a.com)';
    const open = allDecos(stateWith(doc, doc.indexOf(']')))
      .filter((deco) => deco.cls === 'cm-mark-open')
      .map((deco) => deco.text);
    expect(open).toEqual(['[', ']', '(', 'https://a.com', ')']);
  });
});

describe('带选区时露多少', () => {
  /** 选区从段落行开头拖到引用行：只有光标（拖动的那一端）所在行露标记。 */
  const selected = (head: number): EditorState =>
    EditorState.create({
      doc: DOC,
      selection: { anchor: pos('普通段落', 0), head },
      extensions: [markdown({ base: markdownLanguage }), pointerLineField],
    });

  it('拖选跨两行：光标在引用行，只有引用行的标记露，段落行保持渲染', () => {
    const list = markersOf(selected(pos('引用一行', 2)));
    const open = list.filter((marker) => marker.open).map((marker) => marker.text);
    expect(open).toEqual(['>']);
  });

  it('拖到行首方向也一样：光标在段落行，段落行的标记全露，引用行不露', () => {
    const list = markersOf(selected(pos('普通段落', 1)));
    const open = list.filter((marker) => marker.open).map((marker) => marker.text);
    expect(open).toEqual(['**', '**', '*', '*', '`', '`']);
  });
});

describe('鼠标点一下露源码', () => {
  it('点进段落：这一行的行内标记全露，包括没被光标压住的那几颗', () => {
    const clicked = stateAt(0).update({
      selection: { anchor: pos('普通段落', 2) },
      userEvent: 'select.pointer',
    }).state;
    const list = markersOf(clicked);
    expect(list.filter((marker) => marker.open).map((marker) => marker.text)).toEqual(['**', '**', '*', '*', '`', '`']);
  });

  it('一打字就收回去，回到行内即时渲染', () => {
    const clicked = stateAt(0).update({
      selection: { anchor: pos('普通段落', 2) },
      userEvent: 'select.pointer',
    }).state;
    const typed = clicked.update({ changes: { from: pos('普通段落', 2), insert: 'X' }, userEvent: 'input' }).state;
    expect(markersOf(typed).every((marker) => !marker.open)).toBe(true);
  });

  it('改用键盘挪光标也收回去', () => {
    const clicked = stateAt(0).update({
      selection: { anchor: pos('普通段落', 2) },
      userEvent: 'select.pointer',
    }).state;
    const moved = clicked.update({ selection: { anchor: pos('普通段落', 4) }, userEvent: 'select' }).state;
    expect(markersOf(moved).every((marker) => !marker.open)).toBe(true);
  });
});

describe('图片与任务清单', () => {
  const DOC2 = '![图](pic.png)\n\n- [ ] 待办\n- [x] 完成';

  /** 换成 widget 的那些区间：图片与勾选框。 */
  function widgetsOf(state: EditorState, rendered = false): string[] {
    const set = markdownDecorations(state, [{ from: 0, to: state.doc.length }], rendered, '/tmp');
    const out: string[] = [];
    for (let iter = set.iter(); iter.value; iter.next()) {
      if (iter.value.spec.widget) out.push(`${iter.from}-${iter.to}`);
    }
    return out;
  }

  const at = (cursor: number): EditorState =>
    EditorState.create({
      doc: DOC2,
      selection: { anchor: cursor },
      extensions: [markdown({ base: markdownLanguage }), pointerLineField],
    });

  it('预览态把整张图与两个勾选框都换成控件', () => {
    // `- ` 换成零宽占位（任务行的圆点让给勾选框），所以每行多一段控件。
    expect(widgetsOf(at(0), true)).toEqual(['0-13', '15-17', '17-20', '24-26', '26-29']);
  });

  it('光标进哪一行，哪一行的控件就退回源码', () => {
    // 光标在图片那一行：源码露出来，图改成挂在行末的零宽控件（图不消失），下面两个勾选框照旧。
    expect(widgetsOf(at(0))).toEqual(['13-13', '15-17', '17-20', '24-26', '26-29']);
    // 光标在第一个任务里：那个勾选框露源码，图片与另一个仍是控件。
    expect(widgetsOf(at(22))).toEqual(['0-13', '15-17', '24-26', '26-29']);
  });
});

describe('指向本地图片的链接', () => {
  // 漏写 `!` 的图片（`[a.jpg](pic.jpg)`）与一条普通链接并排放。
  const DOC3 = '[a.jpg](pic.jpg)\n\n[报告](r.pdf)';

  function widgetsOf(state: EditorState, rendered = false): string[] {
    const set = markdownDecorations(state, [{ from: 0, to: state.doc.length }], rendered, '/tmp');
    const out: string[] = [];
    for (let iter = set.iter(); iter.value; iter.next()) {
      if (iter.value.spec.widget) out.push(`${iter.from}-${iter.to}`);
    }
    return out;
  }

  const at = (cursor: number): EditorState =>
    EditorState.create({
      doc: DOC3,
      selection: { anchor: cursor },
      extensions: [markdown({ base: markdownLanguage }), pointerLineField],
    });

  it('预览态把本地图片链接换成图片控件，普通链接不动', () => {
    expect(widgetsOf(at(0), true)).toEqual([`0-${DOC3.indexOf('\n')}`]);
  });

  it('光标压在这一行时源码露出来，图挂到行末（零宽控件）', () => {
    const end = DOC3.indexOf('\n');
    expect(widgetsOf(at(2))).toEqual([`${end}-${end}`]);
  });
});

/* ============================== 列表、setext、链接、图片标签 ============================== */

type Deco = { from: number; to: number; text: string; cls?: string; attrs?: Record<string, string>; widget: boolean };

function allDecos(state: EditorState, rendered = false): Deco[] {
  const set = markdownDecorations(state, [{ from: 0, to: state.doc.length }], rendered, '/tmp');
  const out: Deco[] = [];
  for (let iter = set.iter(); iter.value; iter.next()) {
    out.push({
      from: iter.from,
      to: iter.to,
      text: state.sliceDoc(iter.from, iter.to),
      cls: iter.value.spec.class as string | undefined,
      attrs: iter.value.spec.attributes as Record<string, string> | undefined,
      widget: !!iter.value.spec.widget,
    });
  }
  return out;
}

const stateWith = (doc: string, cursor = 0): EditorState =>
  EditorState.create({ doc, selection: { anchor: cursor }, extensions: [markdown({ base: markdownLanguage }), pointerLineField] });

describe('列表标记', () => {
  it('无序列表的圆点连同后面的空格换成控件，预览态不再露出 `-`', () => {
    const doc = '- 一\n- 二';
    const list = allDecos(stateWith(doc), true);
    const widgets = list.filter((deco) => deco.widget);
    expect(widgets.map((deco) => deco.text)).toEqual(['- ', '- ']);
  });

  it('有序列表保留数字，只换成正文字形', () => {
    const list = allDecos(stateWith('1. 一\n2. 二'), true);
    expect(list.filter((deco) => deco.widget)).toEqual([]);
    expect(list.filter((deco) => deco.cls === 'cm-list-num').map((deco) => deco.text)).toEqual(['1.', '2.']);
  });

  it('实时态光标压住圆点的字符时退回源码', () => {
    const state = stateWith('- 一', 1);
    expect(allDecos(state).filter((deco) => deco.widget)).toEqual([]);
  });
});

describe('setext 标题与 front matter', () => {
  it('下划线写法的标题也按标题放大', () => {
    const list = allDecos(stateWith('标题\n===\n\n正文'), true);
    expect(list.filter((deco) => deco.cls === 'cm-h1')).toHaveLength(1);
  });

  it('front matter 整段不装饰：`---` 不再变成分隔线或 setext', () => {
    const doc = '---\ntitle: hi\n---\n\n# 标题';
    const frontEnd = doc.indexOf('\n# ');
    const inside = allDecos(stateWith(doc), true).filter((deco) => deco.from < frontEnd);
    expect(inside).toEqual([]);
  });
});

describe('链接的几处收尾', () => {
  it('`"标题"` 不再漏在正文里', () => {
    const list = allDecos(stateWith('[文字](https://a.com "标题")'), true);
    expect(list.filter((deco) => deco.cls === 'cm-mark-hidden').map((deco) => deco.text)).toContain('"标题"');
  });

  it('引用式链接收起 `[ref]`，并留一个待解析的标签', () => {
    const doc = '[文字][ref]\n\n[ref]: https://a.com';
    const list = allDecos(stateWith(doc), true);
    const link = list.find((deco) => deco.cls === 'cm-link' && deco.attrs?.['data-md-ref']);
    expect(link?.attrs?.['data-md-ref']).toBe('ref');
    expect(list.filter((deco) => deco.cls === 'cm-mark-hidden').map((deco) => deco.text)).toContain('[ref]');
  });

  it('自动链接的地址是可见文字，并带可点的地址', () => {
    const list = allDecos(stateWith('<https://x.test>'), true);
    const url = list.find((deco) => deco.cls === 'cm-link');
    expect(url?.text).toBe('<https://x.test>');
    expect(url?.attrs?.['data-md-href']).toBe('https://x.test');
    // 尖括号收起，地址本身不藏。
    expect(list.filter((deco) => deco.cls === 'cm-mark-hidden').map((deco) => deco.text)).toEqual(['<', '>']);
  });
});

describe('`<img>` 标签', () => {
  it('预览态换成图片控件，光标在这一行时源码露出来、图挂到行末', () => {
    const doc = '<img src="pic.png" width="200" align="center">';
    const preview = allDecos(stateWith(doc), true);
    expect(preview.filter((deco) => deco.widget)).toHaveLength(1);
    const editing = allDecos(stateWith(doc, 3)).filter((deco) => deco.widget);
    expect(editing).toHaveLength(1);
    // 控件挪到行末：`from === to === 行尾`，原来的标签不再被替换。
    expect([editing[0].from, editing[0].to]).toEqual([doc.length, doc.length]);
  });
});

describe('代码块', () => {
  const DOC4 = '```java\nint a = 1;\n```\n\n后面';
  const bodyAt = DOC4.indexOf('int a');
  const fenceAt = 0;

  const on = (doc: string, cursor: number): Deco[] => allDecos(stateWith(doc, cursor));

  it('光标在外面：代码头接管围栏行，两条围栏都收起来', () => {
    const list = on(DOC4, DOC4.indexOf('后面'));
    // 开头那行换成代码头（语言 + 复制），收尾那行当卡片的底边。
    expect(list.filter((deco) => deco.widget)).toHaveLength(1);
    expect(list.filter((deco) => deco.cls === 'cm-fence-head')).toHaveLength(1);
    expect(list.filter((deco) => deco.cls === 'cm-fence-close')).toHaveLength(1);
    expect(list.filter((deco) => deco.cls?.includes('cm-fence-end'))).toHaveLength(0);
  });

  it('光标在代码里：两条围栏与语言一起露出来，代码头让位', () => {
    const list = on(DOC4, bodyAt);
    expect(list.filter((deco) => deco.widget)).toEqual([]);
    // 围栏行的标记是露出的（不是藏起来的），卡片上下各由一条围栏收口。
    const marks = list.filter((deco) => deco.cls === 'cm-mark-open' || deco.cls === 'cm-mark-hidden');
    expect(marks.filter((deco) => deco.cls === 'cm-mark-hidden')).toEqual([]);
    expect(marks.map((deco) => deco.text)).toEqual(['```', 'java', '```']);
    const lines = list.filter((deco) => deco.cls?.startsWith('cm-fence'));
    expect(lines.map((deco) => deco.cls)).toEqual(['cm-fence-mark cm-fence-top', 'cm-fence', 'cm-fence-mark cm-fence-bottom']);
  });

  it('光标停在开头围栏行也一样：语言不藏', () => {
    const list = on(DOC4, fenceAt);
    const marks = list.filter((deco) => deco.cls?.startsWith('cm-mark'));
    expect(marks.map((deco) => [deco.text, deco.cls])).toEqual([
      ['```', 'cm-mark-open'],
      ['java', 'cm-mark-open'],
      ['```', 'cm-mark-open'],
    ]);
  });

  it('没写收尾围栏：最后一行正文自己收口', () => {
    const doc = '```\nint a = 1;';
    const list = on(doc, doc.length);
    expect(list.filter((deco) => deco.cls?.includes('cm-fence-end'))).toHaveLength(1);
  });

  it('空块又没语言：开头那行连高度一起收掉，卡片的顶由收尾行给', () => {
    const doc = '```\n```\n\n后面';
    const list = on(doc, doc.length);
    expect(list.filter((deco) => deco.widget)).toEqual([]);
    expect(list.filter((deco) => deco.cls === 'cm-fence-blank')).toHaveLength(1);
    expect(list.filter((deco) => deco.cls === 'cm-fence-close')).toHaveLength(1);
  });
});
