// 把 bay-winmock.template.html 里的 {{icon:x}} / {{ficon:x}} 换成 app 的真实图标。
//
//   node docs/prototype/build-winmock.mjs
//
// 图标来自 ui/src/icons.ts（界面图标）与 ui/src/fileicons.ts（内置文件图标），不手抄、不近似；
// 样式不在这里处理，生成的 html 直接 <link> ui/src/style.css。

import { readFileSync, writeFileSync } from 'node:fs';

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
const html = template.replace(/\{\{(icon|ficon):([A-Za-z0-9_]+)\}\}/g, (_, _kind, name) => {
  const svg = icons[name];
  if (svg === undefined) {
    missing.add(name);
    return '';
  }
  return svg;
});

if (missing.size) {
  console.error(`模板用了不存在的图标：${[...missing].join('、')}`);
  process.exitCode = 1;
} else {
  writeFileSync(new URL('bay-winmock.html', import.meta.url), html);
  console.log(`bay-winmock.html 已生成（${Object.keys(icons).length} 个图标可选）`);
}
