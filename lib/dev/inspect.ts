/**
 * What did the backend actually write? The "assert" step, made visible.
 *
 * After a manual test — place an order, close a position — this is how you
 * check the rows without opening a database tool. Read-only.
 */

import { and, desc, eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { getAccountSummary, type AccountSummary } from '@/lib/db/queries/account';
import { findUserByEmail } from '@/lib/db/queries/users';
import {
  chargeBreakdowns,
  instruments,
  ledgerEntries,
  orders,
  positions,
  trades,
  type ChargeBreakdown,
  type LedgerEntry,
  type Order,
  type Position,
  type Trade,
} from '@/lib/db/schema';

export interface InspectReport {
  user: { id: string; email: string; displayName: string | null; isSeedData: boolean };
  summary: AccountSummary;
  ledger: LedgerEntry[];
  orders: Array<Order & { symbol: string }>;
  trades: Array<Trade & { symbol: string; breakdown: ChargeBreakdown | null }>;
  positions: Array<Position & { symbol: string }>;
}

const LIMIT = 12;

export async function inspectUser(email: string): Promise<InspectReport | null> {
  const user = await findUserByEmail(email);
  if (!user) return null;

  const [summary, ledger, orderRows, tradeRows, positionRows] = await Promise.all([
    getAccountSummary(user.id),

    db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.userId, user.id))
      .orderBy(desc(ledgerEntries.id))
      .limit(LIMIT),

    db
      .select({ order: orders, symbol: instruments.symbol })
      .from(orders)
      .innerJoin(instruments, eq(orders.instrumentId, instruments.id))
      .where(eq(orders.userId, user.id))
      .orderBy(desc(orders.id))
      .limit(LIMIT),

    db
      .select({ trade: trades, symbol: instruments.symbol, breakdown: chargeBreakdowns })
      .from(trades)
      .innerJoin(instruments, eq(trades.instrumentId, instruments.id))
      .leftJoin(chargeBreakdowns, eq(chargeBreakdowns.tradeId, trades.id))
      .where(eq(trades.userId, user.id))
      .orderBy(desc(trades.id))
      .limit(LIMIT),

    db
      .select({ position: positions, symbol: instruments.symbol })
      .from(positions)
      .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
      .where(and(eq(positions.userId, user.id), eq(positions.status, 'OPEN')))
      .orderBy(desc(positions.id))
      .limit(LIMIT),
  ]);

  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      isSeedData: user.isSeedData,
    },
    summary,
    ledger,
    orders: orderRows.map((r) => ({ ...r.order, symbol: r.symbol })),
    trades: tradeRows.map((r) => ({ ...r.trade, symbol: r.symbol, breakdown: r.breakdown })),
    positions: positionRows.map((r) => ({ ...r.position, symbol: r.symbol })),
  };
}
