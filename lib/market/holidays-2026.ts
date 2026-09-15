/**
 * NSE/BSE equity trading holidays, 2026. Seeded annually — NSE publishes the
 * next year's list each December (Charter §7).
 *
 * Source: zerodha.com/marketintel/holiday-calendar (which mirrors the NSE
 * circular), read 15 Sep 2026. The hand-entered list this replaced had Holi,
 * Bakri Eid, Ganesh Chaturthi and Diwali on the wrong days, was missing the
 * Jan 15 election holiday and Moharram, and listed three weekend dates.
 * `tests/unit/holidays.test.ts` now refuses weekend dates and duplicates.
 *
 * Holidays that fall on a weekend are NOT listed — they are not trading
 * holidays: Maha Shivaratri (Sun 15 Feb), Eid-Ul-Fitr (Sat 21 Mar),
 * Independence Day (Sat 15 Aug), Diwali-Laxmi Pujan (Sun 8 Nov).
 *
 * Muhurat trading (Sun 8 Nov 2026) is a special ~1-hour session on a
 * non-trading day; `MarketClock` does not model it (Charter §7).
 *
 * `syncHolidays()` in ./holidays.ts makes the database match this file —
 * additions, corrections and removals alike — so a fix here is a fix
 * everywhere after the next seed or housekeeping run.
 */

export interface HolidaySeed {
  date: string; // 'YYYY-MM-DD' IST
  description: string;
}

export const NSE_HOLIDAYS_2026: readonly HolidaySeed[] = [
  { date: '2026-01-15', description: 'Municipal Corporation Elections in Maharashtra' },
  { date: '2026-01-26', description: 'Republic Day' },
  { date: '2026-03-03', description: 'Holi' },
  { date: '2026-03-26', description: 'Shri Ram Navami' },
  { date: '2026-03-31', description: 'Shri Mahavir Jayanti' },
  { date: '2026-04-03', description: 'Good Friday' },
  { date: '2026-04-14', description: 'Dr. Baba Saheb Ambedkar Jayanti' },
  { date: '2026-05-01', description: 'Maharashtra Day' },
  { date: '2026-05-28', description: 'Bakri Eid' },
  { date: '2026-06-26', description: 'Moharram' },
  { date: '2026-09-14', description: 'Ganesh Chaturthi' },
  { date: '2026-10-02', description: 'Mahatma Gandhi Jayanti' },
  { date: '2026-10-20', description: 'Dussehra' },
  { date: '2026-11-10', description: 'Diwali-Balipratipada' },
  { date: '2026-11-24', description: 'Prakash Gurpurb Sri Guru Nanak Dev' },
  { date: '2026-12-25', description: 'Christmas' },
] as const;
