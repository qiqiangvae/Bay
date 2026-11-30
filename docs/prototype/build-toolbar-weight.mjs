// 工具栏图标描边粗细对比原型生成器。
//
//   node docs/prototype/build-toolbar-weight.mjs
//
// 产出 docs/prototype/bay-toolbar-icon-weight-prototype.html。
// 图标取自 ui/src/icons.ts，尺寸与描边取自 ui/src/style.css（.g 默认 1.5@16、.wt .g 17px），不手抄。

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

const I = uiIcons();
const ico = (keys) => keys.map((k) => `<button class="wt">${I[k]}</button>`).join('');
const chev = (body) => `<button class="wt chev">${body}${I.chevD}</button>`;
const sep = '<span class="wsep"></span>';

// 与 ui/src/actions.ts 的 toolbarHTML 同序：文件 → 搬运 → 分栏 → 打开 → 显示。
const files = ico(['folderPlus', 'pencil', 'trash', 'copy']);
const transfer = chev(I.transfer);
const splits = ico(['splitR', 'splitD']);
const opens = ico(['terminal', 'editor', 'spark']);
const shows = `${ico(['rotate'])}<div class="seg">${ico(['list', 'grid'])}</div>${chev(I.sort)}${ico(['eye', 'info'])}`;
const toolbar = `${files}${sep}${transfer}${sep}${splits}${sep}${opens}${sep}${shows}`;

const STROKES = [
  { w: 1.5, note: '原值' },
  { w: 1.4, note: '' },
  { w: 1.3, note: '' },
  { w: 1.2, note: '' },
];

const block = ({ w, note }, theme) => `
  <section class="row">
    <div class="meta"><b>stroke ${w.toFixed(2)}</b><span>${note}</span>
      <span class="hint">17px 渲染 ≈ ${(w * 17 / 16).toFixed(2)}px</span></div>
    <div class="wtoolbar" style="--sw:${w}">${toolbar}</div>
    <div class="zoom"><div class="wtoolbar" style="--sw:${w}">${toolbar}</div></div>
  </section>`;

const html = `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8">
<title>Bay · 工具栏图标描边粗细对比（PROTOTYPE）</title>
<style>
:root{
  --bg:#f6f6f7; --text:#1d1d1f; --dim:#6e6e73; --line:rgba(0,0,0,.09);
  --hover:rgba(0,0,0,.045); --chip:rgba(0,0,0,.055); --accent:#0a6cff; --accent-soft:rgba(10,108,255,.13);
}
@media (prefers-color-scheme: dark){ :root{
  --bg:#242426; --text:#e9e9ec; --dim:#9b9ba1; --line:rgba(255,255,255,.1);
  --hover:rgba(255,255,255,.06); --chip:rgba(255,255,255,.09); --accent:#0a84ff; --accent-soft:rgba(10,132,255,.2);
}}
*,*::before,*::after{box-sizing:border-box}
body{margin:0;padding:20px;background:var(--bg);color:var(--text);
  font:13px -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue",sans-serif}
h1{font-size:15px;margin:0 0 4px}
.lead{margin:0 0 18px;color:var(--dim);line-height:1.6;max-width:760px}
.lead code{font-size:12px;background:var(--chip);padding:1px 4px;border-radius:4px}
.row{margin:0 0 22px}
.meta{display:flex;align-items:baseline;gap:10px;margin-bottom:6px;font-size:12px}
.meta b{font-size:12.5px}
.meta span{color:var(--dim)}
.meta .hint{margin-left:auto;font-variant-numeric:tabular-nums}

/* 以下四条照抄 ui/src/style.css：.g / .wtoolbar / .wt / .wsep，只把描边接到 --sw 上 */
.g{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:var(--sw,1.5);stroke-linecap:round;stroke-linejoin:round;display:block;flex:none}
.wtoolbar{display:flex;align-items:center;gap:3px;height:40px;padding:0 12px;border:0.5px solid var(--line);border-radius:8px;background:var(--bg)}
.wsep{width:1px;height:18px;flex:none;margin:0 7px;background:var(--line)}
.wt{width:30px;height:28px;flex:none;display:grid;place-items:center;border:0;border-radius:6px;background:transparent;color:var(--text);opacity:.9;padding:0}
.wt:hover{background:var(--hover);opacity:1}
.wt .g{width:17px;height:17px}
.wt.chev{display:flex;align-items:center;gap:1px;width:auto;padding:0 4px}
.wt.chev .g:last-child{width:10px;height:10px;opacity:.65}
.seg{display:flex;align-items:center;gap:1px;padding:1px;border-radius:7px;background:var(--chip)}
.seg .wt{width:26px;height:22px}
/* 2 倍放大：只看描边细节，不求还原尺寸；transform 不占位，容器给死高度 */
.zoom{position:relative;height:88px;overflow:hidden;margin-top:8px;border-radius:8px}
.zoom .wtoolbar{transform:scale(2);transform-origin:0 0;width:50%;border-radius:0}
</style>
</head>
<body>
<h1>工具栏图标描边粗细</h1>
<p class="lead">同一排真实工具栏图标，只改 <code>.g</code> 的 stroke-width。现行 <code>1.5 / 16px viewBox</code>（style.css:90），
工具栏渲染成 17px 时实际 ≈1.59px。下面每档都给了 1× 与 2× 两版；挑一档告诉我，再去改样式（含侧栏 18px、页头 15px 等尺寸下的观感）。</p>
${STROKES.map((s) => block(s)).join('')}
</body>
</html>`;

writeFileSync(new URL('./bay-toolbar-icon-weight-prototype.html', import.meta.url), html);
console.log('bay-toolbar-icon-weight-prototype.html 已生成');
