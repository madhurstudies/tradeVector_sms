import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * The automation on a real database: stops, targets, resting limits, the
 * 15:20 square-off with its penalty, corporate actions — each decided on
 * pinned bars, each written through `placeMarketOrder`, each reconciled
 * against the ledger to the paisa.
 */
describe.skipIf(!HAS_TEST_DB)('automation', () => {
  const WED_1230 = new Date('2026-09-16T12:30:00+05:30');
  const WED_1540 = new Date('2026-09-16T15:40:00+05:30');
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
  }, 90_000);

  beforeEach(async () => {
    const { db } = await import('@/lib/db');
    const { sql } = await import('drizzle-orm');
    const { clearCandleCache } = await import('@/lib/chart/candle-cache');
    clearCandleCache();
    await db.execute(sql`DELETE FROM queued_orders WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM order_modifications WHERE order_id IN (SELECT id FROM orders WHERE user_id = ${funded})`);
    await db.execute(sql`DELETE FROM journal_entries WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM charge_breakdowns WHERE trade_id IN (SELECT id FROM trades WHERE user_id = ${funded})`);
    await db.execute(sql`DELETE FROM trades WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM positions WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM orders WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM ledger_entries WHERE user_id = ${funded} AND entry_type NOT IN ('DEPOSIT', 'WITHDRAWAL')`);
    await db.execute(sql`DELETE FROM corporate_actions`);
  }, 120_000);

  /** One-minute bars on 16 Sep from `hhmm` prices [o, h, l, c] in rupees. */
  function bars(day: string, list: [string, number, number, number, number][]) {
    return list.map(([hhmm, o, h, l, c]) => ({
      start: new Date(`${day}T${hhmm}:00+05:30`),
      openPaise: Math.round(o * 100) as never,
      highPaise: Math.round(h * 100) as never,
      lowPaise: Math.round(l * 100) as never,
      closePaise: Math.round(c * 100) as never,
      volume: 1000,
    }));
  }

  async function world(at: Date, pinned: Record<string, ReturnType<typeof bars>> = {}, byTimeframe: Record<string, Partial<Record<string, ReturnType<typeof bars>>>> = {}) {
    const { FixedClock } = await import('@/lib/time/clock');
    const { MarketClock } = await import('@/lib/market/market-clock');
    const { FixtureProvider } = await import('@/lib/market/fixture-provider');
    const { TIMEFRAMES } = await import('@/lib/market/timeframes');
    const { paise } = await import('@/lib/money');
    const marketClock = new MarketClock(new FixedClock(at), new Set());
    const provider = new FixtureProvider();
    provider.setQuote('RELIANCE', { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: paise(125_750), dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 900_000), source: 'fixture' });
    provider.setQuote('TCS', { symbol: 'TCS', exchange: 'NSE', ltpPaise: paise(412_000), prevClosePaise: paise(412_000), dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 900_000), source: 'fixture' });
    // The same pinned bars answer every timeframe, so the test controls the walk whatever the cursor picks.
    for (const [symbol, b] of Object.entries(pinned)) for (const tf of TIMEFRAMES) provider.setCandles(symbol, tf.id, b);
    for (const [symbol, byTf] of Object.entries(byTimeframe)) for (const [tfId, b] of Object.entries(byTf)) provider.setCandles(symbol, tfId as never, b!);
    return { marketClock, provider };
  }

  type Events = Record<string, { actionType: 'SPLIT' | 'BONUS' | 'DIVIDEND'; exDate: string; ratioFrom?: number; ratioTo?: number; amountPaise?: number }[]>;

  /** `scope` = 'me' (funded@local, like the in-session check) or 'everyone' (like the job); `events` plays the provider's corporate events per symbol. */
  async function run(at: Date, pinned: Record<string, ReturnType<typeof bars>> = {}, scope: 'me' | 'everyone' = 'me', opts: { events?: Events; byTimeframe?: Parameters<typeof world>[2]; quotes?: Record<string, Partial<import('@/lib/market/provider').Quote>> } = {}) {
    const userId = scope === 'me' ? funded : undefined;
    const { runAutomation } = await import('@/lib/trading/automation');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const w = await world(at, pinned, opts.byTimeframe);
    const log: string[] = [];
    const getEvents = opts.events ? async (i: { symbol: string }) => (opts.events![i.symbol] ?? []) as never : undefined;
    for (const [symbol, q] of Object.entries(opts.quotes ?? {})) w.provider.setQuote(symbol, { ...(await w.provider.getQuote(symbol))!, ...q });
    const getQuotes = async (targets: { id: number; symbol: string }[]) => new Map(await Promise.all(targets.map(async (t) => [t.id, (await w.provider.getQuote(t.symbol))!] as const)));
    const summary = await runAutomation({ ...w, userId, getRates: getActiveRates, getSquareOffPenalty: async () => paise(5000), log: (m) => log.push(m), getEvents, getQuotes });
    return { summary, log };
  }

  const journal = () => ({ thesis: 'Breakout above 1250 on volume', setupTag: 'breakout' as const, conviction: 4, emotionPre: 'calm' as const, mistakes: [] as never[], lesson: null, orderType: 'MARKET' as const, limitPrice: null });

  async function buy(symbol: string, ltp: number, qty: number, product: 'CNC' | 'MIS', sl: number | null, target: number | null, at = WED_1230) {
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const w = await world(at);
    const instrument = (await getInstrumentById(ids[symbol]!))!;
    const r = await placeMarketOrder({
      userId: funded,
      instrument,
      quote: { symbol, exchange: 'NSE', ltpPaise: paise(ltp), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 900_000), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'BUY', product, quantity: qty, plannedSl: sl === null ? null : paise(sl), plannedTarget: target === null ? null : paise(target), ...journal() },
    });
    if (r.status !== 'FILLED') throw new Error(r.reason);
    return r;
  }

  async function position(id: number) {
    const { db } = await import('@/lib/db');
    const { positions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    return (await db.select().from(positions).where(eq(positions.id, id)))[0]!;
  }

  async function exitTrade(positionId: number) {
    const { db } = await import('@/lib/db');
    const { chargeBreakdowns, orders, trades } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const [t] = await db.select().from(trades).where(and(eq(trades.positionId, positionId), eq(trades.side, 'SELL')));
    const [o] = t ? await db.select().from(orders).where(eq(orders.id, t.orderId)) : [];
    const [c] = t ? await db.select().from(chargeBreakdowns).where(eq(chargeBreakdowns.tradeId, t.id)) : [];
    return { trade: t, order: o, charges: c };
  }

  async function cash() {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    return getCashBalance(funded);
  }

  it('a stop loss is hit on the first bar whose low touches it, the exit is at the stop with slippage, the ledger reconciles', async () => {
    const before = await cash();
    const entry = await buy('RELIANCE', 125_750, 50, 'CNC', 123_000, 131_000);
    const day = bars('2026-09-16', [
      ['12:30', 1258, 1262, 1255, 1256], // the entry bar: skipped even though… nothing here anyway
      ['12:31', 1256, 1258, 1250, 1252],
      ['12:32', 1252, 1253, 1229.95, 1235], // low touches ₹1,230
      ['12:33', 1235, 1240, 1200, 1210], // lower still: must not matter
    ]);
    const { summary, log } = await run(new Date('2026-09-16T12:40:00+05:30'), { RELIANCE: day });
    expect(summary).toMatchObject({ stopsHit: 1, targetsHit: 0, limitsFilled: 0, squaredOff: 0, waiting: 0 });
    expect(log.join('\n')).toMatch(/stop loss hit on the 12:32 bar/);
    const pos = await position(entry.positionId);
    expect(pos.status).toBe('CLOSED');
    expect(pos.exitReason).toBe('SL_HIT');
    const { trade, order, charges } = await exitTrade(entry.positionId);
    expect(order!.orderType).toBe('SL_M');
    expect(order!.triggerPricePaise).toBe(123_000);
    expect(trade!.referenceLtpPaise).toBe(123_000);
    expect(trade!.fillPricePaise).toBe(122_935); // 1,230 − 5 bps = 0.615 → 1,229.385 → down to 1,229.35
    expect(trade!.fillMethod).toBe('candle_reconstruct');
    expect(trade!.quoteTime!.toISOString()).toBe('2026-09-16T07:02:00.000Z'); // the 12:32 bar
    expect(trade!.executedAt.toISOString()).toBe('2026-09-16T07:10:00.000Z'); // when the evaluation ran
    expect(charges!.squareoffPenaltyPaise).toBe(0);
    // Closing cash − opening cash = net P&L, to the paisa.
    expect((await cash()) - before).toBe(pos.netPnlPaise);
    expect(pos.netPnlPaise).toBeLessThan(0);
    expect(Number(pos.rMultiple)).toBeLessThan(-1); // lost slightly more than 1R (slippage, charges)
  }, 120_000);

  it('a target is hit on the high and fills exactly at the target, no slippage; both in one bar → the stop', async () => {
    const a = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, 131_000);
    let out = await run(new Date('2026-09-16T13:00:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:45', 1290, 1310.5, 1288, 1300]]) });
    expect(out.summary.targetsHit).toBe(1);
    let pos = await position(a.positionId);
    expect(pos.exitReason).toBe('TP_HIT');
    let t = await exitTrade(a.positionId);
    expect(t.trade!.fillPricePaise).toBe(131_000);
    expect(t.order!.orderType).toBe('LIMIT');
    expect(t.order!.limitPricePaise).toBe(131_000);
    expect(t.charges!.slippageCostPaise).toBe(0);
    expect(Number(pos.rMultiple)).toBeGreaterThan(1.5);

    const b = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, 131_000, new Date('2026-09-16T13:05:00+05:30'));
    out = await run(new Date('2026-09-16T13:30:00+05:30'), { RELIANCE: bars('2026-09-16', [['13:10', 1250, 1315, 1225, 1260]]) });
    expect(out.summary).toMatchObject({ stopsHit: 1, targetsHit: 0 });
    pos = await position(b.positionId);
    expect(pos.exitReason).toBe('SL_HIT');
    t = await exitTrade(b.positionId);
    expect(t.trade!.referenceLtpPaise).toBe(123_000);
  }, 120_000);

  it('a gap through the stop fills at the bar’s open, and the walk resumes from where it stopped last time', async () => {
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, null);
    // First pass: calm bars, nothing happens, the cursor advances.
    let out = await run(new Date('2026-09-16T12:45:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:31', 1256, 1258, 1250, 1252], ['12:32', 1252, 1256, 1249, 1255]]) });
    expect(out.summary.stopsHit).toBe(0);
    expect((await position(entry.positionId)).stopsCheckedAt!.toISOString()).toBe('2026-09-16T07:02:00.000Z');
    // Second pass: the feed now shows a bar that opened ₹30 below the stop (bars before the cursor are ignored even if they breach).
    out = await run(new Date('2026-09-16T13:00:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:30', 1, 1, 1, 1], ['12:31', 1256, 1258, 1250, 1252], ['12:32', 1252, 1256, 1249, 1255], ['12:33', 1200, 1210, 1195, 1205]]) });
    expect(out.summary.stopsHit).toBe(1);
    const t = await exitTrade(entry.positionId);
    expect(t.trade!.referenceLtpPaise).toBe(120_000); // the open, not the ₹1,230 stop
  }, 120_000);

  it('a position without a plan is never touched; one whose plan is edited is re-evaluated against the new plan', async () => {
    const none = await buy('RELIANCE', 125_750, 5, 'CNC', null, null);
    const out = await run(new Date('2026-09-16T13:00:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:31', 1000, 1000, 1000, 1000]]) });
    expect(out.summary.stopsHit).toBe(0);
    expect((await position(none.positionId)).status).toBe('OPEN');
    const { updatePlan } = await import('@/lib/trading/plan');
    const { paise } = await import('@/lib/money');
    const r = await updatePlan({ userId: funded, positionId: none.positionId, plannedSl: paise(120_000), plannedTarget: null, reason: 'adding a stop', now: new Date('2026-09-16T13:01:00+05:30') });
    expect(r.ok).toBe(true);
    const out2 = await run(new Date('2026-09-16T13:05:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:31', 1000, 1000, 1000, 1000], ['13:02', 1150, 1160, 1100, 1120]]) });
    expect(out2.summary.stopsHit).toBe(1);
    // The plan dates from 13:01: the 12:31 bar at ₹1,000 is not a stop-out, the 13:02 bar is — at min(stop, open) = ₹1,150.
    const t = await exitTrade(none.positionId);
    expect(t.trade!.quoteTime!.toISOString()).toBe('2026-09-16T07:32:00.000Z');
    expect(t.trade!.referenceLtpPaise).toBe(115_000);
  }, 120_000);

  it('the bar in progress is walked but not consumed: a touch later in that minute is caught on the next run', async () => {
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, null);
    // 12:33:20 — the 12:33 bar has 20 s of data so far, low ₹1,250.
    let out = await run(new Date('2026-09-16T12:33:20+05:30'), { RELIANCE: bars('2026-09-16', [['12:31', 1256, 1258, 1250, 1252], ['12:32', 1252, 1256, 1249, 1255], ['12:33', 1255, 1256, 1250, 1251]]) });
    expect(out.summary.stopsHit).toBe(0);
    expect((await position(entry.positionId)).stopsCheckedAt!.toISOString()).toBe('2026-09-16T07:02:00.000Z'); // 12:32 — the last COMPLETE bar
    // 12:35 — the 12:33 bar finished with a low of ₹1,225, through the stop.
    out = await run(new Date('2026-09-16T12:35:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:31', 1256, 1258, 1250, 1252], ['12:32', 1252, 1256, 1249, 1255], ['12:33', 1255, 1256, 1225, 1251], ['12:34', 1251, 1256, 1250, 1255]]) });
    expect(out.summary.stopsHit).toBe(1);
    expect((await exitTrade(entry.positionId)).trade!.quoteTime!.toISOString()).toBe('2026-09-16T07:03:00.000Z');
    // A touch in the bar in progress still exits at once — it happened.
    const b = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, null, new Date('2026-09-16T12:40:00+05:30'));
    out = await run(new Date('2026-09-16T12:41:30+05:30'), { RELIANCE: bars('2026-09-16', [['12:40', 1256, 1258, 1250, 1252], ['12:41', 1252, 1253, 1229, 1235]]) });
    expect(out.summary.stopsHit).toBe(1);
    expect((await position(b.positionId)).status).toBe('CLOSED');
  }, 120_000);

  it('an MIS position with a stop is never stopped out after 15:20 — the square-off at the 15:20 bar comes first', async () => {
    const before = await cash();
    const entry = await buy('RELIANCE', 125_750, 100, 'MIS', 124_000, null);
    const day = bars('2026-09-16', [['15:19', 1261, 1263, 1260, 1262], ['15:20', 1262.5, 1264, 1261, 1263], ['15:25', 1241, 1242, 1238, 1239]]);
    const out = await run(WED_1540, { RELIANCE: day });
    expect(out.summary).toMatchObject({ stopsHit: 0, squaredOff: 1 });
    const pos = await position(entry.positionId);
    expect(pos.exitReason).toBe('AUTO_SQUAREOFF');
    const { trade, charges } = await exitTrade(entry.positionId);
    expect(trade!.referenceLtpPaise).toBe(126_250);
    expect(charges!.squareoffPenaltyPaise).toBe(5_900);
    expect((await cash()) - before).toBe(pos.netPnlPaise);
    // An overdue MIS position with a stop: the next day's bars do not stop it out either; yesterday's 15:20 does.
    const late = await buy('TCS', 412_000, 1, 'MIS', 400_000, null, new Date('2026-09-15T12:30:00+05:30'));
    const out2 = await run(new Date('2026-09-16T11:35:00+05:30'), { TCS: [...bars('2026-09-15', [['15:20', 4110, 4112, 4108, 4111]]), ...bars('2026-09-16', [['09:30', 3990, 3995, 3980, 3990]])] });
    expect(out2.summary).toMatchObject({ stopsHit: 0, squaredOff: 1 });
    expect((await exitTrade(late.positionId)).trade!.referenceLtpPaise).toBe(411_000);
  }, 120_000);

  it('a queued market order filled at the open starts its stop walk at 09:15: a dip before the fill job ran still stops it out', async () => {
    const { queueOrder, fillQueuedOrders } = await import('@/lib/trading/queue-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const w = await world(new Date('2026-09-15T20:00:00+05:30'));
    const q = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_000), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-15T15:29:00+05:30'), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 10, plannedSl: paise(123_000), plannedTarget: null, ...journal() },
    });
    expect(q.status).toBe('QUEUED');
    const w2 = await world(new Date('2026-09-16T09:35:00+05:30'));
    const s = await fillQueuedOrders({
      marketClock: w2.marketClock,
      userId: funded,
      getRates: getActiveRates,
      getQuotes: async () => new Map([[instrument.id, { symbol: 'RELIANCE', exchange: 'NSE' as const, ltpPaise: paise(126_000), prevClosePaise: null, dayOpenPaise: paise(125_000), dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-16T09:34:00+05:30'), source: 'test' }]]),
    });
    expect(s.filled).toBe(1);
    const { db } = await import('@/lib/db');
    const { positions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [p] = await db.select().from(positions).where(eq(positions.userId, funded));
    expect(p!.stopsCheckedAt!.toISOString()).toBe('2026-09-16T03:44:59.999Z'); // just before 09:15: the fill IS the open, the whole opening bar comes after it
    // The opening bar itself dipped through the ₹1,230 stop before anyone looked.
    const out = await run(new Date('2026-09-16T09:36:00+05:30'), { RELIANCE: bars('2026-09-16', [['09:15', 1250, 1252, 1225, 1240], ['09:20', 1240, 1262, 1239, 1260]]) });
    expect(out.summary.stopsHit).toBe(1);
    expect((await exitTrade(p!.id)).trade!.quoteTime!.toISOString()).toBe('2026-09-16T03:45:00.000Z');
  }, 120_000);

  it('an add-on buy that brings the first plan starts the walk at the add-on, not at the original entry', async () => {
    const first = await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const addOn = await buy('RELIANCE', 125_500, 5, 'CNC', 123_000, null, new Date('2026-09-16T14:00:00+05:30'));
    expect(addOn.positionId).toBe(first.positionId);
    expect((await position(first.positionId)).stopsCheckedAt!.toISOString()).toBe('2026-09-16T08:30:00.000Z');
    // Tuesday dipped to ₹1,228 — before the stop existed. Not a stop-out.
    const out = await run(new Date('2026-09-16T14:10:00+05:30'), { RELIANCE: [...bars('2026-09-15', [['13:00', 1240, 1241, 1228, 1235]]), ...bars('2026-09-16', [['14:05', 1255, 1256, 1250, 1252]])] });
    expect(out.summary.stopsHit).toBe(0);
    expect((await position(first.positionId)).status).toBe('OPEN');
    // A position that already has a plan — even half of one — keeps it whole: the add-on's fields are not judged on bars from before they existed.
    const tOnly = await buy('TCS', 412_000, 1, 'CNC', null, 430_000, new Date('2026-09-16T14:00:00+05:30'));
    await buy('TCS', 412_000, 1, 'CNC', 400_000, 425_000, new Date('2026-09-16T14:01:00+05:30'));
    expect(await position(tOnly.positionId)).toMatchObject({ quantity: 2, plannedSlPaise: null, plannedTargetPaise: 430_000 });
  }, 120_000);

  it('two runs racing on the same stop: one exit, no REJECTED order for the loser', async () => {
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, null);
    const day = { RELIANCE: bars('2026-09-16', [['12:32', 1252, 1253, 1229, 1235]]) };
    const [a, b] = await Promise.all([run(new Date('2026-09-16T12:40:00+05:30'), day), run(new Date('2026-09-16T12:40:00+05:30'), day)]);
    expect(a.summary.stopsHit + b.summary.stopsHit).toBe(1);
    expect((await position(entry.positionId)).status).toBe('CLOSED');
    const { db } = await import('@/lib/db');
    const { orders } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const rows = await db.select({ side: orders.side, status: orders.status }).from(orders).where(eq(orders.userId, funded));
    expect(rows).toEqual([{ side: 'BUY', status: 'FILLED' }, { side: 'SELL', status: 'FILLED' }]); // nothing "Nothing to sell"
    // A run that judged the position before a split was applied must not sell half of it: the exit is refused without a row.
    const later = await buy('RELIANCE', 125_750, 50, 'CNC', 123_000, null, new Date('2026-09-15T12:45:00+05:30')); // held before the ex-date
    const { recordActions } = await import('@/lib/trading/corporate-actions');
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    await recordActions(ids.RELIANCE!, [{ actionType: 'SPLIT', exDate: '2026-09-16', ratioFrom: 1, ratioTo: 2 }], 'manual', db);
    await run(new Date('2026-09-16T12:50:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:48', 630, 631, 629, 630]]) });
    expect((await position(later.positionId)).quantity).toBe(100);
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const stale = await placeMarketOrder({ userId: funded, instrument, quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(64_000), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-16T12:47:00+05:30'), source: 'candle_reconstruct' }, rates: await getActiveRates(funded), marketClock: (await world(new Date('2026-09-16T12:50:00+05:30'))).marketClock, input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 50, plannedSl: null, plannedTarget: null, ...journal() }, execution: { kind: 'SL_HIT', barStart: new Date('2026-09-16T12:47:00+05:30'), exact: false, pricePaise: paise(123_000) } });
    expect(stale).toMatchObject({ status: 'REJECTED', orderId: null });
    expect(await position(later.positionId)).toMatchObject({ status: 'OPEN', quantity: 100 });
  }, 120_000);

  it('a resting SELL LIMIT that closes the position refreshes the analytics; one placed mid-bar fills at the limit, not at an open from before it existed', async () => {
    const { queueOrder } = await import('@/lib/trading/queue-order');
    const { readAnalytics } = await import('@/lib/analytics/cache');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const at = new Date('2026-09-16T12:40:30+05:30');
    const w = await world(at);
    const q = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 30_000), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 10, plannedSl: null, plannedTarget: null, ...journal(), orderType: 'LIMIT', limitPrice: paise(126_000) },
    });
    expect(q.status).toBe('QUEUED');
    // The 12:40 bar opened at ₹1,262 — before the order — and its high reaches the limit: the fill is the limit.
    const runAt = new Date('2026-09-16T12:42:00+05:30');
    const out = await run(runAt, { RELIANCE: bars('2026-09-16', [['12:40', 1262, 1263, 1255, 1258]]) });
    expect(out.summary.limitsFilled).toBe(1);
    expect((await exitTrade(entry.positionId)).trade!.fillPricePaise).toBe(126_000);
    expect((await position(entry.positionId)).status).toBe('CLOSED');
    const fresh = await readAnalytics(funded, new Date('2026-09-16T13:00:00+05:30'));
    expect(fresh.computedAt.toISOString()).toBe(runAt.toISOString());
    expect(fresh.payload.curve.map((c) => c.positionId)).toEqual([entry.positionId]);
    // A resting SELL LIMIT for more shares than are left when its bar comes is the trader's own refusal: a REJECTED order row, the request resolved.
    const again = await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-16T12:45:00+05:30'));
    const w2 = await world(new Date('2026-09-16T12:46:00+05:30'));
    const q2 = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-16T12:45:30+05:30'), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w2.marketClock,
      input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 10, plannedSl: null, plannedTarget: null, ...journal(), orderType: 'LIMIT', limitPrice: paise(126_000) },
    });
    expect(q2.status).toBe('QUEUED');
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const partial = await placeMarketOrder({ userId: funded, instrument, quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-16T12:47:30+05:30'), source: 'test' }, rates: await getActiveRates(funded), marketClock: (await world(new Date('2026-09-16T12:48:00+05:30'))).marketClock, input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 4, plannedSl: null, plannedTarget: null, ...journal() } });
    expect(partial.status).toBe('FILLED');
    const out2 = await run(new Date('2026-09-16T12:52:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:50', 1259, 1261, 1258, 1260]]) });
    expect(out2.summary).toMatchObject({ limitsFilled: 0, limitsRejected: 1 });
    const { db } = await import('@/lib/db');
    const { orders, queuedOrders } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [row] = await db.select().from(queuedOrders).where(eq(queuedOrders.id, q2.status === 'QUEUED' ? q2.queuedId : 0));
    expect(row!.status).toBe('REJECTED');
    const [rejected] = await db.select().from(orders).where(eq(orders.id, row!.orderId!));
    expect(rejected!.rejectionReason).toMatch(/cannot sell 10/);
    expect((await position(again.positionId)).quantity).toBe(6);
  }, 120_000);

  it('the in-session check records the day’s split from the provider before it judges a stop against post-split bars', async () => {
    const entry = await buy('RELIANCE', 125_750, 50, 'CNC', 123_000, 131_000, new Date('2026-09-16T12:30:00+05:30'));
    const events: Events = { RELIANCE: [{ actionType: 'SPLIT', exDate: '2026-09-17', ratioFrom: 1, ratioTo: 2 }] };
    const out = await run(new Date('2026-09-17T09:31:00+05:30'), { RELIANCE: bars('2026-09-17', [['09:15', 630, 632, 628, 631], ['09:20', 631, 633, 629, 632]]) }, 'me', { events });
    expect(out.summary).toMatchObject({ corporateRecorded: 1, corporateApplied: 1, stopsHit: 0 });
    expect(await position(entry.positionId)).toMatchObject({ status: 'OPEN', quantity: 100, plannedSlPaise: 61_500 });
  }, 120_000);

  it('a scrip that gapped 25 % with nothing on file is a split until proven otherwise: its plan waits; recording the split lifts the hold', async () => {
    const { recordActions } = await import('@/lib/trading/corporate-actions');
    const { db } = await import('@/lib/db');
    const { paise } = await import('@/lib/money');
    const entry = await buy('RELIANCE', 125_750, 50, 'CNC', 123_000, 131_000, new Date('2026-09-15T12:30:00+05:30'));
    const halved = { RELIANCE: { dayOpenPaise: paise(62_900), prevClosePaise: paise(125_750) } };
    const day = { RELIANCE: bars('2026-09-16', [['09:15', 629, 632, 628, 631], ['09:20', 631, 633, 629, 632]]) };
    let out = await run(new Date('2026-09-16T09:31:00+05:30'), day, 'me', { quotes: halved });
    expect(out.summary).toMatchObject({ stopsHit: 0, waiting: 1 });
    expect(out.log.join('\n')).toMatch(/-49\.98 % from the previous close with no corporate action on file — split\?/);
    expect(await position(entry.positionId)).toMatchObject({ status: 'OPEN', quantity: 50, plannedSlPaise: 123_000, stopsCheckedAt: new Date('2026-09-15T12:30:00+05:30') }); // the cursor did not move either
    // On file but not yet applied (a job mid-flight) still holds it; applied, the plan — now ₹615 / ₹655 — is judged on the same bars without a touch.
    await recordActions(ids.RELIANCE!, [{ actionType: 'SPLIT', exDate: '2026-09-16', ratioFrom: 1, ratioTo: 2 }], 'manual', db);
    const { instrumentsWithActionBetween } = await import('@/lib/db/queries/corporate-actions');
    expect((await instrumentsWithActionBetween([ids.RELIANCE!], '2026-09-09', '2026-09-16', db, { appliedOnly: true })).size).toBe(0);
    expect((await instrumentsWithActionBetween([ids.RELIANCE!], '2026-09-09', '2026-09-16', db)).size).toBe(1);
    out = await run(new Date('2026-09-16T09:32:00+05:30'), day, 'me', { quotes: halved });
    expect(out.summary).toMatchObject({ corporateApplied: 1, stopsHit: 0, waiting: 0 });
    expect(await position(entry.positionId)).toMatchObject({ status: 'OPEN', quantity: 100, plannedSlPaise: 61_500, plannedTargetPaise: 65_500 });
  }, 120_000);

  it('a queued SELL on the ex-date sells post-split shares at the post-split open — the split is applied before the fill', async () => {
    const { queueOrder, fillQueuedOrders } = await import('@/lib/trading/queue-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-16T12:30:00+05:30'));
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const w = await world(new Date('2026-09-16T20:00:00+05:30'));
    const q = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-16T15:29:00+05:30'), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 10, plannedSl: null, plannedTarget: null, ...journal() },
    });
    expect(q.status).toBe('QUEUED');
    const w2 = await world(new Date('2026-09-17T09:35:00+05:30'));
    const s = await fillQueuedOrders({
      marketClock: w2.marketClock,
      userId: funded,
      getRates: getActiveRates,
      getEvents: async () => [{ actionType: 'SPLIT', exDate: '2026-09-17', ratioFrom: 1, ratioTo: 2 }],
      getQuotes: async () => new Map([[instrument.id, { symbol: 'RELIANCE', exchange: 'NSE' as const, ltpPaise: paise(63_100), prevClosePaise: paise(125_750), dayOpenPaise: paise(63_000), dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-17T09:34:00+05:30'), source: 'test' }]]),
    });
    expect(s.filled).toBe(1);
    const pos = await position(entry.positionId);
    expect(pos).toMatchObject({ status: 'OPEN', quantity: 10, avgEntryPaise: 62_908 }); // 10 of the 20 post-split shares sold
    const { trade } = await exitTrade(entry.positionId);
    expect(trade!.referenceLtpPaise).toBe(63_000);
    expect(pos.realisedPnlPaise).toBe(10 * trade!.fillPricePaise - (10 * 125_815 - 62_908 * 10)); // proceeds − (paid − what the 10 left carry)
  }, 120_000);

  it('MIS cannot be opened at or after 15:20, and a resting MIS limit is not filled on a bar from then on', async () => {
    await expect(buy('RELIANCE', 125_750, 10, 'MIS', null, null, new Date('2026-09-16T15:21:00+05:30'))).rejects.toThrow(/15:20/);
    await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-16T15:21:00+05:30')); // CNC still fine
    const { queueOrder } = await import('@/lib/trading/queue-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const at = new Date('2026-09-16T15:10:00+05:30');
    const w = await world(at);
    const q = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 30_000), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'BUY', product: 'MIS', quantity: 10, plannedSl: null, plannedTarget: null, ...journal(), orderType: 'LIMIT', limitPrice: paise(125_000) },
    });
    expect(q.status).toBe('QUEUED');
    const out = await run(WED_1540, { RELIANCE: bars('2026-09-16', [['15:15', 1256, 1257, 1252, 1255], ['15:22', 1255, 1256, 1249, 1250]]) });
    expect(out.summary).toMatchObject({ limitsFilled: 0, squaredOff: 0 });
    // A MIS market order queued overnight fills at the open even when the fill job only gets to it at 15:25 — the fill is dated 09:15.
    const { fillQueuedOrders } = await import('@/lib/trading/queue-order');
    const w3 = await world(new Date('2026-09-16T20:00:00+05:30'));
    const overnight = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-16T15:29:00+05:30'), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w3.marketClock,
      input: { instrumentId: instrument.id, side: 'BUY', product: 'MIS', quantity: 10, plannedSl: null, plannedTarget: null, ...journal() },
    });
    expect(overnight.status).toBe('QUEUED');
    const w4 = await world(new Date('2026-09-17T15:25:00+05:30'));
    const s = await fillQueuedOrders({
      marketClock: w4.marketClock,
      userId: funded,
      getRates: getActiveRates,
      getQuotes: async () => new Map([[instrument.id, { symbol: 'RELIANCE', exchange: 'NSE' as const, ltpPaise: paise(126_000), prevClosePaise: null, dayOpenPaise: paise(125_000), dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-17T15:24:00+05:30'), source: 'test' }]]),
    });
    expect(s).toMatchObject({ filled: 1, rejected: 0 });
  }, 120_000);

  it('a dividend pays on the shares held on the ex-date, even ones sold that day', async () => {
    const { recordActions } = await import('@/lib/trading/corporate-actions');
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { db } = await import('@/lib/db');
    const { paise } = await import('@/lib/money');
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const at = new Date('2026-09-16T09:30:00+05:30');
    const w = await world(at);
    const r = await placeMarketOrder({ userId: funded, instrument, quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_000), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 60_000), source: 'test' }, rates: await getActiveRates(funded), marketClock: w.marketClock, input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 10, plannedSl: null, plannedTarget: null, ...journal() } });
    expect(r.status === 'FILLED' && r.positionStatus).toBe('CLOSED');
    await recordActions(ids.RELIANCE!, [{ actionType: 'DIVIDEND', exDate: '2026-09-16', amountPaise: paise(550) }], 'yahoo', db);
    const before = await cash();
    const out = await run(new Date('2026-09-16T11:35:00+05:30'), { RELIANCE: bars('2026-09-16', [['11:00', 1250, 1252, 1248, 1251]]) });
    expect(out.summary.corporateApplied).toBe(1);
    expect((await cash()) - before).toBe(10 * 550);
    expect((await position(entry.positionId)).status).toBe('CLOSED');
  }, 120_000);

  it('an overnight position is judged on today’s one-minute bars, not on the five-minute bars that reach back to yesterday', async () => {
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, 127_000, new Date('2026-09-15T12:30:00+05:30'));
    // On 5m the 10:00 bar holds both the target and the stop (stop wins); on 1m the target came first at 10:00, the dip at 10:03.
    const byTimeframe = {
      RELIANCE: {
        '5m': [...bars('2026-09-15', [['15:25', 1256, 1257, 1255, 1256]]), ...bars('2026-09-16', [['10:00', 1255, 1272, 1228, 1240]])],
        '1m': bars('2026-09-16', [['10:00', 1255, 1272, 1260, 1265], ['10:03', 1265, 1266, 1228, 1235]]),
      },
    };
    const out = await run(new Date('2026-09-16T10:10:00+05:30'), {}, 'me', { byTimeframe });
    expect(out.summary).toMatchObject({ targetsHit: 1, stopsHit: 0 });
    expect((await exitTrade(entry.positionId)).trade!.fillPricePaise).toBe(127_000);
  }, 120_000);

  it('a queued SELL that closes the position at the open refreshes the analytics like any other close', async () => {
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const { queueOrder, fillQueuedOrders } = await import('@/lib/trading/queue-order');
    const { readAnalytics } = await import('@/lib/analytics/cache');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const w = await world(new Date('2026-09-15T20:00:00+05:30'));
    const q = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_000), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-15T15:29:00+05:30'), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 10, plannedSl: null, plannedTarget: null, ...journal() },
    });
    expect(q.status).toBe('QUEUED');
    const at = new Date('2026-09-16T09:35:00+05:30');
    const w2 = await world(at);
    const s = await fillQueuedOrders({
      marketClock: w2.marketClock,
      userId: funded,
      getRates: getActiveRates,
      getQuotes: async () => new Map([[instrument.id, { symbol: 'RELIANCE', exchange: 'NSE' as const, ltpPaise: paise(126_000), prevClosePaise: null, dayOpenPaise: paise(127_000), dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-16T09:34:00+05:30'), source: 'test' }]]),
    });
    expect(s.filled).toBe(1);
    expect((await position(entry.positionId)).status).toBe('CLOSED');
    const fresh = await readAnalytics(funded, at); // the cached row, rewritten by the fill — not recomputed here
    expect(fresh.computedAt.toISOString()).toBe(at.toISOString());
    expect(fresh.payload.trades).toBe(1);
    expect(fresh.payload.curve.map((c) => c.positionId)).toEqual([entry.positionId]);
  }, 120_000);

  it('a limit placed mid-minute is not decided on the bar before it existed when the feed lags', async () => {
    const { queueOrder } = await import('@/lib/trading/queue-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const at = new Date('2026-09-16T12:40:30+05:30');
    const w = await world(at);
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const q = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_700), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 30_000), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 20, plannedSl: paise(120_000), plannedTarget: null, ...journal(), orderType: 'LIMIT', limitPrice: paise(125_000) },
    });
    expect(q.status).toBe('QUEUED');
    // The feed is a minute behind: the 12:39 bar dipped to ₹1,249 and recovered — before the order existed.
    let out = await run(new Date('2026-09-16T12:41:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:38', 1256, 1258, 1254, 1257], ['12:39', 1257, 1258, 1249, 1257]]) });
    expect(out.summary.limitsFilled).toBe(0);
    // The 12:40 bar — the one the order was placed in — reaches the limit: filled there.
    out = await run(new Date('2026-09-16T12:42:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:39', 1257, 1258, 1249, 1257], ['12:40', 1257, 1258, 1249.5, 1256], ['12:41', 1256, 1257, 1255, 1256]]) });
    expect(out.summary.limitsFilled).toBe(1);
    const { db } = await import('@/lib/db');
    const { trades } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const [t] = await db.select().from(trades).where(and(eq(trades.userId, funded), eq(trades.side, 'BUY')));
    expect(t!.quoteTime!.toISOString()).toBe('2026-09-16T07:10:00.000Z');
    expect(t!.fillPricePaise).toBe(125_000);
  }, 120_000);

  it('editing the stop never rewrites the entry risk: the R-multiple is net over what was risked at entry', async () => {
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, 131_000);
    const { updatePlan } = await import('@/lib/trading/plan');
    const { paise } = await import('@/lib/money');
    expect((await position(entry.positionId)).riskPerSharePaise).toBe(2_815); // 1,258.15 − 1,230
    const trailed = await updatePlan({ userId: funded, positionId: entry.positionId, plannedSl: paise(125_700), plannedTarget: paise(131_000), reason: 'trailing to break-even', now: new Date('2026-09-16T13:00:00+05:30'), ltpPaise: paise(129_000) });
    expect(trailed.ok).toBe(true);
    expect((await position(entry.positionId)).riskPerSharePaise).toBe(2_815);
    const out = await run(new Date('2026-09-16T13:30:00+05:30'), { RELIANCE: bars('2026-09-16', [['13:10', 1300, 1312, 1299, 1310]]) });
    expect(out.summary.targetsHit).toBe(1);
    const pos = await position(entry.positionId);
    expect(Number(pos.rMultiple)).toBeCloseTo(pos.netPnlPaise! / (2_815 * 10), 3);
    expect(Number(pos.rMultiple)).toBeLessThan(2); // ~1.7R, not the ~40R a ₹1.15 "risk" would print
    // A stop set on a position that had none gets a risk from then on.
    const none = await buy('TCS', 412_000, 1, 'CNC', null, null);
    await updatePlan({ userId: funded, positionId: none.positionId, plannedSl: paise(400_000), plannedTarget: null, reason: 'late stop', now: new Date('2026-09-16T13:31:00+05:30'), ltpPaise: paise(412_000) });
    expect((await position(none.positionId)).riskPerSharePaise).toBe(none.preview.fill.fillPaise - 400_000);
  }, 120_000);

  it('editing a plan leaves an order_modifications row; widening the stop marks the position', async () => {
    const entry = await buy('RELIANCE', 125_750, 5, 'CNC', 123_000, 131_000);
    const { updatePlan } = await import('@/lib/trading/plan');
    const { paise } = await import('@/lib/money');
    const { db } = await import('@/lib/db');
    const { orderModifications } = await import('@/lib/db/schema');
    const tightened = await updatePlan({ userId: funded, positionId: entry.positionId, plannedSl: paise(124_000), plannedTarget: paise(132_000), reason: 'trailing', now: WED_1230 });
    expect(tightened.ok).toBe(true);
    let pos = await position(entry.positionId);
    expect(pos.plannedSlPaise).toBe(124_000);
    expect(pos.slWidened).toBe(false);
    const widened = await updatePlan({ userId: funded, positionId: entry.positionId, plannedSl: paise(120_000), plannedTarget: paise(132_000), reason: 'giving it room', now: WED_1230 });
    expect(widened.ok).toBe(true);
    pos = await position(entry.positionId);
    expect(pos.slWidened).toBe(true);
    const mods = await db.select().from(orderModifications).where((await import('drizzle-orm')).eq(orderModifications.orderId, entry.orderId));
    expect(mods.map((m) => [m.fieldChanged, m.oldValuePaise, m.newValuePaise])).toEqual([
      ['stoploss', 123_000, 124_000],
      ['target', 131_000, 132_000],
      ['stoploss', 124_000, 120_000],
    ]);
    expect(mods[2]!.reason).toBe('giving it room');
    // A stop above the price, or for someone else's position, is refused.
    const bad = await updatePlan({ userId: funded, positionId: entry.positionId, plannedSl: paise(126_000), plannedTarget: null, reason: '', now: WED_1230, ltpPaise: paise(125_750) });
    expect(bad.ok).toBe(false);
    const notMine = await updatePlan({ userId: '00000000-0000-0000-0000-000000000000', positionId: entry.positionId, plannedSl: paise(120_000), plannedTarget: null, reason: '', now: WED_1230 });
    expect(notMine.ok).toBe(false);
  }, 120_000);

  it('after 15:30 an open MIS position is squared off at the 15:20 bar with ₹50 + GST, inside net P&L and the ledger', async () => {
    const before = await cash();
    const entry = await buy('RELIANCE', 125_750, 100, 'MIS', null, null);
    const day = bars('2026-09-16', [['15:18', 1260, 1262, 1259, 1261], ['15:19', 1261, 1263, 1260, 1262], ['15:20', 1262.5, 1264, 1261, 1263], ['15:21', 1263, 1265, 1262, 1264]]);
    // During the session: nothing (it is today's position).
    let out = await run(new Date('2026-09-16T15:00:00+05:30'), { RELIANCE: day });
    expect(out.summary.squaredOff).toBe(0);
    out = await run(WED_1540, { RELIANCE: day });
    expect(out.summary.squaredOff).toBe(1);
    expect(out.log.join('\n')).toMatch(/squared off @ ₹1,261.85 \(2026-09-16 15:20\), penalty ₹59.00/);
    const pos = await position(entry.positionId);
    expect(pos.status).toBe('CLOSED');
    expect(pos.exitReason).toBe('AUTO_SQUAREOFF');
    const { trade, order, charges } = await exitTrade(entry.positionId);
    expect(order!.orderType).toBe('MARKET');
    expect(trade!.referenceLtpPaise).toBe(126_250);
    expect(trade!.fillPricePaise).toBe(126_185); // 1,262.50 − 5 bps = 0.63 → 1,261.87 → down to 1,261.85
    expect(charges!.squareoffPenaltyPaise).toBe(5_900);
    expect(charges!.totalPaise - charges!.squareoffPenaltyPaise).toBeGreaterThan(0);
    expect((await cash()) - before).toBe(pos.netPnlPaise);
    // The ledger's charge row says so.
    const { db } = await import('@/lib/db');
    const { ledgerEntries } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const [row] = await db.select().from(ledgerEntries).where(and(eq(ledgerEntries.referenceType, 'trade'), eq(ledgerEntries.referenceId, trade!.id), eq(ledgerEntries.entryType, 'CHARGE')));
    expect(row!.description).toMatch(/square-off penalty/);
    expect(row!.amountPaise).toBe(-charges!.totalPaise);
    // Again: nothing left to do.
    out = await run(WED_1540, { RELIANCE: day });
    expect(out.summary.squaredOff).toBe(0);
  }, 120_000);

  it('an overdue MIS position (a day the job missed) is squared off at ITS day’s 15:20, even during the next session', async () => {
    const entry = await buy('RELIANCE', 125_750, 10, 'MIS', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const out = await run(new Date('2026-09-16T11:35:00+05:30'), { RELIANCE: bars('2026-09-15', [['15:20', 1240, 1241, 1239, 1240.5]]) });
    expect(out.summary.squaredOff).toBe(1);
    const { trade } = await exitTrade(entry.positionId);
    expect(trade!.referenceLtpPaise).toBe(124_000);
    expect(trade!.quoteTime!.toISOString()).toBe('2026-09-15T09:50:00.000Z');
    // With no bars for that day it waits, and says so.
    const late = await buy('TCS', 412_000, 1, 'MIS', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const out2 = await run(new Date('2026-09-16T11:36:00+05:30'), { TCS: [] });
    expect(out2.summary.waiting).toBe(1);
    expect((await position(late.positionId)).status).toBe('OPEN');
  }, 120_000);

  it('a resting buy limit fills on the first bar whose low reaches it, at the limit, dated from when it was placed', async () => {
    const { queueOrder } = await import('@/lib/trading/queue-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const w = await world(WED_1230);
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const before = await cash();
    const q = await queueOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(WED_1230.getTime() - 900_000), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 20, plannedSl: paise(120_000), plannedTarget: null, ...journal(), orderType: 'LIMIT', limitPrice: paise(125_000) },
    });
    expect(q.status).toBe('QUEUED');
    if (q.status !== 'QUEUED') return;
    expect(q.estimate.fill.fillPaise).toBe(125_000); // exact
    expect(q.executeAt.toISOString()).toBe(WED_1230.toISOString()); // rests in this session
    expect(await cash()).toBe(before); // nothing moved

    // Not reached yet.
    let out = await run(new Date('2026-09-16T12:50:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:31', 1256, 1258, 1252, 1255], ['12:40', 1255, 1257, 1250.05, 1251]]) });
    expect(out.summary.limitsFilled).toBe(0);
    // Reached at 12:55.
    out = await run(new Date('2026-09-16T13:00:00+05:30'), { RELIANCE: bars('2026-09-16', [['12:31', 1256, 1258, 1252, 1255], ['12:55', 1251, 1252, 1249, 1250.5]]) });
    expect(out.summary.limitsFilled).toBe(1);
    const { db } = await import('@/lib/db');
    const { orders, positions, queuedOrders, trades } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [row] = await db.select().from(queuedOrders).where(eq(queuedOrders.id, q.queuedId));
    expect(row!.status).toBe('FILLED');
    const [order] = await db.select().from(orders).where(eq(orders.id, row!.orderId!));
    expect(order!.orderType).toBe('LIMIT');
    expect(order!.limitPricePaise).toBe(125_000);
    expect(order!.placedAt.toISOString()).toBe(WED_1230.toISOString());
    const [trade] = await db.select().from(trades).where(eq(trades.orderId, order!.id));
    expect(trade!.fillPricePaise).toBe(125_000);
    expect(trade!.quoteTime!.toISOString()).toBe('2026-09-16T07:25:00.000Z');
    const [pos] = await db.select().from(positions).where(eq(positions.id, trade!.positionId!));
    expect(pos!.plannedSlPaise).toBe(120_000);
    expect(pos!.stopsCheckedAt!.toISOString()).toBe('2026-09-16T07:25:00.000Z'); // the stop walk starts after the fill bar
    const { chargeBreakdowns } = await import('@/lib/db/schema');
    const [charges] = await db.select().from(chargeBreakdowns).where(eq(chargeBreakdowns.tradeId, trade!.id));
    expect(before - (await cash())).toBe(20 * 125_000 + charges!.totalPaise);
  }, 120_000);

  it('a marketable limit fills at once, at the better of the limit and the market fill', async () => {
    const { queueOrder } = await import('@/lib/trading/queue-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { paise } = await import('@/lib/money');
    const w = await world(WED_1230);
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const quote = { symbol: 'RELIANCE', exchange: 'NSE' as const, ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(WED_1230.getTime() - 900_000), source: 'test' };
    // Limit ₹1,260 above the ₹1,258.15 market fill → fills at ₹1,258.15.
    const a = await queueOrder({ userId: funded, instrument, quote, rates: await getActiveRates(funded), marketClock: w.marketClock, input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 1, plannedSl: null, plannedTarget: null, ...journal(), orderType: 'LIMIT', limitPrice: paise(126_000) } });
    expect(a.status).toBe('FILLED');
    if (a.status === 'FILLED') {
      expect(a.result.preview.fill.fillPaise).toBe(125_815);
      const { db } = await import('@/lib/db');
      const { orders, trades } = await import('@/lib/db/schema');
      const { eq } = await import('drizzle-orm');
      const [order] = await db.select().from(orders).where(eq(orders.id, a.result.orderId));
      expect(order!.orderType).toBe('LIMIT');
      const [trade] = await db.select().from(trades).where(eq(trades.id, a.result.tradeId));
      expect(trade!.fillMethod).toBe('live_ltp');
    }
    // Limit ₹1,258.00 between the LTP and the market fill → fills at the limit, capped.
    const b = await queueOrder({ userId: funded, instrument, quote, rates: await getActiveRates(funded), marketClock: w.marketClock, input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 1, plannedSl: null, plannedTarget: null, ...journal(), orderType: 'LIMIT', limitPrice: paise(125_800) } });
    expect(b.status === 'FILLED' && b.result.preview.fill.fillPaise).toBe(125_800);
    // Off the tick → refused with the field.
    const c = await queueOrder({ userId: funded, instrument, quote, rates: await getActiveRates(funded), marketClock: w.marketClock, input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 1, plannedSl: null, plannedTarget: null, ...journal(), orderType: 'LIMIT', limitPrice: paise(125_803) } });
    expect(c.status === 'REJECTED' && c.field).toBe('limitPrice');
  }, 120_000);

  it('a split rescales the open position and cost basis; a dividend credits the ledger; each is applied once', async () => {
    const entry = await buy('RELIANCE', 125_750, 50, 'CNC', 123_000, 131_000);
    const { recordActions } = await import('@/lib/trading/corporate-actions');
    const { db } = await import('@/lib/db');
    const { corporateActions, ledgerEntries } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const { paise } = await import('@/lib/money');
    const added = await recordActions(ids.RELIANCE!, [
      { actionType: 'SPLIT', exDate: '2026-09-17', ratioFrom: 1, ratioTo: 2 },
      { actionType: 'DIVIDEND', exDate: '2026-09-18', amountPaise: paise(550) },
      { actionType: 'SPLIT', exDate: '2026-09-17', ratioFrom: 1, ratioTo: 2 }, // duplicate: ignored
    ], 'yahoo', db);
    expect(added).toBe(2);
    // Flat bars (pre-split on the 16th, post-split after) so nothing else triggers along the way.
    const flat16 = { RELIANCE: bars('2026-09-16', [['13:00', 1257, 1258, 1256, 1257.5]]) };
    const flat17 = { RELIANCE: bars('2026-09-17', [['11:00', 630, 632, 628, 631]]) };
    const flat18 = { RELIANCE: bars('2026-09-18', [['11:00', 630, 632, 628, 631]]) };
    // Not due yet on the 16th.
    let out = await run(WED_1540, flat16, 'everyone');
    expect(out.summary.corporateApplied).toBe(0);
    // The 17th: the split — applied even by the in-session (per-user) check, BEFORE its stops are judged,
    // or the halved prices would look like a stop-out.
    out = await run(new Date('2026-09-17T09:31:00+05:30'), flat17, 'me');
    expect(out.summary.corporateApplied).toBe(1);
    expect(out.summary.stopsHit).toBe(0);
    out = await run(new Date('2026-09-17T11:35:00+05:30'), flat17, 'everyone');
    expect(out.summary.corporateApplied).toBe(0); // already applied
    let pos = await position(entry.positionId);
    expect(pos.quantity).toBe(100);
    expect(pos.avgEntryPaise).toBe(62_908); // 1,258.15 ÷ 2 = 629.075 → 629.08
    expect(pos.plannedSlPaise).toBe(61_500);
    expect(pos.plannedTargetPaise).toBe(65_500);
    expect(pos.riskPerSharePaise).toBe(1_408);
    // The 18th: the dividend on the 100 post-split shares, as a ledger credit.
    const before = await cash();
    out = await run(new Date('2026-09-18T11:35:00+05:30'), flat18, 'everyone');
    expect(out.summary.corporateApplied).toBe(1);
    expect((await cash()) - before).toBe(100 * 550);
    const [div] = await db.select().from(ledgerEntries).where(and(eq(ledgerEntries.userId, funded), eq(ledgerEntries.entryType, 'DIVIDEND')));
    expect(div!.description).toMatch(/Dividend ₹5.50 × 100/);
    // Applied once: a re-run changes nothing, and both rows carry applied_at.
    out = await run(new Date('2026-09-18T12:00:00+05:30'), flat18, 'everyone');
    expect(out.summary.corporateApplied).toBe(0);
    expect((await position(entry.positionId)).quantity).toBe(100);
    const rows = await db.select().from(corporateActions);
    expect(rows.every((r) => r.appliedAt !== null)).toBe(true);
    // Closing the adjusted position allocates cost from the adjusted average: selling all 100 at ₹640 nets the right P&L.
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const w = await world(new Date('2026-09-18T12:30:00+05:30'));
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const cashBefore = await cash();
    const r = await placeMarketOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(64_000), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-18T12:15:00+05:30'), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 100, plannedSl: null, plannedTarget: null, ...journal() },
    });
    expect(r.status).toBe('FILLED');
    if (r.status !== 'FILLED') return;
    pos = await position(entry.positionId);
    expect(pos.status).toBe('CLOSED');
    // Gross = 100 × fill − what the 50 cost (50 × ₹1,258.15), not 100 × the rounded ₹629.08; the fill is 640 − 5 bps rounded down to the tick.
    expect(pos.realisedPnlPaise).toBe(100 * r.preview.fill.fillPaise - 50 * 125_815);
    expect((await cash()) - cashBefore).toBe(r.preview.turnoverPaise - r.chargesPaise);
  }, 120_000);

  it('a corporate action reaches only the shares held before its ex-date: a position opened after it is untouched, an add-on after it is not doubled', async () => {
    const { recordActions } = await import('@/lib/trading/corporate-actions');
    const { db } = await import('@/lib/db');
    const { ledgerEntries } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const { paise } = await import('@/lib/money');
    // Bought on the 16th at the post-split price; the split (ex 15th) and a dividend (ex 14th) arrive on file two days later — Yahoo lists three months of events.
    const after = await buy('TCS', 412_000, 5, 'CNC', 400_000, null, new Date('2026-09-16T12:30:00+05:30'));
    // Bought 10 on the 15th (pre-split), 10 more on the 17th at the post-split price, before the split was on file.
    const pre = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, null, new Date('2026-09-15T12:30:00+05:30'));
    const addOn = await buy('RELIANCE', 63_000, 10, 'CNC', null, null, new Date('2026-09-17T10:00:00+05:30'));
    expect(addOn.positionId).toBe(pre.positionId);
    await recordActions(ids.TCS!, [{ actionType: 'SPLIT', exDate: '2026-09-15', ratioFrom: 1, ratioTo: 2 }, { actionType: 'DIVIDEND', exDate: '2026-09-14', amountPaise: paise(1_000) }], 'yahoo', db);
    await recordActions(ids.RELIANCE!, [{ actionType: 'SPLIT', exDate: '2026-09-16', ratioFrom: 1, ratioTo: 2 }, { actionType: 'DIVIDEND', exDate: '2026-09-17', amountPaise: paise(550) }], 'yahoo', db);
    const cashBefore = await cash();
    const out = await run(new Date('2026-09-18T11:35:00+05:30'), { TCS: bars('2026-09-18', [['11:00', 4120, 4122, 4118, 4121]]), RELIANCE: bars('2026-09-18', [['11:00', 630, 632, 628, 631]]) }, 'everyone');
    expect(out.summary.corporateApplied).toBe(4);
    expect(out.summary.stopsHit).toBe(0);
    // TCS: nothing held before either ex-date — 5 shares at the price paid, the ₹4,000 stop as set, no dividend.
    expect(await position(after.positionId)).toMatchObject({ quantity: 5, avgEntryPaise: after.preview.fill.fillPaise, plannedSlPaise: 400_000 });
    // RELIANCE: the first 10 double, the add-on does not → 30; the money is unchanged; the dividend pays on the 20 held on its ex-date (the 17th's buy came on the day).
    const { divRound, times } = await import('@/lib/money');
    const bought = paise(10 * pre.preview.fill.fillPaise + 10 * addOn.preview.fill.fillPaise);
    const rel = await position(pre.positionId);
    expect(rel.quantity).toBe(30);
    expect(rel.avgEntryPaise).toBe(divRound(times(divRound(bought, 20), 20), 30)); // the rounded 20-share average, spread over 30
    expect(rel.plannedSlPaise).toBe(61_500);
    expect((await cash()) - cashBefore).toBe(20 * 550);
    const divs = await db.select().from(ledgerEntries).where(and(eq(ledgerEntries.userId, funded), eq(ledgerEntries.entryType, 'DIVIDEND')));
    expect(divs).toHaveLength(1);
    expect(divs[0]!.description).toMatch(/× 20 /);
    // Closing all 30 reconciles: gross = proceeds − the two buys' turnover; cash over the life = net P&L + dividend.
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const w = await world(new Date('2026-09-18T12:30:00+05:30'));
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const r = await placeMarketOrder({
      userId: funded,
      instrument,
      quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(64_000), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date('2026-09-18T12:15:00+05:30'), source: 'test' },
      rates: await getActiveRates(funded),
      marketClock: w.marketClock,
      input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 30, plannedSl: null, plannedTarget: null, ...journal() },
    });
    expect(r.status).toBe('FILLED');
    if (r.status !== 'FILLED') return;
    const closed = await position(pre.positionId);
    expect(closed.realisedPnlPaise).toBe(30 * r.preview.fill.fillPaise - bought);
  }, 120_000);

  it('a split on a position that sold and re-bought on the ex-date doubles only what was held before it', async () => {
    const { recordActions } = await import('@/lib/trading/corporate-actions');
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { db } = await import('@/lib/db');
    const { paise } = await import('@/lib/money');
    const entry = await buy('RELIANCE', 125_750, 100, 'CNC', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const at = new Date('2026-09-16T09:30:00+05:30');
    const w = await world(at);
    // Ex-date morning, the split not yet on file: sells 90 at the post-split price, buys 30 back.
    const sold = await placeMarketOrder({ userId: funded, instrument, quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(63_000), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 60_000), source: 'test' }, rates: await getActiveRates(funded), marketClock: w.marketClock, input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: 90, plannedSl: null, plannedTarget: null, ...journal() } });
    expect(sold.status).toBe('FILLED');
    await buy('RELIANCE', 63_000, 30, 'CNC', null, null, new Date('2026-09-16T09:40:00+05:30'));
    expect((await position(entry.positionId)).quantity).toBe(40);
    await recordActions(ids.RELIANCE!, [{ actionType: 'SPLIT', exDate: '2026-09-16', ratioFrom: 1, ratioTo: 2 }], 'manual', db);
    await run(new Date('2026-09-16T11:35:00+05:30'), { RELIANCE: bars('2026-09-16', [['11:00', 630, 632, 628, 631]]) });
    expect((await position(entry.positionId)).quantity).toBe(50); // 10 old shares doubled, the 30 bought post-split untouched
  }, 120_000);

  it('a partial sell before a split and the close after it: realised P&L is proceeds minus what was paid, and cash over the life equals net P&L', async () => {
    const { recordActions } = await import('@/lib/trading/corporate-actions');
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { db } = await import('@/lib/db');
    const { paise } = await import('@/lib/money');
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const sell = async (qty: number, ltp: number, at: Date) => {
      const w = await world(at);
      const r = await placeMarketOrder({ userId: funded, instrument, quote: { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(ltp), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(at.getTime() - 60_000), source: 'test' }, rates: await getActiveRates(funded), marketClock: w.marketClock, input: { instrumentId: instrument.id, side: 'SELL', product: 'CNC', quantity: qty, plannedSl: null, plannedTarget: null, ...journal() } });
      if (r.status !== 'FILLED') throw new Error(r.reason);
      return r;
    };
    const before = await cash();
    const entry = await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const first = await sell(4, 127_000, new Date('2026-09-15T14:00:00+05:30'));
    await recordActions(ids.RELIANCE!, [{ actionType: 'SPLIT', exDate: '2026-09-16', ratioFrom: 1, ratioTo: 2 }], 'manual', db);
    await run(new Date('2026-09-16T11:35:00+05:30'), { RELIANCE: bars('2026-09-16', [['11:00', 630, 632, 628, 631]]) }, 'everyone');
    expect((await position(entry.positionId)).quantity).toBe(12);
    const second = await sell(12, 64_000, new Date('2026-09-16T12:30:00+05:30'));
    const pos = await position(entry.positionId);
    expect(pos.status).toBe('CLOSED');
    expect(pos.realisedPnlPaise).toBe(first.preview.turnoverPaise + second.preview.turnoverPaise - 10 * 125_815);
    expect((await cash()) - before).toBe(pos.netPnlPaise);
  }, 120_000);

  it('a consolidation that would leave a holding with no shares stays unapplied and visible; the rest of the run goes on', async () => {
    const { recordActions } = await import('@/lib/trading/corporate-actions');
    const { db } = await import('@/lib/db');
    const { corporateActions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const tiny = await buy('TCS', 412_000, 5, 'CNC', null, null, new Date('2026-09-15T12:30:00+05:30'));
    const stopped = await buy('RELIANCE', 125_750, 10, 'CNC', 123_000, null, new Date('2026-09-15T12:30:00+05:30'));
    await recordActions(ids.TCS!, [{ actionType: 'SPLIT', exDate: '2026-09-16', ratioFrom: 10, ratioTo: 1 }], 'yahoo', db);
    const out = await run(new Date('2026-09-16T11:35:00+05:30'), { RELIANCE: bars('2026-09-16', [['11:00', 1230, 1232, 1225, 1228]]) }); // actions apply globally whatever the scope
    expect(out.summary.corporateApplied).toBe(0);
    expect(out.summary.stopsHit).toBe(1); // steps 2–4 still ran
    expect(out.log.join('\n')).toMatch(/no shares/);
    expect(await position(tiny.positionId)).toMatchObject({ quantity: 5, avgEntryPaise: tiny.preview.fill.fillPaise });
    expect((await position(stopped.positionId)).status).toBe('CLOSED');
    const [row] = await db.select().from(corporateActions).where(eq(corporateActions.instrumentId, ids.TCS!));
    expect(row!.appliedAt).toBeNull();
  }, 120_000);

  it('two runs applying the same dividend at once credit it once', async () => {
    const { applyDueActions, recordActions } = await import('@/lib/trading/corporate-actions');
    const { db } = await import('@/lib/db');
    const { paise } = await import('@/lib/money');
    await buy('RELIANCE', 125_750, 10, 'CNC', null, null, new Date('2026-09-15T12:30:00+05:30'));
    await recordActions(ids.RELIANCE!, [{ actionType: 'DIVIDEND', exDate: '2026-09-16', amountPaise: paise(550) }], 'yahoo', db);
    const before = await cash();
    const at = new Date('2026-09-16T11:35:00+05:30');
    const results = await Promise.all([applyDueActions(db, at), applyDueActions(db, at), applyDueActions(db, at)]);
    expect(results.map((r) => r.dividends).sort()).toEqual([0, 0, 1]);
    expect((await cash()) - before).toBe(10 * 550);
  }, 120_000);
});
