import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * Orders placed outside market hours (Charter §5.1 QUEUED → OPEN → FILLED).
 * The request is a row in `queued_orders`; the fill goes through
 * `placeMarketOrder` at the session's opening price and resolves the request
 * in the same transaction. Nothing moves in the ledger until then.
 */
describe.skipIf(!HAS_TEST_DB)('queued orders', () => {
  const TUE_EVENING = new Date('2026-09-15T17:00:00+05:30');
  const TUE_NIGHT = new Date('2026-09-15T21:00:00+05:30');
  const WED_OPEN = new Date('2026-09-16T09:15:00+05:30');
  const WED_0940 = new Date('2026-09-16T09:40:00+05:30');
  const THU_0940 = new Date('2026-09-17T09:40:00+05:30');
  let funded: string;
  let holdings: string;
  let ids: Record<string, number>;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { instruments, users } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [f] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'funded@local'));
    const [h] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'holdings@local'));
    funded = f!.id;
    holdings = h!.id;
    const rows = await db.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(eq(instruments.exchange, 'NSE'));
    ids = Object.fromEntries(rows.map((r) => [r.symbol, r.id]));
  }, 90_000);

  beforeEach(async () => {
    const { db } = await import('@/lib/db');
    const { sql } = await import('drizzle-orm');
    // funded@local's trading tables only; holdings@local keeps its seeded positions.
    await db.execute(sql`DELETE FROM queued_orders`);
    await db.execute(sql`DELETE FROM journal_entries WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM charge_breakdowns WHERE trade_id IN (SELECT id FROM trades WHERE user_id = ${funded})`);
    await db.execute(sql`DELETE FROM trades WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM positions WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM orders WHERE user_id = ${funded}`);
    await db.execute(sql`DELETE FROM ledger_entries WHERE user_id = ${funded} AND entry_type NOT IN ('DEPOSIT', 'WITHDRAWAL')`);
  });

  async function clockAt(at: Date) {
    const { FixedClock } = await import('@/lib/time/clock');
    const { MarketClock } = await import('@/lib/market/market-clock');
    return new MarketClock(new FixedClock(at), new Set());
  }

  function quote(symbol: string, ltp: number, quoteTime: Date, dayOpen: number | null = null) {
    return {
      symbol,
      exchange: 'NSE' as const,
      ltpPaise: ltp as never,
      prevClosePaise: ltp as never,
      dayOpenPaise: dayOpen as never,
      dayHighPaise: null,
      dayLowPaise: null,
      volume: null,
      quoteTime,
      source: 'test',
    };
  }

  const journal = () => ({
    thesis: 'Queued after the close on the sector news',
    setupTag: 'news' as const,
    conviction: 3,
    emotionPre: 'calm' as const,
    plannedSl: null,
    plannedTarget: null,
    mistakes: [] as never[],
    lesson: null,
    orderType: 'MARKET' as const,
    limitPrice: null,
  });

  async function queue(userId: string, symbol: string, ltp: number, input: Record<string, unknown>, at: Date = TUE_EVENING) {
    const { queueOrder } = await import('@/lib/trading/queue-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const instrument = (await getInstrumentById(ids[symbol]!))!;
    return queueOrder({
      userId,
      instrument,
      quote: quote(symbol, ltp, new Date('2026-09-15T15:30:00+05:30')),
      rates: await getActiveRates(userId),
      marketClock: await clockAt(at),
      input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 50, ...journal(), ...input } as never,
    });
  }

  /** The job, with the feed pinned: `opens` is symbol → [open, quoteTime]. */
  async function fill(at: Date, opens: Record<string, [number, Date]>, userId?: string) {
    const { fillQueuedOrders } = await import('@/lib/trading/queue-order');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const log: string[] = [];
    const summary = await fillQueuedOrders({
      marketClock: await clockAt(at),
      userId,
      getRates: getActiveRates,
      getQuotes: async (targets) => {
        const out = new Map();
        for (const t of targets) {
          const o = opens[t.symbol];
          if (o) out.set(t.id, quote(t.symbol, o[0] + 500, o[1], o[0])); // LTP drifted ₹5 above the open — the fill must use the open
        }
        return out;
      },
      log: (m) => log.push(m),
    });
    return { summary, log };
  }

  async function queued(id: number) {
    const { db } = await import('@/lib/db');
    const { queuedOrders } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [row] = await db.select().from(queuedOrders).where(eq(queuedOrders.id, id));
    return row!;
  }

  async function cash(userId: string) {
    const { getCashBalance } = await import('@/lib/db/queries/account');
    return getCashBalance(userId);
  }

  it('queues after the close for the next open, moving nothing, with the estimate at the last price', async () => {
    const before = await cash(funded);
    const r = await queue(funded, 'RELIANCE', 125_750, { quantity: 50, plannedSl: 123_000, plannedTarget: 131_000 });
    expect(r.status).toBe('QUEUED');
    if (r.status !== 'QUEUED') return;
    expect(r.executeAt.toISOString()).toBe(WED_OPEN.toISOString());
    expect(r.estimate.fill.fillPaise).toBe(125_815);
    expect(r.estimate.netPaise).toBe(6_298_185); // ₹62,981.85 — the §13 mockup's total debit
    const row = await queued(r.queuedId);
    expect(row.status).toBe('QUEUED');
    expect(row.estimatedNetPaise).toBe(6_298_185);
    expect(row.referenceLtpPaise).toBe(125_750);
    expect(row.stoplossPaise).toBe(123_000);
    expect(row.queuedAt.toISOString()).toBe(TUE_EVENING.toISOString());
    expect(await cash(funded)).toBe(before);
    const { db } = await import('@/lib/db');
    const { orders } = await import('@/lib/db/schema');
    expect((await db.select().from(orders)).filter((o) => o.userId === funded)).toHaveLength(0);
  });

  it('refuses to queue while the market is open, and at pre-open queues for today', async () => {
    const open = await queue(funded, 'RELIANCE', 125_750, {}, new Date('2026-09-16T12:30:00+05:30'));
    expect(open.status).toBe('REJECTED');
    if (open.status === 'REJECTED') expect(open.reason).toMatch(/market is open/i);
    const pre = await queue(funded, 'RELIANCE', 125_750, {}, new Date('2026-09-16T09:05:00+05:30'));
    expect(pre.status).toBe('QUEUED');
    if (pre.status === 'QUEUED') expect(pre.executeAt.toISOString()).toBe(WED_OPEN.toISOString());
  });

  it('Friday evening queues for Monday; a holiday eve skips the holiday', async () => {
    const fri = await queue(funded, 'RELIANCE', 125_750, {}, new Date('2026-09-18T17:00:00+05:30'));
    expect(fri.status === 'QUEUED' && fri.executeAt.toISOString()).toBe('2026-09-21T03:45:00.000Z');
    const { FixedClock } = await import('@/lib/time/clock');
    const { MarketClock } = await import('@/lib/market/market-clock');
    const { queueOrder } = await import('@/lib/trading/queue-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const eve = await queueOrder({
      userId: funded,
      instrument,
      quote: quote('RELIANCE', 125_750, new Date('2026-10-01T15:30:00+05:30')),
      rates: await getActiveRates(funded),
      marketClock: new MarketClock(new FixedClock(new Date('2026-10-01T17:00:00+05:30')), new Set(['2026-10-02'])),
      input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 1, ...journal() } as never,
    });
    expect(eve.status === 'QUEUED' && eve.executeAt.toISOString()).toBe('2026-10-05T03:45:00.000Z');
  });

  it('counts every queued BUY against cash, so the second one that does not fit is REJECTED and recorded', async () => {
    // ₹5,00,000 cash. Each 300-share buy at ₹1,257.50 is ~₹3,77,700 — one fits, two do not.
    const first = await queue(funded, 'RELIANCE', 125_750, { quantity: 300 });
    expect(first.status).toBe('QUEUED');
    const second = await queue(funded, 'RELIANCE', 125_750, { quantity: 300 });
    expect(second.status).toBe('REJECTED');
    if (second.status !== 'REJECTED') return;
    expect(second.orderId).not.toBeNull();
    expect(second.reason).toMatch(/already committed to 1 queued order/);
    const { db } = await import('@/lib/db');
    const { orders, queuedOrders } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [rejected] = await db.select().from(orders).where(eq(orders.id, second.orderId!));
    expect(rejected!.status).toBe('REJECTED');
    expect(rejected!.placedAt.toISOString()).toBe(TUE_EVENING.toISOString());
    expect(await db.select().from(queuedOrders)).toHaveLength(1);
    // A smaller one that fits in what is left still queues.
    const third = await queue(funded, 'RELIANCE', 125_750, { quantity: 50 });
    expect(third.status).toBe('QUEUED');
  });

  it('a SELL can only queue what is held minus what is already queued to sell', async () => {
    // holdings@local holds 50 RELIANCE CNC.
    const a = await queue(holdings, 'RELIANCE', 125_750, { side: 'SELL', quantity: 30 });
    expect(a.status).toBe('QUEUED');
    const b = await queue(holdings, 'RELIANCE', 125_750, { side: 'SELL', quantity: 30 });
    expect(b.status).toBe('REJECTED');
    if (b.status === 'REJECTED') expect(b.reason).toMatch(/30 are already queued to sell/);
    const c = await queue(holdings, 'RELIANCE', 125_750, { side: 'SELL', quantity: 20 });
    expect(c.status).toBe('QUEUED');
    const none = await queue(holdings, 'RELIANCE', 125_750, { side: 'SELL', product: 'MIS', quantity: 1 });
    expect(none.status === 'REJECTED' && none.reason).toMatch(/Nothing to sell/);
    // Clean up the REJECTED order this left on holdings@local so later files see the seeded record only.
    const { db } = await import('@/lib/db');
    const { sql } = await import('drizzle-orm');
    await db.execute(sql`DELETE FROM journal_entries WHERE user_id = ${holdings} AND order_id IN (SELECT id FROM orders WHERE user_id = ${holdings} AND status = 'REJECTED')`);
    await db.execute(sql`DELETE FROM orders WHERE user_id = ${holdings} AND status = 'REJECTED'`);
  });

  it('fills at the opening price (not the LTP), dated from the queue time, executed at the job time, resolving the request in the same transaction', async () => {
    const r = await queue(funded, 'RELIANCE', 125_750, { quantity: 50, plannedSl: 123_000, plannedTarget: 131_000 });
    expect(r.status).toBe('QUEUED');
    if (r.status !== 'QUEUED') return;
    const before = await cash(funded);

    const { summary, log } = await fill(WED_0940, { RELIANCE: [126_000, new Date('2026-09-16T09:25:00+05:30')] });
    expect(summary).toEqual({ filled: 1, rejected: 0, expired: 0, waiting: 0, future: 0, marketClosed: false });
    expect(log.join('\n')).toMatch(/filled @ ₹1,260.65 \(open ₹1,260.00\)/);

    const row = await queued(r.queuedId);
    expect(row.status).toBe('FILLED');
    expect(row.orderId).not.toBeNull();
    expect(row.resolvedAt!.toISOString()).toBe(WED_0940.toISOString());

    const { db } = await import('@/lib/db');
    const { journalEntries, ledgerEntries, orders, positions, trades } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId!));
    expect(order!.status).toBe('FILLED');
    expect(order!.placedAt.toISOString()).toBe(TUE_EVENING.toISOString());
    expect(order!.resolvedAt!.toISOString()).toBe(WED_0940.toISOString());
    expect(order!.stoplossPaise).toBe(123_000);
    const [trade] = await db.select().from(trades).where(eq(trades.orderId, order!.id));
    expect(trade!.fillPricePaise).toBe(126_065); // 1,260.00 + 5 bps = 0.63 → 1,260.63 → up to the ₹0.05 tick
    expect(trade!.referenceLtpPaise).toBe(126_000);
    expect(trade!.quoteTime!.toISOString()).toBe(WED_OPEN.toISOString());
    expect(trade!.executedAt.toISOString()).toBe(WED_0940.toISOString());
    expect(trade!.fillMethod).toBe('amo_open');
    expect(trade!.turnoverPaise).toBe(6_303_250);
    const [journal] = await db.select().from(journalEntries).where(eq(journalEntries.orderId, order!.id));
    expect(journal!.thesis).toMatch(/Queued after the close/);
    expect(journal!.lockedAt!.toISOString()).toBe(TUE_EVENING.toISOString());
    const [pos] = await db.select().from(positions).where(eq(positions.userId, funded));
    expect(pos!.quantity).toBe(50);
    expect(pos!.avgEntryPaise).toBe(126_065);
    expect(pos!.plannedSlPaise).toBe(123_000);
    const { and: both } = await import('drizzle-orm');
    const ledger = await db.select().from(ledgerEntries).where(both(eq(ledgerEntries.referenceType, 'trade'), eq(ledgerEntries.referenceId, trade!.id)));
    expect(ledger.map((l) => l.entryType).sort()).toEqual(['CHARGE', 'TRADE_DEBIT']);
    expect(ledger.find((l) => l.entryType === 'TRADE_DEBIT')!.amountPaise).toBe(-6_303_250);
    expect(ledger.find((l) => l.entryType === 'TRADE_DEBIT')!.description).toMatch(/queued, filled at the open/);
    expect(before - (await cash(funded))).toBe(6_303_250 + (await charges(trade!.id)));
  });

  async function charges(tradeId: number) {
    const { db } = await import('@/lib/db');
    const { chargeBreakdowns } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [c] = await db.select().from(chargeBreakdowns).where(eq(chargeBreakdowns.tradeId, tradeId));
    return c!.totalPaise;
  }

  it('waits while the feed has not shown today’s open, then fills on the next run — and a second run after that is a no-op', async () => {
    const r = await queue(funded, 'RELIANCE', 125_750, { quantity: 10 });
    expect(r.status).toBe('QUEUED');
    // 09:20: the quote is still yesterday's close (feed 15 min behind).
    let out = await fill(new Date('2026-09-16T09:20:00+05:30'), { RELIANCE: [125_750, new Date('2026-09-15T15:30:00+05:30')] });
    expect(out.summary.waiting).toBe(1);
    expect(out.summary.filled).toBe(0);
    // 09:31: the quote is from today but stamped in the pre-open — still not the open.
    out = await fill(new Date('2026-09-16T09:31:00+05:30'), { RELIANCE: [126_000, new Date('2026-09-16T09:08:00+05:30')] });
    expect(out.summary.waiting).toBe(1);
    // A quote with no open at all.
    const { fillQueuedOrders } = await import('@/lib/trading/queue-order');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const noOpen = await fillQueuedOrders({
      marketClock: await clockAt(WED_0940),
      getRates: getActiveRates,
      getQuotes: async (targets) => new Map(targets.map((t) => [t.id, quote(t.symbol, 126_000, new Date('2026-09-16T09:25:00+05:30'), null)])),
    });
    expect(noOpen.waiting).toBe(1);
    // 09:40: open is in.
    out = await fill(WED_0940, { RELIANCE: [126_000, new Date('2026-09-16T09:25:00+05:30')] });
    expect(out.summary.filled).toBe(1);
    // 10:35: nothing left.
    out = await fill(new Date('2026-09-16T10:35:00+05:30'), { RELIANCE: [126_000, new Date('2026-09-16T10:20:00+05:30')] });
    expect(out.summary).toEqual({ filled: 0, rejected: 0, expired: 0, waiting: 0, future: 0, marketClosed: false });
  });

  it('does nothing outside market hours, and leaves requests for a later session alone', async () => {
    const r = await queue(funded, 'RELIANCE', 125_750, { quantity: 10 }); // due Wed
    expect(r.status).toBe('QUEUED');
    const closed = await fill(TUE_NIGHT, { RELIANCE: [126_000, TUE_NIGHT] });
    expect(closed.summary.marketClosed).toBe(true);
    expect((await queued((r as { queuedId: number }).queuedId)).status).toBe('QUEUED');
    // Queued Wednesday evening (due Thursday); Wednesday's job must not touch it.
    const later = await queue(funded, 'TCS', 412_000, { quantity: 1 }, new Date('2026-09-16T17:00:00+05:30'));
    expect(later.status).toBe('QUEUED');
    // Run on Wednesday — well, the first is due today; simulate Wednesday 09:40 with only RELIANCE's open known.
    const out = await fill(WED_0940, { RELIANCE: [126_000, new Date('2026-09-16T09:25:00+05:30')] });
    expect(out.summary.filled).toBe(1);
    expect(out.summary.future).toBe(1);
    expect((await queued((later as { queuedId: number }).queuedId)).status).toBe('QUEUED');
  });

  it('expires a request whose session passed without a fill, instead of filling it a day late', async () => {
    const r = await queue(funded, 'RELIANCE', 125_750, { quantity: 10 }); // due Wed 16 Sep
    expect(r.status).toBe('QUEUED');
    const out = await fill(THU_0940, { RELIANCE: [126_000, new Date('2026-09-17T09:25:00+05:30')] });
    expect(out.summary.expired).toBe(1);
    expect(out.summary.filled).toBe(0);
    const row = await queued((r as { queuedId: number }).queuedId);
    expect(row.status).toBe('EXPIRED');
    expect(row.resolution).toMatch(/passed without an opening price/);
    expect(row.orderId).toBeNull();
    const { db } = await import('@/lib/db');
    const { orders } = await import('@/lib/db/schema');
    expect((await db.select().from(orders)).filter((o) => o.userId === funded)).toHaveLength(0);
  });

  it('a gap-up the account cannot afford becomes a REJECTED order at the open, with the reason, and the request says so', async () => {
    // ₹5,00,000 cash; 390 shares at ₹1,257.50 ≈ ₹4,90,800 fits at queue time…
    const r = await queue(funded, 'RELIANCE', 125_750, { quantity: 390 });
    expect(r.status).toBe('QUEUED');
    // …but not at a ₹1,300 open.
    const out = await fill(WED_0940, { RELIANCE: [130_000, new Date('2026-09-16T09:25:00+05:30')] });
    expect(out.summary.rejected).toBe(1);
    const row = await queued((r as { queuedId: number }).queuedId);
    expect(row.status).toBe('REJECTED');
    expect(row.resolution).toMatch(/Insufficient funds/);
    const { db } = await import('@/lib/db');
    const { orders } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId!));
    expect(order!.status).toBe('REJECTED');
    expect(order!.rejectionReason).toMatch(/Insufficient funds/);
    expect(await cash(funded)).toBe(50_000_000);
  });

  it('a queued SELL whose open gaps through the plan still fills; the plan is a note, not a condition', async () => {
    // holdings@local: 50 RELIANCE CNC, SL 1,230 / target 1,310. Queue a sell with a target below the open.
    const r = await queue(holdings, 'RELIANCE', 125_750, { side: 'SELL', quantity: 10, plannedTarget: 124_000 });
    expect(r.status).toBe('QUEUED');
    const out = await fill(WED_0940, { RELIANCE: [122_000, new Date('2026-09-16T09:25:00+05:30')] }, holdings);
    expect(out.summary.filled).toBe(1);
    const row = await queued((r as { queuedId: number }).queuedId);
    expect(row.status).toBe('FILLED');
    const { db } = await import('@/lib/db');
    const { positions, trades } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const [trade] = await db.select().from(trades).where(eq(trades.orderId, row.orderId!));
    expect(trade!.fillPricePaise).toBe(121_935); // 1,220.00 − 5 bps = 0.61 → 1,219.39 → down to 1,219.35
    const [pos] = await db.select().from(positions).where(and(eq(positions.userId, holdings), eq(positions.instrumentId, ids.RELIANCE!), eq(positions.status, 'OPEN')));
    expect(pos!.quantity).toBe(40);
    // Put holdings@local back: buy the 10 back is not possible after hours in this test, so restore via a live fill at 12:30.
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const back = await placeMarketOrder({
      userId: holdings,
      instrument,
      quote: quote('RELIANCE', 125_750, new Date('2026-09-16T12:15:00+05:30')),
      rates: await getActiveRates(holdings),
      marketClock: await clockAt(new Date('2026-09-16T12:30:00+05:30')),
      input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 10, ...journal() } as never,
    });
    expect(back.status).toBe('FILLED');
  });

  it('a cancel that lands first wins: the fill rolls back and the ledger is untouched', async () => {
    const r = await queue(funded, 'TCS', 412_000, { quantity: 1 });
    const id = (r as { queuedId: number }).queuedId;
    const { cancelQueuedOrder } = await import('@/lib/trading/queue-order');
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const before = await cash(funded);

    // The job read the request, then the trader cancelled before its transaction reached the row.
    expect(await cancelQueuedOrder(funded, id, TUE_NIGHT)).toBe(true);
    expect(await cancelQueuedOrder(funded, id, TUE_NIGHT)).toBe(false); // already resolved
    const res = await placeMarketOrder({
      userId: funded,
      instrument: (await getInstrumentById(ids.TCS!))!,
      quote: quote('TCS', 412_000, WED_OPEN, 412_000),
      rates: await getActiveRates(funded),
      marketClock: await clockAt(WED_0940),
      input: { instrumentId: ids.TCS!, side: 'BUY', product: 'CNC', quantity: 1, ...journal() } as never,
      queued: { id, queuedAt: TUE_EVENING },
    }).catch((e: Error) => e);
    expect(res).toBeInstanceOf(Error);
    expect((res as Error).name).toBe('QueuedOrderGoneError');

    expect(await cash(funded)).toBe(before); // rolled back: no ledger rows
    const { db } = await import('@/lib/db');
    const { orders, positions, trades } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    expect(await db.select().from(orders).where(eq(orders.userId, funded))).toHaveLength(0);
    expect(await db.select().from(trades).where(eq(trades.userId, funded))).toHaveLength(0);
    expect(await db.select().from(positions).where(eq(positions.userId, funded))).toHaveLength(0);
    expect((await queued(id)).status).toBe('CANCELLED');

    // And the job itself shrugs it off: the request is not QUEUED, so it is not even read.
    const out = await fill(WED_0940, { TCS: [412_000, new Date('2026-09-16T09:25:00+05:30')] });
    expect(out.summary).toEqual({ filled: 0, rejected: 0, expired: 0, waiting: 0, future: 0, marketClosed: false });
  });

  it('cancel is scoped to the owner and to live requests', async () => {
    const r = await queue(funded, 'RELIANCE', 125_750, { quantity: 10 });
    const id = (r as { queuedId: number }).queuedId;
    const { cancelQueuedOrder } = await import('@/lib/trading/queue-order');
    expect(await cancelQueuedOrder(holdings, id, TUE_NIGHT)).toBe(false); // not theirs
    expect((await queued(id)).status).toBe('QUEUED');
    expect(await cancelQueuedOrder(funded, id, TUE_NIGHT)).toBe(true);
    const row = await queued(id);
    expect(row.status).toBe('CANCELLED');
    expect(row.resolution).toMatch(/Cancelled by you/);
    // Its cash is free again.
    const { reservedForQueued } = await import('@/lib/trading/queue-order');
    expect(await reservedForQueued(funded)).toBe(0);
  });

  it('two requests on one scrip, two users, one run: each user gets their own fill, DP once per scrip per day on a sell', async () => {
    const a = await queue(funded, 'RELIANCE', 125_750, { quantity: 5 });
    const b = await queue(holdings, 'RELIANCE', 125_750, { side: 'SELL', quantity: 5 });
    const c = await queue(holdings, 'RELIANCE', 125_750, { side: 'SELL', quantity: 5 });
    expect([a.status, b.status, c.status]).toEqual(['QUEUED', 'QUEUED', 'QUEUED']);
    const out = await fill(WED_0940, { RELIANCE: [126_000, new Date('2026-09-16T09:25:00+05:30')] });
    expect(out.summary.filled).toBe(3);
    const { db } = await import('@/lib/db');
    const { chargeBreakdowns, trades } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const sells = await db
      .select({ dp: chargeBreakdowns.dpChargePaise })
      .from(trades)
      .innerJoin(chargeBreakdowns, eq(chargeBreakdowns.tradeId, trades.id))
      .where(eq(trades.userId, holdings));
    const dps = sells.map((s) => s.dp).filter((d) => d > 0);
    expect(dps).toHaveLength(1); // the second sell of the same scrip on the same day carries no DP
    // Restore holdings@local's 50.
    const { placeMarketOrder } = await import('@/lib/trading/place-order');
    const { getInstrumentById } = await import('@/lib/db/queries/instruments');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const instrument = (await getInstrumentById(ids.RELIANCE!))!;
    const back = await placeMarketOrder({
      userId: holdings,
      instrument,
      quote: quote('RELIANCE', 125_750, new Date('2026-09-16T12:15:00+05:30')),
      rates: await getActiveRates(holdings),
      marketClock: await clockAt(new Date('2026-09-16T12:30:00+05:30')),
      input: { instrumentId: instrument.id, side: 'BUY', product: 'CNC', quantity: 10, ...journal() } as never,
    });
    expect(back.status).toBe('FILLED');
  });

  it('listQueuedOrders returns live requests by default and everything on request; queuedInstrumentIds marks the watchlist', async () => {
    const r = await queue(funded, 'RELIANCE', 125_750, { quantity: 10 });
    const id = (r as { queuedId: number }).queuedId;
    const { cancelQueuedOrder, listQueuedOrders, queuedInstrumentIds } = await import('@/lib/trading/queue-order');
    await queue(funded, 'TCS', 412_000, { quantity: 1 });
    expect((await queuedInstrumentIds(funded))).toEqual(new Set([ids.RELIANCE, ids.TCS]));
    await cancelQueuedOrder(funded, id, TUE_NIGHT);
    const live = await listQueuedOrders(funded);
    expect(live.map((l) => l.instrument.symbol)).toEqual(['TCS']);
    const all = await listQueuedOrders(funded, { status: 'all' });
    expect(all.map((l) => l.queued.status).sort()).toEqual(['CANCELLED', 'QUEUED']);
    expect((await queuedInstrumentIds(funded))).toEqual(new Set([ids.TCS]));
  });
});
