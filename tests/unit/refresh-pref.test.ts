import { describe, expect, it } from 'vitest';

import { DELAYED_AFTER_SEC, isDelayed, type Quote } from '@/lib/market/provider';
import { CHECK_EVERY_MS, DEFAULT_REFRESH_SEC, REFRESH_OPTIONS, SERVER_CHECK_EVERY_MS, refreshMs } from '@/lib/market/refresh';
import { paise } from '@/lib/money';

describe('Settings → Live prices', () => {
  it('maps a stored preference to milliseconds, 0 = off, anything else = default', () => {
    expect(refreshMs('5')).toBe(5_000);
    expect(refreshMs('0')).toBe(0);
    expect(refreshMs('')).toBe(DEFAULT_REFRESH_SEC * 1000);
    expect(refreshMs(null)).toBe(DEFAULT_REFRESH_SEC * 1000);
    expect(refreshMs('7')).toBe(DEFAULT_REFRESH_SEC * 1000);
    expect(refreshMs('abc')).toBe(DEFAULT_REFRESH_SEC * 1000);
    expect(REFRESH_OPTIONS.some((o) => o.sec === DEFAULT_REFRESH_SEC)).toBe(true);
    expect(Math.min(...REFRESH_OPTIONS.filter((o) => o.sec > 0).map((o) => o.sec))).toBe(5); // the quote cache TTL
  });

  it('the client asks for the bookkeeping check less often than the server allows, so a tick that lands early is never dropped', () => {
    // Equal windows dropped about half the checks at 5 s and 15 s: the client's 45.00x s arrived as 44.99 s server-side.
    expect(SERVER_CHECK_EVERY_MS).toBeLessThan(CHECK_EVERY_MS);
    expect(CHECK_EVERY_MS - SERVER_CHECK_EVERY_MS).toBeGreaterThanOrEqual(5_000);
  });

  it('flags a quote DELAYED only once the feed is more than two minutes behind', () => {
    const at = new Date('2026-09-17T07:27:02Z'); // 12:57:02 IST, as measured on production
    const q: Quote = { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: at, source: 'yahoo' };
    expect(isDelayed(q, new Date(at.getTime() + 4_000))).toBe(false);
    expect(isDelayed(q, new Date(at.getTime() + DELAYED_AFTER_SEC * 1000))).toBe(false);
    expect(isDelayed(q, new Date(at.getTime() + DELAYED_AFTER_SEC * 1000 + 1000))).toBe(true);
    expect(isDelayed(q, new Date(at.getTime() + 15 * 60 * 1000))).toBe(true); // the fixture's 15-minute quote keeps its badge
  });
});
