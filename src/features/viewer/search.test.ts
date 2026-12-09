import { describe, expect, it } from 'vitest';
import { findMatches, foldCase } from './search';

const none = (n: number) => new Array<boolean>(n).fill(false);

describe('findMatches', () => {
  it('is case-insensitive and finds multiple non-overlapping matches', () => {
    const m = findMatches(['Hello hello HELLO'], none(1), 'hello');
    expect(m).toHaveLength(3);
    expect(m[1]!.segments).toEqual([{ item: 0, start: 6, end: 11 }]);
    expect(findMatches(['aaaa'], none(1), 'aa')).toHaveLength(2);
  });

  it('matches across items', () => {
    const m = findMatches(['Hel', 'lo wor', 'ld'], none(3), 'lo world');
    expect(m).toHaveLength(1);
    expect(m[0]!.segments).toEqual([
      { item: 1, start: 0, end: 6 },
      { item: 2, start: 0, end: 2 },
    ]);
  });

  it('treats an end-of-line as a space', () => {
    const m = findMatches(['foo', 'bar'], [true, false], 'foo bar');
    expect(m).toHaveLength(1);
    expect(m[0]!.segments.map((s) => s.item)).toEqual([0, 1]);
  });

  it('returns nothing for empty/blank queries or no hits', () => {
    expect(findMatches(['abc'], none(1), '')).toEqual([]);
    expect(findMatches(['abc'], none(1), '   ')).toEqual([]);
    expect(findMatches(['abc'], none(1), 'z')).toEqual([]);
    expect(findMatches([], [], 'z')).toEqual([]);
  });

  it('keeps offsets stable for characters whose case-fold changes length', () => {
    expect(foldCase('İx')).toHaveLength(2);
    const m = findMatches(['İstanbul'], none(1), 'stanbul');
    expect(m[0]!.segments).toEqual([{ item: 0, start: 1, end: 8 }]);
  });
});
