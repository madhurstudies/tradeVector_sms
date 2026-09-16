/**
 * The provider every test uses. Deterministic, offline, no network.
 */

import type { Exchange } from '@/lib/charges/types';
import type { Paise } from '@/lib/money';
import type { Candle, Quote, QuoteProvider } from './provider';
import { syntheticCandles } from './synthetic-candles';
import type { Timeframe } from './timeframes';

export class FixtureProvider implements QuoteProvider {
  readonly name = 'fixture';

  constructor(
    private readonly quotes: Map<string, Quote> = new Map(),
    private readonly candles: Map<string, Candle[]> = new Map(),
  ) {}

  setQuote(symbol: string, quote: Quote): void {
    this.quotes.set(symbol.toUpperCase(), quote);
  }

  setCandles(symbol: string, timeframeId: Timeframe['id'], candles: Candle[]): void {
    this.candles.set(`${symbol.toUpperCase()}:${timeframeId}`, candles);
  }

  /**
   * Move just the LTP of a symbol that already has a quote (Appendix D §D.3):
   *
   *   quotes.setPrice('RELIANCE', 122_500);   // breach the stop loss
   *
   * Throws if there is no quote to move — a silent no-op here would make a
   * test pass for the wrong reason.
   */
  setPrice(symbol: string, ltpPaise: Paise): void {
    const key = symbol.toUpperCase();
    const existing = this.quotes.get(key);
    if (!existing) throw new Error(`No fixture quote for ${key}; call setQuote first`);
    this.quotes.set(key, { ...existing, ltpPaise });
  }

  async getQuote(symbol: string): Promise<Quote | null> {
    return this.quotes.get(symbol.toUpperCase()) ?? null;
  }

  async getQuotes(symbols: string[]): Promise<Map<string, Quote>> {
    const out = new Map<string, Quote>();
    for (const s of symbols) {
      const q = this.quotes.get(s.toUpperCase());
      if (q) out.set(s.toUpperCase(), q);
    }
    return out;
  }

  /**
   * Bars a test pinned with `setCandles(symbol, timeframeId, …)`, else a
   * deterministic synthetic walk ending at the symbol's quote (so the chart
   * always has a picture), else nothing when there is no quote either.
   */
  async getCandles(symbol: string, _exchange: Exchange, timeframe: Timeframe): Promise<Candle[]> {
    const key = symbol.toUpperCase();
    const pinned = this.candles.get(`${key}:${timeframe.id}`);
    if (pinned) return pinned;
    const quote = this.quotes.get(key);
    if (!quote) return [];
    return syntheticCandles({ symbol: key, timeframe, ltpPaise: quote.ltpPaise, end: quote.quoteTime });
  }
}
