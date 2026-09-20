import { and, desc, eq, gte, inArray, isNotNull, lte } from 'drizzle-orm';

import { db, type Db, type DbOrTx } from '@/lib/db';
import { corporateActions, instruments, type CorporateAction, type Instrument } from '@/lib/db/schema';

export interface CorporateActionRow {
  action: CorporateAction;
  instrument: Instrument;
}

/** Everything on file, newest ex-date first. Actions are global — they belong to the scrip, not a trader. */
export async function listCorporateActions(limit = 100, conn: Db = db): Promise<CorporateActionRow[]> {
  return conn
    .select({ action: corporateActions, instrument: instruments })
    .from(corporateActions)
    .innerJoin(instruments, eq(instruments.id, corporateActions.instrumentId))
    .orderBy(desc(corporateActions.exDate), desc(corporateActions.id))
    .limit(limit);
}

/**
 * Instruments among `instrumentIds` with an action whose ex-date falls in
 * [`fromDay`, `toDay`] (IST 'YYYY-MM-DD'). The gap flag on a position row is
 * suppressed for these: the move has an explanation on file.
 */
export async function instrumentsWithActionBetween(instrumentIds: readonly number[], fromDay: string, toDay: string, conn: DbOrTx = db, opts: { appliedOnly?: boolean } = {}): Promise<Set<number>> {
  if (instrumentIds.length === 0) return new Set();
  const rows = await conn
    .selectDistinct({ instrumentId: corporateActions.instrumentId })
    .from(corporateActions)
    .where(and(inArray(corporateActions.instrumentId, [...instrumentIds]), gte(corporateActions.exDate, fromDay), lte(corporateActions.exDate, toDay), ...(opts.appliedOnly ? [isNotNull(corporateActions.appliedAt)] : [])));
  return new Set(rows.map((r) => r.instrumentId));
}
