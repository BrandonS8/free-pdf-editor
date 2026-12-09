import { describe, expect, it } from 'vitest';
import { buildPrecacheManifest, cacheNameFor } from './precache';

describe('buildPrecacheManifest', () => {
  const files = [
    'index.html',
    'assets/index-abc.js',
    'assets/index-abc.js.map',
    'sw.js',
    '.htaccess',
    'manifest.webmanifest',
    String.raw`icons\icon-192.png`,
    'pdfjs/cmaps/a.bcmap',
    'pdfjs/wasm/x.wasm',
    'assets/index-abc.js',
  ];
  it('drops the worker, maps and server config, de-duplicates and sorts', () => {
    const m = buildPrecacheManifest(files, 'v1');
    expect(m.core).toEqual(['assets/index-abc.js', 'icons/icon-192.png', 'index.html', 'manifest.webmanifest']);
    expect(m.version).toBe('v1');
  });
  it('puts pdf.js data in the optional group', () => {
    expect(buildPrecacheManifest(files, 'v1').optional).toEqual(['pdfjs/cmaps/a.bcmap', 'pdfjs/wasm/x.wasm']);
  });
  it('is order independent', () => {
    expect(buildPrecacheManifest([...files].reverse(), 'v1')).toEqual(buildPrecacheManifest(files, 'v1'));
  });
  it('names caches by version', () => {
    expect(cacheNameFor('abc')).toBe('fpe-precache-abc');
  });
});
