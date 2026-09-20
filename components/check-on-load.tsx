'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { checkOnLoadAction } from '@/app/(app)/trade/actions';

/**
 * The silent bookkeeping pass a page runs when it opens during the session:
 * queued market orders at the open, then stops / targets / resting limits on
 * the bars so far — for this trader only, throttled server-side. Refreshes
 * the page once when something changed, so a stop that went at 10:32 is on
 * the screen at 10:33 without waiting for the 11:35 job. Never runs while
 * the market is shut (the action checks too) or the tab is hidden.
 */
export function CheckOnLoad({ live }: { live: boolean }) {
  const router = useRouter();
  const pathname = usePathname(); // the layout persists across soft navigations: every page change is a page opened

  useEffect(() => {
    if (!live || document.visibilityState !== 'visible') return;
    // Not cancelled on cleanup: React dev mode runs the effect twice, the second
    // call is throttled server-side, and only the first knows something changed.
    checkOnLoadAction()
      .then((changed) => {
        if (changed) router.refresh();
      })
      .catch(() => undefined);
  }, [live, router, pathname]);

  return null;
}
