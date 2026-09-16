/**
 * The orders screen's read: every order with its fill and its charges, newest
 * first. Rejected orders keep their reason — an attempt the account could not
 * make is part of the record.
 */

import { desc, eq } from 'drizzle-orm';

import { db, type DbOrTx } from '@/lib/db';
import { chargeBreakdowns, instruments, orders, trades, type ChargeBreakdown, type Instrument, type Order, type Trade } from '@/lib/db/schema';

export interface OrderRow {
  order: Order;
  instrument: Instrument;
  trade: Trade | null;
  charges: ChargeBreakdown | null;
}

export async function listOrders(userId: string, limit = 100, conn: DbOrTx = db): Promise<OrderRow[]> {
  return conn
    .select({ order: orders, instrument: instruments, trade: trades, charges: chargeBreakdowns })
    .from(orders)
    .innerJoin(instruments, eq(instruments.id, orders.instrumentId))
    .leftJoin(trades, eq(trades.orderId, orders.id))
    .leftJoin(chargeBreakdowns, eq(chargeBreakdowns.tradeId, trades.id))
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(limit);
}
