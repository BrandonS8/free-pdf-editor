import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { nanoid } from 'nanoid';
import { Camera, ImageUp, Redo2, Trash2, Undo2, X } from 'lucide-react';
import { inkPaths, toSvgPath } from '../../core/shapes';
import type { InkPoint } from '../../model/types';
import { ImageDecodeError, pixelsToDataUrl, processPixels, readImagePixels } from './imageProcess';
import { normalizeInk } from './inkGeometry';
import { ensureFontFace, loadFontBytes, SCRIPT_FONTS } from './scriptFonts';
import { sigStrings as t } from './strings';
import { useSignatureUi } from './store';
import { SignatureThumb } from './SignatureThumb';
import { typedToPath } from './typed';
import type { SavedSignature, SignatureData, SignatureKind } from './types';
import { SIGNATURE_COLORS } from './types';

type Tab = 'draw' | 'type' | 'upload';

const PAD_PEN = 5;

const btn =
  'min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-700';
const primary =
  'min-h-10 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50';

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div role="radiogroup" aria-label={t.color} className="flex items-center gap-2">
      {SIGNATURE_COLORS.map((c) => (
        <button
          key={c.value}
          type="button"
          role="radio"
          aria-checked={value === c.value}
          aria-label={c.name}
          title={c.name}
          onClick={() => onChange(c.value)}
          className={`size-8 rounded-full border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
            value === c.value ? 'border-blue-500 ring-2 ring-blue-300' : 'border-slate-300 dark:border-slate-500'
          }`}
          style={{ background: c.value }}
        />
      ))}
    </div>
  );
}

// ---- draw ---------------------------------------------------------------------------------------

function DrawPad({
  strokes,
  setStrokes,
  color,
}: {
  strokes: InkPoint[][];
  setStrokes: (s: InkPoint[][]) => void;
  color: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<InkPoint[] | null>(null);
  const liveRef = useRef<InkPoint[] | null>(null);
  const pointerId = useRef<number | null>(null);

  const toPad = useCallback((e: { clientX: number; clientY: number; pressure: number; pointerType: string }): InkPoint => {
    const r = ref.current!.getBoundingClientRect();
    const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return { x: e.clientX - r.left, y: e.clientY - r.top, p };
  }, []);

  const onDown = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (pointerId.current !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    liveRef.current = [toPad(e)];
    setLive(liveRef.current);
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (e.pointerId !== pointerId.current || !liveRef.current) return;
    const native = e.nativeEvent;
    const events = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    const pts = (events.length ? events : [native]).map((ev) => toPad(ev));
    liveRef.current = [...liveRef.current, ...pts];
    setLive(liveRef.current);
  };
  const finish = (e: ReactPointerEvent<SVGSVGElement>, commit: boolean): void => {
    if (e.pointerId !== pointerId.current) return;
    pointerId.current = null;
    const stroke = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (commit && stroke && stroke.length > 0) {
      // a lone tap becomes a dot
      const s = stroke.length === 1 ? [stroke[0]!, { ...stroke[0]!, x: stroke[0]!.x + 0.01 }] : stroke;
      setStrokes([...strokes, s]);
    }
  };

  const d = useMemo(() => {
    const all = live ? [...strokes, live] : strokes;
    return inkPaths(all, PAD_PEN, 'pen', 0, 0).map((c) => toSvgPath(c));
  }, [strokes, live]);

  return (
    <svg
      ref={ref}
      role="img"
      aria-label={t.drawLabel}
      data-testid="signature-pad"
      className="h-full min-h-40 w-full cursor-crosshair touch-none select-none rounded-lg border-2 border-dashed border-slate-300 bg-white dark:border-slate-500"
      style={{ touchAction: 'none' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {strokes.length === 0 && !live && (
        <text x="50%" y="50%" textAnchor="middle" fill="#94a3b8" fontSize="16" pointerEvents="none">
          {t.drawHere}
        </text>
      )}
      {d.map((p, i) => (
        <path key={i} d={p} fill={color} />
      ))}
    </svg>
  );
}

// ---- upload -------------------------------------------------------------------------------------

interface Raw {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function UploadTab({
  color,
  onResult,
}: {
  color: string;
  onResult: (d: SignatureData | null) => void;
}) {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [remove, setRemove] = useState(true);
  const [contrast, setContrast] = useState(1.4);
  const [recolor, setRecolor] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Derived: the processed signature (and why it failed) follow from the raw pixels + settings.
  const { out, processError } = useMemo((): { out: SignatureData | null; processError: string | null } => {
    if (!raw) return { out: null, processError: null };
    try {
      if (remove) {
        const p = processPixels(raw.data, raw.width, raw.height, { contrast, recolor: recolor ? color : null });
        return p
          ? { out: { dataUrl: pixelsToDataUrl(p.data, p.width, p.height), width: p.width, height: p.height }, processError: null }
          : { out: null, processError: t.nothingFound };
      }
      return { out: { dataUrl: pixelsToDataUrl(raw.data, raw.width, raw.height), width: raw.width, height: raw.height }, processError: null };
    } catch {
      return { out: null, processError: t.decodeError };
    }
  }, [raw, remove, contrast, recolor, color]);
  const error = loadError ?? processError;

  useEffect(() => {
    onResult(out);
  }, [out, onResult]);

  const pick = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setBusy(true);
    setLoadError(null);
    try {
      setRaw(await readImagePixels(file));
    } catch (e) {
      setRaw(null);
      setLoadError(e instanceof ImageDecodeError ? e.message : t.decodeError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-600 dark:text-slate-300">{t.uploadHint}</p>
      <div className="flex flex-wrap gap-2">
        <label className={`${btn} inline-flex cursor-pointer items-center gap-2`}>
          <ImageUp size={18} aria-hidden="true" />
          {t.uploadChoose}
          <input
            type="file"
            accept="image/*,.heic,.heif"
            className="sr-only"
            data-testid="signature-upload"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        <label className={`${btn} inline-flex cursor-pointer items-center gap-2`}>
          <Camera size={18} aria-hidden="true" />
          {t.uploadCamera}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {raw && (
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
            {t.removeBackground}
          </label>
          {remove && (
            <>
              <label className="flex items-center gap-2">
                {t.contrast}
                <input type="range" min={1} max={2.5} step={0.1} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={recolor} onChange={(e) => setRecolor(e.target.checked)} />
                {t.color}
              </label>
            </>
          )}
        </div>
      )}
      {busy && <p className="text-sm text-slate-500">...</p>}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {out?.dataUrl && (
        <div
          className="flex min-h-28 items-center justify-center rounded-lg border border-slate-300 p-3 dark:border-slate-600"
          style={{
            backgroundImage:
              'linear-gradient(45deg,#e2e8f0 25%,transparent 25%,transparent 75%,#e2e8f0 75%),linear-gradient(45deg,#e2e8f0 25%,#fff 25%,#fff 75%,#e2e8f0 75%)',
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0, 8px 8px',
          }}
          aria-label={t.preview}
        >
          <SignatureThumb sig={{ ...out, color }} height={90} />
        </div>
      )}
    </div>
  );
}

// ---- dialog -------------------------------------------------------------------------------------

export interface SignatureDialogProps {
  kind?: SignatureKind;
  /** Called with the finished signature (already stored when "save" was ticked). */
  onDone: (sig: SavedSignature) => void;
  onCancel: () => void;
}

export function SignatureDialog({ kind: initialKind = 'signature', onDone, onCancel }: SignatureDialogProps) {
  const [tab, setTab] = useState<Tab>('draw');
  const [kind, setKind] = useState<SignatureKind>(initialKind);
  const [color, setColor] = useState<string>(SIGNATURE_COLORS[0]!.value);
  const [save, setSave] = useState(true);
  const [strokes, setStrokes] = useState<InkPoint[][]>([]);
  const [redo, setRedo] = useState<InkPoint[][]>([]);
  const [name, setName] = useState('');
  const [fontId, setFontId] = useState<string>(SCRIPT_FONTS[0]!.id);
  const [typed, setTyped] = useState<{ svgPath: string; width: number; height: number } | null>(null);
  const [upload, setUpload] = useState<SignatureData | null>(null);
  const [busy, setBusy] = useState(false);
  const add = useSignatureUi((s) => s.add);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    for (const f of SCRIPT_FONTS) void ensureFontFace(f).catch(() => undefined);
  }, []);

  // Typed text -> vector path (also what is saved, so the preview is exact).
  useEffect(() => {
    let cancelled = false;
    const font = SCRIPT_FONTS.find((f) => f.id === fontId)!;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await typedToPath(await loadFontBytes(font), name);
          if (!cancelled) setTyped(res);
        } catch {
          if (!cancelled) setTyped(null);
        }
      })();
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [name, fontId]);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const drawn = useMemo(() => normalizeInk(strokes), [strokes]);
  const data: SignatureData | null =
    tab === 'draw'
      ? drawn
        ? { ink: drawn.ink, width: drawn.width, height: drawn.height }
        : null
      : tab === 'type'
        ? typed
          ? { svgPath: typed.svgPath, width: typed.width, height: typed.height }
          : null
        : upload;

  const finish = async (): Promise<void> => {
    if (!data) return;
    setBusy(true);
    const sig: SavedSignature = {
      ...data,
      id: nanoid(),
      kind,
      createdAt: Date.now(),
      color,
      ...(tab === 'type' ? { label: name.trim() } : {}),
    };
    if (save) {
      const list = await add({ ...data, kind, color, ...(sig.label ? { label: sig.label } : {}), makeDefault: true });
      // `add` assigns its own id; hand back the stored record
      const stored = list[list.length - 1];
      setBusy(false);
      onDone(stored ?? sig);
      return;
    }
    setBusy(false);
    onDone(sig);
  };

  const tabBtn = (id: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`min-h-10 flex-1 rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-500 ${
        tab === id ? 'bg-white shadow dark:bg-slate-900' : 'text-slate-600 hover:bg-white/60 dark:text-slate-300 dark:hover:bg-slate-900/50'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 sm:items-center sm:p-4" role="presentation">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={kind === 'initials' ? t.dialogTitleInitials : t.dialogTitle}
        data-testid="signature-dialog"
        className="flex h-full w-full flex-col gap-3 overflow-y-auto bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] text-slate-900 outline-none sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-xl sm:shadow-2xl dark:bg-slate-800 dark:text-slate-100"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{kind === 'initials' ? t.dialogTitleInitials : t.dialogTitle}</h2>
          <button type="button" aria-label={t.cancel} onClick={onCancel} className="rounded-lg p-2 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div role="tablist" className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-700">
          {tabBtn('draw', t.tabDraw)}
          {tabBtn('type', t.tabType)}
          {tabBtn('upload', t.tabUpload)}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div role="radiogroup" aria-label="Kind" className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-700">
            {(['signature', 'initials'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={`min-h-9 rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-500 ${kind === k ? 'bg-white shadow dark:bg-slate-900' : ''}`}
              >
                {k === 'signature' ? t.kindSignature : t.kindInitials}
              </button>
            ))}
          </div>
          <ColorPicker value={color} onChange={setColor} />
        </div>

        <div className="flex min-h-48 flex-1 flex-col gap-2 sm:min-h-56 sm:flex-none">
          {tab === 'draw' && (
            <>
              <p className="text-xs text-slate-500 sm:hidden portrait:block landscape:hidden">{t.rotateHint}</p>
              <div className="min-h-40 flex-1 sm:h-56 sm:flex-none">
                <DrawPad
                  strokes={strokes}
                  color={color}
                  setStrokes={(s) => {
                    setStrokes(s);
                    setRedo([]);
                  }}
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={`${btn} inline-flex items-center gap-1`}
                  disabled={strokes.length === 0}
                  onClick={() => {
                    setRedo((r) => [...r, strokes[strokes.length - 1]!]);
                    setStrokes(strokes.slice(0, -1));
                  }}
                >
                  <Undo2 size={16} aria-hidden="true" />
                  {t.undoStroke}
                </button>
                <button
                  type="button"
                  className={`${btn} inline-flex items-center gap-1`}
                  disabled={redo.length === 0}
                  aria-label="Redo stroke"
                  onClick={() => {
                    setStrokes([...strokes, redo[redo.length - 1]!]);
                    setRedo(redo.slice(0, -1));
                  }}
                >
                  <Redo2 size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`${btn} inline-flex items-center gap-1`}
                  disabled={strokes.length === 0}
                  onClick={() => {
                    setStrokes([]);
                    setRedo([]);
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  {t.clear}
                </button>
              </div>
            </>
          )}

          {tab === 'type' && (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm">
                {t.typeLabel}
                <input
                  className="h-11 rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                  value={name}
                  maxLength={60}
                  placeholder={t.typePlaceholder}
                  autoComplete="name"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <div role="radiogroup" aria-label={t.fontLabel} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {SCRIPT_FONTS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={fontId === f.id}
                    onClick={() => setFontId(f.id)}
                    className={`flex min-h-16 items-center justify-center rounded-lg border-2 px-2 text-2xl focus-visible:outline-2 focus-visible:outline-blue-500 ${
                      fontId === f.id ? 'border-blue-500 bg-white' : 'border-slate-200 bg-white dark:border-slate-600'
                    }`}
                    style={{ fontFamily: `"${f.family}", cursive`, color }}
                  >
                    {name.trim() || f.family}
                  </button>
                ))}
              </div>
              <div className="flex min-h-24 items-center justify-center rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-600" aria-label={t.preview}>
                {typed ? <SignatureThumb sig={{ ...typed, color }} height={72} /> : <span className="text-sm text-slate-400">{t.typePlaceholder}</span>}
              </div>
            </div>
          )}

          {tab === 'upload' && <UploadTab color={color} onResult={setUpload} />}
        </div>

        <div className="mt-auto flex flex-col gap-3 border-t border-slate-200 pt-3 dark:border-slate-700">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="size-4" />
            {t.saveForLater}
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.localNote}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} onClick={onCancel}>
              {t.cancel}
            </button>
            <button type="button" className={primary} disabled={!data || busy} onClick={() => void finish()} data-testid="signature-save">
              {save ? t.saveAndUse : t.save}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
