/**
 * Your trades on the chart (SPRINT month 2, the chart feature).
 *
 * A trade is a dot on the bar it happened in: for each fill, the last bar
 * whose start is at or before the execution time. That rule is the same for
 * every timeframe — a 12:31:07 fill sits on the 12:31 minute bar, the 12:30
 * five-minute bar, the 12:00 hour bar, that day's daily bar, that Monday's
 * weekly bar and that month's bar — so the dot never disappears when you
 * zoom out. A fill older than the first bar on screen is off the left edge
 * and is not drawn; one newer than the last bar (the delayed feed has not
 * produced its bar yet) sits on the last bar until it has.
 *
 * Pure: bars in, markers out. No canvas, no library types.
 */

import type { Candle } from '@/lib/market/provider';
import { formatPaise, toRupeeNumber, type Paise } from '@/lib/money';

export interface ChartTrade {
  id: number;
  executedAt: Date;
  side: 'BUY' | 'SELL';
  product: string;
  quantity: number;
  fillPricePaise: Paise;
}

export interface ChartMarker {
  /** The bar's start, unix seconds — the chart's time key. */
  time: number;
  side: 'BUY' | 'SELL';
  /** Rupees, for the marker's price hint. */
  price: number;
  text: string;
  tradeId: number;
  /** The real execution instant, ISO. */
  executedAt: string;
  quantity: number;
  product: string;
}

/** Index of the last bar starting at or before `at`, or -1. Bars are sorted oldest first. */
export function barIndexFor(bars: readonly Candle[], at: Date): number {
  const t = at.getTime();
  let lo = 0;
  let hi = bars.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.start.getTime() <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export function markersFor(trades: readonly ChartTrade[], bars: readonly Candle[]): ChartMarker[] {
  if (bars.length === 0) return [];
  const out: ChartMarker[] = [];
  for (const trade of trades) {
    const i = barIndexFor(bars, trade.executedAt);
    if (i < 0) continue;
    const bar = bars[i]!;
    out.push({
      time: Math.floor(bar.start.getTime() / 1000),
      side: trade.side,
      price: toRupeeNumber(trade.fillPricePaise),
      text: `${trade.side === 'BUY' ? 'B' : 'S'} ${trade.quantity} @ ${formatPaise(trade.fillPricePaise)}`,
      tradeId: trade.id,
      executedAt: trade.executedAt.toISOString(),
      quantity: trade.quantity,
      product: trade.product,
    });
  }
  // Oldest first, buys before sells within a bar — the chart library requires markers sorted by time.
  return out.sort((a, b) => a.time - b.time || a.tradeId - b.tradeId);
}
