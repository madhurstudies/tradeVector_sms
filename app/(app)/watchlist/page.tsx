import type { Metadata } from 'next';
import Link from 'next/link';

import { AutoRefresh } from '@/components/auto-refresh';
import { ChartLink } from '@/components/chart/chart-link';
import { QuoteCell } from '@/components/quote-cell';
import { TradeLauncher } from '@/components/trade/trade-launcher';
import { Badge, Card, EmptyState } from '@/components/ui/primitives';
import { WatchlistSearch } from '@/components/watchlist/search';
import { placeOrderAction } from '@/app/(app)/trade/actions';
import type { Exchange } from '@/lib/charges/types';
import { instrumentsWithDpToday } from '@/lib/charges/dp';
import { getActiveRates } from '@/lib/charges/profile';
import { requireUser } from '@/lib/auth/session';
import { getCashBalance } from '@/lib/db/queries/account';
import { openQuantitiesByInstrument } from '@/lib/db/queries/positions';
import { listWatchlistItems } from '@/lib/db/queries/watchlist';
import { getMarketClock, sessionLabel } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import { addToWatchlistAction, moveWatchlistItemAction, removeFromWatchlistAction, searchAction } from './actions';

export const metadata: Metadata = { title: 'Watchlist' };

export default async function Page() {
  const user = await requireUser();
  const [items, marketClock, rates, cash, held] = await Promise.all([
    listWatchlistItems(user.id),
    getMarketClock(),
    getActiveRates(user.id),
    getCashBalance(user.id),
    openQuantitiesByInstrument(user.id),
  ]);
  const now = marketClock.now();
  const live = marketClock.isLive(now);
  const acceptsOrders = marketClock.acceptsOrders(now);
  const nextOpen = marketClock.nextOpen(now);
  const session = sessionLabel(marketClock.session(now));
  const dpToday = await instrumentsWithDpToday(user.id, marketClock.tradingDayIST());

  const quotes = await getQuotesFor(
    items.map((it) => ({ id: it.instrument.id, symbol: it.instrument.symbol, exchange: it.instrument.exchange as Exchange })),
  );

  return (
    <div className="flex flex-col gap-4">
      <AutoRefresh live={live} />

      <Card title="Add to watchlist">
        <WatchlistSearch search={searchAction} add={addToWatchlistAction} watched={items.map((it) => it.instrument.id)} />
      </Card>

      <Card title={`Watchlist 1 · ${items.length}`}>
        {items.length === 0 ? (
          <EmptyState title="Nothing here yet" body="Search a stock above and add it. Every price carries its source time." />
        ) : (
          <ul className="-mx-4 -my-4 divide-y divide-line">
            {items.map((it, idx) => (
              <li key={it.itemId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                <div className="min-w-[9rem] flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{it.instrument.symbol}</span>
                    <Badge tone={it.instrument.exchange === 'NSE' ? 'neutral' : 'closed'}>{it.instrument.exchange}</Badge>
                    {!it.tradeable.cnc ? <Badge tone="warn">not tradeable</Badge> : !it.tradeable.mis ? <Badge tone="warn">CNC only</Badge> : null}
                  </div>
                  <p className="truncate text-xs text-muted">{it.instrument.companyName}</p>
                </div>

                <QuoteCell quote={quotes.get(it.instrument.id) ?? null} now={now} />

                <ChartLink instrumentId={it.instrument.id} symbol={it.instrument.symbol} />

                <TradeLauncher
                  instrument={{
                    id: it.instrument.id,
                    symbol: it.instrument.symbol,
                    exchange: it.instrument.exchange as Exchange,
                    companyName: it.instrument.companyName,
                    cnc: it.tradeable.cnc,
                    mis: it.tradeable.mis,
                    reason: it.tradeable.reason,
                  }}
                  quote={quotes.get(it.instrument.id) ?? null}
                  rates={rates}
                  cashPaise={cash}
                  held={held.get(it.instrument.id) ?? { CNC: 0, MIS: 0 }}
                  dpAlreadyChargedToday={dpToday.has(it.instrument.id)}
                  acceptsOrders={acceptsOrders}
                  sessionLabel={session}
                  nextOpen={nextOpen}
                  now={now}
                  action={placeOrderAction}
                />

                <div className="flex flex-col gap-1">
                  <form action={moveWatchlistItemAction} className="flex gap-1">
                    <input type="hidden" name="itemId" value={it.itemId} />
                    <button type="submit" name="direction" value="up" disabled={idx === 0} aria-label={`Move ${it.instrument.symbol} up`} className="h-6 w-6 rounded-sm border border-line text-xs disabled:opacity-30">↑</button>
                    <button type="submit" name="direction" value="down" disabled={idx === items.length - 1} aria-label={`Move ${it.instrument.symbol} down`} className="h-6 w-6 rounded-sm border border-line text-xs disabled:opacity-30">↓</button>
                  </form>
                  <form action={removeFromWatchlistAction}>
                    <input type="hidden" name="itemId" value={it.itemId} />
                    <button type="submit" aria-label={`Remove ${it.instrument.symbol}`} className="h-6 w-full rounded-sm border border-line text-[11px] text-muted hover:text-loss">remove</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 border-t border-line pt-3 text-[11px] text-muted">
          Quotes from Yahoo Finance; the time shown is Yahoo&apos;s exchange time for the price, not when this page loaded, and the badge appears when it falls more than two minutes behind. Compare with your broker once to see the real lag.
          {live ? (
            <>
              {' '}Refreshes on the cadence set under <Link href="/settings" className="underline">Settings → Live prices</Link> while this tab is visible and the market is live.
            </>
          ) : (
            ' The market is not live; nothing is polled.'
          )}
        </p>
      </Card>
    </div>
  );
}
