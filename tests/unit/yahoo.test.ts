import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { quoteAgeSeconds } from '@/lib/market/provider';
import { YahooProvider, parseYahooChart, toYahooSymbol } from '@/lib/market/yahoo';

/**
 * Fixtures are real responses captured 16 Sep 2026 during market hours. The
 * point of the tests: the quote time is the EXCHANGE time of the price, prices
 * become integer paise, and every failure mode is a null, never a throw.
 */
const fixture = (name: string) => JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/yahoo', name), 'utf8')) as unknown;
const reliance = fixture('reliance-ns-1d.json');
const notFound = fixture('not-found.json');

describe('toYahooSymbol', () => {
  it('suffixes by exchange and upper-cases', () => {
    expect(toYahooSymbol('reliance', 'NSE')).toBe('RELIANCE.NS');
    expect(toYahooSymbol('RELIANCE', 'BSE')).toBe('RELIANCE.BO');
  });
});

describe('parseYahooChart', () => {
  it('turns the chart meta into a Quote in paise with the exchange timestamp', () => {
    const q = parseYahooChart(reliance, 'RELIANCE', 'NSE')!;
    expect(q).toMatchObject({ symbol: 'RELIANCE', exchange: 'NSE', source: 'yahoo' });
    expect(q.ltpPaise).toBe(125_310); // 1253.0999755859375 → ₹1,253.10
    expect(q.prevClosePaise).toBe(123_530); // chartPreviousClose 1235.3
    expect(q.dayHighPaise).toBe(125_500);
    expect(q.dayLowPaise).toBe(124_200);
    expect(q.dayOpenPaise).toBe(124_300); // regularMarketOpen is null; falls back to the first candle's open
    expect(q.volume).toBe(3_770_649);
    expect(q.quoteTime.toISOString()).toBe('2026-09-16T05:40:53.000Z'); // 11:10:53 IST — regularMarketTime, not fetch time
  });

  it('is honest about age: a quote fetched later is that much older', () => {
    const q = parseYahooChart(reliance, 'RELIANCE', 'NSE')!;
    expect(quoteAgeSeconds(q, new Date('2026-09-16T05:55:53.000Z'))).toBe(900); // 15 minutes
  });

  it('returns null for Yahoo\'s not-found shape and for junk', () => {
    expect(parseYahooChart(notFound, 'NOPE12345', 'NSE')).toBeNull();
    expect(parseYahooChart({}, 'X', 'NSE')).toBeNull();
    expect(parseYahooChart(null, 'X', 'NSE')).toBeNull();
    expect(parseYahooChart({ chart: { result: [{ meta: { regularMarketPrice: 0, regularMarketTime: 1 } }] } }, 'X', 'NSE')).toBeNull();
  });

  it('refuses a non-INR instrument — a wrong suffix must not price a US ticker as rupees', () => {
    expect(parseYahooChart({ chart: { result: [{ meta: { currency: 'USD', regularMarketPrice: 10, regularMarketTime: 1_789_537_253 } }] } }, 'X', 'NSE')).toBeNull();
  });
});

describe('YahooProvider', () => {
  const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  it('fetches the encoded .NS/.BO symbol and parses the response', async () => {
    const fetchImpl = vi.fn((url: string | URL | Request) => {
      expect(String(url)).toBe('https://query1.finance.yahoo.com/v8/finance/chart/M%26M.BO?range=1d&interval=1d');
      return ok(reliance);
    }) as unknown as typeof fetch;
    const q = await new YahooProvider({ fetch: fetchImpl }).getQuote('M&M', 'BSE');
    expect(q?.symbol).toBe('M&M');
    expect(q?.exchange).toBe('BSE');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('returns null on HTTP errors and on network failure — never throws into a page render', async () => {
    const p404 = new YahooProvider({ fetch: (() => Promise.resolve(new Response('', { status: 404 }))) as unknown as typeof fetch });
    expect(await p404.getQuote('NOPE')).toBeNull();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pFail = new YahooProvider({ fetch: (() => Promise.reject(new Error('ECONNRESET'))) as unknown as typeof fetch });
    expect(await pFail.getQuote('RELIANCE')).toBeNull();
    spy.mockRestore();
  });

  it('a failed events call throws — "no events today" and "could not ask" must never look the same to the once-a-day memo', async () => {
    const p429 = new YahooProvider({ fetch: (() => Promise.resolve(new Response('', { status: 429 }))) as unknown as typeof fetch });
    await expect(p429.getCorporateEvents('RELIANCE', 'NSE')).rejects.toThrow(/HTTP 429/);
    const pFail = new YahooProvider({ fetch: (() => Promise.reject(new Error('ECONNRESET'))) as unknown as typeof fetch });
    await expect(pFail.getCorporateEvents('RELIANCE', 'NSE')).rejects.toThrow(/ECONNRESET/);
  });

  it('getQuotes de-duplicates, keys by upper-cased symbol, and drops misses', async () => {
    const fetchImpl = vi.fn((url: string | URL | Request) =>
      String(url).includes('NOPE') ? Promise.resolve(new Response('', { status: 404 })) : ok(reliance),
    ) as unknown as typeof fetch;
    const map = await new YahooProvider({ fetch: fetchImpl }).getQuotes(['reliance', 'RELIANCE', 'NOPE']);
    expect([...map.keys()]).toEqual(['RELIANCE']);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
