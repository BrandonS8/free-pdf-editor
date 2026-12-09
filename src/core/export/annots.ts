import { PDFHexString, PDFName, PDFString } from '@cantoo/pdf-lib';
import type { PDFDict, PDFDocument, PDFRef } from '@cantoo/pdf-lib';
import { parseColor } from '../color';
import { safeUrl } from '../url';
import type {
  EditorObject,
  InkObject,
  LinkObject,
  MarkupObject,
  NoteObject,
  ShapeObject,
  SignatureObject,
  StampObject,
} from '../../model/types';
import type { Bbox, Frame } from './appearance';
import { quadCorners, shapeEndpoints } from './appearances';

/** Key under which we keep the full editor object (flate stream, JSON) on our annotations. */
export const FPE_KEY = 'FPE_Obj';

const colorArr = (c: string | null | undefined, fallback: [number, number, number]): number[] => {
  const p = parseColor(c);
  return p ? [p.r, p.g, p.b] : fallback;
};

const flat = (pts: [number, number][]): number[] => pts.flatMap((p) => [p[0], p[1]]);

export interface AnnotCtx {
  pdfDoc: PDFDocument;
  frame: Frame;
  embedState: boolean;
}

/** Object types that can be written as a real annotation when flatten is off. */
export function hasAnnotationForm(o: EditorObject): boolean {
  switch (o.type) {
    case 'ink':
    case 'shape':
    case 'markup':
    case 'note':
      return true;
    case 'stamp':
      return !o.dataUrl;
    default:
      return false;
  }
}

function base(
  ctx: AnnotCtx,
  o: EditorObject,
  subtype: string,
  ap: { ref: PDFRef; bbox: Bbox } | null,
): Record<string, unknown> {
  const d: Record<string, unknown> = {
    Type: 'Annot',
    Subtype: subtype,
    F: 4,
    NM: PDFString.of(o.id),
  };
  if (ap) {
    d['Rect'] = ap.bbox;
    d['AP'] = { N: ap.ref };
  }
  if (ctx.embedState) {
    d[FPE_KEY] = ctx.pdfDoc.context.register(ctx.pdfDoc.context.flateStream(JSON.stringify(o)));
  }
  return d;
}

const border = (w: number, dash?: number[] | null): Record<string, unknown> => {
  const bs: Record<string, unknown> = { Type: 'Border', W: w, S: 'S' };
  if (dash && dash.length && dash.some((v) => v > 0)) {
    bs['S'] = 'D';
    bs['D'] = dash;
  }
  return bs;
};

/**
 * Build the annotation dictionary for `o` (not yet registered). The appearance stream is
 * supplied by the caller so annotation and flattened rendering match exactly.
 */
export function buildAnnotation(
  ctx: AnnotCtx,
  o: EditorObject,
  ap: { ref: PDFRef; bbox: Bbox },
): PDFDict | null {
  const { frame, pdfDoc } = ctx;
  const mk = (d: Record<string, unknown>): PDFDict => pdfDoc.context.obj(d as never) as unknown as PDFDict;
  switch (o.type) {
    case 'ink':
      return mk(inkAnnot(ctx, o, o.points, o.color, o.width, ap));
    case 'signature': {
      const sig: SignatureObject = o;
      return mk(inkAnnot(ctx, sig, sig.ink ?? [], sig.color, 2.5, ap));
    }
    case 'shape':
      return mk(shapeAnnot(ctx, o, ap));
    case 'markup': {
      const m: MarkupObject = o;
      const sub = { highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut', squiggly: 'Squiggly' }[m.markup];
      const d = base(ctx, o, sub, ap);
      d['C'] = colorArr(m.color, [1, 1, 0]);
      d['Contents'] = PDFHexString.fromText(m.comment ?? '');
      if (m.author) d['T'] = PDFHexString.fromText(m.author);
      d['QuadPoints'] = m.quads.flatMap((q) => {
        const { tl, tr, br, bl } = quadCorners(q);
        return flat([frame.modelToPage(tl), frame.modelToPage(tr), frame.modelToPage(bl), frame.modelToPage(br)]);
      });
      return mk(d);
    }
    case 'note': {
      const n: NoteObject = o;
      const d = base(ctx, o, 'Text', ap);
      d['C'] = colorArr(n.color, [1, 0.85, 0.2]);
      d['Contents'] = PDFHexString.fromText(n.text);
      d['T'] = PDFHexString.fromText(n.author);
      d['Name'] = 'Note';
      d['Open'] = false;
      d['F'] = 28; // print + no zoom + no rotate
      return mk(d);
    }
    case 'stamp': {
      const s: StampObject = o;
      const d = base(ctx, o, 'Stamp', ap);
      d['Name'] = 'Draft';
      d['Contents'] = PDFHexString.fromText(s.label);
      d['C'] = colorArr(s.color, [0.8, 0, 0]);
      return mk(d);
    }
    default:
      return null;
  }
}

function inkAnnot(
  ctx: AnnotCtx,
  o: EditorObject,
  strokes: InkObject['points'],
  color: string,
  width: number,
  ap: { ref: PDFRef; bbox: Bbox },
): Record<string, unknown> {
  const d = base(ctx, o, 'Ink', ap);
  d['C'] = colorArr(color, [0, 0, 0]);
  d['BS'] = border(width);
  d['InkList'] = strokes.map((s) => flat(s.map((p) => ctx.frame.modelToPage(p))));
  return d;
}

function shapeAnnot(ctx: AnnotCtx, o: ShapeObject, ap: { ref: PDFRef; bbox: Bbox }): Record<string, unknown> {
  const { frame } = ctx;
  const stroke = colorArr(o.stroke, [0, 0, 0]);
  const fill = o.fill ? parseColor(o.fill) : null;
  let d: Record<string, unknown>;
  switch (o.shape) {
    case 'rect':
    case 'roundRect':
      d = base(ctx, o, 'Square', ap);
      break;
    case 'ellipse':
      d = base(ctx, o, 'Circle', ap);
      break;
    case 'line':
    case 'arrow':
    case 'doubleArrow': {
      d = base(ctx, o, 'Line', ap);
      const [a, b] = shapeEndpoints(o);
      d['L'] = flat([frame.modelToPage(a), frame.modelToPage(b)]);
      d['LE'] = [o.shape === 'doubleArrow' ? 'ClosedArrow' : 'None', o.shape === 'line' ? 'None' : 'ClosedArrow'];
      break;
    }
    case 'polygon':
    case 'polyline': {
      d = base(ctx, o, o.shape === 'polygon' ? 'Polygon' : 'PolyLine', ap);
      d['Vertices'] = flat((o.points ?? []).map((p) => frame.modelToPage(p)));
      break;
    }
    case 'cloud': {
      d = base(ctx, o, 'Polygon', ap);
      const hw = o.w / 2;
      const hh = o.h / 2;
      d['Vertices'] = flat([frame.page(-hw, -hh), frame.page(hw, -hh), frame.page(hw, hh), frame.page(-hw, hh)]);
      d['BE'] = { S: 'C', I: 1 };
      break;
    }
    case 'callout': {
      d = base(ctx, o, 'FreeText', ap);
      d['DA'] = PDFString.of('0 0 0 rg /Helv 12 Tf');
      d['Contents'] = PDFHexString.fromText('');
      d['IT'] = 'FreeTextCallout';
      const tip = o.points?.[0];
      if (tip) {
        const [tx, ty] = frame.local(tip);
        const t = Math.min(o.w / 2 / Math.max(Math.abs(tx), 1e-6), o.h / 2 / Math.max(Math.abs(ty), 1e-6));
        d['CL'] = flat([frame.page(tx * Math.min(t, 1), ty * Math.min(t, 1)), frame.modelToPage(tip)]);
      }
      break;
    }
  }
  d['C'] = stroke;
  if (fill && fill.a > 0 && o.shape !== 'line' && o.shape !== 'arrow' && o.shape !== 'doubleArrow' && o.shape !== 'polyline') {
    d['IC'] = [fill.r, fill.g, fill.b];
  }
  d['BS'] = border(o.strokeWidth, o.dash);
  return d;
}

/** Link annotation (always an annotation, regardless of flatten). */
export function buildLink(
  ctx: AnnotCtx,
  o: LinkObject,
  pageRefs: PDFRef[],
  warnings: string[],
): PDFDict | null {
  const { pdfDoc, frame } = ctx;
  const hw = o.w / 2;
  const hh = o.h / 2;
  const corners = [frame.page(-hw, -hh), frame.page(hw, -hh), frame.page(hw, hh), frame.page(-hw, hh)];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const d = base(ctx, o, 'Link', null);
  d['Rect'] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  d['Border'] = [0, 0, 0];
  if (o.url) {
    const url = safeUrl(o.url);
    if (!url) {
      warnings.push('A link with an unsupported address (only http, https and mailto are allowed) was skipped.');
      return null;
    }
    d['A'] = { S: 'URI', URI: PDFString.of(url.replace(/[^\x20-\x7e]/g, '')) };
  } else if (o.page !== undefined) {
    const target = pageRefs[o.page];
    if (!target) {
      warnings.push(`A link points to page ${o.page + 1}, which does not exist; it was skipped.`);
      return null;
    }
    d['A'] = { S: 'GoTo', D: [target, PDFName.of('XYZ'), null, null, null] };
  } else return null;
  return (pdfDoc.context.obj(d as never) as unknown as PDFDict);
}

/** Reply annotations for a note (Text annotations pointing at the parent via /IRT). */
export function buildReplies(ctx: AnnotCtx, o: { replies?: NoteObject['replies'] }, parent: PDFRef, rect: Bbox): PDFDict[] {
  return (o.replies ?? []).map((r) => {
    const d: Record<string, unknown> = {
      Type: 'Annot',
      Subtype: 'Text',
      F: 4,
      Rect: rect,
      IRT: parent,
      RT: 'R',
      Name: 'Note',
      Contents: PDFHexString.fromText(r.text),
      T: PDFHexString.fromText(r.author),
      NM: PDFString.of(r.id),
    };
    return ctx.pdfDoc.context.obj(d as never) as unknown as PDFDict;
  });
}
