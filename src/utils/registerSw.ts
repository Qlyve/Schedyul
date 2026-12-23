/**
 * Registers the offline PWA service worker safely in production/browser environments.
 * Uses a relative URL ('./sw.js') so it works seamlessly on GitHub Pages subpaths.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  if (!import.meta.env.PROD) {
    return;
  }

  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration is progressive enhancement; ignore errors quietly
    });
  });
}
