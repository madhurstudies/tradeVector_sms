import { beforeAll, describe, expect, it } from 'vitest';

import type { Exchange } from '@/lib/charges/types';
import type { Candle, Quote, QuoteProvider } from '@/lib/market/provider';
import { paise } from '@/lib/money';
import { HAS_TEST_DB, resetTestDb } from './helpers';

/** Behaves like Yahoo (name 'yahoo' → cached) but is scripted. */
class ScriptedProvider implements QuoteProvider {
  readonly name = 'yahoo';
  calls: Array<{ symbols: string[]; exchange: Exchange }> = [];
  constructor(public prices: Record<string, number | null>, private quoteTime: Date) {}
  async getQuote(symbol: string, exchange: Exchange = 'NSE'): Promise<Quote | null> {
    const p = this.prices[`${symbol}:${exchange}`];
    if (p === undefined || p === null) return null;
    return { symbol, exchange, ltpPaise: paise(p), prevClosePaise: paise(p - 100), dayOpenPaise: null, dayHighPaise: null, dayLowPaise: null, volume: 10, quoteTime: this.quoteTime, source: 'yahoo' };
  }
  async getQuotes(symbols: string[], exchange: Exchange = 'NSE'): Promise<Map<string, Quote>> {
    this.calls.push({ symbols, exchange });
    const out = new Map<string, Quote>();
    for (const s of symbols) { const q = await this.getQuote(s, exchange); if (q) out.set(s.toUpperCase(), q); }
    return out;
  }
  async getCandles(): Promise<Candle[]> { return []; }
}

describe.skipIf(!HAS_TEST_DB)('getQuotesFor — the price_cache layer', () => {
  let ids: Record<string, number>;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { instruments } = await import('@/lib/db/schema');
    const { upsertInstruments } = await import('@/lib/db/queries/instruments');
    await upsertInstruments([{ symbol: 'RELIANCE', exchange: 'BSE', yahooSymbol: 'RELIANCE.BO', isin: 'INE002A01018', companyName: 'Reliance Industries Ltd', series: 'A', lotSize: 1 }], new Date('2026-09-16T04:00:00Z'));
    const rows = await db.select({ id: instruments.id, symbol: instruments.symbol, exchange: instruments.exchange }).from(instruments);
    ids = Object.fromEntries(rows.map((r) => [`${r.symbol}:${r.exchange}`, r.id]));
  }, 90_000);

  it('fetches misses, groups by exchange, serves cache while fresh, refetches when stale, keeps a stale row on failure', async () => {
    const { getQuotesFor } = await import('@/lib/market/quotes');
    const { db } = await import('@/lib/db');
    const { priceCache } = await import('@/lib/db/schema');

    const t0 = new Date('2026-09-16T05:00:00Z');
    const quoteTime = new Date('2026-09-16T04:45:00Z'); // 15 min behind, as Yahoo is
    const provider = new ScriptedProvider({ 'RELIANCE:NSE': 125_310, 'RELIANCE:BSE': 125_400, 'TCS:NSE': 412_000 }, quoteTime);
    const targets = [
      { id: ids['RELIANCE:NSE']!, symbol: 'RELIANCE', exchange: 'NSE' as const },
      { id: ids['RELIANCE:BSE']!, symbol: 'RELIANCE', exchange: 'BSE' as const },
      { id: ids['TCS:NSE']!, symbol: 'TCS', exchange: 'NSE' as const },
      { id: ids['INFY:NSE']!, symbol: 'INFY', exchange: 'NSE' as const }, // provider has no price
    ];

    // Cold: everything fetched, one call per exchange, misses absent.
    const first = await getQuotesFor(targets, { provider, now: t0, marketOpen: true });
    expect(first.size).toBe(3);
    expect(first.get(ids['RELIANCE:BSE']!)?.ltpPaise).toBe(125_400);
    expect(first.get(ids['RELIANCE:NSE']!)?.quoteTime.toISOString()).toBe(quoteTime.toISOString());
    expect(provider.calls.map((c) => c.exchange).sort()).toEqual(['BSE', 'NSE']);
    expect(await db.select().from(priceCache)).toHaveLength(3);

    // Warm, inside the 5 s session TTL: served from the table, no provider call.
    const { CACHE_TTL_OPEN_MS } = await import('@/lib/market/quotes');
    provider.calls = [];
    const second = await getQuotesFor(targets.slice(0, 3), { provider, now: new Date(t0.getTime() + CACHE_TTL_OPEN_MS - 1_000), marketOpen: true });
    expect(second.size).toBe(3);
    expect(second.get(ids['TCS:NSE']!)?.source).toBe('yahoo');
    expect(second.get(ids['TCS:NSE']!)?.quoteTime.toISOString()).toBe(quoteTime.toISOString()); // the SOURCE time survives the cache
    expect(provider.calls).toHaveLength(0);

    // Stale, past the TTL, price moved: refetched and rewritten.
    provider.prices['TCS:NSE'] = 413_000;
    const t2 = new Date(t0.getTime() + 90_000);
    const third = await getQuotesFor([targets[2]!], { provider, now: t2, marketOpen: true });
    expect(third.get(ids['TCS:NSE']!)?.ltpPaise).toBe(413_000);
    expect(provider.calls).toHaveLength(1);
    const [tcsRow] = await db.select().from(priceCache).where((await import('drizzle-orm')).eq(priceCache.instrumentId, ids['TCS:NSE']!));
    expect(tcsRow!.fetchedAt.toISOString()).toBe(t2.toISOString());

    // Yahoo down for TCS: the stale row is returned, with its old timestamp, rather than nothing.
    provider.prices['TCS:NSE'] = null;
    const fourth = await getQuotesFor([targets[2]!], { provider, now: new Date(t2.getTime() + 120_000), marketOpen: true });
    expect(fourth.get(ids['TCS:NSE']!)?.ltpPaise).toBe(413_000);

    // Closed market: the same row is fresh for hours.
    provider.calls = [];
    const fifth = await getQuotesFor([targets[2]!], { provider, now: new Date(t2.getTime() + 3 * 60 * 60 * 1000), marketOpen: false });
    expect(fifth.size).toBe(1);
    expect(provider.calls).toHaveLength(0);
  });

  it('bypasses the cache for a non-yahoo (fixture) provider', async () => {
    const { getQuotesFor } = await import('@/lib/market/quotes');
    const fixture = new ScriptedProvider({ 'SBIN:NSE': 81_000 }, new Date('2026-09-16T04:45:00Z'));
    Object.defineProperty(fixture, 'name', { value: 'fixture' });
    const map = await getQuotesFor([{ id: ids['SBIN:NSE']!, symbol: 'SBIN', exchange: 'NSE' }], { provider: fixture, now: new Date(), marketOpen: true });
    expect(map.get(ids['SBIN:NSE']!)?.ltpPaise).toBe(81_000);
    const { db } = await import('@/lib/db');
    const { priceCache } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    expect(await db.select().from(priceCache).where(eq(priceCache.instrumentId, ids['SBIN:NSE']!))).toHaveLength(0);
  });
});
