/**
 * Smart field detection for flat (non-fillable) forms.
 *
 * Two stages: `scanPage` turns a pdf.js page into plain geometry (stroked/filled paths + text
 * runs, model coordinates), and `detectFromScan` is a pure function that finds underlines, boxes,
 * comb rows, checkboxes and table cells and attaches labels. All output is in model space.
 */
import type { PDFPageProxy } from 'pdfjs-dist';
import { guessKind } from './kinds';
import { boxBaseline, clamp, suggestBoxFontSize, underlineBaseline } from './metrics';
import type { FieldTarget, Rect, TargetShape } from './types';

// pdf.js OPS values (checked against `pdfjs.OPS` in the tests).
export const OP = {
  setLineWidth: 2,
  save: 10,
  restore: 11,
  transform: 12,
  stroke: 20,
  closeStroke: 21,
  fill: 22,
  eoFill: 23,
  fillStroke: 24,
  eoFillStroke: 25,
  closeFillStroke: 26,
  closeEOFillStroke: 27,
  setFillGray: 57,
  setFillRGBColor: 59,
  paintFormXObjectBegin: 74,
  paintFormXObjectEnd: 75,
  constructPath: 91,
} as const;

const STROKE_OPS = new Set<number>([OP.stroke, OP.closeStroke, OP.fillStroke, OP.eoFillStroke, OP.closeFillStroke, OP.closeEOFillStroke]);
const FILL_OPS = new Set<number>([OP.fill, OP.eoFill, OP.fillStroke, OP.eoFillStroke, OP.closeFillStroke, OP.closeEOFillStroke]);

// ---- scan ----------------------------------------------------------------------------------

export interface ScanShape {
  kind: 'hline' | 'vline' | 'rect';
  /** Bounding box, model coords. For lines the thickness is in `lineWidth` and the box is degenerate. */
  x: number;
  y: number;
  w: number;
  h: number;
  stroked: boolean;
  filled: boolean;
  lineWidth: number;
  /** 0..1 luminance of the fill color when known. */
  fillLum: number | null;
}

export interface ScanText {
  str: string;
  x: number;
  /** Baseline, model y. */
  y: number;
  w: number;
  /** Font size. */
  h: number;
}

export interface PageScan {
  width: number;
  height: number;
  shapes: ScanShape[];
  texts: ScanText[];
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Apply `m1` first, then `m2`. */
function mul(m1: ArrayLike<number>, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1 as unknown as Matrix;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + b1 * c2,
    a1 * b2 + b1 * d2,
    c1 * a2 + d1 * c2,
    c1 * b2 + d1 * d2,
    e1 * a2 + f1 * c2 + e2,
    e1 * b2 + f1 * d2 + f2,
  ];
}

interface GState {
  ctm: Matrix;
  lineWidth: number;
  fillLum: number | null;
}

const lumOfHex = (hex: unknown): number | null => {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

interface Pt {
  x: number;
  y: number;
}

/** Split pdf.js v6 path data (`[op, ...coords]` runs; 0 move, 1 line, 2 cubic, 3 quad, 4 close). */
function parsePath(data: ArrayLike<number>): { pts: Pt[]; closed: boolean; curved: boolean }[] {
  const subs: { pts: Pt[]; closed: boolean; curved: boolean }[] = [];
  let cur: { pts: Pt[]; closed: boolean; curved: boolean } | null = null;
  const flush = () => {
    if (cur && cur.pts.length > 1) subs.push(cur);
    cur = null;
  };
  let i = 0;
  while (i < data.length) {
    const op = data[i++]!;
    if (op === 0) {
      flush();
      cur = { pts: [{ x: data[i]!, y: data[i + 1]! }], closed: false, curved: false };
      i += 2;
    } else if (op === 1) {
      cur ??= { pts: [], closed: false, curved: false };
      cur.pts.push({ x: data[i]!, y: data[i + 1]! });
      i += 2;
    } else if (op === 2) {
      cur ??= { pts: [], closed: false, curved: false };
      cur.pts.push({ x: data[i + 4]!, y: data[i + 5]! });
      cur.curved = true;
      i += 6;
    } else if (op === 3) {
      cur ??= { pts: [], closed: false, curved: false };
      cur.pts.push({ x: data[i + 2]!, y: data[i + 3]! });
      cur.curved = true;
      i += 4;
    } else if (op === 4) {
      if (cur) cur.closed = true;
    } else {
      break; // unknown opcode: stop rather than misparse
    }
  }
  flush();
  return subs;
}

/**
 * Interpret an operator list (pdf.js v6 `OPS.constructPath` format) into line/rect shapes in
 * model coordinates. `view` is `page.view`.
 */
export function shapesFromOperatorList(
  fnArray: ArrayLike<number>,
  argsArray: ArrayLike<unknown>,
  view: number[],
): ScanShape[] {
  const shapes: ScanShape[] = [];
  let g: GState = { ctm: IDENTITY, lineWidth: 1, fillLum: null };
  const stack: GState[] = [];
  const x0 = view[0]!;
  const y1 = view[3]!;

  for (let n = 0; n < fnArray.length; n++) {
    const fn = fnArray[n]!;
    const args = argsArray[n] as unknown;
    switch (fn) {
      case OP.save:
        stack.push(g);
        break;
      case OP.restore:
        g = stack.pop() ?? g;
        break;
      case OP.transform:
        g = { ...g, ctm: mul(args as number[], g.ctm) };
        break;
      case OP.paintFormXObjectBegin: {
        stack.push(g);
        const m = (args as unknown[] | null)?.[0];
        if (Array.isArray(m) && m.length === 6) g = { ...g, ctm: mul(m as number[], g.ctm) };
        break;
      }
      case OP.paintFormXObjectEnd:
        g = stack.pop() ?? g;
        break;
      case OP.setLineWidth:
        g = { ...g, lineWidth: (args as number[])[0] ?? 1 };
        break;
      case OP.setFillRGBColor:
        g = { ...g, fillLum: lumOfHex((args as unknown[])[0]) };
        break;
      case OP.setFillGray: {
        const v = (args as number[])[0];
        g = { ...g, fillLum: typeof v === 'number' ? (v > 1 ? v / 255 : v) : null };
        break;
      }
      case OP.constructPath: {
        const [paintOp, pathArgs] = args as [number, unknown];
        const stroked = STROKE_OPS.has(paintOp);
        const filled = FILL_OPS.has(paintOp);
        if (!stroked && !filled) break;
        const data = Array.isArray(pathArgs) && pathArgs.length > 0 && typeof pathArgs[0] === 'object'
          ? (pathArgs[0] as ArrayLike<number>)
          : (pathArgs as ArrayLike<number>);
        if (!data || typeof data.length !== 'number') break;
        const [a, b, c, d, e, f] = g.ctm;
        const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1;
        for (const sub of parsePath(data)) {
          if (sub.curved) continue;
          // transform to model space
          let pts = sub.pts.map((p) => ({
            x: p.x * a + p.y * c + e - x0,
            y: y1 - (p.x * b + p.y * d + f),
          }));
          // drop consecutive duplicates (pdf-lib lines emit move+move+line)
          pts = pts.filter((p, i) => i === 0 || Math.abs(p.x - pts[i - 1]!.x) > 1e-3 || Math.abs(p.y - pts[i - 1]!.y) > 1e-3);
          if (pts.length > 2 && Math.hypot(pts[0]!.x - pts[pts.length - 1]!.x, pts[0]!.y - pts[pts.length - 1]!.y) < 1e-3) pts.pop();
          const lw = g.lineWidth * scale;
          if (pts.length === 2) {
            if (!stroked) continue;
            const [p, q] = pts as [Pt, Pt];
            if (Math.abs(p.y - q.y) <= 0.6) {
              shapes.push({ kind: 'hline', x: Math.min(p.x, q.x), y: (p.y + q.y) / 2, w: Math.abs(p.x - q.x), h: 0, stroked, filled: false, lineWidth: lw, fillLum: null });
            } else if (Math.abs(p.x - q.x) <= 0.6) {
              shapes.push({ kind: 'vline', x: (p.x + q.x) / 2, y: Math.min(p.y, q.y), w: 0, h: Math.abs(p.y - q.y), stroked, filled: false, lineWidth: lw, fillLum: null });
            }
            continue;
          }
          if (pts.length !== 4) continue;
          const [p0, p1, p2, p3] = pts as [Pt, Pt, Pt, Pt];
          const axisAligned =
            (Math.abs(p0.y - p1.y) < 0.3 && Math.abs(p1.x - p2.x) < 0.3 && Math.abs(p2.y - p3.y) < 0.3 && Math.abs(p3.x - p0.x) < 0.3) ||
            (Math.abs(p0.x - p1.x) < 0.3 && Math.abs(p1.y - p2.y) < 0.3 && Math.abs(p2.x - p3.x) < 0.3 && Math.abs(p3.y - p0.y) < 0.3);
          if (!axisAligned) continue;
          const rx = Math.min(p0.x, p1.x, p2.x, p3.x);
          const ry = Math.min(p0.y, p1.y, p2.y, p3.y);
          const rw = Math.max(p0.x, p1.x, p2.x, p3.x) - rx;
          const rh = Math.max(p0.y, p1.y, p2.y, p3.y) - ry;
          // Thin rectangles are lines.
          if (rh <= 1.6 && rw > rh) {
            shapes.push({ kind: 'hline', x: rx, y: ry + rh / 2, w: rw, h: 0, stroked, filled, lineWidth: Math.max(rh, stroked ? lw : 0), fillLum: g.fillLum });
          } else if (rw <= 1.6 && rh > rw) {
            shapes.push({ kind: 'vline', x: rx + rw / 2, y: ry, w: 0, h: rh, stroked, filled, lineWidth: Math.max(rw, stroked ? lw : 0), fillLum: g.fillLum });
          } else {
            shapes.push({ kind: 'rect', x: rx, y: ry, w: rw, h: rh, stroked, filled, lineWidth: lw, fillLum: filled ? g.fillLum : null });
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return shapes;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

/** Convert pdf.js text items to model-space runs; `_____` runs also yield synthetic underlines. */
export function textsFromItems(items: unknown[], view: number[]): { texts: ScanText[]; underscoreLines: ScanShape[] } {
  const texts: ScanText[] = [];
  const underscoreLines: ScanShape[] = [];
  for (const raw of items) {
    const it = raw as TextItemLike;
    if (typeof it.str !== 'string' || !it.transform || !it.str.trim()) continue;
    const t = it.transform;
    const size = Math.hypot(t[2]!, t[3]!) || it.height || 10;
    if (Math.abs(t[1]!) > 0.2 * Math.abs(t[0]!) + 0.01) continue; // rotated text
    const len = it.str.length;
    const width = it.width ?? size * 0.5 * len;
    const per = width / len;
    const x = t[4]! - view[0]!;
    const y = view[3]! - t[5]!;
    // runs of underscores = drawn blanks
    let str = it.str;
    const re = /_{3,}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(it.str))) {
      underscoreLines.push({
        kind: 'hline',
        x: x + m.index * per,
        y: y + 1.5,
        w: m[0].length * per,
        h: 0,
        stroked: true,
        filled: false,
        lineWidth: 0.75,
        fillLum: null,
      });
    }
    str = str.replace(/_+/g, ' ');
    const trimmed = str.trim();
    if (!trimmed) continue;
    const lead = str.length - str.trimStart().length;
    texts.push({ str: trimmed, x: x + lead * per, y, w: trimmed.length * per, h: size });
  }
  return { texts, underscoreLines };
}

/** Extract shapes + text from a pdf.js page (the only async / pdf.js-dependent step). */
export async function scanPage(page: PDFPageProxy): Promise<PageScan> {
  const [ol, tc] = await Promise.all([page.getOperatorList(), page.getTextContent()]);
  const view = page.view;
  const shapes = shapesFromOperatorList(ol.fnArray, ol.argsArray, view);
  const { texts, underscoreLines } = textsFromItems(tc.items as unknown[], view);
  return { width: view[2]! - view[0]!, height: view[3]! - view[1]!, shapes: shapes.concat(underscoreLines), texts };
}

// ---- detection -----------------------------------------------------------------------------

export interface DetectOptions {
  pageIndex?: number;
  /** Locale used for label keyword matching ("en" only for now). */
  locale?: string;
  /** Minimum underline length in points (default 30). */
  minUnderline?: number;
}

interface Phrase {
  text: string;
  x: number;
  right: number;
  baseline: number;
  h: number;
}

interface Cand extends Rect {
  /** Rect came from line edges (table grid) rather than a drawn rectangle. */
  fromLines?: boolean;
}

const right = (r: Rect) => r.x + r.w;
const bottom = (r: Rect) => r.y + r.h;
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

function insideStrict(inner: Rect, outer: Rect, inset: number): boolean {
  return (
    inner.x >= outer.x + inset &&
    inner.y >= outer.y + inset &&
    right(inner) <= right(outer) - inset &&
    bottom(inner) <= bottom(outer) - inset
  );
}

function buildPhrases(texts: ScanText[]): Phrase[] {
  const sorted = [...texts].sort((a, b) => a.y - b.y || a.x - b.x);
  const phrases: Phrase[] = [];
  let cur: Phrase | null = null;
  for (const t of sorted) {
    if (cur && Math.abs(t.y - cur.baseline) <= 0.3 * Math.min(t.h, cur.h) && t.x - cur.right <= 0.8 * t.h && t.x >= cur.x) {
      const gap = t.x - cur.right;
      cur.text += (gap > 0.15 * t.h ? ' ' : '') + t.str;
      cur.right = Math.max(cur.right, t.x + t.w);
      cur.h = Math.max(cur.h, t.h);
    } else {
      if (cur) phrases.push(cur);
      cur = { text: t.str, x: t.x, right: t.x + t.w, baseline: t.y, h: t.h };
    }
  }
  if (cur) phrases.push(cur);
  return phrases;
}

const cleanLabel = (s: string): string => s.replace(/[\s:*._-]+$/g, '').replace(/^[\s*]+/, '').trim();

function findLabel(rect: Rect, shape: TargetShape, phrases: Phrase[]): Phrase | null {
  let best: Phrase | null = null;
  let bestScore = Infinity;
  for (const p of phrases) {
    if (p.text.length > 80) continue;
    const midY = p.baseline - p.h * 0.3;
    const rowAligned = midY >= rect.y - 2 && midY <= bottom(rect) + 2;
    let score = Infinity;
    if (shape === 'checkbox' && rowAligned && p.x >= right(rect) - 2 && p.x - right(rect) <= 16) {
      score = p.x - right(rect) - 10; // text to the right of a checkbox wins
    } else if (rowAligned && p.right <= rect.x + 3 && rect.x - p.right <= 140) {
      score = Math.max(0, rect.x - p.right); // left label
    } else if (
      p.baseline + p.h * 0.2 <= rect.y + 3 &&
      rect.y - (p.baseline + p.h * 0.2) <= 22 &&
      p.x < right(rect) &&
      p.right > rect.x - 4
    ) {
      score = 40 + (rect.y - p.baseline); // label above
    }
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

interface Pending {
  shape: TargetShape;
  rect: Rect;
  comb?: number;
  label: string;
  labelSize?: number;
  fontSize: number;
  baselineY: number;
}

const PRIORITY: Record<TargetShape, number> = { comb: 5, checkbox: 4, cell: 3, box: 2, underline: 1 };

function iou(a: Rect, b: Rect): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/** Pure detection: find input targets in a scanned page. */
export function detectFromScan(scan: PageScan, opts: DetectOptions = {}): FieldTarget[] {
  const pageIndex = opts.pageIndex ?? 0;
  const minLen = opts.minUnderline ?? 30;
  const locale = opts.locale ?? 'en';
  const pageArea = scan.width * scan.height;
  const phrases = buildPhrases(scan.texts);

  // -- gather lines / rects --
  type HLine = { x: number; y: number; w: number };
  let hlines: HLine[] = [];
  const vlines: { x: number; y: number; h: number }[] = [];
  let rects: Cand[] = [];
  for (const s of scan.shapes) {
    if (s.kind === 'hline') {
      if (s.lineWidth <= 3 && s.w >= 8) hlines.push({ x: s.x, y: s.y, w: s.w });
    } else if (s.kind === 'vline') {
      if (s.lineWidth <= 3 && s.h >= 8) vlines.push({ x: s.x, y: s.y, h: s.h });
    } else {
      if (s.w < 4 || s.h < 4 || s.w * s.h > 0.4 * pageArea) continue;
      if (!s.stroked && s.filled && s.fillLum !== null && s.fillLum < 0.6) continue; // dark solid: bullet / bar
      if (!s.stroked && s.filled && s.fillLum === null && s.w * s.h > 0.1 * pageArea) continue;
      rects.push({ x: s.x, y: s.y, w: s.w, h: s.h });
    }
  }

  // merge collinear / duplicate horizontal lines
  hlines.sort((a, b) => a.y - b.y || a.x - b.x);
  const merged: HLine[] = [];
  for (const l of hlines) {
    const prev = merged.find((m) => near(m.y, l.y, 1.5) && l.x <= m.x + m.w + 2 && l.x + l.w >= m.x - 2);
    if (prev) {
      const nx = Math.min(prev.x, l.x);
      prev.w = Math.max(prev.x + prev.w, l.x + l.w) - nx;
      prev.x = nx;
    } else merged.push({ ...l });
  }
  hlines = merged;

  // table grids drawn with lines -> cell rects, consuming the lines they use
  if (vlines.length >= 2 && hlines.length >= 2 && vlines.length <= 200 && hlines.length <= 200) {
    const usedH = new Set<HLine>();
    const ys = [...new Set(hlines.map((l) => Math.round(l.y)))].sort((a, b) => a - b);
    const xs = [...new Set(vlines.map((l) => Math.round(l.x)))].sort((a, b) => a - b);
    const hAt = (y: number, x1: number, x2: number) => hlines.find((l) => near(l.y, y, 1.6) && l.x <= x1 + 2 && l.x + l.w >= x2 - 2);
    const vAt = (x: number, y1: number, y2: number) => vlines.find((l) => near(l.x, x, 1.6) && l.y <= y1 + 2 && l.y + l.h >= y2 - 2);
    for (let xi = 0; xi < xs.length - 1; xi++) {
      for (let yi = 0; yi < ys.length - 1; yi++) {
        const x1 = xs[xi]!, x2 = xs[xi + 1]!, y1 = ys[yi]!, y2 = ys[yi + 1]!;
        if (x2 - x1 < 8 || y2 - y1 < 8) continue;
        const top = hAt(y1, x1, x2), bot = hAt(y2, x1, x2);
        if (top && bot && vAt(x1, y1, y2) && vAt(x2, y1, y2)) {
          rects.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1, fromLines: true });
          usedH.add(top);
          usedH.add(bot);
        }
      }
    }
    hlines = hlines.filter((l) => !usedH.has(l));
  }

  // dedupe rects
  const uniq: Cand[] = [];
  for (const r of rects) {
    if (!uniq.some((u) => near(u.x, r.x, 1.2) && near(u.y, r.y, 1.2) && near(u.w, r.w, 1.5) && near(u.h, r.h, 1.5))) uniq.push(r);
  }
  rects = uniq;

  // -- drop decorative frames: boxes holding lots of text, or other boxes/lines --
  const textIn = (r: Rect) =>
    scan.texts.filter((t) => t.x + t.w / 2 >= r.x && t.x + t.w / 2 <= right(r) && t.y - t.h * 0.3 >= r.y && t.y - t.h * 0.3 <= bottom(r));
  const isFrame = (r: Cand): boolean => {
    if (r.w > 0.95 * scan.width && r.h > 100) return true;
    const chars = textIn(r).reduce((n, t) => n + t.str.length, 0);
    if (chars >= 14) return true;
    for (const o of rects) {
      if (o !== r && o.w * o.h < r.w * r.h * 0.9 && insideStrict(o, r, 1.5)) return true;
    }
    for (const l of hlines) {
      if (l.y > r.y + 2 && l.y < bottom(r) - 2 && l.x >= r.x - 1 && l.x + l.w <= right(r) + 1) return true;
    }
    return false;
  };
  const survivors = rects.filter((r) => !isFrame(r));

  // -- comb rows: >=3 adjacent equal small boxes --
  const pending: Pending[] = [];
  const consumed = new Set<Cand>();
  const small = survivors.filter((r) => r.w >= 6 && r.w <= 40 && r.h >= 6 && r.h <= 60);
  const rows = new Map<string, Cand[]>();
  for (const r of small) {
    const key = `${Math.round(r.y / 2)}|${Math.round(r.h / 2)}|${Math.round(r.w / 2)}`;
    (rows.get(key) ?? rows.set(key, []).get(key)!).push(r);
  }
  for (const group of rows.values()) {
    group.sort((a, b) => a.x - b.x);
    let run: Cand[] = [];
    const finish = () => {
      if (run.length >= 3) {
        const first = run[0]!;
        const last = run[run.length - 1]!;
        const rect = { x: first.x, y: first.y, w: right(last) - first.x, h: first.h };
        pending.push({ shape: 'comb', rect, comb: run.length, label: '', fontSize: 0, baselineY: 0 });
        run.forEach((c) => consumed.add(c));
      }
      run = [];
    };
    for (const r of group) {
      const prev = run[run.length - 1];
      if (prev && r.x - right(prev) >= -1.5 && r.x - right(prev) <= 8 && near(r.w, prev.w, 1) && near(r.y, prev.y, 1) && near(r.h, prev.h, 1)) run.push(r);
      else {
        finish();
        run = [r];
      }
    }
    finish();
  }

  // -- boxes / checkboxes / cells --
  const rest = survivors.filter((r) => !consumed.has(r));
  for (const r of rest) {
    const square = near(r.w, r.h, Math.max(1.5, 0.12 * r.w));
    if (square && r.w >= 6 && r.w <= 16) {
      pending.push({ shape: 'checkbox', rect: r, label: '', fontSize: 0, baselineY: 0 });
      continue;
    }
    if (r.w < 12 || r.h < 8) continue;
    const adjacent = rest.some(
      (o) =>
        o !== r &&
        ((near(right(o), r.x, 2) || near(right(r), o.x, 2)) && Math.min(bottom(o), bottom(r)) - Math.max(o.y, r.y) >= 0.5 * Math.min(o.h, r.h) ||
          (near(bottom(o), r.y, 2) || near(bottom(r), o.y, 2)) && Math.min(right(o), right(r)) - Math.max(o.x, r.x) >= 0.5 * Math.min(o.w, r.w)),
    );
    pending.push({ shape: adjacent ? 'cell' : 'box', rect: r, label: '', fontSize: 0, baselineY: 0 });
  }

  // -- underlines --
  const boxRects = pending.map((p) => p.rect);
  for (const l of hlines) {
    if (l.w < minLen || l.w > 0.9 * scan.width) continue;
    // lies on / inside a detected box
    if (boxRects.some((b) => l.x >= b.x - 2 && l.x + l.w <= right(b) + 2 && l.y >= b.y - 2 && l.y <= bottom(b) + 2)) continue;
    // underlined text (link / heading), not a blank
    let covered = 0;
    for (const t of scan.texts) {
      if (t.y <= l.y + 1 && l.y - t.y <= 5) {
        covered += Math.max(0, Math.min(t.x + t.w, l.x + l.w) - Math.max(t.x, l.x));
      }
    }
    if (covered >= 0.7 * l.w) continue;
    pending.push({
      shape: 'underline',
      rect: { x: l.x, y: l.y - 16, w: l.w, h: 16 },
      label: '',
      fontSize: 0,
      baselineY: 0,
    });
  }

  // -- labels, sizes, baselines --
  pending.sort((a, b) => Math.round(a.rect.y / 3) - Math.round(b.rect.y / 3) || a.rect.x - b.rect.x);
  for (const p of pending) {
    const inside = p.shape === 'checkbox' ? [] : textIn(p.rect);
    if (inside.length > 0 && inside.reduce((n, t) => n + t.str.length, 0) < 14) {
      p.label = cleanLabel(inside.map((t) => t.str).join(' '));
    } else if (p.shape !== 'cell') {
      const ph = findLabel(p.rect, p.shape, phrases);
      if (ph) {
        p.label = cleanLabel(ph.text);
        p.labelSize = ph.h;
      }
    }
  }
  // continuation lines ("Address" over two lines) inherit the label of the line above
  for (const p of pending) {
    if (p.label || p.shape !== 'underline') continue;
    const above = pending.find(
      (o) => o !== p && o.shape === 'underline' && o.label && near(o.rect.x, p.rect.x, 3) && p.rect.y - o.rect.y > 4 && p.rect.y - o.rect.y <= 40,
    );
    if (above) {
      p.label = above.label;
      p.labelSize = above.labelSize;
    }
  }
  for (const p of pending) {
    const r = p.rect;
    if (p.shape === 'underline') {
      const fs = clamp(Math.round(p.labelSize ?? 11), 8, 12);
      const h = Math.round(clamp(fs * 1.5, 14, 22));
      const lineY = bottom(r);
      p.rect = { x: r.x, y: lineY - h, w: r.w, h };
      p.fontSize = fs;
      p.baselineY = underlineBaseline(lineY);
    } else if (p.shape === 'checkbox') {
      p.fontSize = clamp(r.h * 0.85, 6, 14);
      p.baselineY = r.y + r.h / 2 + p.fontSize * 0.35;
    } else {
      const cellW = p.comb ? r.w / p.comb : r.w;
      p.fontSize = suggestBoxFontSize(r, cellW);
      p.baselineY = boxBaseline(r, p.fontSize);
    }
  }

  // -- merge duplicates (keep the highest-priority shape) --
  const kept: Pending[] = [];
  for (const p of [...pending].sort((a, b) => PRIORITY[b.shape] - PRIORITY[a.shape])) {
    if (!kept.some((k) => iou(k.rect, p.rect) > 0.6)) kept.push(p);
  }
  kept.sort((a, b) => Math.round(a.rect.y / 3) - Math.round(b.rect.y / 3) || a.rect.x - b.rect.x);

  return kept.map((p, i) => {
    const t: FieldTarget = {
      id: `p${pageIndex}-t${i}`,
      pageIndex,
      rect: p.rect,
      shape: p.shape,
      kind: guessKind(p.label, locale),
      label: p.label,
      baselineY: p.baselineY,
      suggestedFontSize: p.fontSize,
    };
    if (p.comb) t.comb = p.comb;
    return t;
  });
}

/** Detect input targets on a pdf.js page of a flat form. */
export async function detectTargets(page: PDFPageProxy, opts: DetectOptions = {}): Promise<FieldTarget[]> {
  const scan = await scanPage(page);
  return detectFromScan(scan, { pageIndex: page.pageNumber - 1, ...opts });
}
