import { parseColor } from '../../core/color';
import type { EditorObject, InkPoint, Point, Quad } from '../../model/types';

/** Pure geometry for the select tool: boxes, hit-testing, resize, rotate, snapping. */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees clockwise around the box centre. */
  rotation: number;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot';
export const RESIZE_HANDLES: HandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Direction of each resize handle: -1 = left/top edge, 1 = right/bottom edge, 0 = free. */
export const HANDLE_DIRS: Record<Exclude<HandleId, 'rot'>, [number, number]> = {
  nw: [-1, -1],
  n: [0, -1],
  ne: [1, -1],
  e: [1, 0],
  se: [1, 1],
  s: [0, 1],
  sw: [-1, 1],
  w: [-1, 0],
};

export const isHandleId = (s: string | null | undefined): s is HandleId =>
  s === 'rot' || (!!s && s in HANDLE_DIRS);

const rad = (deg: number): number => (deg * Math.PI) / 180;

export const boxOf = (o: Pick<EditorObject, 'x' | 'y' | 'w' | 'h' | 'rotation'>): Box => ({
  x: o.x,
  y: o.y,
  w: o.w,
  h: o.h,
  rotation: o.rotation,
});

export const boxCenter = (b: Pick<Box, 'x' | 'y' | 'w' | 'h'>): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Rotate `p` around `c` by `deg` degrees clockwise on screen (y-down). */
export function rotatePoint(p: Point, c: Point, deg: number): Point {
  if (deg === 0) return { x: p.x, y: p.y };
  const cos = Math.cos(rad(deg));
  const sin = Math.sin(rad(deg));
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/** Corners of the (rotated) box in order tl, tr, br, bl. */
export function boxCorners(b: Box): [Point, Point, Point, Point] {
  const c = boxCenter(b);
  const raw: Point[] = [
    { x: b.x, y: b.y },
    { x: b.x + b.w, y: b.y },
    { x: b.x + b.w, y: b.y + b.h },
    { x: b.x, y: b.y + b.h },
  ];
  const r = raw.map((p) => rotatePoint(p, c, b.rotation));
  return [r[0]!, r[1]!, r[2]!, r[3]!];
}

/** Axis-aligned bounds of the rotated box. */
export function boxAabb(b: Box): Rect {
  const cs = boxCorners(b);
  return {
    x0: Math.min(...cs.map((p) => p.x)),
    y0: Math.min(...cs.map((p) => p.y)),
    x1: Math.max(...cs.map((p) => p.x)),
    y1: Math.max(...cs.map((p) => p.y)),
  };
}

export const objectAabb = (o: EditorObject): Rect => boxAabb(boxOf(o));

export function unionRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  return {
    x0: Math.min(...rects.map((r) => r.x0)),
    y0: Math.min(...rects.map((r) => r.y0)),
    x1: Math.max(...rects.map((r) => r.x1)),
    y1: Math.max(...rects.map((r) => r.y1)),
  };
}

export const rectToBox = (r: Rect): Box => ({ x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0, rotation: 0 });

export const rectsIntersect = (a: Rect, b: Rect): boolean =>
  a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;

export const normalizeRect = (a: Point, b: Point): Rect => ({
  x0: Math.min(a.x, b.x),
  y0: Math.min(a.y, b.y),
  x1: Math.max(a.x, b.x),
  y1: Math.max(a.y, b.y),
});

// ---- hit testing -----------------------------------------------------------------------

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distToPolyline(p: Point, pts: readonly Point[], closed: boolean): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(p.x - pts[0]!.x, p.y - pts[0]!.y);
  let d = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) d = Math.min(d, distToSegment(p, pts[i]!, pts[(i + 1) % pts.length]!));
  return d;
}

function pointInPolygon(p: Point, pts: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const hasFill = (fill: string | null): boolean => {
  if (!fill) return false;
  const c = parseColor(fill);
  return !!c && c.a > 0;
};

const quadRect = (q: Quad): Rect => ({
  x0: Math.min(...q.map((p) => p.x)),
  y0: Math.min(...q.map((p) => p.y)),
  x1: Math.max(...q.map((p) => p.x)),
  y1: Math.max(...q.map((p) => p.y)),
});

/** Express a page point in the object's unrotated frame (where its points/box live). */
export function toObjectSpace(o: Pick<EditorObject, 'x' | 'y' | 'w' | 'h' | 'rotation'>, p: Point): Point {
  return rotatePoint(p, boxCenter(o), -o.rotation);
}

/** Does the page point `pt` hit object `o`? `tol` is extra slop in points. */
export function hitTestObject(o: EditorObject, pt: Point, tol: number): boolean {
  const q = toObjectSpace(o, pt);
  const inBox = (pad: number): boolean =>
    q.x >= o.x - pad && q.x <= o.x + o.w + pad && q.y >= o.y - pad && q.y <= o.y + o.h + pad;

  switch (o.type) {
    case 'ink': {
      const r = o.width / 2 + tol;
      return o.points.some((s) => distToPolyline(q, s, false) <= r);
    }
    case 'signature':
      if (o.ink?.length) {
        const r = 1.25 + tol;
        return o.ink.some((s: InkPoint[]) => distToPolyline(q, s, false) <= r);
      }
      return inBox(tol);
    case 'markup':
      return o.quads.some((qd) => {
        const r = quadRect(qd);
        return q.x >= r.x0 - tol && q.x <= r.x1 + tol && q.y >= r.y0 - tol && q.y <= r.y1 + tol;
      });
    case 'shape': {
      const r = Math.max(o.strokeWidth, 0) / 2 + tol;
      const filled = hasFill(o.fill);
      const pts = o.points ?? [];
      switch (o.shape) {
        case 'line':
        case 'arrow':
        case 'doubleArrow': {
          const ends =
            pts.length >= 2
              ? [pts[0]!, pts[pts.length - 1]!]
              : [
                  { x: o.x, y: o.y },
                  { x: o.x + o.w, y: o.y + o.h },
                ];
          return distToPolyline(q, ends, false) <= Math.max(r, 4 + tol);
        }
        case 'polyline':
          return distToPolyline(q, pts, false) <= r;
        case 'polygon':
          return (filled && pointInPolygon(q, pts)) || distToPolyline(q, pts, true) <= r;
        case 'ellipse': {
          const rx = o.w / 2;
          const ry = o.h / 2;
          const cx = o.x + rx;
          const cy = o.y + ry;
          const norm = (ax: number, ay: number): number =>
            ax <= 0 || ay <= 0 ? Infinity : Math.hypot((q.x - cx) / ax, (q.y - cy) / ay);
          if (filled) return norm(rx + r, ry + r) <= 1;
          const outer = norm(rx + r, ry + r) <= 1;
          const inner = norm(Math.max(rx - r, 0.001), Math.max(ry - r, 0.001)) < 1;
          return outer && !inner;
        }
        default: {
          // rect, roundRect, cloud, callout (including its leader)
          if (o.shape === 'callout' && pts[0]) {
            const c = boxCenter(o);
            if (distToSegment(q, c, pts[0]) <= r) return true;
          }
          if (filled) return inBox(r);
          return inBox(r) && !(q.x > o.x + r && q.x < o.x + o.w - r && q.y > o.y + r && q.y < o.y + o.h - r);
        }
      }
    }
    default:
      return inBox(tol);
  }
}

/** Topmost object under `pt`. `ordered` must be back-to-front. */
export function hitTestTop(ordered: readonly EditorObject[], pt: Point, tol: number): EditorObject | null {
  for (let i = ordered.length - 1; i >= 0; i--) {
    if (hitTestObject(ordered[i]!, pt, tol)) return ordered[i]!;
  }
  return null;
}

// ---- handle placement -------------------------------------------------------------------

/** Page-space position of a handle. The rotation handle sits `rotOffset` points above the top edge. */
export function handlePosition(b: Box, handle: HandleId, rotOffset: number): Point {
  const c = boxCenter(b);
  let local: Point;
  if (handle === 'rot') local = { x: c.x, y: b.y - rotOffset };
  else {
    const [sx, sy] = HANDLE_DIRS[handle];
    local = { x: c.x + (sx * b.w) / 2, y: c.y + (sy * b.h) / 2 };
  }
  return rotatePoint(local, c, b.rotation);
}

// ---- resize / rotate ----------------------------------------------------------------------

export interface ResizeOptions {
  keepAspect?: boolean;
  /** Minimum width/height in points. */
  minSize?: number;
}

/**
 * New box when dragging `handle` of `start` to page point `pt`. Works for rotated boxes: the
 * opposite edge/corner stays fixed in page space.
 */
export function resizeBox(start: Box, handle: Exclude<HandleId, 'rot'>, pt: Point, opts: ResizeOptions = {}): Box {
  const { keepAspect = false, minSize = 1 } = opts;
  const [sx, sy] = HANDLE_DIRS[handle];
  const c0 = boxCenter(start);
  const l = rotatePoint(pt, c0, -start.rotation);
  const lx = l.x - c0.x;
  const ly = l.y - c0.y;
  const hw = start.w / 2;
  const hh = start.h / 2;
  let x0 = -hw;
  let x1 = hw;
  let y0 = -hh;
  let y1 = hh;
  if (sx === 1) x1 = Math.max(lx, x0 + minSize);
  else if (sx === -1) x0 = Math.min(lx, x1 - minSize);
  if (sy === 1) y1 = Math.max(ly, y0 + minSize);
  else if (sy === -1) y0 = Math.min(ly, y1 - minSize);

  if (keepAspect && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    let nw = x1 - x0;
    let nh = y1 - y0;
    if (sx !== 0 && sy !== 0) {
      const s = Math.max(nw / start.w, nh / start.h, minSize / Math.min(start.w, start.h));
      nw = start.w * s;
      nh = start.h * s;
      if (sx === 1) x1 = x0 + nw;
      else x0 = x1 - nw;
      if (sy === 1) y1 = y0 + nh;
      else y0 = y1 - nh;
    } else if (sx !== 0) {
      nh = nw / ratio;
      y0 = -nh / 2;
      y1 = nh / 2;
    } else {
      nw = nh * ratio;
      x0 = -nw / 2;
      x1 = nw / 2;
    }
  }
  const w = x1 - x0;
  const h = y1 - y0;
  const centre = rotatePoint({ x: c0.x + (x0 + x1) / 2, y: c0.y + (y0 + y1) / 2 }, c0, start.rotation);
  return { x: centre.x - w / 2, y: centre.y - h / 2, w, h, rotation: start.rotation };
}

/** Angle in degrees such that a point straight above the centre is 0 and clockwise is positive. */
export function angleFromCenter(c: Point, p: Point): number {
  return (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + 90;
}

export const normalizeAngle = (deg: number): number => ((deg % 360) + 360) % 360;

/** Rotation after dragging the rotate handle from `startPt` to `pt`. */
export function rotateFromPointer(
  start: Box,
  startPt: Point,
  pt: Point,
  snapStep: number | null,
): number {
  const c = boxCenter(start);
  let r = start.rotation + (angleFromCenter(c, pt) - angleFromCenter(c, startPt));
  if (snapStep) r = Math.round(r / snapStep) * snapStep;
  r = normalizeAngle(r);
  return Math.abs(r - 360) < 1e-9 ? 0 : r;
}

// ---- applying a new box to an object ---------------------------------------------------

const mapInk = (s: InkPoint[][], fn: (p: Point) => Point): InkPoint[][] =>
  s.map((stroke) => stroke.map((p) => ({ ...p, ...fn(p) })));

/** Apply `fn` to every stored point of the object (ink strokes, shape points, quads). */
export function mapObjectPoints<T extends EditorObject>(o: T, fn: (p: Point) => Point): T {
  switch (o.type) {
    case 'ink':
      return { ...o, points: mapInk(o.points, fn) };
    case 'signature':
      return o.ink ? { ...o, ink: mapInk(o.ink, fn) } : o;
    case 'shape':
      return o.points ? { ...o, points: o.points.map((p) => fn(p)) } : o;
    case 'markup':
      return { ...o, quads: o.quads.map((q) => q.map((p) => fn(p)) as Quad) };
    default:
      return o;
  }
}

/**
 * Give `o` a new box. Stored points (ink, shape, quads) are scaled with it: they live in the
 * object's unrotated frame, so scaling is relative to the old/new box centres.
 */
export function applyBox<T extends EditorObject>(o: T, nb: Box): T {
  const oc = boxCenter(o);
  const nc = boxCenter(nb);
  const kx = o.w > 1e-6 ? nb.w / o.w : 1;
  const ky = o.h > 1e-6 ? nb.h / o.h : 1;
  const moved = mapObjectPoints(o, (p) => ({ x: nc.x + (p.x - oc.x) * kx, y: nc.y + (p.y - oc.y) * ky }));
  return { ...moved, x: nb.x, y: nb.y, w: nb.w, h: nb.h, rotation: nb.rotation };
}

export const translateObject = <T extends EditorObject>(o: T, dx: number, dy: number): T =>
  applyBox(o, { x: o.x + dx, y: o.y + dy, w: o.w, h: o.h, rotation: o.rotation });

/** Scale `o` (box position and size) from a group's start rect to its resized rect. */
export function scaleToGroup<T extends EditorObject>(o: T, from: Rect, to: Rect): T {
  const fw = from.x1 - from.x0;
  const fh = from.y1 - from.y0;
  const kx = fw > 1e-6 ? (to.x1 - to.x0) / fw : 1;
  const ky = fh > 1e-6 ? (to.y1 - to.y0) / fh : 1;
  return applyBox(o, {
    x: to.x0 + (o.x - from.x0) * kx,
    y: to.y0 + (o.y - from.y0) * ky,
    w: o.w * kx,
    h: o.h * ky,
    rotation: o.rotation,
  });
}

// ---- snapping -----------------------------------------------------------------------------

export interface Guide {
  axis: 'x' | 'y';
  /** Position along `axis`'s own coordinate (x for axis 'x'). */
  pos: number;
  /** Extent along the other axis. */
  from: number;
  to: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Guide[];
}

const lines = (lo: number, hi: number): number[] => [lo, (lo + hi) / 2, hi];

/**
 * Snap a moving rect to page edges/centres and to other objects' edges/centres.
 * Returns the correction to add to the movement plus guides to draw.
 */
export function snapRect(
  moving: Rect,
  targets: readonly Rect[],
  page: { width: number; height: number },
  threshold: number,
): SnapResult {
  const pageRect: Rect = { x0: 0, y0: 0, x1: page.width, y1: page.height };
  const all = [pageRect, ...targets];
  const best = (axis: 'x' | 'y'): number => {
    const mine = axis === 'x' ? lines(moving.x0, moving.x1) : lines(moving.y0, moving.y1);
    let bestD = 0;
    let bestAbs = threshold + 1e-9;
    for (const t of all) {
      const theirs = axis === 'x' ? lines(t.x0, t.x1) : lines(t.y0, t.y1);
      for (const m of mine) {
        for (const l of theirs) {
          const d = l - m;
          if (Math.abs(d) < bestAbs) {
            bestAbs = Math.abs(d);
            bestD = d;
          }
        }
      }
    }
    return bestAbs <= threshold ? bestD : 0;
  };
  const dx = best('x');
  const dy = best('y');
  const m: Rect = { x0: moving.x0 + dx, y0: moving.y0 + dy, x1: moving.x1 + dx, y1: moving.y1 + dy };
  const guides: Guide[] = [];
  const eps = 0.01;
  for (const t of all) {
    for (const mx of lines(m.x0, m.x1)) {
      for (const tx of lines(t.x0, t.x1)) {
        if (Math.abs(mx - tx) < eps) guides.push({ axis: 'x', pos: tx, from: Math.min(m.y0, t.y0), to: Math.max(m.y1, t.y1) });
      }
    }
    for (const my of lines(m.y0, m.y1)) {
      for (const ty of lines(t.y0, t.y1)) {
        if (Math.abs(my - ty) < eps) guides.push({ axis: 'y', pos: ty, from: Math.min(m.x0, t.x0), to: Math.max(m.x1, t.x1) });
      }
    }
  }
  // Merge duplicates on the same line.
  const merged: Guide[] = [];
  for (const g of guides) {
    const same = merged.find((x) => x.axis === g.axis && Math.abs(x.pos - g.pos) < eps);
    if (same) {
      same.from = Math.min(same.from, g.from);
      same.to = Math.max(same.to, g.to);
    } else merged.push({ ...g });
  }
  return { dx, dy, guides: merged };
}
