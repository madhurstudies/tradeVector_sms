import type { Metadata } from 'next';
import Link from 'next/link';

import { AutoRefresh } from '@/components/auto-refresh';
import { PositionsTable } from '@/components/positions/positions-table';
import { Card, EmptyState, Stat } from '@/components/ui/primitives';
import { placeOrderAction, updatePlanAction } from '@/app/(app)/trade/actions';
import { requireUser } from '@/lib/auth/session';
import { formatPaise, formatSignedPaise } from '@/lib/money';
import { getOpenPositionsView } from '@/lib/trading/open-positions';

export const metadata: Metadata = { title: 'Positions' };

export default async function Page() {
  const user = await requireUser();
  const view = await getOpenPositionsView(user.id, 'MIS');
  const { rows, totals, marketClock, now } = view;
  const session = marketClock.session(now);
  const stale = rows.filter((r) => r.staleIntraday);
  const tone = (p: number) => (p > 0 ? 'profit' : p < 0 ? 'loss' : 'neutral');

  return (
    <div className="flex flex-col gap-4">
      <AutoRefresh live={marketClock.isLive(now)} />

      {stale.length > 0 ? (
        <p role="alert" className="rounded-sm border border-sell/50 px-3 py-2 text-xs text-sell">
          {stale.length === 1 ? 'One MIS position was' : `${stale.length} MIS positions were`} opened on an earlier trading day. The broker squares intraday off at 15:20; the 15:40 job does the same here — at that day&apos;s 15:20 price, plus the ₹50 + GST penalty — as soon as it has that day&apos;s bars. Still open means that day&apos;s bars were not in the feed yet; every page you open during the session retries it, and so does the next job run. Or close {stale.length === 1 ? 'it' : 'them'} yourself now, at today&apos;s price.
        </p>
      ) : session === 'SQUAREOFF_WINDOW' ? (
        <p role="status" className="rounded-sm border border-sell/50 px-3 py-2 text-xs text-sell">
          Square-off window. Anything still open at 15:30 is squared off at the 15:20 price with the broker&apos;s ₹50 + GST penalty — close it yourself to skip the penalty.
        </p>
      ) : null}

      <Card title={`Positions (MIS) · ${rows.length}`}>
        {rows.length === 0 ? (
          <EmptyState
            title="No open intraday positions"
            body="Buy with product MIS from the watchlist. Intraday positions must be closed the same day; anything left at 15:30 is squared off at the 15:20 price with the broker's ₹50 + GST penalty."
            action={<Link href="/watchlist" className="text-xs text-buy underline">Go to watchlist</Link>}
          />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Stat label="Unrealised P&L" value={formatSignedPaise(totals.unrealisedGrossPaise)} tone={tone(totals.unrealisedGrossPaise)} sub="before charges — what a broker app shows" />
              <Stat label="Net if closed now" value={formatSignedPaise(totals.netIfClosedNowPaise)} tone={tone(totals.netIfClosedNowPaise)} sub="after every charge, both ways" />
              <Stat label="Value at LTP" value={formatPaise(totals.currentValuePaise)} />
            </div>
            <PositionsTable view={view} product="MIS" action={placeOrderAction} planAction={updatePlanAction} />
          </>
        )}
        <p className="mt-4 border-t border-line pt-3 text-[11px] text-muted">
          Prices are delayed and marked as such. &ldquo;Net if closed now&rdquo; sells the lot at the LTP through the same fill and charge model an order uses; intraday brokerage, STT on the sell side, exchange and SEBI fees, stamp on the buy, GST. MIS is 1× in v0.1. A stop or target on the row is enforced on the day&apos;s bars: the position exits on the first bar that touches it, whether or not you are looking.
        </p>
      </Card>
    </div>
  );
}
