// 工具栏图标「线再细一档、大一号」对比原型生成器。
//
//   node docs/prototype/build-toolbar-weight.mjs
//
// 产出 docs/prototype/bay-toolbar-icon-weight-prototype.html。
// 图标取自 ui/src/icons.ts，尺寸与描边取自 ui/src/style.css（.g / .wt .g / .wtoolbar .seg .g），不手抄。

import { readFileSync, writeFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

function uiIcons() {
  const out = {};
  for (const line of read('../../ui/src/icons.ts').split('\n')) {
    const m = /^ {2}([A-Za-z0-9_]+): (.+),$/.exec(line);
    if (!m) continue;
    const wrapped = /^G\('(.*)'\)$/.exec(m[2]);
    if (wrapped) out[m[1]] = `<svg class="g" viewBox="0 0 16 16" aria-hidden="true">${wrapped[1]}</svg>`;
    else if (m[2].startsWith("'") && m[2].endsWith("'")) out[m[1]] = m[2].slice(1, -1);
  }
  return out;
}

const css = read('../../ui/src/style.css');

/** 从 style.css 里量现值，别让原型和应用各走各的数。 */
function cssValue(re, fallback) {
  const m = re.exec(css);
  return m ? m[1] : fallback;
}

const BASE = {
  stroke: Number(cssValue(/\.wtoolbar \.g \{ stroke-width: ([\d.]+);/, cssValue(/\.g \{[^}]*stroke-width: ([\d.]+);/, '1.3'))),
  size: Number(cssValue(/\.wt \.g \{ width: ([\d.]+)px;/, '19')),
  seg: Number(cssValue(/\.wtoolbar \.seg \.g \{ width: ([\d.]+)px;/, '17')),
  compact: Number(cssValue(/\.wtoolbar \.wt \.g \{ width: ([\d.]+)px;/, '18')),
};

const I = uiIcons();
const ico = (keys) => keys.map((k) => `<button class="wt">${I[k]}</button>`).join('');
const chev = (body) => `<button class="wt chev">${body}${I.chevD}</button>`;
const seg = (keys) =>
  `<div class="seg inbar">${keys.map((k) => `<button>${I[k]}</button>`).join('')}</div>`;

// 与 ui/src/actions.ts 的 toolbarHTML 同序：文件 → 搬运 → 分栏 → 打开 → 显示 → 右端。
const groups = [
  `<div class="tg">${ico(['folderPlus', 'filePlus', 'pencil', 'trash', 'copy'])}</div>`,
  `<div class="tg">${chev(I.transfer)}</div>`,
  `<div class="tg">${ico(['splitR', 'splitD'])}</div>`,
  `<div class="tg">${ico(['terminal', 'editor'])}</div>`,
  `<div class="tg">${ico(['rotate'])}${seg(['list', 'grid', 'columns'])}${chev(I.sort)}${ico(['eye', 'info'])}</div>`,
];
const right = `<div class="tb-right"><div class="tg">${ico(['sticky', 'spark'])}</div><div class="tg"><button class="wt tbsearch">${I.search}<span class="tx">搜索</span><kbd>⇧⇧</kbd></button></div></div>`;
const toolbar = `${groups.join('')}${right}`;

const px = (size, stroke) => (size * stroke) / 16;
const pct = (v, base) => `${v >= base ? '+' : ''}${Math.round((v / base - 1) * 100)}%`;

const CANDIDATES = [
  { name: '现状', size: BASE.size, stroke: BASE.stroke, note: 'C 档，已生效' },
  { name: 'F', size: BASE.size + 1, stroke: 1.05, note: '推荐：再大一档，线不变粗' },
  { name: 'G', size: BASE.size + 1, stroke: 1.1, note: '再大一档，线跟着粗一点点' },
  { name: 'H', size: BASE.size + 2, stroke: 1.0, note: '最大一档，看会不会顶到胶囊' },
];

const head = ({ name, size, stroke, note }, base) => {
  const line = px(size, stroke);
  const baseLine = px(base.size, base.stroke);
  return `<div class="meta"><b>${name}</b><span>${size}px · stroke ${stroke.toFixed(2)}</span>
    <span class="eff">渲染 ${line.toFixed(2)}px（线 ${pct(line, baseLine)}）· 尺寸 ${pct(size, base.size)}</span>
    <span class="note">${note}</span></div>`;
};

const block = (c) => {
  const vars = `--ico:${c.size}px;--sego:${c.seg ?? c.size - 2}px;--sw:${c.stroke}`;
  return `
  <section class="row">
    ${head(c, CANDIDATES[0])}
    <div class="wtoolbar" style="${vars}">${toolbar}</div>
    <div class="zoom"><div class="wtoolbar" style="${vars}">${toolbar}</div></div>
  </section>`;
};

const html = `<!doctype html>
<!--
  工具栏图标粗细与尺寸（PROTOTYPE）。

  背景：工具栏的图标是 .wt .g，当前 ${BASE.size}px 渲染、.g 描边 ${BASE.stroke}@16 viewBox
  → 实际约 ${px(BASE.size, BASE.stroke).toFixed(2)}px。想再细一些，同时稍微大一号。

  下面每档都是真实工具栏结构（五组胶囊 + 右端便签/Agent + 搜索），图标从 ui/src/icons.ts 就地取。
  每档给 1× 与 2×：1× 看整体密度，2× 看描边细节。分段控件（列表/图标/分栏）的图标按同档一起缩放。
  挑一档告诉我，再改 ui/src/style.css 的 .wtoolbar 那两条（含紧凑档）。
-->
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bay · 工具栏图标粗细与尺寸（PROTOTYPE）</title>
<style>
*,*::before,*::after{box-sizing:border-box}
:root{
  --bg:#f6f6f7; --text:#1d1d1f; --dim:#6e6e73; --line:rgba(0,0,0,.09);
  --hover:rgba(0,0,0,.045); --chip:rgba(0,0,0,.055); --accent:#1f8f81; --accent-soft:rgba(31,143,129,.13);
}
:root[data-theme="dark"]{
  --bg:#242426; --text:#e9e9ec; --dim:#9b9ba1; --line:rgba(255,255,255,.1);
  --hover:rgba(255,255,255,.06); --chip:rgba(255,255,255,.09); --accent:#3fb6a8; --accent-soft:rgba(63,182,168,.2);
}
body{margin:0;padding:22px;background:var(--bg);color:var(--text);
  font:13px -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue",sans-serif;
  -webkit-font-smoothing:antialiased}
h1{font-size:15px;margin:0 0 6px;letter-spacing:.2px}
.lead{margin:0 0 18px;color:var(--dim);line-height:1.7;max-width:820px}
.lead code{font-size:12px;background:var(--chip);padding:1px 4px;border-radius:4px}
.bar{display:flex;gap:8px;align-items:center;margin:0 0 20px}
.bar button{height:26px;padding:0 11px;border:0;border-radius:7px;background:var(--chip);color:var(--text);font:inherit;font-size:12px;cursor:pointer}
.bar button:hover{background:var(--hover)}
.bar span{color:var(--dim);font-size:12px}

.row{margin:0 0 26px;padding-bottom:18px;border-bottom:.5px solid var(--line)}
.row:last-child{border-bottom:0}
.meta{display:flex;align-items:baseline;gap:10px;margin-bottom:8px;font-size:12px;flex-wrap:wrap}
.meta b{font-size:13px;min-width:34px}
.meta span{color:var(--dim)}
.meta .eff{font-variant-numeric:tabular-nums}
.meta .note{color:var(--accent);font-weight:600}

/* 以下照抄 ui/src/style.css 的工具栏那几条，只有图标尺寸/描边接到变量上 */
.wtoolbar{display:flex;align-items:center;gap:12px;height:48px;padding:0 14px;border-bottom:.5px solid var(--line);background:var(--bg)}
.tg{display:flex;align-items:center;gap:2px;flex:none;padding:4px;border-radius:999px;box-shadow:inset 0 0 0 .5px var(--line)}
.wt{width:32px;height:34px;flex:none;display:grid;place-items:center;border:0;border-radius:999px;background:transparent;color:var(--text);opacity:.9;padding:0}
.wt:hover{background:var(--hover);opacity:1}
.wt .g{width:var(--ico);height:var(--ico)}
.wt.chev{display:flex;align-items:center;justify-content:center;gap:1px;width:auto;padding:0 6px}
.wt.chev .g:last-child{width:12px;height:12px;opacity:.65}
.seg{display:flex;gap:1px;flex:none;padding:2px;border-radius:999px;box-shadow:inset 0 0 0 .5px var(--line)}
.seg button{height:26px;min-width:32px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:var(--text);font:inherit;font-size:11.5px}
.seg.inbar button{display:inline-flex;align-items:center;justify-content:center}
.seg .g{width:var(--sego);height:var(--sego)}
.tb-right{margin-left:auto;display:flex;align-items:center;gap:12px;flex:none}
.tbsearch{width:200px;display:flex;align-items:center;justify-content:flex-start;gap:8px;padding:0 10px 0 8px;color:var(--dim);font-size:13px}
.tbsearch .tx{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tbsearch kbd{flex:none;font:inherit;font-size:11px;padding:0 5px;border-radius:4px;border:.5px solid var(--line);color:var(--dim)}
.g{fill:none;stroke:currentColor;stroke-width:var(--sw,1.3);stroke-linecap:round;stroke-linejoin:round;display:block;flex:none}

/* 2 倍放大：只看描边细节，不求还原尺寸；transform 不占位，容器给死高度 */
.zoom{position:relative;height:104px;overflow:hidden;margin-top:10px;border-radius:8px;background:var(--bg)}
.zoom .wtoolbar{transform:scale(2);transform-origin:0 0;width:50%;height:48px}
</style>
</head>
<body>
<h1>工具栏图标：再细一档、大一号</h1>
<p class="lead">现行 <code>.wt .g</code> = ${BASE.size}px 渲染、描边 <code>${BASE.stroke}</code> @16 viewBox，实际线宽约 <b>${px(BASE.size, BASE.stroke).toFixed(2)}px</b>。
每档都比现状细、比现状大，差别只在幅度。分段控件（列表 / 图标 / 分栏）按同档一起缩，折叠箭头（chev）不动。
下面每档是真实工具栏结构，1× 看密度，2× 看线。</p>
<div class="bar">
  <button id="theme">切换明暗</button>
  <span>跟着主题走，浅色 ₍ 深色 各看一遍</span>
</div>
${CANDIDATES.map(block).join('')}
<script>
  const root = document.documentElement;
  const saved = localStorage.getItem('proto-theme');
  if (saved) root.dataset.theme = saved;
  document.getElementById('theme').onclick = () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('proto-theme', root.dataset.theme);
  };
</script>
</body>
</html>`;

writeFileSync(new URL('./bay-toolbar-icon-weight-prototype.html', import.meta.url), html);
console.log('bay-toolbar-icon-weight-prototype.html 已生成');
