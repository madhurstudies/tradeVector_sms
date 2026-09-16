import { beforeAll, describe, expect, it, vi } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

// No Auth.js session in a test process: the export route falls through to it when no dev user is set.
vi.mock('@/lib/auth', () => ({ auth: async () => null }));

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

  it('the trade history filters by IST day, symbol, product, side and status, and carries the journal', async () => {
    const { listOrders } = await import('@/lib/db/queries/orders');
    const { parseHistoryFilters } = await import('@/lib/trading/history-filters');

    const all = await listOrders(holdings);
    expect(all.map((r) => r.instrument.symbol)).toEqual(['TCS', 'RELIANCE']); // newest first; both placed at the same instant → higher id first
    expect(all[1]?.journal?.thesis).toBe('Breakout above 1250 resistance on volume');
    expect(all[1]?.charges?.totalPaise).toBe(7435);

    expect((await listOrders(holdings, parseHistoryFilters({ symbol: 'reliance' }))).map((r) => r.instrument.symbol)).toEqual(['RELIANCE']);
    expect(await listOrders(holdings, parseHistoryFilters({ product: 'MIS' }))).toEqual([]);
    expect((await listOrders(holdings, parseHistoryFilters({ side: 'BUY', status: 'FILLED' }))).length).toBe(2);
    expect(await listOrders(holdings, parseHistoryFilters({ status: 'REJECTED' }))).toEqual([]);
    // The seed traded on 15 Sep IST: that day matches, the day after does not.
    expect((await listOrders(holdings, parseHistoryFilters({ from: '2026-09-15', to: '2026-09-15' }))).length).toBe(2);
    expect(await listOrders(holdings, parseHistoryFilters({ from: '2026-09-16' }))).toEqual([]);
    expect(await listOrders(holdings, parseHistoryFilters({ to: '2026-09-14' }))).toEqual([]);
    expect((await listOrders(holdings, undefined, 1)).length).toBe(1);
  });

  it('GET /api/export/<dataset> streams a BOM-prefixed CSV for the signed-in user, 401 without one, 404 for an unknown name', async () => {
    const { GET } = await import('@/app/api/export/[dataset]/route');
    const { setUser } = await import('@/lib/dev/commands');
    const call = (dataset: string) => GET(new Request(`http://test/api/export/${dataset}`), { params: Promise.resolve({ dataset }) });

    await setUser(null);
    expect((await call('trades')).status).toBe(401);
    expect((await call('everything')).status).toBe(404);

    await setUser('holdings@local');
    const res = await call('trades');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="tradevector-trades-\d{4}-\d{2}-\d{2}\.csv"$/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // the BOM is in the bytes; TextDecoder would strip it
    const body = new TextDecoder().decode(bytes);
    const rows = body.split('\r\n').filter(Boolean);
    expect(rows).toHaveLength(3); // header + two seeded fills
    expect(rows[0]!.startsWith('trade_id,order_id,position_id,executed_at_ist')).toBe(true);
    expect(rows.some((r) => r.includes(',RELIANCE,NSE,INE002A01018,') && r.includes(',1258.15,62907.50,'))).toBe(true);

    for (const d of ['positions', 'ledger', 'journal'] as const) {
      const r = await call(d);
      expect(r.status).toBe(200);
      const n = (await r.text()).split('\r\n').filter(Boolean).length;
      expect(n).toBeGreaterThan(1);
    }
    await setUser(null);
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
