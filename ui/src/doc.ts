import helpSource from './docs/help.md?raw';
import { esc } from './format';
import { I } from './icons';
import { mdTOC, mdToHtml } from './md';
import { paneChromeHTML } from './panehead';
import { ws } from './state';
import type { DocId, Page } from './types';
import { installedVersion, releaseNotes, RELEASES_PAGE } from './update';

/**
 * 文档页：帮助与更新日志共用一块面板，正文都是 markdown，走 `md.ts` 那一份渲染。
 *
 * 两份内容的差别只在来源——帮助是构建期打进来的 `docs/help.md`（离线也有、跟着版本走），
 * 更新日志是 GitHub Release 的说明正文（不发新包也能是最新的，因为 release notes 只在远端维护）。
 * 目录由渲染出来的 h2 生成，所以两份都自动有；面板骨架（头 + 索引 + 正文）只有一套。
 */

const DOC_TITLE: Record<DocId, string> = { help: '帮助', changelog: '更新日志' };
const DOC_ICON: Record<DocId, string> = { help: I.help, changelog: I.doc };

export function docTitle(doc: DocId): string {
  return DOC_TITLE[doc];
}

export function docIcon(doc: DocId): string {
  return DOC_ICON[doc];
}

/** 没有 Release 数据时的说明：这里不内置一份历史，免得跟远端 notes 各写一遍。 */
function changelogEmptyHTML(): string {
  return (
    `<div class="dempty">` +
    `<p>更新日志就是每一版 GitHub Release 的说明。查一次更新，这里就显示最新那一版。</p>` +
    `<p class="dmuted">当前版本 v${esc(installedVersion() || '未知')}。</p>` +
    `<div class="dacts">` +
    `<button class="linkbtn primary" data-updateact="check">检查更新</button>` +
    `<a href="${esc(RELEASES_PAGE)}">在浏览器打开 Releases</a>` +
    `</div></div>`
  );
}

/** 正文 HTML：两份文档同一套骨架，差别只有内容来源。 */
function docBody(doc: DocId): string {
  if (doc === 'changelog') {
    const notes = releaseNotes();
    if (notes) {
      const body = mdToHtml(notes.body, { anchor: true });
      const foot =
        `<div class="dfoot"><a href="${esc(RELEASES_PAGE)}">全部版本在 GitHub Releases</a>` +
        `<span class="dmuted">查不到更新时这里显示的是上一次查到的那一版。</span></div>`;
      return body + foot;
    }
    return changelogEmptyHTML();
  }
  return mdToHtml(helpSource, { anchor: true });
}

/** 目录：h2 一个条目。没有 h2 的文档（比如空的更新说明）就整块不画。 */
function navHTML(html: string): string {
  const items = mdTOC(html);
  if (!items.length) return '';
  return (
    `<nav class="docnav" aria-label="目录">` +
    items.map((item) => `<a href="#${esc(item.id)}"><span>${esc(item.text)}</span></a>`).join('') +
    `</nav>`
  );
}

function docWrapHTML(doc: DocId): string {
  const html = docBody(doc);
  return navHTML(html) + `<div class="setbody docbody"><div class="doc">${html}</div></div>`;
}

/** 头部那一小段读数：更新日志带版本，帮助不带。 */
function docMeta(doc: DocId): string {
  if (doc !== 'changelog') return '';
  const notes = releaseNotes();
  return notes ? `v${esc(notes.version)}` : '';
}

export function docPaneHTML(page: Page): string {
  const doc = page.doc ?? 'help';
  return (
    `<section class="pane docpage${ws().focused === page.id ? ' focused' : ''}" data-pane="${page.id}">` +
    `<div class="sethead">` +
    `<span class="ttl">${DOC_ICON[doc]}${esc(docTitle(doc))}</span>` +
    `<span class="ver">${docMeta(doc)}</span>` +
    `<span class="sp"></span>${paneChromeHTML(page.id)}` +
    `</div>` +
    `<div class="docwrap" data-doc="${page.id}">${docWrapHTML(doc)}</div>` +
    `</section>`
  );
}

/**
 * 只换正文（连索引一起），不重建整块面板：查完更新时内容变了，滚动位置与面板本身留住。
 * 面板没显示时 `querySelector` 拿不到节点，直接什么都不做。
 */
export function paintDoc(pageId: string, doc: DocId): void {
  const box = document.querySelector<HTMLElement>(`[data-doc="${CSS.escape(pageId)}"]`);
  if (!box) return;
  box.innerHTML = docWrapHTML(doc);
  const ver = document.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(pageId)}"] .sethead .ver`);
  if (ver) ver.textContent = docMeta(doc);
}
