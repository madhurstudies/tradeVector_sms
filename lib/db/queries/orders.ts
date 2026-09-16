/**
 * The trade history's read: every order with its fill, its charge snapshot
 * and its journal, newest first, filtered by IST day, symbol, product, side
 * and status. Rejected orders keep their reason — an attempt the account
 * could not make is part of the record.
 */

import { and, desc, eq, gte, lt, type SQL } from 'drizzle-orm';

import { db, type DbOrTx } from '@/lib/db';
import {
  chargeBreakdowns,
  instruments,
  journalEntries,
  orders,
  trades,
  type ChargeBreakdown,
  type Instrument,
  type JournalEntry,
  type Order,
  type Trade,
} from '@/lib/db/schema';
import { EMPTY_FILTERS, filterWindow, type HistoryFilters } from '@/lib/trading/history-filters';

export interface OrderRow {
  order: Order;
  instrument: Instrument;
  trade: Trade | null;
  charges: ChargeBreakdown | null;
  journal: JournalEntry | null;
}

export async function listOrders(userId: string, filters: HistoryFilters = EMPTY_FILTERS, limit = 200, conn: DbOrTx = db): Promise<OrderRow[]> {
  const where: SQL[] = [eq(orders.userId, userId)];
  const { start, end } = filterWindow(filters);
  if (start) where.push(gte(orders.placedAt, start));
  if (end) where.push(lt(orders.placedAt, end));
  if (filters.symbol) where.push(eq(instruments.symbol, filters.symbol));
  if (filters.product) where.push(eq(orders.product, filters.product));
  if (filters.side) where.push(eq(orders.side, filters.side));
  if (filters.status) where.push(eq(orders.status, filters.status));

  return conn
    .select({ order: orders, instrument: instruments, trade: trades, charges: chargeBreakdowns, journal: journalEntries })
    .from(orders)
    .innerJoin(instruments, eq(instruments.id, orders.instrumentId))
    .leftJoin(trades, eq(trades.orderId, orders.id))
    .leftJoin(chargeBreakdowns, eq(chargeBreakdowns.tradeId, trades.id))
    .leftJoin(journalEntries, eq(journalEntries.orderId, orders.id))
    .where(and(...where))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(limit);
}
