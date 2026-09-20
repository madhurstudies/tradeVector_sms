/**
 * Candle reconstruction (Charter §5.3 option C, §11; decision 21): the
 * resting things — a position's stop and target, a limit order, the 15:20
 * square-off — are decided by walking bars, not by whoever happened to be
 * looking at the screen. A stop that would have gone at 10:32 goes at the
 * 10:32 bar's price whether the evaluation ran at 10:33 or 15:40.
 *
 * Conventions, all conservative (docs/DECISIONS.md):
 *  - A long's stop triggers when a bar's LOW touches it; it fills like a
 *    market order at min(stop, bar open) — a gap through the stop fills at
 *    the open, not at the stop — then slippage and the tick, against.
 *  - A long's target triggers when a bar's HIGH touches it; it is a limit,
 *    so it fills at max(target, bar open) with no slippage.
 *  - Both in one bar: the stop wins unless the bar OPENED at or above the
 *    target (the target was already there before the low could be).
 *  - The entry bar is skipped: a bar that straddles the fill cannot say
 *    which side came first.
 *  - A buy limit fills when a bar's LOW reaches it, at min(limit, open); a
 *    sell limit when the HIGH reaches it, at max(limit, open). No slippage.
 *
 * Pure. Bars in, a decision out.
 */

import type { Candle } from '@/lib/market/provider';
import { max, min, type Paise } from '@/lib/money';

export interface StopPlan {
  /** Only long positions exist in v0.1; the field keeps the maths honest when shorts arrive. */
  side: 'LONG';
  stopPaise: Paise | null;
  targetPaise: Paise | null;
}

export type StopTrigger =
  | { kind: 'SL_HIT'; bar: Candle; referencePaise: Paise }
  | { kind: 'TP_HIT'; bar: Candle; referencePaise: Paise };

/** Bars strictly after `after`, oldest first — the ones a resting thing has not seen. */
export function barsAfter(bars: readonly Candle[], after: Date): Candle[] {
  const t = after.getTime();
  return bars.filter((b) => b.start.getTime() > t);
}

/** The first bar, if any, at which the plan triggers. */
export function evaluateStop(plan: StopPlan, bars: readonly Candle[]): StopTrigger | null {
  if (plan.stopPaise === null && plan.targetPaise === null) return null;
  for (const bar of bars) {
    const stopHit = plan.stopPaise !== null && bar.lowPaise <= plan.stopPaise;
    const targetHit = plan.targetPaise !== null && bar.highPaise >= plan.targetPaise;
    if (stopHit && targetHit) {
      if (plan.targetPaise !== null && bar.openPaise >= plan.targetPaise) {
        return { kind: 'TP_HIT', bar, referencePaise: max(plan.targetPaise, bar.openPaise) };
      }
      return { kind: 'SL_HIT', bar, referencePaise: min(plan.stopPaise!, bar.openPaise) };
    }
    if (stopHit) return { kind: 'SL_HIT', bar, referencePaise: min(plan.stopPaise!, bar.openPaise) };
    if (targetHit) return { kind: 'TP_HIT', bar, referencePaise: max(plan.targetPaise!, bar.openPaise) };
  }
  return null;
}

export interface LimitTrigger {
  bar: Candle;
  /** The exact fill — a limit order never pays slippage. */
  fillPaise: Paise;
}

export function evaluateLimit(side: 'BUY' | 'SELL', limitPaise: Paise, bars: readonly Candle[]): LimitTrigger | null {
  for (const bar of bars) {
    if (side === 'BUY' && bar.lowPaise <= limitPaise) return { bar, fillPaise: min(limitPaise, bar.openPaise) };
    if (side === 'SELL' && bar.highPaise >= limitPaise) return { bar, fillPaise: max(limitPaise, bar.openPaise) };
  }
  return null;
}

/** True when a limit would fill against the current price at once — the marketable case. */
export function isMarketable(side: 'BUY' | 'SELL', limitPaise: Paise, ltpPaise: Paise): boolean {
  return side === 'BUY' ? limitPaise >= ltpPaise : limitPaise <= ltpPaise;
}

export const SQUAREOFF_MINUTE_OF_DAY = 15 * 60 + 20;

/**
 * The price the broker's 15:20 square-off would have used on `tradingDay`
 * (an IST 'YYYY-MM-DD'): the open of the bar starting at 15:20, else the
 * close of the last bar before it, else null when that day has no bars.
 */
export function squareOffReference(bars: readonly Candle[], tradingDay: string, istDateKey: (d: Date) => string, minutesOfDay: (d: Date) => number): { bar: Candle; referencePaise: Paise } | null {
  const day = bars.filter((b) => istDateKey(b.start) === tradingDay);
  if (day.length === 0) return null;
  const at = day.find((b) => minutesOfDay(b.start) === SQUAREOFF_MINUTE_OF_DAY);
  if (at) return { bar: at, referencePaise: at.openPaise };
  const before = day.filter((b) => minutesOfDay(b.start) < SQUAREOFF_MINUTE_OF_DAY);
  const last = before[before.length - 1] ?? day[day.length - 1]!;
  return { bar: last, referencePaise: last.closePaise };
}
