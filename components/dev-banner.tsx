import { devOverrideSummary, devOverridesActive } from '@/lib/env';

/**
 * Appendix D §D.4: when any dev seam is active, say so in a way that cannot be
 * missed. You want to be physically unable to confuse dev and real.
 */
export function DevBanner() {
  if (!devOverridesActive()) return null;

  return (
    <div className="flex items-center gap-2 border-b border-sell/40 bg-sell/10 px-4 py-1.5 text-[11px] text-sell">
      <span className="font-semibold">⚠ DEV MODE</span>
      <span className="tnum truncate">{devOverrideSummary().join(' · ')}</span>
    </div>
  );
}
