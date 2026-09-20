import { beforeEach, describe, expect, it } from 'vitest';

import { clearCandleCache } from '@/lib/chart/candle-cache';
import { getCandlesCached, timeframeCovering } from '@/lib/market/candles';
import { FixtureProvider } from '@/lib/market/fixture-provider';
import type { Candle } from '@/lib/market/provider';
import { paise } from '@/lib/money';

const bar = (t: string, px: number): Candle => ({ start: new Date(t), openPaise: paise(px), highPaise: paise(px), lowPaise: paise(px), closePaise: paise(px), volume: 1 });

/**
 * Which bars the automation walks (`lib/market/candles.ts`): the finest
 * timeframe whose range reaches back to where the walk resumes, and the
 * shared cache — bypassed for a provider whose bars are a function of
 * mutable local state.
 */
describe('timeframeCovering', () => {
  const now = new Date('2026-09-16T12:30:00+05:30');

  it('one-minute bars for the same IST day, five-minute for the week, then 15m, 1h, daily', () => {
    expect(timeframeCovering(new Date('2026-09-16T09:15:00+05:30'), now).id).toBe('1m');
    expect(timeframeCovering(new Date('2026-09-15T12:30:00+05:30'), now).id).toBe('5m'); // exactly a day: yesterday's session
    expect(timeframeCovering(new Date('2026-09-15T23:59:00+05:30'), now).id).toBe('5m'); // a different IST day, under 24 h
    expect(timeframeCovering(new Date('2026-09-12T12:30:00+05:30'), now).id).toBe('5m');
    expect(timeframeCovering(new Date('2026-09-01T12:30:00+05:30'), now).id).toBe('15m');
    expect(timeframeCovering(new Date('2026-07-01T12:30:00+05:30'), now).id).toBe('1h');
    expect(timeframeCovering(new Date('2026-05-01T12:30:00+05:30'), now).id).toBe('1D');
  });

  it('a same-day instant across UTC midnight is still one IST day', () => {
    // 04:00 IST is 22:30 UTC the day before; both are 16 Sep in IST.
    expect(timeframeCovering(new Date('2026-09-16T04:00:00+05:30'), now).id).toBe('1m');
  });
});

describe('getCandlesCached', () => {
  beforeEach(() => clearCandleCache());
  const now = new Date('2026-09-16T12:30:00+05:30');

  it('fetches once per symbol and timeframe and serves the cache after that', async () => {
    const provider = new FixtureProvider();
    let calls = 0;
    const tf = { id: '1m', label: '1m', range: '1d', interval: '1m', stepSec: 60, intraday: true } as never;
    provider.getCandles = async () => {
      calls += 1;
      return [bar('2026-09-16T12:00:00+05:30', 100)];
    };
    const a = await getCandlesCached('RELIANCE', 'NSE', tf, { provider, now, live: true });
    const b = await getCandlesCached('RELIANCE', 'NSE', tf, { provider, now, live: true });
    expect(a).toHaveLength(1);
    expect(b).toBe(a);
    expect(calls).toBe(1);
  });

  it('bypasses the cache for a provider that declares its bars uncached — the dev fixture under a frozen clock', async () => {
    const provider = new FixtureProvider();
    (provider as { uncachedCandles?: boolean }).uncachedCandles = true;
    let px = 100;
    const tf = { id: '1m', label: '1m', range: '1d', interval: '1m', stepSec: 60, intraday: true } as never;
    provider.getCandles = async () => [bar('2026-09-16T12:00:00+05:30', px)];
    expect((await getCandlesCached('RELIANCE', 'NSE', tf, { provider, now, live: true }))[0]!.closePaise).toBe(100);
    px = 200; // the price changed on /dev; the clock did not move
    expect((await getCandlesCached('RELIANCE', 'NSE', tf, { provider, now, live: true }))[0]!.closePaise).toBe(200);
  });
});
