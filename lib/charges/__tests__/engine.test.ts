import { describe, expect, it } from 'vitest';

import { paise, type Paise } from '@/lib/money';
import { ZERODHA_DEFAULTS } from '../defaults';
import {
  affordability,
  breakEvenPrice,
  calculateCharges,
  chargesAsBpsOfTurnover,
  estimateSlippage,
  roundTrip,
} from '../engine';
import type { TradeLeg } from '../types';

const R = ZERODHA_DEFAULTS;
const leg = (over: Partial<TradeLeg> = {}): TradeLeg => ({
  side: 'BUY',
  product: 'CNC',
  exchange: 'NSE',
  quantity: 100,
  pricePaise: paise(100_000), // ₹1,000 → ₹1,00,000 turnover
  ...over,
});

describe('turnover', () => {
  it('is quantity × price, in paise, no rounding needed', () => {
    expect(calculateCharges(leg(), R).turnoverPaise).toBe(10_000_000);
    expect(calculateCharges(leg({ quantity: 7, pricePaise: paise(125_750) }), R).turnoverPaise).toBe(880_250);
  });
});

describe('brokerage', () => {
  it('is zero on delivery regardless of size', () => {
    expect(calculateCharges(leg({ product: 'CNC', quantity: 10_000 }), R).brokeragePaise).toBe(0);
  });
  it('is min(0.03 %, ₹20) on intraday — the cap, not a flat fee', () => {
    expect(calculateCharges(leg({ product: 'MIS', quantity: 5, pricePaise: paise(100_000) }), R).brokeragePaise).toBe(150); // ₹5,000 → ₹1.50
    expect(calculateCharges(leg({ product: 'MIS' }), R).brokeragePaise).toBe(2000); // ₹1,00,000 → ₹30 capped to ₹20
  });
  it('crosses the cap around ₹66,667 of turnover', () => {
    // 0.03 % × ₹66,600 = ₹19.98 — below the cap, the rate applies.
    expect(calculateCharges(leg({ product: 'MIS', quantity: 1, pricePaise: paise(6_660_000) }), R).brokeragePaise).toBe(1998);
    // 0.03 % × ₹66,700 = ₹20.01 — the cap binds.
    expect(calculateCharges(leg({ product: 'MIS', quantity: 1, pricePaise: paise(6_670_000) }), R).brokeragePaise).toBe(2000);
  });
  it('is charged on both sides', () => {
    expect(calculateCharges(leg({ product: 'MIS', side: 'SELL' }), R).brokeragePaise).toBe(2000);
  });
});

describe('STT', () => {
  it('delivery: 0.1 % on both sides', () => {
    expect(calculateCharges(leg({ side: 'BUY' }), R).sttPaise).toBe(10_000);
    expect(calculateCharges(leg({ side: 'SELL' }), R).sttPaise).toBe(10_000);
  });
  it('intraday: 0.025 % on the sell side only', () => {
    expect(calculateCharges(leg({ product: 'MIS', side: 'BUY' }), R).sttPaise).toBe(0);
    expect(calculateCharges(leg({ product: 'MIS', side: 'SELL' }), R).sttPaise).toBe(2500);
  });
  it('is rounded to the nearest rupee, as on the contract note', () => {
    // ₹1,01,000 × 0.025 % = ₹25.25 → ₹25
    expect(calculateCharges(leg({ product: 'MIS', side: 'SELL', pricePaise: paise(101_000) }), R).sttPaise).toBe(2500);
    // ₹1,01,500 × 0.1 % = ₹101.50 → ₹102 (tie goes up)
    expect(calculateCharges(leg({ pricePaise: paise(101_500) }), R).sttPaise).toBe(10_200);
    // ₹450 × 0.1 % = ₹0.45 → ₹0: a tiny delivery trade pays no STT at all
    expect(calculateCharges(leg({ quantity: 1, pricePaise: paise(45_000) }), R).sttPaise).toBe(0);
  });
});

describe('exchange transaction charge', () => {
  it('uses the NSE or BSE rate by exchange, both sides', () => {
    expect(calculateCharges(leg({ exchange: 'NSE' }), R).exchangeTxnPaise).toBe(307); // 2.97 + IPFT 0.10
    expect(calculateCharges(leg({ exchange: 'BSE' }), R).exchangeTxnPaise).toBe(375); // no IPFT
    expect(calculateCharges(leg({ exchange: 'NSE', side: 'SELL' }), R).exchangeTxnPaise).toBe(307);
  });
  it('rounds each component to the nearest paisa, then sums', () => {
    // ₹1,01,000: 0.00297 % = 2.9997 → ₹3.00; IPFT 0.101 → ₹0.10; line ₹3.10
    expect(calculateCharges(leg({ pricePaise: paise(101_000) }), R).exchangeTxnPaise).toBe(310);
    // ₹5,000: 0.1485 → ₹0.15; IPFT 0.005 → ₹0.01 (a single 0.307 bps line would give ₹0.15)
    expect(calculateCharges(leg({ quantity: 5, pricePaise: paise(100_000) }), R).exchangeTxnPaise).toBe(16);
  });
  it('IPFT is a profile rate: zero it and the NSE line drops to the bare charge', () => {
    expect(calculateCharges(leg({ exchange: 'NSE' }), { ...R, ipftNseBps: 0 }).exchangeTxnPaise).toBe(297);
    expect(calculateCharges(leg({ exchange: 'BSE' }), { ...R, ipftNseBps: 0 }).exchangeTxnPaise).toBe(375);
  });
});

describe('SEBI fee', () => {
  it('is ₹10 per crore, both sides', () => {
    expect(calculateCharges(leg(), R).sebiFeePaise).toBe(10);
    expect(calculateCharges(leg({ quantity: 10_000 }), R).sebiFeePaise).toBe(1000); // ₹1 crore → ₹10
  });
});

describe('stamp duty', () => {
  it('is buy-side only', () => {
    expect(calculateCharges(leg({ side: 'SELL' }), R).stampDutyPaise).toBe(0);
    expect(calculateCharges(leg({ side: 'SELL', product: 'MIS' }), R).stampDutyPaise).toBe(0);
  });
  it('is 0.015 % delivery, 0.003 % intraday', () => {
    expect(calculateCharges(leg({ product: 'CNC' }), R).stampDutyPaise).toBe(1500);
    expect(calculateCharges(leg({ product: 'MIS' }), R).stampDutyPaise).toBe(300);
  });
  it('is rounded to the nearest rupee', () => {
    // ₹5,000 intraday: 0.003 % = ₹0.15 → ₹0
    expect(calculateCharges(leg({ product: 'MIS', quantity: 5, pricePaise: paise(100_000) }), R).stampDutyPaise).toBe(0);
    // ₹62,875 delivery (50 × ₹1,257.50): 0.015 % = ₹9.43 → ₹9
    expect(calculateCharges(leg({ product: 'CNC', quantity: 50, pricePaise: paise(125_750) }), R).stampDutyPaise).toBe(900);
    // ₹1,03,400 delivery: ₹15.51 → ₹16
    expect(calculateCharges(leg({ product: 'CNC', pricePaise: paise(103_400) }), R).stampDutyPaise).toBe(1600);
  });
});

describe('GST', () => {
  it('is 18 % of brokerage + exchange + SEBI — not STT, not stamp duty', () => {
    // Delivery buy: brokerage 0, exchange 3.07, SEBI 0.10 → base ₹3.17 → ₹0.57
    // STT (₹100) and stamp (₹15) are NOT in the base; if they were, GST would be ~₹21.
    expect(calculateCharges(leg(), R).gstPaise).toBe(57);
  });
  it('is computed on the rounded lines, so the displayed breakdown adds up', () => {
    const b = calculateCharges(leg({ product: 'MIS', side: 'SELL', pricePaise: paise(101_000) }), R);
    const base = b.brokeragePaise + b.exchangeTxnPaise + b.sebiFeePaise;
    expect(b.gstPaise).toBe(Math.round((base * 18) / 100));
  });
});

describe('DP charge', () => {
  it('applies on delivery sells only', () => {
    expect(calculateCharges(leg({ side: 'SELL', product: 'CNC' }), R).dpChargePaise).toBe(1534);
    expect(calculateCharges(leg({ side: 'BUY', product: 'CNC' }), R).dpChargePaise).toBe(0);
    expect(calculateCharges(leg({ side: 'SELL', product: 'MIS' }), R).dpChargePaise).toBe(0);
  });
  it('is ₹13 + 18 % GST = ₹15.34, or ₹13 flat when dpGstApplies is off', () => {
    expect(calculateCharges(leg({ side: 'SELL' }), R).dpChargePaise).toBe(1534);
    expect(calculateCharges(leg({ side: 'SELL' }), { ...R, dpGstApplies: false }).dpChargePaise).toBe(1300);
  });
  it('is not double-taxed: DP GST is inside the DP line, not the GST line', () => {
    const sell = calculateCharges(leg({ side: 'SELL' }), R);
    const buy = calculateCharges(leg({ side: 'BUY' }), R);
    expect(sell.gstPaise).toBe(buy.gstPaise); // same brokerage/exchange/SEBI base
  });
  it('respects the per-scrip-per-day flag and the user toggle', () => {
    expect(calculateCharges(leg({ side: 'SELL', dpAlreadyChargedToday: true }), R).dpChargePaise).toBe(0);
    expect(calculateCharges(leg({ side: 'SELL' }), { ...R, dpEnabled: false }).dpChargePaise).toBe(0);
  });
  it('is independent of quantity — one charge per scrip per day', () => {
    expect(calculateCharges(leg({ side: 'SELL', quantity: 1 }), R).dpChargePaise).toBe(1534);
    expect(calculateCharges(leg({ side: 'SELL', quantity: 10_000 }), R).dpChargePaise).toBe(1534);
  });
});

describe('the trade-window mockup (Charter §13): 50 × ₹1,257.50 CNC buy', () => {
  it('matches Zerodha line by line', () => {
    const b = calculateCharges(leg({ product: 'CNC', quantity: 50, pricePaise: paise(125_750) }), R);
    expect(b.turnoverPaise).toBe(6_287_500);
    expect(b.brokeragePaise).toBe(0);
    expect(b.sttPaise).toBe(6300); // 62.875 → 62.88 → ₹63
    expect(b.exchangeTxnPaise).toBe(193); // 1.8674 → 1.87 + IPFT 0.0629 → 0.06
    expect(b.sebiFeePaise).toBe(6); // 0.0629 → 0.06
    expect(b.stampDutyPaise).toBe(900); // 9.43 → ₹9
    expect(b.gstPaise).toBe(36); // 18 % × (1.93 + 0.06) = 0.3582 → 0.36
    expect(b.totalPaise).toBe(7435); // ₹74.35 — the calculator's figure
  });
});

describe('the settings page reference round trip', () => {
  it('is the charter’s ₹82.72 with the defaults', async () => {
    const { REFERENCE_ENTRY, REFERENCE_EXIT, REFERENCE_TOTAL_PAISE } = await import('../reference-round-trip');
    const rt = roundTrip(REFERENCE_ENTRY, REFERENCE_EXIT, R);
    expect(rt.totalChargesPaise).toBe(REFERENCE_TOTAL_PAISE);
    expect(rt.netPnlPaise).toBe(91_728);
  });
});

describe('profile version', () => {
  it('is stamped on every breakdown so a trade records which rates it used', () => {
    expect(calculateCharges(leg(), { ...R, profileVersion: 7 }).profileVersion).toBe(7);
  });
});

describe('validation', () => {
  it('rejects non-positive or fractional quantity and non-positive price', () => {
    expect(() => calculateCharges(leg({ quantity: 0 }), R)).toThrow(RangeError);
    expect(() => calculateCharges(leg({ quantity: -1 }), R)).toThrow(RangeError);
    expect(() => calculateCharges(leg({ quantity: 2.5 }), R)).toThrow(RangeError);
    expect(() => calculateCharges(leg({ pricePaise: paise(0) }), R)).toThrow(RangeError);
    expect(() => calculateCharges(leg({ pricePaise: paise(-5) }), R)).toThrow(RangeError);
  });
});

describe('affordability (Appendix A #12)', () => {
  it('a buy needs turnover plus charges, not just turnover', () => {
    const b = calculateCharges(leg({ product: 'CNC' }), R); // ₹1,00,000 + ₹118.74
    expect(b.totalPaise).toBe(11_874);

    // Exactly enough for the shares but not the charges — §D.9's "easy bug".
    const exact = affordability(paise(10_000_000), b, 'BUY');
    expect(exact.ok).toBe(false);
    expect(exact.shortfallPaise).toBe(11_874);
    expect(exact.requiredPaise).toBe(10_011_874);

    const broke = affordability(paise(50_000), b, 'BUY'); // ₹500
    expect(broke.ok).toBe(false);
    expect(broke.shortfallPaise).toBe(9_961_874);

    const funded = affordability(paise(50_000_000), b, 'BUY'); // ₹5,00,000
    expect(funded.ok).toBe(true);
    expect(funded.shortfallPaise).toBe(0);
  });

  it('a sell needs no cash — the shares are what leave', () => {
    const b = calculateCharges(leg({ side: 'SELL' }), R);
    expect(affordability(paise(0), b, 'SELL').ok).toBe(true);
  });
});

describe('round trip', () => {
  it('nets gross P&L against both legs of charges', () => {
    const rt = roundTrip(
      leg({ product: 'CNC', side: 'BUY', pricePaise: paise(100_000) }),
      leg({ product: 'CNC', side: 'SELL', pricePaise: paise(102_000) }),
      R,
    );
    expect(rt.grossPnlPaise).toBe(200_000); // ₹2,000
    expect(rt.totalChargesPaise).toBe(rt.entry.totalPaise + rt.exit.totalPaise);
    expect(rt.netPnlPaise).toBe(rt.grossPnlPaise - rt.totalChargesPaise);
  });

  it('a gross-positive trade can be net-negative once charges are counted', () => {
    // Buy 100 @ ₹1,000, sell @ ₹1,001 delivery: gross +₹100, charges ~₹237.
    const rt = roundTrip(
      leg({ side: 'BUY', pricePaise: paise(100_000) }),
      leg({ side: 'SELL', pricePaise: paise(100_100) }),
      R,
    );
    expect(rt.grossPnlPaise).toBe(10_000);
    expect(rt.netPnlPaise).toBeLessThan(0);
  });

  it('rejects mismatched legs', () => {
    expect(() => roundTrip(leg({ side: 'BUY' }), leg({ side: 'BUY' }), R)).toThrow();
    expect(() => roundTrip(leg({ side: 'BUY', quantity: 10 }), leg({ side: 'SELL', quantity: 5 }), R)).toThrow();
  });
});

describe('break-even price', () => {
  it('is the exit price at which net P&L is zero, rounded up to the tick', () => {
    const entry = leg({ side: 'BUY', product: 'CNC', pricePaise: paise(125_750) }); // 100 × ₹1,257.50
    const be = breakEvenPrice(entry, R);

    // At the break-even price the round trip must not lose money…
    const at = roundTrip(entry, { ...entry, side: 'SELL', pricePaise: be }, R);
    expect(at.netPnlPaise).toBeGreaterThanOrEqual(0);

    // …and one tick lower it must.
    const below = roundTrip(entry, { ...entry, side: 'SELL', pricePaise: paise(be - 5) }, R);
    expect(below.netPnlPaise).toBeLessThan(0);

    expect(be % 5).toBe(0); // on the tick
    expect(be).toBeGreaterThan(125_750);
  });

  it('is only a few rupees above entry for delivery, and includes the DP charge', () => {
    const entry = leg({ side: 'BUY', product: 'CNC', pricePaise: paise(125_750) });
    const be = breakEvenPrice(entry, R);
    // Charges both ways ≈ ₹2.4 + ₹0.12 per share on ₹1,257.50 → be ≈ ₹1,261
    expect(be - 125_750).toBeGreaterThan(200);
    expect(be - 125_750).toBeLessThan(500);

    const withoutDp = breakEvenPrice(entry, { ...R, dpEnabled: false });
    expect(withoutDp).toBeLessThanOrEqual(be);
  });

  it('for a short (sell first) is below entry', () => {
    const entry = leg({ side: 'SELL', product: 'MIS', pricePaise: paise(125_750) });
    const be = breakEvenPrice(entry, R);
    expect(be).toBeLessThan(125_750);
    const at = roundTrip(entry, { ...entry, side: 'BUY', pricePaise: be }, R);
    expect(at.netPnlPaise).toBeGreaterThanOrEqual(0);
  });

  it('lands on a 1-paisa tick for a sub-₹250 scrip when told to (decision 1)', () => {
    const entry = leg({ side: 'BUY', product: 'CNC', pricePaise: paise(18_000) }); // 100 × ₹180
    const be = breakEvenPrice(entry, R, paise(1));
    const at = roundTrip(entry, { ...entry, side: 'SELL', pricePaise: be }, R);
    expect(at.netPnlPaise).toBeGreaterThanOrEqual(0);
    const below = roundTrip(entry, { ...entry, side: 'SELL', pricePaise: paise(be - 1) }, R);
    expect(below.netPnlPaise).toBeLessThan(0);
    // With the coarse tick the answer is the same or up to 4 paise higher, never lower.
    expect(breakEvenPrice(entry, R)).toBeGreaterThanOrEqual(be);
    expect(breakEvenPrice(entry, R) - be).toBeLessThan(5);
  });

  it('rejects a non-positive tick', () => {
    expect(() => breakEvenPrice(leg({ side: 'BUY' }), R, paise(0))).toThrow(RangeError);
  });
});

describe('helpers', () => {
  it('estimates slippage from the profile rate', () => {
    // 5 bps of ₹62,875 = ₹31.44 (the trade-window mockup in Charter §13)
    expect(estimateSlippage(paise(6_287_500), R)).toBe(3144);
  });
  it('reports charges as bps of turnover', () => {
    const b = calculateCharges(leg({ product: 'CNC' }), R);
    // ₹118.74 on ₹1,00,000 = 11.874 bps
    expect(chargesAsBpsOfTurnover(b)).toBeCloseTo(11.874, 3);
  });
});

// Type-level: a Paise brand must be present on every money field.
const _typeCheck: Paise = calculateCharges(leg(), R).totalPaise;
void _typeCheck;
