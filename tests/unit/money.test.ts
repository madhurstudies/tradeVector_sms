import { describe, expect, it } from 'vitest';

import {
  ZERO,
  add,
  bpsOf,
  cappedBpsOf,
  formatPaise,
  formatSignedPaise,
  fromDb,
  paise,
  parseRupees,
  pctOf,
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
