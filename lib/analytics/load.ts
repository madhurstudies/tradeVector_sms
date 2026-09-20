/**
 * Closed positions → `ClosedTradeInput` rows for `computeAnalytics`. Reads
 * the trader's closed positions, their trades (turnover, the entry order),
 * the entry journals and the charge breakdowns (DP). Bounded by the number
 * of closed positions, never a scan of everyone's trades — and the result is
 * cached (`cache.ts`), so a page never recomputes it (CLAUDE.md).
 */

import { and, eq, inArray } from 'drizzle-orm';

import { db, type DbOrTx } from '@/lib/db';
import { chargeBreakdowns, journalEntries, positions, trades } from '@/lib/db/schema';
import { ZERO, add, fromDb, type Paise } from '@/lib/money';
import type { ClosedTradeInput } from './compute';

export async function loadClosedTrades(userId: string, conn: DbOrTx = db): Promise<ClosedTradeInput[]> {
  const closed = await conn
    .select()
    .from(positions)
    .where(and(eq(positions.userId, userId), eq(positions.status, 'CLOSED')));
  if (closed.length === 0) return [];
  const ids = closed.map((p) => p.id);

  const legs = await conn
    .select({ id: trades.id, positionId: trades.positionId, orderId: trades.orderId, side: trades.side, turnoverPaise: trades.turnoverPaise, isVoided: trades.isVoided })
    .from(trades)
    .where(inArray(trades.positionId, ids));
  const tradeIds = legs.map((l) => l.id);
  const breakdowns = tradeIds.length
    ? await conn.select({ tradeId: chargeBreakdowns.tradeId, dpChargePaise: chargeBreakdowns.dpChargePaise }).from(chargeBreakdowns).where(inArray(chargeBreakdowns.tradeId, tradeIds))
    : [];
  const dpByTrade = new Map(breakdowns.map((b) => [b.tradeId, fromDb(b.dpChargePaise)]));

  // The entry journal is the one on the position's first BUY order.
  const entryOrderByPosition = new Map<number, number>();
  for (const l of [...legs].sort((a, b) => a.id - b.id)) {
    if (l.side === 'BUY' && l.positionId !== null && !entryOrderByPosition.has(l.positionId)) entryOrderByPosition.set(l.positionId, l.orderId);
  }
  const entryOrderIds = [...entryOrderByPosition.values()];
  const journals = entryOrderIds.length ? await conn.select().from(journalEntries).where(inArray(journalEntries.orderId, entryOrderIds)) : [];
  const journalByOrder = new Map(journals.map((j) => [j.orderId, j]));

  return closed.map((p) => {
    const mine = legs.filter((l) => l.positionId === p.id && !l.isVoided);
    const turnover = mine.reduce<Paise>((acc, l) => add(acc, fromDb(l.turnoverPaise)), ZERO);
    const dp = mine.reduce<Paise>((acc, l) => add(acc, dpByTrade.get(l.id) ?? ZERO), ZERO);
    const journal = journalByOrder.get(entryOrderByPosition.get(p.id) ?? -1);
    const closedAt = p.closedAt ?? p.openedAt;
    return {
      positionId: p.id,
      product: p.product as 'CNC' | 'MIS',
      tradeStyle: (p.tradeStyle as ClosedTradeInput['tradeStyle']) ?? null,
      openedAt: p.openedAt,
      closedAt,
      holdingPeriodSec: p.holdingPeriodSec ?? Math.max(0, Math.floor((closedAt.getTime() - p.openedAt.getTime()) / 1000)),
      grossPaise: fromDb(p.realisedPnlPaise),
      netPaise: fromDb(p.netPnlPaise),
      chargesPaise: fromDb(p.totalChargesPaise),
      dpChargesPaise: dp,
      turnoverPaise: turnover,
      rMultiple: p.rMultiple === null ? null : Number(p.rMultiple),
      exitReason: (p.exitReason as ClosedTradeInput['exitReason']) ?? null,
      hadPlan: p.plannedSlPaise !== null || p.plannedTargetPaise !== null,
      slWidened: p.slWidened,
      setupTag: journal?.setupTag ?? null,
      conviction: journal?.conviction ?? null,
      emotionPre: journal?.emotionPre ?? null,
      mistakes: journal?.mistakes ?? [],
    };
  });
}
