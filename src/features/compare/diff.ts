/**
 * Sequence diff for words (or any tokens). Pure TS.
 *
 * Strategy, chosen to stay fast on ~50k-word inputs:
 *  1. tokens are interned to integers;
 *  2. common prefix/suffix are trimmed;
 *  3. big ranges are split at "patience" anchors (tokens occurring exactly once on each side,
 *     longest increasing chain), which cuts a book-sized diff into small independent gaps;
 *  4. remaining ranges use Myers' O(ND) middle-snake bisection in linear space. A range whose
 *     edit distance is above `maxD` is reported as one replace block instead of taking forever.
 */

export type DiffKind = 'equal' | 'delete' | 'insert';

export interface DiffSegment {
  kind: DiffKind;
  /** Half-open ranges into the two inputs. A delete has an empty b range and vice versa. */
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

export interface SequenceDiff {
  /** 1 where a[i] is not in the common subsequence. */
  delA: Uint8Array;
  /** 1 where b[j] is not in the common subsequence. */
  insB: Uint8Array;
  segments: DiffSegment[];
}

export interface DiffOptions {
  /** Edit-distance cap for one Myers range (default 3000). */
  maxD?: number;
  /** Ranges (n + m) at or above this are split at patience anchors first (default 2000). */
  patienceAbove?: number;
}

type Range = [aLo: number, aHi: number, bLo: number, bHi: number];

function intern<T>(a: readonly T[], b: readonly T[]): { ai: Int32Array; bi: Int32Array; vocab: number } {
  const ids = new Map<T, number>();
  const id = (t: T): number => {
    let v = ids.get(t);
    if (v === undefined) {
      v = ids.size;
      ids.set(t, v);
    }
    return v;
  };
  const ai = new Int32Array(a.length);
  const bi = new Int32Array(b.length);
  for (let i = 0; i < a.length; i++) ai[i] = id(a[i]!);
  for (let i = 0; i < b.length; i++) bi[i] = id(b[i]!);
  return { ai, bi, vocab: ids.size };
}

/** Middle snake: returns the split point (x, y) relative to the range start, or null above `maxD`. */
function bisect(
  a: Int32Array,
  aLo: number,
  n: number,
  b: Int32Array,
  bLo: number,
  m: number,
  maxD: number,
): [number, number] | null {
  const dMax = Math.min(Math.ceil((n + m) / 2), maxD);
  const off = dMax;
  const len = 2 * dMax + 2;
  const v1 = new Int32Array(len).fill(-1);
  const v2 = new Int32Array(len).fill(-1);
  v1[off + 1] = 0;
  v2[off + 1] = 0;
  const delta = n - m;
  const front = delta % 2 !== 0;
  let k1s = 0;
  let k1e = 0;
  let k2s = 0;
  let k2e = 0;
  for (let d = 0; d < dMax; d++) {
    for (let k1 = -d + k1s; k1 <= d - k1e; k1 += 2) {
      const o1 = off + k1;
      let x1 = k1 === -d || (k1 !== d && v1[o1 - 1]! < v1[o1 + 1]!) ? v1[o1 + 1]! : v1[o1 - 1]! + 1;
      let y1 = x1 - k1;
      while (x1 < n && y1 < m && a[aLo + x1] === b[bLo + y1]) {
        x1++;
        y1++;
      }
      v1[o1] = x1;
      if (x1 > n) k1e += 2;
      else if (y1 > m) k1s += 2;
      else if (front) {
        const o2 = off + delta - k1;
        if (o2 >= 0 && o2 < len && v2[o2] !== -1 && x1 >= n - v2[o2]!) return [x1, y1];
      }
    }
    for (let k2 = -d + k2s; k2 <= d - k2e; k2 += 2) {
      const o2 = off + k2;
      let x2 = k2 === -d || (k2 !== d && v2[o2 - 1]! < v2[o2 + 1]!) ? v2[o2 + 1]! : v2[o2 - 1]! + 1;
      let y2 = x2 - k2;
      while (x2 < n && y2 < m && a[aLo + n - x2 - 1] === b[bLo + m - y2 - 1]) {
        x2++;
        y2++;
      }
      v2[o2] = x2;
      if (x2 > n) k2e += 2;
      else if (y2 > m) k2s += 2;
      else if (!front) {
        const o1 = off + delta - k2;
        if (o1 >= 0 && o1 < len && v1[o1] !== -1) {
          const x1 = v1[o1]!;
          const y1 = off + x1 - o1;
          if (x1 >= n - x2) return [x1, y1];
        }
      }
    }
  }
  return null;
}

/** Longest strictly increasing subsequence of `vals`; returns indexes into `vals`. */
function lis(vals: Int32Array): number[] {
  const tails: number[] = [];
  const prev = new Int32Array(vals.length).fill(-1);
  for (let i = 0; i < vals.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (vals[tails[mid]!]! < vals[i]!) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1]!;
    tails[lo] = i;
  }
  const out: number[] = [];
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = prev[i]!) out.push(i);
  return out.reverse();
}

export function diffSequences<T>(a: readonly T[], b: readonly T[], opts: DiffOptions = {}): SequenceDiff {
  const maxD = opts.maxD ?? 3000;
  const patienceAbove = opts.patienceAbove ?? 2000;
  const { ai, bi, vocab } = intern(a, b);
  const delA = new Uint8Array(a.length);
  const insB = new Uint8Array(b.length);
  const countA = new Int32Array(vocab);
  const countB = new Int32Array(vocab);
  const posB = new Int32Array(vocab);

  const replace = (aLo: number, aHi: number, bLo: number, bHi: number) => {
    delA.fill(1, aLo, aHi);
    insB.fill(1, bLo, bHi);
  };

  const stack: Range[] = [[0, a.length, 0, b.length]];
  while (stack.length) {
    let [aLo, aHi, bLo, bHi] = stack.pop()!;
    while (aLo < aHi && bLo < bHi && ai[aLo] === bi[bLo]) {
      aLo++;
      bLo++;
    }
    while (aLo < aHi && bLo < bHi && ai[aHi - 1] === bi[bHi - 1]) {
      aHi--;
      bHi--;
    }
    if (aLo === aHi || bLo === bHi) {
      replace(aLo, aHi, bLo, bHi);
      continue;
    }
    const n = aHi - aLo;
    const m = bHi - bLo;

    if (n + m >= patienceAbove) {
      for (let i = aLo; i < aHi; i++) countA[ai[i]!]!++;
      for (let j = bLo; j < bHi; j++) {
        countB[bi[j]!]!++;
        posB[bi[j]!] = j;
      }
      const aPos: number[] = [];
      const bPosList: number[] = [];
      for (let i = aLo; i < aHi; i++) {
        const t = ai[i]!;
        if (countA[t] === 1 && countB[t] === 1) {
          aPos.push(i);
          bPosList.push(posB[t]!);
        }
      }
      for (let i = aLo; i < aHi; i++) countA[ai[i]!] = 0;
      for (let j = bLo; j < bHi; j++) countB[bi[j]!] = 0;
      if (aPos.length) {
        const chain = lis(Int32Array.from(bPosList));
        let pa = aLo;
        let pb = bLo;
        for (const k of chain) {
          const ax = aPos[k]!;
          const bx = bPosList[k]!;
          if (ax > pa || bx > pb) stack.push([pa, ax, pb, bx]);
          pa = ax + 1;
          pb = bx + 1;
        }
        if (pa < aHi || pb < bHi) stack.push([pa, aHi, pb, bHi]);
        continue;
      }
    }

    const split = bisect(ai, aLo, n, bi, bLo, m, maxD);
    if (!split || ((split[0] === 0 || split[0] === n) && (split[1] === 0 || split[1] === m))) {
      replace(aLo, aHi, bLo, bHi);
      continue;
    }
    stack.push([aLo, aLo + split[0], bLo, bLo + split[1]]);
    stack.push([aLo + split[0], aHi, bLo + split[1], bHi]);
  }

  // Pair up the unmarked elements in order to produce segments.
  const segments: DiffSegment[] = [];
  const push = (kind: DiffKind, aS: number, aE: number, bS: number, bE: number) => {
    const last = segments[segments.length - 1];
    if (last && last.kind === kind && kind === 'equal') {
      last.aEnd = aE;
      last.bEnd = bE;
    } else segments.push({ kind, aStart: aS, aEnd: aE, bStart: bS, bEnd: bE });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && delA[i]) {
      const s = i;
      while (i < a.length && delA[i]) i++;
      push('delete', s, i, j, j);
    } else if (j < b.length && insB[j]) {
      const s = j;
      while (j < b.length && insB[j]) j++;
      push('insert', i, i, s, j);
    } else {
      const sa = i;
      const sb = j;
      while (i < a.length && j < b.length && !delA[i] && !insB[j]) {
        i++;
        j++;
      }
      push('equal', sa, i, sb, j);
    }
  }
  return { delA, insB, segments };
}
