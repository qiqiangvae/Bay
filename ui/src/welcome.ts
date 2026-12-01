import { esc, expand } from './format';
import { t } from './i18n';
import { I } from './icons';
import { ws } from './state';

/**
 * 欢迎页：没有路径的落地页——新建面板区拿不到目录（焦点不是目录页、自定义路径不可用）时就落在这里。
 * 一个大的路径输入框 + 八条高频快捷键 + 三条小贴士；输入路径回车后这块面板换成目录页（由 main 换页）。
 * 不是已存在目录的输入不在这里报错，转交 ⇧⇧ 浮层带着那段字去搜——候选只有浮层那一份。
 * 它不与别的面板共存：面板区里出现第二块面板时由 workspace 的 splitIntoGroup 让它先关掉。
 */

const KEYS: [string, string][] = [
  ['⇧⇧', '搜索一切'],
  ['⌘T', '新建面板区'],
  ['⌘D', '右侧分栏'],
  ['⌘⇧D', '下方分栏'],
  ['⌘W', '关闭当前标签'],
  ['↵', '重命名'],
  ['Space', '快速预览'],
  ['⌘⇧.', '显示隐藏文件'],
];

/** Bay 标记：与安装包图标同一个构图，拿来当落地页的身份，不额外引资源文件。 */
const mark = (pageId: string): string =>
  `<svg class="wmark" viewBox="0 0 64 64" aria-hidden="true">` +
  `<defs><clipPath id="baymark-${pageId}"><rect x="15.5" y="15.5" width="33" height="33" rx="7.6"/></clipPath></defs>` +
  `<rect width="64" height="64" rx="15" fill="#23262b"/>` +
  `<g clip-path="url(#baymark-${pageId})"><rect x="15.5" y="38" width="33" height="10.5" fill="#2ba89c"/>` +
  `<circle cx="32" cy="28.6" r="5.4" fill="#2ba89c"/></g>` +
  `<rect x="13.8" y="13.8" width="36.4" height="36.4" rx="9.4" fill="none" stroke="#f2ede2" stroke-width="3.8"/>` +
  `</svg>`;

export function welcomePaneHTML(pageId: string): string {
  const focused = ws().focused === pageId;
  const keys = KEYS.map(([key, text]) => `<div class="wkey"><kbd>${esc(key)}</kbd><span>${esc(t(text))}</span></div>`).join('');
  return `<section class="pane welcome${focused ? ' focused' : ''}" data-pane="${pageId}">
    <div class="welcome">
      <div class="welcome-inner">
        <div class="wbrand">${mark(pageId)}<span>Bay</span></div>
        <h1>${t('从一个目录开始')}</h1>
        <p class="wlead">${t('输入路径回车打开；也可以直接在侧栏挑一个标签。')}</p>
        <div class="wpath">${I.locate}<input data-welcome-input="${pageId}" placeholder="${t('例如 ~/Documents 或 /Applications')}" aria-label="${t('要打开的目录')}" autocomplete="off" spellcheck="false"><kbd>↵</kbd></div>
        <p class="werr" data-welcome-error="${pageId}" role="status"></p>
        <div class="wsec">
          <div class="wh"><span>${t('快捷键')}</span><button class="wmore" data-help="1">${t('全部 ›')}</button></div>
          <div class="wkeys">${keys}</div>
        </div>
        <div class="wsec">
          <div class="wh"><span>${t('小贴士')}</span></div>
          <ul class="wtips">
            <li>${t('把文件拖到侧栏任意打开的标签上＝直接搬过去，按住 <kbd>⌥</kbd> 是复制。')}</li>
            <li>${t('标签右键「固定到侧边栏」，常用目录就一直留在上面。')}</li>
            <li>${t('把文件拖进 Agent 面板的输入框＝引用它，拖到面板空白＝交给它翻译。')}</li>
          </ul>
        </div>
      </div>
    </div>
  </section>`;
}

/** 输入路径的回执：不合法时只改这一行，不重建面板——打了一半的路径不能丢。 */
export function setWelcomeError(pageId: string, message: string): void {
  const line = document.querySelector<HTMLElement>(`[data-welcome-error="${CSS.escape(pageId)}"]`);
  if (line) line.textContent = message;
}

/**
 * 回车之后往哪走：像路径的字（`~` 或 `/` 开头）返回规范化后的绝对路径，存不存在由调用方问磁盘；
 * 其余返回 null——那不是路径，是搜索词，交给 ⇧⇧。
 */
export function welcomeTarget(raw: string, home: string): string | null {
  const target = expand(raw, home);
  if (!target.startsWith('/')) return null;
  return target.replace(/\/+$/, '') || '/';
}
