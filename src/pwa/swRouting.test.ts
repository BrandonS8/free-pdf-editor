import { describe, expect, it } from 'vitest';
import { routeRequest } from './swRouting';

const scope = 'https://example.test/pdf/';
const precached = new Set(['https://example.test/pdf/assets/app-1.js', 'https://example.test/pdf/pdfjs/wasm/a.wasm', 'https://example.test/pdf/manifest.webmanifest']);
const ctx = { scope, precached };
const get = (url: string, extra: Record<string, unknown> = {}) => routeRequest({ method: 'GET', url, ...extra }, ctx);

describe('routeRequest', () => {
  it('serves hashed assets and precached files cache-first', () => {
    expect(get(scope + 'assets/app-1.js')).toBe('cache-first');
    expect(get(scope + 'assets/unlisted-2.css')).toBe('cache-first');
    expect(get(scope + 'pdfjs/wasm/a.wasm')).toBe('cache-first');
    expect(get(scope + 'manifest.webmanifest?x=1')).toBe('cache-first');
  });
  it('serves navigations and index.html network-first', () => {
    expect(get(scope, { mode: 'navigate' })).toBe('network-first-shell');
    expect(get(scope + 'index.html')).toBe('network-first-shell');
    expect(get(scope + '?open=1')).toBe('network-first-shell');
    expect(get(scope + 'anything', { mode: 'navigate' })).toBe('network-first-shell');
  });
  it('ignores non-GET, cross-origin, out-of-scope, range and sw.js requests', () => {
    expect(routeRequest({ method: 'POST', url: scope + 'assets/app-1.js' }, ctx)).toBe('ignore');
    expect(get('https://cdn.test/pdf/assets/app-1.js')).toBe('ignore');
    expect(get('https://example.test/other/assets/app-1.js')).toBe('ignore');
    expect(get(scope + 'assets/app-1.js', { hasRange: true })).toBe('ignore');
    expect(get(scope + 'sw.js')).toBe('ignore');
    expect(get(scope + 'api/thing.json')).toBe('ignore');
    expect(get('not a url')).toBe('ignore');
  });
});
