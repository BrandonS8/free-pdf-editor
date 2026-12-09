import { useEditorStore } from '../../model/store';

declare global {
  interface Window {
    __store?: typeof useEditorStore;
  }
}

/** Dev-only: expose the store on `window.__store` for console smoke tests. */
if (import.meta.env.DEV && typeof window !== 'undefined') window.__store = useEditorStore;
