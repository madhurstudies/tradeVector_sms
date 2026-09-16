/**
 * The chart's timeframe menu. Each entry is one candle interval paired with
 * the range Yahoo's chart endpoint serves it for (1-minute bars exist for the
 * last seven days only; 1-hour bars for two years; daily and coarser for the
 * whole history). Seconds are not on the menu: the feed is delayed and has
 * no tick data, so a one-minute bar is the finest honest resolution.
 *
 * `stepSec` is the bar's nominal width — what a trade's timestamp is snapped
 * with to find its bar. Weekly and monthly bars are calendar-aligned rather
 * than fixed-width; `lib/charts/markers.ts` handles those by bar lookup.
 */

export type TimeframeId = '1m' | '5m' | '15m' | '1h' | '1D' | '1W' | '1M';

export interface Timeframe {
  id: TimeframeId;
  /** Button label. */
  label: string;
  /** Yahoo `interval`. */
  interval: '1m' | '5m' | '15m' | '60m' | '1d' | '1wk' | '1mo';
  /** Yahoo `range`. */
  range: '1d' | '5d' | '1mo' | '3mo' | '1y' | '5y' | 'max';
  /** What the range covers, for the caption. */
  covers: string;
  stepSec: number;
  /** Intraday bars sit inside the 09:15–15:30 session; daily and coarser do not. */
  intraday: boolean;
}

export const TIMEFRAMES: readonly Timeframe[] = [
  { id: '1m', label: '1m', interval: '1m', range: '1d', covers: 'today', stepSec: 60, intraday: true },
  { id: '5m', label: '5m', interval: '5m', range: '5d', covers: '5 days', stepSec: 300, intraday: true },
  { id: '15m', label: '15m', interval: '15m', range: '1mo', covers: '1 month', stepSec: 900, intraday: true },
  { id: '1h', label: '1h', interval: '60m', range: '3mo', covers: '3 months', stepSec: 3600, intraday: true },
  { id: '1D', label: '1D', interval: '1d', range: '1y', covers: '1 year', stepSec: 86_400, intraday: false },
  { id: '1W', label: '1W', interval: '1wk', range: '5y', covers: '5 years', stepSec: 7 * 86_400, intraday: false },
  { id: '1M', label: '1M', interval: '1mo', range: 'max', covers: 'all history', stepSec: 30 * 86_400, intraday: false },
] as const;

export const DEFAULT_TIMEFRAME: TimeframeId = '1D';

/** A timeframe by id, or null for anything else — never an exception on a URL parameter. */
export function timeframeById(id: string | null | undefined): Timeframe | null {
  if (!id) return null;
  return TIMEFRAMES.find((t) => t.id === id) ?? null;
}
