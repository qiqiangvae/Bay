/**
 * 悬浮气泡：工具栏、侧栏右下角、状态栏与窄轨图标共用一枚 `#rtip`。
 * 文案在 `data-tip`（窄轨再加一行 `data-sub`），悬停 120ms 出——系统 title 要等一秒多，高频控件等不起。
 * 窄轨图标没有文字，气泡贴图标右侧；其余控件贴在下方，贴到窗口底时翻到上方。
 */
const TIP_DELAY = 120;
let timer = 0;
/** 气泡此刻指着的控件：重画之后靠它判断是「宿主还在」还是「宿主没了」。 */
let shownHost: HTMLElement | null = null;

export function showTip(host: HTMLElement): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    const tip = document.getElementById('rtip');
    if (!tip || !host.isConnected) return;
    const title = tip.querySelector<HTMLElement>('.rt');
    const sub = tip.querySelector<HTMLElement>('.rs');
    if (!title || !sub) return;
    shownHost = host;
    title.textContent = host.dataset.tip ?? '';
    sub.textContent = host.dataset.sub ?? '';
    sub.hidden = !host.dataset.sub;
    tip.classList.remove('below', 'above');
    // 先摆上再量宽度：靠右时翻到左边，靠下时翻到上边。
    const rect = host.getBoundingClientRect();
    if (host.classList.contains('rtile')) {
      tip.classList.add('on');
      const width = tip.getBoundingClientRect().width;
      tip.style.left = `${rect.right + 9 + width > window.innerWidth - 8 ? rect.left - 9 - width : rect.right + 9}px`;
      tip.style.top = `${rect.top + rect.height / 2}px`;
      return;
    }
    const below = rect.bottom <= window.innerHeight - 60;
    tip.classList.add(below ? 'below' : 'above');
    tip.classList.add('on');
    const width = tip.getBoundingClientRect().width;
    const center = rect.left + rect.width / 2;
    tip.style.left = `${Math.min(Math.max(center, 8 + width / 2), window.innerWidth - 8 - width / 2)}px`;
    tip.style.top = `${below ? rect.bottom + 7 : rect.top - 7}px`;
  }, TIP_DELAY);
}

/**
 * 重画之后调用：宿主还在就别收——重画的往往是别处（状态区、侧栏、目录行），气泡还指着同一个控件，
 * 一收一放就是「闪一下」。宿主真被重画掉时才收（元素没了不会有 mouseout）。
 */
export function hideTipIfStale(): void {
  if (shownHost?.isConnected) return;
  hideTip();
}

/** 宿主被重画掉时调用：元素没了不会有 mouseout，气泡得自己收。 */
export function hideTip(): void {
  shownHost = null;
  window.clearTimeout(timer);
  document.getElementById('rtip')?.classList.remove('on');
}

export function wireTips(): void {
  document.addEventListener('mouseover', (event) => {
    const host = (event.target as HTMLElement).closest?.<HTMLElement>('[data-tip]');
    if (host) showTip(host);
  });
  document.addEventListener('mouseout', (event) => {
    const host = (event.target as HTMLElement).closest?.<HTMLElement>('[data-tip]');
    // 指针在控件内部从 svg 走到按钮上不算离开，否则气泡会闪一下。
    if (host && !(event.relatedTarget instanceof Node && host.contains(event.relatedTarget))) hideTip();
  });
  document.addEventListener('scroll', hideTip, true);
}
