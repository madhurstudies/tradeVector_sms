/**
 * Bars for one instrument and timeframe through the short in-memory cache
 * (`lib/chart/candle-cache.ts`): the chart, the stop/target evaluation and
 * the square-off all ask here, so one session's bars are fetched once per
 * instance and never written to the database.
 */

import { cacheKey, readCandleCache, writeCandleCache } from '@/lib/chart/candle-cache';
import type { Exchange } from '@/lib/charges/types';
import { istDateKey } from '@/lib/time/ist';
import type { Candle, QuoteProvider } from './provider';
import { TIMEFRAMES, type Timeframe } from './timeframes';

export interface CandleDeps {
  provider: QuoteProvider;
  now: Date;
  live: boolean;
}

export async function getCandlesCached(symbol: string, exchange: Exchange, timeframe: Timeframe, deps: CandleDeps): Promise<Candle[]> {
  if (deps.provider.uncachedCandles) return deps.provider.getCandles(symbol, exchange, timeframe);
  const key = cacheKey(symbol, exchange, timeframe.id);
  const cached = readCandleCache(key, deps.now, deps.live);
  if (cached) return cached;
  const fresh = await deps.provider.getCandles(symbol, exchange, timeframe);
  writeCandleCache(key, fresh, deps.now);
  return fresh;
}

/**
 * The finest timeframe whose range reaches back to `since`: one-minute bars
 * for today, five-minute for the week, fifteen-minute for the month, hourly
 * for the quarter, daily beyond. Evaluating a stop on coarser bars than
 * necessary would hide an intraday touch; on finer bars than available, the
 * feed simply has none.
 */
export function timeframeCovering(since: Date, now: Date): Timeframe {
  const ageDays = (now.getTime() - since.getTime()) / 86_400_000;
  const pick = (id: Timeframe['id']) => TIMEFRAMES.find((t) => t.id === id)!;
  if (ageDays < 1 && istDateKey(since) === istDateKey(now)) return pick('1m');
  if (ageDays <= 4) return pick('5m');
  if (ageDays <= 28) return pick('15m');
  if (ageDays <= 85) return pick('1h');
  return pick('1D');
}
