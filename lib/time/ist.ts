/**
 * IST calendar arithmetic.
 *
 * Charter §7: timestamps are stored UTC and rendered IST, and "same trading
 * day" (which the DP charge depends on) is an IST calendar day derived from a
 * UTC timestamp. India has no DST and has held UTC+05:30 since 1945, so a
 * fixed offset is exact here — no timezone database needed.
 */

export const IST_OFFSET_MINUTES = 330;
const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;

/** Fields of the IST wall clock for a given instant. */
export interface ISTParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number;
  second: number;
  /** 0 = Sunday. */
  weekday: number;
  /** Minutes since IST midnight — the form session logic compares against. */
  minutesOfDay: number;
}

export function istParts(instant: Date): ISTParts {
  // Shifting the epoch by the offset lets the UTC getters read IST fields.
  const shifted = new Date(instant.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    weekday: shifted.getUTCDay(),
    minutesOfDay: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** 'YYYY-MM-DD' in IST. The trading-day key. */
export function istDateKey(instant: Date): string {
  const p = istParts(instant);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** An IST wall-clock time → the UTC instant it denotes. */
export function istToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second) - IST_OFFSET_MS);
}

/** 'YYYY-MM-DD' (IST) → the UTC instant of IST midnight that day. */
export function istDayStart(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) {
    throw new RangeError(`Invalid IST date key: ${dateKey}`);
  }
  return istToUtc(y, m, d);
}

export function isWeekendIST(instant: Date): boolean {
  const wd = istParts(instant).weekday;
  return wd === 0 || wd === 6;
}

/** "14 Sep 2026, 14:18:03 IST" — the app's canonical timestamp rendering. */
export function formatIST(instant: Date, opts: { seconds?: boolean } = {}): string {
  const p = istParts(instant);
  const time = opts.seconds === false
    ? `${pad(p.hour)}:${pad(p.minute)}`
    : `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
  return `${p.day} ${MONTHS[p.month - 1]} ${p.year}, ${time} IST`;
}

/** "14:18:03" — for dense table cells where the date is in a column header. */
export function formatISTTime(instant: Date, opts: { seconds?: boolean } = {}): string {
  const p = istParts(instant);
  return opts.seconds === false
    ? `${pad(p.hour)}:${pad(p.minute)}`
    : `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
