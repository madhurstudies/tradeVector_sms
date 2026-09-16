import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { barIndexFor, markersFor, type ChartTrade } from '@/lib/chart/markers';
import { toChartBars, toChartQuote } from '@/lib/chart/payload';
import { FixtureProvider } from '@/lib/market/fixture-provider';
import type { Candle } from '@/lib/market/provider';
import { barStarts, syntheticCandles } from '@/lib/market/synthetic-candles';
import { DEFAULT_TIMEFRAME, TIMEFRAMES, timeframeById, type Timeframe } from '@/lib/market/timeframes';
import { parseYahooCandles } from '@/lib/market/yahoo';
import { paise } from '@/lib/money';
import { istParts, istDateKey, isWeekendIST } from '@/lib/time/ist';

const fixture = (name: string) => JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/yahoo', name), 'utf8')) as unknown;
const tf = (id: string): Timeframe => timeframeById(id)!;

describe('the timeframe menu', () => {
  it('offers minute to month, defaults to daily, and answers null for junk', () => {
    expect(TIMEFRAMES.map((t) => t.id)).toEqual(['1m', '5m', '15m', '1h', '1D', '1W', '1M']);
    expect(timeframeById(DEFAULT_TIMEFRAME)?.id).toBe('1D');
    expect(timeframeById('1s')).toBeNull(); // seconds are not on the menu: the feed has none
    expect(timeframeById('')).toBeNull();
    expect(timeframeById(undefined)).toBeNull();
    expect(timeframeById('__proto__')).toBeNull();
  });

  it('keeps each interval inside the range Yahoo serves it for', () => {
    const limits: Record<string, string[]> = { '1m': ['1d', '5d'], '5m': ['1d', '5d', '1mo'], '15m': ['1d', '5d', '1mo'], '60m': ['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y'], '1d': ['1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'max'], '1wk': ['1y', '2y', '5y', '10y', 'max'], '1mo': ['5y', '10y', 'max'] };
    for (const t of TIMEFRAMES) expect(limits[t.interval], t.id).toContain(t.range);
  });
});

describe('parseYahooCandles', () => {
  it('reads a real 5-minute session: 73 bars, the two empty tail rows dropped, oldest first, on the 09:15 grid', () => {
    const bars = parseYahooCandles(fixture('reliance-5m-1d.json'));
    expect(bars).toHaveLength(73);
    expect(istParts(bars[0]!.start).minutesOfDay).toBe(9 * 60 + 15);
    expect(bars[0]!.openPaise).toBe(124_330);
    expect(bars[0]!.highPaise).toBe(125_270);
    expect(bars[0]!.lowPaise).toBe(124_250);
    expect(bars[0]!.closePaise).toBe(124_550);
    expect(bars[0]!.volume).toBe(500_649);
    for (let i = 1; i < bars.length; i++) {
      expect(bars[i]!.start.getTime()).toBeGreaterThan(bars[i - 1]!.start.getTime());
      expect(bars[i]!.start.getTime() - bars[i - 1]!.start.getTime()).toBe(300_000);
    }
    for (const b of bars) {
      expect(b.highPaise).toBeGreaterThanOrEqual(Math.max(b.openPaise, b.closePaise));
      expect(b.lowPaise).toBeLessThanOrEqual(Math.min(b.openPaise, b.closePaise));
    }
  });

  it('the daily quote response is also one bar', () => {
    const bars = parseYahooCandles(fixture('reliance-ns-1d.json'));
    expect(bars).toHaveLength(1);
    expect(bars[0]!.openPaise).toBeGreaterThan(0);
  });

  it('is empty for an unknown symbol, a non-INR listing, garbage, and a body with no arrays', () => {
    expect(parseYahooCandles(fixture('not-found.json'))).toEqual([]);
    expect(parseYahooCandles({ chart: { result: [{ meta: { currency: 'USD' }, timestamp: [1], indicators: { quote: [{ open: [1], high: [1], low: [1], close: [1] }] } }] } })).toEqual([]);
    expect(parseYahooCandles(null)).toEqual([]);
    expect(parseYahooCandles('nope')).toEqual([]);
    expect(parseYahooCandles({ chart: { result: [{ meta: {} }] } })).toEqual([]);
  });

  it('drops a bar missing any price, de-duplicates a repeated timestamp, sorts, and widens a glitched high/low to the body', () => {
    const body = {
      chart: {
        result: [
          {
            meta: { currency: 'INR' },
            timestamp: [300, 100, 200, 200, 400],
            indicators: {
              quote: [
                {
                  open: [3, 1, 2, 2.5, null],
                  high: [3.5, 1.5, 1.9, 2.6, 5], // bar at 200: high below the body → widened
                  low: [2.9, 0.9, 2.4, 2.4, 4], // and low above it
                  close: [3.2, 1.2, 2.2, 2.55, 4.5],
                  volume: [10, 20, 30, 40, 50],
                },
              ],
            },
          },
        ],
      },
    };
    const bars = parseYahooCandles(body);
    expect(bars.map((b) => b.start.getTime() / 1000)).toEqual([100, 200, 300]);
    const dup = bars[1]!; // the later duplicate wins
    expect(dup.openPaise).toBe(250);
    expect(dup.highPaise).toBe(260);
    expect(dup.lowPaise).toBe(240);
  });
});

describe('syntheticCandles — the offline picture', () => {
  const END = new Date('2026-09-16T12:30:00+05:30'); // Wednesday, mid-session

  it('is deterministic per symbol and timeframe, ends exactly at the LTP, and is internally consistent', () => {
    for (const t of TIMEFRAMES) {
      const a = syntheticCandles({ symbol: 'RELIANCE', timeframe: t, ltpPaise: paise(125_750), end: END });
      const b = syntheticCandles({ symbol: 'RELIANCE', timeframe: t, ltpPaise: paise(125_750), end: END });
      expect(a).toEqual(b);
      expect(a.length).toBeGreaterThan(50);
      expect(a[a.length - 1]!.closePaise).toBe(125_750);
      for (let i = 0; i < a.length; i++) {
        const c = a[i]!;
        expect(c.highPaise).toBeGreaterThanOrEqual(Math.max(c.openPaise, c.closePaise));
        expect(c.lowPaise).toBeLessThanOrEqual(Math.min(c.openPaise, c.closePaise));
        expect(c.lowPaise).toBeGreaterThan(0);
        expect(c.openPaise % 5).toBe(0); // on the ₹0.05 tick above ₹250
        expect(c.volume).toBeGreaterThan(0);
        if (i > 0) {
          expect(c.start.getTime()).toBeGreaterThan(a[i - 1]!.start.getTime());
          expect(c.openPaise).toBe(a[i - 1]!.closePaise); // each bar opens where the last closed
        }
      }
      const other = syntheticCandles({ symbol: 'TCS', timeframe: t, ltpPaise: paise(125_750), end: END });
      expect(other.map((c) => c.closePaise)).not.toEqual(a.map((c) => c.closePaise));
    }
  });

  it('intraday bars sit on the session grid and skip weekends; the last bar is the one containing `end`', () => {
    const five = barStarts(tf('5m'), END, 200);
    for (const s of five) {
      const m = istParts(s).minutesOfDay;
      expect(m).toBeGreaterThanOrEqual(9 * 60 + 15);
      expect(m).toBeLessThan(15 * 60 + 30);
      expect((m - (9 * 60 + 15)) % 5).toBe(0);
      expect(isWeekendIST(s)).toBe(false);
    }
    expect(istParts(five[five.length - 1]!).minutesOfDay).toBe(12 * 60 + 30);
    // 200 five-minute bars is more than one session (75): the run crosses Tuesday and Monday, never Sunday.
    const days = new Set(five.map((s) => istDateKey(s)));
    expect(days.has('2026-09-16')).toBe(true);
    expect(days.has('2026-09-15')).toBe(true);
    expect(days.has('2026-09-13')).toBe(false);
  });

  it('daily bars are IST midnights on weekdays; weekly bars are Mondays; monthly bars are the 1st', () => {
    for (const s of barStarts(tf('1D'), END, 30)) {
      expect(istParts(s).minutesOfDay).toBe(0);
      expect(isWeekendIST(s)).toBe(false);
    }
    for (const s of barStarts(tf('1W'), END, 10)) expect(istParts(s).weekday).toBe(1);
    for (const s of barStarts(tf('1M'), END, 10)) expect(istParts(s).day).toBe(1);
    expect(istDateKey(barStarts(tf('1D'), END, 1)[0]!)).toBe('2026-09-16');
    expect(istDateKey(barStarts(tf('1W'), END, 1)[0]!)).toBe('2026-09-14');
    expect(istDateKey(barStarts(tf('1M'), END, 1)[0]!)).toBe('2026-09-01');
  });

  it('a pre-market `end` draws yesterday’s session, not an empty one', () => {
    const bars = barStarts(tf('1m'), new Date('2026-09-16T08:00:00+05:30'), 5);
    expect(istDateKey(bars[bars.length - 1]!)).toBe('2026-09-15');
    expect(istParts(bars[bars.length - 1]!).minutesOfDay).toBe(15 * 60 + 29);
  });

  it('the fixture provider serves pinned bars first, synthetic bars from the quote next, nothing without a quote', async () => {
    const p = new FixtureProvider();
    expect(await p.getCandles('RELIANCE', 'NSE', tf('1D'))).toEqual([]);
    p.setQuote('RELIANCE', { symbol: 'RELIANCE', exchange: 'NSE', ltpPaise: paise(125_750), prevClosePaise: null, dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: END, source: 'fixture' });
    const synth = await p.getCandles('RELIANCE', 'NSE', tf('1D'));
    expect(synth.length).toBeGreaterThan(0);
    const pinned: Candle[] = [{ start: END, openPaise: paise(1), highPaise: paise(2), lowPaise: paise(1), closePaise: paise(2), volume: 1 }];
    p.setCandles('RELIANCE', '1D', pinned);
    expect(await p.getCandles('RELIANCE', 'NSE', tf('1D'))).toEqual(pinned);
    expect(await p.getCandles('RELIANCE', 'NSE', tf('5m'))).not.toEqual(pinned); // pinned per timeframe
  });
});

describe('markersFor — your fills on every timeframe', () => {
  const END = new Date('2026-09-16T12:30:00+05:30');
  const trades: ChartTrade[] = [
    { id: 1, executedAt: new Date('2026-09-15T12:30:45+05:30'), side: 'BUY', product: 'CNC', quantity: 50, fillPricePaise: paise(125_815) },
    { id: 2, executedAt: new Date('2026-09-16T09:40:00+05:30'), side: 'SELL', product: 'CNC', quantity: 20, fillPricePaise: paise(126_085) },
    { id: 3, executedAt: new Date('2026-09-16T09:40:30+05:30'), side: 'SELL', product: 'CNC', quantity: 30, fillPricePaise: paise(126_090) },
  ];

  it('lands each fill on the bar containing it, for every timeframe on the menu', () => {
    for (const t of TIMEFRAMES) {
      const bars = syntheticCandles({ symbol: 'RELIANCE', timeframe: t, ltpPaise: paise(125_750), end: END, count: 400 });
      const markers = markersFor(trades, bars);
      expect(markers, t.id).toHaveLength(3);
      for (const m of markers) {
        const bar = bars.find((b) => Math.floor(b.start.getTime() / 1000) === m.time)!;
        expect(bar, `${t.id} marker ${m.tradeId}`).toBeDefined();
        const trade = trades.find((x) => x.id === m.tradeId)!;
        expect(bar.start.getTime()).toBeLessThanOrEqual(trade.executedAt.getTime());
        const next = bars[bars.indexOf(bar) + 1];
        if (next) expect(next.start.getTime()).toBeGreaterThan(trade.executedAt.getTime());
      }
      // Times ascend; the two sells thirty seconds apart share a bar on anything coarser than a minute.
      expect(markers.map((m) => m.time)).toEqual([...markers.map((m) => m.time)].sort((a, b) => a - b));
      if (t.id !== '1m') expect(markers[1]!.time).toBe(markers[2]!.time);
      else expect(markers[1]!.time).toBe(markers[2]!.time); // 09:40:00 and 09:40:30 are the same minute too
    }
  });

  it('labels and prices read as the trade window would show them', () => {
    const bars = syntheticCandles({ symbol: 'RELIANCE', timeframe: tf('1D'), ltpPaise: paise(125_750), end: END });
    const [buy, sell] = markersFor(trades, bars);
    expect(buy).toMatchObject({ side: 'BUY', text: 'B 50 @ ₹1,258.15', price: 1258.15, quantity: 50, product: 'CNC', tradeId: 1 });
    expect(sell).toMatchObject({ side: 'SELL', text: 'S 20 @ ₹1,260.85', price: 1260.85 });
    expect(buy!.executedAt).toBe('2026-09-15T07:00:45.000Z');
  });

  it('a fill before the first bar is off the left edge; one after the last bar sits on the last bar; no bars, no markers', () => {
    const bars = syntheticCandles({ symbol: 'RELIANCE', timeframe: tf('1m'), ltpPaise: paise(125_750), end: END, count: 10 });
    const old: ChartTrade = { ...trades[0]!, id: 9, executedAt: new Date('2026-09-10T10:00:00+05:30') };
    const future: ChartTrade = { ...trades[0]!, id: 10, executedAt: new Date('2026-09-16T12:45:00+05:30') };
    const markers = markersFor([old, future], bars);
    expect(markers.map((m) => m.tradeId)).toEqual([10]);
    expect(markers[0]!.time).toBe(Math.floor(bars[bars.length - 1]!.start.getTime() / 1000));
    expect(markersFor(trades, [])).toEqual([]);
    expect(barIndexFor(bars, new Date(0))).toBe(-1);
    expect(barIndexFor(bars, bars[3]!.start)).toBe(3); // a fill exactly at a bar's start belongs to that bar
  });
});

describe('the payload boundary', () => {
  it('converts bars and the quote to rupee numbers once, at the edge', () => {
    const bars = toChartBars([{ start: new Date(1_789_530_300_000), openPaise: paise(124_330), highPaise: paise(125_270), lowPaise: paise(124_250), closePaise: paise(124_550), volume: 7 }]);
    expect(bars).toEqual([{ time: 1_789_530_300, open: 1243.3, high: 1252.7, low: 1242.5, close: 1245.5, volume: 7 }]);
    expect(toChartQuote(null)).toBeNull();
    expect(toChartQuote({ symbol: 'X', exchange: 'NSE', ltpPaise: paise(100), prevClosePaise: paise(50), dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: null, quoteTime: new Date(0), source: 'fixture' })).toEqual({ ltp: 1, prevClose: 0.5, time: '1970-01-01T00:00:00.000Z', source: 'fixture' });
  });
});
