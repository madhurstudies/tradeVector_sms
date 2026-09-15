/**
 * Reading the public holiday calendar so the weekly watch can compare it with
 * `holidays-2026.ts`. Pure: HTML in, dates out. The exchange calendar as
 * mirrored on zerodha.com/marketintel/holiday-calendar: one table row per
 * trading holiday, date first ("15 Jan 2026", sometimes followed by "Long
 * weekend"), then weekday, then name. The weekend-holiday table lists the
 * weekday first, so it is excluded by construction.
 */

import type { HolidaySeed } from './holidays-2026';

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function cellText(cell: string): string {
  return cell.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export function parseHolidayCalendar(html: string, year: number): HolidaySeed[] {
  const out: HolidaySeed[] = [];
  for (const row of html.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (row.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) ?? []).map(cellText);
    if (cells.length < 3) continue;
    const m = cells[0]!.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/);
    if (!m || Number(m[3]) !== year) continue;
    const month = MONTHS[m[2]!.toLowerCase()];
    if (!month) continue;
    out.push({ date: `${m[3]}-${month}-${m[1]!.padStart(2, '0')}`, description: cells[2]! });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface HolidayDiff {
  /** Published, but not in our file. */
  missing: HolidaySeed[];
  /** In our file, but not published. */
  extra: HolidaySeed[];
}

export function diffHolidays(published: readonly HolidaySeed[], ours: readonly HolidaySeed[]): HolidayDiff {
  const pub = new Set(published.map((h) => h.date));
  const own = new Set(ours.map((h) => h.date));
  return {
    missing: published.filter((h) => !own.has(h.date)),
    extra: ours.filter((h) => !pub.has(h.date)),
  };
}
