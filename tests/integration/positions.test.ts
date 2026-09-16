import { beforeAll, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * The seeded position users and the Positions/Holdings view over them. The
 * seed places its orders through `placeMarketOrder`, so what these assert is
 * also what a live buy leaves behind.
 */
describe.skipIf(!HAS_TEST_DB)('open positions view', () => {
  let holdings: string;
  let intraday: string;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { users } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    holdings = (await db.select({ id: users.id }).from(users).where(eq(users.email, 'holdings@local')))[0]!.id;
    intraday = (await db.select({ id: users.id }).from(users).where(eq(users.email, 'intraday@local')))[0]!.id;
    const { setClock } = await import('@/lib/dev/commands');
    setClock('2026-09-15T12:30:00+05:30'); // the seed's own trade time — nothing is stale
    const { invalidateMarketClock } = await import('@/lib/market');
    invalidateMarketClock();
  }, 90_000);

  it('holdings@local holds two CNC positions placed through the real order path, flagged as seed data', async () => {
    const { getOpenPositionsView } = await import('@/lib/trading/open-positions');
    const { db } = await import('@/lib/db');
    const { trades } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const view = await getOpenPositionsView(holdings, 'CNC');
    expect(view.rows.map((r) => [r.instrument.symbol, r.position.quantity, r.position.avgEntryPaise])).toEqual([
      ['RELIANCE', 50, 125_815], // ₹1,257.50 + 5 bps, on the tick
      ['TCS', 10, 412_210], // ₹4,120.00 + 5 bps → 4,122.06 → up to ₹4,122.10
    ]);
    const rel = view.rows[0]!;
    expect(rel.position).toMatchObject({ plannedSlPaise: 123_000, plannedTargetPaise: 131_000, riskPerSharePaise: 2815, isSeedData: true });
    expect(rel.quote?.ltpPaise).toBe(125_750); // the fixture price
    expect(rel.mark?.unrealisedGrossPaise).toBe(-3250); // the entry slip, 65 paise × 50
    expect(rel.mark?.netIfClosedNowPaise).toBeLessThan(-3250);
    expect(rel.mark?.plan.slDistancePct).toBeCloseTo(-2.187, 2);
    expect(rel.staleIntraday).toBe(false);
    expect(rel.dpAlreadyChargedToday).toBe(false);

    expect(view.totals.investedPaise).toBe(50 * 125_815 + 10 * 412_210);
    expect(view.totals.unrealisedGrossPaise).toBe(-3250 + (412_000 - 412_210) * 10);
    expect(view.totals.complete).toBe(true);
    expect(view.cashPaise).toBe(50_000_000 - view.totals.investedPaise - rel.position.totalChargesPaise - view.rows[1]!.position.totalChargesPaise);

    const seeded = await db.select({ n: trades.isSeedData }).from(trades).where(eq(trades.userId, holdings));
    expect(seeded).toHaveLength(2);
    expect(seeded.every((t) => t.n)).toBe(true);

    expect((await getOpenPositionsView(holdings, 'MIS')).rows).toEqual([]);
  });

  it('intraday@local holds one MIS position, stale once the trading day has moved on', async () => {
    const { getOpenPositionsView } = await import('@/lib/trading/open-positions');
    const { setClock } = await import('@/lib/dev/commands');

    const today = await getOpenPositionsView(intraday, 'MIS');
    expect(today.rows.map((r) => [r.instrument.symbol, r.position.quantity, r.position.avgEntryPaise])).toEqual([['ITC', 100, 43_525]]);
    expect(today.rows[0]!.staleIntraday).toBe(false);
    expect(today.rows[0]!.mark?.exit.charges.brokeragePaise).toBe(1304); // 0.03 % of 100 × ₹434.75 (sell fill), under the ₹20 cap
    expect(today.rows[0]!.mark?.exit.charges.dpChargePaise).toBe(0); // no DP on intraday

    setClock('2026-09-16T10:00:00+05:30');
    const tomorrow = await getOpenPositionsView(intraday, 'MIS');
    expect(tomorrow.rows[0]!.staleIntraday).toBe(true);
    setClock('2026-09-15T12:30:00+05:30');
  });
});
