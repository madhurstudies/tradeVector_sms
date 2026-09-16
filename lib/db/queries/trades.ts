import { and, asc, eq } from 'drizzle-orm';

import { db, type DbOrTx } from '@/lib/db';
import { trades } from '@/lib/db/schema';
import type { ChartTrade } from '@/lib/chart/markers';
import { fromDb } from '@/lib/money';

/** Every fill of one scrip for the chart, oldest first. Voided trades stay off the chart. */
export async function listTradesForChart(userId: string, instrumentId: number, conn: DbOrTx = db): Promise<ChartTrade[]> {
  const rows = await conn
    .select({ id: trades.id, executedAt: trades.executedAt, side: trades.side, product: trades.product, quantity: trades.quantity, fillPricePaise: trades.fillPricePaise, isVoided: trades.isVoided })
    .from(trades)
    .where(and(eq(trades.userId, userId), eq(trades.instrumentId, instrumentId)))
    .orderBy(asc(trades.executedAt), asc(trades.id));
  return rows
    .filter((r) => !r.isVoided)
    .map((r) => ({ id: r.id, executedAt: r.executedAt, side: r.side as 'BUY' | 'SELL', product: r.product, quantity: r.quantity, fillPricePaise: fromDb(r.fillPricePaise) }));
}
