/**
 * Market-layer wiring.
 */

import { db } from '@/lib/db';
import { marketHolidays } from '@/lib/db/schema';
import { DevQuoteProvider } from '@/lib/dev/quote-provider';
import { getDevState } from '@/lib/dev/state';
import { env } from '@/lib/env';
import { clock } from '@/lib/time';
import { MarketClock } from './market-clock';
import type { QuoteProvider } from './provider';
import { YahooProvider } from './yahoo';

let cached: { clock: MarketClock; loadedAt: number } | null = null;
const HOLIDAY_TTL_MS = 60 * 60 * 1000; // an hour; the list changes annually

/** Drop the cached holiday set — after a reseed, so the dev tools see the new table at once. */
export function invalidateMarketClock(): void {
  cached = null;
}

/**
 * The app's MarketClock, with holidays loaded from the database.
 *
 * The holiday set is cached in module scope because it changes once a year and
 * a warm serverless instance should not re-read it on every request — on Neon's
 * free tier, an avoided query is an avoided compute wake-up.
 */
export async function getMarketClock(): Promise<MarketClock> {
  const now = clock.now().getTime();

  if (cached && now - cached.loadedAt < HOLIDAY_TTL_MS) {
    return cached.clock;
  }

  let holidays: ReadonlySet<string>;
  try {
    const rows = await db.select({ d: marketHolidays.holidayDate }).from(marketHolidays);
    holidays = new Set(rows.map((r) => r.d));
  } catch (error) {
    // A missing holiday table must not take the whole app down; the worst case
    // is that a holiday reads as a normal session until the table is seeded.
    console.error('[market] could not load holidays, continuing without them', error);
    holidays = new Set();
  }

  const marketClock = new MarketClock(clock, holidays);
  cached = { clock: marketClock, loadedAt: now };
  return marketClock;
}

/**
 * The app's QuoteProvider.
 *
 * Production: `YahooProvider`, always. Development: prices from the dev-tools
 * state (`lib/dev/quote-provider.ts`), settable from the /dev page — unless
 * the dev tools switch the source to `yahoo`, which is how real quotes are
 * checked locally. `replay` is month 2 and falls back to the fixture.
 *
 * Callers wanting cached quotes for instruments go through `getQuotesFor()`
 * in `./quotes`; this is the raw source beneath it.
 */
export function getQuoteProvider(): QuoteProvider {
  if (env.isProduction) return yahooSingleton();
  if (getDevState().provider === 'yahoo') return yahooSingleton();
  return new DevQuoteProvider();
}

let yahoo: YahooProvider | null = null;
function yahooSingleton(): YahooProvider {
  yahoo ??= new YahooProvider();
  return yahoo;
}

export { MarketClock, sessionLabel, type Session } from './market-clock';
export * from './provider';
