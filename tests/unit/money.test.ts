import { describe, expect, it } from 'vitest';

import {
  ZERO,
  add,
  bpsOf,
  cappedBpsOf,
  divCeil,
  divRound,
  formatPaise,
  formatSignedPaise,
  fromDb,
  paise,
  parseRupees,
  pctOf,
  ratioBps,
  roundToRupee,
  roundToUnit,
  rupeesToPaise,
  sub,
  times,
  toDb,
} from '@/lib/money';

describe('paise construction', () => {
  it('accepts integers', () => {
    expect(paise(123456)).toBe(123456);
    expect(paise(0)).toBe(0);
    expect(paise(-500)).toBe(-500);
  });

  it('rejects a fractional value, because that means a rounding step was skipped', () => {
    expect(() => paise(1.5)).toThrow(RangeError);
    expect(() => paise(0.1 + 0.2)).toThrow(RangeError);
  });

  it('rejects values past the safe integer range', () => {
    expect(() => paise(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
  });
});

describe('rupeesToPaise', () => {
  it('converts the charter example', () => {
    expect(rupeesToPaise(1234.56)).toBe(123456);
  });

  it('survives the float cases that break naive code', () => {
    expect(rupeesToPaise(0.1)).toBe(10);
    expect(rupeesToPaise(0.2)).toBe(20);
    expect(rupeesToPaise(1257.5)).toBe(125750);
    expect(rupeesToPaise(19.99)).toBe(1999);
  });
});

describe('parseRupees', () => {
  it('parses what a human types', () => {
    expect(parseRupees('1,257.50')).toBe(125750);
    expect(parseRupees('₹1257.5')).toBe(125750);
    expect(parseRupees('1257')).toBe(125700);
    expect(parseRupees(' 1 257.00 ')).toBe(125700);
    expect(parseRupees('-45.20')).toBe(-4520);
  });

  it('returns null rather than silently yielding zero', () => {
    expect(parseRupees('')).toBeNull();
    expect(parseRupees('abc')).toBeNull();
    expect(parseRupees('12.345')).toBeNull(); // sub-paise precision
    expect(parseRupees('1.2.3')).toBeNull();
  });
});

describe('arithmetic', () => {
  it('adds and subtracts without drift', () => {
    const tenth = rupeesToPaise(0.1);
    const fifth = rupeesToPaise(0.2);
    // The case that motivates the whole integer-paise rule.
    expect(add(tenth, fifth)).toBe(rupeesToPaise(0.3));
    expect(sub(paise(100), paise(250))).toBe(-150);
  });

  it('multiplies by an integer quantity', () => {
    expect(times(rupeesToPaise(1257.5), 50)).toBe(6287500); // ₹62,875.00
  });

  it('rejects a fractional quantity', () => {
    expect(() => times(paise(100), 1.5)).toThrow(RangeError);
  });
});

describe('bpsOf', () => {
  const turnover = paise(6287500); // ₹62,875

  it('computes STT on delivery at 0.1% (10 bps)', () => {
    expect(bpsOf(turnover, 10)).toBe(6288); // ₹62.88
  });

  it('computes the SEBI fee at ₹10/crore (0.01 bps)', () => {
    expect(bpsOf(turnover, 0.01)).toBe(6); // ₹0.06
  });

  it('computes the NSE exchange transaction charge', () => {
    expect(bpsOf(turnover, 0.297)).toBe(187); // ₹1.87
  });

  it('computes stamp duty on a delivery buy at 0.015%', () => {
    expect(bpsOf(turnover, 1.5)).toBe(943); // ₹9.43
  });

  it('rounds half away from zero, symmetrically for debits and credits', () => {
    expect(bpsOf(paise(10_000), 0.5)).toBe(1); // 0.5 → 1
    expect(bpsOf(paise(-10_000), 0.5)).toBe(-1); // -0.5 → -1
  });

  it('rounds once, at the charge line — not on the sum', () => {
    // Three lines of 0.5 paise each round to 1 each (total 3), which is not
    // the same as rounding their 1.5 sum to 2. Rule 4 of Charter §10.
    const line = () => bpsOf(paise(10_000), 0.5);
    expect(add(line(), line(), line())).toBe(3);
  });
});

describe('pctOf', () => {
  it('computes GST at 18%', () => {
    expect(pctOf(paise(193), 18)).toBe(35); // ₹0.35
  });
});

describe('cappedBpsOf', () => {
  const cap = paise(2000); // ₹20

  it('charges the rate below the cap', () => {
    // Intraday brokerage is min(0.03%, ₹20) — the cap, not a flat fee.
    expect(cappedBpsOf(paise(1_000_000), 3, cap)).toBe(300); // ₹3 on ₹10,000
  });

  it('charges the cap above it', () => {
    expect(cappedBpsOf(paise(100_000_000), 3, cap)).toBe(2000); // ₹20 on ₹10,00,000
  });

  it('charges exactly the cap at the crossover', () => {
    expect(cappedBpsOf(paise(6_666_667), 3, cap)).toBe(2000);
  });
});

describe('roundToUnit', () => {
  it('rounds to the nearest rupee, half away from zero', () => {
    expect(roundToRupee(paise(2525))).toBe(2500); // ₹25.25 → ₹25 (STT on the reference round trip)
    expect(roundToRupee(paise(2550))).toBe(2600); // a tie goes up
    expect(roundToRupee(paise(15))).toBe(0); // ₹0.15 stamp duty on a ₹5,000 intraday buy → ₹0
    expect(roundToRupee(paise(50))).toBe(100);
    expect(roundToRupee(paise(49))).toBe(0);
    expect(roundToRupee(paise(10_000))).toBe(10_000); // already a rupee
    expect(roundToRupee(paise(-2550))).toBe(-2600); // symmetric for credits
    expect(roundToRupee(paise(-2549))).toBe(-2500);
  });

  it('rounds up or down to the price tick', () => {
    expect(roundToUnit(paise(125_751), paise(5), 'up')).toBe(125_755);
    expect(roundToUnit(paise(125_751), paise(5), 'down')).toBe(125_750);
    expect(roundToUnit(paise(125_750), paise(5), 'up')).toBe(125_750); // on the tick: untouched
    expect(roundToUnit(paise(125_754), paise(5), 'nearest')).toBe(125_755);
    expect(roundToUnit(paise(125_752), paise(5), 'nearest')).toBe(125_750);
  });

  it('up is toward +∞ and down toward −∞ for negatives', () => {
    expect(roundToUnit(paise(-3), paise(5), 'up')).toBe(0);
    expect(roundToUnit(paise(-3), paise(5), 'down')).toBe(-5);
  });

  it('rejects a non-positive or fractional unit', () => {
    expect(() => roundToUnit(paise(100), 0 as never)).toThrow(RangeError);
    expect(() => roundToUnit(paise(100), -5 as never)).toThrow(RangeError);
  });
});

describe('divCeil', () => {
  it('never under-allocates a lump sum per share', () => {
    expect(divCeil(paise(8272), 100)).toBe(83); // ₹82.72 over 100 shares → 83 paise each
    expect(divCeil(paise(8300), 100)).toBe(83); // exact: no bump
    expect(divCeil(paise(1), 3)).toBe(1);
    expect(divCeil(paise(0), 7)).toBe(0);
  });
  it('is exact where a float quotient would not be', () => {
    expect(divCeil(paise(3), 3)).toBe(1);
    expect(divCeil(paise(30_000_000_000_001), 7)).toBe(4_285_714_285_715);
  });
  it('rejects a non-positive divisor', () => {
    expect(() => divCeil(paise(100), 0)).toThrow(RangeError);
    expect(() => divCeil(paise(100), 2.5)).toThrow(RangeError);
  });
});

describe('divRound', () => {
  it('spreads a lump sum per share to the nearest paisa, half away from zero', () => {
    expect(divRound(paise(8272), 100)).toBe(83); // 82.72 → 83
    expect(divRound(paise(8240), 100)).toBe(82); // 82.40 → 82
    expect(divRound(paise(8250), 100)).toBe(83); // a tie rounds up
    expect(divRound(paise(-8250), 100)).toBe(-83); // and away from zero
    expect(divRound(paise(0), 7)).toBe(0);
  });
  it('gives the average entry of two fills exactly', () => {
    // 50 @ ₹1,257.55 + 25 @ ₹1,300.00 = ₹95,377.50 over 75 → ₹1,271.70
    expect(divRound(add(times(paise(125_755), 50), times(paise(130_000), 25)), 75)).toBe(127_170);
  });
  it('is exact where a float quotient would not be', () => {
    expect(divRound(paise(30_000_000_000_001), 7)).toBe(4_285_714_285_714);
  });
  it('rejects a non-positive divisor', () => {
    expect(() => divRound(paise(100), 0)).toThrow(RangeError);
    expect(() => divRound(paise(100), 2.5)).toThrow(RangeError);
  });
});

describe('ratioBps', () => {
  it('expresses charges as basis points of turnover', () => {
    expect(ratioBps(paise(11_874), paise(10_000_000))).toBeCloseTo(11.874, 6);
  });
  it('refuses a zero denominator', () => {
    expect(() => ratioBps(paise(1), ZERO)).toThrow(RangeError);
  });
});

describe('database boundary', () => {
  it('reads a BIGINT arriving as a string', () => {
    expect(fromDb('6287500')).toBe(6287500);
  });

  it('reads a null as zero', () => {
    expect(fromDb(null)).toBe(ZERO);
    expect(fromDb(undefined)).toBe(ZERO);
  });

  it('round-trips', () => {
    expect(fromDb(toDb(paise(123456)))).toBe(123456);
  });
});

describe('display boundary', () => {
  it('formats with Indian digit grouping', () => {
    expect(formatPaise(paise(12345678))).toMatch(/1,23,456\.78/);
    expect(formatPaise(paise(0))).toMatch(/0\.00/);
  });

  it('signs P&L explicitly', () => {
    expect(formatSignedPaise(paise(125750))).toMatch(/^\+/);
    expect(formatSignedPaise(paise(-125750))).toMatch(/^-/);
    expect(formatSignedPaise(ZERO)).not.toMatch(/^[+-]/);
  });
});
