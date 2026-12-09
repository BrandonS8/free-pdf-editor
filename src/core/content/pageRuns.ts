/**
 * Text runs / lines of a page in the app's model coordinates (points, y-down, origin at the top-left
 * of the unrotated CropBox) so the UI can place click targets for "Edit text".
 */
import { PDFDocument } from '@cantoo/pdf-lib';
import { analyzePage } from './interpreter';
import type { PageAnalysis, TextRun } from './interpreter';
import type { Rect } from './pdfutil';

export interface ModelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ModelGlyph extends ModelBox {
  text: string;
}

export interface ModelTextRun extends ModelBox {
  id: number;
  /** '' = page content, else Form XObject path (see StreamUnit.key). */
  streamKey: string;
  opIndex: number;
  text: string;
  /** Baseline start in model coordinates. */
  baseline: { x: number; y: number };
  /** Rotation in degrees, clockwise on screen (0 for normal horizontal text). */
  angle: number;
  fontSize: number;
  fontName: string;
  baseFont: string;
  fontFamily: 'Helvetica' | 'Times New Roman' | 'Courier';
  bold: boolean;
  italic: boolean;
  glyphs: ModelGlyph[];
  invisible: boolean;
  /** False when the Unicode mapping is unreliable (editing would produce garbage). */
  reliableText: boolean;
}

export interface ModelTextLine extends ModelTextRun {
  /** Selector for `replaceText`: ops [opStart, opEnd) of `streamKey`. */
  opStart: number;
  opEnd: number;
  runIds: number[];
}

export interface PageText {
  pageIndex: number;
  width: number;
  height: number;
  runs: ModelTextRun[];
  lines: ModelTextLine[];
  images: Array<ModelBox & { kind: 'xobject' | 'inline' }>;
}

interface Frame {
  left: number;
  top: number;
}

const toModel = (f: Frame, r: Rect): ModelBox => ({
  x: r.x - f.left,
  y: f.top - (r.y + r.h),
  w: r.w,
  h: r.h,
});

function modelRun(f: Frame, run: TextRun): ModelTextRun {
  const b = toModel(f, run.bbox);
  const angle = (-Math.atan2(run.matrix[1], run.matrix[0]) * 180) / Math.PI;
  return {
    ...b,
    id: run.id,
    streamKey: run.streamKey,
    opIndex: run.opIndex,
    text: run.text,
    baseline: { x: run.origin[0] - f.left, y: f.top - run.origin[1] },
    angle: Math.abs(angle) < 1e-6 ? 0 : angle,
    fontSize: Math.hypot(run.matrix[2], run.matrix[3]) || run.fontSize,
    fontName: run.fontResourceName,
    baseFont: run.font.baseFont,
    fontFamily:
      run.font.family === 'serif'
        ? 'Times New Roman'
        : run.font.family === 'mono'
          ? 'Courier'
          : 'Helvetica',
    bold: run.font.bold,
    italic: run.font.italic,
    glyphs: run.glyphs.map((g) => ({ ...toModel(f, g.bbox), text: g.unicode })),
    invisible: run.renderMode === 3,
    reliableText: !run.font.lossyUnicode && !run.text.includes('�'),
  };
}

function lineText(group: TextRun[]): string {
  let s = '';
  group.forEach((r, i) => {
    if (i > 0) {
      const prev = group[i - 1]!;
      const fs = Math.hypot(r.matrix[2], r.matrix[3]) || 10;
      const gap = Math.hypot(r.origin[0] - prev.end[0], r.origin[1] - prev.end[1]);
      if (gap > 0.15 * fs && !/\s$/.test(s) && !/^\s/.test(r.text)) s += ' ';
    }
    s += r.text;
  });
  return s;
}

/** Merge consecutive runs on the same baseline (same stream, font and size) into editable lines. */
function groupLines(f: Frame, runs: TextRun[]): ModelTextLine[] {
  const groups: TextRun[][] = [];
  for (const r of runs) {
    if (r.glyphs.length === 0) continue;
    const g = groups[groups.length - 1];
    const prev = g?.[g.length - 1];
    if (g && prev && r.streamKey === prev.streamKey && r.renderMode === prev.renderMode) {
      const fs = Math.hypot(r.matrix[2], r.matrix[3]) || 10;
      const sameFont =
        r.font.dict === prev.font.dict &&
        Math.abs(r.fontSize - prev.fontSize) < 0.01 &&
        Math.abs(r.matrix[3] - prev.matrix[3]) < 0.01;
      const ang = Math.atan2(prev.matrix[1], prev.matrix[0]);
      const dx = r.origin[0] - prev.end[0];
      const dy = r.origin[1] - prev.end[1];
      const along = dx * Math.cos(ang) + dy * Math.sin(ang);
      const across = -dx * Math.sin(ang) + dy * Math.cos(ang);
      if (
        sameFont &&
        Math.abs(across) < 0.3 * fs &&
        along > -0.3 * fs &&
        along < 0.75 * fs &&
        Math.abs(Math.atan2(r.matrix[1], r.matrix[0]) - ang) < 1e-3
      ) {
        g.push(r);
        continue;
      }
    }
    groups.push([r]);
  }
  return groups.map((g) => {
    const first = g[0]!;
    let bbox = first.bbox;
    for (const r of g) {
      const x = Math.min(bbox.x, r.bbox.x);
      const y = Math.min(bbox.y, r.bbox.y);
      bbox = {
        x,
        y,
        w: Math.max(bbox.x + bbox.w, r.bbox.x + r.bbox.w) - x,
        h: Math.max(bbox.y + bbox.h, r.bbox.y + r.bbox.h) - y,
      };
    }
    const base = modelRun(f, first);
    return {
      ...base,
      ...toModel(f, bbox),
      text: lineText(g),
      glyphs: g.flatMap((r) =>
        r.glyphs.map((gl) => ({ ...toModel(f, gl.bbox), text: gl.unicode })),
      ),
      reliableText: g.every((r) => !r.font.lossyUnicode && !r.text.includes('�')),
      opStart: first.opIndex,
      opEnd: g[g.length - 1]!.opIndex + 1,
      runIds: g.map((r) => r.id),
    };
  });
}

export function pageTextFromAnalysis(
  pdfDoc: PDFDocument,
  pageIndex: number,
  an: PageAnalysis,
): PageText {
  const page = pdfDoc.getPage(pageIndex);
  const cb = page.getCropBox();
  const f: Frame = { left: cb.x, top: cb.y + cb.height };
  return {
    pageIndex,
    width: cb.width,
    height: cb.height,
    runs: an.runs.map((r) => modelRun(f, r)),
    lines: groupLines(f, an.runs),
    images: an.images.map((i) => ({ ...toModel(f, i.bbox), kind: i.kind })),
  };
}

/** Synchronous variant for an already-loaded document. */
export function getPageTextRunsSync(pdfDoc: PDFDocument, pageIndex: number): PageText {
  return pageTextFromAnalysis(pdfDoc, pageIndex, analyzePage(pdfDoc, pageIndex));
}

/** Text runs and lines of a page in model coordinates. Accepts PDF bytes or a loaded document. */
export async function getPageTextRuns(
  source: Uint8Array | PDFDocument,
  pageIndex: number,
  password?: string,
): Promise<PageText> {
  const doc =
    source instanceof Uint8Array
      ? await PDFDocument.load(source, {
          ignoreEncryption: !!password,
          password,
          updateMetadata: false,
        })
      : source;
  return getPageTextRunsSync(doc, pageIndex);
}
