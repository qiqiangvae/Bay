/**
 * 从剪贴板往 markdown 里贴图：只放「剪贴板给的是什么」与「正文那行长什么样」这两件纯事。
 * 落盘（建隐藏目录、起文件名）在 Rust 的 `image::save_pasted`——目录名与文件名不能由前端拼。
 */

/**
 * 认得的剪贴板图片类型 → 落盘扩展名，与 `core/image.rs` 的 `PASTED_EXTS` 同一张表。
 * 截图与网页里复制的图多半是 `image/png`；TIFF 之类不在此列，存下来渲染不出来。
 */
const PASTE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

export type PastedImage = { file: File; ext: string };

/** 剪贴板里第一张能落盘的图；没有就 null（调用方照旧贴文字）。 */
export function pastedImage(items: ArrayLike<DataTransferItem> | null | undefined): PastedImage | null {
  if (!items) return null;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind !== 'file') continue;
    const ext = PASTE_TYPES[item.type];
    if (!ext) continue;
    const file = item.getAsFile();
    if (file) return { file, ext };
  }
  return null;
}

/**
 * 图片字节 → base64（Rust 侧解码后写盘）。
 * `btoa` 收的是一次性字符串：分块转，8 MiB 的图也不会把参数栈撑爆。
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let text = '';
  for (let i = 0; i < bytes.length; i += step) {
    text += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(text);
}

/** 正文里插的那一行。带 `./` 是为了说明它相对本文件，不是站点根。 */
export function imageRef(rel: string): string {
  return `![](./${rel})`;
}

/**
 * 正文里的地址：带空格 / 括号时按 markdown 的写法包成 `<…>`，否则原样。
 * 拖进来的文件保留原名，`我的 图.png` 这种不这么写就会在地址中间被切断。
 */
export function markdownDest(rel: string): string {
  const text = rel.startsWith('.') ? rel : `./${rel}`;
  return /[\s()<>]/.test(text) ? `<${text}>` : text;
}
