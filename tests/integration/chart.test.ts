import { beforeAll, describe, expect, it, vi } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

// No Auth.js session in a test process: the candles route falls through to it when no dev user is set.
vi.mock('@/lib/auth', () => ({ auth: async () => null }));

/**
 * The chart's data path end to end: bars from the (dev fixture) provider,
 * the seeded user's fills as markers on them, the open position's price
 * lines, and the route's gating. No table is written by any of it.
 */
describe.skipIf(!HAS_TEST_DB)('chart payload and /api/candles', () => {
  let holdings: string;
  let reliance: number;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { instruments, users } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    holdings = (await db.select({ id: users.id }).from(users).where(eq(users.email, 'holdings@local')))[0]!.id;
    reliance = (await db.select({ id: instruments.id }).from(instruments).where(and(eq(instruments.symbol, 'RELIANCE'), eq(instruments.exchange, 'NSE'))))[0]!.id;
    const { setClock, setProvider, setPrice } = await import('@/lib/dev/commands');
    setClock('2026-09-16T12:30:00+05:30'); // the day after the seeded fills (15 Sep 12:30)
    setProvider('fixture');
    setPrice('RELIANCE', 125_750);
    const { invalidateMarketClock } = await import('@/lib/market');
    invalidateMarketClock();
  }, 90_000);

  it('buildChartPayload: bars for every timeframe, the seeded fill on the right bar in each, the position’s lines, no writes', async () => {
    const { buildChartPayload } = await import('@/lib/chart/build');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getQuoteProvider } = await import('@/lib/market');
    const { getQuotesFor } = await import('@/lib/market/quotes');
    const { TIMEFRAMES } = await import('@/lib/market/timeframes');
    const { db } = await import('@/lib/db');
    const { sql } = await import('drizzle-orm');
    const instrument = (await getInstrumentById(reliance))!;
    const provider = getQuoteProvider();
    const now = new Date('2026-09-16T12:30:00+05:30');
    const countRows = async () => Number((await db.execute(sql`select (select count(*) from trades) + (select count(*) from orders) + (select count(*) from price_cache) as n`))[0]!.n);
    const before = await countRows();

    for (const tf of TIMEFRAMES) {
      const p = await buildChartPayload(holdings, instrument, tf, {
        provider,
        getQuote: async (i) => (await getQuotesFor([{ id: i.id, symbol: i.symbol, exchange: 'NSE' }], { provider, now })).get(i.id) ?? null,
        now,
        live: true,
      });
      expect(p.symbol).toBe('RELIANCE');
      expect(p.timeframe).toBe(tf.id);
      expect(p.source).toBe('fixture');
      expect(p.bars.length).toBeGreaterThan(50);
      expect(p.bars[p.bars.length - 1]!.close).toBe(1257.5);
      // The seeded 50-share buy at 15 Sep 12:30 lands on a bar that starts at or before it —
      // except on the one-minute chart, which only covers today: yesterday's fill is off its left edge.
      if (tf.id === '1m') {
        expect(p.markers).toHaveLength(0);
        continue;
      }
      expect(p.markers, tf.id).toHaveLength(1);
      const m = p.markers[0]!;
      expect(m).toMatchObject({ side: 'BUY', quantity: 50, product: 'CNC', text: 'B 50 @ ₹1,258.15', price: 1258.15 });
      expect(m.executedAt).toBe('2026-09-15T07:00:00.000Z');
      const bar = p.bars.find((b) => b.time === m.time);
      expect(bar, tf.id).toBeDefined();
      expect(bar!.time * 1000).toBeLessThanOrEqual(Date.parse(m.executedAt));
      expect(p.positions).toEqual([{ product: 'CNC', quantity: 50, avgEntry: 1258.15, stopLoss: 1230, target: 1310 }]);
      expect(p.quote).toMatchObject({ ltp: 1257.5, source: 'fixture' });
    }
    // price_cache may gain the one quote row; trades and orders must not move.
    const after = await countRows();
    expect(after - before).toBeLessThanOrEqual(1);
  });

  it('GET /api/candles/:id → 401 without a session, 404 for an unknown scrip, 400 for a bad timeframe, 200 JSON otherwise', async () => {
    const { GET } = await import('@/app/api/candles/[instrumentId]/route');
    const { setUser } = await import('@/lib/dev/commands');
    const { NextRequest } = await import('next/server');
    const call = (id: string, qs = '') => GET(new NextRequest(`http://test/api/candles/${id}${qs}`), { params: Promise.resolve({ instrumentId: id }) });

    await setUser(null);
    expect((await call(String(reliance))).status).toBe(401);

    await setUser('holdings@local');
    expect((await call('999999')).status).toBe(404);
    expect((await call('abc')).status).toBe(404);
    expect((await call(String(reliance), '?tf=1s')).status).toBe(400);

    const res = await call(String(reliance), '?tf=5m');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body = (await res.json()) as { timeframe: string; bars: unknown[]; markers: { text: string }[]; instrumentId: number };
    expect(body.instrumentId).toBe(reliance);
    expect(body.timeframe).toBe('5m');
    expect(body.bars.length).toBeGreaterThan(0);
    expect(body.markers.map((m) => m.text)).toEqual(['B 50 @ ₹1,258.15']);

    const dflt = (await (await call(String(reliance))).json()) as { timeframe: string };
    expect(dflt.timeframe).toBe('1D');
    await setUser(null);
  });
});
