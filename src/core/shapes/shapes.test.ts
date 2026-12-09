import { describe, expect, it } from 'vitest';
import type { ShapeObject } from '../../model/types';
import { inkPaths } from './ink';
import { flipPathY, pathBounds, toSvgPath, translatePath } from './path';
import type { PathCmd } from './path';
import { cloudPath, ellipsePath, lineWithHeads, markupGeometry, rectPath, roundRectPath, shapeGeometry } from './shapes';

const shape = (over: Partial<ShapeObject>): ShapeObject => ({
  id: 's',
  pageId: 'p',
  type: 'shape',
  shape: 'rect',
  x: 10,
  y: 20,
  w: 100,
  h: 50,
  rotation: 0,
  opacity: 1,
  createdAt: 0,
  stroke: '#000',
  fill: null,
  strokeWidth: 2,
  dash: null,
  ...over,
});

describe('path helpers', () => {
  it('serialises to an SVG path', () => {
    expect(toSvgPath([['M', 0, 0], ['L', 1.23456, -0], ['C', 1, 2, 3, 4, 5, 6], ['Z']])).toBe('M0 0L1.235 0C1 2 3 4 5 6Z');
  });
  it('translates, flips and bounds', () => {
    const p = rectPath(0, 0, 10, 4);
    expect(pathBounds(translatePath(p, 5, 5))).toEqual({ x0: 5, y0: 5, x1: 15, y1: 9 });
    expect(pathBounds(flipPathY(p))).toEqual({ x0: 0, y0: -4, x1: 10, y1: 0 });
    expect(pathBounds([])).toBeNull();
  });
});

describe('primitive paths', () => {
  it('rect is closed with four corners', () => {
    const p = rectPath(-5, -2, 5, 2);
    expect(p.map((c) => c[0]).join('')).toBe('MLLLZ');
  });
  it('roundRect falls back to rect for tiny radii and clamps big ones', () => {
    expect(roundRectPath(0, 0, 10, 10, 0).length).toBe(5);
    const b = pathBounds(roundRectPath(0, 0, 10, 20, 100))!;
    expect(b.x1).toBeCloseTo(10);
    expect(b.y1).toBeCloseTo(20);
  });
  it('ellipse spans its radii', () => {
    expect(pathBounds(ellipsePath(0, 0, 30, 10))).toEqual({ x0: -30, y0: -10, x1: 30, y1: 10 });
  });
  it('cloud bumps stay outside the inset rectangle', () => {
    const b = pathBounds(cloudPath(-50, -20, 50, 20, 10))!;
    expect(b.x0).toBeLessThan(-50);
    expect(b.y0).toBeLessThan(-20);
    expect(b.x1).toBeGreaterThan(50);
  });
});

describe('lines and arrows', () => {
  it('shortens the shaft at arrowheads', () => {
    const r = lineWithHeads([0, 0], [100, 0], false, true, 2)!;
    expect(r.heads).toHaveLength(1);
    const end = r.line[1] as ['L', number, number];
    expect(end[1]).toBeLessThan(100);
    expect(end[1]).toBeGreaterThan(80);
  });
  it('double arrow has two heads; zero length is null', () => {
    expect(lineWithHeads([0, 0], [100, 0], true, true, 2)!.heads).toHaveLength(2);
    expect(lineWithHeads([5, 5], [5, 5], true, true, 2)).toBeNull();
  });
});

describe('shapeGeometry', () => {
  it('is object-local (centred on the box)', () => {
    const g = shapeGeometry(shape({ shape: 'rect' }))!;
    expect(pathBounds(g.fillStroke[0]!)).toEqual({ x0: -50, y0: -25, x1: 50, y1: 25 });
  });
  it('line uses points relative to the centre', () => {
    const g = shapeGeometry(shape({ shape: 'line', points: [{ x: 10, y: 20 }, { x: 110, y: 70 }] }))!;
    expect(g.strokeOnly).toHaveLength(1);
    const [m, l] = g.strokeOnly[0]! as [['M', number, number], ['L', number, number]];
    expect([m[1], m[2], l[1], l[2]]).toEqual([-50, -25, 50, 25]);
    expect(g.heads).toHaveLength(0);
  });
  it('arrow adds a head; callout adds a leader when the tip is outside', () => {
    expect(shapeGeometry(shape({ shape: 'arrow', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }))!.heads).toHaveLength(1);
    const c = shapeGeometry(shape({ shape: 'callout', points: [{ x: 200, y: 45 }] }))!;
    expect(c.strokeOnly).toHaveLength(1);
    expect(c.heads).toHaveLength(1);
    expect(shapeGeometry(shape({ shape: 'callout', points: [{ x: 60, y: 45 }] }))!.strokeOnly).toHaveLength(0);
  });
  it('polygon closes, polyline does not, both need 2+ points', () => {
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }];
    const poly = shapeGeometry(shape({ shape: 'polygon', points: pts }))!;
    const last = (p: PathCmd[]) => p[p.length - 1]!;
    expect(last(poly.fillStroke[0]!)[0]).toBe('Z');
    const line = shapeGeometry(shape({ shape: 'polyline', points: pts }))!;
    expect(last(line.strokeOnly[0]!)[0]).toBe('L');
    expect(shapeGeometry(shape({ shape: 'polygon', points: [pts[0]!] }))).toBeNull();
  });
});

describe('ink', () => {
  const stroke = Array.from({ length: 20 }, (_, i) => ({ x: i * 5, y: Math.sin(i) * 5, p: 0.5 }));
  it('produces a closed filled outline per stroke', () => {
    const paths = inkPaths([stroke, []], 3, 'pen', 50, 0);
    expect(paths).toHaveLength(1);
    expect(paths[0]![paths[0]!.length - 1]![0]).toBe('Z');
    const b = pathBounds(paths[0]!)!;
    expect(b.x0).toBeLessThan(-40); // shifted into local coordinates
  });
  it('is deterministic (screen and export share it)', () => {
    expect(inkPaths([stroke], 3, 'highlighter', 0, 0)).toEqual(inkPaths([stroke], 3, 'highlighter', 0, 0));
  });
});

describe('markup geometry', () => {
  const quad = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 10 },
    { x: 0, y: 10 },
  ] as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  it('highlight fills, underline/strike/squiggly stroke', () => {
    expect(markupGeometry('highlight', [quad], 0, 0).fills).toHaveLength(1);
    const u = markupGeometry('underline', [quad], 0, 0).strokes[0]!;
    expect(u.cmds[0]![2]).toBeLessThan(10); // just above the bottom edge (y-down)
    const s = markupGeometry('strike', [quad], 0, 0).strokes[0]!;
    expect(s.cmds[0]![2]).toBe(5);
    expect(markupGeometry('squiggly', [quad], 0, 0).strokes[0]!.cmds.length).toBeGreaterThan(5);
  });
});
