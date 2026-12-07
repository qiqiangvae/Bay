import { describe, expect, it } from 'vitest';
import {
  cleanToolbarPrefs,
  defaultToolbarLayout,
  staticToolbarEnv,
  toolbarLayoutFor,
  toolbarScopeOf,
  TOOLBAR_GROUPS,
  TOOLBAR_ITEMS,
} from '../src/toolbarlayout';
import type { Page } from '../src/types';

function page(kind: Page['kind']): Page {
  return {
    id: 'p1',
    kind,
    path: '/Users/ada/Desktop',
    pinned: false,
    pinPath: '',
    hist: [],
    idx: 0,
    mode: 'list',
    sort: { key: 'name', dir: 1 },
  };
}

describe('工具栏布局', () => {
  it('默认按组定义展开：组序、组内序、空收起集合', () => {
    const dir = defaultToolbarLayout('dir');
    expect(dir.groups).toEqual(['file', 'move', 'split', 'open', 'view']);
    expect(dir.order.file.slice(0, 5)).toEqual(['newFolder', 'newFile', 'rename', 'trash', 'copyPath']);
    expect(dir.order.file).toContain('restore');
    expect(dir.hidden).toEqual([]);
    const editor = defaultToolbarLayout('editor');
    expect(editor.groups).toEqual(['ed-file', 'ed-view']);
    expect(editor.order['ed-view']).toEqual(['edMode', 'ed-outline', 'ed-demo']);
  });

  it('差量只覆盖动过的部分：组序、组内序、收起；缺的默认项按原顺序补回', () => {
    const layout = toolbarLayoutFor(
      {
        dir: {
          groups: ['view', 'file'],
          order: { file: ['copyPath', 'newFolder'] },
          hidden: ['refresh'],
        },
      },
      'dir',
    );
    expect(layout.groups).toEqual(['view', 'file', 'move', 'split', 'open']);
    expect(layout.order.file.slice(0, 3)).toEqual(['copyPath', 'newFolder', 'newFile']);
    expect(layout.order.file).toContain('restore');
    expect(layout.order.move).toEqual(['transfer']);
    expect(layout.hidden).toEqual(['refresh']);
  });

  it('新版本加进来的项会自己出现：默认项补在末尾', () => {
    const layout = toolbarLayoutFor({ editor: { order: { 'ed-view': ['ed-demo'] } } }, 'editor');
    expect(layout.order['ed-view']).toEqual(['ed-demo', 'edMode', 'ed-outline']);
    expect(layout.order['ed-file']).toEqual(['ed-save', 'ed-format']);
  });

  it('坏值 / 未知 id / 跨页 id 一律丢掉，不整体失败', () => {
    const prefs = cleanToolbarPrefs({
      dir: {
        groups: ['view', 'nope', 'view'],
        order: { file: ['copyPath', 'ghost', 'copyPath'], nope: ['x'] },
        hidden: ['refresh', 'ghost', 'refresh'],
      },
      editor: { hidden: ['newFolder'] },
      nope: { hidden: ['x'] },
    });
    expect(prefs.dir?.groups).toEqual(['view']);
    expect(prefs.dir?.order?.file).toEqual(['copyPath']);
    expect(prefs.dir?.hidden).toEqual(['refresh']);
    // 编辑页没有 newFolder 这一项：整份差量丢掉。
    expect(prefs.editor).toBeUndefined();
    expect(Object.keys(prefs)).not.toContain('nope');
    expect(cleanToolbarPrefs('bad')).toEqual({});
  });

  it('页面到工具栏作用域：翻译归结果，设置 / 文档 / 欢迎没有面板工具', () => {
    expect(toolbarScopeOf(page('dir'))).toBe('dir');
    expect(toolbarScopeOf(page('editor'))).toBe('editor');
    expect(toolbarScopeOf(page('scratch'))).toBe('scratch');
    expect(toolbarScopeOf(page('agent'))).toBe('agent');
    expect(toolbarScopeOf(page('translation'))).toBe('result');
    expect(toolbarScopeOf(page('sessions'))).toBe('sessions');
    expect(toolbarScopeOf(page('settings'))).toBeNull();
    expect(toolbarScopeOf(page('doc'))).toBeNull();
    expect(toolbarScopeOf(page('welcome'))).toBeNull();
  });

  it('编辑预览的环境：编辑 / 便签默认展示全部工具，目录页按普通页', () => {
    expect(staticToolbarEnv('editor')).toMatchObject({ loaded: true, markdown: true, formattable: true, trash: false });
    expect(staticToolbarEnv('scratch')).toMatchObject({ loaded: true, markdown: true, formattable: true });
    expect(staticToolbarEnv('dir')).toMatchObject({ loaded: true, markdown: false, formattable: false });
    expect(staticToolbarEnv('dir', true).trash).toBe(true);
  });

  it('每个注册项都落在它出现的页面的某一组里', () => {
    const all = new Set<string>();
    for (const scope of Object.keys(TOOLBAR_GROUPS) as (keyof typeof TOOLBAR_GROUPS)[]) {
      for (const group of TOOLBAR_GROUPS[scope]) {
        for (const id of group.items) {
          expect(TOOLBAR_ITEMS[id], id).toBeDefined();
          all.add(id);
        }
      }
    }
    expect(all.size).toBeGreaterThan(20);
  });
});
