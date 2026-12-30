import { describe, expect, it, vi } from 'vitest';
import { dropCue, dropCursor, dropLabel, hitAt, inStageGuide, outsideWindow, resolveDrop, resolveOsDrop } from '../src/drag';

const source = { paneId: 'p1', paths: ['/Users/ada/下载/a.txt'] };

type FakeEl = {
  dataset: Record<string, string | undefined>;
  closest(selector: string): FakeEl | null;
};

/** 按指针底下「同时套着哪几层」拼一个最小元素：侧栏整块、标签行、暂存区、编辑正文。 */
function underWith(layers: {
  stage?: boolean;
  drop?: Record<string, string>;
  pin?: boolean;
  editor?: string;
}): FakeEl {
  const leaf: FakeEl = { dataset: {}, closest: () => null };
  const dropEl: FakeEl = { dataset: layers.drop ?? {}, closest: () => null };
  const hostEl: FakeEl = { dataset: { edhost: layers.editor }, closest: () => null };
  return {
    dataset: {},
    closest(selector) {
      if (selector === '[data-drop-stage]') return layers.stage ? leaf : null;
      if (selector === '.stage-entry, .stage-shelf') return layers.stage ? leaf : null;
      if (selector === '[data-drop]') return layers.drop ? dropEl : null;
      if (selector === '[data-drop-pin]') return layers.pin ? leaf : null;
      if (selector === '.ed-host[data-edhost]') return layers.editor ? hostEl : null;
      return null;
    },
  };
}

function hitFor(layers: Parameters<typeof underWith>[0]) {
  vi.stubGlobal('document', { elementFromPoint: () => underWith(layers) });
  return hitAt(120, 120);
}

describe('命中优先级（行优先）', () => {
  it('侧栏里带 data-drop 的标签行压过整条侧栏的固定', () => {
    const row = hitFor({ drop: { dropDir: '/Users/ada/文稿' }, pin: true });
    expect(row.hit).toMatchObject({ path: '/Users/ada/文稿' });
    expect(row.hit?.pin).toBeUndefined();

    const trash = hitFor({ drop: { dropTrash: '1' }, pin: true });
    expect(trash.hit).toMatchObject({ trash: true });
    expect(trash.hit?.pin).toBeUndefined();
  });

  it('暂存区在最前，压过标签行与固定', () => {
    const stage = hitFor({ stage: true, drop: { dropDir: '/Users/ada/文稿' }, pin: true });
    expect(stage.hit).toEqual({ stage: true });
  });

  it('侧栏其余位置才是固定', () => {
    const pin = hitFor({ pin: true });
    expect(pin.hit).toEqual({ pin: true });
  });

  it('编辑页正文不进 data-drop，也不在侧栏里', () => {
    expect(hitFor({ editor: 'p_ed' }).hit).toEqual({ editor: 'p_ed' });
    expect(hitFor({}).hit).toBeNull();
  });

  it('命中矩阵落下去的动作：搬运 / ⌥ 复制 / 废纸篓 / 固定 / Finder 复制', () => {
    const row = hitFor({ drop: { dropDir: '/Users/ada/文稿' }, pin: true }).hit;
    expect(resolveDrop(row, source, false)).toEqual({ action: 'move', destDir: '/Users/ada/文稿' });
    expect(resolveDrop(row, source, true)).toEqual({ action: 'copy', destDir: '/Users/ada/文稿' });
    expect(resolveOsDrop(row)).toEqual({ action: 'copy', destDir: '/Users/ada/文稿' });

    const trash = hitFor({ drop: { dropTrash: '1' }, pin: true }).hit;
    expect(resolveDrop(trash, source, false)).toEqual({ action: 'trash', destDir: '' });
    expect(resolveDrop(trash, source, true)).toEqual({ action: 'trash', destDir: '' });
    expect(resolveOsDrop(trash)).toEqual({ action: 'trash', destDir: '' });

    const pin = hitFor({ pin: true }).hit;
    expect(resolveDrop(pin, source, false)).toEqual({ action: 'pin', destDir: '' });
    expect(resolveDrop(pin, source, true)).toEqual({ action: 'pin', destDir: '' });
    expect(resolveOsDrop(pin)).toEqual({ action: 'pin', destDir: '' });
    expect(dropLabel(resolveDrop(pin, source, false), 3, false)).toBe('固定 3 项到侧边栏');
  });
});

describe('页内拖动', () => {
  it('另一块面板的空白：搬进它的当前目录，默认移动', () => {
    expect(resolveDrop({ path: '/Users/ada/文稿', paneId: 'p2' }, source, false)).toEqual({
      action: 'move',
      destDir: '/Users/ada/文稿',
    });
  });

  it('拖到侧栏是固定：不搬文件，⌥ 也不影响', () => {
    expect(resolveDrop({ pin: true }, source, false)?.action).toBe('pin');
    expect(resolveDrop({ pin: true }, source, true)?.action).toBe('pin');
    expect(resolveOsDrop({ pin: true })?.action).toBe('pin');
  });

  it('按住 ⌥ 变复制', () => {
    expect(resolveDrop({ path: '/Users/ada/文稿', paneId: 'p2' }, source, true)?.action).toBe('copy');
  });

  it('目录行是落点，同面板也行', () => {
    expect(resolveDrop({ path: '/Users/ada/下载/项目资料' }, source, false)?.destDir).toBe('/Users/ada/下载/项目资料');
  });

  it('同目录、同面板空白、自身子树都不算落点', () => {
    expect(resolveDrop({ path: '/Users/ada/下载', paneId: 'p2' }, source, false)).toBeNull();
    expect(resolveDrop({ path: '/Users/ada/下载', paneId: 'p1' }, source, false)).toBeNull();
    const folder = { ...source, paths: ['/Users/ada/下载/项目资料'] };
    expect(resolveDrop({ path: '/Users/ada/下载/项目资料/子目录' }, folder, false)).toBeNull();
    expect(resolveDrop({ path: '/Users/ada/下载/项目资料' }, folder, false)).toBeNull();
  });

  it('就地展开的子行：拖回它自己那一栏不算落点，拖到上一级照常搬', () => {
    const child = { paneId: 'p1', paths: ['/Users/ada/下载/项目资料/a.txt'] };
    expect(resolveDrop({ path: '/Users/ada/下载/项目资料' }, child, false)).toBeNull();
    expect(resolveDrop({ path: '/Users/ada/下载' }, child, false)?.destDir).toBe('/Users/ada/下载');
  });

  it('设置页、空落点、没有口径的地方都不是落点', () => {
    expect(resolveDrop(null, source, false)).toBeNull();
    expect(resolveDrop({}, source, false)).toBeNull();
  });

  it('废纸篓忽略修饰键，固定是 trash', () => {
    expect(resolveDrop({ trash: true }, source, true)).toEqual({ action: 'trash', destDir: '' });
  });
});

describe('暂存区', () => {
  it('拖进暂存区：只记路径，修饰键不影响', () => {
    expect(resolveDrop({ stage: true }, source, false)).toEqual({ action: 'stage', destDir: '' });
    expect(resolveDrop({ stage: true }, source, true)?.action).toBe('stage');
    expect(resolveOsDrop({ stage: true })?.action).toBe('stage');
  });

  it('从暂存区拖出来：侧栏别处不固定、自己也不收', () => {
    const staged = { paneId: '', paths: ['/Users/ada/下载/a.txt'], staging: true };
    expect(resolveDrop({ pin: true }, staged, false)).toBeNull();
    expect(resolveDrop({ stage: true }, staged, false)).toBeNull();
  });

  it('暂存的条目拖到面板：默认移动；整批都在目标目录里时不算落点，⌥ 复制仍可以', () => {
    const staged = { paneId: '', paths: ['/Users/ada/下载/a.txt'], staging: true };
    expect(resolveDrop({ path: '/Users/ada/文稿', paneId: 'p2' }, staged, false)).toEqual({
      action: 'move',
      destDir: '/Users/ada/文稿',
    });
    expect(resolveDrop({ path: '/Users/ada/下载', paneId: 'p1' }, staged, false)).toBeNull();
    expect(resolveDrop({ path: '/Users/ada/下载', paneId: 'p1' }, staged, true)?.action).toBe('copy');
  });
});

describe('暂存引导带', () => {
  const side = { left: 0, right: 246, height: 700 };
  // 入口行那一块：高 38（5 + 26 + 7），贴侧栏底。
  const block = { top: 600, bottom: 638, height: 38 };

  it('入口行往上四成侧栏高都在带内，最多 240px', () => {
    expect(inStageGuide(100, 610, side, block)).toBe(true);
    expect(inStageGuide(100, 600 - 240, side, block)).toBe(true);
    expect(inStageGuide(100, 600 - 241, side, block)).toBe(false);
    const short = { left: 0, right: 246, height: 400 };
    expect(inStageGuide(100, 600 - 160, short, block)).toBe(true);
    expect(inStageGuide(100, 600 - 161, short, block)).toBe(false);
  });

  it('横向出侧栏、窄轨（块高 0）、入口行下方都不算', () => {
    expect(inStageGuide(-1, 610, side, block)).toBe(false);
    expect(inStageGuide(247, 610, side, block)).toBe(false);
    expect(inStageGuide(100, 610, side, { top: 0, bottom: 0, height: 0 })).toBe(false);
    expect(inStageGuide(100, 639, side, block)).toBe(false);
  });
});

describe('从 Finder 拖入', () => {
  it('永远是复制，落到面板或目录行', () => {
    expect(resolveOsDrop({ path: '/Users/ada/文稿', paneId: 'p2' })).toEqual({
      action: 'copy',
      destDir: '/Users/ada/文稿',
    });
    expect(resolveOsDrop({ trash: true })?.action).toBe('trash');
    expect(resolveOsDrop(null)).toBeNull();
    expect(resolveOsDrop({})).toBeNull();
  });
});

describe('幽灵文案', () => {
  it('跟着落点与修饰键走', () => {
    expect(dropLabel({ action: 'stage', destDir: '' }, 2, false)).toBe('存到暂存区 2 项');
    expect(dropLabel({ action: 'move', destDir: '/x' }, 3, false)).toBe('移动 3 项');
    expect(dropLabel({ action: 'copy', destDir: '/x' }, 1, false)).toBe('复制 1 项');
    expect(dropLabel(null, 2, true)).toBe('复制 2 项');
    expect(dropLabel({ action: 'trash', destDir: '' }, 2, false)).toBe('移到废纸篓');
  });
});

describe('Agent 面板里的能力落点', () => {
  it('落到「翻译」上交出去翻，不搬文件', () => {
    const hit = { agent: 'translate' as const, agentPane: 'p_agent' };
    expect(resolveDrop(hit, source, false)).toEqual({ action: 'translate', destDir: '', agentPane: 'p_agent' });
    // 从 Finder 拖进来是同一个意思。
    expect(resolveOsDrop(hit)).toEqual({ action: 'translate', destDir: '', agentPane: 'p_agent' });
    expect(dropLabel({ action: 'translate', destDir: '', agentPane: 'p_agent' }, 3, false)).toBe('交给 agent 翻译 3 项');
  });

  it('落到输入框上只引用，不触发动作', () => {
    const hit = { ref: true, agentPane: 'p_agent' };
    expect(resolveDrop(hit, source, false)).toEqual({ action: 'reference', destDir: '', agentPane: 'p_agent' });
    expect(resolveOsDrop(hit)).toEqual({ action: 'reference', destDir: '', agentPane: 'p_agent' });
    expect(dropLabel({ action: 'reference', destDir: '' }, 2, false)).toBe('引用 2 项');
  });
});

describe('拖出到窗口外', () => {
  it('只有越出内容区才算交给系统', () => {
    expect(outsideWindow(500, 300, 1200, 800)).toBe(false);
    // 贴着内边缘仍在窗口里：靠边的行、侧栏都还能落。
    expect(outsideWindow(1, 300, 1200, 800)).toBe(false);
    expect(outsideWindow(1199, 799, 1200, 800)).toBe(false);
    // 落在边界上、越出边界（WebKit 可能报负坐标）：交给系统。
    expect(outsideWindow(0, 300, 1200, 800)).toBe(true);
    expect(outsideWindow(1200, 300, 1200, 800)).toBe(true);
    expect(outsideWindow(600, -12, 1200, 800)).toBe(true);
    expect(outsideWindow(600, 812, 1200, 800)).toBe(true);
    expect(outsideWindow(-30, -30, 1200, 800)).toBe(true);
  });
});

describe('单选拖影下面的小字', () => {
  it('有落点才写字，文案说清松手做什么', () => {
    // 没有落点：那一下松手什么都不发生，不给字。
    expect(dropCue(null, false)).toBe('');
    expect(dropCue({ action: 'pin', destDir: '' }, false)).toBe('固定到侧边栏');
    expect(dropCue({ action: 'stage', destDir: '' }, false)).toBe('存到暂存区 1 项');
    expect(dropCue({ action: 'trash', destDir: '' }, false)).toBe('移到废纸篓');
    expect(dropCue({ action: 'insert', destDir: '' }, false)).toBe('插入 1 项引用');
    expect(dropCue({ action: 'move', destDir: '/Users/ada/文稿' }, false)).toBe('移入「文稿」');
    expect(dropCue({ action: 'copy', destDir: '/Users/ada/文稿' }, true)).toBe('复制到「文稿」');
  });
});

describe('拖拽中的指针', () => {
  it('搬走、进废纸篓、没落点都是普通箭头', () => {
    // 系统那枚「拖走即消失」的指针在 CSS 里没有对应物，废纸篓只能回普通箭头。
    expect(dropCursor(null)).toBe('default');
    expect(dropCursor({ action: 'move', destDir: '/Users/ada/文稿' })).toBe('default');
    expect(dropCursor({ action: 'trash', destDir: '' })).toBe('default');
  });

  it('复制给 copy，只建引用不动文件的落点给 alias', () => {
    expect(dropCursor({ action: 'copy', destDir: '/Users/ada/文稿' })).toBe('copy');
    expect(dropCursor({ action: 'pin', destDir: '' })).toBe('alias');
    expect(dropCursor({ action: 'stage', destDir: '' })).toBe('alias');
    expect(dropCursor({ action: 'insert', destDir: '', editorPane: 'p1' })).toBe('alias');
    expect(dropCursor({ action: 'reference', destDir: '', agentPane: 'p1' })).toBe('alias');
    expect(dropCursor({ action: 'translate', destDir: '', agentPane: 'p1' })).toBe('alias');
  });

  it('和落点判定对得上：⌥ 复制时指针跟着变', () => {
    const hit = { path: '/Users/ada/文稿', paneId: 'p2' };
    expect(dropCursor(resolveDrop(hit, source, false))).toBe('default');
    expect(dropCursor(resolveDrop(hit, source, true))).toBe('copy');
    // 无落点（同面板空白、自身子树）也回普通箭头，不挂禁止符。
    expect(dropCursor(resolveDrop({ path: '/Users/ada/下载', paneId: 'p1' }, source, false))).toBe('default');
  });
});
