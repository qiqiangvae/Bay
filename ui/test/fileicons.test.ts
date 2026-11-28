import { beforeAll, describe, expect, it, vi } from 'vitest';

// fileicons.ts 只在切换主题时摸 document；在导入前垫好最小 DOM。
const dataset: Record<string, string> = {};
vi.stubGlobal('document', { documentElement: { dataset } });

let icons: typeof import('../src/fileicons');
let sets: typeof import('../src/fileicons.data');

const entry = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  path: `/tmp/${name}`,
  kind: 'file' as const,
  size: 0,
  mtimeMs: 0,
  bornMs: 0,
  ext: name.includes('.') ? name.split('.').pop() ?? null : null,
  isHidden: name.startsWith('.'),
  isBundle: false,
  symlinkTarget: null,
  targetIsDir: false,
  readonly: false,
  ...extra,
});

beforeAll(async () => {
  icons = await import('../src/fileicons');
  sets = await import('../src/fileicons.data');
});

describe('file icon mapping', () => {
  it('keeps the two themes on their own ids', () => {
    const { material, catppuccin } = sets.FILE_ICON_SETS;
    // 两套主题的命名不通用：同一件事在不同主题里是不同 id。
    expect(material.folders['node_modules']).toBe('folder-node');
    expect(catppuccin.folders['node_modules']).toBe('folder_node');
    expect(material.exts['rs']).toBe('rust');
    expect(catppuccin.exts['rs']).toBe('rust');
    expect(material.files['package.json']).toBe('nodejs');
    expect(catppuccin.files['package.json']).toBe('package-json');
    expect(material.files['cargo.toml']).toBeUndefined();
    expect(catppuccin.files['cargo.toml']).toBe('cargo');
  });

  it('resolves by file name, then by the longest extension, then the default', () => {
    const { catppuccin } = sets.FILE_ICON_SETS;
    expect(icons.resolveFileIcon(catppuccin, entry('Cargo.toml'))).toBe(catppuccin.icons['cargo']);
    expect(icons.resolveFileIcon(catppuccin, entry('main.RS'))).toBe(catppuccin.icons['rust']);
    expect(icons.resolveFileIcon(catppuccin, entry('photo.heic'))).toBe(catppuccin.icons['image']);
    // 多段后缀：tar.gz 认不出来就退到 gz，而不是整体当未知。
    const tarball = icons.resolveFileIcon(catppuccin, entry('backup.tar.gz'));
    expect(tarball).toBe(catppuccin.icons[catppuccin.exts['gz']]);
    expect(icons.resolveFileIcon(catppuccin, entry('weird.qwerty'))).toBe(catppuccin.icons[catppuccin.file]);
  });

  it('maps folders by name and falls back to the plain folder', () => {
    const { catppuccin } = sets.FILE_ICON_SETS;
    expect(icons.resolveFileIcon(catppuccin, entry('src', { kind: 'dir' }))).toBe(catppuccin.icons['folder_src']);
    expect(icons.resolveFileIcon(catppuccin, entry('我的文件夹', { kind: 'dir' }))).toBe(
      catppuccin.icons[catppuccin.folder],
    );
  });

  it('falls back to folder / file icons for bundles and symlinks', () => {
    const { material } = sets.FILE_ICON_SETS;
    // 主题里没有「应用包」这一张，包就按文件夹画。
    expect(icons.resolveFileIcon(material, entry('Bay.app', { kind: 'dir', isBundle: true }))).toBe(
      material.icons[material.folder],
    );
    expect(icons.resolveFileIcon(material, entry('link', { kind: 'symlink', targetIsDir: true }))).toBe(
      material.icons[material.folder],
    );
    expect(icons.resolveFileIcon(material, entry('link2', { kind: 'symlink' }))).toBe(material.icons[material.file]);
  });

  it('starts on the built-in set', () => {
    // 默认是内置那套：绿页图标（#34c759）认得出是它。
    expect(icons.fileIcon(entry('main.rs'))).toContain('#34c759');
  });
});

describe('switching icon themes', () => {
  it('reports a change only when the resolved set actually changes', () => {
    expect(icons.applyFileIconTheme('bay', 'auto', true)).toBe(true);
    expect(icons.applyFileIconTheme('bay', 'auto', true)).toBe(false);
    expect(icons.applyFileIconTheme('bay', 'auto', false)).toBe(false);
  });

  it('follows the app theme for Catppuccin auto, and pins explicit flavors', () => {
    icons.applyFileIconTheme('catppuccin', 'auto', true);
    expect(dataset.ctp).toBe('mocha');
    icons.applyFileIconTheme('catppuccin', 'auto', false);
    expect(dataset.ctp).toBe('latte');
    icons.applyFileIconTheme('catppuccin', 'frappe', false);
    expect(dataset.ctp).toBe('frappe');
    // 别的主题不挂风味属性：Latte 的色值只该在 Catppuccin 下生效。
    icons.applyFileIconTheme('material', 'auto', true);
    expect(dataset.ctp).toBeUndefined();
  });
});
