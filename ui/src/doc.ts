import helpEn from './docs/help.en.md?raw';
import helpSource from './docs/help.md?raw';
import { esc } from './format';
import { t, uiLang } from './i18n';
import { I } from './icons';
import { mdTOC, mdToHtml } from './editor/md/md';
import { paneChromeHTML } from './panehead';
import { ws } from './state';
import type { DocId, Page } from './types';
import { installedVersion, releaseNotes, RELEASES_LIST, RELEASES_PAGE, type ReleaseNote } from './update';
import { pageById } from './workspace';

/**
 * 文档页：帮助与更新日志是同一块面板的两篇，正文都是 markdown，走 `md.ts` 那一份渲染。
 * `Page.doc` 说的是这一页现在停在那一篇——底栏问号、菜单、更新提示只是把它换过去，不会再开第二块。
 *
 * 两篇的差别只在来源——帮助是构建期打进来的 `docs/help.md`（离线也有、跟着版本走），
 * 更新日志是 GitHub Release 的说明正文（不发新包也能是最新的，因为 release notes 只在远端维护）。
 * 目录由渲染出来的 h2 生成，所以两篇都自动有；面板骨架（头 + 索引 + 正文）只有一套。
 */

const DOC_TITLE: Record<DocId, string> = { help: '帮助', changelog: '更新日志' };
const DOC_ICON: Record<DocId, string> = { help: I.help, changelog: I.doc };
const DOCS: DocId[] = ['help', 'changelog'];

export function docTitle(doc: DocId): string {
  return t(DOC_TITLE[doc]);
}

export function docIcon(doc: DocId): string {
  return DOC_ICON[doc];
}

/** 没有 Release 数据时的说明：这里不内置一份历史，免得跟远端 notes 各写一遍。 */
function changelogEmptyHTML(): string {
  return (
    `<div class="dempty">` +
    `<p>${t('更新日志就是每一版 GitHub Release 的说明。查一次更新，这里显示最近几版。')}</p>` +
    `<p class="dmuted">${t('当前版本 v{version}。', { version: esc(installedVersion() || t('未知')) })}</p>` +
    `<div class="dacts">` +
    `<button class="linkbtn primary" data-updateact="check">${t('检查更新')}</button>` +
    `<a href="${esc(RELEASES_PAGE)}">${t('在浏览器打开 Releases')}</a>` +
    `</div></div>`
  );
}

/**
 * 一版更新日志的 HTML：版本自己排成 h2（跟帮助的章节同级），正文砍掉 GitHub 上那句
 * `## Bay x.y.z`（跟标题重复），版内「新增 / 修复」本来就是 h3，层级刚好落在版本下面；
 * 标题 id 加版本前缀，几版同名的「新增 / 修复」才不会撞。
 */
function versionSectionHTML(note: ReleaseNote, latest: boolean): string {
  const body = note.body.replace(/^\s*#{1,6}[^\n]*\n+/, '');
  return (
    `<h2 id="rel-${esc(note.version)}">v${esc(note.version)}` +
    (note.date ? `<span class="vdate">${esc(note.date)}</span>` : '') +
    (latest ? `<span class="vtag">${t('最新')}</span>` : '') +
    `</h2>` +
    mdToHtml(body, { anchor: true, idPrefix: `v${note.version}-` })
  );
}

/** 正文 HTML：两篇同一套骨架，差别只有内容来源。 */
function docBody(doc: DocId): string {
  if (doc === 'changelog') {
    const notes = releaseNotes();
    if (notes.length) {
      const foot =
        `<div class="dfoot"><a href="${esc(RELEASES_LIST)}">${t('更早的版本在 GitHub Releases')}</a>` +
        `<span class="dmuted">${t('这里保留最近 {n} 版。当前版本 v{version}。', { n: notes.length, version: esc(installedVersion() || t('未知')) })}</span></div>`;
      return notes.map((note, index) => versionSectionHTML(note, index === 0)).join('') + foot;
    }
    return changelogEmptyHTML();
  }
  // 帮助正文两版都打进包里，按界面语言取一份；目录也跟着同一份正文出。
  return mdToHtml(uiLang() === 'en' ? helpEn : helpSource, { anchor: true });
}

/** 更新日志的目录按版本列，帮助的目录按 h2 列。 */
function docNavItems(doc: DocId, html: string): string {
  if (doc !== 'changelog') return navHTML(html);
  const notes = releaseNotes();
  if (!notes.length) return '';
  return notes.map((note) => `<a href="#rel-${esc(note.version)}"><span>v${esc(note.version)}</span></a>`).join('');
}

/** 目录：h2 一个条目。没有 h2 的文档（比如空的更新说明）就整块不画。 */
function navHTML(html: string): string {
  const items = mdTOC(html);
  if (!items.length) return '';
  return items.map((item) => `<a href="#${esc(item.id)}"><span>${esc(item.text)}</span></a>`).join('');
}

/**
 * 索引：顶上一条分段控件在两篇之间换，下面才是这一篇的目录。
 * 控件占了索引第一行，所以换篇时它不挪；索引条目与正文一起换。
 */
function docNavHTML(doc: DocId, html: string): string {
  const cut = DOCS.map(
    (id) =>
      `<button type="button" role="tab" data-doc="${id}"` +
      ` aria-selected="${id === doc}"${id === doc ? ' class="on"' : ''}>${esc(docTitle(id))}</button>`,
  ).join('');
  return (
    `<nav class="docnav" aria-label="${t('目录')}">` +
    `<div class="doccut" role="tablist" aria-label="${t('文档')}">${cut}</div>` +
    docNavItems(doc, html) +
    `</nav>`
  );
}

function docWrapHTML(doc: DocId): string {
  const html = docBody(doc);
  return docNavHTML(doc, html) + `<div class="setbody docbody"><div class="doc">${html}</div></div>`;
}

/** 头部那一小段读数：更新日志带版本，帮助不带。 */
function docMeta(doc: DocId): string {
  if (doc !== 'changelog') return '';
  const latest = releaseNotes()[0];
  return latest ? `v${esc(latest.version)}` : '';
}

/** 面板头：标题的图标与名字、版本文案都跟着这一篇走。 */
function docHeadHTML(pageId: string, doc: DocId): string {
  return (
    `<span class="ttl" data-docttl>${DOC_ICON[doc]}${esc(docTitle(doc))}</span>` +
    `<span class="ver">${docMeta(doc)}</span>` +
    `<span class="sp"></span>${paneChromeHTML(pageId)}`
  );
}

export function docPaneHTML(page: Page): string {
  const doc = page.doc ?? 'help';
  return (
    `<section class="pane docpage${ws().focused === page.id ? ' focused' : ''}" data-pane="${page.id}">` +
    `<div class="sethead">${docHeadHTML(page.id, doc)}</div>` +
    `<div class="docwrap" data-doc="${page.id}">${docWrapHTML(doc)}</div>` +
    `</section>`
  );
}

/**
 * 只换正文（连索引一起），不重建整块面板：换篇、查完更新时内容变了，滚动位置与面板本身留住。
 * 面板没显示时 `querySelector` 拿不到节点，直接什么都不做。
 */
export function paintDoc(pageId: string, doc: DocId): void {
  const box = document.querySelector<HTMLElement>(`[data-doc="${CSS.escape(pageId)}"]`);
  if (!box) return;
  box.innerHTML = docWrapHTML(doc);
  const pane = document.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(pageId)}"]`);
  const ttl = pane?.querySelector<HTMLElement>('.sethead [data-docttl]');
  if (ttl) ttl.innerHTML = `${DOC_ICON[doc]}${esc(docTitle(doc))}`;
  const ver = pane?.querySelector<HTMLElement>('.sethead .ver');
  if (ver) ver.textContent = docMeta(doc);
}

/** 索引顶上的分段控件：换篇 = 改这一页的 `doc` 再只重画它（面板不重建，滚动位置留住）。 */
export function switchDoc(pageId: string, doc: DocId): void {
  const page = pageById(ws(), pageId);
  if (!page || page.kind !== 'doc' || page.doc === doc) return;
  page.doc = doc;
  paintDoc(pageId, doc);
}
