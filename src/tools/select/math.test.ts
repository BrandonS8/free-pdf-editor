import { describe, expect, it } from 'vitest';
import type { EditorObject, InkObject, ShapeObject, WhiteoutObject } from '../../model/types';
import {
  applyBox,
  angleFromCenter,
  boxAabb,
  boxCenter,
  boxCorners,
  handlePosition,
  hitTestObject,
  hitTestTop,
  resizeBox,
  rotateFromPointer,
  rotatePoint,
  scaleToGroup,
  snapRect,
  translateObject,
} from './math';
import type { Box } from './math';

const base = { pageId: 'p', opacity: 1, createdAt: 0, rotation: 0 };
const box = (id: string, x: number, y: number, w: number, h: number, rotation = 0): WhiteoutObject => ({
  ...base,
  id,
  type: 'whiteout',
  color: '#fff',
  x,
  y,
  w,
  h,
  rotation,
});
const near = (a: { x: number; y: number }, b: { x: number; y: number }, d = 1e-6) => {
  expect(a.x).toBeCloseTo(b.x, 5);
  expect(a.y).toBeCloseTo(b.y, 5);
  void d;
};

describe('rotation basics', () => {
  it('rotates clockwise on screen (y-down)', () => {
    near(rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90), { x: 0, y: 10 });
  });
  it('box corners and aabb of a rotated box', () => {
    const b: Box = { x: 0, y: 0, w: 100, h: 20, rotation: 90 };
    const bb = boxAabb(b);
    expect(bb.x1 - bb.x0).toBeCloseTo(20);
    expect(bb.y1 - bb.y0).toBeCloseTo(100);
    near(boxCenter(b), { x: 50, y: 10 });
    near(boxCorners(b)[0], { x: 60, y: -40 });
  });
  it('angleFromCenter is 0 straight up', () => {
    expect(angleFromCenter({ x: 0, y: 0 }, { x: 0, y: -10 })).toBeCloseTo(0);
    expect(angleFromCenter({ x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(90);
  });
});

describe('hit testing', () => {
  it('hits inside a rotated box and not outside it', () => {
    // 100x10 box rotated 90deg about its centre (50,5) becomes a vertical bar at x in [45,55].
    const o = box('a', 0, 0, 100, 10, 90);
    expect(hitTestObject(o, { x: 50, y: -30 }, 0)).toBe(true);
    expect(hitTestObject(o, { x: 10, y: 5 }, 0)).toBe(false);
  });
  it('tolerance extends the hit area', () => {
    const o = box('a', 0, 0, 10, 10);
    expect(hitTestObject(o, { x: 13, y: 5 }, 0)).toBe(false);
    expect(hitTestObject(o, { x: 13, y: 5 }, 4)).toBe(true);
  });
  it('topmost wins', () => {
    const a = box('a', 0, 0, 50, 50);
    const b = box('b', 10, 10, 50, 50);
    expect(hitTestTop([a, b], { x: 20, y: 20 }, 0)?.id).toBe('b');
    expect(hitTestTop([b, a], { x: 20, y: 20 }, 0)?.id).toBe('a');
    expect(hitTestTop([a, b], { x: 500, y: 20 }, 0)).toBeNull();
  });
  it('unfilled rect only hits near its border; filled hits inside', () => {
    const s: ShapeObject = {
      ...base,
      id: 's',
      type: 'shape',
      shape: 'rect',
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      stroke: '#000',
      fill: null,
      strokeWidth: 2,
      dash: null,
    };
    expect(hitTestObject(s, { x: 50, y: 50 }, 3)).toBe(false);
    expect(hitTestObject(s, { x: 1, y: 50 }, 3)).toBe(true);
    expect(hitTestObject({ ...s, fill: '#ff0000' }, { x: 50, y: 50 }, 3)).toBe(true);
  });
  it('ink hits along the stroke, not in the box corners', () => {
    const ink: InkObject = {
      ...base,
      id: 'i',
      type: 'ink',
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      color: '#000',
      width: 4,
      mode: 'pen',
      points: [[{ x: 0, y: 0, p: 1 }, { x: 100, y: 100, p: 1 }]],
    };
    expect(hitTestObject(ink, { x: 50, y: 51 }, 1)).toBe(true);
    expect(hitTestObject(ink, { x: 90, y: 10 }, 1)).toBe(false);
  });
  it('lines hit near the segment', () => {
    const l: ShapeObject = {
      ...base,
      id: 'l',
      type: 'shape',
      shape: 'line',
      x: 0,
      y: 0,
      w: 100,
      h: 0,
      points: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
      stroke: '#000',
      fill: null,
      strokeWidth: 1,
      dash: null,
    };
    expect(hitTestObject(l, { x: 50, y: 3 }, 2)).toBe(true);
    expect(hitTestObject(l, { x: 50, y: 30 }, 2)).toBe(false);
  });
});

describe('resizeBox', () => {
  it('drags the east edge of an unrotated box', () => {
    const b = resizeBox({ x: 10, y: 10, w: 100, h: 50, rotation: 0 }, 'e', { x: 160, y: 999 });
    expect(b).toMatchObject({ x: 10, y: 10, w: 150, h: 50 });
  });
  it('drags the nw corner, keeping se fixed', () => {
    const b = resizeBox({ x: 10, y: 10, w: 100, h: 50, rotation: 0 }, 'nw', { x: 0, y: 0 });
    expect(b).toMatchObject({ x: 0, y: 0, w: 110, h: 60 });
  });
  it('keeps the aspect ratio on corners with shift', () => {
    const b = resizeBox({ x: 0, y: 0, w: 100, h: 50, rotation: 0 }, 'se', { x: 200, y: 60 }, { keepAspect: true });
    expect(b.w / b.h).toBeCloseTo(2);
    expect(b.w).toBeCloseTo(200);
  });
  it('keeps the aspect ratio on edges, centred on the other axis', () => {
    const b = resizeBox({ x: 0, y: 0, w: 100, h: 50, rotation: 0 }, 'e', { x: 200, y: 25 }, { keepAspect: true });
    expect(b).toMatchObject({ x: 0, w: 200, h: 100 });
    expect(b.y).toBeCloseTo(-25);
  });
  it('enforces a minimum size and never flips', () => {
    const b = resizeBox({ x: 0, y: 0, w: 100, h: 50, rotation: 0 }, 'e', { x: -500, y: 0 }, { minSize: 4 });
    expect(b.w).toBe(4);
    expect(b.x).toBe(0);
  });
  it('rotated: the opposite corner stays fixed in page space', () => {
    const start: Box = { x: 100, y: 100, w: 80, h: 40, rotation: 30 };
    const fixed = handlePosition(start, 'nw', 0);
    const target = handlePosition(start, 'se', 0);
    const pt = { x: target.x + 15, y: target.y + 9 };
    const b = resizeBox(start, 'se', pt);
    near(handlePosition(b, 'nw', 0), fixed);
    near(handlePosition(b, 'se', 0), pt); // free corner follows the pointer
    expect(b.rotation).toBe(30);
  });
  it('rotated edge handle moves only along its axis', () => {
    const start: Box = { x: 0, y: 0, w: 100, h: 50, rotation: 90 };
    const e = handlePosition(start, 'e', 0);
    // The east edge points down on screen after a 90deg turn; drag it 20px further down.
    const b = resizeBox(start, 'e', { x: e.x + 7, y: e.y + 20 });
    expect(b.w).toBeCloseTo(120);
    expect(b.h).toBeCloseTo(50);
    near(handlePosition(b, 'w', 0), handlePosition(start, 'w', 0));
  });
});

describe('rotateFromPointer', () => {
  const start: Box = { x: 0, y: 0, w: 100, h: 100, rotation: 0 };
  it('follows the pointer around the centre', () => {
    // Grab the handle above the box, then swing it to the right of the centre: 90deg.
    expect(rotateFromPointer(start, { x: 50, y: -30 }, { x: 150, y: 50 }, null)).toBeCloseTo(90);
  });
  it('adds to the existing rotation and snaps', () => {
    const b = { ...start, rotation: 10 };
    expect(rotateFromPointer(b, { x: 50, y: -30 }, { x: 200, y: 52 }, 15)).toBe(105);
  });
  it('normalises into [0, 360)', () => {
    const r = rotateFromPointer(start, { x: 50, y: -30 }, { x: 0, y: 50 }, null);
    expect(r).toBeCloseTo(270);
  });
});

describe('applyBox / scaling content', () => {
  const ink: InkObject = {
    ...base,
    id: 'i',
    type: 'ink',
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    color: '#000',
    width: 2,
    mode: 'pen',
    points: [[{ x: 0, y: 0, p: 0.3 }, { x: 100, y: 50, p: 0.9 }]],
  };
  it('scales ink points with the box and keeps pressure', () => {
    const out = applyBox(ink, { x: 10, y: 10, w: 200, h: 100, rotation: 0 }) as InkObject;
    expect(out.points[0]![0]).toEqual({ x: 10, y: 10, p: 0.3 });
    expect(out.points[0]![1]).toEqual({ x: 210, y: 110, p: 0.9 });
  });
  it('translates points and box together', () => {
    const out = translateObject(ink, 5, -5) as InkObject;
    expect(out.x).toBe(5);
    expect(out.points[0]![1]).toEqual({ x: 105, y: 45, p: 0.9 });
  });
  it('degenerate (zero-height) objects do not produce NaN', () => {
    const line: ShapeObject = { ...ink, type: 'shape', shape: 'line', h: 0, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], stroke: '#000', fill: null, strokeWidth: 1, dash: null } as unknown as ShapeObject;
    const out = applyBox(line, { x: 0, y: 0, w: 200, h: 0, rotation: 0 }) as ShapeObject;
    expect(out.points![1]).toEqual({ x: 200, y: 0 });
  });
  it('scales objects with a group', () => {
    const a = box('a', 0, 0, 10, 10);
    const out = scaleToGroup(a, { x0: 0, y0: 0, x1: 100, y1: 100 }, { x0: 50, y0: 0, x1: 250, y1: 100 });
    expect(out).toMatchObject({ x: 50, y: 0, w: 20, h: 10 });
  });
});

describe('snapRect', () => {
  const page = { width: 600, height: 800 };
  it('snaps to page edges and centre', () => {
    const r = snapRect({ x0: 3, y0: 100, x1: 53, y1: 150 }, [], page, 6);
    expect(r.dx).toBe(-3);
    expect(r.dy).toBe(0);
    expect(r.guides.some((g) => g.axis === 'x' && g.pos === 0)).toBe(true);
    const c = snapRect({ x0: 275, y0: 10, x1: 325, y1: 20 }, [], page, 6);
    expect(c.dx).toBe(0); // already centred (centre = 300)
    expect(c.guides.some((g) => g.axis === 'x' && g.pos === 300)).toBe(true);
  });
  it('snaps to other objects edges and picks the nearest candidate', () => {
    const t = { x0: 200, y0: 300, x1: 260, y1: 340 };
    const r = snapRect({ x0: 100, y0: 301, x1: 197, y1: 330 }, [t], page, 6);
    expect(r.dx).toBe(3); // right edge 197 -> 200
    expect(r.dy).toBe(-1); // top 301 -> 300
  });
  it('does nothing beyond the threshold', () => {
    const r = snapRect({ x0: 100, y0: 100, x1: 150, y1: 150 }, [{ x0: 400, y0: 500, x1: 450, y1: 550 }], page, 6);
    expect(r).toEqual({ dx: 0, dy: 0, guides: [] });
  });
});

describe('boxOf helpers keep objects typed', () => {
  it('translate preserves type', () => {
    const o: EditorObject = box('a', 0, 0, 5, 5);
    expect(translateObject(o, 1, 1).type).toBe('whiteout');
  });
});
