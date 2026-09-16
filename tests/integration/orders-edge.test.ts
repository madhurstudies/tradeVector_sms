import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * Edge cases for the trading core: concurrency on the balance lock, session
 * boundaries to the second, the other exchange, the 1-paisa tick, DP across
 * NSE/BSE twins, and add-after-partial-exit cost allocation.
 */
describe.skipIf(!HAS_TEST_DB)('placeMarketOrder — edge cases', () => {
  const MID_SESSION = new Date('2026-09-16T12:30:00+05:30');
  let funded: string;
  let ids: Record<string, number>;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { instruments, users } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    funded = (await db.select({ id: users.id }).from(users).where(eq(users.email, 'funded@local')))[0]!.id;
    const rows = await db.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(eq(instruments.exchange, 'NSE'));
    ids = Object.fromEntries(rows.map((r) => [r.symbol, r.id]));
    // A BSE twin of RELIANCE (same ISIN), a BSE X-group scrip, a delisted scrip.
    const extra = await db
      .insert(instruments)
      .values([
        { symbol: '500325', exchange: 'BSE', yahooSymbol: 'RELIANCE.BO', isin: 'INE002A01018', companyName: 'Reliance Industries Ltd', series: 'A', lotSize: 1, isActive: true },
        { symbol: 'XGROUP', exchange: 'BSE', yahooSymbol: 'XGROUP.BO', isin: 'INE000X00001', companyName: 'X Group Co', series: 'X', lotSize: 1, isActive: true },
        { symbol: 'GONE', exchange: 'NSE', yahooSymbol: 'GONE.NS', isin: 'INE000G00001', companyName: 'Delisted Co', series: 'EQ', lotSize: 1, isActive: false, delistedOn: '2026-09-01' },
      ])
      .returning({ id: instruments.id, symbol: instruments.symbol });
    for (const r of extra) ids[r.symbol] = r.id;
  }, 90_000);

  beforeEach(async () => {
    const { db } = await import('@/lib/db');
    const { sql } = await import('drizzle-orm');
    await db.execute(sql`TRUNCATE TABLE journal_entries, charge_breakdowns, trades, positions, orders RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM ledger_entries WHERE entry_type NOT IN ('DEPOSIT', 'WITHDRAWAL')`);
  });

  async function place(userId: string, symbol: string, ltp: number, input: Record<string, unknown>, opts: { at?: Date; quoteAgeSec?: number; holidays?: string[]; exchange?: 'NSE' | 'BSE' } = {}) {
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { FixedClock } = await import('@/lib/time/clock');
    const { MarketClock } = await import('@/lib/market/market-clock');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const at = opts.at ?? MID_SESSION;
    const instrument = (await getInstrumentById(ids[symbol]!))!;
    return placeMarketOrder({
      userId,
      instrument,
      rates: await getActiveRates(userId),
      marketClock: new MarketClock(new FixedClock(at), new Set(opts.holidays ?? [])),
      quote: {
        symbol,
        exchange: opts.exchange ?? 'NSE',
        ltpPaise: paise(ltp),
        prevClosePaise: paise(ltp),
        dayOpenPaise: null,
        dayHighPaise: null,
        dayLowPaise: null,
        volume: null,
        quoteTime: new Date(at.getTime() - (opts.quoteAgeSec ?? 900) * 1000),
        source: 'test',
      },
      input: {
        instrumentId: instrument.id,
        side: 'BUY',
        product: 'CNC',
        quantity: 1,
        thesis: 'Edge-case coverage for the trading core',
        setupTag: null,
        conviction: null,
        emotionPre: null,
        plannedSl: null,
        plannedTarget: null,
        mistakes: [],
        lesson: null,
        ...input,
      } as never,
    });
  }

  async function ledgerOf(userId: string) {
    const { getLedger } = await import('@/lib/db/queries/funds');
    return (await getLedger(userId, 50)).reverse(); // oldest first
  }

  it('two orders racing for the same cash serialise on the balance lock; running balances stay consistent', async () => {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    // Each needs ~₹2.6 lakh + charges; both fit in ₹5 lakh only one after the other, never from the same starting balance.
    const [a, b] = await Promise.all([place(funded, 'TCS', 412_000, { quantity: 60 }), place(funded, 'INFY', 152_000, { quantity: 160 })]);
    expect(a.status).toBe('FILLED');
    expect(b.status).toBe('FILLED');
    if (a.status !== 'FILLED' || b.status !== 'FILLED') return;

    const ledger = await ledgerOf(funded);
    // Deposit, then 4 trade rows; every row's balance equals the previous row's balance plus its amount.
    expect(ledger).toHaveLength(5);
    for (let i = 1; i < ledger.length; i++) {
      expect(ledger[i]!.balanceAfter).toBe(ledger[i - 1]!.balanceAfter + ledger[i]!.amountPaise);
    }
    expect(await getCashBalance(funded)).toBe(50_000_000 - a.preview.netPaise - b.preview.netPaise);
  });

  it('two orders racing for cash that covers only one: exactly one fills, the other is REJECTED for funds', async () => {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const results = await Promise.all([place(funded, 'TCS', 412_000, { quantity: 70 }), place(funded, 'RELIANCE', 125_750, { quantity: 230 })]); // ~₹2.9L + ~₹2.9L > ₹5L
    const filled = results.filter((r) => r.status === 'FILLED');
    const rejected = results.filter((r) => r.status === 'REJECTED');
    expect(filled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.status === 'REJECTED' && rejected[0]!.reason).toMatch(/Insufficient funds/);
    const cash = await getCashBalance(funded);
    expect(cash).toBe(50_000_000 - (filled[0]!.status === 'FILLED' ? filled[0]!.preview.netPaise : 0));
    expect(cash).toBeGreaterThanOrEqual(0);
  });

  it('accepts at 09:15:00 and 15:29:59, refuses at 09:14:59 and 15:30:00, refuses on a holiday', async () => {
    const day = (t: string) => new Date(`2026-09-16T${t}+05:30`);
    expect((await place(funded, 'ITC', 43_500, {}, { at: day('09:14:59') })).status).toBe('REJECTED');
    expect((await place(funded, 'ITC', 43_500, {}, { at: day('09:15:00') })).status).toBe('FILLED');
    expect((await place(funded, 'ITC', 43_500, {}, { at: day('15:29:59') })).status).toBe('FILLED');
    expect((await place(funded, 'ITC', 43_500, {}, { at: day('15:30:00') })).status).toBe('REJECTED');
    const holiday = await place(funded, 'ITC', 43_500, {}, { holidays: ['2026-09-16'] });
    expect(holiday).toMatchObject({ status: 'REJECTED', orderId: null });
  });

  it('a quote exactly 30 minutes old fills; one second older does not; a zero price never does', async () => {
    expect((await place(funded, 'ITC', 43_500, {}, { quoteAgeSec: 1800 })).status).toBe('FILLED');
    const stale = await place(funded, 'ITC', 43_500, {}, { quoteAgeSec: 1801 });
    expect(stale).toMatchObject({ status: 'REJECTED', orderId: null });
    const zero = await place(funded, 'ITC', 0, {});
    expect(zero).toMatchObject({ status: 'REJECTED', orderId: null });
    if (zero.status === 'REJECTED') expect(zero.reason).toMatch(/No usable price/);
  });

  it('refuses a delisted scrip and a BSE group outside the ₹375/crore set, without a row', async () => {
    const gone = await place(funded, 'GONE', 10_000, {});
    expect(gone).toMatchObject({ status: 'REJECTED', orderId: null, reason: 'That scrip is no longer listed' });
    const x = await place(funded, 'XGROUP', 10_000, {}, { exchange: 'BSE' });
    expect(x).toMatchObject({ status: 'REJECTED', orderId: null });
    if (x.status === 'REJECTED') expect(x.reason).toMatch(/not tradeable/);
  });

  it('on BSE the exchange line is 0.375 bps with no IPFT, and stamp/STT still round to the rupee', async () => {
    const { db } = await import('@/lib/db');
    const { chargeBreakdowns } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const r = await place(funded, '500325', 125_750, { quantity: 50 }, { exchange: 'BSE' });
    expect(r.status).toBe('FILLED');
    if (r.status !== 'FILLED') return;
    const [cb] = await db.select().from(chargeBreakdowns).where(eq(chargeBreakdowns.tradeId, r.tradeId));
    // turnover 50 × ₹1,258.15 = ₹62,907.50 → 0.00375 % = ₹2.359 → ₹2.36 (vs ₹1.93 on NSE incl. IPFT)
    expect(cb?.exchangeTxnPaise).toBe(236);
    expect(cb?.sttPaise).toBe(6300);
    expect(cb?.stampDutyPaise).toBe(900);
    expect(cb?.gstPaise).toBe(44); // 18 % × (2.36 + 0.06) = 0.4356 → 0.44
  });

  it('a sub-₹250 scrip fills on the 1-paisa tick both ways (decision 1)', async () => {
    const buy = await place(funded, 'SBIN', 18_000, { quantity: 100 }); // pretend SBIN is ₹180
    expect(buy.status).toBe('FILLED');
    if (buy.status !== 'FILLED') return;
    expect(buy.preview.fill).toMatchObject({ fillPaise: 18_009, tickPaise: 1 });
    const sell = await place(funded, 'SBIN', 18_000, { side: 'SELL', quantity: 100 });
    expect(sell.status).toBe('FILLED');
    if (sell.status !== 'FILLED') return;
    expect(sell.preview.fill.fillPaise).toBe(17_991);
    expect(sell.preview.breakEvenPaise % 1).toBe(0);
  });

  it('DP is charged once per scrip per day across the NSE/BSE twin (same ISIN)', async () => {
    await place(funded, 'RELIANCE', 125_750, { quantity: 10 });
    await place(funded, '500325', 125_750, { quantity: 10 }, { exchange: 'BSE' });
    const nse = await place(funded, 'RELIANCE', 125_750, { side: 'SELL', quantity: 10 });
    const bse = await place(funded, '500325', 125_750, { side: 'SELL', quantity: 10 }, { exchange: 'BSE' });
    expect(nse.status === 'FILLED' && nse.preview.charges.dpChargePaise).toBe(1534);
    expect(bse.status === 'FILLED' && bse.preview.charges.dpChargePaise).toBe(0);
  });

  it('DP is charged again on the next trading day', async () => {
    await place(funded, 'RELIANCE', 125_750, { quantity: 20 });
    const first = await place(funded, 'RELIANCE', 125_750, { side: 'SELL', quantity: 10 });
    const same = await place(funded, 'RELIANCE', 125_750, { side: 'SELL', quantity: 5 });
    const next = await place(funded, 'RELIANCE', 125_750, { side: 'SELL', quantity: 5 }, { at: new Date('2026-09-17T12:30:00+05:30') });
    expect(first.status === 'FILLED' && first.preview.charges.dpChargePaise).toBe(1534);
    expect(same.status === 'FILLED' && same.preview.charges.dpChargePaise).toBe(0);
    expect(next.status === 'FILLED' && next.preview.charges.dpChargePaise).toBe(1534);
  });

  it('buy, sell part, buy more, sell all: cost allocation is exact and the ledger reconciles', async () => {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { db } = await import('@/lib/db');
    const { positions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const b1 = await place(funded, 'INFY', 152_000, { quantity: 10 });
    const s1 = await place(funded, 'INFY', 155_000, { side: 'SELL', quantity: 4 });
    const b2 = await place(funded, 'INFY', 150_000, { quantity: 6 });
    const s2 = await place(funded, 'INFY', 153_000, { side: 'SELL', quantity: 12 });
    for (const r of [b1, s1, b2, s2]) expect(r.status).toBe('FILLED');
    if (b1.status !== 'FILLED' || s1.status !== 'FILLED' || b2.status !== 'FILLED' || s2.status !== 'FILLED') return;
    expect(s2.positionStatus).toBe('CLOSED');

    const bought = b1.preview.turnoverPaise + b2.preview.turnoverPaise;
    const sold = s1.preview.turnoverPaise + s2.preview.turnoverPaise;
    const charges = [b1, s1, b2, s2].reduce((n, r) => n + (r.status === 'FILLED' ? r.preview.charges.totalPaise : 0), 0);
    const net = sold - bought - charges;
    expect(s2.realisedNetPnlPaise).toBe(net);

    const [pos] = await db.select().from(positions).where(eq(positions.id, b1.positionId));
    expect(pos).toMatchObject({ status: 'CLOSED', quantity: 0, realisedPnlPaise: sold - bought, totalChargesPaise: charges, netPnlPaise: net, rMultiple: null }); // no SL → no R
    expect(await getCashBalance(funded)).toBe(50_000_000 + net);
  });

  it('editing the charge profile creates a new version; later fills snapshot it, earlier fills keep theirs', async () => {
    const { createProfileVersion, getActiveRates, getActiveProfile } = await import('@/lib/charges/profile');
    const { ZERODHA_DEFAULTS } = await import('@/lib/charges/defaults');
    const { db } = await import('@/lib/db');
    const { chargeBreakdowns, chargeProfiles } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const before = await place(funded, 'RELIANCE', 125_750, { quantity: 10 });
    expect(before.status === 'FILLED' && before.preview.charges.profileVersion).toBe(1);

    const { profileVersion: _v, ...defaults } = ZERODHA_DEFAULTS;
    const v2 = await createProfileVersion(funded, { ...defaults, dpEnabled: false, brokerageDelBps: 20 }, 'Discount broker');
    expect(v2).toMatchObject({ version: 2, isActive: true, name: 'Discount broker', dpEnabled: false });
    const rows = await db.select({ version: chargeProfiles.version, isActive: chargeProfiles.isActive }).from(chargeProfiles).where(eq(chargeProfiles.userId, funded));
    expect(rows.sort((a, b) => a.version - b.version)).toEqual([{ version: 1, isActive: false }, { version: 2, isActive: true }]);
    expect(await getActiveRates(funded)).toMatchObject({ profileVersion: 2, dpEnabled: false, brokerageDelBps: 20 });
    expect((await getActiveProfile(funded)).version).toBe(2);

    const after = await place(funded, 'RELIANCE', 125_750, { side: 'SELL', quantity: 10 });
    expect(after.status).toBe('FILLED');
    if (after.status !== 'FILLED' || before.status !== 'FILLED') return;
    expect(after.preview.charges.profileVersion).toBe(2);
    expect(after.preview.charges.dpChargePaise).toBe(0); // the new profile has DP off
    expect(after.preview.charges.brokeragePaise).toBe(2514); // 0.2 % of ₹1,256.85 × 10 = ₹25.137 → ₹25.14

    const [old] = await db.select().from(chargeBreakdowns).where(eq(chargeBreakdowns.tradeId, before.tradeId));
    expect(old?.profileVersion).toBe(1); // untouched

    // Back to defaults is a third version, not an edit of the first.
    const v3 = await createProfileVersion(funded, defaults, 'Zerodha defaults');
    expect(v3.version).toBe(3);
    expect(await getActiveRates(funded)).toEqual({ ...ZERODHA_DEFAULTS, profileVersion: 3 });
  });

  it('R-multiple is negative on a losing close and scales with the planned risk', async () => {
    const { db } = await import('@/lib/db');
    const { positions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const buy = await place(funded, 'RELIANCE', 125_750, { quantity: 10, plannedSl: 123_000 }); // risk 28.15/share on the fill
    const sell = await place(funded, 'RELIANCE', 124_000, { side: 'SELL', quantity: 10 });
    if (buy.status !== 'FILLED' || sell.status !== 'FILLED') return;
    const [pos] = await db.select().from(positions).where(eq(positions.id, buy.positionId));
    const r = Number(pos!.rMultiple);
    expect(r).toBeLessThan(0);
    expect(r).toBeCloseTo(sell.realisedNetPnlPaise! / (2815 * 10), 3);
  });
});
