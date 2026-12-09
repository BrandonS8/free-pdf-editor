import type { PDFDocumentProxy } from 'pdfjs-dist';
import { nanoid } from 'nanoid';
import type { EditorObject, PageRef } from '../../model/types';
import { readPageFormFields } from '../forms/acroform';
import { formatDate } from '../forms/autofill';
import type { DateStyle } from '../forms/autofill';
import { detectTargets } from '../forms/detect';
import type { FieldTarget, FormFieldInfo, Rect } from '../forms/types';
import { cornerBox, dateObject, fitToTarget, naturalSize, signatureObject, DEFAULT_WIDTH } from './place';
import type { Corner, FitTarget } from './place';
import type { SavedSignature } from './types';

export type AutoKind = 'signature' | 'initials' | 'date';

/** A place on a page where auto-sign would put something. */
export interface AutoTarget {
  id: string;
  pageIndex: number;
  pageId: string;
  rect: Rect;
  shape: FitTarget['shape'];
  kind: AutoKind;
  label: string;
  /** Model-space baseline for date text. */
  baselineY: number;
  fontSize: number;
  source: 'detected' | 'acroform';
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Merge flat-form detections with real AcroForm signature fields for one page. Detections that
 * sit on top of a signature field are dropped (the field wins).
 */
export function classifyTargets(
  detected: readonly FieldTarget[],
  fields: readonly FormFieldInfo[],
  page: Pick<PageRef, 'id'>,
  pageIndex: number,
): AutoTarget[] {
  const out: AutoTarget[] = [];
  const sigRects: Rect[] = [];
  for (const f of fields) {
    if (f.type !== 'signature' || f.readOnly) continue;
    for (const w of f.widgets.length ? f.widgets : [{ rect: f.rect }]) {
      sigRects.push(w.rect);
      out.push({
        id: `acro:${f.name}:${out.length}`,
        pageIndex,
        pageId: page.id,
        rect: w.rect,
        shape: 'widget',
        kind: /\binitials?\b/i.test(f.name) ? 'initials' : 'signature',
        label: f.name,
        baselineY: w.rect.y + w.rect.h,
        fontSize: 11,
        source: 'acroform',
      });
    }
  }
  for (const t of detected) {
    if (t.shape === 'checkbox') continue;
    if (t.kind !== 'signature' && t.kind !== 'initials' && t.kind !== 'date') continue;
    if (sigRects.some((r) => overlaps(r, t.rect))) continue;
    out.push({
      id: t.id,
      pageIndex,
      pageId: page.id,
      rect: t.rect,
      shape: t.shape,
      kind: t.kind,
      label: t.label,
      baselineY: t.baselineY,
      fontSize: t.suggestedFontSize,
      source: 'detected',
    });
  }
  return out;
}

/** Scan every page of the current document (blank pages are skipped). */
export async function scanForTargets(
  pages: readonly PageRef[],
  getPdf: (sourceId: string) => PDFDocumentProxy | undefined,
  onProgress?: (done: number, total: number) => void,
): Promise<AutoTarget[]> {
  const out: AutoTarget[] = [];
  for (let i = 0; i < pages.length; i++) {
    const ref = pages[i]!;
    onProgress?.(i, pages.length);
    const pdf = ref.source ? getPdf(ref.source) : undefined;
    if (!pdf) continue;
    try {
      const page = await pdf.getPage(ref.sourceIndex + 1);
      const [detected, fields] = await Promise.all([
        detectTargets(page, { pageIndex: i }),
        readPageFormFields(page, i),
      ]);
      out.push(...classifyTargets(detected, fields, ref, i));
    } catch {
      /* a page that cannot be scanned simply yields no targets */
    }
  }
  onProgress?.(pages.length, pages.length);
  return out;
}

export interface TargetCounts {
  signature: number;
  initials: number;
  date: number;
}

export function countTargets(targets: readonly AutoTarget[]): TargetCounts {
  const c: TargetCounts = { signature: 0, initials: 0, date: 0 };
  for (const t of targets) c[t.kind]++;
  return c;
}

export interface AutoSignOptions {
  signature?: SavedSignature | undefined;
  initials?: SavedSignature | undefined;
  dateText: string;
  dateFontSize?: number;
  measure?: (text: string) => number;
  now?: number;
  newId?: () => string;
}

/** Objects that auto-sign adds for the chosen targets. Targets without a usable signature are skipped. */
export function planAutoSign(targets: readonly AutoTarget[], opts: AutoSignOptions): EditorObject[] {
  const out: EditorObject[] = [];
  const now = opts.now ?? Date.now();
  const newId = opts.newId ?? (() => nanoid());
  targets.forEach((t, i) => {
    const common = { id: newId(), now: now + i };
    if (t.kind === 'date') {
      const fs = opts.dateFontSize ?? Math.min(12, Math.max(8, t.fontSize || 11));
      const inUnderline = t.shape === 'underline';
      const baselineY = inUnderline ? t.baselineY : t.rect.y + t.rect.h / 2 + fs * 0.35;
      const x = t.rect.x + (inUnderline ? 4 : Math.min(4, t.rect.w * 0.05));
      const textOpts: Parameters<typeof dateObject>[3] = { ...common, fontSize: fs };
      if (opts.measure) textOpts.measure = opts.measure;
      out.push(dateObject(opts.dateText, t.pageId, { x, baselineY }, textOpts));
      return;
    }
    const sig = t.kind === 'initials' ? opts.initials : opts.signature;
    if (!sig) return;
    const box = fitToTarget(naturalSize(sig), t, t.kind);
    out.push(signatureObject(sig, t.pageId, box, common));
  });
  return out;
}

export interface EveryPageOptions {
  corner: Corner;
  margin: number;
  /** Page ids to initial; default all. */
  pageIds?: readonly string[];
  /** Width in points (default 60). */
  width?: number;
  now?: number;
  newId?: () => string;
}

/** Initials on every (selected) page at a corner. */
export function planInitialEveryPage(pages: readonly PageRef[], initials: SavedSignature, opts: EveryPageOptions): EditorObject[] {
  const now = opts.now ?? Date.now();
  const newId = opts.newId ?? (() => nanoid());
  const size = naturalSize(initials, opts.width ?? DEFAULT_WIDTH.initials);
  const wanted = opts.pageIds ? new Set(opts.pageIds) : null;
  const out: EditorObject[] = [];
  pages.forEach((p, i) => {
    if (wanted && !wanted.has(p.id)) return;
    out.push(signatureObject(initials, p.id, cornerBox(size, opts.corner, opts.margin, p), { id: newId(), now: now + i }));
  });
  return out;
}

export function formatToday(style: DateStyle, locale?: string, date = new Date()): string {
  return formatDate(date, locale ?? (typeof navigator !== 'undefined' ? navigator.language : 'en-US'), style);
}
