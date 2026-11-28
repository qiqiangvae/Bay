import { describe, expect, it } from 'vitest';
import { resolveApp } from '../src/apps';
import type { ExternalApp } from '../src/types';

const terminal: ExternalApp = { id: 'com.apple.Terminal', name: 'Terminal' };
const iterm: ExternalApp = { id: 'com.googlecode.iterm2', name: 'iTerm2' };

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
