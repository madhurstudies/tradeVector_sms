/**
 * DP charge day-level aggregation (Charter §4.3 rule 2).
 *
 * "If you sell RELIANCE twice on the same day, you pay ₹15.34 once, not
 * twice." The engine cannot know history, so this answers one question from
 * the database: has a DP charge already been recorded for this scrip on this
 * IST trading day?
 *
 * Keyed on ISIN, not instrument id — the same company on NSE and BSE is one
 * scrip in the demat account and is debited once. Falls back to the
 * instrument id when the master has no ISIN.
 */

import { and, eq, gt, gte, lt } from 'drizzle-orm';

import { db } from '@/lib/db';
import { chargeBreakdowns, instruments, trades } from '@/lib/db/schema';
import { istDayStart } from '@/lib/time/ist';

export interface DpLookup {
  userId: string;
  instrumentId: number;
  /** 'YYYY-MM-DD' in IST — from MarketClock.tradingDayIST(). */
  tradingDayIST: string;
}

export async function hasDpBeenChargedToday(q: DpLookup): Promise<boolean> {
  const [instrument] = await db
    .select({ isin: instruments.isin })
    .from(instruments)
    .where(eq(instruments.id, q.instrumentId))
    .limit(1);

  const dayStart = istDayStart(q.tradingDayIST);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);

  const rows = await db
    .select({ tradeId: trades.id })
    .from(trades)
    .innerJoin(chargeBreakdowns, eq(chargeBreakdowns.tradeId, trades.id))
    .innerJoin(instruments, eq(instruments.id, trades.instrumentId))
    .where(
      and(
        eq(trades.userId, q.userId),
        eq(trades.isVoided, false),
        gte(trades.executedAt, dayStart),
        lt(trades.executedAt, dayEnd),
        gt(chargeBreakdowns.dpChargePaise, 0),
        instrument?.isin ? eq(instruments.isin, instrument.isin) : eq(trades.instrumentId, q.instrumentId),
      ),
    )
    .limit(1);

  return rows.length > 0;
}
