import { describe, expect, it } from 'vitest';

import { paise } from '@/lib/money';
import { ZERODHA_DEFAULTS } from '../defaults';
import { calculateCharges, roundTrip } from '../engine';
import { REFERENCE_CASES, ROUND_TRIP_CASE } from './reference-cases';

/**
 * Charter Appendix A, verified against Zerodha's calculator source (see the
 * header of reference-cases.ts). CLAUDE.md: any change to lib/charges/ must
 * pass this.
 *
 * Each case asserts EVERY line, not just the total — a wrong line that
 * happens to net out to the right total is still a wrong engine.
 */
describe('reference cases (Charter Appendix A)', () => {
  for (const c of REFERENCE_CASES) {
    it(`#${c.n} ${c.title}`, () => {
      const rates = c.n === 5 ? { ...ZERODHA_DEFAULTS, dpEnabled: false } : ZERODHA_DEFAULTS;
      const b = calculateCharges(c.leg, rates);

      expect(b.brokeragePaise, 'brokerage').toBe(c.expected.brokeragePaise);
      expect(b.sttPaise, 'STT').toBe(c.expected.sttPaise);
      expect(b.exchangeTxnPaise, 'exchange txn').toBe(c.expected.exchangeTxnPaise);
      expect(b.sebiFeePaise, 'SEBI').toBe(c.expected.sebiFeePaise);
      expect(b.stampDutyPaise, 'stamp duty').toBe(c.expected.stampDutyPaise);
      expect(b.gstPaise, 'GST').toBe(c.expected.gstPaise);
      expect(b.dpChargePaise, 'DP').toBe(c.expected.dpChargePaise);
      expect(b.totalPaise, 'total').toBe(c.expected.totalPaise);

      // The total must be the sum of the lines — never a separately rounded figure.
      const sum =
        b.brokeragePaise + b.sttPaise + b.exchangeTxnPaise + b.sebiFeePaise +
        b.stampDutyPaise + b.gstPaise + b.dpChargePaise;
      expect(b.totalPaise).toBe(sum);

      // Exactly what zerodha.com/brokerage-calculator shows (it has no DP line).
      expect(b.totalPaise - b.dpChargePaise, 'Zerodha calculator total').toBe(c.zerodhaCalculator.totalPaise);
    });
  }

  it('#2 intraday round trip 100 sh @ ₹1,000 → ₹1,010 — the primary regression test', () => {
    const rt = roundTrip(ROUND_TRIP_CASE.entry, ROUND_TRIP_CASE.exit, ZERODHA_DEFAULTS);
    const e = ROUND_TRIP_CASE.expected;

    expect(rt.entry.totalPaise).toBe(e.entryTotalPaise);
    expect(rt.exit.totalPaise).toBe(e.exitTotalPaise);
    expect(rt.entry.brokeragePaise + rt.exit.brokeragePaise).toBe(e.brokerageTotalPaise); // ₹40
    expect(rt.entry.sttPaise + rt.exit.sttPaise).toBe(e.sttTotalPaise); // ₹25, not ₹25.25
    expect(rt.entry.exchangeTxnPaise + rt.exit.exchangeTxnPaise).toBe(e.exchangeTotalPaise); // ₹6.17
    expect(rt.entry.gstPaise + rt.exit.gstPaise).toBe(e.gstTotalPaise); // ₹8.35
    expect(rt.grossPnlPaise).toBe(e.grossPnlPaise); // ₹1,000
    expect(rt.totalChargesPaise).toBe(e.totalChargesPaise); // ₹82.72 — Charter §4.2, the Week 1 gate
    expect(rt.netPnlPaise).toBe(e.netPnlPaise); // ₹917.28
    expect(rt.netPnlPaise).toBe(rt.grossPnlPaise - rt.totalChargesPaise);
  });

  it('#5 equals #4 minus exactly ₹15.34', () => {
    const on = calculateCharges(REFERENCE_CASES.find((c) => c.n === 4)!.leg, ZERODHA_DEFAULTS);
    const off = calculateCharges(REFERENCE_CASES.find((c) => c.n === 5)!.leg, { ...ZERODHA_DEFAULTS, dpEnabled: false });
    expect(on.totalPaise - off.totalPaise).toBe(1534);
  });

  it('#6 two delivery sells of the same scrip, same day — DP charged once', () => {
    const leg = REFERENCE_CASES.find((c) => c.n === 4)!.leg;
    const first = calculateCharges(leg, ZERODHA_DEFAULTS);
    const second = calculateCharges({ ...leg, dpAlreadyChargedToday: true }, ZERODHA_DEFAULTS);
    expect(first.dpChargePaise).toBe(1534);
    expect(second.dpChargePaise).toBe(0);
    expect(first.totalPaise - second.totalPaise).toBe(1534);
  });

  it('#7 two delivery sells, different scrips, same day — DP charged twice', () => {
    // Different scrips are different ISINs, so neither has been charged today.
    const leg = REFERENCE_CASES.find((c) => c.n === 4)!.leg;
    const a = calculateCharges({ ...leg, dpAlreadyChargedToday: false }, ZERODHA_DEFAULTS);
    const b = calculateCharges({ ...leg, dpAlreadyChargedToday: false }, ZERODHA_DEFAULTS);
    expect(a.dpChargePaise + b.dpChargePaise).toBe(3068);
  });

  it('#10 NSE vs BSE differ only in the exchange line (and the GST on it)', () => {
    const nse = calculateCharges(REFERENCE_CASES.find((c) => c.n === 3)!.leg, ZERODHA_DEFAULTS);
    const bse = calculateCharges(REFERENCE_CASES.find((c) => c.n === 10)!.leg, ZERODHA_DEFAULTS);
    expect(bse.exchangeTxnPaise).toBeGreaterThan(nse.exchangeTxnPaise);
    expect(bse.sttPaise).toBe(nse.sttPaise);
    expect(bse.stampDutyPaise).toBe(nse.stampDutyPaise);
    expect(bse.brokeragePaise).toBe(nse.brokeragePaise);
  });

  it('#11 zero-quantity order rejects', () => {
    expect(() =>
      calculateCharges({ side: 'BUY', product: 'CNC', exchange: 'NSE', quantity: 0, pricePaise: paise(100_000) }, ZERODHA_DEFAULTS),
    ).toThrow(RangeError);
    expect(() =>
      calculateCharges({ side: 'BUY', product: 'CNC', exchange: 'NSE', quantity: 1.5, pricePaise: paise(100_000) }, ZERODHA_DEFAULTS),
    ).toThrow(RangeError);
    expect(() =>
      calculateCharges({ side: 'BUY', product: 'CNC', exchange: 'NSE', quantity: 10, pricePaise: paise(0) }, ZERODHA_DEFAULTS),
    ).toThrow(RangeError);
  });
});
