/**
 * Pure geometry for content editing: hit-testing engine lines, snapping rectangles to glyph boxes
 * and mapping model boxes into the displayed (rotated) page. Model space = unrotated points, y-down.
 */
import { pdfToScreen, rotatedSize, screenToPdf } from '../../core/geometry';
import type { PageGeometry } from '../../core/geometry';
import type { ModelBox, ModelTextLine } from '../../core/content';
import type { Point } from '../../model/types';

export type Box = ModelBox;

export const boxArea = (b: Box): number => Math.max(0, b.w) * Math.max(0, b.h);

export function unionBoxes(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const padBox = (b: Box, p: number): Box => ({ x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p });

export const boxCenter = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

export const containsPoint = (b: Box, p: Point, tol = 0): boolean =>
  p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol;

export const intersects = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Normalised rectangle from two corner points. */
export function rectFromPoints(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** Stable key of a line inside its page (matches TextRunRef). */
export const lineKey = (l: Pick<ModelTextLine, 'streamKey' | 'opStart' | 'opEnd'>): string =>
  `${l.streamKey}|${l.opStart}-${l.opEnd}`;

/** Lines the user can edit: visible text with a trustworthy Unicode mapping. */
export const editableLines = (lines: readonly ModelTextLine[]): ModelTextLine[] =>
  lines.filter((l) => !l.invisible && l.w > 0 && l.h > 0);

/** The line under `pt` (the smallest one when lines overlap), or null. `tol` in points. */
export function lineAt(lines: readonly ModelTextLine[], pt: Point, tol = 2): ModelTextLine | null {
  let best: ModelTextLine | null = null;
  let bestArea = Infinity;
  for (const l of editableLines(lines)) {
    if (!containsPoint(l, pt, tol)) continue;
    const a = boxArea(l);
    if (a < bestArea) {
      best = l;
      bestArea = a;
    }
  }
  return best;
}

/**
 * Glyph boxes (one union per line) of the glyphs whose centre lies inside `rect`. This is how a
 * dragged selection snaps to text: partially covered glyphs count when their centre is covered.
 */
export function glyphRectsInRect(lines: readonly ModelTextLine[], rect: Box, pad = 0): Box[] {
  const out: Box[] = [];
  for (const l of lines) {
    if (l.invisible || !intersects(l, rect)) continue;
    const hit = l.glyphs.filter((g) => g.w > 0 && containsPoint(rect, boxCenter(g)));
    const u = unionBoxes(hit);
    if (u) out.push(padBox(u, pad));
  }
  return out;
}

/** Snap a dragged rect to the glyphs it covers; `null` when it covers no text. */
export function snapRectToGlyphs(lines: readonly ModelTextLine[], rect: Box, pad = 0.5): Box[] | null {
  const r = glyphRectsInRect(lines, rect, pad);
  return r.length ? r : null;
}

/** Axis-aligned bounding box (points, in the displayed page) of a model box on a possibly rotated page. */
export function boxToDisplay(b: Box, geometry: PageGeometry): Box {
  const pts = [
    { x: b.x, y: b.y },
    { x: b.x + b.w, y: b.y },
    { x: b.x + b.w, y: b.y + b.h },
    { x: b.x, y: b.y + b.h },
  ].map((p) => pdfToScreen(p, geometry, 1));
  return unionBoxes(pts.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))!;
}

export interface CharBox {
  /** Index in the line text. */
  index: number;
  glyph: number;
}

/**
 * Map each character of `line.text` to its glyph index (-1 for spaces the engine inserted between
 * runs). Glyph texts concatenate to the line text minus those synthetic spaces.
 */
export function alignLineChars(line: Pick<ModelTextLine, 'text' | 'glyphs'>): number[] {
  const map: number[] = [];
  let gi = 0;
  let gOff = 0;
  const { text, glyphs } = line;
  for (let i = 0; i < text.length; i++) {
    const g = glyphs[gi];
    if (g && text[i] === g.text[gOff]) {
      map.push(gi);
      gOff++;
      if (gOff >= g.text.length) {
        gi++;
        gOff = 0;
      }
    } else map.push(-1);
  }
  return map;
}

/** Box of characters [start, end) of a line, from glyph boxes (proportional when glyphs don't align). */
export function charRangeBox(line: Pick<ModelTextLine, 'text' | 'glyphs' | 'x' | 'y' | 'w' | 'h'>, start: number, end: number): Box {
  const map = alignLineChars(line);
  const boxes: Box[] = [];
  let aligned = true;
  for (let i = start; i < end && i < map.length; i++) {
    const gi = map[i]!;
    if (gi >= 0) boxes.push(line.glyphs[gi]!);
  }
  if (map.length > 0 && map.every((m) => m < 0)) aligned = false;
  const u = aligned ? unionBoxes(boxes) : null;
  if (u) return u;
  const n = Math.max(1, line.text.length);
  return { x: line.x + (line.w * start) / n, y: line.y, w: (line.w * Math.max(0, end - start)) / n, h: line.h };
}

/** A client-space rectangle (e.g. from a DOM selection) mapped into model coordinates of a page. */
export function clientRectToModel(
  r: { left: number; top: number; right: number; bottom: number },
  pageRect: { left: number; top: number; width: number },
  geometry: PageGeometry,
): Box {
  const size = rotatedSize(geometry);
  const scale = pageRect.width / size.width;
  const a = screenToPdf({ x: r.left - pageRect.left, y: r.top - pageRect.top }, geometry, scale);
  const b = screenToPdf({ x: r.right - pageRect.left, y: r.bottom - pageRect.top }, geometry, scale);
  return rectFromPoints(a, b);
}
