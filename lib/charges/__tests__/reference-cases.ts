/**
 * Reference cases for the charge engine — Charter Appendix A.
 *
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │ TO VERIFY BY HAND against Zerodha's brokerage calculator             │
 * │ (zerodha.com/brokerage-calculator) — sprint Week 1, Wednesday.       │
 * │                                                                      │
 * │ Every expected value below was computed from the rules in Charter    │
 * │ §4.1 with ONE rounding policy: each line rounded half-up to the      │
 * │ paisa; GST at 18 % on the sum of the ROUNDED brokerage + exchange +  │
 * │ SEBI lines, so a displayed breakdown is internally consistent.       │
 * │                                                                      │
 * │ Two of the charter's "≈" figures differ from that by a paisa or      │
 * │ three, and the charter's own two examples are not consistent with    │
 * │ each other under any single rule — the `charterSays` fields record   │
 * │ the figure and the cause. If Zerodha's calculator sides with the     │
 * │ charter, adjust the rounding policy in engine.ts (one place) and     │
 * │ these expectations together. Do not adjust one without the other.   │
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
  /** The charter's approximate figure, where it differs, and why. */
  charterSays?: { totalPaise: number; because: string };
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
      exchangeTxnPaise: 297, // 0.00297 % of ₹1,00,000 = ₹2.97
      sebiFeePaise: 10, // ₹10/crore = ₹0.10
      stampDutyPaise: 300, // 0.003 % = ₹3.00
      gstPaise: 415, // 18 % × (20.00 + 2.97 + 0.10) = 4.1526 → ₹4.15
      dpChargePaise: 0,
      totalPaise: 3022, // ₹30.22
    },
    charterSays: {
      totalPaise: 3025,
      because:
        'The cited Zerodha breakdown shows SEBI as ₹0.12 (₹0.10 + its own GST) and then taxes that ₹0.12 again in the GST line — a display quirk that double-counts ₹0.02–0.03. Same total GST either way.',
    },
  },
  {
    n: 3,
    title: 'Delivery buy ₹1,00,000',
    leg: lakh('BUY', 'CNC'),
    expected: {
      brokeragePaise: 0, // delivery is free
      sttPaise: 10_000, // 0.1 % = ₹100.00
      exchangeTxnPaise: 297,
      sebiFeePaise: 10,
      stampDutyPaise: 1500, // 0.015 % = ₹15.00
      gstPaise: 55, // 18 % × (0 + 2.97 + 0.10) = 0.5526 → ₹0.55
      dpChargePaise: 0,
      totalPaise: 11_862, // ₹118.62
    },
  },
  {
    n: 4,
    title: 'Delivery sell ₹1,00,000, DP on',
    leg: lakh('SELL', 'CNC'),
    expected: {
      brokeragePaise: 0,
      sttPaise: 10_000,
      exchangeTxnPaise: 297,
      sebiFeePaise: 10,
      stampDutyPaise: 0, // sell side: no stamp duty
      gstPaise: 55,
      dpChargePaise: 1534, // ₹13 + 18 % GST = ₹15.34
      totalPaise: 11_896, // ₹118.96
    },
  },
  {
    n: 5,
    title: 'Delivery sell ₹1,00,000, DP off',
    leg: lakh('SELL', 'CNC'),
    // Run with dpEnabled: false — see the test. Everything else identical to #4.
    expected: {
      brokeragePaise: 0,
      sttPaise: 10_000,
      exchangeTxnPaise: 297,
      sebiFeePaise: 10,
      stampDutyPaise: 0,
      gstPaise: 55,
      dpChargePaise: 0,
      totalPaise: 10_362, // #4 minus ₹15.34
    },
  },
  {
    n: 8,
    title: 'Intraday buy ₹5,000 — brokerage cap does not bind',
    leg: { side: 'BUY', product: 'MIS', exchange: 'NSE', quantity: 10, pricePaise: 50_000 } as TradeLeg,
    expected: {
      brokeragePaise: 150, // 0.03 % of ₹5,000 = ₹1.50 — NOT ₹20
      sttPaise: 0,
      exchangeTxnPaise: 15, // 0.00297 % of ₹5,000 = 0.1485 → ₹0.15
      sebiFeePaise: 1, // 0.005 → rounds to ₹0.01
      stampDutyPaise: 15, // 0.003 % = ₹0.15
      gstPaise: 30, // 18 % × (1.50 + 0.15 + 0.01) = 0.2988 → ₹0.30
      dpChargePaise: 0,
      totalPaise: 211, // ₹2.11
    },
  },
  {
    n: 9,
    title: 'Intraday buy ₹10,00,000 — brokerage cap binds',
    leg: { side: 'BUY', product: 'MIS', exchange: 'NSE', quantity: 1000, pricePaise: 100_000 } as TradeLeg,
    expected: {
      brokeragePaise: 2000, // min(₹300, ₹20) = ₹20
      sttPaise: 0,
      exchangeTxnPaise: 2970, // ₹29.70
      sebiFeePaise: 100, // ₹1.00
      stampDutyPaise: 3000, // ₹30.00
      gstPaise: 913, // 18 % × (20.00 + 29.70 + 1.00) = 9.126 → ₹9.13
      dpChargePaise: 0,
      totalPaise: 8983, // ₹89.83
    },
  },
  {
    n: 10,
    title: 'Same ₹1,00,000 delivery buy on BSE — exchange charge differs',
    leg: lakh('BUY', 'CNC', 'BSE'),
    expected: {
      brokeragePaise: 0,
      sttPaise: 10_000,
      exchangeTxnPaise: 375, // 0.00375 % = ₹3.75 (NSE: ₹2.97)
      sebiFeePaise: 10,
      stampDutyPaise: 1500,
      gstPaise: 69, // 18 % × (0 + 3.75 + 0.10) = 0.693 → ₹0.69
      dpChargePaise: 0,
      totalPaise: 11_954, // ₹119.54 vs NSE ₹118.62
    },
  },
];

/**
 * Case 2 — the primary regression test. 100 shares, intraday, ₹1,000 → ₹1,010.
 *
 * Charter: "brokerage ₹40 and total charges ≈ ₹82.72, turning a ₹1,000 gross
 * profit into ₹917.28 net."
 */
export const ROUND_TRIP_CASE = {
  n: 2,
  title: 'Intraday round trip, 100 sh @ ₹1,000 → ₹1,010',
  entry: { side: 'BUY', product: 'MIS', exchange: 'NSE', quantity: 100, pricePaise: 100_000 } as TradeLeg,
  exit: { side: 'SELL', product: 'MIS', exchange: 'NSE', quantity: 100, pricePaise: 101_000 } as TradeLeg,
  expected: {
    entryTotalPaise: 3022, // case 1
    // Sell leg on ₹1,01,000: brokerage ₹20 (cap), STT 0.025 % = ₹25.25,
    // exchange 2.9997 → ₹3.00, SEBI 0.101 → ₹0.10, no stamp,
    // GST 18 % × (20 + 3.00 + 0.10) = 4.158 → ₹4.16. Total ₹52.51.
    exitTotalPaise: 5251,
    brokerageTotalPaise: 4000, // ₹40 — matches the charter exactly
    totalChargesPaise: 8273, // ₹82.73
    grossPnlPaise: 100_000, // ₹1,000
    netPnlPaise: 91_727, // ₹917.27
  },
  charterSays: {
    totalChargesPaise: 8272,
    netPnlPaise: 91_728,
    because:
      'One paisa. Reproducible only if GST is FLOORED per leg (4.1526 → 4.15 and 4.158 → 4.15) rather than rounded. The charter\'s own case 1 needs GST ROUNDED (→ 4.16). Zerodha\'s calculator is the tie-breaker.',
  },
} as const;
