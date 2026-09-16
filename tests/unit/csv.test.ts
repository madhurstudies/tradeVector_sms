import { describe, expect, it } from 'vitest';

import { csvEscape, istDay, istStamp, rupees, toCsv } from '@/lib/export/csv';
import { paise, toRupeeString } from '@/lib/money';

describe('csvEscape', () => {
  it('quotes only what needs quoting and doubles inner quotes', () => {
    expect(csvEscape('RELIANCE')).toBe('RELIANCE');
    expect(csvEscape('Tata Motors, Ltd')).toBe('"Tata Motors, Ltd"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('two\nlines')).toBe('"two\nlines"');
    expect(csvEscape(' padded')).toBe('" padded"');
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
    expect(csvEscape(50)).toBe('50');
    expect(csvEscape(true)).toBe('true');
  });

  it('neutralises formula injection but leaves negative numbers alone', () => {
    expect(csvEscape('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvEscape('+cmd')).toBe(`'+cmd`);
    expect(csvEscape('@sum')).toBe(`'@sum`);
    expect(csvEscape('-65.00')).toBe('-65.00');
    expect(csvEscape('-')).toBe(`'-`);
  });
});

describe('toCsv', () => {
  it('writes a BOM, a header, CRLF line ends and a trailing newline', () => {
    const out = toCsv(['symbol', 'qty', 'note'], [['RELIANCE', 50, 'breakout, on volume'], ['TCS', 10, null]]);
    expect(out.charCodeAt(0)).toBe(0xfeff);
    expect(out.slice(1)).toBe('symbol,qty,note\r\nRELIANCE,50,"breakout, on volume"\r\nTCS,10,\r\n');
  });
});

describe('money and time cells', () => {
  it('money is plain rupees with two decimals, no grouping, sign kept', () => {
    expect(toRupeeString(paise(125_815))).toBe('1258.15');
    expect(toRupeeString(paise(6_290_750))).toBe('62907.50');
    expect(toRupeeString(paise(-6500))).toBe('-65.00');
    expect(toRupeeString(paise(5))).toBe('0.05');
    expect(toRupeeString(paise(0))).toBe('0.00');
    expect(rupees(null)).toBe('');
  });

  it('timestamps are IST, spelled out', () => {
    const d = new Date('2026-09-16T07:00:00.000Z');
    expect(istStamp(d)).toBe('2026-09-16 12:30:00');
    expect(istDay(d)).toBe('2026-09-16');
    expect(istStamp(new Date('2026-09-16T18:30:00.000Z'))).toBe('2026-09-17 00:00:00'); // midnight IST is the next day
    expect(istStamp(null)).toBe('');
  });
});
