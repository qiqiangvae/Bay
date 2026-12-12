import { afterEach, describe, expect, test } from 'vitest';
import { resolveLocale, setLocale, t, uiLang } from '../src/i18n';

afterEach(() => setLocale('zh-Hans'));

describe('resolveLocale', () => {
  test('显式档位不看系统语言', () => {
    expect(resolveLocale('zh-Hans', 'en-US')).toBe('zh-Hans');
    expect(resolveLocale('en', 'zh-Hans-CN')).toBe('en');
  });

  test('跟随系统：中文系落简体，其余与空值落英文', () => {
    expect(resolveLocale('system', 'zh-Hans-CN')).toBe('zh-Hans');
    expect(resolveLocale('system', 'zh-Hant-TW')).toBe('zh-Hans');
    expect(resolveLocale('system', 'en-US')).toBe('en');
    expect(resolveLocale('system', 'ja-JP')).toBe('en');
    // 探测不到系统语言（空串）时保持应用的原语言，而不是把中文用户甩到英文。
    expect(resolveLocale('system', '')).toBe('zh-Hans');
  });
});

describe('t', () => {
  test('中文原样返回，占位符照填', () => {
    expect(uiLang()).toBe('zh-Hans');
    expect(t('复制')).toBe('复制');
    expect(t('将 {n} 项移到废纸篓', { n: 3 })).toBe('将 3 项移到废纸篓');
  });

  test('英文查表，缺译回退中文', () => {
    setLocale('en');
    expect(t('复制')).toBe('Copy');
    expect(t('移到废纸篓')).toBe('Move to Trash');
    expect(t('这句还没翻')).toBe('这句还没翻');
    // 字重三档：标签走变量，不会进 t() 字面量扫描，这里补一条直查。
    expect([t('常规'), t('中等'), t('加粗')]).toEqual(['Regular', 'Medium', 'Bold']);
  });

  test('带数量的句子按单复数选', () => {
    setLocale('en');
    expect(t('{n} 项', { n: 1 })).toBe('1 item');
    expect(t('{n} 项', { n: 3 })).toBe('3 items');
    expect(t('将 {n} 项移到废纸篓', { n: 1 })).toBe('Move 1 item to Trash');
    // 中文不分单复数，两种都走源文案。
    setLocale('zh-Hans');
    expect(t('{n} 项', { n: 1 })).toBe('1 项');
  });

  test('英文下也替换占位符，没给的占位符原样留着', () => {
    setLocale('en');
    expect(t('工作区 {n}', { n: 2 })).toBe('Workspace 2');
    expect(t('工作区 {n}')).toBe('Workspace {n}');
  });
});

/* ============================== 全量兜底 ============================== */

import EN from '../src/i18n.en';
import agentPart from '../src/i18n/agent';
import commonPart from '../src/i18n/common';
import editorPart from '../src/i18n/editor';
import hostsPart from '../src/i18n/hosts';
import mainPart from '../src/i18n/main';
import settingsPart from '../src/i18n/settings';
import shellPart from '../src/i18n/shell';
import shelltoolPart from '../src/i18n/shelltool';
import widgetsPart from '../src/i18n/widgets';

/** 源码原文（Vite 的 `?raw`），扫描用；语言表自己排除在外——它的键就是源文案，验它等于自证。 */
const SOURCES = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** 源码里的 `t('…')` / `` t(`…`) `` 字面量：`t(` 前一个字节是标识符字符的不算（`createElement('div')` 之类）。 */
function literalsIn(source: string): string[] {
  const code = source
    .split('\n')
    .map((line) => (line.trim().startsWith('//') ? '' : line))
    .join('\n');
  const found: string[] = [];
  let from = 0;
  for (;;) {
    const at = code.indexOf('t(', from);
    if (at < 0) return found;
    from = at + 2;
    if (at > 0 && /[A-Za-z0-9_$]/.test(code[at - 1])) continue;
    const rest = code.slice(from).replace(/^\s+/, '');
    const quote = rest[0];
    if (quote !== "'" && quote !== '`') continue;
    const end = rest.indexOf(quote, 1);
    if (end < 0) continue;
    // 字面量按 JS 规则还原：`\n` 这类转义在运行时是换行，表里的键也写成转义，两边要同形。
    found.push(
      rest
        .slice(1, end)
        .replace(/\\([\\'"`nrt])/g, (_, ch: string) => ({ n: '\n', r: '\r', t: '\t' })[ch] ?? ch),
    );
  }
}

test('英文表覆盖源码里每个 t() 字面量', () => {
  const missing: string[] = [];
  for (const [file, source] of Object.entries(SOURCES)) {
    if (file.startsWith('../src/i18n/')) continue;
    for (const text of literalsIn(source)) {
      if (EN[text] === undefined) missing.push(`${file}: ${text}`);
    }
  }
  expect(missing).toEqual([]);
});

test('译文分片之间没有重复的键', () => {
  const parts = { commonPart, shellPart, shelltoolPart, widgetsPart, settingsPart, mainPart, agentPart, editorPart, hostsPart };
  const seen = new Map<string, string>();
  const dup: string[] = [];
  for (const [name, part] of Object.entries(parts)) {
    for (const key of Object.keys(part)) {
      const owner = seen.get(key);
      if (owner) dup.push(`${key}（${owner} / ${name}）`);
      else seen.set(key, name);
    }
  }
  expect(dup).toEqual([]);
});

test('译文与源文案的占位符一一对应', () => {
  const holes = (text: string) => (text.match(/\{(\w+)\}/g) ?? []).sort().join(',');
  const bad: string[] = [];
  for (const [source, english] of Object.entries(EN)) {
    // 单复数两种写法都要跟源文案用同一组占位符。
    const forms = Array.isArray(english) ? english : [english];
    for (const form of forms) {
      if (holes(source) !== holes(form)) bad.push(`${source} → ${form}`);
    }
  }
  expect(bad).toEqual([]);
});
