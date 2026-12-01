import EN from './i18n.en';

/**
 * 界面语言：源文案为键（ADR-0014）。
 * 中文零字典——`t()` 只填占位符，原样返回源文案；英文查 `i18n.en.ts` 那张表，缺译回退中文。
 * `t()` 只在渲染 / 拼文案时调，别在模块顶层把数据表翻掉——切语言要能立刻重画。
 */

export const LOCALE_PREFS = ['system', 'zh-Hans', 'en'] as const;
export type LocalePref = (typeof LOCALE_PREFS)[number];
export type UiLang = 'zh-Hans' | 'en';

/** 语言名的自称不随界面语言变；`system` 那档按当前语言显示成「跟随系统 / System」。 */
export const LOCALE_LABEL: Record<LocalePref, string> = {
  system: '跟随系统',
  'zh-Hans': '简体中文',
  en: 'English',
};

let current: UiLang = 'zh-Hans';

export function uiLang(): UiLang {
  return current;
}

export function setLocale(lang: UiLang): void {
  current = lang;
  // 单测跑在 node 环境里，没有 document。
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

/** 偏好 → 实际界面语言。`system` 取 macOS 的首选语言，非中文落英文；探测不到（空串）保持中文。 */
export function resolveLocale(pref: LocalePref, system: string): UiLang {
  if (pref !== 'system') return pref;
  const code = system.trim().toLowerCase();
  if (!code) return 'zh-Hans';
  return code.startsWith('zh') ? 'zh-Hans' : 'en';
}

/** 英文译文：一个说法一份；带数量的句子写成 `[单数, 复数]`，按 `vars.n` 选。 */
export type Translation = string | [string, string];

/** 同一个缺译键只报一次，免得每次重画都刷一屏。 */
const missing = new Set<string>();

/** 反向索引：英文文案 → 中文源文案，让搜索在英文界面下也能用中文命中。 */
const reverse = new Map<string, string>();
for (const [source, hit] of Object.entries(EN)) {
  for (const text of typeof hit === 'string' ? [hit] : hit) {
    if (!reverse.has(text)) reverse.set(text, source);
  }
}

/**
 * 搜索用文本：一段可见文案拼上它在另一种语言里的说法，
 * 中文界面搜 `theme`、英文界面搜「主题」都能命中。只认中英两种。
 */
export function searchable(text: string): string {
  const other = EN[text] ?? reverse.get(text);
  if (other === undefined) return text;
  return `${text} ${Array.isArray(other) ? other.join(' ') : other}`;
}

/** 源文案 → 当前语言文案，再填 `{name}` 占位符；没给的占位符原样留着。 */
export function t(source: string, vars?: Record<string, string | number>): string {
  let text = source;
  if (current === 'en') {
    const hit = EN[source];
    if (hit === undefined) {
      if (!missing.has(source)) {
        missing.add(source);
        console.warn(`i18n: 缺英文译文「${source}」`);
      }
    } else {
      // 带数量的句子：英文单复数分两种写法，按 vars.n 选（没有 n 就当复数）。
      text = Array.isArray(hit) ? (Number(vars?.n) === 1 ? hit[0] : hit[1]) : hit;
    }
  }
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (all, key: string) => (vars[key] === undefined ? all : String(vars[key])));
}
