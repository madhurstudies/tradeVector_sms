import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * The automation scenarios in `lib/dev/scenarios.ts`, run the way /dev runs
 * them: `applyScenario` sets the world (user, frozen clock, fixture prices,
 * any seeded request), then `runAppAutomation` — the routine every page
 * runs on load during the session and the job runs on its schedule — on
 * the dev provider's synthetic bars. The synthetic walk is deterministic
 * (seeded by symbol and timeframe, ending at the fixture LTP), so the bar
 * each scenario decides on is the same on /dev, here, and in the checklist.
 */
describe.skipIf(!HAS_TEST_DB)('automation scenarios', () => {
  let userIds: Record<string, string>;
  const log: string[] = [];

  async function reseed() {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { users } = await import('@/lib/db/schema');
    const rows = await db.select({ id: users.id, email: users.email }).from(users);
    userIds = Object.fromEntries(rows.map((r) => [r.email, r.id]));
  }

  beforeAll(async () => {
    await reseed();
  }, 90_000);

  afterAll(async () => {
    const { clearDevState } = await import('@/lib/dev/state');
    clearDevState();
    // The decided bars, for the scenario checklists.
    console.log(log.join('\n'));
  });

  async function apply(id: string) {
    const { applyScenario } = await import('@/lib/dev/apply');
    const { clearCandleCache } = await import('@/lib/chart/candle-cache');
    const { invalidateMarketClock } = await import('@/lib/market');
    clearCandleCache();
    invalidateMarketClock();
    return applyScenario(id);
  }

  async function automate(email: string) {
    const { runAppAutomation } = await import('@/lib/trading/automation-deps');
    return runAppAutomation({ userId: userIds[email]!, log: (m) => log.push(m) });
  }

  async function exitOf(email: string, symbol: string) {
    const { db } = await import('@/lib/db');
    const { chargeBreakdowns, instruments, orders, positions, trades } = await import('@/lib/db/schema');
    const { and, desc, eq } = await import('drizzle-orm');
    const [inst] = await db.select().from(instruments).where(and(eq(instruments.symbol, symbol), eq(instruments.exchange, 'NSE')));
    const [pos] = await db
      .select()
      .from(positions)
      .where(and(eq(positions.userId, userIds[email]!), eq(positions.instrumentId, inst!.id)))
      .orderBy(desc(positions.id))
      .limit(1);
    const [t] = await db
      .select()
      .from(trades)
      .where(and(eq(trades.userId, userIds[email]!), eq(trades.instrumentId, inst!.id), eq(trades.side, 'SELL')))
      .orderBy(desc(trades.id))
      .limit(1);
    const [o] = t ? await db.select().from(orders).where(eq(orders.id, t.orderId)) : [];
    const [c] = t ? await db.select().from(chargeBreakdowns).where(eq(chargeBreakdowns.tradeId, t.id)) : [];
    return { position: pos!, trade: t, order: o, charges: c };
  }

  it('order-limit-fills-on-bar: the resting ₹1,250 limit fills at the limit on the first bar that reaches it', async () => {
    const { formatIST } = await import('@/lib/time/ist');
    await apply('order-limit-fills-on-bar');
    const summary = await automate('funded@local');
    expect(summary.limitsFilled).toBe(1);

    const { db } = await import('@/lib/db');
    const { orders, queuedOrders, trades } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const [q] = await db.select().from(queuedOrders).where(eq(queuedOrders.userId, userIds['funded@local']!));
    expect(q!.status).toBe('FILLED');
    const [o] = await db.select().from(orders).where(eq(orders.id, q!.orderId!));
    expect(o!.orderType).toBe('LIMIT');
    expect(o!.limitPricePaise).toBe(125_000);
    expect(o!.placedAt.toISOString()).toBe(new Date('2026-09-16T10:00:00+05:30').toISOString());
    const [t] = await db.select().from(trades).where(and(eq(trades.orderId, o!.id)));
    expect(t!.fillPricePaise).toBe(125_000);
    expect(t!.fillMethod).toBe('candle_reconstruct');
    expect(t!.quoteTime!.toISOString()).toBe(new Date('2026-09-16T10:13:00+05:30').toISOString());
    log.push(`order-limit-fills-on-bar: fill ${t!.fillPricePaise} on the ${formatIST(t!.quoteTime!)} bar`);

    // Idempotent.
    expect((await automate('funded@local')).limitsFilled).toBe(0);
  });

  it('automation-squareoff: after 15:30 the ITC MIS position is squared off at the 15:20 bar with ₹59 penalty', async () => {
    await apply('automation-squareoff');
    const summary = await automate('intraday@local');
    expect(summary.squaredOff).toBe(1);
    const { position, trade, order, charges } = await exitOf('intraday@local', 'ITC');
    expect(position.status).toBe('CLOSED');
    expect(position.exitReason).toBe('AUTO_SQUAREOFF');
    expect(order!.orderType).toBe('MARKET');
    expect(trade!.quoteTime!.toISOString()).toBe(new Date('2026-09-15T15:20:00+05:30').toISOString());
    expect(charges!.squareoffPenaltyPaise).toBe(5_900);
    expect(charges!.totalPaise - charges!.squareoffPenaltyPaise).toBeGreaterThan(0);
    log.push(`automation-squareoff: fill ${trade!.fillPricePaise}, charges ${charges!.totalPaise} incl. penalty ${charges!.squareoffPenaltyPaise}, net ${position.netPnlPaise}`);
    expect(position.slWidened).toBe(true); // the seed removed the plan
    expect((await automate('intraday@local')).squaredOff).toBe(0);
  });

  it('corporate-action-split: the gap flag shows, the manual 1:2 split rescales the holding and clears it, a dividend credits cash', async () => {
    await apply('corporate-action-split');
    const { getOpenPositionsView } = await import('@/lib/trading/open-positions');
    const { parseCorporateActionInput } = await import('@/lib/trading/corporate-action-input');
    const { applyDueActions, recordActions } = await import('@/lib/trading/corporate-actions');
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { db } = await import('@/lib/db');
    const { ledgerEntries } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const holdings = userIds['holdings@local']!;

    const before = await getOpenPositionsView(holdings, 'CNC');
    const rel = before.rows.find((r) => r.instrument.symbol === 'RELIANCE')!;
    expect(rel.gapSuspectBps).toBeCloseTo(-4_998, 0);
    expect(rel.position.quantity).toBe(50);

    const fd = new FormData();
    fd.set('instrumentId', String(rel.instrument.id));
    fd.set('actionType', 'SPLIT');
    fd.set('exDate', '2026-09-16');
    fd.set('ratioFrom', '1');
    fd.set('ratioTo', '2');
    const parsed = parseCorporateActionInput(fd);
    expect(parsed.event).toEqual({ actionType: 'SPLIT', exDate: '2026-09-16', ratioFrom: 1, ratioTo: 2 });
    expect(await recordActions(rel.instrument.id, [parsed.event!], 'manual', db)).toBe(1);
    expect(await recordActions(rel.instrument.id, [parsed.event!], 'manual', db)).toBe(0); // already on file
    // Global, but only shares held before the ex-date: holdings@local's Tuesday buy — not the position funded@local's Wednesday limit fill opened when the whole file runs.
    const applied = await applyDueActions(db, new Date('2026-09-16T12:30:00+05:30'));
    expect(applied).toMatchObject({ splits: 1, dividends: 0, positionsTouched: 1 });

    const after = await getOpenPositionsView(holdings, 'CNC');
    const rel2 = after.rows.find((r) => r.instrument.symbol === 'RELIANCE')!;
    expect(rel2.position.quantity).toBe(100);
    expect(rel2.position.avgEntryPaise).toBe(62_908);
    expect(rel2.position.plannedSlPaise).toBe(61_500);
    expect(rel2.position.plannedTargetPaise).toBe(65_500);
    expect(rel2.gapSuspectBps).toBeNull(); // explained: an action is on file this week

    // A malformed split is refused by the parser, not the database.
    fd.set('ratioTo', '1');
    expect(parseCorporateActionInput(fd).errors?.ratioTo).toMatch(/turns one share into more than one/);

    // A dividend on the rescaled holding: 100 × ₹5.50.
    const cashBefore = await getCashBalance(holdings);
    const div = new FormData();
    div.set('instrumentId', String(rel.instrument.id));
    div.set('actionType', 'DIVIDEND');
    div.set('exDate', '2026-09-16');
    div.set('amount', '5.50');
    const dp = parseCorporateActionInput(div);
    expect(dp.event).toEqual({ actionType: 'DIVIDEND', exDate: '2026-09-16', amountPaise: 550 });
    await recordActions(rel.instrument.id, [dp.event!], 'manual', db);
    await applyDueActions(db, new Date('2026-09-16T12:31:00+05:30'));
    expect((await getCashBalance(holdings)) - cashBefore).toBe(55_000); // 100 × ₹5.50
    const [row] = await db.select().from(ledgerEntries).where(and(eq(ledgerEntries.userId, holdings), eq(ledgerEntries.entryType, 'DIVIDEND')));
    expect(row!.amountPaise).toBe(55_000);
  }, 60_000);

  it('positions-plan-edit: the plan is edited with a record, widening is marked, and the new stop is what exits the position', async () => {
    await reseed();
    await apply('positions-plan-edit');
    const { updatePlan } = await import('@/lib/trading/plan');
    const { paise } = await import('@/lib/money');
    const { db } = await import('@/lib/db');
    const { orderModifications, positions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const { setDevState, getDevState } = await import('@/lib/dev/state');
    const holdings = userIds['holdings@local']!;
    const { position } = await exitOf('holdings@local', 'RELIANCE');
    const now = new Date('2026-09-15T12:30:00+05:30');

    const r1 = await updatePlan({ userId: holdings, positionId: position.id, plannedSl: paise(124_000), plannedTarget: paise(132_000), reason: 'trailing', now, ltpPaise: paise(125_750) });
    expect(r1).toEqual({ ok: true, changed: ['stoploss', 'target'] });
    let [p] = await db.select().from(positions).where(eq(positions.id, position.id));
    expect(p!.slWidened).toBe(false);

    const r2 = await updatePlan({ userId: holdings, positionId: position.id, plannedSl: paise(122_000), plannedTarget: paise(132_000), reason: 'room', now, ltpPaise: paise(125_750) });
    expect(r2).toEqual({ ok: true, changed: ['stoploss'] });
    [p] = await db.select().from(positions).where(eq(positions.id, position.id));
    expect(p!.slWidened).toBe(true);

    const bad = await updatePlan({ userId: holdings, positionId: position.id, plannedSl: paise(130_000), plannedTarget: null, reason: '', now, ltpPaise: paise(125_750) });
    expect(bad).toMatchObject({ ok: false, field: 'plannedSl' });
    const badT = await updatePlan({ userId: holdings, positionId: position.id, plannedSl: null, plannedTarget: paise(120_000), reason: '', now, ltpPaise: paise(125_750) });
    expect(badT).toMatchObject({ ok: false, field: 'plannedTarget' });

    const mods = await db.select().from(orderModifications);
    expect(mods.map((m) => [m.fieldChanged, m.oldValuePaise, m.newValuePaise, m.reason])).toEqual([
      ['stoploss', 123_000, 124_000, 'trailing'],
      ['target', 131_000, 132_000, 'trailing'],
      ['stoploss', 124_000, 122_000, 'room'],
    ]);

    // The automation walks the NEW plan: RELIANCE to ₹1,210 the next day → the 1,220 stop exits it.
    const { clearCandleCache } = await import('@/lib/chart/candle-cache');
    clearCandleCache();
    setDevState({ fixedTime: '2026-09-16T12:30:00+05:30', quotes: { ...getDevState().quotes, RELIANCE: { ...getDevState().quotes.RELIANCE!, ltpPaise: 121_000 } } });
    const summary = await automate('holdings@local');
    expect(summary.stopsHit).toBe(1);
    const after = await exitOf('holdings@local', 'RELIANCE');
    expect(after.position.status).toBe('CLOSED');
    expect(after.position.exitReason).toBe('SL_HIT');
    expect(after.order!.triggerPricePaise).toBe(122_000);
  }, 120_000);

  it('automation-stop-hit: the 1,230 stop exits the RELIANCE holding on the first bar whose low touches it', async () => {
    await reseed();
    await apply('automation-stop-hit');
    const { formatIST } = await import('@/lib/time/ist');
    const summary = await automate('holdings@local');
    expect(summary.stopsHit).toBe(1);
    expect(summary.targetsHit).toBe(0);
    const { position, trade, order, charges } = await exitOf('holdings@local', 'RELIANCE');
    expect(position.status).toBe('CLOSED');
    expect(position.exitReason).toBe('SL_HIT');
    expect(order!.orderType).toBe('SL_M');
    expect(order!.triggerPricePaise).toBe(123_000);
    // Wednesday morning on 5-minute bars until the fixture's minute bars begin at 09:46, whose open ₹1,223.75 gaps through the stop: the open, less 5 bps, down to the tick.
    expect(trade!.referenceLtpPaise).toBe(122_375);
    expect(trade!.fillPricePaise).toBe(122_310);
    expect(trade!.fillMethod).toBe('candle_reconstruct');
    expect(trade!.quoteTime!.toISOString()).toBe(new Date('2026-09-16T09:46:00+05:30').toISOString());
    expect(charges!.dpChargePaise).toBe(1_534);
    expect(position.netPnlPaise!).toBeLessThan(0);
    log.push(`automation-stop-hit: fill ${trade!.fillPricePaise} on the ${formatIST(trade!.quoteTime!)} bar, net ${position.netPnlPaise}`);
    // TCS, without a plan, is untouched.
    const tcs = await exitOf('holdings@local', 'TCS');
    expect(tcs.position.status).toBe('OPEN');
    expect(tcs.trade).toBeUndefined();
    expect((await automate('holdings@local')).stopsHit).toBe(0);
  }, 120_000);

  it('automation-target-hit: the 1,310 target exits at the target exactly, no slippage', async () => {
    await reseed();
    await apply('automation-target-hit');
    const { formatIST } = await import('@/lib/time/ist');
    const summary = await automate('holdings@local');
    expect(summary.targetsHit).toBe(1);
    const { position, trade, order, charges } = await exitOf('holdings@local', 'RELIANCE');
    expect(position.status).toBe('CLOSED');
    expect(position.exitReason).toBe('TP_HIT');
    expect(order!.orderType).toBe('LIMIT');
    expect(order!.limitPricePaise).toBe(131_000);
    expect(trade!.fillPricePaise).toBe(131_000);
    expect(trade!.quoteTime!.toISOString()).toBe(new Date('2026-09-15T13:34:00+05:30').toISOString());
    expect(charges!.slippageCostPaise).toBe(0);
    expect(position.netPnlPaise!).toBeGreaterThan(0);
    log.push(`automation-target-hit: fill ${trade!.fillPricePaise} on the ${formatIST(trade!.quoteTime!)} bar, net ${position.netPnlPaise}`);
  }, 120_000);
});
