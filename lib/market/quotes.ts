/**
 * Quotes for instruments, through the `price_cache` table.
 *
 * Yahoo is an unofficial source with no SLA, and Neon compute is a budget
 * (COST §C.4): one fetch per instrument per 5 s while the market is open is
 * the ceiling — the floor of Settings → Live prices (`lib/market/refresh.ts`)
 * — and while it is closed the last price is good for hours.
 * The cache is keyed by instrument id and stores the SOURCE timestamp, so a
 * cached price is exactly as honest about its age as a fresh one.
 *
 * The fixture provider (development) bypasses the cache: a price set on the
 * /dev page must show on the next request.
 */

import { inArray, sql } from 'drizzle-orm';

import type { Exchange } from '@/lib/charges/types';
import { db } from '@/lib/db';
import { priceCache } from '@/lib/db/schema';
import { fromDb } from '@/lib/money';
import { clock } from '@/lib/time';
import { getMarketClock, getQuoteProvider } from './index';
import type { Quote, QuoteProvider } from './provider';

export interface QuoteTarget {
  id: number;
  symbol: string;
  exchange: Exchange;
}

export const CACHE_TTL_OPEN_MS = 5 * 1000;
export const CACHE_TTL_CLOSED_MS = 6 * 60 * 60 * 1000;

/** Pure. `marketOpen` covers pre-open through the square-off window. */
export function isCacheFresh(fetchedAt: Date, now: Date, marketOpen: boolean): boolean {
  const age = now.getTime() - fetchedAt.getTime();
  if (age < 0) return true; // a clock moved backwards; trust the row rather than refetch forever
  return age < (marketOpen ? CACHE_TTL_OPEN_MS : CACHE_TTL_CLOSED_MS);
}

function sqlExcluded(column: string) {
  return sql.raw(`excluded.${column}`);
}

function rowToQuote(row: typeof priceCache.$inferSelect, target: QuoteTarget): Quote {
  return {
    symbol: target.symbol,
    exchange: target.exchange,
    ltpPaise: fromDb(row.ltpPaise),
    prevClosePaise: row.prevClosePaise === null ? null : fromDb(row.prevClosePaise),
    dayOpenPaise: row.dayOpenPaise === null ? null : fromDb(row.dayOpenPaise),
    dayHighPaise: row.dayHighPaise === null ? null : fromDb(row.dayHighPaise),
    dayLowPaise: row.dayLowPaise === null ? null : fromDb(row.dayLowPaise),
    volume: row.volume,
    quoteTime: row.quoteTime,
    source: row.source,
  };
}

async function fetchByExchange(provider: QuoteProvider, targets: QuoteTarget[]): Promise<Map<number, Quote>> {
  const out = new Map<number, Quote>();
  const byExchange = new Map<Exchange, QuoteTarget[]>();
  for (const t of targets) byExchange.set(t.exchange, [...(byExchange.get(t.exchange) ?? []), t]);
  for (const [exchange, group] of byExchange) {
    const quotes = await provider.getQuotes(group.map((t) => t.symbol), exchange);
    for (const t of group) {
      const q = quotes.get(t.symbol.toUpperCase());
      if (q) out.set(t.id, q);
    }
  }
  return out;
}

export interface GetQuotesOptions {
  provider?: QuoteProvider;
  now?: Date;
  marketOpen?: boolean;
}

/**
 * Quotes keyed by instrument id. Cached rows that are still fresh are served
 * as they are; stale or missing ones are fetched and written back. A fetch
 * that fails leaves the stale row in place and returns it — an old price
 * with its true timestamp beats a blank.
 */
export async function getQuotesFor(targets: readonly QuoteTarget[], options: GetQuotesOptions = {}): Promise<Map<number, Quote>> {
  if (targets.length === 0) return new Map();
  const provider = options.provider ?? getQuoteProvider();

  if (provider.name !== 'yahoo') {
    return fetchByExchange(provider, [...targets]);
  }

  const now = options.now ?? clock.now();
  const marketOpen = options.marketOpen ?? (await getMarketClock()).isLive(now);

  const rows = await db.select().from(priceCache).where(inArray(priceCache.instrumentId, targets.map((t) => t.id)));
  const cached = new Map(rows.map((r) => [r.instrumentId, r]));

  const out = new Map<number, Quote>();
  const stale: QuoteTarget[] = [];
  for (const t of targets) {
    const row = cached.get(t.id);
    if (row && isCacheFresh(row.fetchedAt, now, marketOpen)) out.set(t.id, rowToQuote(row, t));
    else stale.push(t);
  }

  if (stale.length > 0) {
    const fresh = await fetchByExchange(provider, stale);
    if (fresh.size > 0) {
      await db
        .insert(priceCache)
        .values(
          [...fresh].map(([instrumentId, q]) => ({
            instrumentId,
            ltpPaise: q.ltpPaise,
            prevClosePaise: q.prevClosePaise,
            dayOpenPaise: q.dayOpenPaise,
            dayHighPaise: q.dayHighPaise,
            dayLowPaise: q.dayLowPaise,
            volume: q.volume,
            quoteTime: q.quoteTime,
            fetchedAt: now,
            source: q.source,
          })),
        )
        .onConflictDoUpdate({
          target: priceCache.instrumentId,
          set: {
            ltpPaise: sqlExcluded('ltp_paise'),
            prevClosePaise: sqlExcluded('prev_close_paise'),
            dayOpenPaise: sqlExcluded('day_open_paise'),
            dayHighPaise: sqlExcluded('day_high_paise'),
            dayLowPaise: sqlExcluded('day_low_paise'),
            volume: sqlExcluded('volume'),
            quoteTime: sqlExcluded('quote_time'),
            fetchedAt: now,
            source: sqlExcluded('source'),
          },
        });
    }
    for (const t of stale) {
      const q = fresh.get(t.id);
      if (q) out.set(t.id, q);
      else {
        const row = cached.get(t.id);
        if (row) out.set(t.id, rowToQuote(row, t)); // stale, but honest about it
      }
    }
  }
  return out;
}
