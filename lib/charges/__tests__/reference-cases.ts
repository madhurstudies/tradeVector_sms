/**
 * Reference cases for the charge engine — Charter Appendix A, verified
 * against Zerodha's brokerage calculator (sprint Week 1, Wednesday).
 *
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │ HOW THESE WERE VERIFIED                                              │
 * │                                                                      │
 * │ zerodha.com/brokerage-calculator is a static page whose arithmetic   │
 * │ lives in zerodha.com/static/js/brokerage.js (`cal_intra()` and       │
 * │ `cal_delivery()`). Read on 15 Sep 2026. Every expected value below   │
 * │ is what that code returns for the case, transcribed to paise. The    │
 * │ rules it implements, which the engine now follows exactly:           │
 * │                                                                      │
 * │   brokerage  = min(turnover × 0.0003, 20) per leg, 2 dp   (MIS)      │
 * │   STT        = Math.round(2 dp(turnover × rate))   ← to the RUPEE    │
 * │   exch txn   = 2 dp(turnover × 0.0000297) + 2 dp(turnover × 0.000001)│
 * │                the second term is NSE's IPFT; BSE: 0.0000375, no IPFT│
 * │   SEBI       = 2 dp(turnover × 0.000001)                             │
 * │   stamp      = Math.round(2 dp(buy turnover × rate)) ← to the RUPEE  │
 * │   GST        = 2 dp(0.18 × (brokerage + exch txn + SEBI))            │
 * │   total      = sum of the lines                                      │
 * │   DP         = commented out in their code (`// var dp = 15.34`);    │
 * │                the charter and the contract note charge it, we do.   │
 * │                                                                      │
 * │ The charter's ≈ ₹82.72 (case 2) is reproduced EXACTLY. Its ≈ ₹30.25  │
 * │ (case 1) is not: that figure predates NSE's IPFT levy; the live      │
 * │ calculator says ₹30.34 and so do we.                                 │
 * │                                                                      │
 * │ Re-verify by opening /dev → "Charge engine vs Zerodha calculator" and│
 * │ typing each preset into zerodha.com/brokerage-calculator.            │
 * └──────────────────────────────────────────────────────────────────────┘
 *
 * All money in paise. ₹1,00,000 = 10_000_000.
 */

import type { ChargeBreakdown, TradeLeg } from '../types';

/** Hand-authored expectations are plain integers; the brand is what the engine proves. */
export type ExpectedLines = Record<keyof Omit<ChargeBreakdown, 'turnoverPaise' | 'profileVersion'>, number>;

export interface ReferenceCase {
  n: number;
  title: string;
  leg: TradeLeg;
  expected: ExpectedLines;
  /** What zerodha.com/brokerage-calculator shows for this case (no DP line there). */
  zerodhaCalculator: { totalPaise: number; note?: string };
}

const lakh = (side: TradeLeg['side'], product: TradeLeg['product'], exchange: TradeLeg['exchange'] = 'NSE'): TradeLeg =>
  ({ side, product, exchange, quantity: 100, pricePaise: 100_000 }) as TradeLeg; // 100 × ₹1,000 = ₹1,00,000

export const REFERENCE_CASES: readonly ReferenceCase[] = [
  {
    n: 1,
    title: 'Intraday buy ₹1,00,000, NSE',
    leg: lakh('BUY', 'MIS'),
    expected: {
      brokeragePaise: 2000, // min(₹30.00, ₹20) = ₹20.00 — the cap binds
      sttPaise: 0, // intraday buy: no STT
      exchangeTxnPaise: 307, // 0.00297 % = ₹2.97, + IPFT 0.0001 % = ₹0.10
      sebiFeePaise: 10, // ₹10/crore = ₹0.10
      stampDutyPaise: 300, // 0.003 % = ₹3.00 (a whole rupee already)
      gstPaise: 417, // 18 % × (20.00 + 3.07 + 0.10) = 4.1706 → ₹4.17
      dpChargePaise: 0,
      totalPaise: 3034, // ₹30.34
    },
    zerodhaCalculator: {
      totalPaise: 3034,
      note: 'Charter §4.2 says ≈ ₹30.25 from a breakdown that predates IPFT (exch ₹2.97, GST ₹4.16). The live calculator shows exch ₹3.07, GST ₹4.17, total ₹30.34.',
    },
  },
  {
    n: 3,
    title: 'Delivery buy ₹1,00,000',
    leg: lakh('BUY', 'CNC'),
    expected: {
      brokeragePaise: 0, // delivery is free
      sttPaise: 10_000, // 0.1 % = ₹100.00
      exchangeTxnPaise: 307,
      sebiFeePaise: 10,
      stampDutyPaise: 1500, // 0.015 % = ₹15.00
      gstPaise: 57, // 18 % × (0 + 3.07 + 0.10) = 0.5706 → ₹0.57
      dpChargePaise: 0,
      totalPaise: 11_874, // ₹118.74
    },
    zerodhaCalculator: { totalPaise: 11_874 },
  },
  {
    n: 4,
    title: 'Delivery sell ₹1,00,000, DP on',
    leg: lakh('SELL', 'CNC'),
    expected: {
      brokeragePaise: 0,
      sttPaise: 10_000,
      exchangeTxnPaise: 307,
      sebiFeePaise: 10,
      stampDutyPaise: 0, // sell side: no stamp duty
      gstPaise: 57,
      dpChargePaise: 1534, // ₹13 + 18 % GST = ₹15.34
      totalPaise: 11_908, // ₹119.08
    },
    zerodhaCalculator: { totalPaise: 10_374, note: 'The calculator omits DP; ₹103.74 + ₹15.34 = ₹119.08.' },
  },
  {
    n: 5,
    title: 'Delivery sell ₹1,00,000, DP off',
    leg: lakh('SELL', 'CNC'),
    // Run with dpEnabled: false — see the test. Everything else identical to #4.
    expected: {
      brokeragePaise: 0,
      sttPaise: 10_000,
      exchangeTxnPaise: 307,
      sebiFeePaise: 10,
      stampDutyPaise: 0,
      gstPaise: 57,
      dpChargePaise: 0,
      totalPaise: 10_374, // #4 minus ₹15.34 — exactly the calculator's figure
    },
    zerodhaCalculator: { totalPaise: 10_374 },
  },
  {
    n: 8,
    title: 'Intraday buy ₹5,000 — brokerage cap does not bind',
    leg: { side: 'BUY', product: 'MIS', exchange: 'NSE', quantity: 10, pricePaise: 50_000 } as TradeLeg,
    expected: {
      brokeragePaise: 150, // 0.03 % of ₹5,000 = ₹1.50 — NOT ₹20
      sttPaise: 0,
      exchangeTxnPaise: 16, // 0.1485 → ₹0.15, + IPFT 0.005 → ₹0.01
      sebiFeePaise: 1, // 0.005 → rounds to ₹0.01
      stampDutyPaise: 0, // 0.003 % = ₹0.15 → to the rupee → ₹0
      gstPaise: 30, // 18 % × (1.50 + 0.16 + 0.01) = 0.3006 → ₹0.30
      dpChargePaise: 0,
      totalPaise: 197, // ₹1.97
    },
    zerodhaCalculator: { totalPaise: 197, note: 'Rupee rounding of stamp duty is what makes this ₹1.97, not ₹2.12.' },
  },
  {
    n: 9,
    title: 'Intraday buy ₹10,00,000 — brokerage cap binds',
    leg: { side: 'BUY', product: 'MIS', exchange: 'NSE', quantity: 1000, pricePaise: 100_000 } as TradeLeg,
    expected: {
      brokeragePaise: 2000, // min(₹300, ₹20) = ₹20
      sttPaise: 0,
      exchangeTxnPaise: 3070, // ₹29.70 + IPFT ₹1.00
      sebiFeePaise: 100, // ₹1.00
      stampDutyPaise: 3000, // ₹30.00
      gstPaise: 931, // 18 % × (20.00 + 30.70 + 1.00) = 9.306 → ₹9.31
      dpChargePaise: 0,
      totalPaise: 9101, // ₹91.01
    },
    zerodhaCalculator: { totalPaise: 9101 },
  },
  {
    n: 10,
    title: 'Same ₹1,00,000 delivery buy on BSE — exchange charge differs',
    leg: lakh('BUY', 'CNC', 'BSE'),
    expected: {
      brokeragePaise: 0,
      sttPaise: 10_000,
      exchangeTxnPaise: 375, // 0.00375 % = ₹3.75, no IPFT on BSE (NSE: ₹3.07)
      sebiFeePaise: 10,
      stampDutyPaise: 1500,
      gstPaise: 69, // 18 % × (0 + 3.75 + 0.10) = 0.693 → ₹0.69
      dpChargePaise: 0,
      totalPaise: 11_954, // ₹119.54 vs NSE ₹118.74
    },
    zerodhaCalculator: { totalPaise: 11_954 },
  },
];

/**
 * Case 2 — the primary regression test. 100 shares, intraday, ₹1,000 → ₹1,010.
 *
 * Charter §4.2: "brokerage ₹40 and total charges ≈ ₹82.72, turning a ₹1,000
 * gross profit into ₹917.28 net." The calculator, line by line:
 * brokerage 40 · STT 25 (25.25 → rupee) · exch 6.17 (5.97 + IPFT 0.20) ·
 * SEBI 0.20 · stamp 3 · GST 8.35 → 82.72, net 917.28. Exact.
 */
export const ROUND_TRIP_CASE = {
  n: 2,
  title: 'Intraday round trip, 100 sh @ ₹1,000 → ₹1,010',
  entry: { side: 'BUY', product: 'MIS', exchange: 'NSE', quantity: 100, pricePaise: 100_000 } as TradeLeg,
  exit: { side: 'SELL', product: 'MIS', exchange: 'NSE', quantity: 100, pricePaise: 101_000 } as TradeLeg,
  expected: {
    entryTotalPaise: 3034, // case 1
    // Sell leg on ₹1,01,000: brokerage ₹20 (cap), STT 0.025 % = ₹25.25 → ₹25,
    // exchange 2.9997 → ₹3.00 + IPFT 0.101 → ₹0.10 = ₹3.10, SEBI 0.101 → ₹0.10,
    // no stamp, GST 18 % × (20 + 3.10 + 0.10) = 4.176 → ₹4.18. Total ₹52.38.
    exitTotalPaise: 5238,
    brokerageTotalPaise: 4000, // ₹40
    sttTotalPaise: 2500, // ₹25 — the calculator's "STT total"
    exchangeTotalPaise: 617, // ₹6.17
    gstTotalPaise: 835, // ₹8.35
    totalChargesPaise: 8272, // ₹82.72 — the charter's figure, exactly
    grossPnlPaise: 100_000, // ₹1,000
    netPnlPaise: 91_728, // ₹917.28
  },
} as const;
