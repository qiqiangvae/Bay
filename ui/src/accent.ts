/** 强调色：设置里挑的色只有一个值，选中底色与淡底都从它派生。 */

/** 常用色板：挑不到再用取色器。都按亮暗两套底色筛过（压在底上对比度 ≥3:1）。 */
export const ACCENT_PRESETS: { hex: string; label: string }[] = [
  { hex: '#0a6cff', label: '蓝' },
  { hex: '#8e4cf0', label: '紫' },
  { hex: '#e0245e', label: '粉' },
  { hex: '#c46a00', label: '橙' },
  { hex: '#2f9e44', label: '绿' },
  { hex: '#73737b', label: '石墨' },
];

/** 是不是色板里的色：不是的话，选中的是取色器取来的自定义色。 */
export function isPresetAccent(hex: string): boolean {
  return ACCENT_PRESETS.some((preset) => preset.hex === hex);
}

/** 选中底色压到的亮度上限：白字压在它上面还有 5.5:1 以上。 */
const SEL_LIGHTNESS = 0.28;

export type AccentVars = { accent: string; sel: string; soft: string };

/** 自定义强调色只认 #rrggbb；其它一律当没设（空串＝内置海青，亮暗两档由样式表给）。 */
export function cleanAccent(raw: unknown): string {
  return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : '';
}

/** 派生三个 CSS 变量：原色、压暗的选中底色、同色低透明。亮暗只差淡底的透明档。 */
export function accentVars(hex: string, dark: boolean): AccentVars {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [h, s, l] = rgbToHsl(r, g, b);
  return {
    accent: hex,
    sel: hslToHex(h, s, Math.min(l, SEL_LIGHTNESS)),
    soft: `rgba(${r}, ${g}, ${b}, ${dark ? 0.2 : 0.13})`,
  };
}

/** 0–360, 0–1, 0–1。 */
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const [rf, gf, bf] = [r / 255, g / 255, b / 255];
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const delta = max - min;
  const l = (max + min) / 2;
  if (!delta) return [0, 0, l];
  const s = delta / (1 - Math.abs(2 * l - 1));
  const h =
    max === rf ? 60 * (((gf - bf) / delta) % 6) : max === gf ? 60 * ((bf - rf) / delta + 2) : 60 * ((rf - gf) / delta + 4);
  return [h < 0 ? h + 360 : h, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] =
    hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.round(Math.max(0, Math.min(255, (v + m) * 255)))
        .toString(16)
        .padStart(2, '0'))
      .join('')
  );
}
