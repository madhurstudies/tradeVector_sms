/**
 * Account-level reads for the dashboard.
 *
 * Cash balance is read from the most recent ledger row's `balance_after`, not
 * summed across the ledger. The ledger is append-only and carries a running
 * balance precisely so this stays a single indexed row read, however long the
 * history grows.
 */

import { and, count, desc, eq, sql, sum } from 'drizzle-orm';

import { db } from '@/lib/db';
import { ledgerEntries, positions, trades } from '@/lib/db/schema';
import { ZERO, fromDb, type Paise } from '@/lib/money';

export async function getCashBalance(userId: string): Promise<Paise> {
  const [latest] = await db
    .select({ balanceAfter: ledgerEntries.balanceAfter })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.userId, userId))
    .orderBy(desc(ledgerEntries.id))
    .limit(1);

  return latest ? fromDb(latest.balanceAfter) : ZERO;
}

export interface AccountSummary {
  cashPaise: Paise;
  openPositions: number;
  openHoldings: number;
  /** Net of charges, over closed positions. */
  realisedPnlPaise: Paise;
  /** Before charges, over closed positions. */
  grossPnlPaise: Paise;
  totalChargesPaise: Paise;
  closedCount: number;
  /** Closed positions that ended with net P&L > 0. */
  winCount: number;
  tradeCount: number;
}

/**
 * Everything the dashboard needs, in four small indexed queries.
 *
 * These aggregate only over closed positions for one user, which stays cheap
 * for the life of a single-trader account. The heavy behavioural metrics go
 * through `analytics_cache` instead (Appendix C §C.4 Fix B).
 */
export async function getAccountSummary(userId: string): Promise<AccountSummary> {
  const [cashPaise, positionCounts, closedAgg, tradeAgg] = await Promise.all([
    getCashBalance(userId),

    db
      .select({ product: positions.product, n: count() })
      .from(positions)
      .where(and(eq(positions.userId, userId), eq(positions.status, 'OPEN')))
      .groupBy(positions.product),

    db
      .select({
        realised: sum(positions.netPnlPaise),
        gross: sum(positions.realisedPnlPaise),
        charges: sum(positions.totalChargesPaise),
        closed: count(),
        wins: sql<number>`count(*) filter (where ${positions.netPnlPaise} > 0)::int`,
      })
      .from(positions)
      .where(and(eq(positions.userId, userId), eq(positions.status, 'CLOSED'))),

    db
      .select({ n: count() })
      .from(trades)
      .where(and(eq(trades.userId, userId), eq(trades.isVoided, false))),
  ]);

  const mis = positionCounts.find((r) => r.product === 'MIS')?.n ?? 0;
  const cnc = positionCounts.find((r) => r.product === 'CNC')?.n ?? 0;

  return {
    cashPaise,
    openPositions: mis,
    openHoldings: cnc,
    realisedPnlPaise: fromDb(closedAgg[0]?.realised ?? null),
    grossPnlPaise: fromDb(closedAgg[0]?.gross ?? null),
    totalChargesPaise: fromDb(closedAgg[0]?.charges ?? null),
    closedCount: closedAgg[0]?.closed ?? 0,
    winCount: closedAgg[0]?.wins ?? 0,
    tradeCount: tradeAgg[0]?.n ?? 0,
  };
}

/** Most recent ledger rows, newest first — the dashboard's activity strip. */
export async function getRecentLedger(userId: string, limit = 8) {
  return db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.userId, userId))
    .orderBy(desc(ledgerEntries.id))
    .limit(limit);
}
