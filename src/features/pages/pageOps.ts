/**
 * Pure page operations on a DocState. Objects belong to pages by `pageId`, so they follow their
 * page; removing a page removes its objects. Callers wrap these in one `commit` (one undo step).
 */
import { nanoid } from 'nanoid';
import { normalizeRotation } from '../../core/geometry';
import type { DocState, EditorObject, ImageObject, LinkObject, PageRef, PageRotation, SourceDoc } from '../../model/types';

export const PAGE_SIZES = {
  letter: { label: 'Letter (8.5 x 11 in)', width: 612, height: 792 },
  a4: { label: 'A4 (210 x 297 mm)', width: 595.28, height: 841.89 },
  a3: { label: 'A3 (297 x 420 mm)', width: 841.89, height: 1190.55 },
  legal: { label: 'Legal (8.5 x 14 in)', width: 612, height: 1008 },
} as const;
export type PageSizeKey = keyof typeof PAGE_SIZES;

/** Move the items with `ids` so that they start at gap `toIndex` (0..n, in the ORIGINAL array). */
export function moveIds<T extends { id: string }>(items: T[], ids: Iterable<string>, toIndex: number): T[] {
  const set = new Set(ids);
  const moving = items.filter((p) => set.has(p.id));
  if (moving.length === 0) return items;
  const gap = Math.min(Math.max(0, toIndex), items.length);
  const before = items.slice(0, gap).filter((p) => set.has(p.id)).length;
  const rest = items.filter((p) => !set.has(p.id));
  const at = Math.min(Math.max(0, gap - before), rest.length);
  const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  return next.every((p, i) => p === items[i]) ? items : next;
}

/**
 * Keep internal links valid after pages move or disappear: links store a 0-based target index in
 * the current order. Links whose target page was removed (and that have no URL) are dropped.
 */
export function remapLinks(
  objects: Record<string, EditorObject>,
  oldPages: PageRef[],
  newPages: PageRef[],
): Record<string, EditorObject> {
  let out = objects;
  for (const o of Object.values(objects)) {
    if (o.type !== 'link' || o.page === undefined) continue;
    const target = oldPages[o.page];
    const to = target ? newPages.findIndex((p) => p.id === target.id) : -1;
    if (to === o.page) continue;
    if (out === objects) out = { ...objects };
    if (to >= 0) out[o.id] = { ...o, page: to } as LinkObject;
    else if (o.url) {
      const rest: Partial<LinkObject> = { ...o };
      delete rest.page;
      out[o.id] = rest as LinkObject;
    } else delete out[o.id];
  }
  return out;
}

const withPages = (doc: DocState, pages: PageRef[]): DocState => ({
  ...doc,
  pages,
  objects: remapLinks(doc.objects, doc.pages, pages),
});

export function movePages(doc: DocState, ids: string[], toIndex: number): DocState {
  const pages = moveIds(doc.pages, ids, toIndex);
  return pages === doc.pages ? doc : withPages(doc, pages);
}

export function rotatePages(doc: DocState, ids: string[], delta: 90 | -90 | 180): DocState {
  const set = new Set(ids);
  if (!doc.pages.some((p) => set.has(p.id))) return doc;
  return {
    ...doc,
    pages: doc.pages.map((p) =>
      set.has(p.id) ? { ...p, rotation: normalizeRotation(p.rotation + delta) as PageRotation } : p,
    ),
  };
}

/** Delete pages and their objects. The last remaining page can never be deleted. */
export function deletePages(doc: DocState, ids: string[]): DocState {
  const set = new Set(ids);
  const pages = doc.pages.filter((p) => !set.has(p.id));
  if (pages.length === doc.pages.length || pages.length === 0) return doc;
  const objects = Object.fromEntries(Object.entries(doc.objects).filter(([, o]) => !set.has(o.pageId)));
  return { ...doc, pages, objects: remapLinks(objects, doc.pages, pages) };
}

/** Copy each selected page (and its objects) directly after the original. */
export function duplicatePages(doc: DocState, ids: string[]): { doc: DocState; newIds: string[] } {
  const set = new Set(ids);
  const newIds: string[] = [];
  const objects = { ...doc.objects };
  const pages: PageRef[] = [];
  for (const p of doc.pages) {
    pages.push(p);
    if (!set.has(p.id)) continue;
    const copy: PageRef = { ...p, id: nanoid() };
    newIds.push(copy.id);
    pages.push(copy);
    for (const o of Object.values(doc.objects)) {
      if (o.pageId !== p.id) continue;
      const dup = { ...o, id: nanoid(), pageId: copy.id } as EditorObject;
      objects[dup.id] = dup;
    }
  }
  if (newIds.length === 0) return { doc, newIds };
  return { doc: withPages({ ...doc, objects }, pages), newIds };
}

/** Insert prepared pages (plus their sources/objects) at `index` (0..n). */
export function insertPages(
  doc: DocState,
  pages: PageRef[],
  index: number,
  extra: { sources?: SourceDoc[]; objects?: EditorObject[] } = {},
): DocState {
  const at = Math.min(Math.max(0, index), doc.pages.length);
  const sources = { ...doc.sources };
  for (const s of extra.sources ?? []) sources[s.id] = s;
  const objects = { ...doc.objects };
  for (const o of extra.objects ?? []) objects[o.id] = o;
  const next = [...doc.pages.slice(0, at), ...pages, ...doc.pages.slice(at)];
  return withPages({ ...doc, sources, objects }, next);
}

/** Blank page size: same as a neighbour (when given) or a preset. */
export function blankSize(
  doc: DocState,
  choice: PageSizeKey | 'neighbour',
  neighbourIndex: number,
): { width: number; height: number } {
  if (choice !== 'neighbour') return { width: PAGE_SIZES[choice].width, height: PAGE_SIZES[choice].height };
  const n = doc.pages[Math.min(Math.max(0, neighbourIndex), doc.pages.length - 1)];
  if (!n) return { width: PAGE_SIZES.letter.width, height: PAGE_SIZES.letter.height };
  const size = n.crop ? { width: n.crop.w, height: n.crop.h } : { width: n.width, height: n.height };
  return size;
}

export function blankPage(width: number, height: number): PageRef {
  return { id: nanoid(), source: null, sourceIndex: 0, width, height, rotation: 0 };
}

export interface PageImage {
  dataUrl: string;
  mime: string;
  naturalW: number;
  naturalH: number;
}

export type ImageFit = 'image' | 'letter' | 'a4';

/** Largest page edge (points) when a page is sized to its image. */
const MAX_IMAGE_PAGE = 1440;

/** A blank page plus an ImageObject covering it (image centred, aspect preserved). */
export function imagePage(img: PageImage, fit: ImageFit): { page: PageRef; object: ImageObject } {
  let pw: number;
  let ph: number;
  if (fit === 'image') {
    // Pixels at 96 dpi -> points, capped to a sane page size.
    const k = Math.min(0.75, MAX_IMAGE_PAGE / Math.max(img.naturalW, img.naturalH));
    pw = Math.max(1, img.naturalW * k);
    ph = Math.max(1, img.naturalH * k);
  } else {
    const s = PAGE_SIZES[fit];
    const landscape = img.naturalW > img.naturalH;
    pw = landscape ? s.height : s.width;
    ph = landscape ? s.width : s.height;
  }
  const scale = Math.min(pw / img.naturalW, ph / img.naturalH);
  const w = img.naturalW * scale;
  const h = img.naturalH * scale;
  const page = blankPage(pw, ph);
  const object: ImageObject = {
    id: nanoid(),
    pageId: page.id,
    type: 'image',
    x: (pw - w) / 2,
    y: (ph - h) / 2,
    w,
    h,
    rotation: 0,
    opacity: 1,
    createdAt: Date.now(),
    dataUrl: img.dataUrl,
    mime: img.mime,
    naturalW: img.naturalW,
    naturalH: img.naturalH,
  };
  return { page, object };
}

/** A document holding only the pages `ids` (document order) with their objects. */
export function extractDoc(doc: DocState, ids: string[]): DocState {
  const set = new Set(ids);
  const pages = doc.pages.filter((p) => set.has(p.id));
  const objects = Object.fromEntries(Object.entries(doc.objects).filter(([, o]) => set.has(o.pageId)));
  return { ...doc, pages, objects: remapLinks(objects, doc.pages, pages) };
}

/** Set (or clear with null) the crop of several pages. */
export function setCrop(doc: DocState, ids: string[], crop: PageRef['crop'] | null): DocState {
  const set = new Set(ids);
  let changed = false;
  const pages = doc.pages.map((p) => {
    if (!set.has(p.id)) return p;
    changed = true;
    const rest: PageRef = { ...p };
    delete rest.crop;
    return crop ? { ...rest, crop: { ...crop } } : rest;
  });
  return changed ? { ...doc, pages } : doc;
}

/** Set (or clear with null) the export-time resize target of several pages. */
export function setResize(doc: DocState, ids: string[], size: { width: number; height: number } | null): DocState {
  const set = new Set(ids);
  let changed = false;
  const pages = doc.pages.map((p) => {
    if (!set.has(p.id)) return p;
    changed = true;
    const rest: PageRef = { ...p };
    delete rest.resize;
    return size ? { ...rest, resize: { ...size } } : rest;
  });
  return changed ? { ...doc, pages } : doc;
}
