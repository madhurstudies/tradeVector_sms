import { describe, expect, it } from 'vitest';

import {
  formatIST,
  formatISTTime,
  istDateKey,
  istDayStart,
  istParts,
  istToUtc,
  isWeekendIST,
} from '@/lib/time/ist';

describe('istParts', () => {
  it('reads IST wall-clock fields from a UTC instant', () => {
    // 09:15 IST on 15 Sep 2026 is 03:45 UTC the same day.
    const p = istParts(new Date('2026-09-15T03:45:00Z'));
    expect(p).toMatchObject({ year: 2026, month: 9, day: 15, hour: 9, minute: 15 });
    expect(p.minutesOfDay).toBe(555);
  });

  it('handles the case that catches everyone: late UTC is the next IST day', () => {
    // 20:00 UTC on the 14th is 01:30 IST on the 15th.
    const p = istParts(new Date('2026-09-14T20:00:00Z'));
    expect(p.day).toBe(15);
    expect(p.hour).toBe(1);
  });

  it('handles the mirror case: early UTC is still the previous IST day only before 18:30', () => {
    const p = istParts(new Date('2026-09-15T18:29:00Z'));
    expect(p.day).toBe(15);
    expect(p.hour).toBe(23);
  });
});

describe('istDateKey — the trading-day key DP charges group on', () => {
  it('gives the IST calendar day, not the UTC one', () => {
    expect(istDateKey(new Date('2026-09-14T20:00:00Z'))).toBe('2026-09-15');
    expect(istDateKey(new Date('2026-09-15T03:45:00Z'))).toBe('2026-09-15');
    // 18:30 UTC is exactly IST midnight — the boundary.
    expect(istDateKey(new Date('2026-09-15T18:29:59Z'))).toBe('2026-09-15');
    expect(istDateKey(new Date('2026-09-15T18:30:00Z'))).toBe('2026-09-16');
  });

  it('groups two sells on the same trading day under one key', () => {
    // A 09:30 IST sell and a 15:10 IST sell: one DP charge, not two.
    const morning = new Date('2026-09-15T04:00:00Z');
    const afternoon = new Date('2026-09-15T09:40:00Z');
    expect(istDateKey(morning)).toBe(istDateKey(afternoon));
  });

  it('pads single-digit months and days', () => {
    expect(istDateKey(new Date('2026-01-05T06:00:00Z'))).toBe('2026-01-05');
  });
});

describe('istToUtc', () => {
  it('inverts istParts', () => {
    const utc = istToUtc(2026, 9, 15, 9, 15);
    expect(utc.toISOString()).toBe('2026-09-15T03:45:00.000Z');
  });

  it('round-trips through istDayStart', () => {
    expect(istDayStart('2026-09-15').toISOString()).toBe('2026-09-14T18:30:00.000Z');
  });
});

describe('isWeekendIST', () => {
  it('uses the IST day, not the UTC day', () => {
    // 20:00 UTC Friday is already Saturday in IST.
    expect(isWeekendIST(new Date('2026-09-18T20:00:00Z'))).toBe(true);
    expect(isWeekendIST(new Date('2026-09-18T06:00:00Z'))).toBe(false);
    expect(isWeekendIST(new Date('2026-09-19T06:00:00Z'))).toBe(true); // Saturday
    expect(isWeekendIST(new Date('2026-09-20T06:00:00Z'))).toBe(true); // Sunday
  });
});

describe('formatting', () => {
  it('renders IST, never UTC', () => {
    expect(formatIST(new Date('2026-09-15T08:48:03Z'))).toBe('15 Sep 2026, 14:18:03 IST');
    expect(formatIST(new Date('2026-09-15T08:48:03Z'), { seconds: false })).toBe(
      '15 Sep 2026, 14:18 IST',
    );
    expect(formatISTTime(new Date('2026-09-15T08:48:03Z'))).toBe('14:18:03');
  });
});
