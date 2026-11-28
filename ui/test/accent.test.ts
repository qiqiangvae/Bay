import { describe, expect, it } from 'vitest';
import { ACCENT_PRESETS, accentVars, cleanAccent, isPresetAccent } from '../src/accent';

describe('accent', () => {
  it('only takes #rrggbb, everything else means built-in', () => {
    expect(cleanAccent('#0A6CFF')).toBe('#0a6cff');
    expect(cleanAccent(' #0a6cff')).toBe('');
    expect(cleanAccent('#0a6cf')).toBe('');
    expect(cleanAccent('#0a6cff0')).toBe('');
    expect(cleanAccent('blue')).toBe('');
    expect(cleanAccent('')).toBe('');
    expect(cleanAccent(undefined)).toBe('');
    expect(cleanAccent(11054335)).toBe('');
  });

  it('keeps the picked color and only darkens the selection fill', () => {
    // 内置海青：选中底色压到与样式表那档 #17786c 同一个亮度域
    expect(accentVars('#1f8f81', false)).toEqual({ accent: '#1f8f81', sel: '#19756a', soft: 'rgba(31, 143, 129, 0.13)' });
    // 浅色也压到同一档，白字压在选中行上才够
    expect(accentVars('#ffd60a', false).sel).toBe('#8f7700');
    // 已经很深的色不再压暗
    expect(accentVars('#000000', false).sel).toBe('#000000');
    // 亮暗只差淡底的透明档
    expect(accentVars('#73737b', true)).toEqual({ accent: '#73737b', sel: '#45454a', soft: 'rgba(115, 115, 123, 0.2)' });
  });

  it('knows which colors come from the palette', () => {
    for (const preset of ACCENT_PRESETS) {
      expect(cleanAccent(preset.hex)).toBe(preset.hex);
      expect(isPresetAccent(preset.hex)).toBe(true);
    }
    expect(isPresetAccent('')).toBe(false);
    expect(isPresetAccent('#123456')).toBe(false);
  });
});
