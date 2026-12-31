import { describe, expect, it } from 'vitest';
import { clearsPreview, previewAction } from '../src/preview';

describe('空格预览的开关', () => {
  it('子进程已退出（Esc）后再按空格是重开', () => {
    expect(previewAction(null, 42)).toBe('open');
  });

  it('还活着且还是这一扇时按空格是关', () => {
    expect(previewAction(42, 42)).toBe('close');
  });

  it('事件在途、pid 已经换了一扇窗时不清新窗', () => {
    expect(clearsPreview(42, 43)).toBe(false);
    expect(clearsPreview(43, 43)).toBe(true);
  });
});