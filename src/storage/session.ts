import { del, get, set } from 'idb-keyval';
import { create } from 'zustand';
import { PasswordRequiredError, WrongPasswordError, loadPdf, releasePdf } from '../core/pdfjs';
import { requestRestorePassword } from '../model/openDocument';
import { useEditorStore } from '../model/store';
import { sanitizeFormValues, sanitizeObjectMap } from '../model/sanitize';
import { emptyDoc } from '../model/types';
import type { DocMetadata, DocState, EditorObject, FormValue, PageRef, SourceDoc } from '../model/types';
import { debounce } from './debounce';
import { isDirty, markDirty, onDirtyChange } from './dirty';
import { isQuotaError } from './kv';

export const SESSION_KEY = 'session:current';
export const SESSION_META_KEY = 'session:meta';
export const AUTOSAVE_DELAY_MS = 1500;

export interface SessionSnapshot {
  version: 1;
  sources: Record<string, SourceDoc>;
  pages: PageRef[];
  objects: Record<string, EditorObject>;
  formValues: Record<string, FormValue>;
  metadata: DocMetadata;
  savedAt: number;
  name: string;
}

export interface SessionMeta {
  name: string;
  savedAt: number;
}

/** Autosave problems the UI may want to show (shown at most once per page load). */
export const useSessionStatus = create<{ quotaExceeded: boolean }>()(() => ({ quotaExceeded: false }));

let warned = false;
export function reportSaveError(err: unknown): void {
  if (isQuotaError(err)) {
    if (!warned) {
      warned = true;
      console.warn('Autosave skipped: browser storage is full.');
      useSessionStatus.setState({ quotaExceeded: true });
    }
    return;
  }
  console.warn('Autosave failed', err);
}
export function resetSaveWarning(): void {
  warned = false;
  useSessionStatus.setState({ quotaExceeded: false });
}

export function sessionName(doc: DocState): string {
  const first = doc.pages.find((p) => p.source && doc.sources[p.source]);
  return (first?.source && doc.sources[first.source]?.name) || 'Untitled.pdf';
}

/** Sources without their passwords: secrets must never reach IndexedDB. */
function stripPasswords(sources: Record<string, SourceDoc>): Record<string, SourceDoc> {
  const out: Record<string, SourceDoc> = {};
  for (const [id, src] of Object.entries(sources)) {
    const { password: _password, ...rest } = src;
    void _password;
    out[id] = rest;
  }
  return out;
}

export function makeSnapshot(doc: DocState, now = Date.now()): SessionSnapshot {
  return {
    version: 1,
    sources: stripPasswords(doc.sources),
    pages: doc.pages,
    objects: doc.objects,
    formValues: doc.formValues,
    metadata: doc.metadata,
    savedAt: now,
    name: sessionName(doc),
  };
}

export function snapshotToDoc(s: SessionSnapshot): DocState {
  return {
    ...emptyDoc(),
    sources: s.sources,
    pages: s.pages,
    // IndexedDB content is not trusted either (another script, an old build, a damaged store).
    objects: sanitizeObjectMap(s.objects),
    formValues: sanitizeFormValues(s.formValues),
    metadata: s.metadata,
  };
}

/** Write the session. Returns false (and warns once) when storage is full or unavailable. */
export async function saveSession(doc: DocState): Promise<boolean> {
  if (doc.pages.length === 0) return false;
  const snap = makeSnapshot(doc);
  try {
    await set(SESSION_KEY, snap);
    await set(SESSION_META_KEY, { name: snap.name, savedAt: snap.savedAt } satisfies SessionMeta);
    return true;
  } catch (err) {
    reportSaveError(err);
    return false;
  }
}

export async function clearSession(): Promise<void> {
  try {
    await del(SESSION_KEY);
    await del(SESSION_META_KEY);
  } catch {
    // ignore
  }
}

/** Cheap check (no PDF bytes read) for the landing banner. */
export async function peekSession(): Promise<SessionMeta | null> {
  try {
    const m = await get<SessionMeta>(SESSION_META_KEY);
    return m && typeof m.savedAt === 'number' ? m : null;
  } catch {
    return null;
  }
}

/** Load the stored session into the editor. It stays "unsaved". Returns false if none. */
export async function restoreSession(): Promise<boolean> {
  let snap: SessionSnapshot | undefined;
  try {
    snap = await get<SessionSnapshot>(SESSION_KEY);
  } catch {
    return false;
  }
  if (!snap || snap.version !== 1 || snap.pages.length === 0) return false;
  // Encrypted sources were saved without their password: prompt for it (PasswordDialog) first.
  const sources: Record<string, SourceDoc> = {};
  for (const [id, src] of Object.entries(snap.sources)) {
    const { password: _stored, ...clean } = src; // also drops passwords from older snapshots
    void _stored;
    sources[id] = clean;
  }
  for (const [id, src] of Object.entries(sources)) {
    try {
      await loadPdf(id, src.bytes);
    } catch (err) {
      if (err instanceof PasswordRequiredError || err instanceof WrongPasswordError) {
        const pw = await requestRestorePassword(id, src.name, src.bytes);
        if (pw === null) {
          for (const sid of Object.keys(sources)) releasePdf(sid);
          return false;
        }
        sources[id] = { ...src, password: pw };
      }
      // Other failures (damaged file): let the viewer report them per page.
    }
  }
  const store = useEditorStore.getState();
  store.loadDoc(snapshotToDoc({ ...snap, sources }));
  store.setCurrentPage(snap.pages[0]?.id ?? null);
  markDirty();
  return true;
}

/**
 * Start autosaving: 1.5 s after the last change to a dirty document. When the document becomes
 * clean (saved to disk, or undone back to the saved state) the stored session is removed.
 * Also flushes when the tab is hidden and warns before closing with unsaved changes.
 * Returns a cleanup function.
 */
export function startAutosave(delay = AUTOSAVE_DELAY_MS): () => void {
  const run = () => {
    if (!isDirty()) return;
    void saveSession(useEditorStore.getState().doc);
  };
  const debounced = debounce(run, delay);
  const unsubStore = useEditorStore.subscribe((s, prev) => {
    if (s.doc !== prev.doc && s.doc.pages.length > 0) debounced();
  });
  const unsubDirty = onDirtyChange((dirty) => {
    if (!dirty) {
      debounced.cancel();
      void clearSession();
    }
  });
  const onHide = () => {
    if (document.visibilityState === 'hidden') debounced.flush();
  };
  const onUnload = (e: BeforeUnloadEvent) => {
    debounced.flush();
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', debounced.flush);
  window.addEventListener('beforeunload', onUnload);
  return () => {
    debounced.cancel();
    unsubStore();
    unsubDirty();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', debounced.flush);
    window.removeEventListener('beforeunload', onUnload);
  };
}
