/**
 * "Arrange" steps for scenarios that need database state beyond the seed
 * users. Each is idempotent: applying the scenario twice leaves one world.
 */

import { and, eq } from 'drizzle-orm';

import { getActiveRates } from '@/lib/charges/profile';
import { instruments, positions, queuedOrders } from '@/lib/db/schema';
import type { SeedContext } from '@/lib/dev/scenarios';
import { MarketClock } from '@/lib/market/market-clock';
import { paise } from '@/lib/money';
import { FixedClock } from '@/lib/time/clock';
import { TIME_PRESETS } from '@/lib/time/presets';
import { updatePlan } from '@/lib/trading/plan';
import { queueOrder } from '@/lib/trading/queue-order';

/**
 * A BUY 50 RELIANCE CNC queued at Tuesday 15 Sep 17:00 IST, on the ₹1,257.50
 * close, due at Wednesday's open. Skipped if the user already has a live
 * request for RELIANCE.
 */
export async function queuedRelianceBuy({ userId, db }: SeedContext): Promise<void> {
  const [instrument] = await db.select().from(instruments).where(and(eq(instruments.symbol, 'RELIANCE'), eq(instruments.exchange, 'NSE'))).limit(1);
  if (!instrument) throw new Error('RELIANCE is not seeded');
  const [existing] = await db
    .select({ id: queuedOrders.id })
    .from(queuedOrders)
    .where(and(eq(queuedOrders.userId, userId), eq(queuedOrders.instrumentId, instrument.id), eq(queuedOrders.status, 'QUEUED')))
    .limit(1);
  if (existing) return;

  const at = new Date(TIME_PRESETS.afterClose);
  const marketClock = new MarketClock(new FixedClock(at), new Set());
  const result = await queueOrder({
    userId,
    instrument,
    input: {
      instrumentId: instrument.id,
      side: 'BUY',
      product: 'CNC',
      orderType: 'MARKET',
      limitPrice: null,
      quantity: 50,
      thesis: 'Queued after the close: expecting a gap-up open on the sector news, buying the open.',
      setupTag: 'news',
      conviction: 3,
      emotionPre: 'calm',
      plannedSl: paise(123_000),
      plannedTarget: paise(131_000),
      mistakes: [],
      lesson: null,
    },
    quote: {
      symbol: 'RELIANCE',
      exchange: 'NSE',
      ltpPaise: paise(125_750),
      prevClosePaise: paise(125_225),
      dayOpenPaise: paise(125_300),
      dayHighPaise: null,
      dayLowPaise: null,
      volume: null,
      quoteTime: new Date('2026-09-15T15:30:00+05:30'),
      source: 'fixture',
    },
    rates: await getActiveRates(userId),
    marketClock,
    isSeedData: true,
  });
  if (result.status !== 'QUEUED') throw new Error(`Scenario seed could not queue: ${result.status === 'REJECTED' ? result.reason : 'filled at once'}`);
}

/**
 * A BUY 50 RELIANCE CNC LIMIT at ₹1,250 placed Wednesday 16 Sep 10:00 IST
 * with the price at ₹1,257.50 — not marketable, so it rests for the
 * session. Skipped if the user already has a live request for RELIANCE.
 */
export async function restingRelianceLimit({ userId, db }: SeedContext): Promise<void> {
  const [instrument] = await db.select().from(instruments).where(and(eq(instruments.symbol, 'RELIANCE'), eq(instruments.exchange, 'NSE'))).limit(1);
  if (!instrument) throw new Error('RELIANCE is not seeded');
  const at = new Date('2026-09-16T10:00:00+05:30');
  // Idempotent on THIS request, not on any queued RELIANCE order: an earlier scenario's resting limit must not stand in for it.
  const [existing] = await db
    .select({ id: queuedOrders.id })
    .from(queuedOrders)
    .where(and(eq(queuedOrders.userId, userId), eq(queuedOrders.instrumentId, instrument.id), eq(queuedOrders.queuedAt, at)))
    .limit(1);
  if (existing) return;

  const marketClock = new MarketClock(new FixedClock(at), new Set());
  const result = await queueOrder({
    userId,
    instrument,
    input: {
      instrumentId: instrument.id,
      side: 'BUY',
      product: 'CNC',
      orderType: 'LIMIT',
      limitPrice: paise(125_000),
      quantity: 50,
      thesis: 'Bidding the pullback to 1,250 support; no chase above it.',
      setupTag: 'pullback',
      conviction: 3,
      emotionPre: 'calm',
      plannedSl: paise(123_000),
      plannedTarget: paise(131_000),
      mistakes: [],
      lesson: null,
    },
    quote: {
      symbol: 'RELIANCE',
      exchange: 'NSE',
      ltpPaise: paise(125_750),
      prevClosePaise: paise(125_225),
      dayOpenPaise: paise(125_300),
      dayHighPaise: null,
      dayLowPaise: null,
      volume: null,
      quoteTime: new Date('2026-09-16T09:45:00+05:30'),
      source: 'fixture',
    },
    rates: await getActiveRates(userId),
    marketClock,
    isSeedData: true,
  });
  if (result.status !== 'QUEUED') throw new Error(`Scenario seed could not rest the limit: ${result.status === 'REJECTED' ? result.reason : 'filled at once'}`);
}

/**
 * intraday@local's ITC MIS position with its stop and target removed
 * (recorded as a widening, reason given), so that nothing but the 15:20
 * square-off can close it. A no-op once the plan is already empty.
 */
export async function itcWithoutPlan({ userId, db }: SeedContext): Promise<void> {
  const [instrument] = await db.select({ id: instruments.id }).from(instruments).where(and(eq(instruments.symbol, 'ITC'), eq(instruments.exchange, 'NSE'))).limit(1);
  if (!instrument) throw new Error('ITC is not seeded');
  const [pos] = await db
    .select({ id: positions.id })
    .from(positions)
    .where(and(eq(positions.userId, userId), eq(positions.instrumentId, instrument.id), eq(positions.status, 'OPEN')))
    .limit(1);
  if (!pos) return; // already squared off in this world
  const r = await updatePlan({ userId, positionId: pos.id, plannedSl: null, plannedTarget: null, reason: 'Scalping by hand today — no resting stop', now: new Date('2026-09-15T12:31:00+05:30') });
  if (!r.ok) throw new Error(`Scenario seed could not clear the plan: ${r.error}`);
}
