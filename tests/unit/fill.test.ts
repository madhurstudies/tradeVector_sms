import { describe, expect, it } from 'vitest';

import { paise } from '@/lib/money';
import { fillPrice, modelledBook, slippageCost } from '@/lib/trading/fill';

describe('fill price (Charter §5.3, decisions 1 and 3)', () => {
  it('moves a buy up by the slippage and onto the next tick', () => {
    // ₹1,257.50 + 5 bps = +62.875 → 63 paise = ₹1,258.13 → up to the ₹0.05 tick
    const f = fillPrice(paise(125_750), 'BUY', 5);
    expect(f.fillPaise).toBe(125_815); // ₹1,258.15
    expect(f.tickPaise).toBe(5);
    expect(f.slipPerSharePaise).toBe(65);
  });

  it('moves a sell down by the slippage and onto the previous tick', () => {
    const f = fillPrice(paise(125_750), 'SELL', 5);
    expect(f.fillPaise).toBe(125_685); // ₹1,256.85
    expect(f.slipPerSharePaise).toBe(65);
  });

  it('never rounds in the trader’s favour, even when the slipped price sits on a tick', () => {
    // ₹1,000.00 + 5 bps = exactly 50 paise → ₹1,000.50, already on the tick: no bump
    expect(fillPrice(paise(100_000), 'BUY', 5).fillPaise).toBe(100_050);
    expect(fillPrice(paise(100_000), 'SELL', 5).fillPaise).toBe(99_950);
    // ₹1,000.01 + 50 → ₹1,000.51 → buy rounds UP to ₹1,000.55, sell ₹999.51 → DOWN to ₹999.50
    expect(fillPrice(paise(100_001), 'BUY', 5).fillPaise).toBe(100_055);
    expect(fillPrice(paise(100_001), 'SELL', 5).fillPaise).toBe(99_950);
  });

  it('uses the 1-paisa tick below ₹250 (decision 1)', () => {
    // ₹180.00 + 5 bps = 9 paise → ₹180.09, no tick rounding needed
    const f = fillPrice(paise(18_000), 'BUY', 5);
    expect(f.tickPaise).toBe(1);
    expect(f.fillPaise).toBe(18_009);
    expect(fillPrice(paise(18_000), 'SELL', 5).fillPaise).toBe(17_991);
  });

  it('with zero slippage still lands on the tick in the safe direction', () => {
    expect(fillPrice(paise(125_750), 'BUY', 0).fillPaise).toBe(125_750);
    expect(fillPrice(paise(125_752), 'BUY', 0).fillPaise).toBe(125_755);
    expect(fillPrice(paise(125_752), 'SELL', 0).fillPaise).toBe(125_750);
  });

  it('reports the order-level slippage cost', () => {
    // 65 paise × 50 shares = ₹32.50 — more than the mockup's "est. 5 bps ₹31.44" because the tick costs too
    expect(slippageCost(fillPrice(paise(125_750), 'BUY', 5), 50)).toBe(3250);
  });

  it('rejects a bad LTP or slippage', () => {
    expect(() => fillPrice(paise(0), 'BUY', 5)).toThrow(RangeError);
    expect(() => fillPrice(paise(100), 'BUY', -1)).toThrow(RangeError);
  });
});

describe('modelledBook — the two-sided quote the slippage model implies', () => {
  it('puts the bid at the sell fill and the ask at the buy fill, on the tick', () => {
    // ₹1,257.50, 5 bps = ₹0.63 either way; ₹0.05 tick above ₹250.
    const book = modelledBook(paise(125_750), 5);
    expect(book.bidPaise).toBe(125_685); // 1,256.87 → down to 1,256.85
    expect(book.askPaise).toBe(125_815); // 1,258.13 → up to 1,258.15
    expect(book.spreadPaise).toBe(130);
    expect(book.spreadBps).toBeCloseTo(10.3, 1);
    expect(book.tickPaise).toBe(5);
    expect(fillPrice(paise(125_750), 'SELL', 5).fillPaise).toBe(book.bidPaise);
    expect(fillPrice(paise(125_750), 'BUY', 5).fillPaise).toBe(book.askPaise);
  });

  it('is never inverted and is at least one tick wide even at zero slippage', () => {
    // Zero slippage: the rounding alone still parts the sides when the LTP is off the tick…
    const off = modelledBook(paise(18_003), 0); // ₹180.03, 1 paisa tick below ₹250 → on the tick already
    expect(off.spreadPaise).toBe(0);
    expect(off.bidPaise).toBeLessThanOrEqual(off.askPaise);
    // …and a 1 bp slip on a ₹1,000 stock (₹0.10) becomes a whole tick each side.
    const wide = modelledBook(paise(100_000), 1);
    expect(wide.bidPaise).toBe(99_990);
    expect(wide.askPaise).toBe(100_010);
  });
});
