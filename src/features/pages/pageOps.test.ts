import { describe, expect, it } from 'vitest';
import type { DocState, EditorObject, PageRef } from '../../model/types';
import { emptyDoc } from '../../model/types';
import { applyClick, dropIndexFromPoint, pruneSelection } from './selection';
import { blankPage, deletePages, duplicatePages, extractDoc, imagePage, insertPages, moveIds, movePages, remapLinks, rotatePages, setCrop } from './pageOps';

const page = (id: string, extra: Partial<PageRef> = {}): PageRef => ({
  id,
  source: 's',
  sourceIndex: 0,
  width: 600,
  height: 800,
  rotation: 0,
  ...extra,
});
const obj = (id: string, pageId: string, extra: Record<string, unknown> = {}): EditorObject =>
  ({ id, pageId, type: 'whiteout', x: 0, y: 0, w: 1, h: 1, rotation: 0, opacity: 1, createdAt: 1, color: '#fff', ...extra }) as EditorObject;
const docOf = (ids: string[], objects: EditorObject[] = []): DocState => ({
  ...emptyDoc(),
  pages: ids.map((id) => page(id)),
  objects: Object.fromEntries(objects.map((o) => [o.id, o])),
});
const order = (d: DocState) => d.pages.map((p) => p.id);

describe('moveIds / movePages', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id).join('');
  it('moves one item forward and back (gap indexes)', () => {
    expect(ids(moveIds(items, ['a'], 3))).toBe('bcade');
    expect(ids(moveIds(items, ['d'], 1))).toBe('adbce');
    expect(ids(moveIds(items, ['a'], 5))).toBe('bcdea');
  });
  it('moves several items keeping their relative order', () => {
    expect(ids(moveIds(items, ['b', 'd'], 5))).toBe('acebd');
    expect(ids(moveIds(items, ['e', 'a'], 3))).toBe('bcaed');
  });
  it('returns the same array for a no-op move', () => {
    expect(moveIds(items, ['b'], 1)).toBe(items);
    expect(moveIds(items, ['b'], 2)).toBe(items);
    expect(moveIds(items, [], 2)).toBe(items);
  });
  it('remaps internal links when pages move', () => {
    const link = obj('l', 'a', { type: 'link', page: 2 }); // points at "c"
    const d = movePages(docOf(['a', 'b', 'c'], [link]), ['c'], 0);
    expect(order(d)).toEqual(['c', 'a', 'b']);
    expect((d.objects['l'] as { page: number }).page).toBe(0);
  });
});

describe('rotate / delete / duplicate / insert', () => {
  it('rotates selected pages and normalizes', () => {
    const d = rotatePages(docOf(['a', 'b']), ['a'], -90);
    expect(d.pages[0]!.rotation).toBe(270);
    expect(d.pages[1]!.rotation).toBe(0);
    expect(rotatePages(d, ['a'], 90).pages[0]!.rotation).toBe(0);
  });
  it('deleting a page removes its objects and keeps at least one page', () => {
    const d0 = docOf(['a', 'b'], [obj('o1', 'a'), obj('o2', 'b')]);
    const d = deletePages(d0, ['a']);
    expect(order(d)).toEqual(['b']);
    expect(Object.keys(d.objects)).toEqual(['o2']);
    expect(deletePages(d0, ['a', 'b'])).toBe(d0);
  });
  it('drops dangling internal links on delete (keeps URL links)', () => {
    const d0 = docOf(['a', 'b'], [obj('l1', 'a', { type: 'link', page: 1 }), obj('l2', 'a', { type: 'link', page: 1, url: 'https://x.y' })]);
    const d = deletePages(d0, ['b']);
    expect(d.objects['l1']).toBeUndefined();
    expect(d.objects['l2']).toMatchObject({ url: 'https://x.y' });
    expect('page' in d.objects['l2']!).toBe(false);
  });
  it('duplicates pages after the original with copied objects', () => {
    const { doc, newIds } = duplicatePages(docOf(['a', 'b'], [obj('o1', 'a')]), ['a']);
    expect(doc.pages).toHaveLength(3);
    expect(doc.pages[1]!.id).toBe(newIds[0]);
    const copies = Object.values(doc.objects).filter((o) => o.pageId === newIds[0]);
    expect(copies).toHaveLength(1);
    expect(copies[0]!.id).not.toBe('o1');
  });
  it('inserts pages at a position, with objects and sources', () => {
    const blank = blankPage(300, 400);
    const d = insertPages(docOf(['a', 'b']), [blank], 1, { objects: [obj('x', blank.id)] });
    expect(d.pages.map((p) => p.id)).toEqual(['a', blank.id, 'b']);
    expect(d.objects['x']).toBeDefined();
  });
  it('image pages are a blank page plus an image covering it', () => {
    const img = { dataUrl: 'data:image/png;base64,AA', mime: 'image/png', naturalW: 400, naturalH: 200 };
    const fit = imagePage(img, 'letter');
    expect(fit.page.source).toBeNull();
    expect(fit.page).toMatchObject({ width: 792, height: 612 }); // landscape image -> landscape Letter
    expect(fit.object.pageId).toBe(fit.page.id);
    expect(fit.object.w).toBeCloseTo(792);
    const own = imagePage(img, 'image');
    expect(own.object).toMatchObject({ x: 0, y: 0 });
    expect(own.page.width).toBeCloseTo(300);
  });
  it('extractDoc keeps only chosen pages and their objects', () => {
    const d = extractDoc(docOf(['a', 'b', 'c'], [obj('o1', 'a'), obj('o2', 'c')]), ['c', 'a']);
    expect(order(d)).toEqual(['a', 'c']);
    expect(Object.keys(d.objects).sort()).toEqual(['o1', 'o2']);
  });
  it('sets and clears crop', () => {
    const d = setCrop(docOf(['a', 'b']), ['a'], { x: 1, y: 2, w: 3, h: 4 });
    expect(d.pages[0]!.crop).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    expect(setCrop(d, ['a'], null).pages[0]!.crop).toBeUndefined();
  });
  it('remapLinks is a no-op when nothing moved', () => {
    const objects = { l: obj('l', 'a', { type: 'link', page: 0 }) };
    const pages = [page('a')];
    expect(remapLinks(objects, pages, pages)).toBe(objects);
  });
});

describe('selection', () => {
  const ord = ['a', 'b', 'c', 'd', 'e'];
  it('plain click selects one', () => {
    expect(applyClick({ selected: ['a', 'b'], anchor: 'a' }, ord, 'c', {})).toEqual({ selected: ['c'], anchor: 'c' });
  });
  it('ctrl toggles', () => {
    const s1 = applyClick({ selected: ['a'], anchor: 'a' }, ord, 'c', { ctrl: true });
    expect(s1.selected).toEqual(['a', 'c']);
    expect(applyClick(s1, ord, 'a', { ctrl: true }).selected).toEqual(['c']);
  });
  it('shift selects a range from the anchor in both directions', () => {
    expect(applyClick({ selected: ['b'], anchor: 'b' }, ord, 'd', { shift: true }).selected).toEqual(['b', 'c', 'd']);
    expect(applyClick({ selected: ['d'], anchor: 'd' }, ord, 'b', { shift: true }).selected).toEqual(['b', 'c', 'd']);
  });
  it('prunes removed ids', () => {
    expect(pruneSelection({ selected: ['a', 'z'], anchor: 'z' }, ord)).toEqual({ selected: ['a'], anchor: null });
  });
  it('computes the drop gap from the pointer', () => {
    const rects = [0, 1, 2].map((i) => ({ left: i * 100, top: 0, width: 100, height: 100 }));
    expect(dropIndexFromPoint(rects, 10, 50, 'x')).toBe(0);
    expect(dropIndexFromPoint(rects, 60, 50, 'x')).toBe(1);
    expect(dropIndexFromPoint(rects, 290, 50, 'x')).toBe(3);
    expect(dropIndexFromPoint(rects, 500, 500, 'x')).toBe(3);
    const rows = [0, 1].map((i) => ({ left: 0, top: i * 100, width: 100, height: 100 }));
    expect(dropIndexFromPoint(rows, 50, 130, 'y')).toBe(1);
    expect(dropIndexFromPoint(rows, 50, 170, 'y')).toBe(2);
  });
});
