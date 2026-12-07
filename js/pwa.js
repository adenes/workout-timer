/**
 * Progressive Web App (PWA) manager:
 * - Registers the offline-first Service Worker (`./sw.js`)
 * - Handles install prompts (`beforeinstallprompt` on Chromium/Android + iOS Safari helper)
 * - Detects and applies Service Worker updates cleanly
 * - Tracks online/offline status
 */

function isStandaloneMode() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  const ua = window.navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isWebKit = /WebKit/.test(ua);
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIOS && isWebKit && !isOtherBrowser;
}

export function initPWA({
  onInstallAvailable = () => {},
  onInstalled = () => {},
  onUpdateAvailable = () => {},
  onOfflineChange = () => {},
} = {}) {
  let deferredPrompt = null;
  let waitingWorker = null;
  let refreshing = false;

  const standalone = isStandaloneMode();
  const iosSafari = isIosSafari();

  // If on iOS Safari and not already installed, surface the subtle install helper
  if (!standalone && iosSafari) {
    onInstallAvailable({ mode: 'ios' });
  }

  // Capture native Chromium/Android install prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (!isStandaloneMode()) {
      onInstallAvailable({ mode: 'native' });
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    onInstalled();
  });

  // Track offline/online transitions
  window.addEventListener('online', () => onOfflineChange(false));
  window.addEventListener('offline', () => onOfflineChange(true));

  // Register Service Worker on secure origins (HTTPS or localhost)
  const canRegisterSW =
    'serviceWorker' in navigator &&
    (window.location.protocol === 'https:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  if (canRegisterSW) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    const register = () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './' })
        .then((registration) => {
          // If an updated worker is already waiting
          if (registration.waiting && navigator.serviceWorker.controller) {
            waitingWorker = registration.waiting;
            onUpdateAvailable();
          }

          registration.addEventListener('updatefound', () => {
            const newWorker = registration.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
              if (
                newWorker.state === 'installed' &&
                navigator.serviceWorker.controller
              ) {
                waitingWorker = newWorker;
                onUpdateAvailable();
              }
            });
          });
        })
        .catch(() => {
          // Ignore registration errors in restricted contexts
        });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
  }

  async function promptInstall() {
    if (!deferredPrompt) {
      return { outcome: iosSafari ? 'ios-guide' : 'unavailable' };
    }
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      deferredPrompt = null;
    }
    return choice;
  }

  function applyUpdate() {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  }

  return {
    isStandalone: standalone,
    isIosSafari: iosSafari,
    promptInstall,
    applyUpdate,
  };
}
