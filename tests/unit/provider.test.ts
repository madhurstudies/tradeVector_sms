import { describe, expect, it } from 'vitest';

import { FixtureProvider } from '@/lib/market/fixture-provider';
import { quoteAgeSeconds, type Quote } from '@/lib/market/provider';
import { paise } from '@/lib/money';

function quote(overrides: Partial<Quote> = {}): Quote {
  return {
    symbol: 'RELIANCE',
    exchange: 'NSE',
    ltpPaise: paise(125750),
    prevClosePaise: paise(125220),
    dayOpenPaise: paise(125300),
    dayHighPaise: paise(126100),
    dayLowPaise: paise(124900),
    volume: 4_821_233,
    quoteTime: new Date('2026-09-15T08:48:03Z'), // 14:18:03 IST
    source: 'fixture',
    ...overrides,
  };
}

describe('FixtureProvider', () => {
  it('returns a stored quote, case-insensitively', async () => {
    const provider = new FixtureProvider();
    provider.setQuote('RELIANCE', quote());

    expect(await provider.getQuote('reliance')).not.toBeNull();
    expect((await provider.getQuote('RELIANCE'))?.ltpPaise).toBe(125750);
  });

  it('returns null for an unknown symbol rather than inventing a price', async () => {
    expect(await new FixtureProvider().getQuote('NOSUCH')).toBeNull();
  });

  it('returns only the symbols it knows in a batch', async () => {
    const provider = new FixtureProvider();
    provider.setQuote('TCS', quote({ symbol: 'TCS' }));

    const result = await provider.getQuotes(['TCS', 'INFY']);
    expect(result.size).toBe(1);
    expect(result.has('TCS')).toBe(true);
  });
});

describe('quoteAgeSeconds', () => {
  it('measures staleness against the source timestamp, not the fetch time', () => {
    const now = new Date('2026-09-15T09:03:03Z'); // 15 minutes later
    expect(quoteAgeSeconds(quote(), now)).toBe(900);
  });

  it('never reports a negative age when a source clock runs ahead', () => {
    const now = new Date('2026-09-15T08:47:00Z');
    expect(quoteAgeSeconds(quote(), now)).toBe(0);
  });
});
