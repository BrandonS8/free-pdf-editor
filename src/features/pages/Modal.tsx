import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const fieldCls =
  'h-10 rounded-md border border-slate-300 bg-white px-2 text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
export const primaryBtn =
  'min-h-10 rounded-lg bg-blue-600 px-4 font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50';
export const secondaryBtn =
  'min-h-10 rounded-lg border border-slate-300 px-3 font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Header actions placed before the close button. */
  actions?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'full';
  /** Side panel docked to the right without a blocking backdrop (live previews). */
  dock?: boolean;
  testId?: string;
}

const SIZE = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', full: 'max-w-none' } as const;

/**
 * Dialog rendered in a portal (the sidebar is a transformed container, which would trap
 * `position: fixed` children). Escape closes it.
 */
export function Modal({ title, onClose, children, footer, actions, size = 'md', dock = false, testId }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  const full = size === 'full';
  return createPortal(
    <div
      className={
        dock
          ? 'pointer-events-none fixed inset-y-0 right-0 z-[60] flex w-full max-w-sm items-stretch justify-end p-2 pt-14'
          : `fixed inset-0 z-[60] flex ${full ? '' : 'items-center justify-center bg-black/50 p-3'}`
      }
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal={dock ? undefined : true}
        aria-label={title}
        tabIndex={-1}
        data-testid={testId}
        data-no-tool
        className={`pointer-events-auto flex min-h-0 w-full flex-col bg-white text-slate-900 shadow-2xl outline-none dark:bg-slate-800 dark:text-slate-100 ${
          full ? 'h-dvh' : dock ? 'rounded-xl border border-slate-200 dark:border-slate-600' : `max-h-[92dvh] rounded-xl ${SIZE[size]}`
        }`}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-700">
          <h2 className="mr-auto text-base font-semibold">{title}</h2>
          {actions}
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="inline-flex size-10 items-center justify-center rounded-md hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-700">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
