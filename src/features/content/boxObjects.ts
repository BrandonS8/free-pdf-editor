import { nanoid } from 'nanoid';
import type { PageRef, RedactObject, WhiteoutObject } from '../../model/types';
import type { Box } from './geometry';

const base = (pageId: string, b: Box, id?: string) => ({
  id: id ?? nanoid(),
  pageId,
  x: b.x,
  y: b.y,
  w: b.w,
  h: b.h,
  rotation: 0,
  opacity: 1,
  createdAt: Date.now(),
});

export const makeWhiteout = (pageId: string, b: Box, color: string, id?: string): WhiteoutObject => ({
  ...base(pageId, b, id),
  type: 'whiteout',
  color,
});

export const makeRedact = (pageId: string, b: Box, fill: string, overlayText: string, id?: string): RedactObject => ({
  ...base(pageId, b, id),
  type: 'redact',
  fill,
  ...(overlayText ? { overlayText } : {}),
});

/** Keep only boxes that are not already covered by an identical existing redaction (same page). */
export function newRedactBoxes(existing: readonly RedactObject[], page: Pick<PageRef, 'id'>, boxes: readonly Box[]): Box[] {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  return boxes.filter(
    (b) => !existing.some((o) => o.pageId === page.id && near(o.x, b.x) && near(o.y, b.y) && near(o.w, b.w) && near(o.h, b.h)),
  );
}
