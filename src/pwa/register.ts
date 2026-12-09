import { openFiles } from '../model/openDocument';
import { installLaunchQueue } from './launchQueue';
import { usePwaStore } from './pwaStore';
import type { InstallPromptEvent } from './pwaStore';

const IOS_HINT_KEY = 'fpe-ios-hint-seen';

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** Dismiss the iOS hint and remember it. */
export function dismissIosHint(): void {
  try {
    localStorage.setItem(IOS_HINT_KEY, '1');
  } catch {
    /* storage blocked: the hint may show again next visit */
  }
  usePwaStore.getState().setIosHint(false);
}

/**
 * Wire up everything PWA: install prompt capture, iOS hint, File Handling launch queue, and (production
 * builds only, after page load) the service worker with its "update available" flow.
 */
export function initPwa(): void {
  const store = usePwaStore.getState();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    store.setInstallEvent(e as InstallPromptEvent);
  });
  window.addEventListener('appinstalled', () => store.setInstallEvent(null));

  installLaunchQueue(window as unknown as Parameters<typeof installLaunchQueue>[0], (files) => openFiles(files));

  if (isIosSafari() && !isStandalone()) {
    let seen: boolean;
    try {
      seen = localStorage.getItem(IOS_HINT_KEY) === '1';
    } catch {
      seen = true; // cannot remember: do not nag
    }
    if (!seen) store.setIosHint(true);
  }

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const start = (): void => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        const announce = (worker: ServiceWorker): void => {
          usePwaStore.getState().setUpdateReady(true, () => worker.postMessage({ type: 'SKIP_WAITING' }));
        };
        // A worker already waiting (found on load) or one that finishes installing later: both are updates
        // only when a controller exists (otherwise it is the very first install).
        if (reg.waiting && navigator.serviceWorker.controller) announce(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          w?.addEventListener('statechange', () => {
            if (w.state === 'installed' && navigator.serviceWorker.controller) announce(w);
          });
        });
      })
      .catch((err: unknown) => console.warn('Service worker registration failed', err));
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Only reload when the user accepted an update (the first claim must not reload the page).
      if (reloading || !usePwaStore.getState().updateReady) return;
      reloading = true;
      window.location.reload();
    });
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
