import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { startCompletion } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { events, ipc } from '../../ipc';
import { relativeTo } from '../../format';
import type { Entry } from '../../types';
import { isInsideFenceBefore } from './fence-languages';
import { markdownDest } from './mdpaste';

type FileLinkOptions = {
  /** 当前文档路径；便签（没有落盘目录）返回 null，不补全。 */
  getPath: () => string | null;
};

const CACHE_MS = 2000;
const cache = new Map<string, { at: number; entries: Entry[] }>();
let sequence = 0;

function dirOf(path: string): string {
  const at = path.lastIndexOf('/');
  return at <= 0 ? '/' : path.slice(0, at);
}

/** 把 `..` / `.` 收掉；只处理编辑页里会出现的 POSIX 风格路径。 */
function resolveDir(base: string, dir: string): string {
  if (!dir) return base;
  const absolute = `${base}/${dir}`.startsWith('/');
  const out: string[] = [];
  for (const part of `${base}/${dir}`.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return `${absolute ? '/' : ''}${out.join('/')}` || '/';
}

async function listDir(path: string): Promise<Entry[]> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.entries;

  const entries = await new Promise<Entry[]>((resolve) => {
    const requestId = `editor-link-${++sequence}`;
    let settled = false;
    let offChunk: (() => void) | undefined;
    let offEnd: (() => void) | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      offChunk?.();
      offEnd?.();
      resolve(entries);
    };

    void Promise.all([
      events.dirChunk((payload) => {
        if (payload.requestId === requestId) entries.push(...payload.entries);
      }),
      events.dirEnd((payload) => {
        if (payload.requestId === requestId) finish();
      }),
    ]).then(([offA, offB]) => {
      offChunk = offA;
      offEnd = offB;
      void ipc.listDir(path, false, '', requestId).catch(finish);
    }).catch(finish);
    setTimeout(finish, 1500);
  });

  cache.set(path, { at: Date.now(), entries });
  if (cache.size > 40) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return entries;
}

/** `[文字](` 落下时叫醒文件补全；后续输入继续过滤。 */
export function fileLinkTrigger(enabled: () => boolean = () => true): Extension {
  return EditorView.updateListener.of((update) => {
    if (!enabled() || !update.docChanged || update.view.composing) return;
    const view = update.view;
    requestAnimationFrame(() => {
      if (!enabled() || !view.dom.isConnected || view.composing) return;
      const pos = view.state.selection.main.head;
      const line = view.state.doc.lineAt(pos);
      const before = view.state.doc.sliceString(line.from, pos);
      if (!/!?\[[^\]]*\]\([^)\s]*$/.test(before)) return;
      if (isInsideFenceBefore(view.state.doc.sliceString(0, line.from))) return;
      startCompletion(view);
    });
  });
}

/**
 * `[文字](` / `![](` 之后补当前目录里的文件。
 *
 * 只列目录、不做全文搜索；`../` 可以往上走，选到目录时补一个 `/` 并继续弹。
 * 输入法组字期间不查盘。
 */
export function fileLinkComplete(options: FileLinkOptions) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    if (context.view?.composing) return null;
    const docPath = options.getPath();
    if (!docPath) return null;

    const line = context.state.doc.lineAt(context.pos);
    const before = context.state.doc.sliceString(line.from, context.pos);
    const match = /(!?\[[^\]]*\]\()([^)\s]*)$/.exec(before);
    if (!match) return null;

    const query = match[2];
    if (query.includes('://') || query.startsWith('#')) return null;
    if (isInsideFenceBefore(context.state.doc.sliceString(0, line.from))) return null;

    const from = line.from + match.index + match[1].length;
    const baseDir = dirOf(docPath);
    const slash = query.lastIndexOf('/');
    const dirPart = slash >= 0 ? query.slice(0, slash + 1) : '';
    const nameQuery = slash >= 0 ? query.slice(slash + 1) : query;
    const targetDir = resolveDir(baseDir, dirPart);

    const entries = await listDir(targetDir);
    const needle = nameQuery.toLowerCase();
    const matches = entries
      .filter((entry) => !entry.isHidden || entry.name.toLowerCase().includes(needle))
      .filter((entry) => !needle || entry.name.toLowerCase().includes(needle))
      .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1))
      .slice(0, 50);
    if (matches.length === 0) return null;

    const completions: Completion[] = matches.map((entry) => ({
      label: entry.name,
      detail: entry.kind === 'dir' ? '目录' : entry.ext || undefined,
      apply: (view: EditorView, _completion: Completion, applyFrom: number, applyTo: number) => {
        const rel = relativeTo(baseDir, entry.path) + (entry.kind === 'dir' ? '/' : '');
        const dest = markdownDest(rel);
        const next = applyTo < view.state.doc.length ? view.state.sliceDoc(applyTo, applyTo + 1) : '';
        const close = next === ')' ? '' : ')';
        view.dispatch({
          changes: { from: applyFrom, to: applyTo, insert: `${dest}${close}` },
          selection: { anchor: applyFrom + dest.length + close.length },
          scrollIntoView: true,
          userEvent: 'input.complete',
        });
        if (entry.kind === 'dir') {
          requestAnimationFrame(() => {
            if (view.dom.isConnected) startCompletion(view);
          });
        }
      },
    }));

    return {
      from,
      to: context.pos,
      options: completions,
      filter: false,
      validFor: /^[^)\s]*$/,
    };
  };
}
