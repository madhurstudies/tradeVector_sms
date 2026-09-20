/**
 * YahooProvider — the production QuoteProvider (Charter §3, option A).
 *
 * One endpoint, `v8/finance/chart/<SYMBOL>.NS|.BO?range=1d&interval=1d`,
 * which needs no cookie or crumb (the `v7/finance/quote` endpoint does, and
 * is avoided). The response's `meta` carries the delayed last price and —
 * the part that matters — `regularMarketTime`, the exchange time of that
 * price. That timestamp, not the fetch time, becomes `Quote.quoteTime` and is
 * what the DELAYED badge shows. Charter §3: never let delayed data look live.
 *
 * Nothing outside `lib/market/` may import this file (CLAUDE.md).
 *
 * Only `parseYahooChart` knows the response shape; it is pure and tested on
 * captured fixtures. Network errors and unknown symbols both resolve to
 * `null` — a missing price is a state the UI renders, not an exception.
 */

import type { Exchange } from '@/lib/charges/types';
import { max, min, rupeesToPaise, type Paise } from '@/lib/money';
import { encodeYahooSymbol } from './instrument-master';
import { istDateKey } from '@/lib/time/ist';
import type { Candle, CorporateEvent, Quote, QuoteProvider } from './provider';
import type { Timeframe } from './timeframes';

const SUFFIX: Record<Exchange, string> = { NSE: '.NS', BSE: '.BO' };
const BASE = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const USER_AGENT = 'Mozilla/5.0 (TradeVector personal paper-trading tool)';

export function toYahooSymbol(symbol: string, exchange: Exchange): string {
  return `${symbol.toUpperCase()}${SUFFIX[exchange]}`;
}

interface ChartMeta {
  symbol?: string;
  currency?: string;
  regularMarketPrice?: number | null;
  regularMarketTime?: number | null;
  chartPreviousClose?: number | null;
  previousClose?: number | null;
  regularMarketDayHigh?: number | null;
  regularMarketDayLow?: number | null;
  regularMarketVolume?: number | null;
  regularMarketOpen?: number | null;
}

interface ChartQuoteArrays {
  open?: Array<number | null>;
  high?: Array<number | null>;
  low?: Array<number | null>;
  close?: Array<number | null>;
  volume?: Array<number | null>;
}

interface ChartEvents {
  splits?: Record<string, { date?: number; numerator?: number; denominator?: number; splitRatio?: string }>;
  dividends?: Record<string, { date?: number; amount?: number }>;
}

interface ChartResponse {
  chart?: {
    result?: Array<{
      meta?: ChartMeta;
      timestamp?: number[];
      indicators?: { quote?: ChartQuoteArrays[] };
      events?: ChartEvents;
    }> | null;
    error?: { code?: string; description?: string } | null;
  };
}

function money(value: number | null | undefined): Paise | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? rupeesToPaise(value) : null;
}

/** The response body → a Quote, or null when Yahoo has no usable price. Pure. */
export function parseYahooChart(body: unknown, symbol: string, exchange: Exchange): Quote | null {
  const result = (body as ChartResponse)?.chart?.result?.[0];
  const meta = result?.meta;
  if (!meta) return null;
  if (meta.currency && meta.currency !== 'INR') return null;

  const ltp = money(meta.regularMarketPrice);
  const t = meta.regularMarketTime;
  if (ltp === null || typeof t !== 'number' || t <= 0) return null;

  const open = result?.indicators?.quote?.[0]?.open?.[0];

  return {
    symbol: symbol.toUpperCase(),
    exchange,
    ltpPaise: ltp,
    prevClosePaise: money(meta.chartPreviousClose ?? meta.previousClose),
    dayOpenPaise: money(meta.regularMarketOpen ?? open),
    dayHighPaise: money(meta.regularMarketDayHigh),
    dayLowPaise: money(meta.regularMarketDayLow),
    volume: typeof meta.regularMarketVolume === 'number' ? Math.trunc(meta.regularMarketVolume) : null,
    quoteTime: new Date(t * 1000),
    source: 'yahoo',
  };
}

/**
 * The response body → bars, oldest first. Pure. Yahoo pads intraday series
 * with null rows for minutes that saw no trade and sometimes appends a
 * partial "current" bar; a bar missing any of its four prices is dropped,
 * and bars are de-duplicated and sorted so the chart library never sees
 * out-of-order times (which it rejects with an exception).
 */
export function parseYahooCandles(body: unknown): Candle[] {
  const result = (body as ChartResponse)?.chart?.result?.[0];
  const ts = result?.timestamp;
  const q = result?.indicators?.quote?.[0];
  if (!result || !Array.isArray(ts) || !q) return [];
  if (result.meta?.currency && result.meta.currency !== 'INR') return [];
  const byTime = new Map<number, Candle>();
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const o = money(q.open?.[i]);
    const h = money(q.high?.[i]);
    const l = money(q.low?.[i]);
    const c = money(q.close?.[i]);
    if (typeof t !== 'number' || t <= 0 || o === null || h === null || l === null || c === null) continue;
    const v = q.volume?.[i];
    // A bar whose high or low sits inside its own body is a feed glitch; widen it so the candle draws.
    const bodyTop = max(o, c);
    const bodyBottom = min(o, c);
    byTime.set(t, {
      start: new Date(t * 1000),
      openPaise: o,
      highPaise: max(h, bodyTop),
      lowPaise: min(l, bodyBottom),
      closePaise: c,
      volume: typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0,
    });
  }
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
}

/**
 * The `events` block of a chart response → corporate events. Yahoo words a
 * split as numerator:denominator with numerator the new share count
 * ("5:1" for one share becoming five), which is the exchange's `1:5`; a
 * bonus arrives as a split too (a 1:1 bonus is a 2:1 split), so it is
 * recorded as a SPLIT with the equivalent ratio. Dividends are per share.
 */
export function parseYahooEvents(body: unknown): CorporateEvent[] {
  const events = (body as ChartResponse)?.chart?.result?.[0]?.events;
  if (!events) return [];
  const out: CorporateEvent[] = [];
  for (const s of Object.values(events.splits ?? {})) {
    if (typeof s.date !== 'number' || typeof s.numerator !== 'number' || typeof s.denominator !== 'number') continue;
    if (s.numerator <= 0 || s.denominator <= 0 || s.numerator === s.denominator) continue;
    out.push({ actionType: 'SPLIT', exDate: istDateKey(new Date(s.date * 1000)), ratioFrom: s.denominator, ratioTo: s.numerator });
  }
  for (const d of Object.values(events.dividends ?? {})) {
    if (typeof d.date !== 'number' || typeof d.amount !== 'number' || !(d.amount > 0)) continue;
    out.push({ actionType: 'DIVIDEND', exDate: istDateKey(new Date(d.date * 1000)), amountPaise: rupeesToPaise(d.amount) });
  }
  return out.sort((a, b) => a.exDate.localeCompare(b.exDate));
}

export interface YahooProviderOptions {
  /** Injected for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class YahooProvider implements QuoteProvider {
  readonly name = 'yahoo';
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: YahooProviderOptions = {}) {
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
  }

  async getQuote(symbol: string, exchange: Exchange = 'NSE'): Promise<Quote | null> {
    const url = `${BASE}${encodeYahooSymbol(toYahooSymbol(symbol, exchange))}?range=1d&interval=1d`;
    try {
      const res = await this.fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res.ok) return null; // 404 = unknown/delisted symbol; 429 = back off — both render as "no quote"
      return parseYahooChart(await res.json(), symbol, exchange);
    } catch (error) {
      console.error(`[yahoo] ${symbol}${SUFFIX[exchange]} failed`, error instanceof Error ? error.message : error);
      return null;
    }
  }

  /** Yahoo has no batch endpoint we can use without a crumb; a small watchlist is a handful of parallel calls. */
  async getQuotes(symbols: string[], exchange: Exchange = 'NSE'): Promise<Map<string, Quote>> {
    const out = new Map<string, Quote>();
    const unique = [...new Set(symbols.map((s) => s.toUpperCase()))];
    const results = await Promise.all(unique.map((s) => this.getQuote(s, exchange)));
    results.forEach((q, i) => {
      if (q) out.set(unique[i]!, q);
    });
    return out;
  }

  /**
   * Three months of daily bars with `events=div,splits` — the chart endpoint
   * again, nothing else. A failed call throws: "no events" and "could not
   * ask" must stay distinct, or a 429 at the open would be remembered as
   * "no split today" by `appGetEvents` for the rest of the day.
   */
  async getCorporateEvents(symbol: string, exchange: Exchange): Promise<CorporateEvent[]> {
    const url = `${BASE}${encodeYahooSymbol(toYahooSymbol(symbol, exchange))}?range=3mo&interval=1d&events=div%2Csplits`;
    const res = await this.fetchImpl(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`events ${symbol}${SUFFIX[exchange]}: HTTP ${res.status}`);
    return parseYahooEvents(await res.json());
  }

  /** One request per timeframe, `?range=…&interval=…`, the same endpoint as the quote. Nothing is stored. */
  async getCandles(symbol: string, exchange: Exchange, timeframe: Timeframe): Promise<Candle[]> {
    const url = `${BASE}${encodeYahooSymbol(toYahooSymbol(symbol, exchange))}?range=${timeframe.range}&interval=${timeframe.interval}`;
    try {
      const res = await this.fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res.ok) return [];
      return parseYahooCandles(await res.json());
    } catch (error) {
      console.error(`[yahoo] candles ${symbol}${SUFFIX[exchange]} ${timeframe.id} failed`, error instanceof Error ? error.message : error);
      return [];
    }
  }
}
