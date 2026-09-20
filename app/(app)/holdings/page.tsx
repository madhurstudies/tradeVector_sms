import type { Metadata } from 'next';
import Link from 'next/link';

import { AutoRefresh } from '@/components/auto-refresh';
import { PositionsTable } from '@/components/positions/positions-table';
import { Card, EmptyState, Stat } from '@/components/ui/primitives';
import { placeOrderAction, updatePlanAction } from '@/app/(app)/trade/actions';
import { requireUser } from '@/lib/auth/session';
import { formatPaise, formatSignedPaise } from '@/lib/money';
import { getOpenPositionsView } from '@/lib/trading/open-positions';

export const metadata: Metadata = { title: 'Holdings' };

export default async function Page() {
  const user = await requireUser();
  const view = await getOpenPositionsView(user.id, 'CNC');
  const { rows, totals, marketClock, now } = view;
  const tone = (p: number) => (p > 0 ? 'profit' : p < 0 ? 'loss' : 'neutral');

  return (
    <div className="flex flex-col gap-4">
      <AutoRefresh live={marketClock.isLive(now)} />

      <Card title={`Holdings (CNC) · ${rows.length}`}>
        {rows.length === 0 ? (
          <EmptyState
            title="No holdings"
            body="Buy with product CNC from the watchlist. Delivery positions stay here until you sell them; the DP charge lands on the first sell of each scrip each day."
            action={<Link href="/watchlist" className="text-xs text-buy underline">Go to watchlist</Link>}
          />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Invested" value={formatPaise(totals.investedPaise)} />
              <Stat label="Current value" value={formatPaise(totals.currentValuePaise)} sub={`day ${formatSignedPaise(totals.dayChangePaise)}`} />
              <Stat label="P&L" value={formatSignedPaise(totals.unrealisedGrossPaise)} tone={tone(totals.unrealisedGrossPaise)} sub="before charges" />
              <Stat label="Net if sold now" value={formatSignedPaise(totals.netIfClosedNowPaise)} tone={tone(totals.netIfClosedNowPaise)} sub="after every charge, both ways" />
            </div>
            <PositionsTable view={view} product="CNC" action={placeOrderAction} planAction={updatePlanAction} />
          </>
        )}
        <p className="mt-4 border-t border-line pt-3 text-[11px] text-muted">
          Prices are delayed and marked as such. &ldquo;Net if closed now&rdquo; sells the lot at the LTP through the same fill and charge model an order uses — delivery STT both ways, exchange and SEBI fees, GST, and ₹15.34 DP on the first sell of the scrip each day. A stop or target on the row is enforced on the day&apos;s bars — the position exits on the first bar that touches it — and a split or bonus on file rescales the row on its ex-date.
        </p>
      </Card>
    </div>
  );
}
