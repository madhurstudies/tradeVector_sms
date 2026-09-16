/**
 * Positions are the one mutable trading table: a row is OPEN while you hold
 * the scrip and CLOSED once the quantity reaches zero. The trades that moved
 * it are append-only and reference it, so its numbers can always be rebuilt.
 */

import { and, asc, desc, eq } from 'drizzle-orm';

import type { Product } from '@/lib/charges/types';
import { db, type DbOrTx } from '@/lib/db';
import { instruments, positions, type Instrument, type Position } from '@/lib/db/schema';

export async function getOpenPosition(userId: string, instrumentId: number, product: Product, conn: DbOrTx = db): Promise<Position | null> {
  const [row] = await conn
    .select()
    .from(positions)
    .where(and(eq(positions.userId, userId), eq(positions.instrumentId, instrumentId), eq(positions.product, product), eq(positions.status, 'OPEN')))
    .limit(1);
  return row ?? null;
}

/** Every open position (CNC and MIS) in one scrip — the chart's price lines. */
export async function listOpenPositionsForInstrument(userId: string, instrumentId: number, conn: DbOrTx = db): Promise<Position[]> {
  return conn
    .select()
    .from(positions)
    .where(and(eq(positions.userId, userId), eq(positions.instrumentId, instrumentId), eq(positions.status, 'OPEN')))
    .orderBy(positions.product);
}

export interface OpenPositionRow {
  position: Position;
  instrument: Instrument;
}

export async function listOpenPositions(userId: string, product?: Product, conn: DbOrTx = db): Promise<OpenPositionRow[]> {
  const where = product
    ? and(eq(positions.userId, userId), eq(positions.status, 'OPEN'), eq(positions.product, product))
    : and(eq(positions.userId, userId), eq(positions.status, 'OPEN'));
  return conn
    .select({ position: positions, instrument: instruments })
    .from(positions)
    .innerJoin(instruments, eq(instruments.id, positions.instrumentId))
    .where(where)
    .orderBy(asc(positions.openedAt), asc(positions.id));
}

/** Open quantity per (instrument, product) — what the trade window may sell. */
export async function heldQuantities(userId: string, instrumentId: number, conn: DbOrTx = db): Promise<Record<Product, number>> {
  const rows = await conn
    .select({ product: positions.product, quantity: positions.quantity })
    .from(positions)
    .where(and(eq(positions.userId, userId), eq(positions.instrumentId, instrumentId), eq(positions.status, 'OPEN')));
  const out: Record<Product, number> = { CNC: 0, MIS: 0 };
  for (const r of rows) out[r.product as Product] += r.quantity;
  return out;
}

/** Open quantity by instrument for a whole page of rows — one query, not one per row. */
export async function openQuantitiesByInstrument(userId: string, conn: DbOrTx = db): Promise<Map<number, Record<Product, number>>> {
  const rows = await conn
    .select({ instrumentId: positions.instrumentId, product: positions.product, quantity: positions.quantity })
    .from(positions)
    .where(and(eq(positions.userId, userId), eq(positions.status, 'OPEN')));
  const out = new Map<number, Record<Product, number>>();
  for (const r of rows) {
    const held = out.get(r.instrumentId) ?? { CNC: 0, MIS: 0 };
    held[r.product as Product] += r.quantity;
    out.set(r.instrumentId, held);
  }
  return out;
}

/** Every position, open and closed, newest first — the export's view. */
export async function listAllPositions(userId: string, limit = 10_000, conn: DbOrTx = db): Promise<OpenPositionRow[]> {
  return conn
    .select({ position: positions, instrument: instruments })
    .from(positions)
    .innerJoin(instruments, eq(instruments.id, positions.instrumentId))
    .where(eq(positions.userId, userId))
    .orderBy(desc(positions.openedAt), desc(positions.id))
    .limit(limit);
}
