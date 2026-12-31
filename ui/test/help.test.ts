import { describe, expect, test } from 'vitest';
import helpZh from '../src/docs/help.md?raw';
import helpEn from '../src/docs/help.en.md?raw';
import undoSource from '../src/undo.ts?raw';
import mainSource from '../src/main.ts?raw';
import actionsSource from '../src/actions.ts?raw';
import editorSource from '../src/editor/index.ts?raw';
import menuSource from '../../src/main.rs?raw';
import { UNDO_DEPTH } from '../src/undo';

/** 帮助里一条快捷键是从标题到下一个空行的那一段。 */
function section(text: string, marker: string): string {
  const at = text.indexOf(marker);
  expect(at, `帮助里找不到「${marker}」`).toBeGreaterThanOrEqual(0);
  const end = text.indexOf('\n\n', at);
  return text.slice(at, end < 0 ? undefined : end);
}

/** 快捷键表的第一列，逐行取（去掉加粗记号）。 */
function shortcutKeys(text: string, marker: string): string[] {
  const at = text.indexOf(marker);
  expect(at, `帮助里找不到「${marker}」`).toBeGreaterThanOrEqual(0);
  const keys: string[] = [];
  let seen = false;
  for (const line of text.slice(at).split('\n').slice(1)) {
    if (!line.startsWith('|')) {
      if (seen) break;
      continue;
    }
    seen = true;
    const cell = line.split('|')[1].trim().replace(/\*\*/g, '');
    if (cell === '键' || cell === 'Key' || /^-+$/.test(cell)) continue;
    keys.push(cell);
  }
  return keys;
}

const helpKeys = (text: string, marker: string) =>
  shortcutKeys(text, marker).flatMap((cell) => cell.split(' / ').flatMap((part) => part.split(/\s+/))).filter((key) => key.includes('⌘'));

describe('帮助里的快捷键', () => {
  test('中英两张快捷键表逐行对齐（英文的 Space 就是中文的空格）', () => {
    const zh = shortcutKeys(helpZh, '## 快捷键');
    const en = shortcutKeys(helpEn, '## Shortcuts').map((cell) => cell.replace('Space', '空格'));
    expect(en).toEqual(zh);
  });

  test('每张表里出现的 ⌘ 键都能在代码里找到处理分支', () => {
    // 从代码里收「已处理」的键：原生菜单加速键、main.ts 的 meta 分支、actions 的提示词、
    // 编辑器的 ⌘F / ⌥⌘F。注释和文案里提一嘴不算，所以只认表达式形态。
    const handled = new Set<string>();
    const mods = (line: string) =>
      (line.includes('event.shiftKey') && !line.includes('!event.shiftKey') ? '⇧' : '') +
      (line.includes('event.altKey') && !line.includes('!event.altKey') ? '⌥' : '');
    const named: Record<string, string> = { Enter: '↵', Backspace: '⌫', arrowup: '↑', arrowdown: '↓' };
    const codes: Record<string, string> = { Comma: ',', Period: '.', Backslash: '\\', NumpadAdd: '+', NumpadSubtract: '-' };
    const canon = (token: string) =>
      ['⌃', '⌥', '⌘', '⇧'].filter((m) => token.includes(m)).join('') +
      [...token].filter((c) => !'⌃⌥⌘⇧'.includes(c)).join('');
    const metaAt = mainSource.indexOf('const meta = event.metaKey');
    const metaBlock = mainSource.slice(metaAt, mainSource.indexOf('switch (event.key)', metaAt));
    for (const line of metaBlock.split('\n')) {
      for (const hit of line.matchAll(/(?:event\.)?key(?:\.toLowerCase\(\))? === '([^']+)'/g)) {
        const key = named[hit[1]] ?? (hit[1].length === 1 ? hit[1].toUpperCase() : '');
        if (key) handled.add(canon(mods(line) + '⌘' + key));
      }
      for (const hit of line.matchAll(/event\.code === '([A-Za-z]+)'/g)) {
        if (codes[hit[1]]) handled.add(canon(mods(line) + '⌘' + codes[hit[1]]));
      }
      if (/\/\^\[1-9\]\$\/\.test\(key\)/.test(line)) handled.add(canon('⌘1–9'));
    }
    for (const line of `${mainSource}\n${editorSource}`.split('\n')) {
      if (!/event\.metaKey \|\| event\.ctrlKey|event\.ctrlKey \|\| event\.metaKey/.test(line)) continue;
      for (const hit of line.matchAll(/(?:event\.)?key(?:\.toLowerCase\(\))? === '([^']+)'/g)) {
        const key = named[hit[1]] ?? (hit[1].length === 1 ? hit[1].toUpperCase() : '');
        if (key) handled.add(canon(mods(line) + '⌘' + key));
      }
    }
    for (const hit of actionsSource.matchAll(/hint: '([^']+)'/g)) handled.add(canon(hit[1]));
    for (const hit of menuSource.matchAll(/CmdOrCtrl\+([A-Za-z0-9.,/;=+-])/g)) handled.add(canon('⌘' + hit[1].toUpperCase()));
    // ⌥⌘F 在编辑器的 keydown 里：⌘F 的分支把 event.altKey 传给 openFind。
    if (editorSource.includes('openFind(view, event.altKey)')) handled.add(canon('⌥⌘F'));

    for (const key of [...helpKeys(helpZh, '## 快捷键'), ...helpKeys(helpEn, '## Shortcuts')]) {
      expect(handled.has(canon(key)), `帮助写了 ${key}，代码里没有处理分支`).toBe(true);
    }
  });

  test('文件剪贴板与撤销由 main.ts 接住', () => {
    for (const id of ['edit:copy', 'edit:cut', 'edit:paste', 'edit:undo']) expect(mainSource).toContain(`id === '${id}'`);
    for (const fn of ['copySelection', 'pasteInto', 'undoLast']) expect(mainSource).toContain(`function ${fn}(`);
  });

  test('中英两版都写了剪贴板的四种情形', () => {
    for (const text of [section(helpZh, '**⌘C**'), section(helpEn, '**⌘C**')]) {
      for (const key of ['⌘C', '⌘X', '⌘V']) expect(text).toContain(key);
      expect(text).toContain('Finder');
    }
  });
});

describe('帮助里的暂存区与工具箱', () => {
  const zhStage = section(helpZh, '暂存区是侧栏最底下');
  const enStage = section(helpEn, 'The Staging Area is the bottom row');
  const zhBox = section(helpZh, '工具箱在底栏');
  const enBox = section(helpEn, 'The toolbox sits in the bottom bar');

  test('暂存区只记路径、退出即清空，与 ⌘C / ⌘X 的剪贴板分开', () => {
    for (const word of ['只记路径', '退出即清空', '⌘C', '⌘X']) expect(zhStage).toContain(word);
    for (const word of ['remember', 'quit', '⌘C', '⌘X']) expect(enStage.toLowerCase()).toContain(word.toLowerCase());
    // 内部字段不进帮助正文：只写用户看得见的入口与行为。
    for (const text of [helpZh, helpEn]) {
      for (const internal of ['store.staged', 'state.json', 'scratch.json', 'hosts.json']) expect(text).not.toContain(internal);
    }
  });

  test('工具箱点名的工具 == main.ts setToolboxTools 的实际工具表', () => {
    const at = mainSource.indexOf('setToolboxTools([');
    expect(at).toBeGreaterThanOrEqual(0);
    const block = mainSource.slice(at, mainSource.indexOf(']);', at));
    const ids = [...block.matchAll(/id: '([a-z]+)'/g)].map((hit) => hit[1]);
    const names = [...block.matchAll(/name: \(\) => (?:t\('([^']+)'\)|'([^']+)')/g)].map((hit) => hit[1] ?? hit[2]);
    // 帮助里点名的就是这几枚：中文用页面名，英文用英文界面上显示的名字。
    expect(ids).toEqual(['scratch', 'hosts', 'shell']);
    const en: Record<string, string> = { 便签: 'Scratch' };
    for (const name of names) {
      expect(section(helpZh, '工具箱在底栏'), `中文帮助没写工具箱里的「${name}」`).toContain(name);
      expect(section(helpEn, 'The toolbox sits in the bottom bar'), `英文帮助没写工具箱里的「${name}」`).toContain(en[name] ?? name);
    }
    // 工具箱是启动器、不占面板区；Hosts / Shell 在这里有可寻的入口，不只挂在 ⌘S 那一行。
    for (const word of ['启动器', '不占面板区']) expect(zhBox).toContain(word);
    for (const word of ['launcher', 'pane group']) expect(enBox).toContain(word);
  });
});

describe('帮助里的三种缝', () => {
  const zh = section(helpZh, '顶栏空白处拖动窗口');
  const en = section(helpEn, 'Drag empty toolbar space');

  test('侧栏右缘与分栏缝记到重启，表头竖缝只记这一趟（中英逐句对齐）', () => {
    // 笼统的「比例会记住」曾把只活一趟的表头列宽也算进去，两版都不许再出现。
    expect(helpZh).not.toContain('比例会记住');
    expect(helpEn).not.toContain('ratios are remembered');
    for (const word of ['侧栏右缘', '分栏缝', '表头竖缝', '重启还在', '换面板回来还在', '重启回默认']) expect(zh).toContain(word);
    for (const word of ['sidebar edge', 'split seams', 'header seams', 'across restarts', 'switching panes', 'reset on restart']) expect(en).toContain(word);
  });
});

describe('帮助里的撤销范围与栈深', () => {
  // 帮助文案 → buildUndo 的 case。buildUndo 增删分支而帮助没跟，下面的集合比较就会失败。
  const OPS = [
    { zh: '复制', en: 'copy', cases: ['copy'] },
    { zh: '移动', en: 'move', cases: ['move'] },
    { zh: '重命名', en: 'rename', cases: ['rename'] },
    { zh: '新建文件与文件夹', en: 'new file or folder', cases: ['mkdir', 'makeFile'] },
    { zh: '压缩', en: 'compress', cases: ['compress'] },
    { zh: '解压', en: 'extract', cases: ['extract'] },
    { zh: '移到废纸篓', en: 'Move to Trash', cases: ['trash'] },
  ];

  test('帮助列的可撤操作 == buildUndo 的 case 集合', () => {
    const kinds = [...undoSource.matchAll(/case '([A-Za-z]+)':/g)].map((hit) => hit[1]).sort();
    expect(kinds).toEqual(OPS.flatMap((op) => op.cases).sort());
    const zh = section(helpZh, '**⌘Z** 撤销文件操作');
    const en = section(helpEn, '**⌘Z** undoes file operations');
    for (const op of OPS) {
      expect(zh, `中文帮助漏了「${op.zh}」`).toContain(op.zh);
      expect(en, `英文帮助漏了「${op.en}」`).toContain(op.en);
    }
  });

  test('帮助写的栈深 == UNDO_DEPTH', () => {
    expect(section(helpZh, '**⌘Z** 撤销文件操作')).toContain(`${UNDO_DEPTH} 步`);
    expect(section(helpEn, '**⌘Z** undoes file operations')).toContain(`${UNDO_DEPTH} steps`);
  });
});