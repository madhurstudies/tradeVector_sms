/**
 * Everything the Positions and Holdings screens need for one user, marked to
 * the cached price. One query per table, one quote fetch, no per-row I/O.
 */

import { instrumentsWithDpToday } from '@/lib/charges/dp';
import { getActiveRates } from '@/lib/charges/profile';
import type { ChargeRates, Exchange, Product } from '@/lib/charges/types';
import { getCashBalance } from '@/lib/db/queries/account';
import { instrumentsWithActionBetween } from '@/lib/db/queries/corporate-actions';
import { listOpenPositions, type OpenPositionRow } from '@/lib/db/queries/positions';
import { getMarketClock } from '@/lib/market';
import { tradeability, type Tradeability } from '@/lib/market/instrument-master';
import type { MarketClock } from '@/lib/market/market-clock';
import type { Quote } from '@/lib/market/provider';
import { getQuotesFor } from '@/lib/market/quotes';
import { ZERO, add, fromDb, type Paise } from '@/lib/money';
import { istDateKey, istDayStart } from '@/lib/time/ist';
import { overnightGapBps, looksLikeCorporateAction } from './corporate-actions';
import { markPosition, type PositionMark } from './mark';

export interface MarkedPosition extends OpenPositionRow {
  quote: Quote | null;
  mark: PositionMark | null;
  tradeable: Tradeability;
  dpAlreadyChargedToday: boolean;
  /** An MIS position opened on an earlier trading day — the square-off has not caught up with it. */
  staleIntraday: boolean;
  /** Charter §6: the scrip gapped ≥ 25 % overnight with no action on file this week — a split or bonus until proven otherwise. The gap in bps, else null. */
  gapSuspectBps: number | null;
}

export interface OpenPositionsView {
  rows: MarkedPosition[];
  totals: {
    investedPaise: Paise;
    currentValuePaise: Paise;
    unrealisedGrossPaise: Paise;
    netIfClosedNowPaise: Paise;
    dayChangePaise: Paise;
    /** False when any row has no quote — the totals then cover only the priced rows. */
    complete: boolean;
  };
  rates: ChargeRates;
  cashPaise: Paise;
  marketClock: MarketClock;
  now: Date;
}

export async function getOpenPositionsView(userId: string, product: Product): Promise<OpenPositionsView> {
  const [positions, marketClock, rates, cashPaise] = await Promise.all([
    listOpenPositions(userId, product),
    getMarketClock(),
    getActiveRates(userId),
    getCashBalance(userId),
  ]);
  const now = marketClock.now();
  const today = marketClock.tradingDayIST();
  // A gap with a split or bonus on file this week is explained, not suspicious.
  const weekAgo = istDateKey(new Date(istDayStart(today).getTime() - 7 * 86_400_000));
  const [quotes, dpToday, explained] = await Promise.all([
    getQuotesFor(positions.map((p) => ({ id: p.instrument.id, symbol: p.instrument.symbol, exchange: p.instrument.exchange as Exchange }))),
    instrumentsWithDpToday(userId, today),
    instrumentsWithActionBetween(positions.map((p) => p.instrument.id), weekAgo, today),
  ]);

  const totals = { investedPaise: ZERO, currentValuePaise: ZERO, unrealisedGrossPaise: ZERO, netIfClosedNowPaise: ZERO, dayChangePaise: ZERO, complete: true };
  const rows: MarkedPosition[] = positions.map((row) => {
    const quote = quotes.get(row.instrument.id) ?? null;
    const dpAlreadyChargedToday = dpToday.has(row.instrument.id);
    const mark = quote
      ? markPosition(
          {
            quantity: row.position.quantity,
            avgEntryPaise: fromDb(row.position.avgEntryPaise),
            totalChargesPaise: fromDb(row.position.totalChargesPaise),
            product: row.position.product as Product,
            exchange: row.instrument.exchange as Exchange,
            plannedSlPaise: row.position.plannedSlPaise === null ? null : fromDb(row.position.plannedSlPaise),
            plannedTargetPaise: row.position.plannedTargetPaise === null ? null : fromDb(row.position.plannedTargetPaise),
          },
          quote,
          rates,
          dpAlreadyChargedToday,
        )
      : null;
    if (mark) {
      totals.investedPaise = add(totals.investedPaise, mark.investedPaise);
      totals.currentValuePaise = add(totals.currentValuePaise, mark.currentValuePaise);
      totals.unrealisedGrossPaise = add(totals.unrealisedGrossPaise, mark.unrealisedGrossPaise);
      totals.netIfClosedNowPaise = add(totals.netIfClosedNowPaise, mark.netIfClosedNowPaise);
      totals.dayChangePaise = add(totals.dayChangePaise, mark.dayChangePaise ?? ZERO);
    } else {
      totals.complete = false;
    }
    return {
      ...row,
      quote,
      mark,
      tradeable: tradeability(row.instrument.exchange as Exchange, row.instrument.series ?? ''),
      dpAlreadyChargedToday,
      staleIntraday: row.position.product === 'MIS' && istDateKey(row.position.openedAt) < today,
      gapSuspectBps: quote && !explained.has(row.instrument.id) && looksLikeCorporateAction(quote) ? overnightGapBps(quote) : null,
    };
  });

  return { rows, totals, rates, cashPaise, marketClock, now };
}
