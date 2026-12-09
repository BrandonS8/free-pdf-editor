import type { PDFImage } from '@cantoo/pdf-lib';
import { luminance, parseColor } from '../color';
import type { ParsedColor } from '../color';
import type { FontKey, FontManager } from '../fonts';
import type {
  EditorObject,
  InkObject,
  MarkupObject,
  NoteObject,
  RedactObject,
  ShapeObject,
  SignatureObject,
  StampObject,
  TextObject,
  WhiteoutObject,
} from '../../model/types';
import {
  inkPaths,
  isOpenShape,
  markupGeometry,
  noteGeometry,
  rectPath as rectCmds,
  shapeGeometry,
  stampBorder,
  stampLayout,
} from '../shapes';
import type { PathCmd } from '../shapes';
import { vectorPathCmds } from '../shapes/svgPath';
import { layoutText } from '../text/layout';
import { fontManagerMeasurer } from '../text/measure';
import { Appearance, num } from './appearance';
import type { Frame } from './appearance';

// Re-exported for existing importers (annots.ts); the implementations live in core/shapes.
export { quadCorners, shapeEndpoints } from '../shapes';

export interface BuildCtx {
  fonts: FontManager;
  images: Map<string, PDFImage>;
  warnings: string[];
}

const rg = (c: ParsedColor): string => `${num(c.r)} ${num(c.g)} ${num(c.b)} rg`;
const RG = (c: ParsedColor): string => `${num(c.r)} ${num(c.g)} ${num(c.b)} RG`;
const opaque = (c: ParsedColor | null): ParsedColor | null => (c && c.a > 0 ? c : null);

/**
 * Emit shared path commands (object-local, y-down) as PDF operators in the appearance's
 * y-up local space, growing its bounds.
 */
function emit(ap: Appearance, cmds: readonly PathCmd[]): void {
  for (const c of cmds) {
    switch (c[0]) {
      case 'M':
        ap.expand(c[1], -c[2]);
        ap.push(`${num(c[1])} ${num(-c[2])} m`);
        break;
      case 'L':
        ap.expand(c[1], -c[2]);
        ap.push(`${num(c[1])} ${num(-c[2])} l`);
        break;
      case 'C':
        ap.expand(c[1], -c[2]);
        ap.expand(c[3], -c[4]);
        ap.expand(c[5], -c[6]);
        ap.push(`${num(c[1])} ${num(-c[2])} ${num(c[3])} ${num(-c[4])} ${num(c[5])} ${num(-c[6])} c`);
        break;
      case 'Z':
        ap.push('h');
        break;
    }
  }
}

const rectPath = (ap: Appearance, x0: number, y0: number, x1: number, y1: number): void =>
  emit(ap, rectCmds(x0, y0, x1, y1));

/**
 * Opacity is baked into the appearance stream (ExtGState ca/CA). Annotation dictionaries do
 * NOT also write /CA, otherwise viewers that honour both would apply it twice.
 */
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
  for (const path of inkPaths(strokes, width, mode, frame.cx, frame.cy)) {
    emit(ap, path);
    ap.push('f');
  }
  return ap.isEmpty ? null : ap;
}

/** Vector (typed) signature: the same outline the overlay draws, filled with the signature colour. */
export function signatureVectorAppearance(o: SignatureObject): Appearance | null {
  if (!o.svgPath || !o.viewBox) return null;
  const color = opaque(parseColor(o.color)) ?? { r: 0, g: 0, b: 0, a: 1 };
  const ap = new Appearance();
  setAlpha(ap, o.opacity, color, color);
  ap.push(rg(color));
  emit(ap, vectorPathCmds(o.svgPath, o.viewBox, o.w, o.h));
  ap.push('f');
  return ap.isEmpty ? null : ap;
}

// ---------------------------------------------------------------------------------------
// shapes
// ---------------------------------------------------------------------------------------

export function shapeAppearance(o: ShapeObject, _frame: Frame): Appearance | null {
  const ap = new Appearance();
  const hasStroke = o.strokeWidth > 0;
  const stroke = hasStroke ? opaque(parseColor(o.stroke)) : null;
  const fill = isOpenShape(o.shape) ? null : opaque(parseColor(o.fill));
  setAlpha(ap, o.opacity, fill, stroke);
  strokeSetup(ap, stroke, o.strokeWidth, o.dash);
  if (fill) ap.push(rg(fill));
  const geom = shapeGeometry(o);
  if (!geom) return null;
  for (const p of geom.fillStroke) {
    emit(ap, p);
    ap.push(fill && stroke ? 'B' : fill ? 'f' : stroke ? 'S' : 'n');
  }
  if (stroke) {
    for (const p of geom.strokeOnly) {
      emit(ap, p);
      ap.push('S');
    }
    for (const p of geom.heads) {
      ap.push('q', rg(stroke));
      emit(ap, p);
      ap.push('f', 'Q');
    }
  }
  return ap.isEmpty ? null : ap;
}

// ---------------------------------------------------------------------------------------
// markup
// ---------------------------------------------------------------------------------------

export function markupAppearance(o: MarkupObject, frame: Frame): Appearance | null {
  const color = opaque(parseColor(o.color)) ?? { r: 1, g: 1, b: 0, a: 1 };
  const ap = new Appearance();
  const highlight = o.markup === 'highlight';
  ap.multiply = highlight;
  setAlpha(ap, o.opacity, color, color);
  ap.push(highlight ? rg(color) : RG(color));
  const geom = markupGeometry(o.markup, o.quads, frame.cx, frame.cy);
  for (const p of geom.fills) {
    emit(ap, p);
    ap.push('f');
  }
  for (const s of geom.strokes) {
    ap.push(`${num(s.width)} w`, '0 J');
    ap.pad = Math.max(ap.pad, s.width);
    emit(ap, s.cmds);
    ap.push('S');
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
  const border = stampBorder(o.w, o.h, o.preset);
  ap.push(RG(color), rg(color), `${num(border.bw)} w`, '1 j');
  ap.pad = border.bw / 2;
  emit(ap, border.cmds);
  ap.push('S');
  const font = ctx.fonts.get('Helvetica', true, false);
  const text = ctx.fonts.sanitize(font, o.label.toUpperCase());
  const subFont = o.subtitle ? ctx.fonts.get('Helvetica', false, false) : null;
  const subText = subFont && o.subtitle ? ctx.fonts.sanitize(subFont, o.subtitle) : '';
  const w1 = text ? font.widthOfTextAtSize(text, 1) || 1 : 1;
  const sw1 = subFont && subText ? subFont.widthOfTextAtSize(subText, 1) || 1 : 1;
  const lay = stampLayout(o.w, o.h, border.bw, w1, sw1, !!subText);
  if (text) {
    const tw = w1 * lay.labelSize;
    ap.push(
      'BT',
      `/${ap.fontName(font)} ${num(lay.labelSize)} Tf`,
      `${num(-tw / 2)} ${num(-lay.labelY)} Td`,
      `${font.encodeText(text).toString()} Tj`,
      'ET',
    );
  }
  if (subFont && subText) {
    const tw = sw1 * lay.subSize;
    ap.push(
      'BT',
      `/${ap.fontName(subFont)} ${num(lay.subSize)} Tf`,
      `${num(-tw / 2)} ${num(-lay.subY)} Td`,
      `${subFont.encodeText(subText).toString()} Tj`,
      'ET',
    );
  }
  return ap;
}

export function noteAppearance(o: NoteObject, frame: Frame): Appearance {
  void frame;
  const color = opaque(parseColor(o.color)) ?? { r: 1, g: 0.85, b: 0.2, a: 1 };
  const g = noteGeometry(o.w, o.h);
  const ap = new Appearance();
  setAlpha(ap, o.opacity, color, color);
  ap.push(rg(color), '0.35 0.3 0.05 RG', `${num(g.lineWidth)} w`);
  ap.pad = g.size * 0.05;
  emit(ap, g.box);
  ap.push('B', '0.2 0.17 0.03 RG', `${num(g.lineWidth)} w`);
  for (const l of g.lines) emit(ap, l);
  ap.push('S');
  return ap;
}

// ---------------------------------------------------------------------------------------
// text boxes
// ---------------------------------------------------------------------------------------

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

  // Line breaking / alignment come from the shared layout (also used by the on-screen renderer).
  const layout = layoutText(o, fontManagerMeasurer(ctx.fonts));
  for (const line of layout.lines) {
    const baseline = hh - line.baseline; // layout is y-down from the box top; local space is y-up
    const sized = line.segs.filter((s) => !s.isSpace);
    const lineSize = Math.max(...sized.map((s) => s.size), 1);
    ap.expand(-hw + line.x, baseline - lineSize * 0.25);
    for (const seg of line.segs) {
      const run = seg.run;
      const col = opaque(parseColor(run.color)) ?? { r: 0, g: 0, b: 0, a: 1 };
      const x = -hw + seg.x;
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
      if ((run.underline || run.strike) && seg.width > 0) {
        const t = Math.max(0.5, seg.size * 0.06);
        ap.push('q', RG(col), `${num(t)} w`);
        if (run.underline) {
          ap.push(`${num(x)} ${num(y - seg.size * 0.12)} m ${num(x + seg.width)} ${num(y - seg.size * 0.12)} l S`);
        }
        if (run.strike) {
          ap.push(`${num(x)} ${num(y + seg.size * 0.3)} m ${num(x + seg.width)} ${num(y + seg.size * 0.3)} l S`);
        }
        ap.push('Q');
      }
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
      return o.dataUrl
        ? []
        : [
            { family: 'Helvetica', bold: true, italic: false },
            ...(o.subtitle ? [{ family: 'Helvetica', bold: false, italic: false }] : []),
          ];
    case 'redact':
      return o.overlayText ? [{ family: 'Helvetica', bold: true, italic: false }] : [];
    default:
      return [];
  }
}

export function imageUrlFor(o: EditorObject): string | null {
  if (o.type === 'image') return o.dataUrl;
  if (o.type === 'stamp') return o.dataUrl ?? null;
  if (o.type === 'signature' && !o.ink?.length && !o.svgPath) return o.dataUrl ?? null;
  return null;
}

export function signatureInk(o: SignatureObject): Parameters<typeof inkAppearance>[0] | null {
  return o.ink && o.ink.length ? o.ink : null;
}
