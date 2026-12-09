import { usePwaStore } from './pwaStore';
import { dismissIosHint } from './register';

const toast =
  'fixed bottom-[calc(var(--dock-h,0px)+1rem)] left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-lg bg-slate-800 px-4 py-2 text-sm text-white shadow-lg';
const btn = 'min-h-9 rounded-md bg-blue-500 px-3 font-medium text-white hover:bg-blue-400 focus-visible:outline-2 focus-visible:outline-white';

/** "Update available" toast and the one-time iOS "Add to Home Screen" hint. */
export function PwaPrompts() {
  const updateReady = usePwaStore((s) => s.updateReady);
  const applyUpdate = usePwaStore((s) => s.applyUpdate);
  const iosHint = usePwaStore((s) => s.iosHint);
  if (updateReady) {
    return (
      <div role="status" data-no-tool data-testid="update-toast" className={toast}>
        <span>Update available</span>
        <button type="button" className={btn} onClick={applyUpdate}>
          Reload
        </button>
        <button type="button" className="min-h-9 px-2 text-slate-300 hover:text-white" onClick={() => usePwaStore.getState().setUpdateReady(false)}>
          Later
        </button>
      </div>
    );
  }
  if (iosHint) {
    return (
      <div role="status" data-no-tool data-testid="ios-hint" className={toast}>
        <span>To install: tap Share, then Add to Home Screen.</span>
        <button type="button" className="min-h-9 px-2 text-slate-300 hover:text-white" onClick={dismissIosHint}>
          Got it
        </button>
      </div>
    );
  }
  return null;
}
