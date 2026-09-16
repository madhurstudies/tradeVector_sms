/**
 * The layer above Clock (Appendix D §D.2).
 *
 * Every market-hours decision in the app asks MarketClock — order acceptance,
 * square-off, session badges, "market closed" messaging. None of them look at
 * a raw timestamp.
 */

import type { Clock } from '@/lib/time/clock';
import { istDateKey, istDayStart, istParts, isWeekendIST } from '@/lib/time/ist';

export type Session =
  | 'CLOSED'
  | 'PRE_OPEN'
  | 'NORMAL'
  | 'SQUAREOFF_WINDOW'
  | 'HOLIDAY'
  | 'WEEKEND';

/** Charter §7 session boundaries, as minutes since IST midnight. */
export const SESSION_BOUNDARIES = {
  preOpenStart: 9 * 60, // 09:00
  normalStart: 9 * 60 + 15, // 09:15
  squareoffStart: 15 * 60 + 20, // 15:20
  normalEnd: 15 * 60 + 30, // 15:30
} as const;

export class MarketClock {
  constructor(
    private readonly clock: Clock,
    /** 'YYYY-MM-DD' IST keys. Seeded from market_holidays. */
    private readonly holidays: ReadonlySet<string> = new Set(),
  ) {}

  now(): Date {
    return this.clock.now();
  }

  /** 'YYYY-MM-DD' in IST — the trading-day key DP aggregation groups on. */
  tradingDayIST(): string {
    return istDateKey(this.clock.now());
  }

  isHoliday(instant: Date = this.clock.now()): boolean {
    return this.holidays.has(istDateKey(instant));
  }

  session(instant: Date = this.clock.now()): Session {
    if (isWeekendIST(instant)) return 'WEEKEND';
    if (this.isHoliday(instant)) return 'HOLIDAY';

    const { minutesOfDay: m } = istParts(instant);
    const b = SESSION_BOUNDARIES;

    if (m >= b.preOpenStart && m < b.normalStart) return 'PRE_OPEN';
    if (m >= b.normalStart && m < b.squareoffStart) return 'NORMAL';
    if (m >= b.squareoffStart && m < b.normalEnd) return 'SQUAREOFF_WINDOW';
    return 'CLOSED';
  }

  /** True only during 09:15–15:20 on a trading day. */
  isOpen(instant: Date = this.clock.now()): boolean {
    return this.session(instant) === 'NORMAL';
  }

  /** True 09:15–15:30 — orders still execute during the square-off window. */
  acceptsOrders(instant: Date = this.clock.now()): boolean {
    const s = this.session(instant);
    return s === 'NORMAL' || s === 'SQUAREOFF_WINDOW';
  }

  isTradingDay(instant: Date = this.clock.now()): boolean {
    return !isWeekendIST(instant) && !this.isHoliday(instant);
  }

  /** True from pre-open through the square-off window — when prices are moving and worth refreshing. */
  isLive(instant: Date = this.clock.now()): boolean {
    const s = this.session(instant);
    return s === 'PRE_OPEN' || s === 'NORMAL' || s === 'SQUAREOFF_WINDOW';
  }

  /**
   * The next 09:15 IST on a trading day — where an order placed outside
   * market hours will be filled (Charter §5.1, PENDING → QUEUED → OPEN).
   * Before 09:15 on a trading day that is today's open; from 09:15 onward
   * it is the next trading day's, skipping weekends and holidays.
   */
  nextOpen(from: Date = this.clock.now()): Date {
    let dayStart = istDayStart(istDateKey(from));
    if (!this.isTradingDay(from) || istParts(from).minutesOfDay >= SESSION_BOUNDARIES.normalStart) {
      dayStart = new Date(dayStart.getTime() + DAY_MS);
    }
    while (!this.isTradingDay(dayStart)) {
      dayStart = new Date(dayStart.getTime() + DAY_MS);
    }
    return new Date(dayStart.getTime() + SESSION_BOUNDARIES.normalStart * 60_000);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Human-readable session label for the UI badge. */
export function sessionLabel(s: Session): string {
  switch (s) {
    case 'PRE_OPEN': return 'Pre-open';
    case 'NORMAL': return 'Market open';
    case 'SQUAREOFF_WINDOW': return 'Square-off window';
    case 'HOLIDAY': return 'Market holiday';
    case 'WEEKEND': return 'Weekend';
    case 'CLOSED': return 'Market closed';
  }
}
