import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  pressed?: boolean;
  children: ReactNode;
}

/** Icon-only button with a mandatory accessible name and a visible focus ring. */
export function IconButton({ label, pressed, children, className = '', ...rest }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={`inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:text-slate-200 dark:hover:bg-slate-700 md:size-9 ${
        pressed ? 'bg-slate-200 dark:bg-slate-700' : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
