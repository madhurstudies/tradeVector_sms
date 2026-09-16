import { beforeEach, describe, expect, it } from 'vitest';

import { CANDLE_TTL_CLOSED_MS, CANDLE_TTL_LIVE_MS, cacheKey, clearCandleCache, readCandleCache, writeCandleCache } from '@/lib/chart/candle-cache';
import type { Candle } from '@/lib/market/provider';
import { paise } from '@/lib/money';

const bar = (t: number): Candle => ({ start: new Date(t), openPaise: paise(1), highPaise: paise(2), lowPaise: paise(1), closePaise: paise(2), volume: 1 });

describe('the in-memory candle cache', () => {
  beforeEach(() => clearCandleCache());

  it('serves bars for 30 s while live and 5 min when closed, on the market clock', () => {
    const key = cacheKey('reliance', 'NSE', '5m');
    expect(key).toBe('NSE:RELIANCE:5m');
    const t0 = new Date('2026-09-16T12:30:00+05:30');
    writeCandleCache(key, [bar(1)], t0);
    expect(readCandleCache(key, new Date(t0.getTime() + CANDLE_TTL_LIVE_MS - 1), true)).toHaveLength(1);
    expect(readCandleCache(key, new Date(t0.getTime() + CANDLE_TTL_LIVE_MS), true)).toBeNull();
    expect(readCandleCache(key, new Date(t0.getTime() + CANDLE_TTL_CLOSED_MS - 1), false)).toHaveLength(1);
    expect(readCandleCache(key, new Date(t0.getTime() + CANDLE_TTL_CLOSED_MS), false)).toBeNull();
  });

  it('never remembers an empty answer, and keeps a bounded number of keys', () => {
    const t0 = new Date(0);
    writeCandleCache('a', [], t0);
    expect(readCandleCache('a', t0, true)).toBeNull();
    for (let i = 0; i < 80; i++) writeCandleCache(`k${i}`, [bar(i)], new Date(i));
    expect(readCandleCache('k0', new Date(100), true)).toBeNull(); // evicted, oldest first
    expect(readCandleCache('k79', new Date(100), true)).toHaveLength(1);
  });
});
