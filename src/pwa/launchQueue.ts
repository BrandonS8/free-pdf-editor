/** File Handling API: open PDFs the OS hands to the installed app. */

interface FileHandleLike {
  getFile(): Promise<File>;
}

export interface LaunchParamsLike {
  files?: readonly FileHandleLike[];
}

interface LaunchQueueLike {
  setConsumer(cb: (params: LaunchParamsLike) => void | Promise<void>): void;
}

const isPdf = (f: File): boolean => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Resolve launch params to PDF files and pass them on (no-op when none). */
export async function handleLaunchParams(
  params: LaunchParamsLike,
  open: (files: File[]) => void | Promise<void>,
): Promise<void> {
  const handles = params.files ?? [];
  if (handles.length === 0) return;
  const files = (await Promise.all(handles.map((h) => h.getFile().catch(() => null)))).filter(
    (f): f is File => f !== null && isPdf(f),
  );
  if (files.length > 0) await open(files);
}

/** Register the consumer when the browser supports `launchQueue`. Returns whether it did. */
export function installLaunchQueue(
  win: { launchQueue?: LaunchQueueLike },
  open: (files: File[]) => void | Promise<void>,
): boolean {
  const q = win.launchQueue;
  if (!q || typeof q.setConsumer !== 'function') return false;
  q.setConsumer((params) => handleLaunchParams(params, open));
  return true;
}
