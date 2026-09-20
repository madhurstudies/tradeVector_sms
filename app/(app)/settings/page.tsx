import type { Metadata } from 'next';
import Link from 'next/link';

import { RefreshSelect } from '@/components/settings/refresh-select';
import { ThemeToggle } from '@/components/theme-toggle';
import { Card } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { getActiveProfile } from '@/lib/charges/profile';
import { formatIST } from '@/lib/time';

export const metadata: Metadata = { title: 'Settings' };

export default async function Page() {
  const user = await requireUser();
  const profile = await getActiveProfile(user.id);

  return (
    <div className="flex flex-col gap-4">
      <Card title="Account">
        <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-xs text-muted">Name</dt>
          <dd>{user.displayName ?? '—'}</dd>
          <dt className="text-xs text-muted">Email</dt>
          <dd>{user.email}</dd>
          <dt className="text-xs text-muted">Member since</dt>
          <dd className="tnum">{formatIST(user.createdAt, { seconds: false })}</dd>
          <dt className="text-xs text-muted">Theme</dt>
          <dd><ThemeToggle /></dd>
          <dt className="text-xs text-muted"><label htmlFor="refresh-sec">Live prices</label></dt>
          <dd>
            <RefreshSelect />
            <p className="mt-1 text-xs text-muted">How often every price on screen — watchlist, positions, holdings, orders, chart, an open trade window — re-reads the market while it is open, with no reload. Five seconds is the floor: the feed is read at most once per five seconds per scrip. Nothing polls while the market is shut or the tab is hidden. Stored in this browser, like the theme.</p>
          </dd>
        </dl>
      </Card>

      <Card title="Charges" action={<Link href="/settings/charges" className="text-[11px] text-buy hover:underline">Edit</Link>}>
        <p className="text-sm">
          Version <span className="tnum font-medium">{profile.version}</span> · {profile.name} · DP {profile.dpEnabled ? 'on' : 'off'} · slippage {profile.slippageBps} bps
        </p>
        <p className="mt-1 text-xs text-muted">Brokerage, STT, exchange and SEBI fees, stamp duty, GST, DP, slippage. Saving creates a new version; every trade keeps the one it was filled with.</p>
      </Card>

      <Card title="Corporate actions" action={<Link href="/settings/corporate-actions" className="text-[11px] text-buy hover:underline">Open</Link>}>
        <p className="text-sm">Splits, bonuses and dividends on file — from the feed for scrips you hold, or entered by hand.</p>
        <p className="mt-1 text-xs text-muted">Applied on the ex-date to every open position in the scrip, so a split never shows as a 50 % loss.</p>
      </Card>
    </div>
  );
}
