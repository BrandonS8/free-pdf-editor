import { describe, expect, it } from 'vitest';
import { groupLines, type TextRun } from './pdfToText';

const run = (str: string, x: number, y: number, width = str.length * 6, height = 10): TextRun => ({
  str,
  x,
  y,
  width,
  height,
});

describe('groupLines', () => {
  it('returns an empty string for no text', () => {
    expect(groupLines([])).toBe('');
    expect(groupLines([run('', 0, 0)])).toBe('');
  });

  it('puts runs on the same baseline on one line, left to right', () => {
    // Given out of order on purpose.
    const text = groupLines([run('world', 60, 700), run('Hello', 0, 700.2)]);
    expect(text).toBe('Hello world');
  });

  it('orders lines top to bottom (PDF y grows upward)', () => {
    const text = groupLines([run('Second', 0, 680), run('First', 0, 700)]);
    expect(text).toBe('First\nSecond');
  });

  it('adds a blank line for a large vertical gap', () => {
    const text = groupLines([run('Title', 0, 700), run('Body', 0, 640)]);
    expect(text).toBe('Title\n\nBody');
  });

  it('keeps words apart when there is a horizontal gap', () => {
    const text = groupLines([run('Name:', 0, 500, 30), run('Ada', 200, 500, 18)]);
    expect(text).toBe('Name: Ada');
  });

  it('does not add a space between adjacent runs of one word', () => {
    const text = groupLines([run('Pri', 0, 500, 15), run('nt', 15, 500, 9)]);
    expect(text).toBe('Print');
  });

  it('groups slightly jittered baselines within half a line height', () => {
    const text = groupLines([run('a', 0, 500), run('b', 20, 503), run('c', 0, 486)]);
    expect(text).toBe('a b\nc');
  });
});
