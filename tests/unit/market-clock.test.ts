import { describe, expect, it } from 'vitest';

import { FixedClock } from '@/lib/time/clock';
import { MarketClock } from '@/lib/market/market-clock';

/** Build a MarketClock frozen at an IST wall-clock time. */
function at(ist: string, holidays: string[] = []): MarketClock {
  return new MarketClock(new FixedClock(new Date(ist)), new Set(holidays));
}

describe('session boundaries (Charter §7)', () => {
  it('is CLOSED before pre-open', () => {
    expect(at('2026-09-15T08:59:59+05:30').session()).toBe('CLOSED');
  });

  it('is PRE_OPEN from 09:00 to 09:15', () => {
    expect(at('2026-09-15T09:00:00+05:30').session()).toBe('PRE_OPEN');
    expect(at('2026-09-15T09:14:59+05:30').session()).toBe('PRE_OPEN');
  });

  it('is NORMAL from 09:15 to 15:20', () => {
    expect(at('2026-09-15T09:15:00+05:30').session()).toBe('NORMAL');
    expect(at('2026-09-15T12:30:00+05:30').session()).toBe('NORMAL');
    expect(at('2026-09-15T15:19:59+05:30').session()).toBe('NORMAL');
  });

  it('is SQUAREOFF_WINDOW from 15:20 to 15:30', () => {
    expect(at('2026-09-15T15:20:00+05:30').session()).toBe('SQUAREOFF_WINDOW');
    expect(at('2026-09-15T15:29:59+05:30').session()).toBe('SQUAREOFF_WINDOW');
  });

  it('is CLOSED from 15:30', () => {
    expect(at('2026-09-15T15:30:00+05:30').session()).toBe('CLOSED');
    expect(at('2026-09-15T17:00:00+05:30').session()).toBe('CLOSED');
  });
});

describe('non-trading days', () => {
  it('reports WEEKEND regardless of the hour', () => {
    expect(at('2026-09-19T11:00:00+05:30').session()).toBe('WEEKEND'); // Saturday
    expect(at('2026-09-20T11:00:00+05:30').session()).toBe('WEEKEND'); // Sunday
  });

  it('reports HOLIDAY for a seeded date', () => {
    const clock = at('2026-10-20T11:00:00+05:30', ['2026-10-20']);
    expect(clock.session()).toBe('HOLIDAY');
    expect(clock.isOpen()).toBe(false);
    expect(clock.isTradingDay()).toBe(false);
  });

  it('does not fire on a weekday that happens to be a holiday', () => {
    // The failure mode Charter §7 warns about: a scheduler assuming every
    // weekday is a trading day, firing on Republic Day.
    expect(at('2026-01-26T11:00:00+05:30', ['2026-01-26']).isOpen()).toBe(false);
  });

  it('matches holidays on the IST day, not the UTC day', () => {
    // 19:00 UTC on 19 Oct is already 00:30 IST on 20 Oct — a holiday.
    const clock = new MarketClock(
      new FixedClock(new Date('2026-10-19T19:00:00Z')),
      new Set(['2026-10-20']),
    );
    expect(clock.isHoliday()).toBe(true);
  });
});

describe('order acceptance', () => {
  it('accepts orders during the square-off window but reports the market as not open', () => {
    const clock = at('2026-09-15T15:22:00+05:30');
    expect(clock.isOpen()).toBe(false);
    expect(clock.acceptsOrders()).toBe(true);
  });

  it('rejects orders outside the session', () => {
    expect(at('2026-09-15T09:05:00+05:30').acceptsOrders()).toBe(false);
    expect(at('2026-09-15T17:00:00+05:30').acceptsOrders()).toBe(false);
    expect(at('2026-09-19T11:00:00+05:30').acceptsOrders()).toBe(false);
  });
});

describe('tradingDayIST', () => {
  it('returns the IST calendar day', () => {
    expect(at('2026-09-15T10:32:00+05:30').tradingDayIST()).toBe('2026-09-15');
    // 01:30 IST on the 15th, which is 20:00 UTC on the 14th.
    expect(at('2026-09-15T01:30:00+05:30').tradingDayIST()).toBe('2026-09-15');
  });
});

describe('FixedClock', () => {
  it('does not move on its own', () => {
    const clock = new FixedClock(new Date('2026-09-15T10:32:00+05:30'));
    expect(clock.now().getTime()).toBe(clock.now().getTime());
  });

  it('advances only when told to', () => {
    const clock = new FixedClock(new Date('2026-09-15T15:19:00+05:30'));
    const market = new MarketClock(clock);
    expect(market.session()).toBe('NORMAL');
    clock.advance(2 * 60 * 1000);
    expect(market.session()).toBe('SQUAREOFF_WINDOW');
  });
});

describe('nextOpen — where an after-hours order is filled', () => {
  const iso = (d: Date) => d.toISOString();
  const OPEN_TUE = '2026-09-15T03:45:00.000Z'; // 09:15 IST
  const OPEN_WED = '2026-09-16T03:45:00.000Z';
  const OPEN_MON = '2026-09-21T03:45:00.000Z';

  it('is today 09:15 before the open on a trading day', () => {
    expect(iso(at('2026-09-15T08:00:00+05:30').nextOpen())).toBe(OPEN_TUE);
    expect(iso(at('2026-09-15T09:14:59+05:30').nextOpen())).toBe(OPEN_TUE); // pre-open counts as before
  });

  it('is tomorrow 09:15 from the open onward', () => {
    expect(iso(at('2026-09-15T09:15:00+05:30').nextOpen())).toBe(OPEN_WED);
    expect(iso(at('2026-09-15T12:30:00+05:30').nextOpen())).toBe(OPEN_WED);
    expect(iso(at('2026-09-15T15:30:00+05:30').nextOpen())).toBe(OPEN_WED);
    expect(iso(at('2026-09-15T23:59:59+05:30').nextOpen())).toBe(OPEN_WED);
  });

  it('skips the weekend', () => {
    expect(iso(at('2026-09-18T17:00:00+05:30').nextOpen())).toBe(OPEN_MON); // Friday evening
    expect(iso(at('2026-09-19T11:00:00+05:30').nextOpen())).toBe(OPEN_MON); // Saturday
    expect(iso(at('2026-09-20T08:00:00+05:30').nextOpen())).toBe(OPEN_MON); // Sunday morning
  });

  it('skips holidays, including a holiday run into a weekend', () => {
    // Fri 2 Oct 2026 is a holiday: Thursday evening → Monday 5 Oct.
    expect(iso(at('2026-10-01T17:00:00+05:30', ['2026-10-02']).nextOpen())).toBe('2026-10-05T03:45:00.000Z');
    // The morning of the holiday itself is not "before today's open".
    expect(iso(at('2026-10-02T08:00:00+05:30', ['2026-10-02']).nextOpen())).toBe('2026-10-05T03:45:00.000Z');
  });

  it('accepts an explicit instant', () => {
    const mc = at('2026-09-15T12:30:00+05:30');
    expect(iso(mc.nextOpen(new Date('2026-09-16T20:00:00+05:30')))).toBe('2026-09-17T03:45:00.000Z');
  });
});
