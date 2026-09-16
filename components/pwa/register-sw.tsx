'use client';

import { useEffect } from 'react';

/**
 * Registers the service worker in production builds only. In `next dev` a
 * worker would fight hot reloading and cache a page you are in the middle of
 * changing, and none of the offline behaviour needs a dev server to test.
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error) => {
      console.error('[pwa] service worker registration failed', error);
    });
  }, []);
  return null;
}
