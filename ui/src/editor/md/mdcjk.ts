import { markdownLanguage } from '@codemirror/lang-markdown';

/**
 * 中文强调的收尾修正：`**限制：**硬链接` 也算加粗。
 *
 * CommonMark 判一颗 `**` 能不能收尾看的是「右边还是不是标点」。中文标点（`：`、`，`、`。`）
 * 在 Unicode 里也是标点，于是 `**限制：**` 那颗收尾前面是标点、右边是汉字，被判成「不是右翼」，
 * 整段留着字面的星号——实时态与预览态都不加粗。文档面板那套正则（`md.ts`）不管这套规则，
 * 同一句话在两处长得不一样。
 *
 * 口径按 CommonMark 的 CJK 修正（commonmark-spec#650）：中日韩标点不算「标点」，汉字、假名、
 * 谚文算「字母」。不重写解析器——`@lezer/markdown` 允许用同名 `parseInline` 覆盖内置的
 * Emphasis：先让内置的照常吃下这一组分隔符，再按修正后的口径改它的 open / close 标记。
 *
 * 已知口径：只认 BMP 里的常用区段（汉字 / 假名 / 谚文 / 全角形式），扩展 B 及以上的生僻字
 * 与 `get-east-asian-width` 的完整宽度表不一致——那类字紧贴加粗收尾的情况极少，不为它加一张表。
 */

type Delimiter = { side: number };
type InlineCx = {
  parts: Delimiter[];
  char(pos: number): number;
  text: string;
  offset: number;
};
type EmphasisParser = (cx: InlineCx, next: number, start: number) => number;

const ASTERISK = 42;
const UNDERSCORE = 95;

/** CommonMark 把 Unicode 标点与符号都当「标点」，@lezer/markdown 同一把尺。 */
const PUNCT_RE = /[\p{S}\p{P}]/u;

/** 中日韩区段（BMP）：谚文、部首、标点、假名、注音、兼容汉字、竖排与全角形式。 */
function isCjk(cp: number): boolean {
  if (cp < 0x1100) return false;
  return (
    (cp >= 0x1100 && cp <= 0x11ff) || // 谚文字母
    (cp >= 0x2e80 && cp <= 0x303f) || // 部首扩展 / 康熙部首 / 表意描述符 / CJK 标点
    (cp >= 0x3040 && cp <= 0x31ff) || // 假名 / 注音 / 谚文兼容字母 / 笔画
    (cp >= 0x3200 && cp <= 0x4dbf) || // 带圈表意 / 兼容 / 扩展 A
    (cp >= 0x4e00 && cp <= 0x9fff) || // 基本汉字
    (cp >= 0xa960 && cp <= 0xa97f) || // 谚文字母扩展 A
    (cp >= 0xac00 && cp <= 0xd7ff) || // 谚文音节 / 扩展 B（部分）
    (cp >= 0xf900 && cp <= 0xfaff) || // 兼容汉字
    (cp >= 0xfe10 && cp <= 0xfe1f) || // 竖排标点
    (cp >= 0xfe30 && cp <= 0xfe6f) || // 竖排与兼容形式、小写变体
    (cp >= 0xff00 && cp <= 0xffef) // 全角 / 半角形式
  );
}

function isPunct(cp: number): boolean {
  return cp >= 0 && PUNCT_RE.test(String.fromCodePoint(cp));
}

/** 修正的要点：全角标点算字母一侧（不是「标点」），汉字紧跟收尾时收尾成立。 */
function isNonCjkPunct(cp: number): boolean {
  return isPunct(cp) && !isCjk(cp);
}

function isSpace(cp: number): boolean {
  // -1 表示走到了这一段的行内边界，按空白算。
  return cp < 0 || /\s/.test(String.fromCodePoint(cp));
}

/** 结束于 `pos` 的码点，跨过代理对。 */
function codePointBefore(text: string, pos: number): number {
  if (pos <= 0) return -1;
  const low = text.charCodeAt(pos - 1);
  if (low >= 0xdc00 && low <= 0xdfff && pos >= 2) {
    const high = text.charCodeAt(pos - 2);
    if (high >= 0xd800 && high <= 0xdbff) return (high - 0xd800) * 0x400 + low - 0xdc00 + 0x10000;
  }
  return low;
}

/** 从 `pos` 开始的码点。 */
function codePointFrom(text: string, pos: number): number {
  if (pos >= text.length) return -1;
  return text.codePointAt(pos) ?? -1;
}

let builtin: EmphasisParser | null | undefined;

/** 内置的 Emphasis 解析器：只取一次，取不到就整段不接管（留着原始规则，不猜）。 */
function builtinEmphasis(): EmphasisParser | null {
  if (builtin !== undefined) return builtin;
  const parser = markdownLanguage.parser as unknown as {
    inlineNames?: string[];
    inlineParsers?: unknown[];
  };
  const at = parser.inlineNames?.indexOf('Emphasis') ?? -1;
  const fn = at < 0 ? null : parser.inlineParsers?.[at];
  builtin = typeof fn === 'function' ? (fn as EmphasisParser) : null;
  return builtin;
}

export const cjkEmphasis = {
  parseInline: [
    {
      // 与内置同名 → 覆盖而不是并列（并列会让同一颗字符各跑一遍）。
      name: 'Emphasis',
      parse(cxRaw: unknown, next: number, start: number): number {
        if (next !== ASTERISK && next !== UNDERSCORE) return -1;
        const cx = cxRaw as InlineCx;
        const base = builtinEmphasis();
        if (!base) return -1;

        const before = cx.parts.length;
        const result = base(cx, next, start);
        if (result < 0) return result;
        // 内置只该追加一个分隔符；形状变了就原样交回，不去猜它的内部状态。
        if (cx.parts.length !== before + 1) return result;
        const part = cx.parts[before];
        if (!part || typeof part.side !== 'number') return result;

        let pos = start + 1;
        while (cx.char(pos) === next) pos++;

        const lastCp = codePointBefore(cx.text, start - cx.offset);
        const nextCp = codePointFrom(cx.text, pos - cx.offset);

        const lastSpace = isSpace(lastCp);
        const nextSpace = isSpace(nextCp);
        const leftFlanking =
          !nextSpace &&
          (!isNonCjkPunct(nextCp) || lastSpace || isNonCjkPunct(lastCp) || isCjk(lastCp));
        const rightFlanking =
          !lastSpace &&
          (!isNonCjkPunct(lastCp) || nextSpace || isNonCjkPunct(nextCp) || isCjk(nextCp));

        // `_` 仍不许词内强调；`*` 不管。
        const canOpen = leftFlanking && (next === ASTERISK || !rightFlanking || isPunct(lastCp));
        const canClose = rightFlanking && (next === ASTERISK || !leftFlanking || isPunct(nextCp));

        part.side = (canOpen ? 1 : 0) | (canClose ? 2 : 0);
        return result;
      },
    },
  ],
};
