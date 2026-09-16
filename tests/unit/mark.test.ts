import { describe, expect, it } from 'vitest';

import { ZERODHA_DEFAULTS } from '@/lib/charges/defaults';
import type { Quote } from '@/lib/market/provider';
import { paise } from '@/lib/money';
import { markPosition } from '@/lib/trading/mark';

const R = ZERODHA_DEFAULTS;
const quote = (ltp: number, prevClose: number | null = ltp): Quote => ({
  symbol: 'RELIANCE',
  exchange: 'NSE',
  ltpPaise: paise(ltp),
  prevClosePaise: prevClose === null ? null : paise(prevClose),
  dayOpenPaise: null,
  dayHighPaise: null,
  dayLowPaise: null,
  volume: null,
  quoteTime: new Date('2026-09-16T12:15:00+05:30'),
  source: 'test',
});

// The §13 mockup position: 50 RELIANCE bought at ₹1,258.15 for ₹74.35 in charges.
const held = { quantity: 50, avgEntryPaise: paise(125_815), totalChargesPaise: paise(7435), product: 'CNC' as const, exchange: 'NSE' as const, plannedSlPaise: paise(123_000), plannedTargetPaise: paise(131_000) };

describe('markPosition', () => {
  it('shows the broker’s P&L and the honest one side by side', () => {
    const m = markPosition(held, quote(130_000, 125_750), R);
    expect(m.investedPaise).toBe(6_290_750);
    expect(m.currentValuePaise).toBe(6_500_000);
    expect(m.unrealisedGrossPaise).toBe(209_250); // +₹2,092.50, what Kite would show
    expect(m.unrealisedPct).toBeCloseTo(3.326, 2);
    expect(m.dayChangePaise).toBe(212_500); // (1,300 − 1,257.50) × 50

    // Sell 50 at ₹1,300 → fills ₹1,299.35, proceeds ₹64,967.50 minus exit charges (STT ₹65, DP ₹15.34, …)
    expect(m.exit.fill.fillPaise).toBe(129_935);
    expect(m.netIfClosedNowPaise).toBe(m.exit.netPaise - 6_290_750 - 7435);
    expect(m.netIfClosedNowPaise).toBeLessThan(m.unrealisedGrossPaise);
    expect(m.totalChargesIfClosedPaise).toBe(m.unrealisedGrossPaise - m.netIfClosedNowPaise);
    expect(m.totalChargesIfClosedPaise).toBeGreaterThan(7435 + m.exit.charges.totalPaise); // plus the slip
  });

  it('a "profit" smaller than the charges is a loss once closed', () => {
    // LTP one tick above the average: +₹2.50 gross on 50 shares; charges both ways are ~₹150
    const m = markPosition(held, quote(125_820), R);
    expect(m.unrealisedGrossPaise).toBe(250);
    expect(m.netIfClosedNowPaise).toBeLessThan(0);
  });

  it('reports the plan: distance to stop and target, and breaches', () => {
    const ok = markPosition(held, quote(125_750), R);
    expect(ok.plan.slDistancePct).toBeCloseTo(-2.187, 2);
    expect(ok.plan.targetDistancePct).toBeCloseTo(4.175, 2);
    expect(ok.plan.slBreached).toBe(false);
    expect(ok.plan.targetReached).toBe(false);

    expect(markPosition(held, quote(122_900), R).plan.slBreached).toBe(true);
    expect(markPosition(held, quote(131_000), R).plan.targetReached).toBe(true);
    const noPlan = markPosition({ ...held, plannedSlPaise: null, plannedTargetPaise: null }, quote(125_750), R).plan;
    expect(noPlan).toEqual({ slDistancePct: null, targetDistancePct: null, slBreached: false, targetReached: false });
  });

  it('carries the DP-already-paid flag into the exit estimate', () => {
    const first = markPosition(held, quote(125_750), R);
    const again = markPosition(held, quote(125_750), R, true);
    expect(first.exit.charges.dpChargePaise).toBe(1534);
    expect(again.exit.charges.dpChargePaise).toBe(0);
    expect(again.netIfClosedNowPaise - first.netIfClosedNowPaise).toBe(1534);
  });

  it('has no day change without a previous close', () => {
    expect(markPosition(held, quote(125_750, null), R).dayChangePaise).toBeNull();
  });
});
