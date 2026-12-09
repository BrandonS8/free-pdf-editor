/**
 * Shared text layout. ONE algorithm used by the on-screen renderer and the PDF exporter so
 * that line breaks, alignment, justification, letter spacing and super/subscript offsets are
 * identical on screen and in the exported file. Pure TS (no DOM, no pdf-lib): callers supply
 * a `RunMeasurer` (pdf-lib font metrics in both cases).
 *
 * Coordinates: x is from the box's left edge, y from the box's top edge (y-down), both in
 * points and including the box padding.
 */
import type { TextObject, TextRun } from '../../model/types';

export const SCRIPT_SCALE = 0.65;
export const SUPER_RISE = 0.35;
export const SUB_RISE = -0.15;
/** Fraction of the font size between the baseline and the top of the line's em box. */
export const ASCENT_RATIO = 0.78;
export const DEFAULT_LINE_HEIGHT = 1.2;

/** Width of `text` set in `run` at `size`, excluding letter spacing; `text` is sanitized. */
export type RunMeasurer = (run: TextRun, text: string, size: number) => { text: string; width: number };

export type LayoutInput = Pick<TextObject, 'runs' | 'align' | 'lineHeight' | 'w' | 'h' | 'padding'> &
  Partial<Pick<TextObject, 'autoFit' | 'comb'>>;

export interface LaidSeg {
  runIndex: number;
  run: TextRun;
  /** Sanitized text. */
  text: string;
  /** Effective size (after super/sub scaling and auto-fit). */
  size: number;
  /** Baseline rise in points (positive = up). */
  rise: number;
  /** Advance width including letter spacing (and justification for spaces). */
  width: number;
  isSpace: boolean;
  /** Left edge from the box's left edge. */
  x: number;
}

export interface LaidLine {
  segs: LaidSeg[];
  /** Left edge of the first seg. */
  x: number;
  width: number;
  /** Top of the line box from the box top. */
  top: number;
  height: number;
  /** Baseline from the box top. */
  baseline: number;
  hardEnd: boolean;
}

export interface TextLayout {
  lines: LaidLine[];
  /** Total height of the lines (excluding padding). */
  contentHeight: number;
  /** Widest line (excluding padding). */
  contentWidth: number;
  /** Font scale applied by auto-fit (1 = none). */
  scale: number;
}

interface Seg {
  runIndex: number;
  run: TextRun;
  text: string;
  size: number;
  rise: number;
  width: number;
  isSpace: boolean;
}
interface Line {
  segs: Seg[];
  hardEnd: boolean;
}

const lhMul = (lineHeight: number): number => (lineHeight > 0 ? lineHeight : DEFAULT_LINE_HEIGHT);

/** Baseline offset from the top of a line box of `size` text with the given line-height multiple. */
export function baselineOffset(size: number, lineHeight: number): number {
  const lh = size * lhMul(lineHeight);
  return (lh - size) / 2 + size * ASCENT_RATIO;
}

/** Box top (y) that puts the first line's baseline at `baseline`. */
export function topForBaseline(baseline: number, size: number, lineHeight: number, padding = 0): number {
  return baseline - baselineOffset(size, lineHeight) - padding;
}

const scaleRun = (r: TextRun, s: number): TextRun =>
  s === 1 ? r : { ...r, fontSize: r.fontSize * s, letterSpacing: r.letterSpacing * s };

function breakLines(o: LayoutInput, runs: TextRun[], measure: RunMeasurer, avail: number): Line[] {
  const mk = (runIndex: number, run: TextRun, text: string): Seg => {
    const scripted = run.script !== 'normal';
    const size = scripted ? run.fontSize * SCRIPT_SCALE : run.fontSize;
    const rise = run.script === 'super' ? run.fontSize * SUPER_RISE : run.script === 'sub' ? run.fontSize * SUB_RISE : 0;
    const m = measure(run, text, size);
    const width = m.width + run.letterSpacing * [...m.text].length;
    return { runIndex, run, text: m.text, size, rise, width, isSpace: /^\s+$/.test(m.text) };
  };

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
  runs.forEach((run, runIndex) => {
    const paragraphs = run.text.replace(/\r\n?/g, '\n').split('\n');
    paragraphs.forEach((para, pi) => {
      if (pi > 0) flush(true);
      for (const tok of para.match(/\s+|\S+/g) ?? []) {
        const token = tok.replace(/\t/g, '  ');
        let seg = mk(runIndex, run, token);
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
          while (n > 1 && mk(runIndex, run, chars.slice(0, n).join('')).width > avail) n--;
          const head = mk(runIndex, run, chars.slice(0, n).join(''));
          cur.segs.push(head);
          curW += head.width;
          flush(false);
          seg = mk(runIndex, run, chars.slice(n).join(''));
        }
        cur.segs.push(seg);
        curW += seg.width;
      }
    });
  });
  if (cur.segs.length || lines.length === 0) flush(true);
  void o;
  return lines;
}

/** Comb layout: one character per cell, centred in its cell, on a single line. */
function combLines(o: LayoutInput, runs: TextRun[], measure: RunMeasurer): Line[] {
  const cells = Math.max(1, Math.floor(o.comb?.cells ?? 1));
  const segs: Seg[] = [];
  runs.forEach((run, runIndex) => {
    for (const ch of run.text.replace(/[\r\n]+/g, '')) {
      if (segs.length >= cells) return;
      const scripted = run.script !== 'normal';
      const size = scripted ? run.fontSize * SCRIPT_SCALE : run.fontSize;
      const m = measure(run, ch, size);
      segs.push({
        runIndex,
        run,
        text: m.text,
        size,
        rise: run.script === 'super' ? run.fontSize * SUPER_RISE : run.script === 'sub' ? run.fontSize * SUB_RISE : 0,
        width: m.width,
        isSpace: false,
      });
    }
  });
  return [{ segs, hardEnd: true }];
}

function place(o: LayoutInput, lines: Line[], defaultSize: number, pad: number, avail: number): TextLayout {
  const mul = lhMul(o.lineHeight);
  const out: LaidLine[] = [];
  let top = pad;
  let contentWidth = 0;
  const comb = o.comb;
  for (const line of lines) {
    const sized = line.segs.filter((s) => !s.isSpace);
    const lineSize = Math.max(sized.length ? Math.max(...sized.map((s) => s.run.fontSize)) : defaultSize, 1);
    const lh = lineSize * mul;
    const baseline = top + (lh - lineSize) / 2 + lineSize * ASCENT_RATIO;

    let width = line.segs.reduce((a, s) => a + s.width, 0);
    let extraPerSpace = 0;
    const spaces = line.segs.filter((s) => s.isSpace).length;
    if (!comb && o.align === 'justify' && !line.hardEnd && spaces > 0 && width < avail) {
      extraPerSpace = (avail - width) / spaces;
      width = avail;
    }
    const x0 = comb
      ? pad
      : o.align === 'center'
        ? pad + (avail - width) / 2
        : o.align === 'right'
          ? pad + avail - width
          : pad;
    let x = x0;
    const laid: LaidSeg[] = [];
    line.segs.forEach((s, i) => {
      if (comb) {
        const cw = comb.cellWidth;
        laid.push({ ...s, x: pad + i * cw + (cw - s.width) / 2 });
        return;
      }
      const w = s.width + (s.isSpace ? extraPerSpace : 0);
      laid.push({ ...s, width: w, x });
      x += w;
    });
    contentWidth = Math.max(contentWidth, width);
    out.push({ segs: laid, x: x0, width, top, height: lh, baseline, hardEnd: line.hardEnd });
    top += lh;
  }
  return { lines: out, contentHeight: top - pad, contentWidth, scale: 1 };
}

/**
 * Lay out a text object's runs. `wrapWidth` overrides the wrapping width (used by auto-width
 * boxes that wrap at the page edge); by default it is the box width minus padding.
 */
export function layoutText(o: LayoutInput, measure: RunMeasurer, wrapWidth?: number): TextLayout {
  const pad = o.padding ?? 0;
  const avail = Math.max(1, wrapWidth ?? o.w - pad * 2);
  const defaultSize = o.runs[0]?.fontSize ?? 12;

  const at = (s: number): TextLayout => {
    const runs = o.runs.map((r) => scaleRun(r, s));
    const lines = o.comb ? combLines(o, runs, measure) : breakLines(o, runs, measure, avail);
    const l = place(o, lines, defaultSize * s, pad, avail);
    l.scale = s;
    return l;
  };

  const first = at(1);
  if (!o.autoFit || o.comb) return first;
  const fits = (l: TextLayout): boolean => l.contentHeight <= o.h - pad * 2 + 0.01;
  if (fits(first)) return first;
  let lo = 0.2;
  let hi = 1;
  let best = at(lo);
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const l = at(mid);
    if (fits(l)) {
      best = l;
      lo = mid;
    } else hi = mid;
  }
  return best;
}

/**
 * Size of an auto-width box: as wide as its longest line without wrapping, but wrapping at
 * `maxWidth` (distance from the box's left edge to the page's right edge) when longer.
 */
export function fitAutoBox(
  o: LayoutInput,
  measure: RunMeasurer,
  maxWidth: number,
  minWidth = 8,
): { w: number; h: number; layout: TextLayout } {
  const pad = o.padding ?? 0;
  const wide = layoutText({ ...o, w: 1e6, autoFit: false }, measure, 1e6);
  const natural = wide.contentWidth;
  const avail = Math.max(minWidth, Math.min(natural + 0.5, maxWidth - pad * 2));
  const w = avail + pad * 2;
  const layout = layoutText({ ...o, w, autoFit: false }, measure);
  return { w, h: layout.contentHeight + pad * 2, layout };
}

/** Plain text of runs. */
export const runsText = (runs: readonly TextRun[]): string => runs.map((r) => r.text).join('');
