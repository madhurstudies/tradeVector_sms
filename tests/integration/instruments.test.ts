import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

const fixture = (name: string) => readFileSync(join(process.cwd(), 'tests/fixtures/instruments', name), 'utf8');

describe.skipIf(!HAS_TEST_DB)('instrument master in the database', () => {
  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
  }, 45_000);

  it('upserts both exchanges, keeps ids stable on re-run, deactivates what left, and searches by prefix', async () => {
    const { db } = await import('@/lib/db');
    const { instruments } = await import('@/lib/db/schema');
    const { eq, and } = await import('drizzle-orm');
    const { parseBseScripList, parseNseEquityList } = await import('@/lib/market/instrument-master');
    const { countInstruments, deactivateMissing, getInstrumentById, searchInstruments, upsertInstruments } = await import('@/lib/db/queries/instruments');

    const nse = parseNseEquityList(fixture('nse-equity-l-excerpt.csv'));
    const bse = parseBseScripList(fixture('bse-scrips-excerpt.json'));
    const now = new Date('2026-09-16T04:00:00Z');

    // The seed already holds RELIANCE/NSE as seed data; the sync must adopt it, not duplicate it.
    const [seeded] = await db.select({ id: instruments.id }).from(instruments).where(and(eq(instruments.symbol, 'RELIANCE'), eq(instruments.exchange, 'NSE')));
    expect(seeded).toBeDefined();

    await upsertInstruments([...nse, ...bse], now);
    const [afterFirst] = await db.select().from(instruments).where(and(eq(instruments.symbol, 'RELIANCE'), eq(instruments.exchange, 'NSE')));
    expect(afterFirst!.id).toBe(seeded!.id);
    expect(afterFirst!.isSeedData).toBe(false);
    expect(afterFirst!.companyName).toBe('Reliance Industries Limited');

    // Same ticker on both exchanges, same ISIN, two rows.
    const both = await db.select().from(instruments).where(eq(instruments.symbol, 'RELIANCE'));
    expect(both.map((r) => r.exchange).sort()).toEqual(['BSE', 'NSE']);
    expect(new Set(both.map((r) => r.isin)).size).toBe(1);

    // Idempotent.
    await upsertInstruments([...nse, ...bse], now);
    const [afterSecond] = await db.select().from(instruments).where(and(eq(instruments.symbol, 'RELIANCE'), eq(instruments.exchange, 'NSE')));
    expect(afterSecond!.id).toBe(seeded!.id);

    // A delisting: TCS drops off the NSE list → inactive, dated, still present.
    const gone = await deactivateMissing('NSE', nse.filter((r) => r.symbol !== 'TCS').map((r) => r.symbol), '2026-09-16');
    const [tcs] = await db.select().from(instruments).where(and(eq(instruments.symbol, 'TCS'), eq(instruments.exchange, 'NSE')));
    expect(tcs!.isActive).toBe(false);
    expect(tcs!.delistedOn).toBe('2026-09-16');
    // Seed instruments not in the fixture were deactivated too — that is the contract (see `gone`).
    expect(gone).toBeGreaterThanOrEqual(1);

    // Refusal to wipe an exchange on an empty list.
    await expect(deactivateMissing('BSE', [], '2026-09-16')).rejects.toThrow(/empty list/);

    // Search: prefix on the ticker beats a name match; NSE before BSE; inactive hidden.
    const hits = await searchInstruments('rel');
    expect(hits[0]).toMatchObject({ symbol: 'RELIANCE', exchange: 'NSE' });
    expect(hits[1]).toMatchObject({ symbol: 'RELIANCE', exchange: 'BSE' });
    expect((await searchInstruments('tcs')).filter((h) => h.exchange === 'NSE')).toHaveLength(0);
    expect((await searchInstruments('tcs'))[0]).toMatchObject({ symbol: 'TCS', exchange: 'BSE', tradeable: { cnc: true, mis: true } });
    const byName = await searchInstruments('mahindra');
    expect(byName.map((h) => `${h.symbol}/${h.exchange}`)).toEqual(['M&M/NSE', 'M&M/BSE']);
    expect(await searchInstruments('   ')).toEqual([]);
    expect(await searchInstruments('%')).toEqual([]);

    // Tradeability travels with the row.
    const t2t = (await searchInstruments('AMBALALSA'))[0]!;
    expect(t2t.tradeable).toMatchObject({ cnc: true, mis: false });
    const byId = await getInstrumentById(t2t.id);
    expect(byId?.tradeable.reason).toMatch(/trade-for-trade/);

    const counts = await countInstruments();
    expect(counts.find((c) => c.exchange === 'BSE')?.active).toBe(bse.length);
  });
});
