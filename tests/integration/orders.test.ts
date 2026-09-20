import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * The trading core (SPRINT week 3 Thursday; TESTING §D Layer 2). One
 * transaction moves cash, creates the order, the position, the trade, the
 * charge snapshot and the ledger rows — or moves nothing.
 */
describe.skipIf(!HAS_TEST_DB)('placeMarketOrder', () => {
  const MID_SESSION = new Date('2026-09-16T12:30:00+05:30'); // a Wednesday
  let funded: string;
  let broke: string;
  let ids: Record<string, number>;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { instruments, users } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [f] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'funded@local'));
    const [b] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'broke@local'));
    funded = f!.id;
    broke = b!.id;
    const rows = await db.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(eq(instruments.exchange, 'NSE'));
    ids = Object.fromEntries(rows.map((r) => [r.symbol, r.id]));
  }, 90_000);

  beforeEach(async () => {
    // Trading tables only; users, profiles, instruments and the opening deposits stay.
    const { db } = await import('@/lib/db');
    const { sql } = await import('drizzle-orm');
    await db.execute(sql`TRUNCATE TABLE journal_entries, charge_breakdowns, trades, positions, orders RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM ledger_entries WHERE entry_type NOT IN ('DEPOSIT', 'WITHDRAWAL')`);
  });

  async function world(at: Date = MID_SESSION) {
    const { FixedClock } = await import('@/lib/time/clock');
    const { MarketClock } = await import('@/lib/market/market-clock');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const marketClock = new MarketClock(new FixedClock(at), new Set());
    const quoteFor = (symbol: string, ltp: number) => ({
      symbol,
      exchange: 'NSE' as const,
      ltpPaise: paise(ltp),
      prevClosePaise: paise(ltp),
      dayOpenPaise: null,
      dayHighPaise: null,
      dayLowPaise: null,
      volume: null,
      quoteTime: new Date(at.getTime() - 15 * 60 * 1000),
      source: 'test',
    });
    return { marketClock, quoteFor, getInstrumentById, getActiveRates };
  }

  const journal = (thesis = 'Breakout above 1250 resistance on volume') => ({
    thesis,
    setupTag: 'breakout' as const,
    conviction: 4,
    emotionPre: 'calm' as const,
    plannedSl: null,
    plannedTarget: null,
    mistakes: [] as never[],
    lesson: null,
    orderType: 'MARKET' as const,
    limitPrice: null,
  });

  async function place(userId: string, symbol: string, ltp: number, input: Record<string, unknown>, at?: Date, deps?: Record<string, unknown>) {
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const w = await world(at);
    const instrument = (await w.getInstrumentById(ids[symbol]!))!;
    return placeMarketOrder(
      {
        userId,
        instrument,
        quote: w.quoteFor(symbol, ltp),
        rates: await w.getActiveRates(userId),
        marketClock: w.marketClock,
        input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 50, ...journal(), ...input } as never,
      },
      deps,
    );
  }

  async function counts() {
    const { db } = await import('@/lib/db');
    const { count } = await import('drizzle-orm');
    const { chargeBreakdowns, journalEntries, ledgerEntries, orders, positions, trades } = await import('@/lib/db/schema');
    const n = async (t: typeof orders | typeof trades | typeof positions | typeof journalEntries | typeof chargeBreakdowns | typeof ledgerEntries) =>
      (await db.select({ n: count() }).from(t))[0]!.n;
    return { orders: await n(orders), trades: await n(trades), positions: await n(positions), journal: await n(journalEntries), breakdowns: await n(chargeBreakdowns), ledger: await n(ledgerEntries) };
  }

  it('debits funds, creates order, journal, position, trade, charge snapshot and ledger atomically (§13 mockup)', async () => {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { getLedger } = await import('@/lib/db/queries/funds');
    const { db } = await import('@/lib/db');
    const { chargeBreakdowns, journalEntries, orders, positions, trades } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const before = await getCashBalance(funded);
    expect(before).toBe(50_000_000);

    const r = await place(funded, 'RELIANCE', 125_750, { quantity: 50, plannedSl: 123_000, plannedTarget: 131_000 });
    expect(r.status).toBe('FILLED');
    if (r.status !== 'FILLED') return;

    // Fill: ₹1,257.50 + 5 bps → ₹1,258.15 on the tick; charges on the fill turnover.
    expect(r.preview.fill.fillPaise).toBe(125_815);
    expect(r.preview.turnoverPaise).toBe(6_290_750);
    expect(r.preview.charges.totalPaise).toBe(7435);
    expect(r.balanceAfterPaise).toBe(50_000_000 - 6_290_750 - 7435);
    expect(await getCashBalance(funded)).toBe(43_701_815);

    const [order] = await db.select().from(orders).where(eq(orders.id, r.orderId));
    expect(order).toMatchObject({ status: 'FILLED', side: 'BUY', product: 'CNC', orderType: 'MARKET', quantity: 50, stoplossPaise: 123_000, targetPaise: 131_000 });
    expect(order!.placedAt.toISOString()).toBe(MID_SESSION.toISOString()); // server time, from the clock

    const [j] = await db.select().from(journalEntries).where(eq(journalEntries.orderId, r.orderId));
    expect(j).toMatchObject({ thesis: 'Breakout above 1250 resistance on volume', setupTag: 'breakout', conviction: 4, emotionPre: 'calm' });
    expect(j!.lockedAt).not.toBeNull();

    const [trade] = await db.select().from(trades).where(eq(trades.id, r.tradeId));
    expect(trade).toMatchObject({ fillPricePaise: 125_815, referenceLtpPaise: 125_750, turnoverPaise: 6_290_750, positionId: r.positionId, fillMethod: 'live_ltp' });
    expect(trade!.quoteTime!.getTime()).toBe(MID_SESSION.getTime() - 15 * 60 * 1000);

    const [cb] = await db.select().from(chargeBreakdowns).where(eq(chargeBreakdowns.tradeId, r.tradeId));
    expect(cb).toMatchObject({ sttPaise: 6300, exchangeTxnPaise: 193, sebiFeePaise: 6, stampDutyPaise: 900, gstPaise: 36, dpChargePaise: 0, slippageCostPaise: 3250, totalPaise: 7435 });

    const [pos] = await db.select().from(positions).where(eq(positions.id, r.positionId));
    expect(pos).toMatchObject({ status: 'OPEN', product: 'CNC', quantity: 50, avgEntryPaise: 125_815, totalChargesPaise: 7435, plannedSlPaise: 123_000, plannedTargetPaise: 131_000, riskPerSharePaise: 2815 });

    const ledger = await getLedger(funded, 3);
    expect(ledger.map((e) => [e.entryType, e.amountPaise, e.balanceAfter])).toEqual([
      ['CHARGE', -7435, 43_701_815],
      ['TRADE_DEBIT', -6_290_750, 43_709_250],
      ['DEPOSIT', 50_000_000, 50_000_000],
    ]);
    expect(ledger[0]!.referenceType).toBe('trade');
    expect(ledger[0]!.referenceId).toBe(r.tradeId);
  });

  it('rolls back completely if anything fails before the ledger is written', async () => {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const start = await counts();

    await expect(
      place(funded, 'RELIANCE', 125_750, { quantity: 50 }, undefined, {
        beforeLedger: async () => {
          throw new Error('simulated crash between position and ledger');
        },
      }),
    ).rejects.toThrow(/simulated crash/);

    expect(await counts()).toEqual(start); // not one row from the failed attempt
    expect(await getCashBalance(funded)).toBe(50_000_000);
  });

  it('adds to an open position at a weighted average, then a full close reconciles to the paisa (the week-3 gate)', async () => {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { calculateCharges } = await import('@/lib/charges/engine');
    const { db } = await import('@/lib/db');
    const { positions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const rates = await getActiveRates(funded);

    const first = await place(funded, 'RELIANCE', 125_750, { quantity: 50, plannedSl: 123_000 });
    const second = await place(funded, 'RELIANCE', 130_000, { quantity: 25 });
    expect(first.status).toBe('FILLED');
    expect(second.status).toBe('FILLED');
    if (first.status !== 'FILLED' || second.status !== 'FILLED') return;
    expect(second.positionId).toBe(first.positionId);
    expect(second.preview.fill.fillPaise).toBe(130_065);

    let [pos] = await db.select().from(positions).where(eq(positions.id, first.positionId));
    // (50 × 1,258.15 + 25 × 1,300.65) / 75 = 1,272.3167 → ₹1,272.32
    expect(pos).toMatchObject({ quantity: 75, avgEntryPaise: 127_232, riskPerSharePaise: 2815 });
    expect(pos!.totalChargesPaise).toBe(7435 + second.preview.charges.totalPaise);

    const exit = await place(funded, 'RELIANCE', 130_000, { side: 'SELL', quantity: 75 });
    expect(exit.status).toBe('FILLED');
    if (exit.status !== 'FILLED') return;
    expect(exit.positionStatus).toBe('CLOSED');
    expect(exit.preview.fill.fillPaise).toBe(129_935); // sell slips down
    expect(exit.preview.charges.dpChargePaise).toBe(1534); // first CNC sell of the day pays DP

    // Hand calculation: proceeds − cost − every charge, with the engine as the calculator.
    const leg = (side: 'BUY' | 'SELL', quantity: number, pricePaise: number) => ({ side, product: 'CNC' as const, exchange: 'NSE' as const, quantity, pricePaise: pricePaise as never });
    const cost = 50 * 125_815 + 25 * 130_065; // 9,542,375
    const proceeds = 75 * 129_935; // 9,745,125
    const charges = calculateCharges(leg('BUY', 50, 125_815), rates).totalPaise + calculateCharges(leg('BUY', 25, 130_065), rates).totalPaise + calculateCharges(leg('SELL', 75, 129_935), rates).totalPaise;
    const expectedNet = proceeds - cost - charges;
    expect(expectedNet).toBe(202_750 - charges);
    expect(exit.realisedNetPnlPaise).toBe(expectedNet);

    [pos] = await db.select().from(positions).where(eq(positions.id, first.positionId));
    expect(pos).toMatchObject({ status: 'CLOSED', quantity: 0, avgExitPaise: 129_935, realisedPnlPaise: 202_750, totalChargesPaise: charges, netPnlPaise: expectedNet, exitReason: 'MANUAL', tradeStyle: 'INTRADAY', holdingPeriodSec: 0 });
    // R-multiple: net over (₹28.15 risk per share × 75 shares)
    expect(Number(pos!.rMultiple)).toBeCloseTo(expectedNet / (2815 * 75), 3);

    // The ledger identity: cash moved by exactly the net P&L.
    expect(await getCashBalance(funded)).toBe(50_000_000 + expectedNet);

    // And the dashboard's five numbers read straight off the closed position.
    const { getAccountSummary } = await import('@/lib/db/queries/account');
    expect(await getAccountSummary(funded)).toMatchObject({
      cashPaise: 50_000_000 + expectedNet,
      closedCount: 1,
      winCount: 1,
      grossPnlPaise: 202_750,
      totalChargesPaise: charges,
      realisedPnlPaise: expectedNet,
      tradeCount: 3,
      openHoldings: 0,
      openPositions: 0,
    });
  });

  it('a partial exit leaves the position open with the rest', async () => {
    const { db } = await import('@/lib/db');
    const { positions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const entry = await place(funded, 'TCS', 412_000, { quantity: 10 });
    const exit = await place(funded, 'TCS', 412_000, { side: 'SELL', quantity: 4 });
    expect(exit.status).toBe('FILLED');
    if (entry.status !== 'FILLED' || exit.status !== 'FILLED') return;
    expect(exit.positionStatus).toBe('OPEN');
    expect(exit.realisedNetPnlPaise).toBeNull();
    const [pos] = await db.select().from(positions).where(eq(positions.id, entry.positionId));
    expect(pos).toMatchObject({ status: 'OPEN', quantity: 6, avgExitPaise: exit.preview.fill.fillPaise });
    expect(pos!.realisedPnlPaise).toBeLessThan(0); // slipped up on the way in, down on the way out
  });

  it('records an insufficient-funds attempt as REJECTED, naming the charges, and moves nothing else', async () => {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { db } = await import('@/lib/db');
    const { journalEntries, orders } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    // §D.9's easy bug: ₹500 cash, one share at ₹499.50 — the shares fit, the shares plus charges do not.
    const r = await place(broke, 'SBIN', 49_950, { quantity: 1, thesis: 'Testing the edge of my account' });
    expect(r.status).toBe('REJECTED');
    if (r.status !== 'REJECTED') return;
    expect(r.orderId).not.toBeNull();
    expect(r.reason).toMatch(/Insufficient funds/);
    expect(r.reason).toMatch(/in charges/);
    expect(r.field).toBe('quantity');

    const [order] = await db.select().from(orders).where(eq(orders.id, r.orderId!));
    expect(order).toMatchObject({ status: 'REJECTED', rejectionReason: r.reason });
    const [j] = await db.select().from(journalEntries).where(eq(journalEntries.orderId, r.orderId!));
    expect(j?.thesis).toBe('Testing the edge of my account');

    const c = await counts();
    expect(c).toMatchObject({ orders: 1, journal: 1, trades: 0, positions: 0, breakdowns: 0 });
    expect(await getCashBalance(broke)).toBe(50_000);
  });

  it('records a sell with nothing to sell as REJECTED', async () => {
    const r = await place(funded, 'INFY', 152_000, { side: 'SELL', quantity: 10 });
    expect(r).toMatchObject({ status: 'REJECTED', reason: 'Nothing to sell: no open CNC position in INFY' });
    if (r.status === 'REJECTED') expect(r.orderId).not.toBeNull();

    await place(funded, 'INFY', 152_000, { side: 'BUY', quantity: 5 });
    const over = await place(funded, 'INFY', 152_000, { side: 'SELL', quantity: 10 });
    expect(over).toMatchObject({ status: 'REJECTED', reason: 'You hold 5 INFY (CNC); cannot sell 10' });
    // …and a CNC holding cannot be sold as MIS.
    const wrongProduct = await place(funded, 'INFY', 152_000, { side: 'SELL', product: 'MIS', quantity: 5 });
    expect(wrongProduct).toMatchObject({ status: 'REJECTED', reason: 'Nothing to sell: no open MIS position in INFY' });
  });

  it('keeps CNC and MIS positions in the same scrip apart', async () => {
    const a = await place(funded, 'ITC', 43_500, { product: 'CNC', quantity: 100 });
    const b = await place(funded, 'ITC', 43_500, { product: 'MIS', quantity: 100 });
    expect(a.status).toBe('FILLED');
    expect(b.status).toBe('FILLED');
    if (a.status !== 'FILLED' || b.status !== 'FILLED') return;
    expect(a.positionId).not.toBe(b.positionId);
    expect(b.preview.charges.brokeragePaise).toBeGreaterThan(0); // intraday brokerage
    expect(a.preview.charges.brokeragePaise).toBe(0);
    expect(b.preview.fill.tickPaise).toBe(5); // ₹435 is above the ₹250 band edge
  });

  it('refuses without a row: closed market, stale quote, bad plan geometry, MIS on a trade-for-trade scrip', async () => {
    const { db } = await import('@/lib/db');
    const { instruments } = await import('@/lib/db/schema');
    const start = await counts();

    const afterClose = await place(funded, 'RELIANCE', 125_750, { quantity: 1 }, new Date('2026-09-16T17:00:00+05:30'));
    expect(afterClose).toEqual({ status: 'REJECTED', orderId: null, reason: 'Market is closed — orders are accepted 09:15–15:30 IST on trading days', field: undefined });

    const weekend = await place(funded, 'RELIANCE', 125_750, { quantity: 1 }, new Date('2026-09-19T12:30:00+05:30'));
    expect(weekend.status).toBe('REJECTED');

    const { placeMarketOrder, MAX_QUOTE_AGE_SEC } = await import('@/lib/trading/place-order');
    const w = await world();
    const instrument = (await w.getInstrumentById(ids['RELIANCE']!))!;
    const stale = await placeMarketOrder({
      userId: funded,
      instrument,
      quote: { ...w.quoteFor('RELIANCE', 125_750), quoteTime: new Date(MID_SESSION.getTime() - (MAX_QUOTE_AGE_SEC + 1) * 1000) },
      rates: await w.getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 1, ...journal() },
    });
    expect(stale.status).toBe('REJECTED');
    if (stale.status === 'REJECTED') expect(stale.reason).toMatch(/stale/);

    const badPlan = await place(funded, 'RELIANCE', 125_750, { quantity: 1, plannedSl: 126_000 });
    expect(badPlan).toMatchObject({ status: 'REJECTED', orderId: null, field: 'plannedSl' });

    const [t2t] = await db
      .insert(instruments)
      .values({ symbol: 'T2TTEST', exchange: 'NSE', yahooSymbol: 'T2TTEST.NS', isin: 'INE000T2T001', companyName: 'Trade For Trade Test', series: 'BE', lotSize: 1, isActive: true })
      .returning({ id: instruments.id });
    ids['T2TTEST'] = t2t!.id;
    const mis = await place(funded, 'T2TTEST', 10_000, { product: 'MIS', quantity: 1 });
    expect(mis).toMatchObject({ status: 'REJECTED', orderId: null, field: 'product' });
    if (mis.status === 'REJECTED') expect(mis.reason).toMatch(/trade-for-trade|delivery/i);
    const cnc = await place(funded, 'T2TTEST', 10_000, { product: 'CNC', quantity: 1 });
    expect(cnc.status).toBe('FILLED');

    const end = await counts();
    expect(end.orders).toBe(start.orders + 1); // only the CNC fill became an order
  });

  it('a full close writes the exit journal and completes the entry journal (emotion_post, mistakes, lesson)', async () => {
    const { db } = await import('@/lib/db');
    const { journalEntries } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const entry = await place(funded, 'SBIN', 81_000, { quantity: 10, thesis: 'PSU bank momentum into results' });
    const exit = await place(funded, 'SBIN', 81_000, {
      side: 'SELL',
      quantity: 10,
      thesis: 'Nerves — closing flat before the number',
      emotionPre: 'anxious',
      mistakes: ['early_exit', 'no_plan'],
      lesson: 'Decide the exit before the entry.',
    });
    expect(entry.status).toBe('FILLED');
    expect(exit.status).toBe('FILLED');
    if (entry.status !== 'FILLED' || exit.status !== 'FILLED') return;

    const [exitJournal] = await db.select().from(journalEntries).where(eq(journalEntries.orderId, exit.orderId));
    expect(exitJournal).toMatchObject({ thesis: 'Nerves — closing flat before the number', emotionPre: 'anxious', mistakes: ['early_exit', 'no_plan'], lesson: 'Decide the exit before the entry.' });

    const [entryJournal] = await db.select().from(journalEntries).where(eq(journalEntries.orderId, entry.orderId));
    expect(entryJournal).toMatchObject({ thesis: 'PSU bank momentum into results', emotionPre: 'calm', emotionPost: 'anxious', mistakes: ['early_exit', 'no_plan'], lesson: 'Decide the exit before the entry.' });
  });

  it('a partial exit leaves the entry journal’s after-half empty', async () => {
    const { db } = await import('@/lib/db');
    const { journalEntries } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const entry = await place(funded, 'HDFCBANK', 168_500, { quantity: 10 });
    await place(funded, 'HDFCBANK', 168_500, { side: 'SELL', quantity: 4, mistakes: ['moved_sl'] });
    if (entry.status !== 'FILLED') return;
    const [j] = await db.select().from(journalEntries).where(eq(journalEntries.orderId, entry.orderId));
    expect(j?.emotionPost).toBeNull();
    expect(j?.mistakes).toBeNull();
  });

  it('the seed can still wipe and re-run once seed users have traded (dev "reset database")', async () => {
    const { seedDatabase } = await import('@/lib/db/seed');
    await place(funded, 'RELIANCE', 125_750, { quantity: 1 });
    await expect(seedDatabase()).resolves.toBeDefined(); // charge_breakdowns → trades has no cascade
    // Only the seed's own positions remain (holdings@ ×2, intraday@ ×1), every one flagged.
    const { db } = await import('@/lib/db');
    const { orders } = await import('@/lib/db/schema');
    const rows = await db.select({ seed: orders.isSeedData }).from(orders);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.seed)).toBe(true);
    expect(await counts()).toMatchObject({ orders: 3, trades: 3, breakdowns: 3, positions: 3 });
  }, 90_000);
});
