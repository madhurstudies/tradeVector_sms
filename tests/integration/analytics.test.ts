import { beforeAll, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * The analytics cache over real closes: a round trip through
 * `placeMarketOrder`, the loader joining trades / journals / breakdowns, the
 * payload written to `analytics_cache`, and the read path that never
 * recomputes when a row exists.
 */
describe.skipIf(!HAS_TEST_DB)('analytics cache', () => {
  const AT = new Date('2026-09-16T12:30:00+05:30');
  let funded: string;
  let reliance: number;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { instruments, users } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    funded = (await db.select({ id: users.id }).from(users).where(eq(users.email, 'funded@local')))[0]!.id;
    reliance = (await db.select({ id: instruments.id }).from(instruments).where(and(eq(instruments.symbol, 'RELIANCE'), eq(instruments.exchange, 'NSE'))))[0]!.id;
  }, 90_000);

  async function fill(side: 'BUY' | 'SELL', ltp: number, qty: number, at: Date, extra: Record<string, unknown> = {}) {
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { FixedClock } = await import('@/lib/time/clock');
    const { MarketClock } = await import('@/lib/market/market-clock');
    const { paise } = await import('@/lib/money');
    const instrument = (await getInstrumentById(reliance))!;
    const r = await placeMarketOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(ltp), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 900_000), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: new MarketClock(new FixedClock(at), new Set()),
      input: { instrumentId: instrument.id, side, product: 'CNC', orderType: 'MARKET', limitPrice: null, quantity: qty, thesis: 'Breakout above 1250 on volume', setupTag: 'breakout', conviction: 4, emotionPre: 'calm', plannedSl: paise(123_000), plannedTarget: paise(131_000), mistakes: [], lesson: null, ...extra } as never,
    });
    if (r.status !== 'FILLED') throw new Error(r.reason);
    return r;
  }

  it('starts empty, is computed once on first read, and is rewritten after a close with the journal joined in', async () => {
    const { readAnalytics, refreshAnalytics } = await import('@/lib/analytics/cache');
    const { db } = await import('@/lib/db');
    const { analyticsCache } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const first = await readAnalytics(funded, AT);
    expect(first.payload.trades).toBe(0);
    expect((await db.select().from(analyticsCache).where(eq(analyticsCache.userId, funded))).length).toBe(1);

    // A round trip: buy 50 @ 1,257.50, sell all @ 1,300 (the §13 numbers: net +₹1,902.89).
    await fill('BUY', 125_750, 50, AT);
    const sell = await fill('SELL', 130_000, 50, new Date(AT.getTime() + 3600_000), { plannedSl: null, plannedTarget: null, mistakes: ['early_exit'], lesson: 'let it run' });
    expect(sell.realisedNetPnlPaise).toBe(190_289);

    // The cache is stale until refreshed — a read does not recompute.
    expect((await readAnalytics(funded, AT)).payload.trades).toBe(0);
    const fresh = await refreshAnalytics(funded, new Date(AT.getTime() + 3600_000));
    expect(fresh.payload.trades).toBe(1);
    expect(fresh.payload.headline.expectancyPaise).toBe(190_289);
    expect(fresh.payload.headline.chargesPaise).toBe(15_711); // ₹74.35 + ₹82.76
    expect(fresh.payload.cost.turnoverPaise).toBe(6_290_750 + 6_496_750);
    expect(fresh.payload.cost.dpChargesPaise).toBe(1_534);
    expect(fresh.payload.behaviour.bySetup).toEqual([{ key: 'breakout', trades: 1, wins: 1, winRatePct: 100, netPaise: 190_289, expectancyPaise: 190_289, avgR: expect.any(Number) }]);
    expect(fresh.payload.behaviour.byConviction[0]).toMatchObject({ key: '4', trades: 1 });
    expect(fresh.payload.behaviour.byEmotion[0]).toMatchObject({ key: 'calm' });
    expect(fresh.payload.behaviour.mistakes).toEqual([{ tag: 'early_exit', count: 1 }]);
    expect(fresh.payload.behaviour.plannedTrades).toBe(1);
    expect(fresh.payload.behaviour.planAdherencePct).toBe(0); // closed by hand
    expect(fresh.payload.behaviour.byExitReason).toEqual([expect.objectContaining({ key: 'MANUAL', trades: 1 })]);
    expect(fresh.payload.edge.expectancyR).toBeCloseTo(190_289 / (50 * 2_815), 3);

    // Round-trips through the row byte for byte.
    const again = await readAnalytics(funded, AT);
    expect(again.payload).toEqual(fresh.payload);
    expect(again.computedAt.toISOString()).toBe(fresh.computedAt.toISOString());
  });
});
