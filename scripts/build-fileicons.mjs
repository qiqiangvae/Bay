/**
 * 生成文件图标数据：ui/src/fileicons.data.ts 与 ui/src/ctp.css。
 *
 * 图标来源（都是 MIT，随包分发时保留版权行）：
 *   Material Icon Theme   https://github.com/material-extensions/vscode-material-icon-theme
 *   Catppuccin Icons      https://github.com/catppuccin/vscode-icons
 *
 * 只收「可能真的出现在 Finder 里」的扩展名 / 文件名 / 文件夹名：主题里有 1000+ 个图标，
 * 全量打包没有意义。改了下面的清单就重跑：node scripts/build-fileicons.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MATERIAL_VERSION = '5.40.0';
const CATPPUCCIN_VERSION = '1.26.0';
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'src');

/** 会命中的扩展名（小写、不带点）。 */
const EXTS = [
  // 源码与配置
  'rs', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'jsonc', 'json5', 'toml', 'yaml', 'yml',
  'md', 'mdx', 'html', 'htm', 'css', 'scss', 'sass', 'less', 'sh', 'bash', 'zsh', 'fish', 'py',
  'rb', 'go', 'java', 'kt', 'kts', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'swift', 'm', 'mm',
  'lua', 'pl', 'r', 'dart', 'vue', 'svelte', 'astro', 'sql', 'graphql', 'gql', 'proto', 'xml',
  'plist', 'ipynb', 'patch', 'diff', 'log', 'txt', 'lock', 'env', 'cfg', 'conf', 'ini',
  'properties', 'wasm', 'tex', 'org', 'gradle', 'cmake', 'mk', 'nix', 'ex', 'exs', 'erl', 'hs',
  'scala', 'clj', 'zig', 'vim',
  // 图像
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'ico', 'icns', 'bmp', 'tiff', 'tif', 'svg', 'avif',
  'psd', 'ai', 'sketch', 'fig', 'xd',
  // 音视频
  'mp4', 'mov', 'm4v', 'mkv', 'avi', 'webm', 'flv', 'wmv', 'mpg', 'mpeg', 'mp3', 'wav', 'm4a',
  'flac', 'aac', 'ogg', 'opus', 'aiff', 'mid', 'midi',
  // 文档
  'pdf', 'doc', 'docx', 'pages', 'rtf', 'odt', 'epub', 'numbers', 'xlsx', 'xls', 'csv', 'pptx',
  'ppt', 'key', 'ods', 'odp',
  // 归档与镜像
  'zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'dmg', 'iso', 'pkg', 'deb', 'rpm', 'jar', 'war',
  // 字体
  'ttf', 'otf', 'woff', 'woff2', 'eot',
  // 其他
  'db', 'sqlite', 'sqlite3', 'bak', 'tmp', 'crt', 'pem', 'cer', 'p12', 'mobileprovision',
  'entitlements', 'pbxproj', 'storyboard', 'xib', 'strings', 'xcworkspace', 'xcodeproj',
];

/** 按文件名认的（小写）：配置文件比扩展名更能说明这是什么。 */
const NAMES = [
  '.gitignore', '.gitattributes', '.gitmodules', '.gitkeep', '.npmrc', '.nvmrc', '.editorconfig',
  '.env', '.env.local', '.env.example', '.prettierrc', '.eslintrc', '.eslintrc.json', '.dockerignore',
  '.babelrc', '.browserslistrc', 'dockerfile', 'makefile', 'cmakelists.txt', 'justfile', 'license',
  'license.md', 'readme', 'readme.md', 'changelog', 'changelog.md', 'contributing.md', 'package.json',
  'package-lock.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'yarn.lock', 'tsconfig.json',
  'vite.config.ts', 'vitest.config.ts', 'tauri.conf.json', 'cargo.toml', 'cargo.lock',
  'rust-toolchain.toml', '.rustfmt.toml', 'build.rs', 'index.html', 'agents.md', 'claude.md',
  'code_of_conduct.md', 'security.md', '.python-version', 'pyproject.toml', 'requirements.txt',
  'gemfile', 'gemfile.lock', 'go.mod', 'go.sum', 'composer.json',
];

/** 按文件夹名认的（小写）。 */
const FOLDERS = [
  'node_modules', '.git', '.github', '.vscode', '.idea', '.cache', '.config', 'src', 'source',
  'lib', 'libs', 'bin', 'sbin', 'dist', 'build', 'out', 'target', 'release', 'docs', 'doc',
  'documents', 'desktop', 'downloads', 'pictures', 'music', 'movies', 'applications', 'library',
  'system', 'users', 'volumes', 'trash', 'test', 'tests', '__tests__', 'spec', 'e2e', 'assets',
  'images', 'img', 'icons', 'public', 'static', 'media', 'fonts', 'styles', 'css', 'js', 'scripts',
  'tools', 'vendor', 'components', 'hooks', 'utils', 'helpers', 'services', 'api', 'server',
  'client', 'app', 'apps', 'packages', 'plugins', 'config', 'configs', 'data', 'db', 'models',
  'views', 'pages', 'layouts', 'routes', 'middleware', 'migrations', 'fixtures', 'mocks', 'types',
  'typings', 'locales', 'i18n', 'logs', 'backups', 'archive', 'archives', 'temp', 'tmp',
  'coverage', '.next', '.nuxt', '.venv', 'venv',
];

const cache = new Map();

async function fetchText(url) {
  if (cache.has(url)) return cache.get(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const text = await res.text();
  cache.set(url, text);
  return text;
}

/** 去掉 xml 声明、宽高与内联样式，留一个能直接塞进 DOM 的 <svg class="ficon">。 */
function normalizeSvg(raw) {
  return raw
    .replace(/^\s*<\?xml[^>]*\?>\s*/, '')
    .replace(/<svg\b([^>]*)>/, (_, attrs) => {
      const kept = attrs.replace(/\s(width|height|x|y|style|class)="[^"]*"/g, '').trim();
      return `<svg class="ficon" ${kept}>`;
    })
    .replace(/\s*\n\s*/g, '')
    .trim();
}

/** 一个主题用到的全部图标 id：清单里能命中的 + 两个默认图标。 */
function collectIds(associations) {
  const ids = new Set();
  for (const name of NAMES) {
    const id = associations.fileNames?.[name];
    if (id) ids.add(id);
  }
  for (const ext of EXTS) {
    const id = associations.fileExtensions?.[ext];
    if (id) ids.add(id);
  }
  for (const name of FOLDERS) {
    const id = associations.folderNames?.[name];
    if (id) ids.add(id);
  }
  for (const id of [associations.file, associations.folder]) if (id) ids.add(id);
  return [...ids].sort();
}

/** 把主题的关联表裁成我们关心的那几条；图标缺失的关联直接丢掉，运行时回落到默认图标。 */
function buildSet(associations, icons) {
  const set = { file: '', folder: '', files: {}, exts: {}, folders: {}, icons: {} };
  const keep = (id) => {
    if (!id || !icons[id]) return null;
    set.icons[id] = icons[id];
    return id;
  };
  for (const name of NAMES) {
    const id = keep(associations.fileNames?.[name]);
    if (id) set.files[name] = id;
  }
  for (const ext of EXTS) {
    const id = keep(associations.fileExtensions?.[ext]);
    if (id) set.exts[ext] = id;
  }
  for (const name of FOLDERS) {
    const id = keep(associations.folderNames?.[name]);
    if (id) set.folders[name] = id;
  }
  set.file = keep(associations.file) ?? '';
  set.folder = keep(associations.folder) ?? '';
  return set;
}

async function material() {
  const associations = JSON.parse(
    await fetchText(`https://cdn.jsdelivr.net/npm/material-icon-theme@${MATERIAL_VERSION}/dist/material-icons.json`),
  );
  const icons = {};
  for (const id of collectIds(associations)) {
    const raw = await fetchText(`https://cdn.jsdelivr.net/npm/material-icon-theme@${MATERIAL_VERSION}/icons/${id}.svg`);
    icons[id] = normalizeSvg(raw);
  }
  return buildSet(associations, icons);
}

async function catppuccin() {
  const vsix = join(mkdtempSync(join(tmpdir(), 'bay-fileicons-')), 'icons.vsix');
  const url = `https://open-vsx.org/api/Catppuccin/catppuccin-vsc-icons/${CATPPUCCIN_VERSION}/file/Catppuccin.catppuccin-vsc-icons-${CATPPUCCIN_VERSION}.vsix`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  writeFileSync(vsix, Buffer.from(await res.arrayBuffer()));
  const unzip = (path) => execFileSync('unzip', ['-p', vsix, path]).toString('utf8');
  const associations = JSON.parse(unzip('extension/dist/mocha/theme.json'));
  const icons = {};
  for (const id of collectIds(associations)) {
    // css-variables 那套是同一个图标、颜色写成 var(--vscode-ctp-*)：四风味共用一套。
    try {
      icons[id] = normalizeSvg(unzip(`extension/dist/unflavored/${id}.svg`));
    } catch {
      // 个别 id 没有 css-variables 版：映射时回落默认图标。
    }
  }
  const set = buildSet(associations, icons);

  const tokens = new Set();
  for (const svg of Object.values(set.icons)) {
    for (const match of svg.matchAll(/var\(--vscode-ctp-([\w-]+)\)/g)) tokens.add(match[1]);
  }
  const palette = JSON.parse(
    await fetchText('https://raw.githubusercontent.com/catppuccin/palette/main/palette.json'),
  );
  const css = ['latte', 'frappe', 'macchiato', 'mocha']
    .map((flavor) => {
      const colors = palette[flavor].colors;
      const lines = [...tokens].sort().map((token) => `  --vscode-ctp-${token}: ${colors[token].hex};`);
      return `html[data-ctp="${flavor}"] {\n${lines.join('\n')}\n}`;
    })
    .join('\n');
  return { set, css, tokens: [...tokens].sort() };
}

const materialSet = await material();
const cat = await catppuccin();

const header = `// 由 scripts/build-fileicons.mjs 生成，不要手改；改清单后重跑。
// 图标来自 Material Icon Theme ${MATERIAL_VERSION}（MIT）与 Catppuccin Icons ${CATPPUCCIN_VERSION}（MIT），
// 只收了脚本里列出的扩展名 / 文件名 / 文件夹名。

export type IconSet = {
  file: string;
  folder: string;
  files: Record<string, string>;
  exts: Record<string, string>;
  folders: Record<string, string>;
  icons: Record<string, string>;
};

export type FileIconSets = { material: IconSet; catppuccin: IconSet };
`;

const emit = (name, set) =>
  `  ${name}: {\n    file: ${JSON.stringify(set.file)},\n    folder: ${JSON.stringify(set.folder)},\n` +
  `    files: ${JSON.stringify(set.files)},\n    exts: ${JSON.stringify(set.exts)},\n` +
  `    folders: ${JSON.stringify(set.folders)},\n    icons: ${JSON.stringify(set.icons)},\n  },`;

const dataFile =
  header +
  `\nexport const FILE_ICON_SETS: FileIconSets = {\n${emit('material', materialSet)}\n${emit('catppuccin', cat.set)}\n};\n`;

const cssFile = `/* 由 scripts/build-fileicons.mjs 生成，不要手改。
 * Catppuccin 的图标里写的是 var(--vscode-ctp-*)，这里按风味把色值钉住。 */

${cat.css}
`;

writeFileSync(join(OUT_DIR, 'fileicons.data.ts'), dataFile);
writeFileSync(join(OUT_DIR, 'ctp.css'), cssFile);

const stat = (set) =>
  `${Object.keys(set.icons).length} 图标 / ${Object.keys(set.files).length} 文件名 / ` +
  `${Object.keys(set.exts).length} 扩展名 / ${Object.keys(set.folders).length} 文件夹`;
console.log(`material:   ${stat(materialSet)}`);
console.log(`catppuccin: ${stat(cat.set)}`);
console.log(`palette tokens (${cat.tokens.length}): ${cat.tokens.join(', ')}`);
console.log(
  `data: ${(dataFile.length / 1024).toFixed(1)} KB, css: ${(cssFile.length / 1024).toFixed(1)} KB`,
);
