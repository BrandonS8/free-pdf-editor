import type { ReactNode } from 'react';

/** Small shared pieces for the annotation UI. */

export function Swatches({
  colors,
  value,
  onPick,
  label,
  className = '',
}: {
  colors: readonly string[];
  value: string | null;
  onPick: (c: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value?.toLowerCase() === c.toLowerCase()}
          aria-label={c}
          title={c}
          onClick={() => onPick(c)}
          className={`size-7 rounded-full border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 md:size-6 ${
            value?.toLowerCase() === c.toLowerCase() ? 'border-blue-500 ring-2 ring-blue-300' : 'border-slate-300 dark:border-slate-500'
          }`}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-16 shrink-0 text-slate-600 dark:text-slate-300">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export const BTN =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700 md:h-8';

export const BTN_PRIMARY =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-md bg-blue-600 px-3 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 disabled:opacity-40 md:h-8';

export const INPUT =
  'w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
