import { nanoid } from 'nanoid';
import { useEditorStore } from '../../model/store';
import type { MarkupKind, NoteObject, PageRef, Point } from '../../model/types';
import { cleanAuthor } from './comments';
import type { SelectedTextPage } from './hooks';
import { ImageDecodeError, imageObject, isImageFile, normalizeImage } from './images';
import { buildMarkup } from './quads';
import { annotateSettings } from './settings';
import { resolveStamp, stampObject } from './stamps';
import { useAnnotateUi } from './uiStore';

/** Store-level actions shared by the tools, the selection menu, the comments panel and drop/paste. */

const store = () => useEditorStore.getState();

const MARKUP_LABEL: Record<MarkupKind, string> = {
  highlight: 'Add highlight',
  underline: 'Add underline',
  strike: 'Add strikeout',
  squiggly: 'Add squiggly underline',
};

export function clearBrowserSelection(): void {
  try {
    window.getSelection()?.removeAllRanges();
  } catch {
    /* ignore */
  }
  useAnnotateUi.getState().setSelection(null);
}

/** Create one markup object per page of the selection (one undo step). Returns the new ids. */
export function addMarkupFromSelection(kind: MarkupKind, pages: readonly SelectedTextPage[]): string[] {
  const s = annotateSettings();
  const author = cleanAuthor(s.author);
  const objs = pages
    .filter((p) => p.quads.length > 0)
    .map((p) => buildMarkup({ id: nanoid(), pageId: p.pageId, kind, quads: p.quads, color: s.markupColors[kind], text: p.text, author }));
  if (objs.length === 0) return [];
  store().addObjects(objs, MARKUP_LABEL[kind]);
  return objs.map((o) => o.id);
}

export const NOTE_SIZE = 22;

export function noteObject(page: Pick<PageRef, 'id' | 'width' | 'height'>, point: Point, opts: { id?: string; now?: number } = {}): NoteObject {
  const s = annotateSettings();
  return {
    id: opts.id ?? nanoid(),
    pageId: page.id,
    type: 'note',
    x: Math.min(Math.max(0, point.x), Math.max(0, page.width - NOTE_SIZE)),
    y: Math.min(Math.max(0, point.y), Math.max(0, page.height - NOTE_SIZE)),
    w: NOTE_SIZE,
    h: NOTE_SIZE,
    rotation: 0,
    opacity: 1,
    createdAt: opts.now ?? Date.now(),
    text: '',
    color: s.noteColor,
    author: cleanAuthor(s.author),
    replies: [],
  };
}

/** Place a sticky note at `point` and open its editor. */
export function placeNote(page: PageRef, point: Point): string {
  const o = noteObject(page, point);
  store().addObject(o, 'Add note');
  store().select([o.id]);
  useAnnotateUi.getState().openPopup(o.id);
  return o.id;
}

/** Place the currently chosen stamp centred on `point`. Returns false when nothing is armed. */
export function placeStamp(page: PageRef, point: Point): boolean {
  const s = annotateSettings();
  const ui = useAnnotateUi.getState();
  const spec = resolveStamp(
    {
      id: s.stampId,
      images: ui.imageStamps,
      customText: s.customStampText,
      color: s.stampColor,
      subtitle: { date: s.stampDate, time: s.stampTime, user: s.stampUser },
    },
    { now: new Date(), user: cleanAuthor(s.author) },
  );
  if (!spec) return false;
  const o = stampObject(spec, page.id, point, page);
  store().addObject(o, 'Add stamp');
  store().select([o.id]);
  store().setTool('select');
  return true;
}

/** Target page for non-positional inserts: the current page, else the first. */
export function currentPage(): PageRef | undefined {
  const { doc, ui } = store();
  return doc.pages.find((p) => p.id === ui.currentPageId) ?? doc.pages[0];
}

/** Decode `file` and add it to `page` (at `point`, or the page centre). */
export async function insertImageFile(file: Blob & { name?: string }, page: PageRef | undefined = currentPage(), point?: Point): Promise<boolean> {
  if (!page) return false;
  const ui = useAnnotateUi.getState();
  try {
    const img = await normalizeImage(file);
    const obj = imageObject(img, page.id, page, point);
    store().addObject(obj, 'Insert image');
    store().select([obj.id]);
    store().setTool('select');
    return true;
  } catch (err) {
    ui.setNotice(err instanceof ImageDecodeError ? `${err.message} Try PNG or JPEG.` : 'The image could not be inserted.');
    return false;
  }
}

/** Insert several image files (drop / paste / picker) one after another. */
export async function insertImageFiles(files: readonly File[], page?: PageRef, point?: Point): Promise<void> {
  const images = files.filter((f) => isImageFile(f));
  for (let i = 0; i < images.length; i++) {
    // Offset extra images so they do not stack exactly.
    const p = point ? { x: point.x + i * 14, y: point.y + i * 14 } : undefined;
    await insertImageFile(images[i]!, page, p);
  }
}
