'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Re-render the server components every `everyMs` — but only while the
 * market is live AND the tab is visible (CLAUDE.md: never poll quotes when
 * the market is closed or the tab is hidden; Neon compute is a budget). When
 * the tab comes back into view after being hidden long enough, refresh once.
 */
export function AutoRefresh({ live, everyMs = 60_000 }: { live: boolean; everyMs?: number }) {
  const router = useRouter();

  useEffect(() => {
    if (!live) return;
    let last = performance.now();

    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      last = performance.now();
      router.refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && performance.now() - last > everyMs) tick();
    };

    const id = setInterval(tick, everyMs);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [live, everyMs, router]);

  return null;
}
