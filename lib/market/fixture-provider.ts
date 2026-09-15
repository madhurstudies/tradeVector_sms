/**
 * The provider every test uses. Deterministic, offline, no network.
 */

import type { Paise } from '@/lib/money';
import type { Candle, Quote, QuoteProvider } from './provider';

export class FixtureProvider implements QuoteProvider {
  readonly name = 'fixture';

  constructor(
    private readonly quotes: Map<string, Quote> = new Map(),
    private readonly candles: Map<string, Candle[]> = new Map(),
  ) {}

  setQuote(symbol: string, quote: Quote): void {
    this.quotes.set(symbol.toUpperCase(), quote);
  }

  setCandles(symbol: string, candles: Candle[]): void {
    this.candles.set(symbol.toUpperCase(), candles);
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

  async getCandles(symbol: string, from: Date, to: Date): Promise<Candle[]> {
    const all = this.candles.get(symbol.toUpperCase()) ?? [];
    return all.filter((c) => c.start >= from && c.start <= to);
  }
}
