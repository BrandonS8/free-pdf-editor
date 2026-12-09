/** Find text on a page (across runs) with glyph-level boxes, for find & replace / search-and-redact. */
import type { PDFDocument } from '@cantoo/pdf-lib';
import { analyzePage } from './interpreter';
import type { PageAnalysis, TextRun } from './interpreter';
import { unionRect } from './pdfutil';
import type { Rect } from './pdfutil';

export interface MatchPart {
  run: TextRun;
  /** Glyph index range [glyphStart, glyphEnd) inside run.glyphs. */
  glyphStart: number;
  glyphEnd: number;
  /** Union of those glyph boxes (PDF user space, y-up). */
  bbox: Rect;
}

export interface TextMatch {
  pageIndex: number;
  text: string;
  start: number;
  end: number;
  parts: MatchPart[];
  bbox: Rect;
}

export interface FindOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  /** Extra filter on the matched text (e.g. a Luhn check). */
  accept?: (text: string) => boolean;
}

interface PageString {
  text: string;
  map: Array<{ run: number; glyph: number } | null>;
}

export function pageString(runs: readonly TextRun[]): PageString {
  let text = '';
  const map: PageString['map'] = [];
  let prev: TextRun | undefined;
  runs.forEach((run, ri) => {
    if (run.glyphs.length === 0) return;
    if (prev) {
      const fs = Math.hypot(run.matrix[2], run.matrix[3]) || 10;
      const ux = Math.cos(Math.atan2(prev.matrix[1], prev.matrix[0]));
      const uy = Math.sin(Math.atan2(prev.matrix[1], prev.matrix[0]));
      const dx = run.origin[0] - prev.end[0];
      const dy = run.origin[1] - prev.end[1];
      const along = dx * ux + dy * uy;
      const across = -dx * uy + dy * ux;
      let sep = '';
      if (Math.abs(across) > 0.3 * fs || along < -fs) sep = '\n';
      else if (along > 0.15 * fs) sep = ' ';
      if (sep && !/\s$/.test(text) && !/^\s/.test(run.glyphs[0]!.unicode)) {
        text += sep;
        map.push(null);
      }
    }
    run.glyphs.forEach((g, gi) => {
      const u = g.unicode === '�' ? '�' : g.unicode;
      for (let k = 0; k < u.length; k++) {
        text += u[k];
        map.push({ run: ri, glyph: gi });
      }
    });
    prev = run;
  });
  return { text, map };
}

const isWordCh = (c: string | undefined): boolean => !!c && /[\p{L}\p{N}_]/u.test(c);

export function findInAnalysis(
  an: PageAnalysis,
  query: string | RegExp,
  opts: FindOptions = {},
): TextMatch[] {
  const { text, map } = pageString(an.runs);
  const ranges: Array<[number, number]> = [];
  if (typeof query === 'string') {
    if (!query) return [];
    const hay = opts.caseSensitive ? text : text.toLowerCase();
    const needle = opts.caseSensitive ? query : query.toLowerCase();
    let i = 0;
    while ((i = hay.indexOf(needle, i)) >= 0) {
      ranges.push([i, i + needle.length]);
      i += Math.max(1, needle.length);
    }
  } else {
    const flags = query.flags.includes('g') ? query.flags : query.flags + 'g';
    const re = new RegExp(query.source, flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      ranges.push([m.index, m.index + m[0].length]);
    }
  }
  const out: TextMatch[] = [];
  for (const [s, e] of ranges) {
    if (opts.wholeWord && (isWordCh(text[s - 1]) || isWordCh(text[e]))) continue;
    const matched = text.slice(s, e);
    if (opts.accept && !opts.accept(matched)) continue;
    const parts = new Map<number, { g0: number; g1: number }>();
    for (let i = s; i < e; i++) {
      const c = map[i];
      if (!c) continue;
      const p = parts.get(c.run);
      if (!p) parts.set(c.run, { g0: c.glyph, g1: c.glyph + 1 });
      else {
        p.g0 = Math.min(p.g0, c.glyph);
        p.g1 = Math.max(p.g1, c.glyph + 1);
      }
    }
    const list: MatchPart[] = [];
    let bbox: Rect | undefined;
    for (const [ri, p] of parts) {
      const run = an.runs[ri]!;
      let b: Rect | undefined;
      for (let g = p.g0; g < p.g1; g++) b = unionRect(b, run.glyphs[g]!.bbox);
      if (!b) continue;
      list.push({ run, glyphStart: p.g0, glyphEnd: p.g1, bbox: b });
      bbox = unionRect(bbox, b);
    }
    if (bbox)
      out.push({ pageIndex: an.pageIndex, text: matched, start: s, end: e, parts: list, bbox });
  }
  return out;
}

export function findText(
  pdfDoc: PDFDocument,
  pageIndex: number,
  query: string | RegExp,
  opts: FindOptions = {},
): TextMatch[] {
  return findInAnalysis(analyzePage(pdfDoc, pageIndex), query, opts);
}

/** Boxes (user space) to hand to `redactRegions` for a set of matches, one per run segment. */
export function matchRects(matches: readonly TextMatch[], pad = 0): Rect[] {
  const out: Rect[] = [];
  for (const m of matches) {
    for (const p of m.parts)
      out.push({
        x: p.bbox.x - pad,
        y: p.bbox.y - pad,
        w: p.bbox.w + 2 * pad,
        h: p.bbox.h + 2 * pad,
      });
  }
  return out;
}
