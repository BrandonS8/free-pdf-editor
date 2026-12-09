import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Circle, MessageSquare, Highlighter, Underline, Strikethrough, Waves } from 'lucide-react';
import { getCachedPdf } from '../../core/pdfjs';
import { useEditorStore } from '../../model/store';
import type { EditorObject } from '../../model/types';
import { authorsOf, addReplyPatch, cleanAuthor, collectComments, DEFAULT_FILTER, filterComments, groupByPage, isCommentable, newReply } from './comments';
import type { CommentFilter, CommentItem } from './comments';
import { readExistingAnnotations } from './existing';
import type { ExistingAnnotation } from './existing';
import { INPUT, BTN } from './parts';
import { useAnnotateSettings } from './settings';
import { annotStrings as t } from './strings';

const store = () => useEditorStore.getState();

function KindIcon({ item }: { item: CommentItem }) {
  const p = { size: 14, 'aria-hidden': true, style: { color: item.color } } as const;
  if (item.kind === 'note') return <MessageSquare {...p} />;
  switch (item.markup) {
    case 'underline':
      return <Underline {...p} />;
    case 'strike':
      return <Strikethrough {...p} />;
    case 'squiggly':
      return <Waves {...p} />;
    default:
      return <Highlighter {...p} />;
  }
}

function CommentCard({ item, onJump }: { item: CommentItem; onJump: (item: CommentItem) => void }) {
  const author = useAnnotateSettings((s) => s.author);
  const [reply, setReply] = useState('');
  const send = (): void => {
    const text = reply.trim();
    if (!text) return;
    const o = store().doc.objects[item.id];
    if (!o || !isCommentable(o)) return;
    const patch = addReplyPatch(o, newReply(cleanAuthor(author), text));
    if (patch) store().updateObject(item.id, patch as Partial<EditorObject>, 'Add reply');
    setReply('');
  };
  return (
    <li
      className={`rounded-lg border bg-white p-2 text-sm dark:bg-slate-900 ${item.resolved ? 'border-slate-200 opacity-70 dark:border-slate-700' : 'border-slate-300 dark:border-slate-600'}`}
      data-testid="comment-card"
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          onClick={() => onJump(item)}
          className="min-w-0 flex-1 rounded text-left focus-visible:outline-2 focus-visible:outline-blue-500"
          aria-label={`${t.comments.open_}: ${item.text || item.quote || t.comments.noText}`}
        >
          <span className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
            <KindIcon item={item} />
            <span className="truncate font-medium text-slate-700 dark:text-slate-200">{item.author}</span>
            <span className="shrink-0">{new Date(item.createdAt).toLocaleDateString()}</span>
          </span>
          {item.quote && <span className="mt-1 line-clamp-2 block border-l-2 pl-2 text-xs italic text-slate-500 dark:text-slate-400" style={{ borderColor: item.color }}>{item.quote}</span>}
          <span className="mt-1 block whitespace-pre-wrap break-words">{item.text || <span className="text-slate-400">{t.comments.noText}</span>}</span>
        </button>
        <button
          type="button"
          aria-label={t.comments.resolveToggle}
          aria-pressed={item.resolved}
          title={t.comments.resolveToggle}
          onClick={() => store().updateObject(item.id, { resolved: !item.resolved } as Partial<EditorObject>, item.resolved ? 'Reopen' : 'Resolve')}
          className="rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-800"
        >
          {item.resolved ? <CheckCircle2 size={18} className="text-green-600" aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
        </button>
      </div>
      {item.replies.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 border-l-2 border-slate-200 pl-2 dark:border-slate-700">
          {item.replies.map((r) => (
            <li key={r.id} className="text-xs">
              <span className="font-medium">{r.author}</span> <span className="text-slate-500">{new Date(r.createdAt).toLocaleDateString()}</span>
              <p className="whitespace-pre-wrap break-words text-sm">{r.text}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex gap-1">
        <input
          className={`${INPUT} min-w-0 flex-1 py-1`}
          aria-label={t.comments.reply}
          placeholder={t.comments.replyPlaceholder}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
        />
        <button type="button" className={BTN} disabled={!reply.trim()} onClick={send}>
          {t.comments.reply}
        </button>
      </div>
    </li>
  );
}

const TYPE_OPTIONS: { value: CommentFilter['type']; label: string }[] = [
  { value: 'all', label: t.comments.all },
  { value: 'note', label: t.comments.note },
  { value: 'highlight', label: t.comments.highlight },
  { value: 'underline', label: t.comments.underline },
  { value: 'strike', label: t.comments.strike },
  { value: 'squiggly', label: t.comments.squiggly },
];

/** Jump to the page of an annotation and bring it into view. */
function jumpTo(item: CommentItem, onSelectPage: (index: number) => void): void {
  onSelectPage(item.pageIndex);
  store().select([item.id]);
  window.setTimeout(() => {
    document.querySelector(`[data-object-id="${CSS.escape(item.id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 150);
}

/**
 * Sidebar panel listing every note and commented markup, grouped by page, with filters, inline
 * replies and a read-only list of the comments that already exist in the PDF.
 */
export function CommentsPanel({ onSelectPage }: { onSelectPage: (index: number) => void }) {
  const pages = useEditorStore((s) => s.doc.pages);
  const objects = useEditorStore((s) => s.doc.objects);
  const [filter, setFilter] = useState<CommentFilter>(DEFAULT_FILTER);
  const [existing, setExisting] = useState<ExistingAnnotation[]>([]);

  const items = useMemo(() => collectComments({ pages, objects }), [pages, objects]);
  const authors = useMemo(() => authorsOf(items), [items]);
  const shown = useMemo(() => filterComments(items, filter), [items, filter]);
  const groups = useMemo(() => groupByPage(shown), [shown]);

  useEffect(() => {
    let cancelled = false;
    void readExistingAnnotations(pages, getCachedPdf).then((list) => !cancelled && setExisting(list));
    return () => {
      cancelled = true;
    };
  }, [pages]);

  const sel = 'rounded-md border border-slate-300 bg-white px-1 py-1 text-xs dark:border-slate-600 dark:bg-slate-900';
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="comments-panel">
      <div className="flex flex-col gap-1 border-b border-slate-200 p-2 dark:border-slate-700">
        <input
          className={INPUT}
          type="search"
          aria-label={t.comments.search}
          placeholder={t.comments.search}
          value={filter.query}
          onChange={(e) => setFilter({ ...filter, query: e.target.value })}
        />
        <div className="flex flex-wrap gap-1">
          <select className={sel} aria-label={t.comments.type} value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value as CommentFilter['type'] })}>
            {TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select className={sel} aria-label={t.comments.author} value={filter.author} onChange={(e) => setFilter({ ...filter, author: e.target.value })}>
            <option value="all">{t.comments.all}</option>
            {authors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select className={sel} aria-label={t.comments.status} value={filter.resolved} onChange={(e) => setFilter({ ...filter, resolved: e.target.value as CommentFilter['resolved'] })}>
            <option value="all">{t.comments.all}</option>
            <option value="open">{t.comments.open}</option>
            <option value="resolved">{t.comments.resolved}</option>
          </select>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {items.length === 0 && existing.length === 0 && <p className="p-1 text-sm text-slate-500">{t.comments.empty}</p>}
        {items.length > 0 && shown.length === 0 && <p className="p-1 text-sm text-slate-500">{t.comments.noMatches}</p>}
        {groups.map((g) => (
          <section key={g.pageIndex} className="mb-3" aria-label={t.comments.page(g.pageIndex + 1)}>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{t.comments.page(g.pageIndex + 1)}</h3>
            <ul className="flex flex-col gap-2">
              {g.items.map((it) => (
                <CommentCard key={it.id} item={it} onJump={(i) => jumpTo(i, onSelectPage)} />
              ))}
            </ul>
          </section>
        ))}
        {existing.length > 0 && (
          <details className="mt-2" open={items.length === 0}>
            <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {t.comments.existing} ({existing.length})
            </summary>
            <p className="mb-1 text-xs text-slate-500">{t.comments.existingHint}</p>
            <ul className="flex flex-col gap-1">
              {existing.map((a) => (
                <li key={a.key}>
                  <button
                    type="button"
                    onClick={() => onSelectPage(a.pageIndex)}
                    className="w-full rounded border border-slate-200 bg-white p-2 text-left text-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                  >
                    <span className="flex items-center gap-1 text-xs text-slate-500">
                      <span className="inline-block size-2 rounded-full" style={{ background: a.color ?? '#94a3b8' }} aria-hidden="true" />
                      {a.subtype} - {t.comments.page(a.pageIndex + 1)} - {a.author || t.comments.unknownAuthor}
                    </span>
                    <span className="block whitespace-pre-wrap break-words">{a.text || t.comments.noText}</span>
                    {a.replies.map((r, i) => (
                      <span key={i} className="mt-1 block border-l-2 border-slate-200 pl-2 text-xs">
                        {r.author || t.comments.unknownAuthor}: {r.text}
                      </span>
                    ))}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}

// Used by the sidebar to show a badge.
export const useCommentCount = (): number => {
  const pages = useEditorStore((s) => s.doc.pages);
  const objects = useEditorStore((s) => s.doc.objects);
  return useMemo(() => collectComments({ pages, objects }).length, [pages, objects]);
};
