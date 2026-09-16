import type { Metadata } from 'next';
import Link from 'next/link';

import { AutoRefresh } from '@/components/auto-refresh';
import { PositionsTable } from '@/components/positions/positions-table';
import { Card, EmptyState, Stat } from '@/components/ui/primitives';
import { placeOrderAction } from '@/app/(app)/trade/actions';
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
          {stale.length === 1 ? 'One MIS position was' : `${stale.length} MIS positions were`} opened on an earlier trading day. A real broker squares intraday off at 15:20; v0.1 does not, so close {stale.length === 1 ? 'it' : 'them'} now — the fill is at today&apos;s price, and that gap is the cost of forgetting.
        </p>
      ) : session === 'SQUAREOFF_WINDOW' ? (
        <p role="status" className="rounded-sm border border-sell/50 px-3 py-2 text-xs text-sell">
          Square-off window. Close MIS positions before 15:30 — nothing here will do it for you.
        </p>
      ) : null}

      <Card title={`Positions (MIS) · ${rows.length}`}>
        {rows.length === 0 ? (
          <EmptyState
            title="No open intraday positions"
            body="Buy with product MIS from the watchlist. Intraday positions must be closed the same day; v0.1 leaves that to you."
            action={<Link href="/watchlist" className="text-xs text-buy underline">Go to watchlist</Link>}
          />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Stat label="Unrealised P&L" value={formatSignedPaise(totals.unrealisedGrossPaise)} tone={tone(totals.unrealisedGrossPaise)} sub="before charges — what a broker app shows" />
              <Stat label="Net if closed now" value={formatSignedPaise(totals.netIfClosedNowPaise)} tone={tone(totals.netIfClosedNowPaise)} sub="after every charge, both ways" />
              <Stat label="Value at LTP" value={formatPaise(totals.currentValuePaise)} />
            </div>
            <PositionsTable view={view} product="MIS" action={placeOrderAction} />
          </>
        )}
        <p className="mt-4 border-t border-line pt-3 text-[11px] text-muted">
          Prices are delayed and marked as such. &ldquo;Net if closed now&rdquo; sells the lot at the LTP through the same fill and charge model an order uses; intraday brokerage, STT on the sell side, exchange and SEBI fees, stamp on the buy, GST. MIS is 1× in v0.1.
        </p>
      </Card>
    </div>
  );
}
