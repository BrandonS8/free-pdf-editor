import { describe, expect, it } from 'vitest';
import { isSafeUrl, safeUrl } from './url';

describe('safeUrl', () => {
  it('accepts http, https and mailto', () => {
    expect(safeUrl('https://example.com')).toBe('https://example.com/');
    expect(safeUrl('http://example.com/a?b=1#c')).toBe('http://example.com/a?b=1#c');
    expect(safeUrl('mailto:a@b.co')).toBe('mailto:a@b.co');
    expect(safeUrl('  HTTPS://Example.com/x  ')).toBe('https://example.com/x');
  });

  it('adds a scheme to bare hosts and addresses', () => {
    expect(safeUrl('example.com/page')).toBe('https://example.com/page');
    expect(safeUrl('www.example.com')).toBe('https://www.example.com/');
    expect(safeUrl('a@b.co')).toBe('mailto:a@b.co');
  });

  it('rejects dangerous or unsupported schemes', () => {
    for (const bad of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'java\nscript:alert(1)',
      'data:text/html;base64,AAAA',
      'file:///etc/passwd',
      'ftp://example.com',
      'vbscript:x',
      'blob:https://example.com/x',
      'tel:123',
    ]) {
      expect(safeUrl(bad), bad).toBeNull();
      expect(isSafeUrl(bad)).toBe(false);
    }
  });

  it('rejects empty, malformed and oversized input', () => {
    expect(safeUrl('')).toBeNull();
    expect(safeUrl('   ')).toBeNull();
    expect(safeUrl('not a url')).toBeNull();
    expect(safeUrl('https://')).toBeNull();
    expect(safeUrl(null)).toBeNull();
    expect(safeUrl(undefined)).toBeNull();
    expect(safeUrl(`https://example.com/${'a'.repeat(3000)}`)).toBeNull();
  });
});
