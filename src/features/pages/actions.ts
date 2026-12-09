/** Store-bound page actions. Every action is exactly one undo step. */
import { createCanvasImageProcessor } from '../../core/content';
import { exportPdf } from '../../core/export';
import { fontResolver } from '../../core/fonts/service';
import { PasswordRequiredError, WrongPasswordError, releasePdf } from '../../core/pdfjs';
import { buildSource, hasPdfHeader } from '../../model/openDocument';
import { useEditorStore } from '../../model/store';
import type { DocState, EditorObject, PageRef, SourceDoc } from '../../model/types';
import { markClean } from '../../storage/dirty';
import { downloadBlob } from '../save/deliver';
import { baseName } from '../save/filename';
import { isImageFile, readImageFile } from './images';
import {
  blankPage,
  blankSize,
  deletePages,
  duplicatePages,
  extractDoc,
  imagePage,
  insertPages,
  movePages,
  rotatePages,
} from './pageOps';
import type { ImageFit, PageSizeKey } from './pageOps';
import { usePagesUi } from './pagesUi';

const store = () => useEditorStore.getState();

/** Pages an action applies to: the selection when `pageId` is in it, else just `pageId`; document order. */
export function targetIds(pageId?: string | null): string[] {
  const { pages } = store().doc;
  const sel = usePagesUi.getState().selection.selected;
  if (pageId && !sel.includes(pageId)) return pageId ? [pageId] : [];
  const set = new Set(sel);
  return pages.filter((p) => set.has(p.id)).map((p) => p.id);
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function rotateSelected(ids: string[], delta: 90 | -90 | 180): void {
  if (ids.length === 0) return;
  store().commit(delta === -90 ? `Rotate ${plural(ids.length, 'page')} left` : `Rotate ${plural(ids.length, 'page')} right`, (d) =>
    rotatePages(d, ids, delta),
  );
}

export function deleteSelected(ids: string[]): boolean {
  if (ids.length === 0) return false;
  return store().commit(`Delete ${plural(ids.length, 'page')}`, (d) => deletePages(d, ids));
}

export function duplicateSelected(ids: string[]): string[] {
  if (ids.length === 0) return [];
  let created: string[] = [];
  store().commit(`Duplicate ${plural(ids.length, 'page')}`, (d) => {
    const r = duplicatePages(d, ids);
    created = r.newIds;
    return r.doc;
  });
  return created;
}

export function movePageIds(ids: string[], toIndex: number): void {
  if (ids.length === 0) return;
  store().commit(`Move ${plural(ids.length, 'page')}`, (d) => movePages(d, ids, toIndex));
}

/** Insert a blank page at gap `index` (0..n). `choice` 'neighbour' copies the page before/after. */
export function insertBlankPage(index: number, choice: PageSizeKey | 'neighbour'): string {
  const doc = store().doc;
  // Neighbour = the page before the gap (or the first page when inserting at the very start).
  const size = blankSize(doc, choice, Math.max(0, index - 1));
  const page = blankPage(size.width, size.height);
  store().commit('Insert blank page', (d) => insertPages(d, [page], index));
  return page.id;
}

export interface Chunk {
  sources: SourceDoc[];
  pages: PageRef[];
  objects: EditorObject[];
  name: string;
}

/** Build the pages of a PDF or image file for insertion. Prompts for a password when needed. */
export async function chunkFromFile(file: File, fit: ImageFit): Promise<Chunk> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name) || hasPdfHeader(head);
  if (!pdf) {
    if (!isImageFile(file)) throw new Error(`"${file.name}" is not a PDF or an image.`);
    const img = await readImageFile(file);
    const { page, object } = imagePage(img, fit);
    return { sources: [], pages: [page], objects: [object], name: file.name };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let password: string | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      const built = await buildSource(bytes, file.name, password);
      return { sources: [built.source], pages: built.pages, objects: [], name: file.name };
    } catch (e) {
      const needs = e instanceof PasswordRequiredError || e instanceof WrongPasswordError;
      if (!needs) throw e;
      if (attempt >= 3) throw Object.assign(new Error(`"${file.name}" needs a password that was not accepted.`), { cause: e });
      const answer = window.prompt(`"${file.name}" is password protected. Password:`);
      if (answer === null) throw Object.assign(new Error(`"${file.name}" was skipped (password required).`), { cause: e });
      password = answer;
    }
  }
}

export function insertChunks(chunks: Chunk[], index: number, label = 'Insert pages'): void {
  const pages = chunks.flatMap((c) => c.pages);
  if (pages.length === 0) return;
  store().commit(label, (d) =>
    insertPages(d, pages, index, { sources: chunks.flatMap((c) => c.sources), objects: chunks.flatMap((c) => c.objects) }),
  );
}

/** Insert pages from PDFs/images at gap `index`; returns the number of pages added. */
export async function insertFiles(files: File[], index: number, fit: ImageFit): Promise<number> {
  const chunks: Chunk[] = [];
  for (const f of files) chunks.push(await chunkFromFile(f, fit));
  insertChunks(chunks, index, files.every(isImageFile) ? 'Insert images as pages' : 'Insert pages');
  return chunks.reduce((n, c) => n + c.pages.length, 0);
}

/** Replace the current document with the combination of `chunks` (new document). */
export function loadChunksAsDocument(chunks: Chunk[]): void {
  const s = store();
  const old = Object.keys(s.doc.sources);
  const pages = chunks.flatMap((c) => c.pages);
  const doc: DocState = {
    sources: Object.fromEntries(chunks.flatMap((c) => c.sources).map((src) => [src.id, src])),
    pages,
    objects: Object.fromEntries(chunks.flatMap((c) => c.objects).map((o) => [o.id, o])),
    formValues: {},
    metadata: {},
  };
  s.loadDoc(doc);
  markClean();
  s.setCurrentPage(pages[0]?.id ?? null);
  for (const id of old) releasePdf(id);
}

/** Export `doc` as a plain PDF (no embedded editor state) for extract/split outputs. */
export async function exportPart(doc: DocState, fileName?: string): Promise<Uint8Array> {
  const res = await exportPdf(doc, {
    flatten: false,
    embedState: false,
    fontResolver,
    imageProcessor: Object.values(doc.objects).some((o) => o.type === 'redact') ? createCanvasImageProcessor() : undefined,
    fileName,
  });
  return res.bytes;
}

export const docBase = (doc: DocState): string => {
  const p = doc.pages.find((x) => x.source && doc.sources[x.source]);
  return baseName((p?.source && doc.sources[p.source]?.name) || 'document');
};

/**
 * Export only the given pages as a new PDF and download it. (Uses a plain download rather than
 * `deliverFile` so the document's remembered Save handle is not replaced.)
 */
export async function extractPages(ids: string[]): Promise<string | null> {
  const doc = store().doc;
  const part = extractDoc(doc, ids);
  if (part.pages.length === 0) return null;
  const bytes = await exportPart(part, docBase(doc));
  const name = `${docBase(doc)}-extract.pdf`;
  downloadBlob(bytes, name, 'application/pdf');
  return name;
}
