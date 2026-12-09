/** How the service worker should answer a request. */
export type Strategy =
  /** Do not intercept: let the browser go to the network. */
  | 'ignore'
  /** Serve from the precache; fall back to the network (and cache hashed build assets). */
  | 'cache-first'
  /** Try the network, fall back to the cached app shell (index.html). */
  | 'network-first-shell';

export interface RequestInfo {
  method: string;
  url: string;
  /** `request.mode` */
  mode?: string;
  /** `Range` header present (media/partial requests are never cached). */
  hasRange?: boolean;
}

export interface RouteContext {
  /** Absolute URL of the SW scope, with trailing slash (e.g. https://x.test/app/). */
  scope: string;
  /** Absolute URLs of every precached file. */
  precached: ReadonlySet<string>;
}

/** Decide the caching strategy for a request. Never touches non-GET or cross-origin requests. */
export function routeRequest(req: RequestInfo, ctx: RouteContext): Strategy {
  if (req.method !== 'GET' || req.hasRange) return 'ignore';
  let url: URL;
  let scope: URL;
  try {
    url = new URL(req.url);
    scope = new URL(ctx.scope);
  } catch {
    return 'ignore';
  }
  if (url.origin !== scope.origin) return 'ignore';
  if (!url.pathname.startsWith(scope.pathname)) return 'ignore';

  const rel = url.pathname.slice(scope.pathname.length);
  if (req.mode === 'navigate' || rel === '' || rel === 'index.html') return 'network-first-shell';

  // sw.js itself must always come from the network (the browser's update check bypasses us anyway).
  if (rel === 'sw.js') return 'ignore';

  const key = scope.origin + url.pathname;
  if (ctx.precached.has(key) || rel.startsWith('assets/')) return 'cache-first';
  return 'ignore';
}
