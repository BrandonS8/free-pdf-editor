import type { Point, Quad, ShapeObject } from '../../model/types';
import type { PathCmd } from './path';

/** Bezier constant for a quarter circle. */
export const KAPPA = 0.5522847498;

export function rectPath(x0: number, y0: number, x1: number, y1: number): PathCmd[] {
  return [['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['Z']];
}

export function roundRectPath(x0: number, y0: number, x1: number, y1: number, r0: number): PathCmd[] {
  const r = Math.max(0, Math.min(r0, (x1 - x0) / 2, (y1 - y0) / 2));
  if (r < 0.01) return rectPath(x0, y0, x1, y1);
  const k = r * KAPPA;
  return [
    ['M', x0 + r, y0],
    ['L', x1 - r, y0],
    ['C', x1 - r + k, y0, x1, y0 + r - k, x1, y0 + r],
    ['L', x1, y1 - r],
    ['C', x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1],
    ['L', x0 + r, y1],
    ['C', x0 + r - k, y1, x0, y1 - r + k, x0, y1 - r],
    ['L', x0, y0 + r],
    ['C', x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0],
    ['Z'],
  ];
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): PathCmd[] {
  return [
    ['M', cx + rx, cy],
    ['C', cx + rx, cy + ry * KAPPA, cx + rx * KAPPA, cy + ry, cx, cy + ry],
    ['C', cx - rx * KAPPA, cy + ry, cx - rx, cy + ry * KAPPA, cx - rx, cy],
    ['C', cx - rx, cy - ry * KAPPA, cx - rx * KAPPA, cy - ry, cx, cy - ry],
    ['C', cx + rx * KAPPA, cy - ry, cx + rx, cy - ry * KAPPA, cx + rx, cy],
    ['Z'],
  ];
}

/** Scalloped outline around a rectangle (clockwise on screen, bumps outward). */
export function cloudPath(x0: number, y0: number, x1: number, y1: number, scallop: number): PathCmd[] {
  const corners: [number, number][] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const cmds: PathCmd[] = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % 4]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const n = Math.max(1, Math.round(len / scallop));
    const dx = (b[0] - a[0]) / len;
    const dy = (b[1] - a[1]) / len;
    const nx = dy;
    const ny = -dx;
    const seg = len / n;
    const k = seg * 0.66;
    for (let j = 0; j < n; j++) {
      const sx = a[0] + dx * seg * j;
      const sy = a[1] + dy * seg * j;
      const ex = a[0] + dx * seg * (j + 1);
      const ey = a[1] + dy * seg * (j + 1);
      if (cmds.length === 0) cmds.push(['M', sx, sy]);
      cmds.push(['C', sx + nx * k, sy + ny * k, ex + nx * k, ey + ny * k, ex, ey]);
    }
  }
  if (cmds.length) cmds.push(['Z']);
  return cmds;
}

export interface LineParts {
  /** The (possibly shortened) shaft. */
  line: PathCmd[];
  /** Closed triangles to fill with the stroke colour. */
  heads: PathCmd[][];
}

/** Line from a to b with optional filled arrowheads at either end. */
export function lineWithHeads(
  a: [number, number],
  b: [number, number],
  startHead: boolean,
  endHead: boolean,
  sw: number,
): LineParts | null {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-6) return null;
  const dx = (b[0] - a[0]) / len;
  const dy = (b[1] - a[1]) / len;
  const head = Math.min(Math.max(8, sw * 4.5), len / (startHead && endHead ? 2.2 : 1.2));
  const s: [number, number] = startHead ? [a[0] + dx * head * 0.8, a[1] + dy * head * 0.8] : a;
  const e: [number, number] = endHead ? [b[0] - dx * head * 0.8, b[1] - dy * head * 0.8] : b;
  const heads: PathCmd[][] = [];
  const tri = (tip: [number, number], ux: number, uy: number): PathCmd[] => {
    const bx = tip[0] - ux * head;
    const by = tip[1] - uy * head;
    const hw = head * 0.38;
    const nx = -uy;
    const ny = ux;
    return [
      ['M', tip[0], tip[1]],
      ['L', bx + nx * hw, by + ny * hw],
      ['L', bx - nx * hw, by - ny * hw],
      ['Z'],
    ];
  };
  if (endHead) heads.push(tri(b, dx, dy));
  if (startHead) heads.push(tri(a, -dx, -dy));
  return { line: [['M', s[0], s[1]], ['L', e[0], e[1]]], heads };
}

/** Endpoints of a line-like shape (explicit points, else the box diagonal). */
export function shapeEndpoints(o: Pick<ShapeObject, 'points' | 'x' | 'y' | 'w' | 'h'>): [Point, Point] {
  const p = o.points;
  if (p && p.length >= 2) return [p[0]!, p[p.length - 1]!];
  return [
    { x: o.x, y: o.y },
    { x: o.x + o.w, y: o.y + o.h },
  ];
}

export function isOpenShape(kind: ShapeObject['shape']): boolean {
  return kind === 'line' || kind === 'arrow' || kind === 'doubleArrow' || kind === 'polyline';
}

export interface ShapeGeometry {
  /** Painted with the object's fill AND stroke. */
  fillStroke: PathCmd[][];
  /** Stroke only. */
  strokeOnly: PathCmd[][];
  /** Closed triangles filled with the stroke colour. */
  heads: PathCmd[][];
}

type ShapeGeomInput = Pick<
  ShapeObject,
  'shape' | 'x' | 'y' | 'w' | 'h' | 'points' | 'strokeWidth' | 'cornerRadius'
>;

/** Geometry for a ShapeObject in object-local coordinates (origin = box centre, y down). */
export function shapeGeometry(o: ShapeGeomInput): ShapeGeometry | null {
  const hw = o.w / 2;
  const hh = o.h / 2;
  const cx = o.x + hw;
  const cy = o.y + hh;
  const local = (p: Point): [number, number] => [p.x - cx, p.y - cy];
  const sw = o.strokeWidth;
  const g: ShapeGeometry = { fillStroke: [], strokeOnly: [], heads: [] };
  switch (o.shape) {
    case 'rect':
      g.fillStroke.push(rectPath(-hw, -hh, hw, hh));
      break;
    case 'roundRect':
      g.fillStroke.push(roundRectPath(-hw, -hh, hw, hh, o.cornerRadius ?? Math.min(o.w, o.h) * 0.15));
      break;
    case 'ellipse':
      g.fillStroke.push(ellipsePath(0, 0, hw, hh));
      break;
    case 'line':
    case 'arrow':
    case 'doubleArrow': {
      const [a, b] = shapeEndpoints(o);
      const parts = lineWithHeads(local(a), local(b), o.shape === 'doubleArrow', o.shape !== 'line', sw);
      if (!parts) return null;
      g.strokeOnly.push(parts.line);
      g.heads.push(...parts.heads);
      break;
    }
    case 'polygon':
    case 'polyline': {
      const pts = o.points ?? [];
      if (pts.length < 2) return null;
      const cmds: PathCmd[] = pts.map((p, i): PathCmd => {
        const [x, y] = local(p);
        return [i === 0 ? 'M' : 'L', x, y];
      });
      if (o.shape === 'polygon') {
        cmds.push(['Z']);
        g.fillStroke.push(cmds);
      } else g.strokeOnly.push(cmds);
      break;
    }
    case 'cloud': {
      const s = Math.max(10, sw * 3, Math.min(o.w, o.h) / 5);
      const inset = s * 0.4;
      const cmds = cloudPath(-hw + inset, -hh + inset, hw - inset, hh - inset, s);
      if (!cmds.length) return null;
      g.fillStroke.push(cmds);
      break;
    }
    case 'callout': {
      g.fillStroke.push(rectPath(-hw, -hh, hw, hh));
      const tipPt = o.points?.[0];
      if (tipPt) {
        const [tx, ty] = local(tipPt);
        const t = Math.min(hw / Math.max(Math.abs(tx), 1e-6), hh / Math.max(Math.abs(ty), 1e-6));
        if (t < 1) {
          const parts = lineWithHeads([tx * t, ty * t], [tx, ty], false, true, sw);
          if (parts) {
            g.strokeOnly.push(parts.line);
            g.heads.push(...parts.heads);
          }
        }
      }
      break;
    }
  }
  return g;
}

// ---- markup -------------------------------------------------------------------------

/** Normalise a quad (any vertex order) to top-left, top-right, bottom-right, bottom-left (y-down). */
export function quadCorners(q: Quad): { tl: Point; tr: Point; br: Point; bl: Point } {
  // A quad given as a rectangle walk [tl, tr, br, bl] keeps its text orientation (text on
  // rotated pages is not axis-sorted in model space). Anything else is sorted y-down.
  const [p0, p1, p2, p3] = q;
  const e0 = { x: p1.x - p0.x, y: p1.y - p0.y };
  const e1 = { x: p2.x - p1.x, y: p2.y - p1.y };
  const e2 = { x: p3.x - p2.x, y: p3.y - p2.y };
  const l0 = Math.hypot(e0.x, e0.y);
  const l1 = Math.hypot(e1.x, e1.y);
  const l2 = Math.hypot(e2.x, e2.y);
  const perp = (a: Point, b: Point, la: number, lb: number): boolean => la > 1e-6 && lb > 1e-6 && Math.abs(a.x * b.x + a.y * b.y) / (la * lb) < 0.02;
  if (perp(e0, e1, l0, l1) && perp(e1, e2, l1, l2) && Math.abs(l0 - l2) < 1e-3 * Math.max(1, l0)) {
    return { tl: p0, tr: p1, br: p2, bl: p3 };
  }
  const byY = [...q].sort((a, b) => a.y - b.y);
  const top = [byY[0]!, byY[1]!].sort((a, b) => a.x - b.x);
  const bot = [byY[2]!, byY[3]!].sort((a, b) => a.x - b.x);
  return { tl: top[0]!, tr: top[1]!, br: bot[1]!, bl: bot[0]! };
}

export interface MarkupGeometry {
  fills: PathCmd[][];
  /** Stroked polylines; `width` is the line width. */
  strokes: { cmds: PathCmd[]; width: number }[];
}

export function markupGeometry(
  markup: 'highlight' | 'underline' | 'strike' | 'squiggly',
  quads: readonly Quad[],
  cx: number,
  cy: number,
): MarkupGeometry {
  const out: MarkupGeometry = { fills: [], strokes: [] };
  for (const q of quads) {
    const { tl, tr, br, bl } = quadCorners(q);
    const [tlx, tly] = [tl.x - cx, tl.y - cy];
    const [trx, try_] = [tr.x - cx, tr.y - cy];
    const [brx, bry] = [br.x - cx, br.y - cy];
    const [blx, bly] = [bl.x - cx, bl.y - cy];
    const height = Math.max(1, Math.hypot(tlx - blx, tly - bly));
    if (markup === 'highlight') {
      out.fills.push([['M', tlx, tly], ['L', trx, try_], ['L', brx, bry], ['L', blx, bly], ['Z']]);
      continue;
    }
    const lw = Math.max(0.6, height * 0.07);
    if (markup === 'underline') {
      out.strokes.push({ cmds: [['M', blx, bly - lw], ['L', brx, bry - lw]], width: lw });
    } else if (markup === 'strike') {
      out.strokes.push({
        cmds: [['M', (tlx + blx) / 2, (tly + bly) / 2], ['L', (trx + brx) / 2, (try_ + bry) / 2]],
        width: lw,
      });
    } else {
      const dx = brx - blx;
      const dy = bry - bly;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len;
      const uy = dy / len;
      const step = Math.max(1.5, height * 0.12);
      const amp = step * 0.8;
      const n = Math.max(1, Math.floor(len / step));
      const nx = -uy;
      const ny = ux;
      const cmds: PathCmd[] = [['M', blx + nx * amp, bly + ny * amp]];
      for (let i = 1; i <= n; i++) {
        const t = (i * len) / n;
        const side = i % 2 === 1 ? -1 : 1;
        cmds.push(['L', blx + ux * t + nx * amp * side, bly + uy * t + ny * amp * side]);
      }
      out.strokes.push({ cmds, width: lw });
    }
  }
  return out;
}

// ---- note + stamp -------------------------------------------------------------------

export interface NoteGeometry {
  size: number;
  lineWidth: number;
  box: PathCmd[];
  lines: PathCmd[][];
}

export function noteGeometry(w: number, h: number): NoteGeometry {
  const s = Math.min(w, h) > 0 ? Math.min(w, h) : 20;
  const half = s / 2;
  const lines: PathCmd[][] = [0.25, 0, -0.25].map((f): PathCmd[] => [
    ['M', -half * 0.6, half * f],
    ['L', half * 0.6, half * f],
  ]);
  return {
    size: s,
    lineWidth: Math.max(0.5, s * 0.05),
    box: roundRectPath(-half, -half, half, half, s * 0.15),
    lines,
  };
}

export function stampBorder(w: number, h: number, preset?: string): { bw: number; cmds: PathCmd[] } {
  const bw = Math.max(1.5, Math.min(w, h) * 0.06);
  if (preset === 'sign-here') {
    // Right-pointing arrow outline.
    const x0 = -w / 2 + bw / 2;
    const x1 = w / 2 - bw / 2;
    const y0 = -h / 2 + bw / 2;
    const y1 = h / 2 - bw / 2;
    const neck = Math.min(h * 0.5, (x1 - x0) * 0.4);
    return { bw, cmds: [['M', x0, y0], ['L', x1 - neck, y0], ['L', x1, 0], ['L', x1 - neck, y1], ['L', x0, y1], ['Z']] };
  }
  return {
    bw,
    cmds: roundRectPath(-w / 2 + bw / 2, -h / 2 + bw / 2, w / 2 - bw / 2, h / 2 - bw / 2, Math.min(w, h) * 0.18),
  };
}

export interface StampLayout {
  labelSize: number;
  /** Baseline offset from the box centre (y-down) for the label / subtitle. */
  labelY: number;
  subSize: number;
  subY: number;
}

/**
 * Font sizes and baselines for a stamp: the big label, plus an optional smaller line below it
 * (date/time and user). `labelW1` / `subW1` are the text widths at size 1.
 */
export function stampLayout(w: number, h: number, bw: number, labelW1: number, subW1: number, hasSub: boolean): StampLayout {
  if (!hasSub) {
    const labelSize = stampLabelSize(w, h, bw, labelW1);
    return { labelSize, labelY: labelSize * 0.35, subSize: 0, subY: 0 };
  }
  const avail = w - bw * 4;
  const labelSize = Math.max(4, Math.min(h * 0.38, avail / (labelW1 || 1)));
  const subSize = Math.max(3, Math.min(labelSize * 0.45, h * 0.18, avail / (subW1 || 1)));
  const total = labelSize * 0.72 + subSize * 1.3;
  const top = -total / 2;
  const labelY = top + labelSize * 0.72;
  const subY = labelY + subSize * 1.25;
  return { labelSize, labelY, subSize, subY };
}

/** Font size used to fit a stamp label, given the label's width at size 1. */
export function stampLabelSize(w: number, h: number, bw: number, widthAtSize1: number): number {
  return Math.max(4, Math.min(h * 0.5, (w - bw * 4) / (widthAtSize1 || 1)));
}
