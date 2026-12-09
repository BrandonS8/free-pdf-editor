import { describe, expect, it } from 'vitest';
import { dragRect, lineEnd, snapAngle, squareEnd } from './constrain';

describe('shift constraints', () => {
  it('squares a drag using the longer side and keeps direction', () => {
    expect(squareEnd({ x: 0, y: 0 }, { x: 30, y: 10 })).toEqual({ x: 30, y: 30 });
    expect(squareEnd({ x: 0, y: 0 }, { x: -10, y: 40 })).toEqual({ x: -40, y: 40 });
    expect(squareEnd({ x: 5, y: 5 }, { x: 5, y: 5 })).toEqual({ x: 5, y: 5 });
  });

  it('dragRect normalizes and squares (circle = square box)', () => {
    expect(dragRect({ x: 10, y: 10 }, { x: 0, y: 25 })).toEqual({ x: 0, y: 10, w: 10, h: 15 });
    expect(dragRect({ x: 10, y: 10 }, { x: 0, y: 25 }, { square: true })).toEqual({ x: -5, y: 10, w: 15, h: 15 });
  });

  it('alt draws from the centre', () => {
    expect(dragRect({ x: 50, y: 50 }, { x: 60, y: 70 }, { center: true })).toEqual({ x: 40, y: 30, w: 20, h: 40 });
    expect(dragRect({ x: 50, y: 50 }, { x: 60, y: 70 }, { center: true, square: true })).toEqual({
      x: 30,
      y: 30,
      w: 40,
      h: 40,
    });
  });

  it('snaps lines to 45 degree steps keeping length', () => {
    const a = { x: 0, y: 0 };
    const h = snapAngle(a, { x: 100, y: 10 });
    expect(h.x).toBeCloseTo(Math.hypot(100, 10));
    expect(h.y).toBe(0);
    const d = snapAngle(a, { x: 50, y: 60 });
    expect(d.x).toBeCloseTo(d.y);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(Math.hypot(50, 60));
    const v = snapAngle(a, { x: -5, y: -80 });
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeLessThan(0);
    expect(snapAngle(a, a)).toEqual(a);
  });

  it('lineEnd only snaps with shift', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 100, y: 10 };
    expect(lineEnd(a, b, false)).toBe(b);
    expect(lineEnd(a, b, true).y).toBe(0);
  });
});
