import { beforeAll, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * `syncHolidays()` must make the table equal to the file: corrections replace
 * their wrong predecessors, and running it twice is a no-op.
 */
describe.skipIf(!HAS_TEST_DB)('syncHolidays', () => {
  beforeAll(async () => {
    await resetTestDb();
  });

  it('upserts the year and removes rows the file no longer lists', async () => {
    const { db } = await import('@/lib/db');
    const { marketHolidays } = await import('@/lib/db/schema');
    const { syncHolidays } = await import('@/lib/market/holidays');
    const { NSE_HOLIDAYS_2026 } = await import('@/lib/market/holidays-2026');

    // A wrong date from the old hand-typed list, and a stale description.
    await db.insert(marketHolidays).values({ holidayDate: '2026-08-26', exchange: 'NSE', description: 'Ganesh Chaturthi (wrong day)' }).onConflictDoNothing();
    await db.insert(marketHolidays).values({ holidayDate: '2026-03-03', exchange: 'NSE', description: 'old text' }).onConflictDoUpdate({ target: marketHolidays.holidayDate, set: { description: 'old text' } });
    // A row from another year must be left alone.
    await db.insert(marketHolidays).values({ holidayDate: '2027-01-26', exchange: 'NSE', description: 'Republic Day' }).onConflictDoNothing();

    const first = await syncHolidays();
    expect(first).toEqual({ year: 2026, upserted: NSE_HOLIDAYS_2026.length, removed: 1 });

    const rows = await db.select().from(marketHolidays);
    const dates2026 = rows.filter((r) => r.holidayDate.startsWith('2026-')).map((r) => r.holidayDate).sort();
    expect(dates2026).toEqual(NSE_HOLIDAYS_2026.map((h) => h.date));
    expect(rows.find((r) => r.holidayDate === '2026-03-03')?.description).toBe('Holi');
    expect(rows.some((r) => r.holidayDate === '2027-01-26')).toBe(true);

    const second = await syncHolidays();
    expect(second.removed).toBe(0);
    expect((await db.select().from(marketHolidays)).length).toBe(rows.length);
  });

  it('refuses a list that is not for the requested year', async () => {
    const { syncHolidays } = await import('@/lib/market/holidays');
    await expect(syncHolidays(2026, [{ date: '2027-01-26', description: 'x' }])).rejects.toThrow(/not in 2026/);
  });
});
