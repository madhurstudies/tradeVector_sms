import { describe, expect, it } from 'vitest';

import { NSE_HOLIDAYS_2026 } from '@/lib/market/holidays-2026';

/**
 * The list is typed by hand once a year. These are the mistakes a human makes
 * doing that — the first version of the file had three of them.
 */
describe('NSE_HOLIDAYS_2026', () => {
  it('has only valid ISO dates in 2026', () => {
    for (const h of NSE_HOLIDAYS_2026) {
      expect(h.date).toMatch(/^2026-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(`${h.date}T00:00:00Z`))).toBe(false);
    }
  });

  it('contains no weekend dates — those are not trading holidays', () => {
    for (const h of NSE_HOLIDAYS_2026) {
      const dow = new Date(`${h.date}T00:00:00Z`).getUTCDay();
      expect(dow, `${h.date} ${h.description}`).not.toBe(0);
      expect(dow, `${h.date} ${h.description}`).not.toBe(6);
    }
  });

  it('is sorted and has no duplicate dates', () => {
    const dates = NSE_HOLIDAYS_2026.map((h) => h.date);
    expect([...dates].sort()).toEqual(dates);
    expect(new Set(dates).size).toBe(dates.length);
  });

  it('has a description on every row', () => {
    for (const h of NSE_HOLIDAYS_2026) expect(h.description.trim().length).toBeGreaterThan(0);
  });

  it('matches the exchange circular for the anchors the tests and presets rely on', () => {
    const byDate = new Map(NSE_HOLIDAYS_2026.map((h) => [h.date, h.description]));
    expect(byDate.get('2026-10-20')).toBe('Dussehra'); // TIME_PRESETS.holiday
    expect(byDate.get('2026-01-26')).toBe('Republic Day');
    expect(byDate.get('2026-12-25')).toBe('Christmas');
    expect(byDate.has('2026-08-15')).toBe(false); // Saturday in 2026
    expect(NSE_HOLIDAYS_2026).toHaveLength(16);
  });
});
