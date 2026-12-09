import { describe, expect, it } from 'vitest';
import { compareZ, objectZ, pageObjects, reorderObjects } from './order';
import { emptyDoc } from './types';
import type { DocState, EditorObject } from './types';

const o = (id: string, pageId: string, createdAt: number, z?: number): EditorObject => ({
  id,
  pageId,
  type: 'whiteout',
  color: '#fff',
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  rotation: 0,
  opacity: 1,
  createdAt,
  ...(z === undefined ? {} : { z }),
});

const docOf = (...objs: EditorObject[]): DocState => ({
  ...emptyDoc(),
  objects: Object.fromEntries(objs.map((x) => [x.id, x])),
});
const order = (d: DocState['objects'], page = 'p') =>
  Object.values(d)
    .filter((x) => x.pageId === page)
    .sort(compareZ)
    .map((x) => x.id)
    .join('');

describe('z-order', () => {
  it('defaults to creation time and honours explicit z', () => {
    expect(objectZ(o('a', 'p', 5))).toBe(5);
    expect(objectZ(o('a', 'p', 5, 1))).toBe(1);
    expect(pageObjects(docOf(o('b', 'p', 2), o('a', 'p', 1), o('x', 'q', 0)), 'p').map((x) => x.id)).toEqual(['a', 'b']);
  });

  const base = () => docOf(o('a', 'p', 1), o('b', 'p', 2), o('c', 'p', 3), o('d', 'p', 4)).objects;

  it('brings to front / sends to back (keeping relative order)', () => {
    expect(order(reorderObjects(base(), ['a', 'b'], 'front'))).toBe('cdab');
    expect(order(reorderObjects(base(), ['c', 'd'], 'back'))).toBe('cdab');
  });
  it('moves forward/backward one step as a group', () => {
    expect(order(reorderObjects(base(), ['b'], 'forward'))).toBe('acbd');
    expect(order(reorderObjects(base(), ['b', 'c'], 'forward'))).toBe('adbc');
    expect(order(reorderObjects(base(), ['c'], 'backward'))).toBe('acbd');
    expect(order(reorderObjects(base(), ['b', 'c'], 'backward'))).toBe('bcad');
  });
  it('is a no-op at the ends and for unknown ids', () => {
    const b = base();
    expect(reorderObjects(b, ['d'], 'front')).toBe(b);
    expect(reorderObjects(b, ['a'], 'back')).toBe(b);
    expect(reorderObjects(b, ['zzz'], 'front')).toBe(b);
  });
  it('only touches pages of the selected objects', () => {
    const objs = docOf(o('a', 'p', 1), o('b', 'p', 2), o('x', 'q', 1)).objects;
    const out = reorderObjects(objs, ['a'], 'front');
    expect(order(out)).toBe('ba');
    expect(out['x']).toBe(objs['x']);
  });
  it('objects created later still land on top', () => {
    const out = reorderObjects(base(), ['d'], 'back');
    const later = { ...out, e: o('e', 'p', 5) };
    expect(order(later)).toBe('dabce');
  });
});
