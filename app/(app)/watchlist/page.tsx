import type { Metadata } from 'next';

import { AutoRefresh } from '@/components/auto-refresh';
import { QuoteCell } from '@/components/quote-cell';
import { Badge, Card, EmptyState } from '@/components/ui/primitives';
import { WatchlistSearch } from '@/components/watchlist/search';
import type { Exchange } from '@/lib/charges/types';
import { requireUser } from '@/lib/auth/session';
import { listWatchlistItems } from '@/lib/db/queries/watchlist';
import { getMarketClock } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import { addToWatchlistAction, moveWatchlistItemAction, removeFromWatchlistAction, searchAction } from './actions';

export const metadata: Metadata = { title: 'Watchlist' };

export default async function Page() {
  const user = await requireUser();
  const [items, marketClock] = await Promise.all([listWatchlistItems(user.id), getMarketClock()]);
  const now = marketClock.now();
  const live = marketClock.isLive(now);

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
          <EmptyState title="Nothing here yet" body="Search a stock above and add it. Prices are delayed ~15 minutes and say so." />
        ) : (
          <ul className="-mx-4 -my-4 divide-y divide-line">
            {items.map((it, idx) => (
              <li key={it.itemId} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{it.instrument.symbol}</span>
                    <Badge tone={it.instrument.exchange === 'NSE' ? 'neutral' : 'closed'}>{it.instrument.exchange}</Badge>
                    {!it.tradeable.cnc ? <Badge tone="warn">not tradeable</Badge> : !it.tradeable.mis ? <Badge tone="warn">CNC only</Badge> : null}
                  </div>
                  <p className="truncate text-xs text-muted">{it.instrument.companyName}</p>
                </div>

                <QuoteCell quote={quotes.get(it.instrument.id) ?? null} now={now} />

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
          Quotes from Yahoo Finance, which documents Indian quotes as delayed; the time shown is Yahoo&apos;s exchange time for the price, not when this page loaded. Compare with your broker once to see the real lag.
          {live ? ' Refreshes every minute while this tab is visible and the market is live.' : ' The market is not live; nothing is polled.'}
        </p>
      </Card>
    </div>
  );
}
