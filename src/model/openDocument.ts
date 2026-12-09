import { nanoid } from 'nanoid';
import { create } from 'zustand';
import {
  CorruptPdfError,
  PasswordRequiredError,
  WrongPasswordError,
  loadPdf,
  releasePdf,
} from '../core/pdfjs';
import { normalizeRotation } from '../core/geometry';
import { markClean } from '../storage/dirty';
import { recoverEditorState } from './reopen';
import { sanitizeEditorObject, sanitizeFormValues } from './sanitize';
import { useEditorStore } from './store';
import type { DocState, EditorObject, FormValue, PageRef, SourceDoc } from './types';

/** A PDF waiting on a password from the user. */
export interface PasswordRequest {
  name: string;
  bytes: Uint8Array;
  append: boolean;
  /** True when a previous attempt used a wrong password. */
  wrong: boolean;
  /** Set when unlocking a source of an autosaved session being restored (not opening a file). */
  restoreId?: string;
}

export interface OpenStatus {
  busy: boolean;
  name: string | null;
  /** 0..1, or null while indeterminate. */
  progress: number | null;
  error: string | null;
  notice: string | null;
  passwordRequest: PasswordRequest | null;
}

export const useOpenStatus = create<OpenStatus>()(() => ({
  busy: false,
  name: null,
  progress: null,
  error: null,
  notice: null,
  passwordRequest: null,
}));

const setStatus = (patch: Partial<OpenStatus>) => useOpenStatus.setState(patch);

export const messages = {
  notPdf: (name: string) => `"${name}" is not a PDF. Image files can't be opened yet.`,
  corrupt: (name: string) => `"${name}" could not be read. The file may be damaged.`,
  failed: (name: string) => `"${name}" could not be opened.`,
};

export interface BuiltSource {
  source: SourceDoc;
  pages: PageRef[];
  /** Editable objects recovered from a PDF we saved earlier (pageId already mapped). */
  objects?: EditorObject[];
  formValues?: Record<string, FormValue>;
}

/** True if the bytes start (within the first KiB) with a PDF header. */
export function hasPdfHeader(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  // "%PDF-"
  for (let i = 0; i + 4 < head.length; i++) {
    if (
      head[i] === 0x25 &&
      head[i + 1] === 0x50 &&
      head[i + 2] === 0x44 &&
      head[i + 3] === 0x46 &&
      head[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

/** Cheap name/MIME check; unknown files are sniffed by {@link hasPdfHeader}. */
export function looksLikePdf(file: { name: string; type: string }): boolean | null {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) return true;
  if (file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg|heic)$/i.test(file.name)) {
    return false;
  }
  return null; // unknown
}

/**
 * Parse bytes into a SourceDoc plus its PageRefs (view-box size and /Rotate per page).
 * Throws PasswordRequiredError / WrongPasswordError / CorruptPdfError.
 */
export async function buildSource(
  bytes: Uint8Array,
  name: string,
  password?: string,
  onProgress?: (fraction: number) => void,
): Promise<BuiltSource> {
  const id = nanoid();
  let pdf;
  try {
    pdf = await loadPdf(id, bytes, password);
  } catch (err) {
    releasePdf(id);
    throw err;
  }
  const pages: PageRef[] = [];
  try {
    for (let i = 0; i < pdf.numPages; i++) {
      const page = await pdf.getPage(i + 1);
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view;
      pages.push({
        id: nanoid(),
        source: id,
        sourceIndex: i,
        width: Math.abs(x1 - x0),
        height: Math.abs(y1 - y0),
        rotation: normalizeRotation(page.rotate ?? 0),
      });
      page.cleanup();
      onProgress?.((i + 1) / pdf.numPages);
    }
  } catch (err) {
    releasePdf(id);
    throw err;
  }
  const source: SourceDoc = { id, name, bytes, ...(password ? { password } : {}) };
  return { source, pages };
}

/** Put a freshly built source into the store: replace the document, or append to it. */
export function installSource(built: BuiltSource, append: boolean): void {
  const store = useEditorStore.getState();
  const { source, pages } = built;
  const recovered = built.objects ?? [];
  if (append && store.doc.pages.length > 0) {
    store.commit('Add file', (doc) => ({
      ...doc,
      sources: { ...doc.sources, [source.id]: source },
      pages: [...doc.pages, ...pages],
      objects: { ...doc.objects, ...Object.fromEntries(recovered.map((o) => [o.id, o])) },
      formValues: { ...built.formValues, ...doc.formValues },
    }));
    return;
  }
  const old = Object.keys(store.doc.sources);
  const doc: DocState = {
    sources: { [source.id]: source },
    pages,
    objects: Object.fromEntries(recovered.map((o) => [o.id, o])),
    formValues: { ...built.formValues },
    metadata: {},
  };
  store.loadDoc(doc);
  markClean();
  store.setCurrentPage(pages[0]?.id ?? null);
  for (const id of old) releasePdf(id);
}

async function openBytes(
  bytes: Uint8Array,
  name: string,
  append: boolean,
  password?: string,
): Promise<void> {
  setStatus({ busy: true, name, progress: null, error: null, passwordRequest: null });
  try {
    // Our own "editable" exports: strip our annotations so they can be edited again.
    const recovered = await recoverEditorState(bytes, password);
    const built = recovered
      ? await buildSource(recovered.bytes, name, undefined, (f) => setStatus({ progress: f }))
      : await buildSource(bytes, name, password, (f) => setStatus({ progress: f }));
    if (recovered) {
      // Re-validate (the state came from the file) and avoid id clashes with objects already open.
      const used = new Set(append ? Object.keys(useEditorStore.getState().doc.objects) : []);
      built.objects = recovered.objects.flatMap(({ pageIndex, object }) => {
        const page = built.pages[pageIndex];
        const clean = page ? sanitizeEditorObject(object, used) : null;
        return page && clean ? [{ ...clean, pageId: page.id }] : [];
      });
      built.formValues = sanitizeFormValues(recovered.formValues);
    }
    installSource(built, append);
    setStatus({ busy: false, name: null, progress: null, passwordRequest: null });
  } catch (err) {
    if (err instanceof PasswordRequiredError || err instanceof WrongPasswordError) {
      setStatus({
        busy: false,
        progress: null,
        passwordRequest: { name, bytes, append, wrong: err instanceof WrongPasswordError },
      });
      return;
    }
    setStatus({
      busy: false,
      name: null,
      progress: null,
      error: err instanceof CorruptPdfError ? messages.corrupt(name) : messages.failed(name),
    });
  }
}

/** Open raw PDF bytes (replace the current document unless `append`). */
export function openPdfBytes(
  bytes: Uint8Array,
  name: string,
  opts: { append?: boolean; password?: string } = {},
): Promise<void> {
  return openBytes(bytes, name, opts.append ?? false, opts.password);
}

/**
 * Open files from a picker, drop or paste. The first PDF replaces the current document
 * (unless `append`), further PDFs are appended. Non-PDF files are ignored with a notice.
 */
export async function openFiles(files: File[], opts: { append?: boolean } = {}): Promise<void> {
  setStatus({ error: null, notice: null });
  let append = opts.append ?? false;
  const ignored: string[] = [];
  for (const file of files) {
    let isPdf = looksLikePdf(file);
    let bytes: Uint8Array | null = null;
    if (isPdf === null) {
      bytes = new Uint8Array(await file.arrayBuffer());
      isPdf = hasPdfHeader(bytes);
    }
    if (!isPdf) {
      ignored.push(file.name);
      continue;
    }
    bytes ??= new Uint8Array(await file.arrayBuffer());
    await openBytes(bytes, file.name, append);
    if (useOpenStatus.getState().passwordRequest || useOpenStatus.getState().error) {
      // Stop here; remaining files are not silently queued behind a dialog.
      break;
    }
    append = true;
  }
  if (ignored.length > 0) setStatus({ notice: ignored.map(messages.notPdf).join(' ') });
}

let restoreResolver: ((password: string | null) => void) | null = null;

/**
 * Ask the user for the password of a source from a restored session (passwords are never
 * persisted). Resolves with the working password, or null when the user cancels.
 */
export function requestRestorePassword(id: string, name: string, bytes: Uint8Array): Promise<string | null> {
  return new Promise((resolve) => {
    restoreResolver = resolve;
    setStatus({ passwordRequest: { name, bytes, append: false, wrong: false, restoreId: id } });
  });
}

/** Retry a password-protected PDF with the user's password. */
export async function submitPassword(password: string): Promise<void> {
  const req = useOpenStatus.getState().passwordRequest;
  if (!req) return;
  if (req.restoreId) {
    try {
      await loadPdf(req.restoreId, req.bytes, password);
      setStatus({ passwordRequest: null });
      restoreResolver?.(password);
      restoreResolver = null;
    } catch (err) {
      if (err instanceof PasswordRequiredError || err instanceof WrongPasswordError) {
        setStatus({ passwordRequest: { ...req, wrong: true } });
      } else {
        setStatus({ passwordRequest: null });
        restoreResolver?.(null);
        restoreResolver = null;
      }
    }
    return;
  }
  await openBytes(req.bytes, req.name, req.append, password);
}

export function cancelPassword(): void {
  setStatus({ passwordRequest: null });
  restoreResolver?.(null);
  restoreResolver = null;
}

export function dismissMessages(): void {
  setStatus({ error: null, notice: null });
}
