/**
 * Keeping `market_holidays` equal to the version-controlled list.
 *
 * The file is the source of truth. This upserts every listed date and removes
 * any row for the same year that the file no longer contains, so a corrected
 * date does not leave its wrong predecessor behind. Idempotent: a second run
 * changes nothing. Called by the seed (dev/test) and by the weekly
 * housekeeping job (production), which is how a fix reaches every branch.
 */

import { and, gte, lt, notInArray, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { marketHolidays } from '@/lib/db/schema';
import { NSE_HOLIDAYS_2026, type HolidaySeed } from './holidays-2026';

export interface HolidaySyncReport {
  year: number;
  upserted: number;
  removed: number;
}

export async function syncHolidays(
  year = 2026,
  list: readonly HolidaySeed[] = NSE_HOLIDAYS_2026,
): Promise<HolidaySyncReport> {
  const dates = list.map((h) => h.date);
  for (const d of dates) {
    if (!d.startsWith(`${year}-`)) throw new Error(`Holiday ${d} is not in ${year}`);
  }

  return db.transaction(async (tx) => {
    await tx
      .insert(marketHolidays)
      .values(list.map((h) => ({ holidayDate: h.date, exchange: 'NSE', description: h.description })))
      .onConflictDoUpdate({
        target: marketHolidays.holidayDate,
        set: { exchange: 'NSE', description: sql`excluded.description` },
      });

    const removed = await tx
      .delete(marketHolidays)
      .where(
        and(
          gte(marketHolidays.holidayDate, `${year}-01-01`),
          lt(marketHolidays.holidayDate, `${year + 1}-01-01`),
          notInArray(marketHolidays.holidayDate, dates),
        ),
      )
      .returning({ d: marketHolidays.holidayDate });

    return { year, upserted: list.length, removed: removed.length };
  });
}
