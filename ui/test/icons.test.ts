import { beforeAll, describe, expect, it, vi } from 'vitest';

// icons.ts 首屏会给根节点挂主题属性、往 head 里塞角色色；垫最小桩。
vi.stubGlobal('document', {
  documentElement: { dataset: {} as Record<string, string> },
  head: { append() {} },
  createElement: () => ({ textContent: '' }),
});

let icons: typeof import('../src/icons');
let data: typeof import('../src/icons.color.data');

beforeAll(async () => {
  data = await import('../src/icons.color.data');
  icons = await import('../src/icons');
});

describe('界面图标的彩色主题', () => {
  it('默认就是彩色，每条都指向彩色数据里的那张', () => {
    // 启动即彩色：I 表拿到的是彩色数据里的那张，而不是手绘线条（后者是描边，路径开头就对不上）。
    const path = (svg: string) => svg.slice(svg.indexOf('<path'));
    expect(path(icons.I.spark)).toBe(path(data.COLOR_ICONS.spark));
    expect(path(icons.I.trash)).toBe(path(data.COLOR_ICONS.trash));
  });

  it('彩色版仍是 class="g"，并带上按 key 上色的类名', () => {
    // 旋转、镜像、尺寸那批规则全写在 .g 上，换成彩色不能丢。
    expect(icons.I.gear).toContain('class="g g-gear"');
    expect(icons.I.gear).toContain('viewBox="0 0 16 16"');
  });

  it('切回线条是那套手绘描边，切回来又是彩色', () => {
    const color = icons.I.search;
    expect(icons.applyUiIconTheme('line')).toBe(true);
    // 线条那套吃 currentColor，是一条描边圆加一根杆，不带彩色那类的类名。
    expect(icons.I.search).toContain('<circle');
    expect(icons.I.search).not.toContain('g-search');
    // 同档重复切不该触发重绘。
    expect(icons.applyUiIconTheme('line')).toBe(false);
    expect(icons.applyUiIconTheme('color')).toBe(true);
    expect(icons.I.search).toBe(color);
  });

  it('每枚线条图标都有彩色版', () => {
    const missing = Object.keys(icons.I).filter((key) => !data.COLOR_ICONS[key]);
    expect(missing).toEqual([]);
  });
});