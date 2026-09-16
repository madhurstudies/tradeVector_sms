import { beforeAll, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

describe.skipIf(!HAS_TEST_DB)('watchlist', () => {
  let userId: string;
  let otherId: string;
  let ids: Record<string, number>;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { instruments, users } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'empty@local'));
    const [o] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'funded@local'));
    userId = u!.id;
    otherId = o!.id;
    const rows = await db.select({ id: instruments.id, symbol: instruments.symbol }).from(instruments).where(eq(instruments.exchange, 'NSE'));
    ids = Object.fromEntries(rows.map((r) => [r.symbol, r.id]));
  }, 45_000);

  it('adds (idempotently), orders, moves, and removes — scoped to the owner', async () => {
    const { addToWatchlist, listWatchlistItems, moveWatchlistItem, removeFromWatchlist, watchedInstrumentIds } = await import('@/lib/db/queries/watchlist');

    // The seed gives every user RELIANCE already.
    const start = await listWatchlistItems(userId);
    expect(start.map((i) => i.instrument.symbol)).toEqual(['RELIANCE']);

    expect(await addToWatchlist(userId, ids['TCS']!)).toEqual({ added: true });
    expect(await addToWatchlist(userId, ids['INFY']!)).toEqual({ added: true });
    expect(await addToWatchlist(userId, ids['TCS']!)).toEqual({ added: false }); // already there
    expect((await listWatchlistItems(userId)).map((i) => i.instrument.symbol)).toEqual(['RELIANCE', 'TCS', 'INFY']);
    expect(await watchedInstrumentIds(userId)).toEqual(new Set([ids['RELIANCE'], ids['TCS'], ids['INFY']]));

    const items = await listWatchlistItems(userId);
    await moveWatchlistItem(userId, items[2]!.itemId, 'up');
    expect((await listWatchlistItems(userId)).map((i) => i.instrument.symbol)).toEqual(['RELIANCE', 'INFY', 'TCS']);
    await moveWatchlistItem(userId, items[0]!.itemId, 'up'); // already first: no-op
    expect((await listWatchlistItems(userId)).map((i) => i.instrument.symbol)).toEqual(['RELIANCE', 'INFY', 'TCS']);

    // Another user's item id cannot be removed through this user.
    const otherItems = await listWatchlistItems(otherId);
    expect(await removeFromWatchlist(userId, otherItems[0]!.itemId)).toEqual({ removed: false });
    expect((await listWatchlistItems(otherId)).length).toBe(otherItems.length);

    const mine = await listWatchlistItems(userId);
    expect(await removeFromWatchlist(userId, mine[1]!.itemId)).toEqual({ removed: true });
    expect((await listWatchlistItems(userId)).map((i) => i.instrument.symbol)).toEqual(['RELIANCE', 'TCS']);

    // Tradeability rides along.
    expect((await listWatchlistItems(userId))[0]!.tradeable).toEqual({ cnc: true, mis: true, reason: null });

    await expect(addToWatchlist(userId, 999_999)).rejects.toThrow(/does not exist/);
  });
});
