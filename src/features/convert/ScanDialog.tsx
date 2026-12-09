import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { openPdfBytes } from '../../model/openDocument';
import { buildImagesPdf, prepareCanvas, type PreparedImage } from './imagesToPdf';
import { applyScanFilter, SCAN_FILTERS, type ScanFilter } from './scanFilters';
import { defaultQuad, warpPerspective, type Point, type Quad } from './perspective';

/** Corners are kept normalised to 0..1 so the same quad works at preview and full resolution. */
type NQuad = Quad;

interface ScanPage {
  id: number;
  prepared: PreparedImage;
  url: string;
}

const HANDLE_R = 0.035;
const PREVIEW_MAX = 900;

function canvasFromBitmap(bitmap: ImageBitmap): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  c.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return c;
}

function downscale(src: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  if (s === 1) return src;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * s));
  c.height = Math.max(1, Math.round(src.height * s));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

const toPixels = (q: NQuad, w: number, h: number): Quad =>
  q.map((p) => ({ x: p.x * w, y: p.y * h })) as Quad;

/**
 * Scan documents with the camera or photos: adjust four corners, then rectify (perspective warp)
 * and apply a filter. Pages are collected and saved together as one PDF.
 */
export function ScanDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <ScanBody onClose={onClose} />;
}

function ScanBody({ onClose }: { onClose: () => void }) {
  const [queue, setQueue] = useState<HTMLCanvasElement[]>([]);
  const [quad, setQuad] = useState<NQuad>(() => defaultQuad(1, 1));
  const [filter, setFilter] = useState<ScanFilter>('enhance');
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraSupported] = useState(() => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia);
  const nextId = useRef(1);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef<number | null>(null);

  const source = queue[0] ?? null;

  // Latest pages for the unmount cleanup below.
  const pagesRef = useRef<ScanPage[]>([]);
  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  // Stop the camera on unmount and revoke page URLs.
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      pagesRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
     
  }, []);

  const small = useMemo(() => (source ? downscale(source, PREVIEW_MAX) : null), [source]);
  const displayUrl = useMemo(() => (small ? small.toDataURL('image/jpeg', 0.85) : null), [small]);

  // Live preview of the rectified, filtered result (preview resolution).
  useEffect(() => {
    if (!small || !previewRef.current) return;
    const warped = warpPerspective(
      small.getContext('2d')!.getImageData(0, 0, small.width, small.height),
      toPixels(quad, small.width, small.height),
    );
    const out = applyScanFilter(warped, filter);
    const canvas = previewRef.current;
    canvas.width = out.width;
    canvas.height = out.height;
    canvas.getContext('2d')!.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0);
  }, [small, quad, filter]);

  const addFiles = async (files: FileList) => {
    setError(null);
    const canvases: HTMLCanvasElement[] = [];
    try {
      for (const f of Array.from(files)) {
        canvases.push(canvasFromBitmap(await createImageBitmap(f)));
      }
    } catch {
      setError("This browser can't read one of those images.");
    }
    if (canvases.length) {
      setQuad(defaultQuad(1, 1));
      setQueue((q) => [...q, ...canvases]);
    }
  };

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
    } catch {
      setError('The camera is not available. Use "Choose photo" instead.');
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
  };

  const captureFrame = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    setQuad(defaultQuad(1, 1));
    setQueue((q) => [...q, c]);
    stopCamera();
  };

  /** Advance the queue after a page is added or a capture is skipped. */
  const next = () => {
    setQuad(defaultQuad(1, 1));
    setQueue((q) => q.slice(1));
  };

  const addPage = async () => {
    if (!source) return;
    setBusy(true);
    setError(null);
    try {
      const pixels = toPixels(quad, source.width, source.height);
      const warped = warpPerspective(source.getContext('2d')!.getImageData(0, 0, source.width, source.height), pixels);
      const out = applyScanFilter(warped, filter);
      const c = document.createElement('canvas');
      c.width = out.width;
      c.height = out.height;
      c.getContext('2d')!.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0);
      const prepared = await prepareCanvas(c, filter === 'bw');
      const blob = new Blob([prepared.bytes.slice()], { type: prepared.kind === 'png' ? 'image/png' : 'image/jpeg' });
      setPages((p) => [...p, { id: nextId.current++, prepared, url: URL.createObjectURL(blob) }]);
      next();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const removePage = (id: number) => {
    setPages((p) => {
      const gone = p.find((x) => x.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return p.filter((x) => x.id !== id);
    });
  };

  const createPdf = async () => {
    setBusy(true);
    setError(null);
    try {
      const bytes = await buildImagesPdf(
        pages.map((p) => p.prepared),
        { size: 'fit', marginPt: 0 },
      );
      await openPdfBytes(bytes, 'Scan.pdf');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // Dragging corners (pointer events work for mouse, touch and pen).
  const normFromEvent = (e: { clientX: number; clientY: number }): Point | null => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const onMove = (e: ReactPointerEvent) => {
    if (dragging.current === null) return;
    const p = normFromEvent(e);
    if (!p) return;
    setQuad((q) => q.map((c, i) => (i === dragging.current ? p : c)) as NQuad);
  };

  const endDrag = () => {
    dragging.current = null;
  };

  const aspect = source ? `${source.width} / ${source.height}` : '1 / 1';
  const polygon = quad.map((p) => `${p.x},${p.y}`).join(' ');
  const labels = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="scan-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-full w-full max-w-lg flex-col rounded-lg bg-white p-5 shadow-xl dark:bg-neutral-800">
        <h2 id="scan-title" className="mb-3 text-lg font-semibold">Scan documents</h2>

        {!source && (
          <div className="space-y-3">
            {cameraSupported && !cameraOn && (
              <button type="button" className="w-full rounded bg-blue-600 px-3 py-2 text-sm text-white" onClick={startCamera}>
                Open camera
              </button>
            )}
            {cameraOn && (
              <div className="space-y-2">
                <video ref={videoRef} playsInline muted className="w-full rounded bg-black" />
                <div className="flex gap-2">
                  <button type="button" className="flex-1 rounded bg-blue-600 px-3 py-2 text-sm text-white" onClick={captureFrame}>
                    Capture
                  </button>
                  <button type="button" className="rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-600" onClick={stopCamera}>
                    Stop camera
                  </button>
                </div>
              </div>
            )}
            <label className="inline-flex w-full cursor-pointer justify-center rounded border border-dashed border-neutral-400 px-3 py-2 text-sm">
              Choose photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files?.length) void addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        )}

        {source && displayUrl && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Drag the corners onto the page edges. Page {pages.length + 1}
              {queue.length > 1 ? ` (${queue.length - 1} more waiting)` : ''}.
            </p>
            <div
              ref={boxRef}
              className="relative w-full touch-none select-none overflow-hidden rounded bg-neutral-200"
              style={{ aspectRatio: aspect }}
              onPointerMove={onMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <img src={displayUrl} alt="" className="absolute inset-0 h-full w-full" draggable={false} />
              <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                <polygon points={polygon} fill="rgba(37,99,235,0.15)" stroke="#2563eb" strokeWidth={0.004} />
                {quad.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={HANDLE_R}
                    fill="#2563eb"
                    stroke="white"
                    strokeWidth={0.006}
                    style={{ cursor: 'grab', touchAction: 'none' }}
                    role="slider"
                    aria-label={`${labels[i]} corner`}
                    onPointerDown={(e) => {
                      dragging.current = i;
                      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
                    }}
                  />
                ))}
              </svg>
            </div>

            <div className="flex items-center gap-2 text-sm">
              <label htmlFor="scan-filter">Filter</label>
              <select id="scan-filter" className="rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-600 dark:bg-neutral-900" value={filter} onChange={(e) => setFilter(e.target.value as ScanFilter)}>
                {SCAN_FILTERS.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </select>
            </div>
            <canvas ref={previewRef} className="max-h-48 w-full rounded object-contain bg-neutral-100" aria-label="Preview" />

            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="rounded border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-600" onClick={next} disabled={busy}>
                Skip
              </button>
              <button type="button" className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50" onClick={addPage} disabled={busy}>
                Add page
              </button>
            </div>
          </div>
        )}

        {pages.length > 0 && (
          <ul className="mt-4 max-h-40 space-y-1 overflow-y-auto text-sm" aria-label="Scanned pages">
            {pages.map((p, i) => (
              <li key={p.id} className="flex items-center gap-2">
                <img src={p.url} alt="" className="h-10 w-8 rounded object-cover" />
                <span className="flex-1">Page {i + 1}</span>
                <button type="button" className="text-red-600" onClick={() => removePage(p.id)} aria-label={`Remove page ${i + 1}`}>✕</button>
              </li>
            ))}
          </ul>
        )}

        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}

        <div className="mt-4 flex justify-between gap-2">
          <button type="button" className="rounded border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-600" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
            disabled={pages.length === 0 || busy}
            onClick={createPdf}
          >
            Create PDF ({pages.length})
          </button>
        </div>
      </div>
    </div>
  );
}
