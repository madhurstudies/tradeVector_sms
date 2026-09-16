/**
 * The instrument master in the database: the sync job's write path and the
 * search the watchlist and trade window read from.
 */

import { and, asc, desc, eq, ilike, notInArray, or, sql } from 'drizzle-orm';

import { db, type Db } from '@/lib/db';
import { instruments, type Instrument } from '@/lib/db/schema';
import { tradeability, type InstrumentRow, type Tradeability } from '@/lib/market/instrument-master';
import type { Exchange } from '@/lib/charges/types';

const BATCH = 500;

/**
 * Insert or refresh every row. Keyed on (symbol, exchange); a re-listed or
 * renamed company updates in place, so `instruments.id` — which trades and
 * watchlists reference — never changes for a ticker. Idempotent.
 */
export async function upsertInstruments(rows: readonly InstrumentRow[], now: Date, conn: Db = db): Promise<number> {
  for (let i = 0; i < rows.length; i += BATCH) {
    const slice = rows.slice(i, i + BATCH);
    await conn
      .insert(instruments)
      .values(
        slice.map((r) => ({
          symbol: r.symbol,
          exchange: r.exchange,
          yahooSymbol: r.yahooSymbol,
          isin: r.isin,
          companyName: r.companyName,
          series: r.series,
          lotSize: r.lotSize,
          isActive: true,
          delistedOn: null,
          isSeedData: false,
          updatedAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: [instruments.symbol, instruments.exchange],
        set: {
          yahooSymbol: sql`excluded.yahoo_symbol`,
          isin: sql`excluded.isin`,
          companyName: sql`excluded.company_name`,
          series: sql`excluded.series`,
          lotSize: sql`excluded.lot_size`,
          isActive: true,
          delistedOn: null,
          isSeedData: false,
          updatedAt: now,
        },
      });
  }
  return rows.length;
}

/**
 * Anything on this exchange that the fresh list no longer carries is marked
 * inactive with today's date — never deleted, because a trade may reference it.
 */
export async function deactivateMissing(
  exchange: Exchange,
  presentSymbols: readonly string[],
  today: string,
  conn: Db = db,
): Promise<number> {
  if (presentSymbols.length === 0) throw new Error(`Refusing to deactivate every ${exchange} instrument: empty list`);
  const gone = await conn
    .update(instruments)
    .set({ isActive: false, delistedOn: today, updatedAt: sql`now()` })
    .where(and(eq(instruments.exchange, exchange), eq(instruments.isActive, true), notInArray(instruments.symbol, [...presentSymbols])))
    .returning({ id: instruments.id });
  return gone.length;
}

export interface InstrumentHit extends Instrument {
  tradeable: Tradeability;
}

/**
 * Search as a trader types: ticker prefix first, then company name anywhere,
 * NSE before BSE for the same ticker. Active instruments only. Non-tradeable
 * groups are returned — with the reason — rather than hidden, so "why can't I
 * buy this?" has an answer on screen.
 */
export async function searchInstruments(query: string, limit = 10, conn: Db = db): Promise<InstrumentHit[]> {
  const q = query.trim().replace(/[%_]/g, '');
  if (q.length === 0) return [];
  const prefix = `${q}%`;
  const anywhere = `%${q}%`;

  const rows = await conn
    .select()
    .from(instruments)
    .where(and(eq(instruments.isActive, true), or(ilike(instruments.symbol, prefix), ilike(instruments.companyName, anywhere))))
    .orderBy(
      sql`case when ${instruments.symbol} ilike ${prefix} then 0 else 1 end`,
      sql`case when ${instruments.exchange} = 'NSE' then 0 else 1 end`,
      asc(instruments.symbol),
    )
    .limit(limit);

  return rows.map((r) => ({ ...r, tradeable: tradeability(r.exchange as Exchange, r.series ?? '') }));
}

export async function getInstrumentById(id: number, conn: Db = db): Promise<InstrumentHit | null> {
  const [row] = await conn.select().from(instruments).where(eq(instruments.id, id)).limit(1);
  return row ? { ...row, tradeable: tradeability(row.exchange as Exchange, row.series ?? '') } : null;
}

export async function countInstruments(conn: Db = db): Promise<{ exchange: string; active: number }[]> {
  const rows = await conn
    .select({ exchange: instruments.exchange, active: sql<number>`count(*) filter (where ${instruments.isActive})::int` })
    .from(instruments)
    .groupBy(instruments.exchange)
    .orderBy(desc(instruments.exchange));
  return rows;
}
