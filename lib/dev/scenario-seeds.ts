/**
 * "Arrange" steps for scenarios that need database state beyond the seed
 * users. Each is idempotent: applying the scenario twice leaves one world.
 */

import { and, eq } from 'drizzle-orm';

import { getActiveRates } from '@/lib/charges/profile';
import { instruments, queuedOrders } from '@/lib/db/schema';
import type { SeedContext } from '@/lib/dev/scenarios';
import { MarketClock } from '@/lib/market/market-clock';
import { paise } from '@/lib/money';
import { FixedClock } from '@/lib/time/clock';
import { TIME_PRESETS } from '@/lib/time/presets';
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
  if (result.status !== 'QUEUED') throw new Error(`Scenario seed could not queue: ${result.reason}`);
}
