import { describe, expect, it } from 'vitest';
import { defaultToolbarLayout, TOOLBAR_ITEMS, toolbarScopeOf } from '../src/toolbarlayout';
import { makeShellToolPage, shellPageName } from '../src/workspace';

describe('Shell 页', () => {
  it('是工具箱里的单例工具页，工具栏归 shell scope', () => {
    const page = makeShellToolPage();
    expect(page.kind).toBe('shell');
    expect(page.path).toBe('');
    expect(shellPageName(page)).toBe('Shell');
    expect(toolbarScopeOf(page)).toBe('shell');
  });

  it('默认工具栏只放刷新扫描 / 历史 / 源码', () => {
    const layout = defaultToolbarLayout('shell');
    const ids = Object.values(layout.order).flat();
    expect(ids).toEqual(['shell-refresh', 'shell-history', 'shell-source']);
    expect(ids.every((id) => TOOLBAR_ITEMS[id])).toBe(true);
  });
});
