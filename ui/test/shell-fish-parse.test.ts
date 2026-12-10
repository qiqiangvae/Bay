import { describe, expect, it, vi } from 'vitest';

/**
 * 用户实际 config.fish 里的写法：`set -x` 与 `alias name value`。
 * 这两个都是 fish 的合法语法（`set -x` 在顶层就是全局导出，`alias` 是 fish 内置函数），
 * 但解析器只认 `set -gx` 与 `abbr -a name -- value`，于是整行落进代码块。
 */
let config = '';

vi.mock('../src/ipc', () => ({
  ipc: {
    shellScan: vi.fn(async () => ({
      defaultShell: 'fish',
      problems: [],
      shells: [
        {
          id: 'fish',
          label: 'fish',
          default: true,
          binary: '/opt/homebrew/bin/fish',
          files: [
            {
              path: '/tmp/config.fish',
              display: '~/.config/fish/config.fish',
              phase: 'all',
              exists: true,
              mtimeMs: 0,
              hash: 'h',
              text: config,
            },
          ],
        },
      ],
    })),
    shellHistory: vi.fn(async () => []),
  },
}));

import { ensureShellLoaded, parseRow, serializeRow, shellPaneHTML } from '../src/shell';
import { store } from '../src/state';
import { makeShellToolPage, makeWorkspace } from '../src/workspace';

store.workspaces = [makeWorkspace('测试', 'blue', [])];
store.wsIndex = 0;

async function render(text: string): Promise<string> {
  config = text;
  await ensureShellLoaded(true);
  return shellPaneHTML(makeShellToolPage());
}

describe('fish 启动文件的条目识别', () => {
  it.each([
    ['set -x EDITOR nvim', 'env', 'EDITOR'],
    ['alias ll "ls -l"', 'alias', 'll'],
    ['abbr -a gs git status', 'alias', 'gs'],
  ])('把 %s 渲染成 %s 表格', async (line, type, name) => {
    const html = await render(line);
    expect(html).toContain(`data-block-type="${type}"`);
    expect(html).toMatch(new RegExp(`data-block-type="${type}"[\\s\\S]*?data-field="name"[^>]*>${name}<`));
  });

  it('if … end 之后的行不会被吞进代码块', async () => {
    const html = await render(
      ['if status is-interactive', '  echo hi', 'end', 'abbr -a gs -- git status'].join('\n'),
    );
    expect(html).toContain('data-block-type="alias"');
    expect(html).toMatch(/data-block-type="alias"[\s\S]*?data-field="name"[^>]*>gs</);
  });

  it('真实结构的 config.fish：所有 if … end 之后的变量与别名都能识别', async () => {
    const html = await render(
      [
        'fish_add_path /opt/homebrew/bin /opt/homebrew/sbin',
        '',
        'if status is-interactive',
        '  echo hi',
        'end',
        '',
        'set -x EDITOR nvim',
        "set -x OPENAI_API_KEY 'sk-demo'",
        'set -gx FOO bar',
        'set -Ux BAZ qux',
        '',
        'alias ls "eza --icons"',
        'alias python python3',
        'abbr -a gs git status',
        'abbr -a gco -- git checkout',
        '',
        'if not string match -q -- "$PNPM_HOME/bin" $PATH',
        '  set -gx PNPM_HOME /tmp/pnpm',
        'end',
        '',
        "alias tail 'echo ok'",
      ].join('\n'),
    );
    const nameFields = html.match(/data-field="name"/g) ?? [];
    expect(nameFields).toHaveLength(9);
    for (const name of ['EDITOR', 'OPENAI_API_KEY', 'FOO', 'BAZ', 'ls', 'python', 'gs', 'gco', 'tail']) {
      expect(html).toContain(`>${name}<`);
    }
  });
});

describe('fish 条目编辑回写', () => {
  it.each([
    'set -x EDITOR nvim',
    'set -Ux FOO bar',
    'alias ll "ls -l"',
    'fish_add_path -g "$HOME/bin"',
  ])('原样写回 %s，不改写成别的命令', (line) => {
    const row = parseRow('fish', line);
    expect(serializeRow('fish', { ...row, name: row.name, value: row.value })).toBe(line);
  });

  it('alias name=value 规范化成 alias name value', () => {
    const row = parseRow('fish', 'alias gs=git-status');
    expect(serializeRow('fish', { ...row, name: row.name, value: row.value })).toBe('alias gs git-status');
  });

  it('abbr 不留 -- 也能写回成 abbr', () => {
    const row = parseRow('fish', 'abbr -a gs git status');
    const out = serializeRow('fish', { ...row, name: row.name, value: row.value });
    expect(out.startsWith('abbr -a gs -- ')).toBe(true);
    expect(parseRow('fish', out)).toMatchObject({ type: 'alias', name: 'gs', value: 'git status', aliasForm: 'abbr' });
  });
});

describe('备注的分组与归属', () => {
  it('单行备注归给下一行条目，不把变量列表切成两张卡', async () => {
    const html = await render(['set -gx A 1', '# 说明', 'set -gx B 2'].join('\n'));
    expect(html.match(/data-block-type="env"/g)).toHaveLength(1);
    expect(html).toMatch(/sd-row comment desc[\s\S]*?# 说明[\s\S]*?data-field="name"[^>]*>B</);
  });

  it('多行备注合成一块，注释之间的空行不渲染', async () => {
    const html = await render(['# 第一行', '', '# 第二行', 'set -gx A 1'].join('\n'));
    expect(html).toContain('sd-comment-group');
    expect(html.match(/class="sd-row comment"/g)).toHaveLength(2);
    expect(html).not.toContain('data-line="1"');
  });

  it('下一行不是条目时，单行备注仍是普通备注行', async () => {
    const html = await render(['# 标题', 'source /tmp/x'].join('\n'));
    expect(html).toContain('sd-row comment');
    expect(html).not.toContain('comment desc');
    expect(html).not.toContain('sd-comment-group');
  });

  it('备注与条目之间隔了空行时不归属，空行仍当分组边界', async () => {
    const html = await render(['# 说明', '', 'set -gx A 1'].join('\n'));
    expect(html).not.toContain('comment desc');
    expect(html).toContain('sd-row blank');
  });
});
