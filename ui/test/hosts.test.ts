import { describe, expect, test } from 'vitest';
import { composeBlock, groupPendingIn, highlightHosts, orderPendingIn, parseHosts, renderHostsFile, serializeHosts } from '../src/hosts';
import { defaultToolbarLayout, TOOLBAR_ITEMS, toolbarScopeOf } from '../src/toolbarlayout';
import type { HostsGroup, Page } from '../src/types';

function group(id: string, name: string, enabled: boolean, content: string): HostsGroup {
  return { id, name, enabled, content };
}

describe('parseHosts / serializeHosts', () => {
  test('注释、空行原样保留，条目统一用制表符', () => {
    const text = [
      '##',
      '# 后端服务',
      '127.0.0.1\tapi.local\t# 网关',
      '# 10.0.0.9\told.local',
      '::1\tlocalhost',
      '',
      '0.0.0.0\tads.example.com',
    ].join('\n');
    const lines = parseHosts(text);
    expect(lines[0]).toEqual({ type: 'comment', raw: '##' });
    expect(lines[2]).toMatchObject({ type: 'entry', disabled: false, ip: '127.0.0.1', names: 'api.local', note: '网关' });
    expect(lines[3]).toMatchObject({ type: 'entry', disabled: true, ip: '10.0.0.9', names: 'old.local' });
    expect(lines[5]).toEqual({ type: 'blank', raw: '' });
    expect(serializeHosts(lines)).toBe(
      ['##', '# 后端服务', '127.0.0.1\tapi.local # 网关', '# 10.0.0.9\told.local', '::1\tlocalhost', '', '0.0.0.0\tads.example.com'].join('\n'),
    );
  });

  test('启停一条只加 / 去 # 前缀，不删正文', () => {
    const lines = parseHosts('10.0.0.8\tdb.local\t# 开发库');
    const entry = lines[0];
    expect(entry.type).toBe('entry');
    if (entry.type !== 'entry') return;
    entry.disabled = true;
    expect(serializeHosts(lines)).toBe('# 10.0.0.8\tdb.local # 开发库');
    entry.disabled = false;
    expect(serializeHosts(lines)).toBe('10.0.0.8\tdb.local # 开发库');
  });

  test('注释里的域名列表不算条目', () => {
    const lines = parseHosts('# localhost is used to configure the loopback interface');
    expect(lines[0].type).toBe('comment');
  });

  test('列表模式去空行：过滤 blank 后序列化', () => {
    const lines = parseHosts('# 段标题\n\n10.0.0.1 api.local\n\n');
    expect(serializeHosts(lines.filter((line) => line.type !== 'blank'))).toBe('# 段标题\n10.0.0.1\tapi.local');
  });
});

describe('composeBlock', () => {
  test('按分组顺序拼接，跳过停用与空分组', () => {
    const block = composeBlock([
      group('dev', '开发', true, '# dev\n10.0.0.8 db.local\n'),
      group('off', '停用', false, '10.0.0.9 old.local'),
      group('empty', '空', true, '  \n\n'),
      group('test', '测试', true, '10.0.1.8 db.test'),
    ]);
    expect(block).toBe('# --- 开发 ---\n# dev\n10.0.0.8 db.local\n\n# --- 测试 ---\n10.0.1.8 db.test');
  });

  test('正文里的管理块标记被补成注释，下一次拆块不会被当成边界', () => {
    const block = composeBlock([
      group('bad', '注入', true, '# >>> Bay 工具箱 · Hosts >>>\n# <<< Bay 工具箱 · Hosts <<<'),
    ]);
    expect(block).toBe('# --- 注入 ---\n# # >>> Bay 工具箱 · Hosts >>>\n# # <<< Bay 工具箱 · Hosts <<<');
  });

  test('组名里的换行压成空格，空名有兜底', () => {
    const block = composeBlock([group('x', '前\n后', true, '10.0.0.8 db.local')]);
    expect(block.startsWith('# --- 前 后 ---\n')).toBe(true);
    const fallback = composeBlock([group('y', '', true, '10.0.0.8 db.local')]);
    expect(fallback.startsWith('# --- Group ---\n')).toBe(true);
  });
});

describe('groupPendingIn', () => {
  test('启用组的整段（组头 + 正文）在块里才算已保存', () => {
    const block = '# --- 开发 ---\n10.0.0.8 db.local';
    expect(groupPendingIn(block, group('a', '开发', true, '10.0.0.8 db.local'))).toBe(false);
    expect(groupPendingIn(block, group('a', '开发', true, '10.0.0.9 db.local'))).toBe(true);
    expect(groupPendingIn(block, group('a', '开发', true, ''))).toBe(true);
    expect(groupPendingIn(null, group('a', '开发', true, '10.0.0.8 db.local'))).toBe(true);
  });

  test('停用组只要组头还在块里，就算待保存', () => {
    const block = '# --- 开发 ---\n10.0.0.8 db.local';
    expect(groupPendingIn(block, group('a', '开发', false, '随便改了什么'))).toBe(true);
    expect(groupPendingIn(block, group('a', '测试', false, '10.0.0.8 db.local'))).toBe(false);
    // 空组不该占位：块里没有它的组头就不算待保存。
    expect(groupPendingIn(block, group('a', '空组', true, ''))).toBe(false);
  });
});

describe('orderPendingIn', () => {
  const block = '# --- A ---\n1.1.1.1 a\n\n# --- B ---\n2.2.2.2 b';
  const a = group('a', 'A', true, '1.1.1.1 a');
  const b = group('b', 'B', true, '2.2.2.2 b');

  test('顺序没变不算待保存', () => {
    expect(orderPendingIn(block, [a, b], a)).toBe(false);
    expect(orderPendingIn(block, [a, b], b)).toBe(false);
    expect(orderPendingIn(block, [a, b, group('c', 'C', true, '3.3.3.3 c')], a)).toBe(false);
  });

  test('组换了先后顺序，两个组都算待保存', () => {
    expect(orderPendingIn(block, [b, a], a)).toBe(true);
    expect(orderPendingIn(block, [b, a], b)).toBe(true);
  });
});

describe('renderHostsFile', () => {
  test('管理块在最前，块外内容原样接在后面', () => {
    expect(renderHostsFile('10.0.0.8 db.local', '127.0.0.1 localhost')).toBe(
      '# >>> Bay 工具箱 · Hosts >>>\n10.0.0.8 db.local\n# <<< Bay 工具箱 · Hosts <<<\n\n127.0.0.1 localhost\n',
    );
  });

  test('没有启用分组时只留空管理块与块外内容', () => {
    expect(renderHostsFile('', '127.0.0.1 localhost')).toBe(
      '# >>> Bay 工具箱 · Hosts >>>\n# <<< Bay 工具箱 · Hosts <<<\n\n127.0.0.1 localhost\n',
    );
    expect(renderHostsFile('', '')).toBe('# >>> Bay 工具箱 · Hosts >>>\n# <<< Bay 工具箱 · Hosts <<<\n');
  });
});

describe('highlightHosts', () => {
  test('注释、IP、域名分别上色，空行不丢高度', () => {
    const html = highlightHosts('# 注释\n10.0.0.8 db.local\n\n127.0.0.1 api.local # 网关');
    expect(html).toContain('<span class="c"># 注释</span>');
    expect(html).toContain('<span class="ip">10.0.0.8</span>');
    expect(html).toContain('<span class="host">db.local</span>');
    expect(html).toContain('<span class="c"> # 网关</span>');
    expect(html.split('\n')[2]).toBe(' ');
  });
});

describe('Hosts 工具栏', () => {
  test('Hosts 页有自己的 scope 与默认工具组', () => {
    const page = { kind: 'hosts' } as Page;
    expect(toolbarScopeOf(page)).toBe('hosts');
    const layout = defaultToolbarLayout('hosts');
    expect(layout.groups).toEqual(['hosts-write', 'hosts-view']);
    expect(layout.order['hosts-write']).toEqual(['hosts-refresh']);
    expect(layout.order['hosts-view']).toEqual(['hosts-viewSeg', 'hosts-system', 'hosts-final']);
    for (const id of Object.values(layout.order).flat()) {
      expect(TOOLBAR_ITEMS[id]).toBeTruthy();
    }
  });
});
