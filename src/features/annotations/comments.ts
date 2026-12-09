import { nanoid } from 'nanoid';
import type { DocState, MarkupObject, NoteObject, NoteReply } from '../../model/types';

/** Pure helpers for note / markup comment threads and the comments list. */

export type Commentable = NoteObject | MarkupObject;

export const isCommentable = (o: { type: string }): o is Commentable => o.type === 'note' || o.type === 'markup';

export const MAX_AUTHOR = 80;

export function cleanAuthor(name: string | null | undefined): string {
  const n = (name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_AUTHOR);
  return n || 'User';
}

/** The main comment text of a note (its text) or markup (its comment). */
export const mainText = (o: Commentable): string => (o.type === 'note' ? o.text : (o.comment ?? ''));

export const repliesOf = (o: Commentable): NoteReply[] => o.replies ?? [];

/** Patch that sets the main text. */
export function setMainText(o: Commentable, text: string): Partial<NoteObject> & Partial<MarkupObject> {
  return o.type === 'note' ? { text } : { comment: text };
}

export function newReply(author: string, text: string, now = Date.now(), id: string = nanoid()): NoteReply {
  return { id, author: cleanAuthor(author), text: text.trim(), createdAt: now };
}

/** Patch appending a reply (empty text yields no change). */
export function addReplyPatch(o: Commentable, reply: NoteReply): { replies: NoteReply[] } | null {
  if (!reply.text) return null;
  return { replies: [...repliesOf(o), reply] };
}

export function editReplyPatch(o: Commentable, replyId: string, text: string): { replies: NoteReply[] } | null {
  const list = repliesOf(o);
  if (!list.some((r) => r.id === replyId)) return null;
  return { replies: list.map((r) => (r.id === replyId ? { ...r, text } : r)) };
}

export function removeReplyPatch(o: Commentable, replyId: string): { replies: NoteReply[] } | null {
  const list = repliesOf(o);
  if (!list.some((r) => r.id === replyId)) return null;
  return { replies: list.filter((r) => r.id !== replyId) };
}

/** Replies in conversation order (oldest first); stable for equal timestamps. */
export function orderedReplies(o: Commentable): NoteReply[] {
  return repliesOf(o)
    .map((r, i) => [r, i] as const)
    .sort((a, b) => a[0].createdAt - b[0].createdAt || a[1] - b[1])
    .map(([r]) => r);
}

// ---- the comments list ---------------------------------------------------------------------------

export interface CommentItem {
  id: string;
  pageId: string;
  /** 0-based index in the current page order. */
  pageIndex: number;
  kind: 'note' | 'markup';
  markup?: MarkupObject['markup'];
  author: string;
  /** Quoted text the markup covers (markup only). */
  quote: string;
  /** The comment itself. */
  text: string;
  replies: NoteReply[];
  resolved: boolean;
  createdAt: number;
  color: string;
}

/**
 * Notes, plus markup that carries text or a comment (a bare highlight is listed too when it has
 * selected text), grouped by the caller. Sorted by page, then top-to-bottom position.
 */
export function collectComments(doc: Pick<DocState, 'pages' | 'objects'>): CommentItem[] {
  const pageIndex = new Map(doc.pages.map((p, i) => [p.id, i] as const));
  const items: (CommentItem & { y: number })[] = [];
  for (const o of Object.values(doc.objects)) {
    if (!isCommentable(o)) continue;
    const idx = pageIndex.get(o.pageId);
    if (idx === undefined) continue;
    if (o.type === 'markup' && !o.text && !o.comment && !(o.replies?.length ?? 0)) continue;
    items.push({
      id: o.id,
      pageId: o.pageId,
      pageIndex: idx,
      kind: o.type,
      ...(o.type === 'markup' ? { markup: o.markup } : {}),
      author: o.author ?? 'User',
      quote: o.type === 'markup' ? (o.text ?? '') : '',
      text: mainText(o),
      replies: orderedReplies(o),
      resolved: !!o.resolved,
      createdAt: o.createdAt,
      color: o.color,
      y: o.y,
    });
  }
  items.sort((a, b) => a.pageIndex - b.pageIndex || a.y - b.y || a.createdAt - b.createdAt);
  return items.map(({ y: _y, ...rest }) => rest);
}

export interface CommentFilter {
  type: 'all' | 'note' | 'highlight' | 'underline' | 'strike' | 'squiggly';
  author: string | 'all';
  resolved: 'all' | 'open' | 'resolved';
  query: string;
}

export const DEFAULT_FILTER: CommentFilter = { type: 'all', author: 'all', resolved: 'all', query: '' };

export function filterComments(items: readonly CommentItem[], f: CommentFilter): CommentItem[] {
  const q = f.query.trim().toLowerCase();
  return items.filter((c) => {
    if (f.type !== 'all') {
      if (f.type === 'note' ? c.kind !== 'note' : c.markup !== f.type) return false;
    }
    if (f.author !== 'all' && c.author !== f.author) return false;
    if (f.resolved === 'open' && c.resolved) return false;
    if (f.resolved === 'resolved' && !c.resolved) return false;
    if (q) {
      const hay = [c.text, c.quote, c.author, ...c.replies.map((r) => `${r.author} ${r.text}`)].join('\n').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Group items by page index (ascending). */
export function groupByPage(items: readonly CommentItem[]): { pageIndex: number; items: CommentItem[] }[] {
  const out: { pageIndex: number; items: CommentItem[] }[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.pageIndex === it.pageIndex) last.items.push(it);
    else out.push({ pageIndex: it.pageIndex, items: [it] });
  }
  return out;
}

export const authorsOf = (items: readonly CommentItem[]): string[] =>
  [...new Set(items.flatMap((c) => [c.author, ...c.replies.map((r) => r.author)]))].sort();
