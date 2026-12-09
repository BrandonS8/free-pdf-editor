/**
 * Pure operations on `TextRun[]`: range formatting (split / merge), insertion, deletion and
 * style queries. Offsets are UTF-16 code-unit offsets into the concatenated run text.
 */
import type { TextRun } from '../../model/types';

export type RunStyle = Omit<TextRun, 'text'>;

export const DEFAULT_STYLE: RunStyle = {
  fontFamily: 'Helvetica',
  fontSize: 14,
  color: '#000000',
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  script: 'normal',
  letterSpacing: 0,
};

const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as (keyof RunStyle)[];

export const styleOf = (r: TextRun): RunStyle => {
  const { text: _text, ...style } = r;
  void _text;
  return style;
};

export const sameStyle = (a: RunStyle, b: RunStyle): boolean => STYLE_KEYS.every((k) => a[k] === b[k]);

export const textLength = (runs: readonly TextRun[]): number => runs.reduce((n, r) => n + r.text.length, 0);

/** Merge neighbours with identical style and drop empty runs (keeps one empty run if all are empty). */
export function normalizeRuns(runs: readonly TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const r of runs) {
    if (r.text === '') continue;
    const last = out[out.length - 1];
    if (last && sameStyle(styleOf(last), styleOf(r))) out[out.length - 1] = { ...last, text: last.text + r.text };
    else out.push({ ...r });
  }
  if (out.length === 0) {
    const keep = runs[0];
    out.push(keep ? { ...keep, text: '' } : { ...DEFAULT_STYLE, text: '' });
  }
  return out;
}

/** Ensure a run boundary exists at `offset`; returns the new array and the index of the run starting there. */
export function splitRunsAt(runs: readonly TextRun[], offset: number): { runs: TextRun[]; index: number } {
  const out: TextRun[] = [];
  let pos = 0;
  let index = -1;
  for (const r of runs) {
    const end = pos + r.text.length;
    if (index === -1 && offset <= pos) index = out.length;
    if (offset > pos && offset < end) {
      out.push({ ...r, text: r.text.slice(0, offset - pos) });
      index = out.length;
      out.push({ ...r, text: r.text.slice(offset - pos) });
    } else out.push(r);
    pos = end;
  }
  if (index === -1) index = out.length;
  return { runs: out, index };
}

/** Apply a style patch to `[start, end)`. A collapsed range changes nothing. */
export function applyStyleToRange(
  runs: readonly TextRun[],
  start: number,
  end: number,
  patch: Partial<RunStyle>,
): TextRun[] {
  const a = Math.max(0, Math.min(start, end));
  const b = Math.max(start, end);
  if (a === b) return normalizeRuns(runs);
  const first = splitRunsAt(runs, a).runs;
  const second = splitRunsAt(first, b).runs;
  const out: TextRun[] = [];
  let pos = 0;
  for (const r of second) {
    const rEnd = pos + r.text.length;
    out.push(pos >= a && rEnd <= b && r.text !== '' ? { ...r, ...patch } : r);
    pos = rEnd;
  }
  return normalizeRuns(out);
}

/** Apply a patch to every run (whole box). */
export function applyStyleToAll(runs: readonly TextRun[], patch: Partial<RunStyle>): TextRun[] {
  return normalizeRuns(runs.map((r) => ({ ...r, ...patch })));
}

/** For each style property the shared value across `[start, end)` or `undefined` when mixed. */
export function styleInRange(runs: readonly TextRun[], start: number, end: number): Partial<RunStyle> {
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  let pos = 0;
  const hit: TextRun[] = [];
  for (const r of runs) {
    const rEnd = pos + r.text.length;
    // A collapsed range reads the run the caret sits in (or ends, at a boundary).
    if (a === b ? pos < a && a <= rEnd : rEnd > a && pos < b) hit.push(r);
    pos = rEnd;
  }
  if (hit.length === 0) {
    const fallback = runs[0];
    return fallback ? styleOf(fallback) : { ...DEFAULT_STYLE };
  }
  const out: Partial<RunStyle> = {};
  for (const k of STYLE_KEYS) {
    const v = hit[0]![k];
    if (hit.every((r) => r[k] === v)) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** Style that newly typed text at `offset` inherits (the run before the caret, else the first). */
export function styleAt(runs: readonly TextRun[], offset: number): RunStyle {
  let pos = 0;
  for (const r of runs) {
    const end = pos + r.text.length;
    if (offset > pos && offset <= end) return styleOf(r);
    pos = end;
  }
  const first = runs[0];
  return first ? styleOf(first) : { ...DEFAULT_STYLE };
}

/** Insert `text` at `offset`; it takes `style` when given, else the style at the caret. */
export function insertText(runs: readonly TextRun[], offset: number, text: string, style?: RunStyle): TextRun[] {
  if (text === '') return normalizeRuns(runs);
  const st = style ?? styleAt(runs, offset);
  const { runs: split, index } = splitRunsAt(runs, offset);
  const out = [...split.slice(0, index), { ...st, text }, ...split.slice(index)];
  return normalizeRuns(out);
}

/** Remove `[start, end)`. */
export function deleteRange(runs: readonly TextRun[], start: number, end: number): TextRun[] {
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  if (a === b) return normalizeRuns(runs);
  let pos = 0;
  const out: TextRun[] = [];
  for (const r of runs) {
    const rEnd = pos + r.text.length;
    const keepHead = r.text.slice(0, Math.max(0, Math.min(r.text.length, a - pos)));
    const keepTail = r.text.slice(Math.max(0, Math.min(r.text.length, b - pos)));
    out.push({ ...r, text: keepHead + keepTail });
    pos = rEnd;
  }
  return normalizeRuns(out);
}

/** One run per style from plain text. */
export const runsFromPlain = (text: string, style: RunStyle = DEFAULT_STYLE): TextRun[] => [{ ...style, text }];

export const plainText = (runs: readonly TextRun[]): string => runs.map((r) => r.text).join('');

/** Runs from a list of contiguous styled pieces read from the editor DOM. */
export const runsFromPieces = (pieces: ReadonlyArray<{ text: string; style: RunStyle }>): TextRun[] =>
  normalizeRuns(pieces.map((p) => ({ ...p.style, text: p.text })));
