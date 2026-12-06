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

/** 有意留中性的几枚（纯导航），不在角色表里。 */
const NEUTRAL = ['chevD', 'closeTab'];

/** 只看图形本身，跳过 className（彩色版会多带一个 g-<key>）。 */
const shape = (svg: string) => svg.slice(svg.indexOf('<g transform'));

describe('界面图标的彩色主题', () => {
  it('默认是 Lucide 那套彩色', () => {
    expect(shape(icons.I.spark)).toBe(shape(data.COLOR_ICONS.spark));
    expect(shape(icons.I.trash)).toBe(shape(data.COLOR_ICONS.trash));
  });

  it('彩色版仍是 class="g"，并带上按 key 上色的类名', () => {
    // 旋转、镜像、尺寸那批规则全写在 .g 上，换成彩色不能丢。
    expect(icons.I.gear).toContain('class="g g-gear"');
    // 24 的源图缩进 16 的格子：viewBox 必须跟着是 16，否则缩放做两次、图标只剩 2/3 大。
    expect(icons.I.gear).toContain('viewBox="0 0 16 16"');
  });

  it('切换档位，档位没变就不重绘', () => {
    const color = icons.I.search;
    expect(icons.applyUiIconTheme('line')).toBe(true);
    // 线条那套吃 currentColor，是一条描边圆加一根杆，不带彩色那类的类名。
    expect(icons.I.search).toContain('<circle');
    expect(icons.I.search).not.toContain('g-search');
    // 同档重复切不该触发重绘。
    expect(icons.applyUiIconTheme('line')).toBe(false);
    expect(icons.applyUiIconTheme('lucide')).toBe(true);
    expect(icons.I.search).toBe(color);
  });

  it('每枚图标都落在某个角色组里，不会整批落到中性灰', () => {
    // 角色表漏一枚不会报错，只会在界面上变成灰的——这里直接把缺口钉死。
    const painted: string[] = icons.COLOR_ROLES.flatMap(([, keys]) => keys as string[]);
    const missing = Object.keys(icons.I).filter((key) => !painted.includes(key) && !NEUTRAL.includes(key));
    expect(missing).toEqual([]);
  });

  it('彩色版把 92 枚图标覆盖全', () => {
    expect(Object.keys(icons.I).filter((key) => !data.COLOR_ICONS[key])).toEqual([]);
  });
});