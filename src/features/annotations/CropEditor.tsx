import { useRef, useState } from 'react';
import { MIN_CROP, clampCrop } from './images';
import type { CropFraction } from './images';
import { BTN, BTN_PRIMARY } from './parts';
import { annotStrings as t } from './strings';

type Edge = 'l' | 'r' | 't' | 'b' | 'tl' | 'tr' | 'bl' | 'br';
const HANDLES: Edge[] = ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l'];

/** Move the edges named in `edge` of `c` to the fractional position (fx, fy). */
export function dragCropEdge(c: CropFraction, edge: Edge, fx: number, fy: number): CropFraction {
  let x0 = c.x;
  let y0 = c.y;
  let x1 = c.x + c.w;
  let y1 = c.y + c.h;
  const px = Math.min(1, Math.max(0, fx));
  const py = Math.min(1, Math.max(0, fy));
  if (edge.includes('l')) x0 = Math.min(px, x1 - MIN_CROP);
  if (edge.includes('r')) x1 = Math.max(px, x0 + MIN_CROP);
  if (edge.includes('t')) y0 = Math.min(py, y1 - MIN_CROP);
  if (edge.includes('b')) y1 = Math.max(py, y0 + MIN_CROP);
  return clampCrop({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
}

const POS: Record<Edge, { left: string; top: string; cursor: string }> = {
  tl: { left: '0%', top: '0%', cursor: 'nwse-resize' },
  t: { left: '50%', top: '0%', cursor: 'ns-resize' },
  tr: { left: '100%', top: '0%', cursor: 'nesw-resize' },
  r: { left: '100%', top: '50%', cursor: 'ew-resize' },
  br: { left: '100%', top: '100%', cursor: 'nwse-resize' },
  b: { left: '50%', top: '100%', cursor: 'ns-resize' },
  bl: { left: '0%', top: '100%', cursor: 'nesw-resize' },
  l: { left: '0%', top: '50%', cursor: 'ew-resize' },
};

/** Thumbnail with draggable crop handles; "Apply" reports the kept fraction. */
export function CropEditor({
  src,
  aspect,
  onApply,
  onCancel,
}: {
  src: string;
  /** natural height / width */
  aspect: number;
  onApply: (c: CropFraction) => void;
  onCancel: () => void;
}) {
  const [crop, setCrop] = useState<CropFraction>({ x: 0, y: 0, w: 1, h: 1 });
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Edge | null>(null);

  const move = (e: React.PointerEvent): void => {
    const el = box.current;
    const edge = drag.current;
    if (!el || !edge) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    setCrop((c) => dragCropEdge(c, edge, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
  };

  return (
    <div className="flex flex-col gap-2" data-testid="crop-editor">
      <div
        ref={box}
        className="relative mx-auto w-full max-w-[220px] touch-none select-none bg-slate-200 dark:bg-slate-700"
        style={{ aspectRatio: `${1} / ${Math.max(0.05, aspect)}` }}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <img src={src} alt="" draggable={false} className="absolute inset-0 size-full object-fill" />
        <div
          className="pointer-events-none absolute border-2 border-blue-500"
          style={{
            left: `${crop.x * 100}%`,
            top: `${crop.y * 100}%`,
            width: `${crop.w * 100}%`,
            height: `${crop.h * 100}%`,
            boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)',
          }}
        />
        {HANDLES.map((h) => {
          const fx = h.includes('l') ? crop.x : h.includes('r') ? crop.x + crop.w : crop.x + crop.w / 2;
          const fy = h.includes('t') ? crop.y : h.includes('b') ? crop.y + crop.h : crop.y + crop.h / 2;
          return (
            <button
              key={h}
              type="button"
              aria-label={`${t.image.crop} ${h}`}
              data-no-tool
              onPointerDown={(e) => {
                e.preventDefault();
                (e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId);
                drag.current = h;
              }}
              className="absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600 md:size-3.5"
              style={{ left: `${fx * 100}%`, top: `${fy * 100}%`, cursor: POS[h].cursor }}
            />
          );
        })}
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">{t.image.cropHint}</p>
      <div className="flex gap-2">
        <button type="button" className={BTN_PRIMARY} onClick={() => onApply(crop)}>
          {t.image.cropApply}
        </button>
        <button type="button" className={BTN} onClick={onCancel}>
          {t.image.cropCancel}
        </button>
      </div>
    </div>
  );
}
