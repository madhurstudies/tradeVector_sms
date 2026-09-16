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
import { rupeesToPaise, type Paise } from '@/lib/money';
import { encodeYahooSymbol } from './instrument-master';
import type { Candle, Quote, QuoteProvider } from './provider';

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

interface ChartResponse {
  chart?: {
    result?: Array<{
      meta?: ChartMeta;
      indicators?: { quote?: Array<{ open?: Array<number | null> }> };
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

  /** Candle reconstruction is month 2 (Charter §3, option C). */
  async getCandles(): Promise<Candle[]> {
    return [];
  }
}
