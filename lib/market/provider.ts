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

/** A split, bonus or dividend as the source reports it (Charter §6). Ratios as the exchange words them. */
export interface CorporateEvent {
  actionType: 'SPLIT' | 'BONUS' | 'DIVIDEND';
  /** IST 'YYYY-MM-DD'. */
  exDate: string;
  ratioFrom?: number;
  ratioTo?: number;
  amountPaise?: Paise;
}

export interface QuoteProvider {
  readonly name: string;
  /**
   * True when bars are cheap and derived from mutable local state (the dev
   * fixture's prices, settable from /dev under a frozen clock): the
   * in-memory candle cache is bypassed so a price change is seen at once.
   */
  readonly uncachedCandles?: boolean;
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
  /** Recent splits and dividends, when the source has them. Fixtures have none. */
  getCorporateEvents?(symbol: string, exchange: Exchange): Promise<CorporateEvent[]>;
}

/**
 * How stale a quote is, in seconds. The UI never presents a price without
 * this — Charter §3: never let delayed data look live.
 */
export function quoteAgeSeconds(quote: Quote, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - quote.quoteTime.getTime()) / 1000));
}

/**
 * A quote older than this wears the DELAYED badge. Measured on production,
 * 17 Sep 2026: Yahoo's NSE quote time trails the wall clock by seconds, not
 * the 15 minutes the charter assumed (docs/DECISIONS.md) — so the badge now
 * says what the timestamp says, and appears when the feed falls behind.
 */
export const DELAYED_AFTER_SEC = 120;

export function isDelayed(quote: Quote, now: Date): boolean {
  return quoteAgeSeconds(quote, now) > DELAYED_AFTER_SEC;
}
