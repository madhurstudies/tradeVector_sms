'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * A per-browser preference in localStorage, read the hydration-safe way: the
 * server (and the hydration pass) see `fallback`, the client sees the stored
 * value right after, and every component using the same key updates together.
 * Strings only — parse at the call site. Storage that throws (private mode,
 * blocked site data) behaves as if empty.
 */

const EVENT = 'tv:pref';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

export function useLocalPref(key: string, fallback: string): [string, (value: string) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => read(key) ?? fallback,
    () => fallback,
  );
  const set = useCallback(
    (next: string) => {
      try {
        window.localStorage.setItem(key, next);
      } catch {
        // per-viewer convenience only
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [key],
  );
  return [value, set];
}

const NO_SUBSCRIBE = () => () => {};

/** True only after hydration — for anything that must not differ between the server and the first client paint. */
export function useHydrated(): boolean {
  return useSyncExternalStore(NO_SUBSCRIBE, () => true, () => false);
}
