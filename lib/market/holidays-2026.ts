/**
 * NSE trading holidays. Seeded annually — NSE publishes the next year's list
 * each December (Charter §7).
 *
 * ⚠ VERIFY BEFORE TRUSTING. These dates were entered by hand for the 2026
 * sprint and are not an authoritative source. Check against
 * nseindia.com/resources/exchange-communication-holidays before the first live
 * trading day, and re-seed each January.
 *
 * Note Muhurat trading: a special ~1-hour Diwali session that IS a trading day
 * at an unusual time, so it must not be listed here.
 */

export interface HolidaySeed {
  date: string; // 'YYYY-MM-DD' IST
  description: string;
}

export const NSE_HOLIDAYS_2026: readonly HolidaySeed[] = [
  { date: '2026-01-26', description: 'Republic Day' },
  { date: '2026-02-15', description: 'Mahashivratri' },
  { date: '2026-03-04', description: 'Holi' },
  { date: '2026-03-21', description: 'Id-ul-Fitr (Ramzan Id)' },
  { date: '2026-03-26', description: 'Ram Navami' },
  { date: '2026-03-31', description: 'Mahavir Jayanti' },
  { date: '2026-04-03', description: 'Good Friday' },
  { date: '2026-04-14', description: 'Dr. Ambedkar Jayanti' },
  { date: '2026-05-01', description: 'Maharashtra Day' },
  { date: '2026-05-27', description: 'Bakri Id' },
  { date: '2026-08-15', description: 'Independence Day' },
  { date: '2026-08-26', description: 'Ganesh Chaturthi' },
  { date: '2026-10-02', description: 'Gandhi Jayanti' },
  { date: '2026-10-20', description: 'Dussehra' },
  { date: '2026-11-09', description: 'Diwali Laxmi Puja' },
  { date: '2026-11-24', description: 'Guru Nanak Jayanti' },
  { date: '2026-12-25', description: 'Christmas' },
] as const;
