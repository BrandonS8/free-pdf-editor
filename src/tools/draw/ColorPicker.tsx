import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pipette } from 'lucide-react';
import { parseColor } from '../../core/color';
import { useDrawSettings } from './settings';
import { drawStrings } from './strings';

/** Quick palette. */
export const PALETTE = [
  '#000000',
  '#5f6368',
  '#bdc1c6',
  '#ffffff',
  '#d32f2f',
  '#f57c00',
  '#ffe600',
  '#388e3c',
  '#0097a7',
  '#1976d2',
  '#7b1fa2',
  '#e91e63',
] as const;

interface EyeDropperLike {
  open: () => Promise<{ sRGBHex: string }>;
}
type EyeDropperCtor = new () => EyeDropperLike;

const eyeDropperCtor = (): EyeDropperCtor | null =>
  typeof window !== 'undefined' && 'EyeDropper' in window ? ((window as unknown as { EyeDropper: EyeDropperCtor }).EyeDropper) : null;

/** '#rrggbb' for any model colour (what `<input type=color>` needs). */
export function toHex(input: string | null | undefined, fallback = '#000000'): string {
  const c = parseColor(input);
  if (!c) return fallback;
  const h = (v: number): string => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

interface Props {
  label: string;
  value: string | null;
  /** `commit` is false while the value is still changing (live preview) and true when settled. */
  onChange: (color: string | null, commit: boolean) => void;
  /** Offer a "no color" choice (for fills). */
  allowNone?: boolean;
}

const POPOVER_W = 232;

/** Swatch button + popover: palette, recent colours, custom `<input type=color>` and (where supported) an eyedropper. */
export function ColorPicker({ label, value, onChange, allowNone = false }: Props) {
  const recent = useDrawSettings((s) => s.recentColors);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropper = eyeDropperCtor();

  const commit = (c: string | null): void => {
    if (c) useDrawSettings.getState().addRecentColor(c);
    onChange(c, true);
  };

  const toggle = (): void => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left, window.innerWidth - POPOVER_W - 8));
      const below = r.bottom + 6;
      const top = below + 230 > window.innerHeight ? Math.max(8, r.top - 6 - 230) : below;
      setPos({ left, top });
    }
    setOpen(!open);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent): void => {
      const t = e.target as Node | null;
      if (t && (panelRef.current?.contains(t) || btnRef.current?.contains(t))) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // `<input type=color>` fires `input` while dragging and `change` when the dialog settles.
  useEffect(() => {
    const el = inputRef.current;
    if (!open || !el) return;
    const onSettle = (): void => {
      useDrawSettings.getState().addRecentColor(el.value);
      onChange(el.value, true);
    };
    el.addEventListener('change', onSettle);
    return () => el.removeEventListener('change', onSettle);
  }, [open, onChange]);

  const pickFromScreen = async (): Promise<void> => {
    const Ctor = eyeDropperCtor();
    if (!Ctor) return;
    try {
      const res = await new Ctor().open();
      commit(toHex(res.sRGBHex));
    } catch {
      /* user cancelled */
    }
  };

  const hex = value ? toHex(value) : null;
  const swatch = (c: string): ReactNode => (
    <button
      key={c}
      type="button"
      aria-label={drawStrings.color.swatch(c)}
      title={c}
      onClick={() => commit(c)}
      className={`size-6 rounded-full border focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 ${
        hex === c ? 'ring-2 ring-blue-500 ring-offset-1' : 'border-slate-300 dark:border-slate-500'
      }`}
      style={{ backgroundColor: c }}
    />
  );

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-1.5 text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 md:h-8 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700"
      >
        <span
          aria-hidden="true"
          className="relative block size-5 overflow-hidden rounded-full border border-slate-400"
          style={{ backgroundColor: hex ?? '#ffffff' }}
        >
          {!hex && <span className="absolute left-1/2 top-[-2px] h-6 w-0.5 rotate-45 bg-red-500" />}
        </span>
        <span className="whitespace-nowrap text-slate-600 dark:text-slate-300">{label}</span>
      </button>
      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label={drawStrings.color.pick}
          className="fixed z-50 rounded-lg border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-600 dark:bg-slate-800"
          style={{ left: pos.left, top: pos.top, width: POPOVER_W }}
        >
          <div className="flex flex-wrap gap-1.5">
            {allowNone && (
              <button
                type="button"
                aria-label={drawStrings.color.none}
                title={drawStrings.color.none}
                onClick={() => onChange(null, true)}
                className={`relative size-6 overflow-hidden rounded-full border bg-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 ${
                  value === null ? 'ring-2 ring-blue-500 ring-offset-1' : 'border-slate-300'
                }`}
              >
                <span className="absolute left-1/2 top-[-2px] h-6 w-0.5 rotate-45 bg-red-500" />
              </button>
            )}
            {PALETTE.map((c) => swatch(c))}
          </div>
          {recent.length > 0 && (
            <div className="mt-2" role="group" aria-label={drawStrings.color.recent}>
              <div className="mb-1 text-xs text-slate-500 dark:text-slate-400">{drawStrings.color.recent}</div>
              <div className="flex flex-wrap gap-1.5">{recent.map((c) => swatch(c))}</div>
            </div>
          )}
          <div className="mt-2 flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
              <input
                ref={inputRef}
                type="color"
                aria-label={drawStrings.color.custom}
                value={toHex(value)}
                onChange={(e) => onChange(e.target.value, false)}
                className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-transparent p-0"
              />
              {drawStrings.color.custom}
            </label>
            {dropper && (
              <button
                type="button"
                aria-label={drawStrings.color.eyedropper}
                title={drawStrings.color.eyedropper}
                onClick={() => void pickFromScreen()}
                className="ml-auto inline-flex size-8 items-center justify-center rounded-md border border-slate-300 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:hover:bg-slate-700"
              >
                <Pipette size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
