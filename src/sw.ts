// Service worker (built separately to /sw.js by the `serviceWorker` plugin in vite.config.ts).
// Precaches the app shell on install, serves it cache-first (index.html network-first), and
// updates only after the page asks (SKIP_WAITING). Never touches non-GET or cross-origin requests.
import { CACHE_PREFIX, cacheNameFor } from './pwa/precache';
import type { PrecacheManifest } from './pwa/precache';
import { routeRequest } from './pwa/swRouting';

declare const __PRECACHE__: PrecacheManifest;

const sw = self as unknown as ServiceWorkerGlobalScope;
const manifest = __PRECACHE__;
const CACHE = cacheNameFor(manifest.version);
const scope = new URL('./', sw.location.href).href;
const abs = (rel: string): string => new URL(rel, scope).href;
const shellUrl = abs('index.html');
const precached = new Set([...manifest.core, ...manifest.optional].map(abs));

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // `reload` bypasses the HTTP cache so a half-stale deploy is never frozen into the precache.
      const fetchInto = (rel: string) => cache.add(new Request(abs(rel), { cache: 'reload' }));
      await Promise.all(manifest.core.map(fetchInto));
      await Promise.allSettled(manifest.optional.map(fetchInto));
    })(),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void sw.skipWaiting();
});

async function networkFirstShell(): Promise<Response> {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(shellUrl, { cache: 'no-cache' });
    if (res.ok) void cache.put(shellUrl, res.clone());
    return res;
  } catch {
    const hit = await cache.match(shellUrl, { ignoreVary: true });
    if (hit) return hit;
    throw new Error('Offline and index.html is not cached');
  }
}

async function cacheFirst(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') void cache.put(request, res.clone());
  return res;
}

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  const strategy = routeRequest(
    { method: req.method, url: req.url, mode: req.mode, hasRange: req.headers.has('range') },
    { scope, precached },
  );
  if (strategy === 'ignore') return;
  event.respondWith(strategy === 'network-first-shell' ? networkFirstShell() : cacheFirst(req));
});
