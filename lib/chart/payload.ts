/**
 * What `/api/candles/[instrumentId]` returns and the chart component reads.
 * Prices cross this boundary as rupee numbers because they are going onto a
 * canvas axis; nothing on the client does money arithmetic with them.
 */

import type { Candle, Quote } from '@/lib/market/provider';
import type { TimeframeId } from '@/lib/market/timeframes';
import { toRupeeNumber, type Paise } from '@/lib/money';
import type { ChartMarker } from './markers';

export interface ChartBar {
  /** Unix seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ChartPositionLine {
  product: string;
  quantity: number;
  avgEntry: number;
  stopLoss: number | null;
  target: number | null;
}

export interface ChartPayload {
  instrumentId: number;
  symbol: string;
  exchange: string;
  companyName: string;
  timeframe: TimeframeId;
  bars: ChartBar[];
  markers: ChartMarker[];
  positions: ChartPositionLine[];
  quote: { ltp: number; time: string; source: string; prevClose: number | null } | null;
  /** Where the bars came from — 'yahoo' or 'fixture'. */
  source: string;
  generatedAt: string;
}

export function toChartBars(candles: readonly Candle[]): ChartBar[] {
  return candles.map((c) => ({
    time: Math.floor(c.start.getTime() / 1000),
    open: toRupeeNumber(c.openPaise),
    high: toRupeeNumber(c.highPaise),
    low: toRupeeNumber(c.lowPaise),
    close: toRupeeNumber(c.closePaise),
    volume: c.volume,
  }));
}

export function toChartQuote(quote: Quote | null | undefined): ChartPayload['quote'] {
  if (!quote) return null;
  return { ltp: toRupeeNumber(quote.ltpPaise), time: quote.quoteTime.toISOString(), source: quote.source, prevClose: quote.prevClosePaise ? toRupeeNumber(quote.prevClosePaise) : null };
}

export function toPositionLine(p: { product: string; quantity: number; avgEntryPaise: Paise; plannedSlPaise: Paise | null; plannedTargetPaise: Paise | null }): ChartPositionLine {
  return {
    product: p.product,
    quantity: p.quantity,
    avgEntry: toRupeeNumber(p.avgEntryPaise),
    stopLoss: p.plannedSlPaise === null ? null : toRupeeNumber(p.plannedSlPaise),
    target: p.plannedTargetPaise === null ? null : toRupeeNumber(p.plannedTargetPaise),
  };
}
