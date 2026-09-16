/**
 * Bars + your fills for one scrip, for the chart. A route rather than a
 * Server Action because the chart re-asks as you switch timeframes and
 * the browser can cache a GET for a moment. Session-gated: 401 JSON without
 * one, never a redirect — the chart shows the message instead of trying to
 * parse a login page.
 *
 *   GET /api/candles/123?tf=5m
 */

import { NextResponse, type NextRequest } from 'next/server';

import { getCurrentUser } from '@/lib/auth/session';
import { buildChartPayload } from '@/lib/chart/build';
import type { Exchange } from '@/lib/charges/types';
import { getInstrumentById } from '@/lib/db/queries/instruments';
import { getMarketClock, getQuoteProvider } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import { DEFAULT_TIMEFRAME, timeframeById } from '@/lib/market/timeframes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

export async function GET(req: NextRequest, { params }: { params: Promise<{ instrumentId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in to see the chart' }, { status: 401, headers: NO_STORE });

  const id = Number((await params).instrumentId);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Unknown instrument' }, { status: 404, headers: NO_STORE });
  const instrument = await getInstrumentById(id);
  if (!instrument) return NextResponse.json({ error: 'Unknown instrument' }, { status: 404, headers: NO_STORE });

  const tf = req.nextUrl.searchParams.get('tf');
  const timeframe = timeframeById(tf ?? DEFAULT_TIMEFRAME);
  if (!timeframe) return NextResponse.json({ error: `Unknown timeframe: ${tf}` }, { status: 400, headers: NO_STORE });

  const marketClock = await getMarketClock();
  const payload = await buildChartPayload(user.id, instrument, timeframe, {
    provider: getQuoteProvider(),
    getQuote: async (i) => (await getQuotesFor([{ id: i.id, symbol: i.symbol, exchange: i.exchange as Exchange }])).get(i.id) ?? null,
    now: marketClock.now(),
    live: marketClock.isLive(),
  });
  // Never browser-cached: the dot for an order you just placed must be there on the next load.
  // Bars themselves are cached for a moment on the server (`lib/chart/candle-cache.ts`).
  return NextResponse.json(payload, { headers: NO_STORE });
}
