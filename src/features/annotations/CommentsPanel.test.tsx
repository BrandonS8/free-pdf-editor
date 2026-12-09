import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../model/store';
import { emptyDoc } from '../../model/types';
import type { MarkupObject, NoteObject } from '../../model/types';
import { CommentsPanel } from './CommentsPanel';

const base = { x: 0, y: 0, w: 20, h: 20, rotation: 0, opacity: 1, createdAt: 1 };
const note = (id: string, pageId: string, extra: Partial<NoteObject> = {}): NoteObject => ({
  ...base,
  id,
  pageId,
  type: 'note',
  text: `text ${id}`,
  color: '#ffd933',
  author: 'Ann',
  replies: [],
  ...extra,
});

beforeEach(() => {
  const doc = emptyDoc();
  doc.pages = [
    { id: 'p1', source: null, sourceIndex: 0, width: 200, height: 300, rotation: 0 },
    { id: 'p2', source: null, sourceIndex: 0, width: 200, height: 300, rotation: 0 },
  ];
  const m: MarkupObject = { ...base, id: 'm1', pageId: 'p2', type: 'markup', markup: 'highlight', quads: [], color: '#ff0', text: 'quoted', comment: 'a comment', author: 'Bob' };
  for (const o of [note('n1', 'p1'), note('n2', 'p1', { resolved: true }), m]) doc.objects[o.id] = o;
  useEditorStore.getState().loadDoc(doc);
});

afterEach(cleanup);

describe('CommentsPanel', () => {
  it('lists notes and markup grouped by page and jumps on click', () => {
    const onSelectPage = vi.fn();
    render(<CommentsPanel onSelectPage={onSelectPage} />);
    expect(screen.getByRole('region', { name: 'Page 1' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Page 2' })).toBeTruthy();
    expect(screen.getAllByTestId('comment-card')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /text n1/ }));
    expect(onSelectPage).toHaveBeenCalledWith(0);
    expect(useEditorStore.getState().ui.selection).toEqual(['n1']);
  });

  it('filters by status and adds an inline reply to the thread', () => {
    render(<CommentsPanel onSelectPage={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'resolved' } });
    expect(screen.getAllByTestId('comment-card')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'all' } });

    const card = screen.getAllByTestId('comment-card')[0]!;
    fireEvent.change(within(card).getByLabelText('Reply'), { target: { value: 'looks good' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Reply' }));
    const n1 = useEditorStore.getState().doc.objects['n1'] as NoteObject;
    expect(n1.replies.map((r) => r.text)).toEqual(['looks good']);
  });

  it('toggles resolved from the card', () => {
    render(<CommentsPanel onSelectPage={() => undefined} />);
    const card = screen.getAllByTestId('comment-card')[0]!;
    fireEvent.click(within(card).getByRole('button', { name: 'Resolved' }));
    expect((useEditorStore.getState().doc.objects['n1'] as NoteObject).resolved).toBe(true);
  });
});
