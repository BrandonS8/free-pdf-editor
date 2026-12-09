import type { Point, ShapeKind, ShapeObject } from '../../model/types';
import type { DragRect } from './constrain';
import { dashPattern, drawSettings } from './settings';

/** Builds ShapeObjects from the persisted tool settings. Points are absolute page coordinates. */

export interface ShapeStyle {
  stroke: string;
  fill: string | null;
  strokeWidth: number;
  opacity: number;
  dash: number[] | null;
  cornerRadius?: number;
}

/** Style for a new shape of `kind` from the current settings. */
export function currentShapeStyle(kind: ShapeKind): ShapeStyle {
  const s = drawSettings().shape;
  const open = kind === 'line' || kind === 'arrow' || kind === 'doubleArrow' || kind === 'polyline';
  return {
    stroke: s.stroke,
    fill: open ? null : s.fill,
    strokeWidth: s.strokeWidth,
    opacity: s.opacity,
    dash: dashPattern(s.dash, s.strokeWidth),
    ...(kind === 'roundRect' && s.cornerRadius > 0 ? { cornerRadius: s.cornerRadius } : {}),
  };
}

export function bboxOfPoints(points: readonly Point[]): DragRect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

interface Common {
  id: string;
  pageId: string;
  style: ShapeStyle;
  createdAt: number;
}

const base = (c: Common, kind: ShapeKind, box: DragRect): ShapeObject => ({
  id: c.id,
  pageId: c.pageId,
  type: 'shape',
  shape: kind,
  x: box.x,
  y: box.y,
  w: box.w,
  h: box.h,
  rotation: 0,
  opacity: c.style.opacity,
  createdAt: c.createdAt,
  stroke: c.style.stroke,
  fill: c.style.fill,
  strokeWidth: c.style.strokeWidth,
  dash: c.style.dash,
  ...(c.style.cornerRadius !== undefined ? { cornerRadius: c.style.cornerRadius } : {}),
});

/** rect / roundRect / ellipse / cloud: box only. */
export function makeBoxShape(c: Common, kind: 'rect' | 'roundRect' | 'ellipse' | 'cloud', rect: DragRect): ShapeObject {
  return base(c, kind, rect);
}

/** Where a new callout's leader tip goes: below the box, slightly left of centre. */
export function defaultCalloutTip(rect: DragRect): Point {
  return { x: rect.x + rect.w * 0.3, y: rect.y + rect.h + Math.max(24, rect.h * 0.5) };
}

/** Callout: the box is the body, `points[0]` is the leader tip. */
export function makeCalloutShape(c: Common, rect: DragRect, tip: Point = defaultCalloutTip(rect)): ShapeObject {
  return { ...base(c, 'callout', rect), points: [tip] };
}

/** line / arrow / doubleArrow: two points; the box is their bounding box. */
export function makeLineShape(c: Common, kind: 'line' | 'arrow' | 'doubleArrow', a: Point, b: Point): ShapeObject {
  return { ...base(c, kind, bboxOfPoints([a, b])), points: [a, b] };
}

/** polygon / polyline. */
export function makePointsShape(c: Common, kind: 'polygon' | 'polyline', points: readonly Point[]): ShapeObject {
  return { ...base(c, kind, bboxOfPoints(points)), points: points.map((p) => ({ x: p.x, y: p.y })) };
}

/** Default sizes (points) for a plain click without dragging. */
export const CLICK_SIZE = { w: 120, h: 80, line: 100 } as const;

export function clickRect(at: Point): DragRect {
  return { x: at.x - CLICK_SIZE.w / 2, y: at.y - CLICK_SIZE.h / 2, w: CLICK_SIZE.w, h: CLICK_SIZE.h };
}
