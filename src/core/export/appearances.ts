import { getStroke } from 'perfect-freehand';
import type { PDFImage } from '@cantoo/pdf-lib';
import { luminance, parseColor } from '../color';
import type { ParsedColor } from '../color';
import type { FontKey, FontManager } from '../fonts';
import type {
  EditorObject,
  InkObject,
  MarkupObject,
  NoteObject,
  Point,
  Quad,
  RedactObject,
  ShapeObject,
  SignatureObject,
  StampObject,
  TextObject,
  TextRun,
  WhiteoutObject,
} from '../../model/types';
import { Appearance, num } from './appearance';
import type { Frame } from './appearance';

export interface BuildCtx {
  fonts: FontManager;
  images: Map<string, PDFImage>;
  warnings: string[];
}

const K = 0.5522847498;

const rg = (c: ParsedColor): string => `${num(c.r)} ${num(c.g)} ${num(c.b)} rg`;
const RG = (c: ParsedColor): string => `${num(c.r)} ${num(c.g)} ${num(c.b)} RG`;
const opaque = (c: ParsedColor | null): ParsedColor | null => (c && c.a > 0 ? c : null);

// ---- path helpers (local coordinates) ----
const M = (ap: Appearance, x: number, y: number): void => {
  ap.expand(x, y);
  ap.push(`${num(x)} ${num(y)} m`);
};
const L = (ap: Appearance, x: number, y: number): void => {
  ap.expand(x, y);
  ap.push(`${num(x)} ${num(y)} l`);
};
const C = (ap: Appearance, a: number, b: number, c: number, d: number, e: number, f: number): void => {
  ap.expand(a, b);
  ap.expand(c, d);
  ap.expand(e, f);
  ap.push(`${num(a)} ${num(b)} ${num(c)} ${num(d)} ${num(e)} ${num(f)} c`);
};

function rectPath(ap: Appearance, x0: number, y0: number, x1: number, y1: number): void {
  M(ap, x0, y0);
  L(ap, x1, y0);
  L(ap, x1, y1);
  L(ap, x0, y1);
  ap.push('h');
}

function roundRectPath(ap: Appearance, x0: number, y0: number, x1: number, y1: number, r0: number): void {
  const r = Math.max(0, Math.min(r0, (x1 - x0) / 2, (y1 - y0) / 2));
  if (r < 0.01) return rectPath(ap, x0, y0, x1, y1);
  const k = r * K;
  M(ap, x0 + r, y0);
  L(ap, x1 - r, y0);
  C(ap, x1 - r + k, y0, x1, y0 + r - k, x1, y0 + r);
  L(ap, x1, y1 - r);
  C(ap, x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1);
  L(ap, x0 + r, y1);
  C(ap, x0 + r - k, y1, x0, y1 - r + k, x0, y1 - r);
  L(ap, x0, y0 + r);
  C(ap, x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0);
  ap.push('h');
}

function ellipsePath(ap: Appearance, cx: number, cy: number, rx: number, ry: number): void {
  M(ap, cx + rx, cy);
  C(ap, cx + rx, cy + ry * K, cx + rx * K, cy + ry, cx, cy + ry);
  C(ap, cx - rx * K, cy + ry, cx - rx, cy + ry * K, cx - rx, cy);
  C(ap, cx - rx, cy - ry * K, cx - rx * K, cy - ry, cx, cy - ry);
  C(ap, cx + rx * K, cy - ry, cx + rx, cy - ry * K, cx + rx, cy);
  ap.push('h');
}

/** Scalloped outline around a rectangle (counter-clockwise, bumps outward). */
function cloudPath(ap: Appearance, x0: number, y0: number, x1: number, y1: number, scallop: number): void {
  const corners: [number, number][] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  let started = false;
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % 4]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / scallop));
    const dx = (b[0] - a[0]) / len;
    const dy = (b[1] - a[1]) / len;
    const nx = dy;
    const ny = -dx; // outward for CCW in y-up
    const seg = len / n;
    const k = seg * 0.66;
    for (let j = 0; j < n; j++) {
      const sx = a[0] + dx * seg * j;
      const sy = a[1] + dy * seg * j;
      const ex = a[0] + dx * seg * (j + 1);
      const ey = a[1] + dy * seg * (j + 1);
      if (!started) {
        M(ap, sx, sy);
        started = true;
      }
      C(ap, sx + nx * k, sy + ny * k, ex + nx * k, ey + ny * k, ex, ey);
    }
  }
  ap.push('h');
}

/** Stroke from a to b with optional filled arrowheads. */
function lineWithHeads(
  ap: Appearance,
  a: [number, number],
  b: [number, number],
  startHead: boolean,
  endHead: boolean,
  sw: number,
  color: ParsedColor | null,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-6) return;
  const dx = (b[0] - a[0]) / len;
  const dy = (b[1] - a[1]) / len;
  const head = Math.min(Math.max(8, sw * 4.5), len / (startHead && endHead ? 2.2 : 1.2));
  const s: [number, number] = startHead ? [a[0] + dx * head * 0.8, a[1] + dy * head * 0.8] : a;
  const e: [number, number] = endHead ? [b[0] - dx * head * 0.8, b[1] - dy * head * 0.8] : b;
  if (color && sw > 0) {
    M(ap, s[0], s[1]);
    L(ap, e[0], e[1]);
    ap.push('S');
  }
  const tri = (tip: [number, number], ux: number, uy: number): void => {
    // ux,uy points from base towards the tip
    const bx = tip[0] - ux * head;
    const by = tip[1] - uy * head;
    const hw = head * 0.38;
    const nx = -uy;
    const ny = ux;
    ap.push('q');
    if (color) ap.push(rg(color));
    M(ap, tip[0], tip[1]);
    L(ap, bx + nx * hw, by + ny * hw);
    L(ap, bx - nx * hw, by - ny * hw);
    ap.push('h f', 'Q');
  };
  if (endHead) tri(b, dx, dy);
  if (startHead) tri(a, -dx, -dy);
}

function setAlpha(ap: Appearance, opacity: number, fill: ParsedColor | null, stroke: ParsedColor | null): void {
  ap.fillAlpha = Math.min(1, Math.max(0, opacity * (fill?.a ?? 1)));
  ap.strokeAlpha = Math.min(1, Math.max(0, opacity * (stroke?.a ?? 1)));
}

function strokeSetup(ap: Appearance, stroke: ParsedColor | null, sw: number, dash: number[] | null | undefined): void {
  if (!stroke) return;
  ap.push(RG(stroke), `${num(sw)} w`, '1 J 1 j');
  if (dash && dash.length && dash.some((d) => d > 0)) ap.push(`[${dash.map(num).join(' ')}] 0 d`);
  ap.pad = Math.max(ap.pad, sw / 2);
}

// ---------------------------------------------------------------------------------------
// ink
// ---------------------------------------------------------------------------------------

function outlineToPath(ap: Appearance, outline: number[][]): void {
  const n = outline.length;
  if (n < 3) return;
  const mid = (a: number[], b: number[]): [number, number] => [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];
  const start = mid(outline[n - 1]!, outline[0]!);
  M(ap, start[0], start[1]);
  let cur = start;
  for (let i = 0; i < n; i++) {
    const p = outline[i]!;
    const end = mid(p, outline[(i + 1) % n]!);
    // quadratic -> cubic
    C(
      ap,
      cur[0] + (2 / 3) * (p[0]! - cur[0]),
      cur[1] + (2 / 3) * (p[1]! - cur[1]),
      end[0] + (2 / 3) * (p[0]! - end[0]),
      end[1] + (2 / 3) * (p[1]! - end[1]),
      end[0],
      end[1],
    );
    cur = end;
  }
  ap.push('h');
}

export function inkAppearance(
  strokes: InkObject['points'],
  colorStr: string,
  width: number,
  mode: 'pen' | 'highlighter',
  opacity: number,
  frame: Frame,
): Appearance | null {
  const color = opaque(parseColor(colorStr)) ?? { r: 0, g: 0, b: 0, a: 1 };
  const ap = new Appearance();
  ap.multiply = mode === 'highlighter';
  setAlpha(ap, opacity, color, color);
  ap.push(rg(color));
  const w = Math.max(0.1, width);
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    const constantPressure = stroke.every((p) => p.p === stroke[0]!.p);
    const pts = stroke.map((p) => {
      const [lx, ly] = frame.local(p);
      return [lx, ly, p.p] as [number, number, number];
    });
    const outline = getStroke(pts, {
      size: w,
      thinning: mode === 'highlighter' ? 0 : 0.5,
      smoothing: 0.5,
      streamline: 0.5,
      simulatePressure: constantPressure,
      last: true,
      ...(mode === 'highlighter' ? { start: { cap: false }, end: { cap: false } } : {}),
    });
    outlineToPath(ap, outline);
    ap.push('f');
  }
  return ap.isEmpty ? null : ap;
}

// ---------------------------------------------------------------------------------------
// shapes
// ---------------------------------------------------------------------------------------

export function shapeEndpoints(o: ShapeObject): [Point, Point] {
  const p = o.points;
  if (p && p.length >= 2) return [p[0]!, p[p.length - 1]!];
  return [
    { x: o.x, y: o.y },
    { x: o.x + o.w, y: o.y + o.h },
  ];
}

export function shapeAppearance(o: ShapeObject, frame: Frame): Appearance | null {
  const ap = new Appearance();
  const hasStroke = o.strokeWidth > 0;
  const stroke = hasStroke ? opaque(parseColor(o.stroke)) : null;
  const openShape = o.shape === 'line' || o.shape === 'arrow' || o.shape === 'doubleArrow' || o.shape === 'polyline';
  const fill = openShape ? null : opaque(parseColor(o.fill));
  setAlpha(ap, o.opacity, fill, stroke);
  const sw = o.strokeWidth;
  strokeSetup(ap, stroke, sw, o.dash);
  if (fill) ap.push(rg(fill));
  const paint = (): void => {
    ap.push(fill && stroke ? 'B' : fill ? 'f' : stroke ? 'S' : 'n');
  };
  const hw = o.w / 2;
  const hh = o.h / 2;
  const toLocal = (p: Point): [number, number] => frame.local(p);

  switch (o.shape) {
    case 'rect':
      rectPath(ap, -hw, -hh, hw, hh);
      paint();
      break;
    case 'roundRect':
      roundRectPath(ap, -hw, -hh, hw, hh, o.cornerRadius ?? Math.min(o.w, o.h) * 0.15);
      paint();
      break;
    case 'ellipse':
      ellipsePath(ap, 0, 0, hw, hh);
      paint();
      break;
    case 'line':
    case 'arrow':
    case 'doubleArrow': {
      const [a, b] = shapeEndpoints(o);
      lineWithHeads(ap, toLocal(a), toLocal(b), o.shape === 'doubleArrow', o.shape !== 'line', sw, stroke);
      if (ap.isEmpty) return null;
      break;
    }
    case 'polygon':
    case 'polyline': {
      const pts = o.points ?? [];
      if (pts.length < 2) return null;
      pts.forEach((p, i) => {
        const [x, y] = toLocal(p);
        if (i === 0) M(ap, x, y);
        else L(ap, x, y);
      });
      if (o.shape === 'polygon') {
        ap.push('h');
        paint();
      } else paint();
      break;
    }
    case 'cloud': {
      const s = Math.max(10, sw * 3, Math.min(o.w, o.h) / 5);
      const inset = s * 0.4;
      cloudPath(ap, -hw + inset, -hh + inset, hw - inset, hh - inset, s);
      paint();
      break;
    }
    case 'callout': {
      rectPath(ap, -hw, -hh, hw, hh);
      paint();
      const tipPt = o.points?.[0];
      if (tipPt && stroke) {
        const [tx, ty] = toLocal(tipPt);
        const t = Math.min(hw / Math.max(Math.abs(tx), 1e-6), hh / Math.max(Math.abs(ty), 1e-6));
        if (t < 1) {
          // restore stroke state after a possible fill-only paint
          lineWithHeads(ap, [tx * t, ty * t], [tx, ty], false, true, sw, stroke);
        }
      }
      break;
    }
  }
  return ap.isEmpty ? null : ap;
}

// ---------------------------------------------------------------------------------------
// markup
// ---------------------------------------------------------------------------------------

/** Normalise a quad (any vertex order) to top-left, top-right, bottom-right, bottom-left (y-down). */
export function quadCorners(q: Quad): { tl: Point; tr: Point; br: Point; bl: Point } {
  const byY = [...q].sort((a, b) => a.y - b.y);
  const top = [byY[0]!, byY[1]!].sort((a, b) => a.x - b.x);
  const bot = [byY[2]!, byY[3]!].sort((a, b) => a.x - b.x);
  return { tl: top[0]!, tr: top[1]!, br: bot[1]!, bl: bot[0]! };
}

export function markupAppearance(o: MarkupObject, frame: Frame): Appearance | null {
  const color = opaque(parseColor(o.color)) ?? { r: 1, g: 1, b: 0, a: 1 };
  const ap = new Appearance();
  const highlight = o.markup === 'highlight';
  ap.multiply = highlight;
  setAlpha(ap, o.opacity, color, color);
  ap.push(highlight ? rg(color) : RG(color));
  for (const q of o.quads) {
    const { tl, tr, br, bl } = quadCorners(q);
    const [tlx, tly] = frame.local(tl);
    const [trx, try_] = frame.local(tr);
    const [brx, bry] = frame.local(br);
    const [blx, bly] = frame.local(bl);
    const height = Math.max(1, Math.hypot(tlx - blx, tly - bly));
    if (highlight) {
      M(ap, tlx, tly);
      L(ap, trx, try_);
      L(ap, brx, bry);
      L(ap, blx, bly);
      ap.push('h f');
      continue;
    }
    const lw = Math.max(0.6, height * 0.07);
    ap.push(`${num(lw)} w`, '0 J');
    ap.pad = Math.max(ap.pad, lw);
    if (o.markup === 'underline') {
      M(ap, blx, bly + lw);
      L(ap, brx, bry + lw);
      ap.push('S');
    } else if (o.markup === 'strike') {
      M(ap, (tlx + blx) / 2, (tly + bly) / 2);
      L(ap, (trx + brx) / 2, (try_ + bry) / 2);
      ap.push('S');
    } else {
      // squiggly along the bottom edge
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
      M(ap, blx + nx * amp, bly + ny * amp);
      for (let i = 1; i <= n; i++) {
        const t = (i * len) / n;
        const side = i % 2 === 1 ? -1 : 1;
        L(ap, blx + ux * t + nx * amp * side, bly + uy * t + ny * amp * side);
      }
      ap.push('S');
    }
  }
  return ap.isEmpty ? null : ap;
}

// ---------------------------------------------------------------------------------------
// whiteout / redact
// ---------------------------------------------------------------------------------------

export function whiteoutAppearance(o: WhiteoutObject): Appearance {
  const c = opaque(parseColor(o.color)) ?? { r: 1, g: 1, b: 1, a: 1 };
  const ap = new Appearance();
  setAlpha(ap, o.opacity, c, c);
  ap.push(rg(c));
  rectPath(ap, -o.w / 2, -o.h / 2, o.w / 2, o.h / 2);
  ap.push('f');
  return ap;
}

export function redactAppearance(o: RedactObject, ctx: BuildCtx): Appearance {
  const c = opaque(parseColor(o.fill)) ?? { r: 0, g: 0, b: 0, a: 1 };
  const ap = new Appearance();
  setAlpha(ap, 1, c, c); // redaction boxes are always opaque
  ap.push(rg(c));
  rectPath(ap, -o.w / 2, -o.h / 2, o.w / 2, o.h / 2);
  ap.push('f');
  if (o.overlayText) {
    const font = ctx.fonts.get('Helvetica', true, false);
    const text = ctx.fonts.sanitize(font, o.overlayText);
    const size = Math.max(4, Math.min(o.h * 0.6, 14));
    const tw = font.widthOfTextAtSize(text, size);
    const fg = luminance(c) < 0.5 ? '1 1 1 rg' : '0 0 0 rg';
    ap.push(
      'BT',
      `/${ap.fontName(font)} ${num(size)} Tf`,
      fg,
      `${num(-tw / 2)} ${num(-size * 0.35)} Td`,
      `${font.encodeText(text).toString()} Tj`,
      'ET',
    );
  }
  return ap;
}

// ---------------------------------------------------------------------------------------
// images, signatures, stamps, notes
// ---------------------------------------------------------------------------------------

export function imageAppearance(w: number, h: number, opacity: number, img: PDFImage): Appearance {
  const ap = new Appearance();
  ap.fillAlpha = ap.strokeAlpha = opacity;
  ap.expandRect(-w / 2, -h / 2, w / 2, h / 2);
  ap.push('q', `${num(w)} 0 0 ${num(h)} ${num(-w / 2)} ${num(-h / 2)} cm`, `/${ap.imageName(img)} Do`, 'Q');
  return ap;
}

export function stampAppearance(o: StampObject, ctx: BuildCtx): Appearance {
  const color = opaque(parseColor(o.color)) ?? { r: 0.8, g: 0, b: 0, a: 1 };
  const ap = new Appearance();
  setAlpha(ap, o.opacity, color, color);
  const bw = Math.max(1.5, Math.min(o.w, o.h) * 0.06);
  ap.push(RG(color), rg(color), `${num(bw)} w`, '1 j');
  ap.pad = bw / 2;
  roundRectPath(ap, -o.w / 2 + bw / 2, -o.h / 2 + bw / 2, o.w / 2 - bw / 2, o.h / 2 - bw / 2, Math.min(o.w, o.h) * 0.18);
  ap.push('S');
  const font = ctx.fonts.get('Helvetica', true, false);
  const text = ctx.fonts.sanitize(font, o.label.toUpperCase());
  if (text) {
    const w1 = font.widthOfTextAtSize(text, 1) || 1;
    const size = Math.max(4, Math.min(o.h * 0.5, (o.w - bw * 4) / w1));
    const tw = w1 * size;
    ap.push(
      'BT',
      `/${ap.fontName(font)} ${num(size)} Tf`,
      `${num(-tw / 2)} ${num(-size * 0.35)} Td`,
      `${font.encodeText(text).toString()} Tj`,
      'ET',
    );
  }
  return ap;
}

export function noteAppearance(o: NoteObject, frame: Frame): Appearance {
  void frame;
  const color = opaque(parseColor(o.color)) ?? { r: 1, g: 0.85, b: 0.2, a: 1 };
  const s = Math.min(o.w, o.h) > 0 ? Math.min(o.w, o.h) : 20;
  const h = s / 2;
  const ap = new Appearance();
  setAlpha(ap, o.opacity, color, color);
  ap.push(rg(color), '0.35 0.3 0.05 RG', `${num(Math.max(0.5, s * 0.05))} w`);
  ap.pad = s * 0.05;
  roundRectPath(ap, -h, -h, h, h, s * 0.15);
  ap.push('B', '0.2 0.17 0.03 RG', `${num(Math.max(0.5, s * 0.05))} w`);
  for (const f of [0.25, 0, -0.25]) {
    M(ap, -h * 0.6, h * f);
    L(ap, h * 0.6, h * f);
  }
  ap.push('S');
  return ap;
}

// ---------------------------------------------------------------------------------------
// text boxes
// ---------------------------------------------------------------------------------------

interface Seg {
  run: TextRun;
  text: string;
  size: number; // effective size (after super/sub scaling)
  rise: number;
  width: number;
  isSpace: boolean;
}
interface Line {
  segs: Seg[];
  hardEnd: boolean;
}

export function textFontKeys(o: TextObject): FontKey[] {
  return o.runs.map((r) => ({ family: r.fontFamily, bold: r.bold, italic: r.italic }));
}

export function textAppearance(o: TextObject, ctx: BuildCtx): Appearance | null {
  const ap = new Appearance();
  const bg = opaque(parseColor(o.background));
  const border = o.border && o.border.width > 0 ? opaque(parseColor(o.border.color)) : null;
  setAlpha(ap, o.opacity, bg, border);
  const hw = o.w / 2;
  const hh = o.h / 2;
  ap.expandRect(-hw, -hh, hw, hh);
  if (bg) {
    ap.push('q', rg(bg));
    rectPath(ap, -hw, -hh, hw, hh);
    ap.push('f', 'Q');
  }
  if (border && o.border) {
    const bw = o.border.width;
    ap.push('q', RG(border), `${num(bw)} w`);
    rectPath(ap, -hw + bw / 2, -hh + bw / 2, hw - bw / 2, hh - bw / 2);
    ap.push('S', 'Q');
    ap.pad = Math.max(ap.pad, bw / 2);
  }

  const pad = o.padding ?? 0;
  const avail = Math.max(1, o.w - pad * 2);
  const lhMul = o.lineHeight > 0 ? o.lineHeight : 1.2;

  const measure = (run: TextRun, text: string): Seg => {
    const font = ctx.fonts.get(run.fontFamily, run.bold, run.italic);
    const clean = ctx.fonts.sanitize(font, text);
    const scripted = run.script !== 'normal';
    const size = scripted ? run.fontSize * 0.65 : run.fontSize;
    const rise = run.script === 'super' ? run.fontSize * 0.35 : run.script === 'sub' ? -run.fontSize * 0.15 : 0;
    const width = font.widthOfTextAtSize(clean, size) + run.letterSpacing * [...clean].length;
    return { run, text: clean, size, rise, width, isSpace: /^\s+$/.test(clean) };
  };

  // Greedy word wrap.
  const lines: Line[] = [];
  let cur: Line = { segs: [], hardEnd: false };
  let curW = 0;
  const flush = (hard: boolean): void => {
    while (cur.segs.length && cur.segs[cur.segs.length - 1]!.isSpace) cur.segs.pop();
    cur.hardEnd = hard;
    lines.push(cur);
    cur = { segs: [], hardEnd: false };
    curW = 0;
  };
  for (const run of o.runs) {
    const paragraphs = run.text.replace(/\r\n?/g, '\n').split('\n');
    paragraphs.forEach((para, pi) => {
      if (pi > 0) flush(true);
      for (const tok of para.match(/\s+|\S+/g) ?? []) {
        const token = tok.replace(/\t/g, '  ');
        let seg = measure(run, token);
        if (seg.isSpace) {
          if (cur.segs.length === 0) continue; // no leading space after a wrap
          cur.segs.push(seg);
          curW += seg.width;
          continue;
        }
        if (curW + seg.width > avail && cur.segs.length) flush(false);
        // break over-long words by character
        while (seg.width > avail && [...seg.text].length > 1) {
          const chars = [...seg.text];
          let n = chars.length - 1;
          while (n > 1 && measure(run, chars.slice(0, n).join('')).width > avail) n--;
          const head = measure(run, chars.slice(0, n).join(''));
          cur.segs.push(head);
          curW += head.width;
          flush(false);
          seg = measure(run, chars.slice(n).join(''));
        }
        cur.segs.push(seg);
        curW += seg.width;
      }
    });
  }
  if (cur.segs.length || lines.length === 0) flush(true);

  const firstRun = o.runs[0];
  const defaultSize = firstRun?.fontSize ?? 12;
  let cursorTop = hh - pad;
  for (const line of lines) {
    const segsForSize = line.segs.filter((s) => !s.isSpace);
    const lineSize = Math.max(
      segsForSize.length ? Math.max(...segsForSize.map((s) => s.run.fontSize)) : defaultSize,
      1,
    );
    const lh = lineSize * lhMul;
    const baseline = cursorTop - (lh - lineSize) / 2 - lineSize * 0.78;
    cursorTop -= lh;

    let width = line.segs.reduce((a, s) => a + s.width, 0);
    let extraPerSpace = 0;
    const spaces = line.segs.filter((s) => s.isSpace).length;
    if (o.align === 'justify' && !line.hardEnd && spaces > 0 && width < avail) {
      extraPerSpace = (avail - width) / spaces;
      width = avail;
    }
    let x =
      o.align === 'center' ? -hw + pad + (avail - width) / 2 : o.align === 'right' ? hw - pad - width : -hw + pad;
    ap.expand(x, baseline - lineSize * 0.25);
    for (const seg of line.segs) {
      const run = seg.run;
      const col = opaque(parseColor(run.color)) ?? { r: 0, g: 0, b: 0, a: 1 };
      const segW = seg.width + (seg.isSpace ? extraPerSpace : 0);
      const y = baseline + seg.rise;
      if (!seg.isSpace && seg.text) {
        const font = ctx.fonts.get(run.fontFamily, run.bold, run.italic);
        ap.push(
          'BT',
          `/${ap.fontName(font)} ${num(seg.size)} Tf`,
          rg(col),
          `${num(run.letterSpacing)} Tc`,
          `${num(x)} ${num(y)} Td`,
          `${font.encodeText(seg.text).toString()} Tj`,
          'ET',
        );
      }
      if ((run.underline || run.strike) && segW > 0) {
        const t = Math.max(0.5, seg.size * 0.06);
        ap.push('q', RG(col), `${num(t)} w`);
        if (run.underline) {
          ap.push(`${num(x)} ${num(y - seg.size * 0.12)} m ${num(x + segW)} ${num(y - seg.size * 0.12)} l S`);
        }
        if (run.strike) {
          ap.push(`${num(x)} ${num(y + seg.size * 0.3)} m ${num(x + segW)} ${num(y + seg.size * 0.3)} l S`);
        }
        ap.push('Q');
      }
      x += segW;
    }
  }
  return ap;
}

// ---------------------------------------------------------------------------------------
// prepass helpers
// ---------------------------------------------------------------------------------------

export function fontKeysFor(o: EditorObject): FontKey[] {
  switch (o.type) {
    case 'text':
      return textFontKeys(o);
    case 'stamp':
      return o.dataUrl ? [] : [{ family: 'Helvetica', bold: true, italic: false }];
    case 'redact':
      return o.overlayText ? [{ family: 'Helvetica', bold: true, italic: false }] : [];
    default:
      return [];
  }
}

export function imageUrlFor(o: EditorObject): string | null {
  if (o.type === 'image') return o.dataUrl;
  if (o.type === 'stamp') return o.dataUrl ?? null;
  if (o.type === 'signature' && !o.ink?.length) return o.dataUrl ?? null;
  return null;
}

export function signatureInk(o: SignatureObject): Parameters<typeof inkAppearance>[0] | null {
  return o.ink && o.ink.length ? o.ink : null;
}
