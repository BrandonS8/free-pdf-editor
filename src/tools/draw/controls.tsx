import type { ReactNode } from 'react';

/** Small shared form controls for the tool options bar and the property editors. */

interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Shown after the number, e.g. "pt" or "%". */
  unit?: string;
  /** Called on every change while dragging (use for live preview). */
  onInput: (v: number) => void;
  /** Called once when the interaction ends (pointer up / key up / blur). */
  onCommit?: (v: number) => void;
  className?: string;
}

export function Range({ label, value, min, max, step = 1, unit = '', onInput, onCommit, className = '' }: RangeProps) {
  const commit = (el: HTMLInputElement): void => onCommit?.(Number(el.value));
  return (
    <label className={`flex shrink-0 items-center gap-2 text-sm ${className}`}>
      <span className="whitespace-nowrap text-slate-600 dark:text-slate-300">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        className="w-24 min-w-0 flex-1"
        onChange={(e) => onInput(Number(e.target.value))}
        onPointerUp={(e) => commit(e.currentTarget)}
        onKeyUp={(e) => commit(e.currentTarget)}
        onBlur={(e) => commit(e.currentTarget)}
      />
      <span className="w-10 text-right tabular-nums text-slate-600 dark:text-slate-300">
        {Number.isInteger(value) ? value : value.toFixed(1)}
        {unit}
      </span>
    </label>
  );
}

interface ChipProps {
  label: string;
  title?: string;
  pressed: boolean;
  onClick: () => void;
  children?: ReactNode;
}

/** Toggle / segmented-control button. */
export function Chip({ label, title, pressed, onClick, children }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
      className={`inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-md border px-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 md:h-8 ${
        pressed
          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200'
          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700'
      }`}
    >
      {children ?? label}
    </button>
  );
}

export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center gap-1">
      {children}
    </div>
  );
}

export const Divider = () => <span className="mx-1 h-6 w-px shrink-0 bg-slate-200 dark:bg-slate-600" aria-hidden="true" />;
