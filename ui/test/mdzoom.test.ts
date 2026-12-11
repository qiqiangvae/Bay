import { describe, expect, it } from 'vitest';
import { clampPan, clampZoom, fitZoom, zoomPan, ZOOM_MAX, ZOOM_MIN } from '../src/editor/md/mdzoom';

describe('图片放大浮层的缩放口径', () => {
  it('适合窗口：大图按较紧的一边落，小图不放大到超过原始像素', () => {
    expect(fitZoom(2000, 1000, 1200, 900)).toBeCloseTo(1072 / 2000, 5);
    expect(fitZoom(1000, 2000, 1200, 900)).toBeCloseTo(750 / 2000, 5);
    expect(fitZoom(400, 300, 1200, 900)).toBe(1);
    expect(fitZoom(0, 0, 1200, 900)).toBe(1);
  });

  it('缩放倍率夹在 10%–800% 之间', () => {
    expect(clampZoom(0.01)).toBe(ZOOM_MIN);
    expect(clampZoom(99)).toBe(ZOOM_MAX);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it('图比窗口小时只能停在正中，比窗口大时平移不把图拖出视口', () => {
    expect(clampPan(120, 400, 1200)).toBeCloseTo(0);
    expect(clampPan(-120, 400, 1200)).toBeCloseTo(0);
    expect(clampPan(120, 2400, 1200)).toBe(120);
    expect(clampPan(900, 2400, 1200)).toBe(600);
    expect(clampPan(-900, 2400, 1200)).toBe(-600);
  });

  it('以指针为锚点缩放：指针下面的那个图片点不动', () => {
    const point = (pan: number, center: number, scale: number, anchor: number): number => (anchor - center - pan) / scale;
    for (const [pan, anchor, from, to] of [
      [0, 300, 1, 2],
      [140, 900, 1.5, 0.75],
      [-220, 40, 3, 6],
    ]) {
      const next = zoomPan(pan, anchor, 600, from, to);
      expect(point(next, 600, to, anchor)).toBeCloseTo(point(pan, 600, from, anchor), 8);
    }
  });
});
