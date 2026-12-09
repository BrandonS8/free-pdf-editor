import { nanoid } from 'nanoid';
import { kvGet, kvKey, kvSet } from '../../storage/kv';
import type { PageRef, Point, StampObject } from '../../model/types';
import { measureHelvetica } from '../overlay/render/paint';

/** Stamp library: standard stamps, custom text stamps and saved image stamps. */

export interface StampPreset {
  id: string;
  label: string;
  color: string;
  /** Second line template; supports {date} {time} {datetime} {user}. */
  subtitle?: string;
}

const RED = '#c62828';
const GREEN = '#2e7d32';
const BLUE = '#1565c0';
const ORANGE = '#e65100';

export const STAMP_PRESETS: readonly StampPreset[] = [
  { id: 'approved', label: 'Approved', color: GREEN },
  { id: 'rejected', label: 'Rejected', color: RED },
  { id: 'draft', label: 'Draft', color: BLUE },
  { id: 'confidential', label: 'Confidential', color: RED },
  { id: 'final', label: 'Final', color: GREEN },
  { id: 'reviewed', label: 'Reviewed', color: BLUE },
  { id: 'received', label: 'Received', color: BLUE, subtitle: '{date}' },
  { id: 'void', label: 'Void', color: RED },
  { id: 'for-comment', label: 'For Comment', color: ORANGE },
  { id: 'not-approved', label: 'Not Approved', color: RED },
  { id: 'sign-here', label: 'Sign Here', color: ORANGE },
] as const;

export const CUSTOM_TEXT_ID = 'custom-text';
export const SIGN_HERE_PRESET = 'sign-here';

export const presetById = (id: string): StampPreset | undefined => STAMP_PRESETS.find((p) => p.id === id);

// ---- tokens ----------------------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number): string => String(n).padStart(2, '0');

export const formatStampDate = (d: Date): string => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
export const formatStampTime = (d: Date): string => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

export interface TokenContext {
  now: Date;
  user: string;
}

/** Replace {date}, {time}, {datetime} and {user} in `text`. Unknown tokens are left alone. */
export function expandTokens(text: string, ctx: TokenContext): string {
  return text.replace(/\{(date|time|datetime|user)\}/gi, (_m, name: string) => {
    switch (name.toLowerCase()) {
      case 'date':
        return formatStampDate(ctx.now);
      case 'time':
        return formatStampTime(ctx.now);
      case 'datetime':
        return `${formatStampDate(ctx.now)} ${formatStampTime(ctx.now)}`;
      default:
        return ctx.user;
    }
  });
}

export interface SubtitleOptions {
  date: boolean;
  time: boolean;
  user: boolean;
}

/** The "date/time and user name" line under the label, from the toggles. Empty when none. */
export function stampSubtitle(opts: SubtitleOptions, ctx: TokenContext): string {
  const when = [opts.date ? formatStampDate(ctx.now) : '', opts.time ? formatStampTime(ctx.now) : ''].filter(Boolean).join(' ');
  return [when, opts.user ? ctx.user : ''].filter(Boolean).join(' - ');
}

// ---- building stamp objects --------------------------------------------------------------------------

export const MAX_STAMP_TEXT = 40;

export interface StampSpec {
  label: string;
  color: string;
  preset?: string;
  subtitle?: string;
  dataUrl?: string;
  /** Natural aspect (h / w) for image stamps. */
  aspect?: number;
}

/** Size in points of a text stamp: the label at a fixed height, widened to fit. */
export function stampSize(
  spec: Pick<StampSpec, 'label' | 'subtitle' | 'preset'>,
  measure: (text: string, bold: boolean) => number = measureHelvetica,
): { w: number; h: number } {
  const h = spec.subtitle ? 58 : 42;
  const labelSize = spec.subtitle ? h * 0.38 : h * 0.5;
  const labelW = measure(spec.label.toUpperCase(), true) * labelSize;
  const subSize = spec.subtitle ? Math.min(labelSize * 0.45, h * 0.18) : 0;
  const subW = spec.subtitle ? measure(spec.subtitle, false) * subSize : 0;
  const extra = spec.preset === SIGN_HERE_PRESET ? h * 0.5 : 0;
  const w = Math.min(320, Math.max(96, Math.ceil(Math.max(labelW, subW) + 28 + extra)));
  return { w, h };
}

export const IMAGE_STAMP_WIDTH = 140;

export interface StampBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Box centred on `point`, clamped inside the page when it fits. */
export function boxAround(point: Point, size: { w: number; h: number }, page: Pick<PageRef, 'width' | 'height'>): StampBox {
  const x = Math.min(Math.max(0, point.x - size.w / 2), Math.max(0, page.width - size.w));
  const y = Math.min(Math.max(0, point.y - size.h / 2), Math.max(0, page.height - size.h));
  return { x, y, w: size.w, h: size.h };
}

export function stampObject(
  spec: StampSpec,
  pageId: string,
  point: Point,
  page: Pick<PageRef, 'width' | 'height'>,
  opts: { id?: string; now?: number; rotation?: number } = {},
): StampObject {
  const size = spec.dataUrl
    ? { w: IMAGE_STAMP_WIDTH, h: IMAGE_STAMP_WIDTH * (spec.aspect && spec.aspect > 0 ? spec.aspect : 0.5) }
    : stampSize(spec);
  const box = boxAround(point, size, page);
  const o: StampObject = {
    id: opts.id ?? nanoid(),
    pageId,
    type: 'stamp',
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    rotation: opts.rotation ?? 0,
    opacity: 1,
    createdAt: opts.now ?? Date.now(),
    label: spec.label,
    color: spec.color,
  };
  if (spec.preset) o.preset = spec.preset;
  if (spec.subtitle) o.subtitle = spec.subtitle;
  if (spec.dataUrl) o.dataUrl = spec.dataUrl;
  return o;
}

export interface StampChoice {
  id: string;
  /** Saved image stamps (looked up by id). */
  images: readonly SavedImageStamp[];
  customText: string;
  color: string | null;
  subtitle: SubtitleOptions;
}

/** Resolve the armed stamp to a spec, expanding tokens with the current date and author. */
export function resolveStamp(choice: StampChoice, ctx: TokenContext): StampSpec | null {
  const img = choice.images.find((i) => i.id === choice.id);
  if (img) return { label: img.name, color: '#000000', dataUrl: img.dataUrl, aspect: img.height / Math.max(1, img.width) };
  if (choice.id === CUSTOM_TEXT_ID) {
    const label = expandTokens(choice.customText.trim().slice(0, MAX_STAMP_TEXT), ctx);
    if (!label) return null;
    const sub = stampSubtitle(choice.subtitle, ctx);
    return { label, color: choice.color ?? RED, ...(sub ? { subtitle: sub } : {}) };
  }
  const preset = presetById(choice.id);
  if (!preset) return null;
  const own = preset.subtitle ? expandTokens(preset.subtitle, ctx) : '';
  const extra = stampSubtitle(choice.subtitle, ctx);
  // A preset's own line (e.g. Received {date}) is not repeated when the date toggle is on.
  const sub = own && choice.subtitle.date && !choice.subtitle.time && !choice.subtitle.user ? own : [own, extra].filter(Boolean).join(' - ');
  return { label: preset.label, color: choice.color ?? preset.color, preset: preset.id, ...(sub ? { subtitle: sub } : {}) };
}

// ---- saved image stamps (IndexedDB) -------------------------------------------------------------------

export interface SavedImageStamp {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
}

/** IndexedDB key `fpe:stamps:v1`. */
export const stampsKey = kvKey<SavedImageStamp[]>('stamps', [], 1);

export async function listImageStamps(): Promise<SavedImageStamp[]> {
  const v = await kvGet(stampsKey);
  return Array.isArray(v) ? v.filter((s): s is SavedImageStamp => !!s && typeof s.dataUrl === 'string' && typeof s.id === 'string') : [];
}

export async function addImageStamp(s: Omit<SavedImageStamp, 'id' | 'createdAt'>): Promise<SavedImageStamp[]> {
  const list = await listImageStamps();
  const next = [...list, { ...s, id: nanoid(), createdAt: Date.now() }];
  await kvSet(stampsKey, next);
  return next;
}

export async function removeImageStamp(id: string): Promise<SavedImageStamp[]> {
  const next = (await listImageStamps()).filter((s) => s.id !== id);
  await kvSet(stampsKey, next);
  return next;
}
