import { describe, expect, it } from 'vitest';
import type { DocState, MarkupObject, NoteObject, PageRef } from '../../model/types';
import {
  DEFAULT_FILTER,
  addReplyPatch,
  authorsOf,
  cleanAuthor,
  collectComments,
  editReplyPatch,
  filterComments,
  groupByPage,
  newReply,
  orderedReplies,
  removeReplyPatch,
  setMainText,
} from './comments';

const page = (id: string): PageRef => ({ id, source: 's', sourceIndex: 0, width: 200, height: 300, rotation: 0 });
const base = { x: 0, y: 0, w: 20, h: 20, rotation: 0, opacity: 1 };
const note = (id: string, pageId: string, extra: Partial<NoteObject> = {}): NoteObject => ({
  ...base,
  id,
  pageId,
  type: 'note',
  text: 'a note',
  color: '#ffd933',
  author: 'Ann',
  replies: [],
  createdAt: 1,
  ...extra,
});
const markup = (id: string, pageId: string, extra: Partial<MarkupObject> = {}): MarkupObject => ({
  ...base,
  id,
  pageId,
  type: 'markup',
  markup: 'highlight',
  quads: [],
  color: '#ff0',
  createdAt: 1,
  ...extra,
});

describe('reply threading', () => {
  it('appends replies in order and edits / removes by id', () => {
    const n = note('n', 'p1');
    const r1 = newReply('Bob', ' first ', 10, 'r1');
    const r2 = newReply('Ann', 'second', 20, 'r2');
    const p1 = addReplyPatch(n, r1)!;
    const n1 = { ...n, ...p1 };
    const p2 = addReplyPatch(n1, r2)!;
    const n2 = { ...n1, ...p2 };
    expect(n2.replies.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(n2.replies[0]!.text).toBe('first');
    expect(editReplyPatch(n2, 'r1', 'edited')!.replies[0]!.text).toBe('edited');
    expect(removeReplyPatch(n2, 'r1')!.replies.map((r) => r.id)).toEqual(['r2']);
    expect(removeReplyPatch(n2, 'zzz')).toBeNull();
    expect(editReplyPatch(n2, 'zzz', 'x')).toBeNull();
  });

  it('ignores empty replies and tolerates markup without a replies array', () => {
    const m = markup('m', 'p1');
    expect(addReplyPatch(m, newReply('A', '   ', 1, 'x'))).toBeNull();
    expect(addReplyPatch(m, newReply('A', 'hi', 1, 'x'))!.replies).toHaveLength(1);
  });

  it('orders replies by time, stable for ties', () => {
    const n = note('n', 'p', {
      replies: [
        { id: 'b', author: 'A', text: '2', createdAt: 5 },
        { id: 'a', author: 'A', text: '1', createdAt: 1 },
        { id: 'c', author: 'A', text: '3', createdAt: 5 },
      ],
    });
    expect(orderedReplies(n).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('sets the main text on the right field', () => {
    expect(setMainText(note('n', 'p'), 'x')).toEqual({ text: 'x' });
    expect(setMainText(markup('m', 'p'), 'x')).toEqual({ comment: 'x' });
  });

  it('cleans author names', () => {
    expect(cleanAuthor('  A   B ')).toBe('A B');
    expect(cleanAuthor('')).toBe('User');
    expect(cleanAuthor(undefined)).toBe('User');
  });
});

describe('comments list', () => {
  const doc: Pick<DocState, 'pages' | 'objects'> = {
    pages: [page('p1'), page('p2')],
    objects: Object.fromEntries(
      [
        note('n2', 'p2', { text: 'second page note', author: 'Bob' }),
        note('n1', 'p1', { y: 50, text: 'lower', resolved: true }),
        note('n0', 'p1', { y: 10, text: 'upper', replies: [{ id: 'r', author: 'Cy', text: 'reply text', createdAt: 2 }] }),
        markup('m1', 'p1', { y: 30, text: 'quoted words', comment: 'nice', author: 'Bob', markup: 'underline' }),
        markup('bare', 'p1'),
        markup('orphan', 'gone', { text: 'x' }),
      ].map((o) => [o.id, o]),
    ),
  };

  it('collects notes and commented markup sorted by page then position', () => {
    const items = collectComments(doc);
    expect(items.map((i) => i.id)).toEqual(['n0', 'm1', 'n1', 'n2']);
    expect(items[1]).toMatchObject({ kind: 'markup', markup: 'underline', quote: 'quoted words', text: 'nice', pageIndex: 0 });
    expect(items[3]!.pageIndex).toBe(1);
  });

  it('filters by type, author, status and text (including replies)', () => {
    const items = collectComments(doc);
    expect(filterComments(items, { ...DEFAULT_FILTER, type: 'note' }).map((i) => i.id)).toEqual(['n0', 'n1', 'n2']);
    expect(filterComments(items, { ...DEFAULT_FILTER, type: 'underline' }).map((i) => i.id)).toEqual(['m1']);
    expect(filterComments(items, { ...DEFAULT_FILTER, author: 'Bob' }).map((i) => i.id)).toEqual(['m1', 'n2']);
    expect(filterComments(items, { ...DEFAULT_FILTER, resolved: 'resolved' }).map((i) => i.id)).toEqual(['n1']);
    expect(filterComments(items, { ...DEFAULT_FILTER, resolved: 'open' }).map((i) => i.id)).toEqual(['n0', 'm1', 'n2']);
    expect(filterComments(items, { ...DEFAULT_FILTER, query: 'REPLY text' }).map((i) => i.id)).toEqual(['n0']);
    expect(filterComments(items, { ...DEFAULT_FILTER, query: 'quoted' }).map((i) => i.id)).toEqual(['m1']);
  });

  it('groups by page and lists authors including repliers', () => {
    const items = collectComments(doc);
    expect(groupByPage(items).map((g) => [g.pageIndex, g.items.length])).toEqual([
      [0, 3],
      [1, 1],
    ]);
    expect(authorsOf(items)).toEqual(['Ann', 'Bob', 'Cy']);
  });
});
