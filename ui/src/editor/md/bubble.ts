import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { insertLink, toggleInline } from './mdedit';

type BubbleAction = {
  label: string;
  title: string;
  run: (view: EditorView) => void;
};

const ACTIONS: BubbleAction[] = [
  { label: 'B', title: '粗体 ⌘B', run: (view) => dispatchToggle(view, '**') },
  { label: 'I', title: '斜体 ⇧⌘I', run: (view) => dispatchToggle(view, '*') },
  { label: 'S', title: '删除线', run: (view) => dispatchToggle(view, '~~') },
  { label: '`', title: '行内代码', run: (view) => dispatchToggle(view, '`') },
  { label: '高亮', title: '高亮', run: (view) => dispatchToggle(view, '==') },
  { label: '链接', title: '链接 ⌘K', run: (view) => dispatchSpec(view, insertLink(view.state)) },
];

function dispatchToggle(view: EditorView, mark: string): void {
  dispatchSpec(view, toggleInline(view.state, mark));
}

function dispatchSpec(view: EditorView, spec: ReturnType<typeof toggleInline>): void {
  if (spec) view.dispatch(spec);
}

/**
 * 选中文字后浮在选区上方的一条格式键。
 *
 * 只在有选区、编辑器有焦点时出现；不抢焦点、不拦截右键。位置按选区上沿算，
 * 贴顶时翻到选区下方。滚动 / 换行 / 失焦都会重新算或收起。
 */
class SelectionBubble {
  readonly dom: HTMLElement;
  private readonly view: EditorView;
  private frame = 0;

  constructor(view: EditorView) {
    this.view = view;
    this.dom = document.createElement('div');
    this.dom.className = 'ed-bubble';
    this.dom.setAttribute('role', 'toolbar');
    this.dom.setAttribute('aria-label', '选中文字的操作');
    this.dom.setAttribute('aria-hidden', 'true');
    for (const action of ACTIONS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action.label;
      button.title = action.title;
      button.setAttribute('aria-label', action.title);
      if (action.label.length > 1) button.className = 'wide';
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', (event) => {
        event.preventDefault();
        action.run(this.view);
        this.hide();
      });
      this.dom.appendChild(button);
    }
    document.body.appendChild(this.dom);
    this.schedule();
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.selectionSet || update.viewportChanged || update.geometryChanged || update.focusChanged) {
      this.schedule();
    }
  }

  /** 更新期间不能读布局（CM 会直接抛），挪到下一帧再量。 */
  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.place();
    });
  }

  private hide(): void {
    this.dom.classList.remove('on');
    this.dom.setAttribute('aria-hidden', 'true');
  }

  private place(): void {
    if (!this.view.dom.isConnected || this.view.state.readOnly || !this.view.hasFocus) {
      this.hide();
      return;
    }
    const selection = this.view.state.selection;
    if (selection.ranges.length !== 1 || selection.main.empty) {
      this.hide();
      return;
    }
    const { from, to } = selection.main;
    const start = this.view.coordsAtPos(from);
    const end = this.view.coordsAtPos(to, -1);
    if (!start || !end) {
      this.hide();
      return;
    }
    const center = (start.left + end.right) / 2;
    const width = this.dom.offsetWidth;
    const height = this.dom.offsetHeight;
    const margin = 8;
    const left = Math.min(Math.max(center, width / 2 + margin), window.innerWidth - width / 2 - margin);
    const above = start.top - height - margin;
    const below = Math.max(start.bottom, end.bottom) + margin;
    const top = above >= margin ? above : below;
    this.dom.style.left = `${left}px`;
    this.dom.style.top = `${top}px`;
    this.dom.classList.add('on');
    this.dom.setAttribute('aria-hidden', 'false');
  }

  destroy(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.dom.remove();
  }
}

export function selectionBubble(): Extension {
  return ViewPlugin.fromClass(SelectionBubble);
}
