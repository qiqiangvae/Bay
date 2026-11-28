import { describe, expect, it } from 'vitest';
import { ACTIONS, TOOLBAR_ACTIONS, TOOLBAR_GROUPS, actionLabel, toolbarHTML, type ActionCtx } from '../src/actions';
import type { Page } from '../src/types';

function page(mode: Page['mode'] = 'list', kind: Page['kind'] = 'dir'): Page {
  return {
    id: 'p1',
    kind,
    path: kind === 'settings' ? '' : '/Users/ada/Desktop',
    pinned: false,
    hist: kind === 'settings' ? [] : ['/Users/ada/Desktop'],
    idx: 0,
    mode,
    sort: { key: 'name', dir: 1 },
  };
}

function ctx(over: Partial<ActionCtx> = {}): ActionCtx {
  return { page: page(), sel: 0, hasTarget: false, showHidden: false, ...over };
}

const enabled = (id: keyof typeof ACTIONS, c: ActionCtx) => ACTIONS[id].enabled(c);

describe('动作可用性', () => {
  it('重命名与删除要选中才可用', () => {
    expect(enabled('rename', ctx())).toBe(false);
    expect(enabled('trash', ctx())).toBe(false);
    expect(enabled('rename', ctx({ sel: 2 }))).toBe(true);
    expect(enabled('trash', ctx({ sel: 2 }))).toBe(true);
  });

  it('复制/移动既要选中又要另一个面板', () => {
    expect(enabled('copyTo', ctx({ sel: 1 }))).toBe(false);
    expect(enabled('copyTo', ctx({ sel: 1, hasTarget: true }))).toBe(true);
    expect(enabled('moveTo', ctx({ hasTarget: true }))).toBe(false);
    expect(enabled('moveTo', ctx({ sel: 1, hasTarget: true }))).toBe(true);
  });

  it('分栏不限面板数，设置页不能分栏', () => {
    expect(enabled('splitRow', ctx())).toBe(true);
    expect(enabled('splitCol', ctx())).toBe(true);
    expect(enabled('splitRow', ctx({ page: page('list', 'settings') }))).toBe(false);
    expect(enabled('splitCol', ctx({ page: page('list', 'settings') }))).toBe(false);
  });

  it('设置页上目录类动作全部不可用，只剩隐藏文件开关', () => {
    const c = ctx({ page: page('list', 'settings'), sel: 3, hasTarget: true });
    for (const id of ['copyPath', 'newFolder', 'rename', 'trash', 'copyTo', 'moveTo', 'splitRow', 'splitCol', 'view', 'sort'] as const) {
      expect(enabled(id, c)).toBe(false);
    }
    expect(enabled('hidden', c)).toBe(true);
  });

  it('隐藏文件开关的标签跟着状态走', () => {
    expect(actionLabel('hidden', ctx())).toBe('显示隐藏文件');
    expect(actionLabel('hidden', ctx({ showHidden: true }))).toBe('隐藏隐藏文件');
  });
});

describe('窗口工具栏', () => {
  it('动作表里的每个动作都上工具栏，一个不漏', () => {
    expect([...TOOLBAR_ACTIONS].sort()).toEqual(Object.keys(ACTIONS).sort());
  });

  it('工具栏自带分组竖线与 ⋯，禁用态与低频标记落在按钮上', () => {
    const html = toolbarHTML(ctx());
    expect(html.split('class="wsep"')).toHaveLength(TOOLBAR_GROUPS.length);
    expect(html).toContain('data-wact="more"');
    expect(html).toContain('class="wt low" data-wact="copyPath"');
    expect(html).toContain('data-wact="rename" title="重命名 F2" disabled');
  });
});
