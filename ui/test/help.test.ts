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