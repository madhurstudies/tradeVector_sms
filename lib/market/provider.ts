/**
 * Seam 2 — market data (Appendix C §C.8, Appendix D §D.3).
 *
 * Yahoo Finance is an unofficial dependency with no SLA. Every quote in the
 * app goes through this interface so that replacing the source is a one-file
 * change rather than a rewrite. Nothing outside `lib/market/` may call Yahoo.
 *
 * The implementations land in week 2 of the sprint; the interface exists from
 * commit one, which is the point.
 */

import type { Exchange } from '@/lib/charges/types';
import type { Paise } from '@/lib/money';
import type { Timeframe } from './timeframes';

export interface Quote {
  symbol: string;
  exchange: Exchange;
  ltpPaise: Paise;
  prevClosePaise: Paise | null;
  dayOpenPaise: Paise | null;
  dayHighPaise: Paise | null;
  dayLowPaise: Paise | null;
  volume: number | null;
  /** Source timestamp, NOT fetch time. Rendered next to every price. */
  quoteTime: Date;
  source: string;
}

export interface Candle {
  start: Date;
  openPaise: Paise;
  highPaise: Paise;
  lowPaise: Paise;
  closePaise: Paise;
  volume: number;
}

export interface QuoteProvider {
  readonly name: string;
  /** `exchange` defaults to NSE. Fixture providers ignore it; Yahoo needs it for the `.NS`/`.BO` suffix. */
  getQuote(symbol: string, exchange?: Exchange): Promise<Quote | null>;
  /** Keyed by upper-cased symbol. One exchange per call; group a mixed list by exchange. */
  getQuotes(symbols: string[], exchange?: Exchange): Promise<Map<string, Quote>>;
  /**
   * Bars for the chart, oldest first, for one timeframe of the menu in
   * `./timeframes`. Empty when the source has nothing — a chart with no
   * bars is a state the UI renders, not an exception. Never persisted: the
   * chart asks each time, and the database holds no candles (deployment.md
   * §4, the 0.5 GB cap).
   */
  getCandles(symbol: string, exchange: Exchange, timeframe: Timeframe): Promise<Candle[]>;
}

/**
 * How stale a quote is, in seconds. The UI never presents a price without
 * this — Charter §3: never let delayed data look live.
 */
export function quoteAgeSeconds(quote: Quote, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - quote.quoteTime.getTime()) / 1000));
}
