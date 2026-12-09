import { nanoid } from 'nanoid';
import { safeUrl } from '../../core/url';
import type { LinkObject } from '../../model/types';

/** Link regions: validation of the target and object construction. */

export type LinkParse = { ok: true; patch: { url: string | undefined; page: number | undefined } } | { ok: false; error: 'url' | 'page' | 'empty' };

/**
 * Validate what the user typed. A URL wins when both are given. URLs must be http(s) or mailto
 * (see `safeUrl`); a page number is 1-based in the UI and stored 0-based, and must exist.
 */
export function parseLinkTarget(urlText: string, pageText: string, pageCount: number): LinkParse {
  const u = urlText.trim();
  const p = pageText.trim();
  if (u) {
    const url = safeUrl(u);
    return url ? { ok: true, patch: { url, page: undefined } } : { ok: false, error: 'url' };
  }
  if (p) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 1 || n > pageCount) return { ok: false, error: 'page' };
    return { ok: true, patch: { url: undefined, page: n - 1 } };
  }
  return { ok: false, error: 'empty' };
}

export const MIN_LINK_SIDE = 6;

export function linkObject(pageId: string, rect: { x: number; y: number; w: number; h: number }, opts: { id?: string; now?: number } = {}): LinkObject {
  return {
    id: opts.id ?? nanoid(),
    pageId,
    type: 'link',
    x: rect.x,
    y: rect.y,
    w: Math.max(MIN_LINK_SIDE, rect.w),
    h: Math.max(MIN_LINK_SIDE, rect.h),
    rotation: 0,
    opacity: 1,
    createdAt: opts.now ?? Date.now(),
  };
}

export const describeLink = (o: Pick<LinkObject, 'url' | 'page'>): string =>
  o.url ? o.url : o.page !== undefined ? `Page ${o.page + 1}` : '';
