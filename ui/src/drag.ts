import { baseName, isWithin, parentOf, samePath } from './format';
import { t } from './i18n';

/**
 * 拖放的落点解析：纯函数，DOM 只负责把 `data-drop-*` 读成 DropHit 传进来。
 * 「是不是落点」与「落下去做什么」都在这里决定，main.ts 只管绑手势、画幽灵、发 op。
 */
export type DropHit = {
  /** 落点目录的绝对路径。 */
  path?: string;
  /** 面板空白：这块面板的 page id，用来排除「拖回自己这块」。 */
  paneId?: string;
  trash?: boolean;
  /** Agent 面板里的能力落点；目前只有「翻译」。 */
  agent?: 'translate';
  /** Agent 面板的输入框：拖上去是「引用这个文件」，不触发动作。 */
  ref?: boolean;
  /** 落了这个落点的是哪块 Agent 面板。 */
  agentPane?: string;
  /** 编辑页正文：往里拖是插一段引用，不搬文件。值是这个页面 id。 */
  editor?: string;
  /** 侧栏：落在这里是「固定」，不搬文件。 */
  pin?: boolean;
  /** 暂存区：落在这里只是把路径记下来，不搬文件。 */
  stage?: boolean;
};

export type DropSource = {
  paneId: string;
  paths: string[];
  /** 从暂存区拖出来：没有源面板，条目可能来自不同目录。 */
  staging?: boolean;
};

export type DropPlan = {
  action: 'move' | 'copy' | 'trash' | 'translate' | 'reference' | 'insert' | 'pin' | 'stage';
  destDir: string;
  agentPane?: string;
  /** 插引用落到哪块编辑页。 */
  editorPane?: string;
};

/**
 * 指针下有没有落点：行优先——暂存区最先，其次是带 `data-drop` 的节点（打开着的目录标签 / 废纸篓行），
 * 再才是侧栏整块的固定，编辑页正文另有 `.ed-host` 这一处。
 */
export function hitAt(x: number, y: number): { hit: DropHit | null; el: HTMLElement | null } {
  const under = document.elementFromPoint(x, y) as HTMLElement | null;
  // 暂存区在侧栏里，但落点语义是「存起来」：比侧栏整块的「固定」先认。
  // 高亮落在指针底下那一块（入口行或卡片），别只框住入口、卡片却不亮。
  const stage = under?.closest<HTMLElement>('[data-drop-stage]') ?? null;
  if (stage) return { hit: { stage: true }, el: under?.closest<HTMLElement>('.stage-entry, .stage-shelf') ?? stage };
  // 带 data-drop 的标签行压过整条侧栏的固定，否则拖到目录标签上永远只会变成固定标签。
  const node = under?.closest<HTMLElement>('[data-drop]') ?? null;
  if (node) {
    return {
      hit: {
        path: node.dataset.dropDir,
        paneId: node.dataset.dropPane,
        trash: node.dataset.dropTrash === '1',
        agent: node.dataset.dropAgent === 'translate' ? 'translate' : undefined,
        ref: node.dataset.dropRef === '1',
        agentPane: node.closest<HTMLElement>('.pane')?.dataset.pane,
      },
      el: node,
    };
  }
  // 侧栏整块是「固定」落点：标签行之外的侧栏区域（空白 / 工作区标题 / 窄轨 / 新建入口）。
  const pin = under?.closest<HTMLElement>('[data-drop-pin]') ?? null;
  if (pin) return { hit: { pin: true }, el: pin };
  // 编辑页正文：拖进来是插引用（与文件搬运不同的落点，不进 `data-drop` 那套）。
  const host = under?.closest<HTMLElement>('.ed-host[data-edhost]') ?? null;
  if (!host?.dataset.edhost) return { hit: null, el: null };
  return { hit: { editor: host.dataset.edhost }, el: host };
}

/** 页内拖动：默认移动、按住 ⌥ 复制。 */
export function resolveDrop(hit: DropHit | null, source: DropSource, altKey: boolean): DropPlan | null {
  if (!hit) return null;
  // 暂存区只收「存进去」：已经是从暂存区拖出来的条目再拖回去，不算落点。
  if (hit.stage) return source.staging ? null : { action: 'stage', destDir: '' };
  if (hit.trash) return { action: 'trash', destDir: '' };
  // 从暂存区拖回侧栏不固定：暂存条目是临时的，固定是另一件事。
  if (hit.pin) return source.staging ? null : { action: 'pin', destDir: '' };
  // 编辑页正文：插一段引用，文件不动。
  if (hit.editor) return { action: 'insert', destDir: '', editorPane: hit.editor };
  // 能力落点：文件不搬，交给 agent 做那件事；输入框上只是引用，等下文。
  if (hit.agent) return { action: 'translate', destDir: '', agentPane: hit.agentPane };
  if (hit.ref) return { action: 'reference', destDir: '', agentPane: hit.agentPane };
  const dest = hit.path;
  if (!dest) return null;
  // 整批已经躺在落点里就是「原地放下」：搬过去是空操作。按每条自己的父目录算，
  // 因为就地展开的子行来自比面板更深的子目录。
  const inPlace = source.paths.every((path) => samePath(parentOf(path), dest));
  if (source.staging) {
    // 暂存区的条目可能来自不同目录：移动是空操作时按剪贴板同一口径拦下，⌥ 复制仍可以。
    if (!altKey && inPlace) return null;
  } else {
    // 同一块面板的空白不是落点（同面板里只有目录行可以）。
    if (hit.paneId && hit.paneId === source.paneId) return null;
    if (inPlace) return null;
  }
  // 不能把东西搬进它自己的子树：直接不算落点，不高亮也不报错。
  if (source.paths.some((path) => samePath(dest, path) || isWithin(dest, path))) return null;
  return { action: altKey ? 'copy' : 'move', destDir: dest };
}

/** 从 Finder 拖进来：跨应用拖放是复制语义，只挑落点。 */
export function resolveOsDrop(hit: DropHit | null): DropPlan | null {
  if (!hit) return null;
  if (hit.stage) return { action: 'stage', destDir: '' };
  if (hit.trash) return { action: 'trash', destDir: '' };
  if (hit.pin) return { action: 'pin', destDir: '' };
  if (hit.editor) return { action: 'insert', destDir: '', editorPane: hit.editor };
  if (hit.agent) return { action: 'translate', destDir: '', agentPane: hit.agentPane };
  if (hit.ref) return { action: 'reference', destDir: '', agentPane: hit.agentPane };
  return hit.path ? { action: 'copy', destDir: hit.path } : null;
}

/**
 * 侧栏下方那条「拖上来就是存进暂存区」的引导带：入口行往上约四成侧栏高、最多 240px，
 * 横向是整条侧栏。入口行本身也在带内；窄轨里暂存区整块不画（块高 0），带也就不存在。
 */
export function inStageGuide(
  x: number,
  y: number,
  side: { left: number; right: number; height: number },
  block: { top: number; bottom: number; height: number },
): boolean {
  if (!block.height) return false;
  if (x < side.left || x > side.right) return false;
  const top = block.top - Math.min(240, side.height * 0.4);
  return y >= top && y <= block.bottom;
}

/**
 * 拖拽中的指针：macOS 靠指针说清松手做什么（drag copy / drag link 两个标准样式）。
 * 搬走与进废纸篓都是普通箭头——系统那枚「拖走即消失」的指针没有 CSS 对应物；
 * 只建引用、不动文件的几种落点（固定 / 暂存 / 插引用 / 交给 agent）给别名箭头。
 * 没有落点时也回普通箭头：Bay 的「没落点」多数是工具栏、空白这类中性区域，
 * 一路挂着禁止符比不提示更吵。要区分「明确不可放」得改 resolveDrop 的返回值。
 */
export function dropCursor(plan: DropPlan | null): 'default' | 'copy' | 'alias' {
  if (!plan) return 'default';
  if (plan.action === 'copy') return 'copy';
  if (plan.action === 'move' || plan.action === 'trash') return 'default';
  return 'alias';
}

/** 幽灵上的一句话：落点已知时用实际动作，未知时用修饰键的默认动作。 */
export function dropLabel(plan: DropPlan | null, count: number, altKey: boolean): string {
  if (plan?.action === 'stage') return t('存到暂存区 {n} 项', { n: count });
  if (plan?.action === 'trash') return t('移到废纸篓');
  if (plan?.action === 'insert') return t('插入 {n} 项引用', { n: count });
  if (plan?.action === 'translate') return t('交给 agent 翻译 {n} 项', { n: count });
  if (plan?.action === 'reference') return t('引用 {n} 项', { n: count });
  if (plan?.action === 'pin') return t('固定 {n} 项到侧边栏', { n: count });
  const copying = plan ? plan.action === 'copy' : altKey;
  return copying ? t('复制 {n} 项', { n: count }) : t('移动 {n} 项', { n: count });
}

/**
 * 单选拖影下那枚小字：图标本身不说语义，靠它说清松手做什么。
 * 没有落点时给空串——那一下松手什么都不发生，不给文案比默认为「移动」更诚实。
 */
export function dropCue(plan: DropPlan | null, altKey: boolean): string {
  if (!plan) return '';
  if (plan.action === 'pin') return t('固定到侧边栏');
  if (plan.action === 'stage') return t('存到暂存区 {n} 项', { n: 1 });
  if (plan.action === 'trash') return t('移到废纸篓');
  if (plan.action === 'insert') return t('插入 {n} 项引用', { n: 1 });
  if (plan.action === 'translate') return t('交给 agent 翻译 {n} 项', { n: 1 });
  if (plan.action === 'reference') return t('引用 {n} 项', { n: 1 });
  // 搬 / 拷说清落到哪：目录名比「移动 1 项」有用；复制别写成「移入」。
  const name = baseName(plan.destDir);
  if (name) return plan.action === 'copy' ? t('复制到「{name}」', { name }) : t('移入「{name}」', { name });
  return plan.action === 'copy' || altKey ? t('复制 {n} 项', { n: 1 }) : t('移动 {n} 项', { n: 1 });
}

/**
 * 指针是否已经越出窗口内容区（落在边界上也算）。
 * 这是页内拖动「交给系统」的信号：边界之外不再有本应用能接的落点。
 */
export function outsideWindow(x: number, y: number, width: number, height: number): boolean {
  return x <= 0 || y <= 0 || x >= width || y >= height;
}
