/**
 * Content-stream interpreter: walks the operators of a page (recursing into Form XObjects) and
 * reports text runs (with glyph-level boxes), image placements and painted paths, all in PDF user
 * space (y-up) with stream/op coordinates so an editor can splice the source back.
 */
import { PDFArray, PDFRef, PDFStream } from '@cantoo/pdf-lib';
import type { PDFContext, PDFDocument, PDFObject, PDFDict } from '@cantoo/pdf-lib';
import { loadFont } from './fonts';
import type { FontInfo } from './fonts';
import { tokenize } from './tokenizer';
import type { Op, Operand } from './tokenizer';
import {
  IDENTITY,
  N,
  apply,
  asDict,
  dictGet,
  lookup,
  mul,
  nameOf,
  numArray,
  numOf,
  rectOfPoints,
  streamBytes,
  transformRect,
  unionRect,
} from './pdfutil';
import type { M, Rect } from './pdfutil';

export interface StreamUnit {
  /** '' for the page itself, else slash-joined XObject resource names, e.g. 'Fm0/Fm3'. */
  key: string;
  ops: Op[];
  bytes: Uint8Array;
  resources: PDFDict | undefined;
  /** Form XObject reference (undefined for the page). */
  ref?: PDFRef;
  /** For the page: the refs of its content streams. */
  contentRefs?: PDFRef[];
  parentKey?: string;
  nameInParent?: string;
  /** How many times this unit is executed while rendering the page. */
  invocations: number;
}

export interface TextGlyph {
  code: number;
  len: number;
  /** Byte offset into the run's concatenated string bytes. */
  offset: number;
  /** Which operand of the TJ array (0 for Tj) the glyph's bytes come from, and the offset inside it. */
  elem: number;
  elemOffset: number;
  unicode: string;
  /** Glyph width in 1/1000 em. */
  width: number;
  /** Total advance in 1/1000 em including Tc/Tw (the amount a TJ number must replicate). */
  adv: number;
  bbox: Rect;
}

export interface TextRun {
  id: number;
  streamKey: string;
  opIndex: number;
  op: string;
  fontResourceName: string;
  fontRef?: PDFRef;
  font: FontInfo;
  fontSize: number;
  /** Text render matrix at the first glyph (maps 1-em glyph space to user space). */
  matrix: M;
  bbox: Rect;
  glyphs: TextGlyph[];
  text: string;
  bytes: Uint8Array;
  charSpace: number;
  wordSpace: number;
  hScale: number;
  rise: number;
  renderMode: number;
  /** Baseline start point and total advance vector (user space). */
  origin: [number, number];
  end: [number, number];
  /** True when the run's stream is executed more than once on the page. */
  shared: boolean;
}

export interface ImagePlacement {
  streamKey: string;
  opIndex: number;
  kind: 'xobject' | 'inline';
  resourceName?: string;
  ref?: PDFRef;
  bbox: Rect;
  matrix: M;
}

export interface PathPaint {
  streamKey: string;
  /** First path-construction op and the painting op (inclusive). */
  startOp: number;
  endOp: number;
  bbox: Rect;
  fill: boolean;
  stroke: boolean;
  /** Path also set the clip (W / W*): never removable. */
  clip: boolean;
  /** Range [startOp, endOp] contains only path ops, so it can be cut out. */
  clean: boolean;
}

export interface PageAnalysis {
  pageIndex: number;
  units: Map<string, StreamUnit>;
  runs: TextRun[];
  images: ImagePlacement[];
  paths: PathPaint[];
}

function inheritedAttr(ctx: PDFContext, node: PDFDict, key: string): PDFObject | undefined {
  let cur: PDFDict | undefined = node;
  for (let i = 0; i < 32 && cur; i++) {
    const v = cur.get(N(key));
    if (v) return lookup(ctx, v);
    cur = asDict(lookup(ctx, cur.get(N('Parent'))));
  }
  return undefined;
}

export function pageContentRefs(
  pdfDoc: PDFDocument,
  pageIndex: number,
): { refs: PDFRef[]; streams: PDFObject[] } {
  const ctx = pdfDoc.context;
  const node = pdfDoc.getPage(pageIndex).node;
  const raw = node.get(N('Contents'));
  const refs: PDFRef[] = [];
  const streams: PDFObject[] = [];
  const add = (o: PDFObject | undefined): void => {
    const s = lookup(ctx, o);
    if (s instanceof PDFStream) {
      if (o instanceof PDFRef) refs.push(o);
      streams.push(s);
    }
  };
  const top = lookup(ctx, raw);
  if (top instanceof PDFArray) for (let i = 0; i < top.size(); i++) add(top.get(i));
  else add(raw);
  return { refs, streams };
}

function concat(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0]!;
  let n = 0;
  for (const p of parts) n += p.length + 1;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
    out[o++] = 10;
  }
  return out;
}

interface GState {
  ctm: M;
  Tc: number;
  Tw: number;
  Th: number;
  TL: number;
  Ts: number;
  Tr: number;
  fontName: string;
  font: FontInfo | undefined;
  fontRef: PDFRef | undefined;
  fontSize: number;
  lineWidth: number;
}

const numAt = (ops: Operand[], i: number, d = 0): number => {
  const o = ops[i];
  return o?.t === 'num' ? o.v : d;
};

export function analyzePage(pdfDoc: PDFDocument, pageIndex: number): PageAnalysis {
  const ctx = pdfDoc.context;
  const node = pdfDoc.getPage(pageIndex).node;
  const { refs, streams } = pageContentRefs(pdfDoc, pageIndex);
  const bytes = concat(streams.map((s) => streamBytes(s)));
  const pageRes = asDict(inheritedAttr(ctx, node, 'Resources'));
  const analysis: PageAnalysis = { pageIndex, units: new Map(), runs: [], images: [], paths: [] };
  const pageUnit: StreamUnit = {
    key: '',
    ops: tokenize(bytes),
    bytes,
    resources: pageRes,
    contentRefs: refs,
    invocations: 1,
  };
  analysis.units.set('', pageUnit);
  const gs0: GState = {
    ctm: IDENTITY,
    Tc: 0,
    Tw: 0,
    Th: 1,
    TL: 0,
    Ts: 0,
    Tr: 0,
    fontName: '',
    font: undefined,
    fontRef: undefined,
    fontSize: 0,
    lineWidth: 1,
  };
  let runId = 0;

  const walk = (unit: StreamUnit, start: GState, stack: Set<string>): void => {
    const gsStack: GState[] = [];
    let gs: GState = { ...start };
    let tm: M = IDENTITY;
    let tlm: M = IDENTITY;
    // path state
    let pathStart = -1;
    let pathPts: Array<[number, number]> = [];
    let pathClean = true;
    let pendingClip = false;
    const res = unit.resources;
    const fontCache = new Map<string, { font?: FontInfo; ref?: PDFRef }>();
    const getFont = (nm: string): { font?: FontInfo; ref?: PDFRef } => {
      let e = fontCache.get(nm);
      if (!e) {
        const fonts = asDict(dictGet(ctx, res, 'Font'));
        const raw = fonts?.get(N(nm));
        e = { font: loadFont(ctx, raw), ref: raw instanceof PDFRef ? raw : undefined };
        fontCache.set(nm, e);
      }
      return e;
    };

    const addPt = (x: number, y: number): void => {
      pathPts.push(apply(gs.ctm, x, y));
    };
    const endPath = (idx: number, fill: boolean, stroke: boolean): void => {
      if (pathStart >= 0 && pathPts.length > 0) {
        let bbox = rectOfPoints(pathPts);
        if (stroke) {
          const sc = Math.sqrt(Math.abs(gs.ctm[0] * gs.ctm[3] - gs.ctm[1] * gs.ctm[2])) || 1;
          const pad = (gs.lineWidth * sc) / 2;
          bbox = { x: bbox.x - pad, y: bbox.y - pad, w: bbox.w + 2 * pad, h: bbox.h + 2 * pad };
        }
        if (fill || stroke) {
          analysis.paths.push({
            streamKey: unit.key,
            startOp: pathStart,
            endOp: idx,
            bbox,
            fill,
            stroke,
            clip: pendingClip,
            clean: pathClean,
          });
        }
      }
      pathStart = -1;
      pathPts = [];
      pathClean = true;
      pendingClip = false;
    };
    const noteOther = (): void => {
      if (pathStart >= 0) pathClean = false;
    };

    const showText = (idx: number, op: Op, items: Operand[]): void => {
      const font = gs.font;
      if (!font) return;
      const fs = gs.fontSize;
      const glyphs: TextGlyph[] = [];
      const parts: Uint8Array[] = [];
      let total = 0;
      let first: M | undefined;
      let bbox: Rect | undefined;
      const startTm = tm;
      let unicode = '';
      items.forEach((it, elem) => {
        if (it.t === 'num') {
          tm = mul([1, 0, 0, 1, (-it.v / 1000) * fs * gs.Th, 0], tm);
          return;
        }
        if (it.t !== 'str') return;
        parts.push(it.v);
        const base = total;
        total += it.v.length;
        let off = 0;
        for (const g of font.codes(it.v)) {
          const w = font.width(g.code);
          const spacing = gs.Tc + (font.isSpace(g) ? gs.Tw : 0);
          const trm = mul([fs * gs.Th, 0, 0, fs, 0, gs.Ts], mul(tm, gs.ctm));
          if (!first) first = trm;
          const gb = transformRect(trm, {
            x: 0,
            y: font.descent / 1000,
            w: w / 1000,
            h: (font.ascent - font.descent) / 1000,
          });
          const u = font.unicode(g.code);
          glyphs.push({
            code: g.code,
            len: g.len,
            offset: base + off,
            elem,
            elemOffset: off,
            unicode: u,
            width: w,
            adv: w + (fs !== 0 ? (spacing * 1000) / fs : 0),
            bbox: gb,
          });
          unicode += u;
          bbox = unionRect(bbox, gb);
          tm = mul([1, 0, 0, 1, ((w / 1000) * fs + spacing) * gs.Th, 0], tm);
          off += g.len;
        }
      });
      if (!first) return;
      const all = new Uint8Array(total);
      let o = 0;
      for (const p of parts) {
        all.set(p, o);
        o += p.length;
      }
      const m0 = mul([fs * gs.Th, 0, 0, fs, 0, gs.Ts], mul(startTm, gs.ctm));
      const mEnd = mul([fs * gs.Th, 0, 0, fs, 0, gs.Ts], mul(tm, gs.ctm));
      analysis.runs.push({
        id: runId++,
        streamKey: unit.key,
        opIndex: idx,
        op: op.op,
        fontResourceName: gs.fontName,
        fontRef: gs.fontRef,
        font,
        fontSize: fs,
        matrix: first,
        bbox: bbox ?? { x: 0, y: 0, w: 0, h: 0 },
        glyphs,
        text: unicode,
        bytes: all,
        charSpace: gs.Tc,
        wordSpace: gs.Tw,
        hScale: gs.Th,
        rise: gs.Ts,
        renderMode: gs.Tr,
        origin: [m0[4], m0[5]],
        end: [mEnd[4], mEnd[5]],
        shared: false,
      });
    };

    const nextLine = (tx: number, ty: number): void => {
      tlm = mul([1, 0, 0, 1, tx, ty], tlm);
      tm = tlm;
    };

    for (let idx = 0; idx < unit.ops.length; idx++) {
      const op = unit.ops[idx]!;
      const a = op.operands;
      switch (op.op) {
        case 'q':
          gsStack.push({ ...gs });
          break;
        case 'Q':
          if (gsStack.length) gs = gsStack.pop()!;
          break;
        case 'cm':
          if (a.length >= 6)
            gs = {
              ...gs,
              ctm: mul(
                [numAt(a, 0), numAt(a, 1), numAt(a, 2), numAt(a, 3), numAt(a, 4), numAt(a, 5)],
                gs.ctm,
              ),
            };
          break;
        case 'w':
          gs.lineWidth = numAt(a, 0, 1);
          break;
        case 'gs': {
          const nm = a[0]?.t === 'name' ? a[0].v : '';
          const d = asDict(dictGet(ctx, asDict(dictGet(ctx, res, 'ExtGState')), nm));
          const f = dictGet(ctx, d, 'Font');
          if (f instanceof PDFArray && f.size() >= 2) {
            const raw = f.get(0);
            const fi = loadFont(ctx, raw);
            gs.font = fi;
            gs.fontRef = raw instanceof PDFRef ? raw : undefined;
            gs.fontSize = numOf(lookup(ctx, f.get(1)), gs.fontSize);
          }
          const lw = dictGet(ctx, d, 'LW');
          if (lw) gs.lineWidth = numOf(lw, gs.lineWidth);
          break;
        }
        case 'BT':
          tm = IDENTITY;
          tlm = IDENTITY;
          break;
        case 'Tc':
          gs.Tc = numAt(a, 0);
          break;
        case 'Tw':
          gs.Tw = numAt(a, 0);
          break;
        case 'Tz':
          gs.Th = numAt(a, 0, 100) / 100;
          break;
        case 'TL':
          gs.TL = numAt(a, 0);
          break;
        case 'Ts':
          gs.Ts = numAt(a, 0);
          break;
        case 'Tr':
          gs.Tr = numAt(a, 0);
          break;
        case 'Tf': {
          const nm = a[0]?.t === 'name' ? a[0].v : '';
          const f = getFont(nm);
          gs.fontName = nm;
          gs.font = f.font;
          gs.fontRef = f.ref;
          gs.fontSize = numAt(a, 1);
          break;
        }
        case 'Td':
          nextLine(numAt(a, 0), numAt(a, 1));
          break;
        case 'TD':
          gs.TL = -numAt(a, 1);
          nextLine(numAt(a, 0), numAt(a, 1));
          break;
        case 'Tm':
          tm = [numAt(a, 0, 1), numAt(a, 1), numAt(a, 2), numAt(a, 3, 1), numAt(a, 4), numAt(a, 5)];
          tlm = tm;
          break;
        case 'T*':
          nextLine(0, -gs.TL);
          break;
        case 'Tj':
          if (a[0]) showText(idx, op, [a[0]]);
          break;
        case 'TJ':
          if (a[0]?.t === 'arr') showText(idx, op, a[0].v);
          break;
        case "'":
          nextLine(0, -gs.TL);
          if (a[0]) showText(idx, op, [a[0]]);
          break;
        case '"':
          gs.Tw = numAt(a, 0);
          gs.Tc = numAt(a, 1);
          nextLine(0, -gs.TL);
          if (a[2]) showText(idx, op, [a[2]]);
          break;
        // ---- paths
        case 'm':
          if (pathStart < 0) pathStart = idx;
          addPt(numAt(a, 0), numAt(a, 1));
          break;
        case 'l':
          if (pathStart < 0) pathStart = idx;
          addPt(numAt(a, 0), numAt(a, 1));
          break;
        case 'c':
          if (pathStart < 0) pathStart = idx;
          addPt(numAt(a, 0), numAt(a, 1));
          addPt(numAt(a, 2), numAt(a, 3));
          addPt(numAt(a, 4), numAt(a, 5));
          break;
        case 'v':
        case 'y':
          if (pathStart < 0) pathStart = idx;
          addPt(numAt(a, 0), numAt(a, 1));
          addPt(numAt(a, 2), numAt(a, 3));
          break;
        case 're': {
          if (pathStart < 0) pathStart = idx;
          const x = numAt(a, 0);
          const y = numAt(a, 1);
          const w = numAt(a, 2);
          const h = numAt(a, 3);
          addPt(x, y);
          addPt(x + w, y);
          addPt(x + w, y + h);
          addPt(x, y + h);
          break;
        }
        case 'h':
          if (pathStart < 0) pathStart = idx;
          break;
        case 'W':
        case 'W*':
          pendingClip = true;
          break;
        case 'S':
        case 's':
          endPath(idx, false, true);
          break;
        case 'f':
        case 'F':
        case 'f*':
          endPath(idx, true, false);
          break;
        case 'B':
        case 'B*':
        case 'b':
        case 'b*':
          endPath(idx, true, true);
          break;
        case 'n':
          endPath(idx, false, false);
          break;
        case 'BI': {
          noteOther();
          analysis.images.push({
            streamKey: unit.key,
            opIndex: idx,
            kind: 'inline',
            bbox: transformRect(gs.ctm, { x: 0, y: 0, w: 1, h: 1 }),
            matrix: gs.ctm,
          });
          break;
        }
        case 'Do': {
          noteOther();
          const nm = a[0]?.t === 'name' ? a[0].v : '';
          const xo = asDict(dictGet(ctx, res, 'XObject'));
          const raw = xo?.get(N(nm));
          const obj = lookup(ctx, raw);
          if (!(obj instanceof PDFStream)) break;
          const sub = nameOf(dictGet(ctx, obj.dict, 'Subtype'));
          if (sub === 'Image') {
            analysis.images.push({
              streamKey: unit.key,
              opIndex: idx,
              kind: 'xobject',
              resourceName: nm,
              ref: raw instanceof PDFRef ? raw : undefined,
              bbox: transformRect(gs.ctm, { x: 0, y: 0, w: 1, h: 1 }),
              matrix: gs.ctm,
            });
          } else if (sub === 'Form' || obj.dict.has(N('BBox'))) {
            const tag = raw instanceof PDFRef ? raw.tag : `${unit.key}/${nm}`;
            if (stack.has(tag) || stack.size > 12) break;
            const key = unit.key ? `${unit.key}/${nm}` : nm;
            let child = analysis.units.get(key);
            if (child) child.invocations++;
            else {
              const b = streamBytes(obj);
              child = {
                key,
                ops: tokenize(b),
                bytes: b,
                ref: raw instanceof PDFRef ? raw : undefined,
                resources: asDict(dictGet(ctx, obj.dict, 'Resources')) ?? res,
                parentKey: unit.key,
                nameInParent: nm,
                invocations: 1,
              };
              analysis.units.set(key, child);
            }
            const fm = numArray(ctx, obj.dict.get(N('Matrix')));
            const m: M =
              fm && fm.length >= 6 ? [fm[0]!, fm[1]!, fm[2]!, fm[3]!, fm[4]!, fm[5]!] : IDENTITY;
            stack.add(tag);
            walk(child, { ...gs, ctm: mul(m, gs.ctm) }, stack);
            stack.delete(tag);
          }
          break;
        }
        default:
          break;
      }
    }
  };
  walk(pageUnit, gs0, new Set());
  for (const r of analysis.runs) r.shared = (analysis.units.get(r.streamKey)?.invocations ?? 1) > 1;
  return analysis;
}
