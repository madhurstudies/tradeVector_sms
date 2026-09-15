import Link from 'next/link';

import { devOverrideSummary, devOverridesActive } from '@/lib/dev/state';

/**
 * Appendix D §D.4: when any dev seam is active, say so in a way that cannot be
 * missed. You want to be physically unable to confuse dev and real.
 *
 * Reads the dev-tools state, not the env vars, so it reflects changes made at
 * runtime from the /dev page as well as `npm run dev:market`.
 */
export function DevBanner() {
  if (!devOverridesActive()) return null;

  return (
    <div className="flex items-center gap-2 border-b border-sell/40 bg-sell/10 px-4 py-1.5 text-[11px] text-sell">
      <span className="font-semibold">⚠ DEV MODE</span>
      <span className="tnum truncate">{devOverrideSummary().join(' · ')}</span>
      <Link href="/dev" className="ml-auto shrink-0 underline underline-offset-2 hover:opacity-80">
        dev tools
      </Link>
    </div>
  );
}
