import { describe, expect, it } from 'vitest';
import type { TextRun } from '../../model/types';
import { applyStyleToRange, deleteRange, insertText, normalizeRuns, plainText, splitRunsAt, styleInRange } from './runs';

const r = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text, fontFamily: 'Helvetica', fontSize: 12, color: '#000000', bold: false, italic: false,
  underline: false, strike: false, script: 'normal', letterSpacing: 0, ...extra,
});

describe('run range ops', () => {
  it('splits at an offset inside a run', () => {
    const { runs, index } = splitRunsAt([r('hello')], 2);
    expect(runs.map((x) => x.text)).toEqual(['he', 'llo']);
    expect(index).toBe(1);
  });
  it('formats a range and merges identical neighbours', () => {
    const out = applyStyleToRange([r('hello world')], 0, 5, { bold: true });
    expect(out.map((x) => [x.text, x.bold])).toEqual([['hello', true], [' world', false]]);
    const back = applyStyleToRange(out, 0, 5, { bold: false });
    expect(back).toHaveLength(1);
    expect(plainText(back)).toBe('hello world');
  });
  it('formats across runs', () => {
    const out = applyStyleToRange([r('ab'), r('cd', { italic: true })], 1, 3, { color: '#ff0000' });
    expect(out.map((x) => x.text)).toEqual(['a', 'b', 'c', 'd'].length === 4 ? ['a', 'b', 'c', 'd'] : []);
  });
  it('reports mixed styles as undefined', () => {
    const runs = applyStyleToRange([r('hello world')], 0, 5, { bold: true });
    expect(styleInRange(runs, 0, 5).bold).toBe(true);
    expect(styleInRange(runs, 0, 11).bold).toBeUndefined();
    expect(styleInRange(runs, 0, 11).fontSize).toBe(12);
  });
  it('inserts with caret style and deletes ranges', () => {
    const runs = [r('ab', { bold: true }), r('cd')];
    const ins = insertText(runs, 2, 'X');
    expect(ins.find((x) => x.text.includes('X'))!.bold).toBe(true);
    expect(plainText(deleteRange(runs, 1, 3))).toBe('ad');
  });
  it('keeps one empty run when everything is removed', () => {
    const out = deleteRange([r('ab')], 0, 2);
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toBe('');
    expect(normalizeRuns([]).length).toBe(1);
  });
});
