/**
 * Assemble one chart's payload: bars from the provider, the cached quote,
 * the trader's fills on that scrip snapped to bars, and the open positions
 * for the price lines. Nothing here is stored — the bars are fetched per
 * request and the markers come from `trades`, which already exists. The
 * chart adds no rows to the database (deployment.md §4).
 */

import { listOpenPositionsForInstrument } from '@/lib/db/queries/positions';
import { listTradesForChart } from '@/lib/db/queries/trades';
import type { Instrument } from '@/lib/db/schema';
import type { Exchange } from '@/lib/charges/types';
import { getCandlesCached } from '@/lib/market/candles';
import type { Quote, QuoteProvider } from '@/lib/market/provider';
import type { Timeframe } from '@/lib/market/timeframes';
import { fromDb } from '@/lib/money';
import { markersFor } from './markers';
import { toChartBars, toChartQuote, toPositionLine, type ChartPayload } from './payload';

export interface BuildChartDeps {
  provider: QuoteProvider;
  /** The app's cached quote path; the chart never fetches a quote of its own. */
  getQuote: (instrument: Instrument) => Promise<Quote | null>;
  now: Date;
  /** Pre-open through square-off: bars are re-fetched every 30 s instead of every 5 min. */
  live: boolean;
}

export async function buildChartPayload(userId: string, instrument: Instrument, timeframe: Timeframe, deps: BuildChartDeps): Promise<ChartPayload> {
  const [candles, quote, trades, positions] = await Promise.all([
    getCandlesCached(instrument.symbol, instrument.exchange as Exchange, timeframe, { provider: deps.provider, now: deps.now, live: deps.live }),
    deps.getQuote(instrument),
    listTradesForChart(userId, instrument.id),
    listOpenPositionsForInstrument(userId, instrument.id),
  ]);
  return {
    instrumentId: instrument.id,
    symbol: instrument.symbol,
    exchange: instrument.exchange,
    companyName: instrument.companyName,
    timeframe: timeframe.id,
    bars: toChartBars(candles),
    markers: markersFor(trades, candles),
    positions: positions.map((p) => toPositionLine({ product: p.product, quantity: p.quantity, avgEntryPaise: fromDb(p.avgEntryPaise), plannedSlPaise: p.plannedSlPaise === null ? null : fromDb(p.plannedSlPaise), plannedTargetPaise: p.plannedTargetPaise === null ? null : fromDb(p.plannedTargetPaise) })),
    quote: toChartQuote(quote),
    source: deps.provider.name,
    generatedAt: deps.now.toISOString(),
  };
}
