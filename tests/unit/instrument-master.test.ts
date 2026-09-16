import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { encodeYahooSymbol, parseBseScripList, parseNseEquityList, tradeability } from '@/lib/market/instrument-master';
import { tickPaiseFor } from '@/lib/market/tick';
import { paise } from '@/lib/money';

const fixture = (name: string) => readFileSync(join(process.cwd(), 'tests/fixtures/instruments', name), 'utf8');

describe('parseNseEquityList', () => {
  const rows = parseNseEquityList(fixture('nse-equity-l-excerpt.csv'));

  it('reads symbol, name, ISIN and series from the archive CSV', () => {
    const rel = rows.find((r) => r.symbol === 'RELIANCE')!;
    expect(rel).toEqual({
      symbol: 'RELIANCE',
      exchange: 'NSE',
      yahooSymbol: 'RELIANCE.NS',
      isin: 'INE002A01018',
      companyName: 'Reliance Industries Limited',
      series: 'EQ',
      lotSize: 1,
    });
  });

  it('keeps tickers with & and - verbatim', () => {
    expect(rows.map((r) => r.symbol)).toEqual(expect.arrayContaining(['M&M', 'BAJAJ-AUTO']));
    expect(rows.find((r) => r.symbol === 'M&M')!.yahooSymbol).toBe('M&M.NS');
  });

  it('carries BE and BZ series and their ISINs', () => {
    expect(rows.filter((r) => r.series === 'BE')).toHaveLength(2);
    expect(rows.filter((r) => r.series === 'BZ')).toHaveLength(1);
    expect(rows.every((r) => r.isin?.startsWith('INE'))).toBe(true);
  });

  it('refuses a file whose header it does not recognise', () => {
    expect(() => parseNseEquityList('a,b,c\n1,2,3\n')).toThrow(/header/);
  });

  it('handles quoted names with commas and CRLF endings', () => {
    const csv = 'SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE\r\nXYZ,"Xyz, Inc Limited",EQ,01-JAN-2020,10,1,INE000A01000,10\r\n';
    expect(parseNseEquityList(csv)).toEqual([
      { symbol: 'XYZ', exchange: 'NSE', yahooSymbol: 'XYZ.NS', isin: 'INE000A01000', companyName: 'Xyz, Inc Limited', series: 'EQ', lotSize: 1 },
    ]);
  });
});

describe('parseBseScripList', () => {
  const rows = parseBseScripList(fixture('bse-scrips-excerpt.json'));

  it('reads ticker, code-independent Yahoo symbol, name, ISIN and group', () => {
    const rel = rows.find((r) => r.symbol === 'RELIANCE')!;
    expect(rel).toEqual({
      symbol: 'RELIANCE',
      exchange: 'BSE',
      yahooSymbol: 'RELIANCE.BO',
      isin: 'INE002A01018',
      companyName: 'Reliance Industries Ltd',
      series: 'A',
      lotSize: 1,
    });
  });

  it('shares the ISIN with the NSE listing — one demat scrip, one DP charge', () => {
    const nse = parseNseEquityList(fixture('nse-equity-l-excerpt.csv')).find((r) => r.symbol === 'RELIANCE')!;
    const bse = rows.find((r) => r.symbol === 'RELIANCE')!;
    expect(bse.isin).toBe(nse.isin);
  });

  it('carries every group so the search can explain why a scrip is not tradeable', () => {
    expect(new Set(rows.map((r) => r.series))).toEqual(new Set(['A', 'T', 'X', 'Z', 'XT', 'ZP', 'MT', 'M']));
  });

  it('refuses a payload that is not a list', () => {
    expect(() => parseBseScripList('{"error":"x"}')).toThrow(/not an array/);
  });
});

describe('tradeability (decisions 2 and 4)', () => {
  it('NSE EQ: both products', () => {
    expect(tradeability('NSE', 'EQ')).toEqual({ cnc: true, mis: true, reason: null });
  });
  it('NSE BE/BZ: delivery only, with the broker wording', () => {
    expect(tradeability('NSE', 'BE')).toMatchObject({ cnc: true, mis: false });
    expect(tradeability('NSE', 'BZ').reason).toMatch(/trade-for-trade/);
  });
  it('BSE A/B: both; T: delivery only; X/XT/Z/M: not tradeable in v0.1', () => {
    expect(tradeability('BSE', 'A')).toEqual({ cnc: true, mis: true, reason: null });
    expect(tradeability('BSE', 'B').mis).toBe(true);
    expect(tradeability('BSE', 'T')).toMatchObject({ cnc: true, mis: false });
    for (const g of ['X', 'XT', 'Z', 'ZP', 'M', 'MT', 'SS', 'ST']) {
      expect(tradeability('BSE', g), g).toMatchObject({ cnc: false, mis: false });
    }
  });
});

describe('tick size (decision 1)', () => {
  it('is ₹0.01 below ₹250 and ₹0.05 from ₹250 up', () => {
    expect(tickPaiseFor(paise(24_999))).toBe(1);
    expect(tickPaiseFor(paise(25_000))).toBe(5);
    expect(tickPaiseFor(paise(125_750))).toBe(5);
    expect(tickPaiseFor(paise(1_000))).toBe(1);
  });
  it('falls back to ₹0.05 without a price', () => {
    expect(tickPaiseFor(null)).toBe(5);
    expect(tickPaiseFor(paise(0))).toBe(5);
  });
});

describe('encodeYahooSymbol', () => {
  it('encodes the ampersand Yahoo cannot take raw', () => {
    expect(encodeYahooSymbol('M&M.NS')).toBe('M%26M.NS');
    expect(encodeYahooSymbol('BAJAJ-AUTO.NS')).toBe('BAJAJ-AUTO.NS');
  });
});
