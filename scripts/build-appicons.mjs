/**
 * 生成应用图标的 512px PNG。
 *
 * 源头是 ui/src/assets/appicons/ 里那 20 张 `<形状>-<配色>.svg`（设置页的预览图就是它们），
 * 产物写到 src/assets/appicons/，Rust 侧 appicon.rs 用 include_bytes! 打进去，运行期喂给
 * NSApplication.setApplicationIconImage。
 *
 * 改了任何一张 SVG 就重跑：node scripts/build-appicons.mjs
 * 依赖 ImageMagick 的 magick（macOS：brew install imagemagick）；不能用别的渲染器替代，
 * 剪裁路径（圆角）按 SVG 走，换成 drawImage 之类的兜底会把圆角画成直角。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = join(ROOT, 'ui', 'src', 'assets', 'appicons');
const OUT_DIR = join(ROOT, 'src', 'assets', 'appicons');
const SIZE = 512;
// 平涂图形只有两三档颜色：8 位 + 32 色调色板把一张压到 9KB 左右，肉眼无差；
// -strip 去掉时间戳与 ICC，二十张加起来才 200KB 出头，打进二进制不心疼。
const OPTIMIZE = ['-strip', '-depth', '8', '-colors', '32'];

const svgs = readdirSync(SRC_DIR).filter((name) => name.endsWith('.svg'));
if (!svgs.length) throw new Error(`没在 ${SRC_DIR} 里找到 SVG`);

mkdirSync(OUT_DIR, { recursive: true });
for (const name of svgs) {
  const out = join(OUT_DIR, `${name.slice(0, -'.svg'.length)}-${SIZE}.png`);
  execFileSync('magick', ['-background', 'none', join(SRC_DIR, name), '-resize', `${SIZE}x${SIZE}`, ...OPTIMIZE, out]);
  if (statSync(out).size === 0) throw new Error(`${out} 是空文件`);
}
console.log(`生成 ${svgs.length} 张 ${SIZE}px 图标 → ${OUT_DIR}`);
