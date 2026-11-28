import { describe, expect, it } from 'vitest';
import { openTarget, resolveApp } from '../src/apps';
import type { ExternalApp } from '../src/types';

const terminal: ExternalApp = { id: 'com.apple.Terminal', name: 'Terminal' };
const iterm: ExternalApp = { id: 'com.googlecode.iterm2', name: 'iTerm2' };
const dir = '/Users/ada/Projects/Aurora';
const file = `${dir}/README.md`;

describe('外部应用的回退', () => {
  it('选中的应用还在就用它', () => {
    expect(resolveApp(iterm.id, [terminal, iterm])).toEqual(iterm);
  });

  it('选的应用卸载了就退到第一个可用项', () => {
    expect(resolveApp('com.example.gone', [terminal, iterm])).toEqual(terminal);
    expect(resolveApp('', [terminal])).toEqual(terminal);
  });

  it('一个都没装时没有可用的（编辑器可能一个都没装）', () => {
    expect(resolveApp('', [])).toBeNull();
    expect(resolveApp(terminal.id, [])).toBeNull();
  });
});

describe('交给外部应用的路径', () => {
  it('编辑器：只选中一个就打开那一条，文件与文件夹一样', () => {
    expect(openTarget('editor', dir, file, 1)).toBe(file);
    expect(openTarget('editor', dir, `${dir}/src`, 1)).toBe(`${dir}/src`);
  });

  it('编辑器：没有选中或多选时打开面板当前目录', () => {
    expect(openTarget('editor', dir, null, 0)).toBe(dir);
    expect(openTarget('editor', dir, file, 3)).toBe(dir);
  });

  it('终端：始终打开面板当前目录，不跟着选中项走', () => {
    expect(openTarget('terminal', dir, file, 1)).toBe(dir);
    expect(openTarget('terminal', dir, null, 0)).toBe(dir);
  });
});
