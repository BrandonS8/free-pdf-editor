/**
 * Getting bytes to the user. In order of preference:
 *  1. File System Access API `showSaveFilePicker` (Chromium desktop); the handle is remembered so
 *     a later plain Save overwrites the same file.
 *  2. Web Share with files (mobile), offered as an explicit "Share" action only.
 *  3. `<a download>` with a Blob URL (everything else, including iOS Safari).
 */

export type DeliverResult = 'saved' | 'downloaded' | 'shared' | 'cancelled';

interface FileHandleLike {
  name: string;
  createWritable: () => Promise<{ write: (data: Blob | BufferSource) => Promise<void>; close: () => Promise<void> }>;
}
interface PickerWindow {
  showSaveFilePicker?: (opts: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileHandleLike>;
}

const isAbort = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'AbortError';

/** Copy into a fresh ArrayBuffer-backed array (Blob/File parts must not be SharedArrayBuffer-backed). */
const part = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

export const PDF_MIME = 'application/pdf';

export function canUseFilePicker(): boolean {
  return typeof (globalThis as PickerWindow).showSaveFilePicker === 'function';
}

/** The handle from the last picker save, keyed to the document it belongs to. */
let remembered: { docKey: string; handle: FileHandleLike } | null = null;

export function hasRememberedHandle(docKey: string): boolean {
  return remembered?.docKey === docKey;
}
export function rememberedFileName(docKey: string): string | null {
  return remembered?.docKey === docKey ? remembered.handle.name : null;
}
export function forgetHandle(): void {
  remembered = null;
}

export interface DeliverOptions {
  /** Identifies the open document so a remembered handle is only reused for it. */
  docKey?: string;
  /** Always show the picker ("Save as"). */
  saveAs?: boolean;
  mime?: string;
}

const extOf = (name: string): string => /\.[a-z0-9]+$/i.exec(name)?.[0].toLowerCase() ?? '';

/** Save with the best available method (never Web Share; that is explicit). */
export async function deliverFile(
  bytes: Uint8Array,
  filename: string,
  opts: DeliverOptions = {},
): Promise<DeliverResult> {
  const mime = opts.mime ?? PDF_MIME;
  const docKey = opts.docKey ?? '';
  const picker = (globalThis as PickerWindow).showSaveFilePicker;

  if (picker) {
    try {
      let handle = !opts.saveAs && remembered?.docKey === docKey ? remembered.handle : null;
      if (!handle) {
        const ext = extOf(filename) || '.pdf';
        handle = await picker.call(globalThis, {
          suggestedName: filename,
          types: [{ description: ext === '.zip' ? 'ZIP archive' : 'PDF document', accept: { [mime]: [ext] } }],
        });
      }
      try {
        const w = await handle.createWritable();
        await w.write(new Blob([part(bytes)], { type: mime }));
        await w.close();
      } catch (e) {
        // A stale handle (file moved or permission revoked): ask again once.
        if (remembered?.handle !== handle) throw e;
        remembered = null;
        return deliverFile(bytes, filename, { ...opts, saveAs: true });
      }
      if (mime === PDF_MIME) remembered = { docKey, handle };
      return 'saved';
    } catch (e) {
      if (isAbort(e)) return 'cancelled';
      // Picker unavailable in this context (iframe, insecure): fall through to download.
    }
  }
  downloadBlob(bytes, filename, mime);
  return 'downloaded';
}

/** `<a download>` fallback. The URL is revoked after a delay so slow downloads/previews finish. */
export function downloadBlob(bytes: Uint8Array, filename: string, mime: string = PDF_MIME): void {
  const url = URL.createObjectURL(new Blob([part(bytes)], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60_000);
}

function makeFile(bytes: Uint8Array, filename: string, mime: string): File {
  return new File([part(bytes)], filename, { type: mime });
}

export function canShareFile(filename = 'document.pdf', mime: string = PDF_MIME): boolean {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
    if (typeof navigator.canShare !== 'function') return false;
    return navigator.canShare({ files: [makeFile(new Uint8Array(1), filename, mime)] });
  } catch {
    return false;
  }
}

/** Share through the OS share sheet. Must be called from a user gesture. */
export async function shareFile(
  bytes: Uint8Array,
  filename: string,
  mime: string = PDF_MIME,
): Promise<DeliverResult> {
  const file = makeFile(bytes, filename, mime);
  try {
    await navigator.share({ files: [file], title: filename });
    return 'shared';
  } catch (e) {
    if (isAbort(e)) return 'cancelled';
    throw e;
  }
}

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/** Print: hidden iframe + print(); iOS Safari cannot print iframes, so open a tab instead. */
export function printPdf(bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([part(bytes)], { type: PDF_MIME }));
  const revokeLater = () => setTimeout(() => URL.revokeObjectURL(url), 120_000);
  const openTab = () => {
    window.open(url, '_blank', 'noopener');
    revokeLater();
  };
  if (isIOS()) {
    openTab();
    return;
  }
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      openTab();
    }
    setTimeout(() => frame.remove(), 120_000);
    revokeLater();
  };
  frame.src = url;
  document.body.appendChild(frame);
}
