import { describe, expect, it } from 'vitest';
import { baseName, editedName, imageFileName, parsePageRange, sanitizeFileName } from './filename';

describe('file names', () => {
  it('adds -edited once', () => {
    expect(editedName('report.pdf')).toBe('report-edited.pdf');
    expect(editedName('Report.PDF')).toBe('Report-edited.pdf');
    expect(editedName('report-edited.pdf')).toBe('report-edited.pdf');
    expect(editedName(undefined)).toBe('document-edited.pdf');
  });
  it('sanitizes', () => {
    expect(sanitizeFileName('a/b:c?.pdf', '.pdf')).toBe('abc.pdf');
    expect(sanitizeFileName('  ', '.pdf')).toBe('document.pdf');
    expect(sanitizeFileName('x', '.pdf')).toBe('x.pdf');
    expect(sanitizeFileName('..hidden.', '.pdf')).toBe('hidden.pdf');
    expect(baseName('a b.pdf')).toBe('a b');
  });
  it('pads image names', () => {
    expect(imageFileName('doc', 3, 12, 'png')).toBe('doc-page-03.png');
    expect(imageFileName('doc', 3, 1200, 'jpg')).toBe('doc-page-0003.jpg');
  });
});

describe('parsePageRange', () => {
  it('parses lists and ranges', () => {
    expect(parsePageRange('1-3,5', 10)).toEqual({ ok: true, pages: [0, 1, 2, 4] });
    expect(parsePageRange(' 5 , 1-2 ,2', 10)).toEqual({ ok: true, pages: [0, 1, 4] });
    expect(parsePageRange('8-', 10)).toEqual({ ok: true, pages: [7, 8, 9] });
  });
  it('rejects bad input', () => {
    for (const bad of ['', 'a', '0', '11', '3-1', '1--2', '1-3-5']) {
      expect(parsePageRange(bad, 10).ok).toBe(false);
    }
  });
});
