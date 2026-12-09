/** Page-aware text comparison built on `diffSequences`. */
import { diffSequences } from './diff';
import type { DiffOptions, SequenceDiff } from './diff';

export function tokenizeWords(text: string): string[] {
  return text.normalize('NFC').match(/\S+/gu) ?? [];
}

export interface WordIndex {
  words: string[];
  /** Page (0-based) of each word. */
  pageOf: Uint32Array;
  /** First word of each page; one extra entry holds words.length. */
  pageStart: number[];
}

export function buildWordIndex(pages: readonly string[]): WordIndex {
  const words: string[] = [];
  const pageStart: number[] = [];
  const pageOf: number[] = [];
  pages.forEach((text, p) => {
    pageStart.push(words.length);
    for (const w of tokenizeWords(text)) {
      words.push(w);
      pageOf.push(p);
    }
  });
  pageStart.push(words.length);
  return { words, pageOf: Uint32Array.from(pageOf), pageStart };
}

export interface PagePair {
  a: number | null;
  b: number | null;
}

const squash = (t: string): string => t.normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Pair pages of two documents. Identical pages are matched by a diff over page texts; pages in
 * between (changed, added, removed) are paired in order, extras stay unpaired.
 */
export function alignPages(aPages: readonly string[], bPages: readonly string[]): PagePair[] {
  const d = diffSequences(aPages.map(squash), bPages.map(squash));
  const out: PagePair[] = [];
  let pendA: number[] = [];
  let pendB: number[] = [];
  const flush = () => {
    const k = Math.max(pendA.length, pendB.length);
    for (let i = 0; i < k; i++) out.push({ a: pendA[i] ?? null, b: pendB[i] ?? null });
    pendA = [];
    pendB = [];
  };
  for (const s of d.segments) {
    if (s.kind === 'equal') {
      flush();
      for (let i = 0; i < s.aEnd - s.aStart; i++) out.push({ a: s.aStart + i, b: s.bStart + i });
    } else {
      for (let i = s.aStart; i < s.aEnd; i++) pendA.push(i);
      for (let j = s.bStart; j < s.bEnd; j++) pendB.push(j);
    }
  }
  flush();
  return out;
}

export interface Change {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
  /** Page (0-based) where the change starts in each document; null when that side has no words. */
  pageA: number | null;
  pageB: number | null;
}

export interface TextDiff {
  a: WordIndex;
  b: WordIndex;
  diff: SequenceDiff;
  changes: Change[];
  /** Index into `changes` for each word, or -1. */
  changeOfA: Int32Array;
  changeOfB: Int32Array;
  counts: { inserted: number; deleted: number; changes: number; identical: boolean };
  pairs: PagePair[];
}

export function compareTexts(aPages: readonly string[], bPages: readonly string[], opts?: DiffOptions): TextDiff {
  const a = buildWordIndex(aPages);
  const b = buildWordIndex(bPages);
  const diff = diffSequences(a.words, b.words, opts);
  const changes: Change[] = [];
  const changeOfA = new Int32Array(a.words.length).fill(-1);
  const changeOfB = new Int32Array(b.words.length).fill(-1);
  let cur: Change | null = null;
  let inserted = 0;
  let deleted = 0;
  const pageAt = (idx: WordIndex, w: number): number | null =>
    idx.words.length === 0 ? null : (idx.pageOf[Math.min(w, idx.words.length - 1)] ?? null);
  for (const s of diff.segments) {
    if (s.kind === 'equal') {
      cur = null;
      continue;
    }
    if (!cur) {
      cur = { aStart: s.aStart, aEnd: s.aEnd, bStart: s.bStart, bEnd: s.bEnd, pageA: pageAt(a, s.aStart), pageB: pageAt(b, s.bStart) };
      changes.push(cur);
    } else {
      cur.aEnd = s.aEnd;
      cur.bEnd = s.bEnd;
    }
    const k = changes.length - 1;
    for (let i = s.aStart; i < s.aEnd; i++) changeOfA[i] = k;
    for (let j = s.bStart; j < s.bEnd; j++) changeOfB[j] = k;
    deleted += s.aEnd - s.aStart;
    inserted += s.bEnd - s.bStart;
  }
  return {
    a,
    b,
    diff,
    changes,
    changeOfA,
    changeOfB,
    counts: { inserted, deleted, changes: changes.length, identical: changes.length === 0 },
    pairs: alignPages(aPages, bPages),
  };
}

export interface TextRun {
  text: string;
  /** Change index, or -1 for unchanged text. */
  change: number;
}

/** Words [start, end) as runs: unchanged stretches are merged, each changed stretch is one run. */
export function wordRuns(idx: WordIndex, changeOf: Int32Array, start: number, end: number): TextRun[] {
  const runs: TextRun[] = [];
  let buf: string[] = [];
  let bufChange = -2;
  const flush = () => {
    if (buf.length) runs.push({ text: buf.join(' '), change: bufChange });
    buf = [];
  };
  for (let i = start; i < end; i++) {
    const c = changeOf[i]!;
    if (c !== bufChange) {
      flush();
      bufChange = c;
    }
    buf.push(idx.words[i]!);
  }
  flush();
  return runs;
}
