// 把 bay-winmock.template.html 里的占位符换成真东西，产出两份：
//
//   node docs/prototype/build-winmock.mjs
//
//   docs/prototype/bay-winmock.html  链 ui/src/style.css（原型里看，永远跟着当前样式走）
//   site/bay-winmock.html            内联整份 style.css（站点要自包含，不能链仓库里的 ui/）
//
// 图标来自 ui/src/icons.ts（界面图标）与 ui/src/fileicons.ts（内置文件图标），不手抄、不近似。

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** 界面图标：icons.ts 里 `key: G('<path…>')` 与 `key: '<svg…>'` 两种写法都算。 */
function uiIcons() {
  const out = {};
  for (const line of read('../../ui/src/icons.ts').split('\n')) {
    const match = /^ {2}([A-Za-z0-9_]+): (.+),$/.exec(line);
    if (!match) continue;
    const value = match[2];
    const wrapped = /^G\('(.*)'\)$/.exec(value);
    if (wrapped) {
      out[match[1]] = `<svg class="g" viewBox="0 0 16 16" aria-hidden="true">${wrapped[1]}</svg>`;
    } else if (value.startsWith("'") && value.endsWith("'")) {
      out[match[1]] = value.slice(1, -1);
    }
  }
  return out;
}

/** 文件图标：内置那套的文件夹图，以及 sheet(color) 生成的三张文稿图。 */
function fileIcons() {
  const src = read('../../ui/src/fileicons.ts');
  const folder = /^ {2}folder: '(<svg[\s\S]*?<\/svg>)',$/m.exec(src)?.[1] ?? '';
  const sheet = /const sheet = \(color: string\) =>\s*`([\s\S]*?)`;/.exec(src)?.[1] ?? '';
  const paint = (color) => sheet.replaceAll('${color}', color);
  return { folder, code: paint('#34c759'), doc: paint('#b0b0b6') };
}

const icons = { ...uiIcons(), ...fileIcons() };
const template = read('bay-winmock.template.html');

const missing = new Set();
const render = (css) => {
  const html = template
    .replace('{{css}}', css)
    .replace(/\{\{(icon|ficon):([A-Za-z0-9_]+)\}\}/g, (_, _kind, name) => {
      const svg = icons[name];
      if (svg === undefined) {
        missing.add(name);
        return '';
      }
      return svg;
    });
  if (missing.size) throw new Error(`模板用了不存在的图标：${[...missing].join('、')}`);
  return html;
};

const outputs = [
  // 原型：链当前样式，改完 UI 不用重新生成也跟得上
  ['bay-winmock.html', render('<link rel="stylesheet" href="../../ui/src/style.css">')],
  // 站点：内联样式，单文件自包含
  ['../../site/bay-winmock.html', render(`<style>\n${read('../../ui/src/style.css')}</style>`)],
];

for (const [path, html] of outputs) {
  const url = new URL(path, import.meta.url);
  if (path.startsWith('../../site/')) mkdirSync(new URL('../../site/', import.meta.url), { recursive: true });
  writeFileSync(url, html);
  console.log(`${path.replace('../../', '')} 已生成（${(html.length / 1024).toFixed(1)} KB）`);
}
