import { describe, expect, test } from 'vitest';
import { bytesToBase64, imageRef, pastedImage } from '../src/editor/md/mdpaste';

/** 只需要 kind / type / getAsFile 三样，别的不碰。 */
function item(kind: string, type: string, file: File | null): DataTransferItem {
  return { kind, type, getAsFile: () => file } as unknown as DataTransferItem;
}

const PNG = { name: 'a.png', type: 'image/png' } as File;

describe('剪贴板里哪一项算要贴的图', () => {
  test('认图片那一项，跳过文字与别的类型', () => {
    const items = [item('string', 'text/plain', null), item('file', 'text/html', null), item('file', 'image/png', PNG)];
    expect(pastedImage(items)?.file).toBe(PNG);
    expect(pastedImage(items)?.ext).toBe('png');
  });

  test('jpeg 落成 jpg，其余认得的类型各给各的扩展名', () => {
    expect(pastedImage([item('file', 'image/jpeg', PNG)])?.ext).toBe('jpg');
    expect(pastedImage([item('file', 'image/gif', PNG)])?.ext).toBe('gif');
    expect(pastedImage([item('file', 'image/webp', PNG)])?.ext).toBe('webp');
  });

  test('认不得的图片格式、没拿到文件、空剪贴板都是 null', () => {
    expect(pastedImage([item('file', 'image/tiff', PNG)])).toBeNull();
    expect(pastedImage([item('file', 'image/png', null)])).toBeNull();
    expect(pastedImage(null)).toBeNull();
    expect(pastedImage([])).toBeNull();
  });
});

describe('字节转 base64', () => {
  /** 用 atob 解回原字节：与浏览器里那对函数同一套，跨块的拼接、补齐都一起验到。 */
  function roundTrip(bytes: Uint8Array): Uint8Array {
    return Uint8Array.from(atob(bytesToBase64(bytes)), (ch) => ch.charCodeAt(0));
  }

  test('解回来跟原字节一致，含跨块的大图', () => {
    expect(bytesToBase64(new Uint8Array())).toBe('');
    expect(bytesToBase64(new Uint8Array([102]))).toBe('Zg==');
    expect(bytesToBase64(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe('iVBORw==');
    // 0x8000 一块：5 万字节才走到分段拼接那一段。
    const big = Uint8Array.from({ length: 50_000 }, (_, i) => i % 251);
    expect(roundTrip(big)).toEqual(big);
  });
});

describe('正文里插的那一行', () => {
  test('相对路径带 ./，目录名就是隐藏目录', () => {
    expect(imageRef('.abc/image-20261120-093012.png')).toBe('![](./.abc/image-20261120-093012.png)');
  });
});
