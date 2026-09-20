/**
 * A small in-memory cache of bars per symbol and timeframe — one serverless
 * instance, seconds of life — so switching timeframes back and forth does
 * not call Yahoo each time. Deliberately not the database: candles would be
 * the biggest table by far, and the chart works without them (deployment.md
 * §4, the 0.5 GB cap). Markers and positions are never cached; they are the
 * trader's own rows and must be fresh the moment an order fills.
 */

import type { Candle } from '@/lib/market/provider';

export const CANDLE_TTL_LIVE_MS = 5 * 1000; // the floor of Settings → Live prices
export const CANDLE_TTL_CLOSED_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 64;

interface Entry {
  candles: Candle[];
  fetchedAt: number;
}

const store = new Map<string, Entry>();

export function cacheKey(symbol: string, exchange: string, timeframeId: string): string {
  return `${exchange}:${symbol.toUpperCase()}:${timeframeId}`;
}

/** Fresh bars for the key, or null. `now` and `live` come from the market clock, not the wall. */
export function readCandleCache(key: string, now: Date, live: boolean): Candle[] | null {
  const hit = store.get(key);
  if (!hit) return null;
  const ttl = live ? CANDLE_TTL_LIVE_MS : CANDLE_TTL_CLOSED_MS;
  if (now.getTime() - hit.fetchedAt >= ttl) return null;
  return hit.candles;
}

export function writeCandleCache(key: string, candles: Candle[], now: Date): void {
  if (candles.length === 0) return; // an empty answer is a failed fetch; do not remember it
  if (store.size >= MAX_ENTRIES) {
    const oldest = [...store.entries()].sort((a, b) => a[1].fetchedAt - b[1].fetchedAt)[0];
    if (oldest) store.delete(oldest[0]);
  }
  store.set(key, { candles, fetchedAt: now.getTime() });
}

export function clearCandleCache(): void {
  store.clear();
}
