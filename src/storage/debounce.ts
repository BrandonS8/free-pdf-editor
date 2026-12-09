export interface Debounced {
  (): void;
  /** Run now if a call is pending. */
  flush: () => void;
  cancel: () => void;
  pending: () => boolean;
}

/** Trailing-edge debounce without arguments (the callback reads fresh state itself). */
export function debounce(fn: () => void, ms: number): Debounced {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    timer = null;
    fn();
  };
  const d = (() => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(run, ms);
  }) as Debounced;
  d.flush = () => {
    if (timer === null) return;
    clearTimeout(timer);
    run();
  };
  d.cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  d.pending = () => timer !== null;
  return d;
}
