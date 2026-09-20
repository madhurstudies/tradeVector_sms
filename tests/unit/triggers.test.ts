import { describe, expect, it } from 'vitest';

import type { Candle } from '@/lib/market/provider';
import { paise } from '@/lib/money';
import { istDateKey, istParts } from '@/lib/time/ist';
import { barsAfter, evaluateLimit, evaluateStop, isMarketable, squareOffReference } from '@/lib/trading/triggers';

/** A one-minute bar at `hhmm` IST on 16 Sep 2026 with rupee prices. */
function bar(hhmm: string, o: number, h: number, l: number, c: number): Candle {
  const [hh, mm] = hhmm.split(':').map(Number);
  return {
    start: new Date(`2026-09-16T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`),
    openPaise: paise(Math.round(o * 100)),
    highPaise: paise(Math.round(h * 100)),
    lowPaise: paise(Math.round(l * 100)),
    closePaise: paise(Math.round(c * 100)),
    volume: 1000,
  };
}

const long = (stop: number | null, target: number | null) => ({ side: 'LONG' as const, stopPaise: stop === null ? null : paise(stop * 100), targetPaise: target === null ? null : paise(target * 100) });

describe('evaluateStop — a long position’s stop and target on bars', () => {
  it('a stop triggers on the first bar whose low touches it and fills at the stop', () => {
    const bars = [bar('10:30', 1258, 1262, 1255, 1256), bar('10:31', 1256, 1257, 1229.95, 1235), bar('10:32', 1235, 1240, 1228, 1230)];
    const t = evaluateStop(long(1230, 1310), bars);
    expect(t).toMatchObject({ kind: 'SL_HIT', referencePaise: 123_000 });
    expect(t!.bar.start.toISOString()).toBe('2026-09-16T05:01:00.000Z'); // 10:31 IST
  });

  it('a gap through the stop fills at the bar’s open, not the stop', () => {
    const bars = [bar('09:15', 1200, 1210, 1195, 1205)]; // opened ₹30 below a ₹1,230 stop
    expect(evaluateStop(long(1230, null), bars)).toMatchObject({ kind: 'SL_HIT', referencePaise: 120_000 });
  });

  it('a target triggers on the high and fills at the target — or better, on a gap up', () => {
    expect(evaluateStop(long(1230, 1310), [bar('11:00', 1300, 1310, 1298, 1305)])).toMatchObject({ kind: 'TP_HIT', referencePaise: 131_000 });
    expect(evaluateStop(long(1230, 1310), [bar('09:15', 1320, 1325, 1315, 1318)])).toMatchObject({ kind: 'TP_HIT', referencePaise: 132_000 });
  });

  it('both in one bar: the stop wins, unless the bar opened at or above the target', () => {
    const wild = bar('10:00', 1250, 1315, 1225, 1260);
    expect(evaluateStop(long(1230, 1310), [wild])!.kind).toBe('SL_HIT');
    const gapped = bar('10:00', 1312, 1320, 1225, 1230);
    expect(evaluateStop(long(1230, 1310), [gapped])).toMatchObject({ kind: 'TP_HIT', referencePaise: 131_200 });
  });

  it('nothing triggers when the bars stay inside the plan, or when there is no plan', () => {
    const calm = [bar('10:00', 1250, 1260, 1240, 1255), bar('10:01', 1255, 1265, 1245, 1250)];
    expect(evaluateStop(long(1230, 1310), calm)).toBeNull();
    expect(evaluateStop(long(null, null), [bar('10:00', 1, 9999, 0.01, 5)])).toBeNull();
    expect(evaluateStop(long(1230, 1310), [])).toBeNull();
  });

  it('a stop-only or target-only plan works on its own', () => {
    expect(evaluateStop(long(1230, null), [bar('10:00', 1250, 1400, 1240, 1300)])).toBeNull(); // no target to hit
    expect(evaluateStop(long(null, 1310), [bar('10:00', 1250, 1260, 1000, 1010)])).toBeNull(); // no stop to hit
  });

  it('touching exactly counts', () => {
    expect(evaluateStop(long(1230, 1310), [bar('10:00', 1250, 1260, 1230, 1240)])!.kind).toBe('SL_HIT');
    expect(evaluateStop(long(1230, 1310), [bar('10:00', 1250, 1310, 1240, 1300)])!.kind).toBe('TP_HIT');
  });
});

describe('evaluateLimit and isMarketable', () => {
  it('a buy limit fills when the low reaches it, at the limit or the better open; a sell limit on the high', () => {
    expect(evaluateLimit('BUY', paise(125_000), [bar('10:00', 1255, 1260, 1252, 1258), bar('10:01', 1258, 1259, 1249.5, 1251)])).toMatchObject({ fillPaise: 125_000 });
    expect(evaluateLimit('BUY', paise(125_000), [bar('09:15', 1240, 1245, 1238, 1242)])).toMatchObject({ fillPaise: 124_000 }); // gap below: better
    expect(evaluateLimit('SELL', paise(130_000), [bar('10:00', 1295, 1300, 1290, 1298)])).toMatchObject({ fillPaise: 130_000 });
    expect(evaluateLimit('SELL', paise(130_000), [bar('09:15', 1305, 1310, 1301, 1303)])).toMatchObject({ fillPaise: 130_500 });
    expect(evaluateLimit('BUY', paise(125_000), [bar('10:00', 1255, 1260, 1252, 1258)])).toBeNull();
  });

  it('marketable means the limit is already past the price', () => {
    expect(isMarketable('BUY', paise(126_000), paise(125_750))).toBe(true);
    expect(isMarketable('BUY', paise(125_000), paise(125_750))).toBe(false);
    expect(isMarketable('SELL', paise(125_000), paise(125_750))).toBe(true);
    expect(isMarketable('SELL', paise(126_000), paise(125_750))).toBe(false);
    expect(isMarketable('BUY', paise(125_750), paise(125_750))).toBe(true); // at the price: fills
  });
});

describe('barsAfter and squareOffReference', () => {
  const minutesOfDay = (d: Date) => istParts(d).minutesOfDay;

  it('barsAfter is strictly after — the entry bar is never re-walked', () => {
    const bars = [bar('12:30', 1, 1, 1, 1), bar('12:31', 2, 2, 2, 2)];
    expect(barsAfter(bars, new Date('2026-09-16T12:30:45+05:30')).map((b) => b.openPaise)).toEqual([200]);
    expect(barsAfter(bars, new Date('2026-09-16T12:30:00+05:30')).map((b) => b.openPaise)).toEqual([200]);
  });

  it('uses the 15:20 bar’s open, else the last close before 15:20, else nothing', () => {
    const bars = [bar('15:18', 1250, 1252, 1249, 1251), bar('15:19', 1251, 1253, 1250, 1252), bar('15:20', 1252.5, 1254, 1251, 1253)];
    expect(squareOffReference(bars, '2026-09-16', istDateKey, minutesOfDay)).toMatchObject({ referencePaise: 125_250 });
    expect(squareOffReference(bars.slice(0, 2), '2026-09-16', istDateKey, minutesOfDay)).toMatchObject({ referencePaise: 125_200 });
    expect(squareOffReference(bars, '2026-09-15', istDateKey, minutesOfDay)).toBeNull();
    // Only a daily bar for that day: its close.
    const daily: Candle = { ...bar('00:00', 1240, 1260, 1235, 1255), volume: 1 };
    expect(squareOffReference([daily], '2026-09-16', istDateKey, minutesOfDay)).toMatchObject({ referencePaise: 125_500 });
  });
});
