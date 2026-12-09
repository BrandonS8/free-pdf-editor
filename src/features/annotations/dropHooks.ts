/**
 * Lets features claim dropped / pasted files before the global "open a PDF" handler sees them
 * (`useGlobalFileInput` calls `claimFiles`). A handler returns true when it consumed the files.
 */
export type FileClaimHandler = (files: File[], ev: Event) => boolean;

const handlers = new Set<FileClaimHandler>();

export function registerFileClaim(fn: FileClaimHandler): () => void {
  handlers.add(fn);
  return () => {
    handlers.delete(fn);
  };
}

/** True when some registered handler consumed the files. */
export function claimFiles(files: File[], ev: Event): boolean {
  for (const h of handlers) if (h(files, ev)) return true;
  return false;
}
