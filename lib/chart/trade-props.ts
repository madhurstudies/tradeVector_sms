/**
 * Everything the B / S launcher needs for one scrip, gathered the same way
 * the watchlist page gathers it, so a trade started from a chart is the
 * same trade as one started from a row.
 */

import { instrumentsWithDpToday } from '@/lib/charges/dp';
import { getActiveRates } from '@/lib/charges/profile';
import type { Exchange } from '@/lib/charges/types';
import { getCashBalance } from '@/lib/db/queries/account';
import { heldQuantities } from '@/lib/db/queries/positions';
import type { InstrumentHit } from '@/lib/db/queries/instruments';
import { getMarketClock, sessionLabel } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import type { TradeWindowRequest } from '@/components/trade/trade-window-host';

export async function tradeLauncherProps(userId: string, hit: InstrumentHit): Promise<Omit<TradeWindowRequest, 'initialSide' | 'action'> & { live: boolean }> {
  const marketClock = await getMarketClock();
  const now = marketClock.now();
  const [rates, cash, held, dpToday, quotes] = await Promise.all([
    getActiveRates(userId),
    getCashBalance(userId),
    heldQuantities(userId, hit.id),
    instrumentsWithDpToday(userId, marketClock.tradingDayIST()),
    getQuotesFor([{ id: hit.id, symbol: hit.symbol, exchange: hit.exchange as Exchange }]),
  ]);
  return {
    instrument: {
      id: hit.id,
      symbol: hit.symbol,
      exchange: hit.exchange as Exchange,
      companyName: hit.companyName,
      cnc: hit.tradeable.cnc,
      mis: hit.tradeable.mis,
      reason: hit.tradeable.reason,
    },
    quote: quotes.get(hit.id) ?? null,
    rates,
    cashPaise: cash,
    held,
    dpAlreadyChargedToday: dpToday.has(hit.id),
    acceptsOrders: marketClock.acceptsOrders(now),
    sessionLabel: sessionLabel(marketClock.session(now)),
    nextOpen: marketClock.nextOpen(now),
    now,
    live: marketClock.isLive(now),
  };
}
