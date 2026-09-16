/**
 * Deterministic bars for the fixture and dev providers, so the chart has
 * something to draw offline and every test sees the same picture. A seeded
 * random walk ending exactly at the quote's LTP, with bars that respect the
 * session (intraday timeframes only draw 09:15–15:30 on weekdays) and the
 * IST calendar (daily bars at IST midnight, weekly on Mondays, monthly on
 * the 1st). Not market data; never shown as such — the provider is 'fixture'.
 */

import { abs, add, bpsOf, max, neg, ratioBps, roundToUnit, sub, type Paise as P } from '@/lib/money';
import { istDayStart, istDateKey, istParts, isWeekendIST } from '@/lib/time/ist';
import { tickPaiseFor } from './tick';
import type { Candle } from './provider';
import type { Timeframe } from './timeframes';

/** mulberry32 — small, seedable, good enough for a picture. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(symbol: string, timeframe: string): number {
  let h = 2166136261;
  for (const ch of `${symbol.toUpperCase()}|${timeframe}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

const SESSION_START_MIN = 9 * 60 + 15;
const SESSION_END_MIN = 15 * 60 + 30;
const DAY_MS = 86_400_000;

/** The bar-start instants the timeframe would have produced up to `end`, oldest first. */
export function barStarts(timeframe: Timeframe, end: Date, count: number): Date[] {
  const out: Date[] = [];
  if (timeframe.intraday) {
    // Walk back through sessions, `stepSec` at a time, skipping weekends.
    let day = istDayStart(istDateKey(end));
    const stepMin = timeframe.stepSec / 60;
    const m0 = istParts(end).minutesOfDay;
    // The cursor sits one bar past the bar containing `end`; the loop steps back from it.
    let cursorMin: number;
    if (m0 < SESSION_START_MIN) {
      // Before today's session: draw up to the previous session's close.
      day = new Date(day.getTime() - DAY_MS);
      cursorMin = SESSION_END_MIN;
    } else if (m0 >= SESSION_END_MIN) {
      cursorMin = SESSION_END_MIN;
    } else {
      cursorMin = SESSION_START_MIN + Math.floor((m0 - SESSION_START_MIN) / stepMin) * stepMin + stepMin;
    }
    while (out.length < count) {
      if (isWeekendIST(day)) {
        day = new Date(day.getTime() - DAY_MS);
        cursorMin = SESSION_END_MIN;
        continue;
      }
      let m = cursorMin - stepMin;
      // Align to the session grid: bars start at 09:15 + k·step.
      m = SESSION_START_MIN + Math.floor((m - SESSION_START_MIN) / stepMin) * stepMin;
      if (m < SESSION_START_MIN) {
        day = new Date(day.getTime() - DAY_MS);
        cursorMin = SESSION_END_MIN;
        continue;
      }
      out.push(new Date(day.getTime() + m * 60_000));
      cursorMin = m;
    }
    return out.reverse();
  }

  let day = istDayStart(istDateKey(end));
  while (out.length < count) {
    if (timeframe.id === '1D') {
      if (!isWeekendIST(day)) out.push(day);
      day = new Date(day.getTime() - DAY_MS);
    } else if (timeframe.id === '1W') {
      // Mondays.
      while (istParts(day).weekday !== 1) day = new Date(day.getTime() - DAY_MS);
      out.push(day);
      day = new Date(day.getTime() - 7 * DAY_MS);
    } else {
      // The 1st of each month.
      const p = istParts(day);
      const first = istDayStart(`${p.year}-${String(p.month).padStart(2, '0')}-01`);
      out.push(first);
      day = new Date(first.getTime() - DAY_MS);
    }
  }
  return out.reverse();
}

export interface SyntheticOptions {
  symbol: string;
  timeframe: Timeframe;
  /** The walk ends here — the last bar closes at this price. */
  ltpPaise: P;
  /** Last bar's start is the latest bar start at or before this instant. */
  end: Date;
  count?: number;
}

export function syntheticCandles(opts: SyntheticOptions): Candle[] {
  const count = opts.count ?? (opts.timeframe.intraday ? 150 : 120);
  const starts = barStarts(opts.timeframe, opts.end, count);
  const random = rng(seedOf(opts.symbol, opts.timeframe.id));
  const tick = tickPaiseFor(opts.ltpPaise);
  // Volatility per bar scales with the bar width: ~0.15% for a minute, ~2.5% for a month.
  const volBps = Math.min(250, Math.max(15, Math.round(15 * Math.sqrt(opts.timeframe.stepSec / 60))));

  // Build the walk backwards from the LTP so the last close is exact.
  const closes: P[] = new Array<P>(count);
  closes[count - 1] = opts.ltpPaise;
  for (let i = count - 2; i >= 0; i--) {
    const next = closes[i + 1]!;
    const magnitude = bpsOf(next, Math.round(random() * volBps));
    const move = random() < 0.5 ? magnitude : neg(magnitude);
    closes[i] = max(tick, roundToUnit(sub(next, move), tick));
  }

  const out: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const close = closes[i]!;
    const open = i === 0 ? close : closes[i - 1]!;
    const wick = (p: P) => max(tick, roundToUnit(bpsOf(p, Math.round((random() * volBps) / 2)), tick));
    const hi = add(max(open, close), wick(close));
    const lo = max(tick, sub(min(open, close), wick(close)));
    const rangeBps = ratioBps(abs(sub(hi, lo)), close);
    const volume = 5_000 + Math.round(random() * 20_000 + rangeBps * 400);
    out.push({ start: starts[i]!, openPaise: open, highPaise: hi, lowPaise: lo, closePaise: close, volume });
  }
  return out;
}

function min(a: P, b: P): P {
  return a < b ? a : b;
}


