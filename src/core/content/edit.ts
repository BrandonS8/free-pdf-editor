/**
 * Text editing on top of PageEditor: in-place string replacement when the original font can encode
 * the new text, otherwise glyph-preserving removal plus a `FallbackDraw` description so the caller
 * can draw the replacement with a matched standard / custom font.
 */
import type { PDFDocument } from '@cantoo/pdf-lib';
import { PageEditor } from './editor';
import type { TextRun } from './interpreter';
import { mkOp, num, str } from './tokenizer';
import type { Op, Operand } from './tokenizer';

export interface RunSelector {
  /** Stream the run lives in ('' = page content). */
  streamKey?: string;
  /** First show-op index (inclusive). */
  opStart: number;
  /** One past the last op index; defaults to opStart + 1. */
  opEnd?: number;
}

export interface ReplaceOptions {
  /**
   * Compress with Tz when the new text is wider than the original but at least this fraction of it
   * would be needed (e.g. 0.85 = shrink by up to 15%). Default: off.
   */
  fitMinRatio?: number;
}

export type ReplaceResult =
  | { ok: true; mode: 'in-place' | 'fit'; runs: TextRun[] }
  | {
      ok: false;
      reason: 'glyphs-missing' | 'not-found' | 'unsupported';
      missing?: string[];
      runs: TextRun[];
    };

export interface FallbackDraw {
  pageIndex: number;
  text: string;
  /** Baseline start in PDF user space (y-up). */
  x: number;
  y: number;
  /** Rotation of the baseline in radians (counter-clockwise, PDF space). */
  angle: number;
  /** Font size in user-space units. */
  fontSize: number;
  /** Horizontal scale of the original (Tz/100 x matrix aspect). */
  hScale: number;
  /** Standard family name understood by the app's FontManager. */
  fontFamily: 'Helvetica' | 'Times New Roman' | 'Courier';
  bold: boolean;
  italic: boolean;
  /** Original width along the baseline in user space. */
  width: number;
  /** Bounding box of the original runs (user space). */
  bbox: { x: number; y: number; w: number; h: number };
  /** Original PDF font name for display. */
  originalFont: string;
}

export function findRuns(runs: readonly TextRun[], sel: RunSelector): TextRun[] {
  const key = sel.streamKey ?? '';
  const end = sel.opEnd ?? sel.opStart + 1;
  const seen = new Set<number>();
  const out: TextRun[] = [];
  for (const r of runs) {
    if (r.streamKey !== key || r.opIndex < sel.opStart || r.opIndex >= end || seen.has(r.opIndex))
      continue;
    seen.add(r.opIndex);
    out.push(r);
  }
  return out.sort((a, b) => a.opIndex - b.opIndex);
}

function stringOperand(run: TextRun, bytes: Uint8Array): Operand {
  return str(bytes, run.font.isType0);
}

/** Operators that show `items` with the same semantics as `original` (Tj/TJ/'/"). */
export function showOps(original: Op, items: Operand[]): Op[] {
  const tj = mkOp('TJ', { t: 'arr', v: items });
  if (original.op === "'") return [mkOp('T*'), tj];
  if (original.op === '"')
    return [
      mkOp('Tw', original.operands[0] ?? num(0)),
      mkOp('Tc', original.operands[1] ?? num(0)),
      mkOp('T*'),
      tj,
    ];
  return [tj];
}

/** Replace a run's text keeping `adv` (1/1000 em) of horizontal advance when nothing is drawn. */
export function advanceOnlyOps(run: TextRun, original: Op): Op[] {
  const adv = run.glyphs.reduce((s, g) => s + g.adv, 0);
  return showOps(original, adv ? [num(-adv)] : []);
}

/**
 * Remove the glyphs at `removed` indices from a run; kept glyphs stay in place (removed glyphs
 * become TJ position adjustments). Returns the ops replacing the original show op.
 */
export function removeGlyphOps(run: TextRun, original: Op, removed: ReadonlySet<number>): Op[] {
  const items: Operand[] = [];
  const src =
    original.op === 'TJ'
      ? original.operands[0]?.t === 'arr'
        ? original.operands[0].v
        : []
      : original.op === '"'
        ? [original.operands[2]!]
        : [original.operands[0]!];
  let gap = 0;
  const flushGap = (): void => {
    if (gap !== 0) items.push(num(-gap));
    gap = 0;
  };
  src.forEach((it, elem) => {
    if (it?.t === 'num') {
      flushGap();
      items.push(it);
      return;
    }
    if (it?.t !== 'str') return;
    let kept: number[] = [];
    const flushKept = (): void => {
      if (kept.length) items.push(str(Uint8Array.from(kept), it.hex));
      kept = [];
    };
    run.glyphs.forEach((g, gi) => {
      if (g.elem !== elem) return;
      if (removed.has(gi)) {
        flushKept();
        gap += g.adv;
      } else {
        flushGap();
        for (let k = 0; k < g.len; k++) kept.push(it.v[g.elemOffset + k]!);
      }
    });
    flushKept();
  });
  flushGap();
  return showOps(original, items);
}

/** Splice replacements into ops. `changes` are applied from the highest index down. */
export function applyOpChanges(ops: Op[], changes: Map<number, Op[]>): Op[] {
  const out = ops.slice();
  const idx = [...changes.keys()].sort((a, b) => b - a);
  for (const i of idx) out.splice(i, 1, ...changes.get(i)!);
  return out;
}

function fmtTz(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Try to encode `text` with the run's font. */
export function encodeWithFont(
  run: TextRun,
  text: string,
): { bytes: Uint8Array; codes: number[] } | { missing: string[] } {
  const bytes: number[] = [];
  const codes: number[] = [];
  const missing: string[] = [];
  for (const ch of text.replace(/[\r\n\t]+/g, ' ')) {
    const g = run.font.encodeChar(ch);
    if (!g || !run.font.hasGlyph(g.code)) {
      if (!missing.includes(ch)) missing.push(ch);
      continue;
    }
    codes.push(g.code);
    for (let k = g.len - 1; k >= 0; k--) bytes.push(Math.floor(g.code / 2 ** (8 * k)) & 0xff);
  }
  return missing.length ? { missing } : { bytes: Uint8Array.from(bytes), codes };
}

export function fallbackFor(pageIndex: number, runs: TextRun[], text: string): FallbackDraw {
  const r = runs[0]!;
  const m = r.matrix;
  const last = runs[runs.length - 1]!;
  const dx = last.end[0] - r.origin[0];
  const dy = last.end[1] - r.origin[1];
  let bbox = r.bbox;
  for (const x of runs) {
    const x0 = Math.min(bbox.x, x.bbox.x);
    const y0 = Math.min(bbox.y, x.bbox.y);
    bbox = {
      x: x0,
      y: y0,
      w: Math.max(bbox.x + bbox.w, x.bbox.x + x.bbox.w) - x0,
      h: Math.max(bbox.y + bbox.h, x.bbox.y + x.bbox.h) - y0,
    };
  }
  return {
    pageIndex,
    text,
    x: r.origin[0],
    y: r.origin[1],
    angle: Math.atan2(m[1], m[0]),
    fontSize: Math.hypot(m[2], m[3]) || r.fontSize,
    hScale: r.hScale,
    fontFamily:
      r.font.family === 'serif'
        ? 'Times New Roman'
        : r.font.family === 'mono'
          ? 'Courier'
          : 'Helvetica',
    bold: r.font.bold,
    italic: r.font.italic,
    width: Math.hypot(dx, dy),
    bbox,
    originalFont: r.font.baseFont,
  };
}

export interface TextEditRequest {
  selector: RunSelector;
  newText: string;
  /**
   * Requested look of the new text. When it differs from the original run (size by more than
   * 0.5pt, bold or italic), in-place replacement is skipped and the fallback path is used so the
   * new style can be drawn.
   */
  style?: { fontSize?: number; bold?: boolean; italic?: boolean; forceDraw?: boolean };
}

export type TextEditOutcome =
  | { status: 'replaced'; mode: 'in-place' | 'fit' }
  | { status: 'fallback'; reason: string; draw: FallbackDraw; missing?: string[] }
  | { status: 'failed'; reason: string };

export interface ApplyTextEditsOptions extends ReplaceOptions {
  /** 'draw' (default): remove the original runs and return FallbackDraw info; 'none': leave the page untouched. */
  fallback?: 'draw' | 'none';
}

/**
 * Apply several edits to one page in a single session (indices stay valid because edits are
 * spliced bottom-up). Edits are keyed by their selector against the *original* content.
 */
export function applyTextEdits(
  pdfDoc: PDFDocument,
  pageIndex: number,
  edits: TextEditRequest[],
  opts: ApplyTextEditsOptions = {},
): TextEditOutcome[] {
  const ed = new PageEditor(pdfDoc, pageIndex);
  const results: TextEditOutcome[] = [];
  const changes = new Map<string, Map<number, Op[]>>();
  const put = (key: string, idx: number, ops: Op[]): void => {
    let m = changes.get(key);
    if (!m) changes.set(key, (m = new Map()));
    m.set(idx, ops);
  };
  const claimed = new Set<string>();

  for (const e of edits) {
    const runs = findRuns(ed.analysis.runs, e.selector);
    if (runs.length === 0) {
      results.push({ status: 'failed', reason: 'not-found' });
      continue;
    }
    const key = runs[0]!.streamKey;
    if (runs.some((r) => claimed.has(`${key}:${r.opIndex}`))) {
      results.push({ status: 'failed', reason: 'overlapping-edit' });
      continue;
    }
    for (const r of runs) claimed.add(`${key}:${r.opIndex}`);
    const unit = ed.unit(key);
    const first = runs[0]!;
    const enc = encodeWithFont(first, e.newText);
    const st = e.style;
    const restyled =
      !!st &&
      (!!st.forceDraw ||
        (st.fontSize !== undefined &&
        Math.abs(st.fontSize - (Math.hypot(first.matrix[2], first.matrix[3]) || first.fontSize)) >
          0.5) ||
        (st.bold !== undefined && st.bold !== first.font.bold) ||
        (st.italic !== undefined && st.italic !== first.font.italic));
    if ('bytes' in enc && !restyled) {
      const orig = unit.ops[first.opIndex]!;
      const newAdv = enc.codes.reduce((s, c) => {
        const g = { code: c, len: first.font.isType0 ? 2 : 1 };
        const sp = first.charSpace + (first.font.isSpace(g) ? first.wordSpace : 0);
        return s + first.font.width(c) + (first.fontSize ? (sp * 1000) / first.fontSize : 0);
      }, 0);
      const origAdv = first.glyphs.reduce((s, g) => s + g.adv, 0);
      const items: Operand[] = [stringOperand(first, enc.bytes)];
      let repl = showOps(orig, items);
      let mode: 'in-place' | 'fit' = 'in-place';
      const minRatio = opts.fitMinRatio;
      if (minRatio && newAdv > origAdv && origAdv > 0) {
        const ratio = origAdv / newAdv;
        if (ratio >= minRatio) {
          repl = [
            mkOp('Tz', num(fmtTz(first.hScale * ratio * 100))),
            ...repl,
            mkOp('Tz', num(fmtTz(first.hScale * 100))),
          ];
          mode = 'fit';
        }
      }
      put(key, first.opIndex, repl);
      for (const r of runs.slice(1)) put(key, r.opIndex, advanceOnlyOps(r, unit.ops[r.opIndex]!));
      results.push({ status: 'replaced', mode });
      continue;
    }
    // glyphs missing (or restyled)
    if (opts.fallback === 'none') {
      results.push({ status: 'failed', reason: restyled ? 'restyled' : 'glyphs-missing' });
      continue;
    }
    for (const r of runs) put(key, r.opIndex, advanceOnlyOps(r, unit.ops[r.opIndex]!));
    results.push({
      status: 'fallback',
      reason: restyled ? 'restyled' : 'glyphs-missing',
      missing: 'missing' in enc ? enc.missing : undefined,
      draw: fallbackFor(pageIndex, runs, e.newText),
    });
  }

  for (const [key, m] of changes) {
    const unit = ed.unit(key);
    ed.setOps(key, applyOpChanges(unit.ops, m));
  }
  ed.commit();
  return results;
}

/**
 * Replace the text of the run(s) selected by `selector`. On success the page content is rewritten
 * in place; on `glyphs-missing` the document is left untouched so the caller can fall back to
 * `removeRuns` + `fallbackDraw`.
 */
export function replaceText(
  pdfDoc: PDFDocument,
  pageIndex: number,
  selector: RunSelector,
  newText: string,
  opts: ReplaceOptions = {},
): ReplaceResult {
  const ed = new PageEditor(pdfDoc, pageIndex);
  const runs = findRuns(ed.analysis.runs, selector);
  if (runs.length === 0) return { ok: false, reason: 'not-found', runs };
  const out = applyTextEdits(pdfDoc, pageIndex, [{ selector, newText }], {
    ...opts,
    fallback: 'none',
  })[0]!;
  if (out.status === 'replaced') return { ok: true, mode: out.mode, runs };
  const enc = encodeWithFont(runs[0]!, newText);
  return {
    ok: false,
    reason: 'glyphs-missing',
    missing: 'missing' in enc ? enc.missing : undefined,
    runs,
  };
}

/** Remove the selected runs from the page; following text keeps its position. */
export function removeRuns(
  pdfDoc: PDFDocument,
  pageIndex: number,
  selector: RunSelector,
): TextRun[] {
  const ed = new PageEditor(pdfDoc, pageIndex);
  const runs = findRuns(ed.analysis.runs, selector);
  if (runs.length === 0) return runs;
  const key = runs[0]!.streamKey;
  const unit = ed.unit(key);
  const m = new Map<number, Op[]>();
  for (const r of runs) m.set(r.opIndex, advanceOnlyOps(r, unit.ops[r.opIndex]!));
  ed.setOps(key, applyOpChanges(unit.ops, m));
  ed.commit();
  return runs;
}

/** Describe how to draw `text` where the selected runs were (matched standard font, position, size). */
export function fallbackDraw(
  pdfDoc: PDFDocument,
  pageIndex: number,
  selector: RunSelector,
  text: string,
): FallbackDraw | undefined {
  const ed = new PageEditor(pdfDoc, pageIndex);
  const runs = findRuns(ed.analysis.runs, selector);
  return runs.length ? fallbackFor(pageIndex, runs, text) : undefined;
}
