// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { diffSequences } from './diff';
import { alignPages, compareTexts, tokenizeWords, wordRuns } from './textDiff';

/** Rebuild both inputs from the segments: proves the diff is a valid edit script. */
function check(a: string[], b: string[]) {
  const d = diffSequences(a, b);
  const ra: string[] = [];
  const rb: string[] = [];
  for (const s of d.segments) {
    if (s.kind === 'equal') {
      expect(a.slice(s.aStart, s.aEnd)).toEqual(b.slice(s.bStart, s.bEnd));
    }
    ra.push(...a.slice(s.aStart, s.aEnd));
    rb.push(...b.slice(s.bStart, s.bEnd));
  }
  expect(ra).toEqual(a);
  expect(rb).toEqual(b);
  return d;
}

const w = (s: string) => s.split(' ').filter(Boolean);

describe('diffSequences', () => {
  it('handles identical, empty and totally different input', () => {
    expect(check(w('a b c'), w('a b c')).segments).toHaveLength(1);
    expect(check([], []).segments).toHaveLength(0);
    expect(check([], w('a b')).segments.map((s) => s.kind)).toEqual(['insert']);
    expect(check(w('a b'), []).segments.map((s) => s.kind)).toEqual(['delete']);
    check(w('a b c'), w('x y z'));
  });

  it('finds an insertion, a deletion and a replacement', () => {
    const ins = check(w('the quick fox'), w('the quick brown fox'));
    expect(ins.segments.map((s) => s.kind)).toEqual(['equal', 'insert', 'equal']);
    expect(ins.insB[2]).toBe(1);
    const del = check(w('the quick brown fox'), w('the fox'));
    expect(del.segments.map((s) => s.kind)).toEqual(['equal', 'delete', 'equal']);
    const rep = check(w('I like cats a lot'), w('I like dogs a lot'));
    expect(rep.segments.map((s) => s.kind)).toEqual(['equal', 'delete', 'insert', 'equal']);
    expect(rep.delA.reduce((x, y) => x + y, 0)).toBe(1);
  });

  it('is optimal on a classic example', () => {
    const d = check('A B C A B B A'.split(' '), 'C B A B A C'.split(' '));
    const common = d.segments.filter((s) => s.kind === 'equal').reduce((n, s) => n + s.aEnd - s.aStart, 0);
    expect(common).toBe(4); // LCS length
  });

  it('works on unicode tokens', () => {
    const a = tokenizeWords('Привет мир \u{1F600} naïve café 日本語 テスト');
    const b = tokenizeWords('Привет мир \u{1F600} naive café 日本語 は テスト');
    const d = check(a, b);
    expect(d.delA.reduce((x, y) => x + y, 0)).toBe(1);
    expect(d.insB.reduce((x, y) => x + y, 0)).toBe(2);
  });

  it('normalises composed and decomposed forms', () => {
    expect(tokenizeWords('café')).toEqual(tokenizeWords('café'));
  });

  it('diffs 20k random words with scattered edits in under a second', () => {
    let s = 12345;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const vocab = Array.from({ length: 800 }, (_, i) => `w${i}`);
    const a = Array.from({ length: 20000 }, () => vocab[Math.floor(rnd() * vocab.length)]!);
    const b = a.slice();
    for (let k = 0; k < 150; k++) {
      const at = Math.floor(rnd() * b.length);
      const r = rnd();
      if (r < 0.33) b.splice(at, 1);
      else if (r < 0.66) b.splice(at, 0, `new${k}`);
      else b[at] = `chg${k}`;
    }
    const t = performance.now();
    const d = check(a, b);
    const ms = performance.now() - t;
    expect(ms).toBeLessThan(1000);
    const edits = d.delA.reduce((x, y) => x + y, 0) + d.insB.reduce((x, y) => x + y, 0);
    expect(edits).toBeLessThanOrEqual(150 * 2);
    expect(edits).toBeGreaterThan(100);
  });

  it('copes with 50k words that differ heavily without hanging', () => {
    let s = 7;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const a = Array.from({ length: 50000 }, () => `x${Math.floor(rnd() * 100000)}`);
    const b = a.map((t) => (rnd() < 0.1 ? `y${t}` : t));
    const t = performance.now();
    check(a, b);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe('page text comparison', () => {
  it('aligns pages: identical, inserted and replaced', () => {
    const a = ['one', 'two', 'three', 'four'];
    const b = ['one', 'new page', 'two', 'three', 'FOUR changed'];
    const pairs = alignPages(a, b);
    expect(pairs).toEqual([
      { a: 0, b: 0 },
      { a: null, b: 1 },
      { a: 1, b: 2 },
      { a: 2, b: 3 },
      { a: 3, b: 4 },
    ]);
  });

  it('pairs unequal page counts without losing pages', () => {
    const pairs = alignPages(['a', 'b'], ['a']);
    expect(pairs).toEqual([{ a: 0, b: 0 }, { a: 1, b: null }]);
    expect(alignPages([], ['x'])).toEqual([{ a: null, b: 0 }]);
  });

  it('counts changes and reports their pages', () => {
    const t = compareTexts(['hello big world', 'second page text'], ['hello world', 'second page new text here']);
    expect(t.counts).toEqual({ inserted: 2, deleted: 1, changes: 3, identical: false });
    expect(t.changes[0]).toMatchObject({ pageA: 0, pageB: 0 });
    expect(t.changes[1]).toMatchObject({ pageA: 1, pageB: 1 });
    const runs = wordRuns(t.a, t.changeOfA, t.a.pageStart[0]!, t.a.pageStart[1]!);
    expect(runs).toEqual([
      { text: 'hello', change: -1 },
      { text: 'big', change: 0 },
      { text: 'world', change: -1 },
    ]);
  });

  it('reports identical documents', () => {
    const t = compareTexts(['same text'], ['same   text\n']);
    expect(t.counts.identical).toBe(true);
    expect(t.changes).toHaveLength(0);
  });
});
