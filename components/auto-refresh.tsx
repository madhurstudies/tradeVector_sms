'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useTransition } from 'react';

import { checkOnLoadAction } from '@/app/(app)/trade/actions';
import { useLocalPref } from '@/components/ui/use-local-pref';
import { CHECK_EVERY_MS, REFRESH_KEY, refreshMs } from '@/lib/market/refresh';

/**
 * Live prices without a reload: re-renders the server components every
 * `Settings → Live prices` seconds — but only while the market is live AND
 * the tab is visible (CLAUDE.md: never poll quotes when the market is closed
 * or the tab is hidden; Neon compute and Vercel invocations are budgets).
 * Every 45 s a tick first runs the bookkeeping check — queued orders at the
 * open, stops / targets / resting limits on the bars so far — so a stop that
 * went at 10:32 is on the screen by 10:33 without waiting for the job.
 * Coming back to a hidden tab after longer than the interval refreshes once.
 * A tick never starts while the previous refresh is still in flight.
 */
export function AutoRefresh({ live }: { live: boolean }) {
  const router = useRouter();
  const [pref] = useLocalPref(REFRESH_KEY, '');
  const everyMs = refreshMs(pref);
  const [isPending, startTransition] = useTransition();
  const pending = useRef(false);
  useEffect(() => {
    pending.current = isPending;
  }, [isPending]);

  useEffect(() => {
    if (!live || everyMs === 0) return;
    let last = performance.now();
    let lastCheck = last; // <CheckOnLoad> in the layout already ran the check on mount
    let busy = false; // the awaited check too, not just the transition — or a 5 s tick refreshes twice around one check

    const tick = async () => {
      if (document.visibilityState !== 'visible' || pending.current || busy) return;
      busy = true;
      try {
        last = performance.now();
        if (last - lastCheck >= CHECK_EVERY_MS) {
          lastCheck = last;
          await checkOnLoadAction().catch(() => undefined);
        }
        startTransition(() => router.refresh());
      } finally {
        busy = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && performance.now() - last > everyMs) void tick();
    };

    const id = setInterval(() => void tick(), everyMs);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [live, everyMs, router]);

  return null;
}
