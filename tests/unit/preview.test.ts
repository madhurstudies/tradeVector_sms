import { describe, expect, it } from 'vitest';

import { ZERODHA_DEFAULTS } from '@/lib/charges/defaults';
import { roundTrip } from '@/lib/charges/engine';
import { paise, rupeesToPaise } from '@/lib/money';
import { buildOrderPreview } from '@/lib/trading/preview';

const R = ZERODHA_DEFAULTS;

describe('order preview — the Charter §13 mockup, 50 × RELIANCE at ₹1,257.50, CNC buy', () => {
  const p = buildOrderPreview({
    side: 'BUY',
    product: 'CNC',
    exchange: 'NSE',
    quantity: 50,
    ltpPaise: paise(125_750),
    rates: R,
    cashPaise: rupeesToPaise(1_20_450),
  });

  it('fills above the LTP on the tick and charges on the FILL turnover, not the LTP', () => {
    expect(p.fill.fillPaise).toBe(125_815);
    expect(p.turnoverPaise).toBe(6_290_750); // 50 × ₹1,258.15 = ₹62,907.50
    expect(p.slippageCostPaise).toBe(3250);
    expect(p.charges.sttPaise).toBe(6300);
    expect(p.charges.stampDutyPaise).toBe(900);
    expect(p.charges.totalPaise).toBe(7435); // ₹74.35
  });

  it('totals the debit and says whether the cash covers it', () => {
    expect(p.netPaise).toBe(6_290_750 + 7435); // ₹62,981.85
    expect(p.affordability.ok).toBe(true);
    expect(p.affordability.requiredPaise).toBe(p.netPaise);
  });

  it('gives a break-even that clears every paisa of charges both ways', () => {
    expect(p.breakEvenPaise % 5).toBe(0);
    expect(p.breakEvenPaise).toBeGreaterThan(p.fill.fillPaise);
    const entry = { side: 'BUY' as const, product: 'CNC' as const, exchange: 'NSE' as const, quantity: 50, pricePaise: p.fill.fillPaise };
    expect(roundTrip(entry, { ...entry, side: 'SELL', pricePaise: p.breakEvenPaise }, R).netPnlPaise).toBeGreaterThanOrEqual(0);
    expect(roundTrip(entry, { ...entry, side: 'SELL', pricePaise: paise(p.breakEvenPaise - 5) }, R).netPnlPaise).toBeLessThan(0);
    expect(p.breakEvenBps).toBeGreaterThan(0);
    expect(p.breakEvenBps).toBeLessThan(50); // well under half a percent for delivery
  });
});

describe('order preview — edge cases', () => {
  it('a sell nets turnover minus charges and needs no cash', () => {
    const p = buildOrderPreview({ side: 'SELL', product: 'CNC', exchange: 'NSE', quantity: 50, ltpPaise: paise(125_750), rates: R, cashPaise: paise(0) });
    expect(p.fill.fillPaise).toBe(125_685);
    expect(p.netPaise).toBe(p.turnoverPaise - p.charges.totalPaise);
    expect(p.charges.dpChargePaise).toBe(1534); // the DP line lands on the sell
    expect(p.affordability.ok).toBe(true);
    expect(p.breakEvenPaise).toBeLessThan(p.fill.fillPaise);
  });

  it('a sell that already paid DP today carries no DP', () => {
    const p = buildOrderPreview({ side: 'SELL', product: 'CNC', exchange: 'NSE', quantity: 50, ltpPaise: paise(125_750), rates: R, cashPaise: paise(0), dpAlreadyChargedToday: true });
    expect(p.charges.dpChargePaise).toBe(0);
  });

  it('exactly enough for the shares, not the charges → not affordable, shortfall is the charges', () => {
    // 1 × SBIN at ₹500.00 with ₹500.00 cash (the §D.9 "easy bug")
    const p = buildOrderPreview({ side: 'BUY', product: 'CNC', exchange: 'NSE', quantity: 1, ltpPaise: paise(50_000), rates: { ...R, slippageBps: 0 }, cashPaise: paise(50_000) });
    expect(p.turnoverPaise).toBe(50_000);
    expect(p.charges.totalPaise).toBeGreaterThan(0);
    expect(p.affordability.ok).toBe(false);
    expect(p.affordability.shortfallPaise).toBe(p.charges.totalPaise);
  });

  it('the intraday brokerage cap binds on a big MIS order', () => {
    // 20 × TCS at ₹4,120 → ₹82,400; 0.03 % = ₹24.72 → capped at ₹20
    const p = buildOrderPreview({ side: 'BUY', product: 'MIS', exchange: 'NSE', quantity: 20, ltpPaise: paise(412_000), rates: R, cashPaise: rupeesToPaise(5_00_000) });
    expect(p.charges.brokeragePaise).toBe(2000);
  });

  it('uses the 1-paisa tick for a sub-₹250 scrip throughout', () => {
    const p = buildOrderPreview({ side: 'BUY', product: 'CNC', exchange: 'NSE', quantity: 100, ltpPaise: paise(18_000), rates: R, cashPaise: rupeesToPaise(50_000) });
    expect(p.fill.tickPaise).toBe(1);
    expect(p.fill.fillPaise).toBe(18_009);
  });
});
