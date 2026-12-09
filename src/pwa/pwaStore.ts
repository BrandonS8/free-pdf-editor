import { create } from 'zustand';

/** The (non-standard) install prompt event captured from `beforeinstallprompt`. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  /** A new service worker is installed and waiting; the user may reload to apply it. */
  updateReady: boolean;
  installEvent: InstallPromptEvent | null;
  /** Show the one-time "Add to Home Screen" hint (iOS Safari). */
  iosHint: boolean;
  /** Apply the waiting worker (set by register()). */
  applyUpdate: () => void;
  setUpdateReady: (ready: boolean, apply?: () => void) => void;
  setInstallEvent: (e: InstallPromptEvent | null) => void;
  setIosHint: (show: boolean) => void;
}

export const usePwaStore = create<PwaState>()((set) => ({
  updateReady: false,
  installEvent: null,
  iosHint: false,
  applyUpdate: () => {},
  setUpdateReady: (updateReady, apply) => set((s) => ({ updateReady, applyUpdate: apply ?? s.applyUpdate })),
  setInstallEvent: (installEvent) => set({ installEvent }),
  setIosHint: (iosHint) => set({ iosHint }),
}));

/** Ask the browser to install the app (from the More menu button). */
export async function promptInstall(): Promise<void> {
  const ev = usePwaStore.getState().installEvent;
  if (!ev) return;
  usePwaStore.getState().setInstallEvent(null);
  await ev.prompt();
  await ev.userChoice.catch(() => undefined);
}
