/**
 * The development QuoteProvider: prices come from the dev-tools state file.
 *
 * Unlike the test-suite `FixtureProvider` (an in-memory map a test owns), this
 * one reads the state on every call, so a price set from the /dev page or the
 * JSON API is visible to the very next request — in any server chunk, in any
 * process — with nothing held in module scope.
 *
 * `quoteTime` defaults to "now minus 15 minutes" to mimic Yahoo's delay, so
 * the delayed-data badge in the UI behaves exactly as it will in production.
 * A scenario can pin an explicit `quoteTime` to test stale-timestamp handling.
 */

import { getDevState } from '@/lib/dev/state';
import type { Candle, Quote, QuoteProvider } from '@/lib/market/provider';
import { paise } from '@/lib/money';
import { clock } from '@/lib/time';

const SIMULATED_DELAY_MS = 15 * 60 * 1000;

export class DevQuoteProvider implements QuoteProvider {
  readonly name = 'fixture';

  async getQuote(symbol: string): Promise<Quote | null> {
    const key = symbol.toUpperCase();
    const q = getDevState().quotes[key];
    if (!q) return null;

    return {
      symbol: key,
      exchange: 'NSE',
      ltpPaise: paise(q.ltpPaise),
      prevClosePaise: paise(q.prevClosePaise),
      dayOpenPaise: paise(q.prevClosePaise),
      dayHighPaise: paise(Math.max(q.ltpPaise, q.prevClosePaise)),
      dayLowPaise: paise(Math.min(q.ltpPaise, q.prevClosePaise)),
      volume: null,
      quoteTime: q.quoteTime
        ? new Date(q.quoteTime)
        : new Date(clock.now().getTime() - SIMULATED_DELAY_MS),
      source: 'fixture',
    };
  }

  async getQuotes(symbols: string[]): Promise<Map<string, Quote>> {
    const out = new Map<string, Quote>();
    for (const s of symbols) {
      const q = await this.getQuote(s);
      if (q) out.set(s.toUpperCase(), q);
    }
    return out;
  }

  /** No candle history in the fixture. Candle reconstruction is month 2. */
  async getCandles(): Promise<Candle[]> {
    return [];
  }
}
