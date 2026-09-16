/**
 * One watchlist per user in v0.1 (Charter §13; more lists are month 2).
 * Every user gets "Watchlist 1" at registration (`createUser`), so
 * `getDefaultWatchlist` never has to create one on a read path.
 */

import { and, asc, eq, max } from 'drizzle-orm';

import type { Exchange } from '@/lib/charges/types';
import { db, type Db } from '@/lib/db';
import { instruments, watchlistItems, watchlists, type Instrument } from '@/lib/db/schema';
import { tradeability, type Tradeability } from '@/lib/market/instrument-master';
import { clock } from '@/lib/time';

export interface WatchlistItem {
  itemId: number;
  sortOrder: number;
  instrument: Instrument;
  tradeable: Tradeability;
}

export async function getDefaultWatchlist(userId: string, conn: Db = db) {
  const [list] = await conn
    .select()
    .from(watchlists)
    .where(eq(watchlists.userId, userId))
    .orderBy(asc(watchlists.sortOrder), asc(watchlists.id))
    .limit(1);
  if (!list) throw new Error(`User ${userId} has no watchlist`);
  return list;
}

export async function listWatchlistItems(userId: string, conn: Db = db): Promise<WatchlistItem[]> {
  const list = await getDefaultWatchlist(userId, conn);
  const rows = await conn
    .select({ item: watchlistItems, instrument: instruments })
    .from(watchlistItems)
    .innerJoin(instruments, eq(instruments.id, watchlistItems.instrumentId))
    .where(eq(watchlistItems.watchlistId, list.id))
    .orderBy(asc(watchlistItems.sortOrder), asc(watchlistItems.id));

  return rows.map((r) => ({
    itemId: r.item.id,
    sortOrder: r.item.sortOrder,
    instrument: r.instrument,
    tradeable: tradeability(r.instrument.exchange as Exchange, r.instrument.series ?? ''),
  }));
}

/** Append to the end. Adding a scrip that is already there is a no-op, not an error. */
export async function addToWatchlist(userId: string, instrumentId: number, conn: Db = db): Promise<{ added: boolean }> {
  const list = await getDefaultWatchlist(userId, conn);
  const [instrument] = await conn.select({ id: instruments.id, isActive: instruments.isActive }).from(instruments).where(eq(instruments.id, instrumentId)).limit(1);
  if (!instrument) throw new Error(`Instrument ${instrumentId} does not exist`);
  if (!instrument.isActive) throw new Error('That scrip is no longer listed');

  return conn.transaction(async (tx) => {
    const [agg] = await tx
      .select({ last: max(watchlistItems.sortOrder) })
      .from(watchlistItems)
      .where(eq(watchlistItems.watchlistId, list.id));
    const inserted = await tx
      .insert(watchlistItems)
      .values({ watchlistId: list.id, instrumentId, sortOrder: (agg?.last ?? -1) + 1, addedAt: clock.now() })
      .onConflictDoNothing({ target: [watchlistItems.watchlistId, watchlistItems.instrumentId] })
      .returning({ id: watchlistItems.id });
    return { added: inserted.length > 0 };
  });
}

/** Scoped to the user's own list, so an id from someone else's list removes nothing. */
export async function removeFromWatchlist(userId: string, itemId: number, conn: Db = db): Promise<{ removed: boolean }> {
  const list = await getDefaultWatchlist(userId, conn);
  const gone = await conn
    .delete(watchlistItems)
    .where(and(eq(watchlistItems.id, itemId), eq(watchlistItems.watchlistId, list.id)))
    .returning({ id: watchlistItems.id });
  return { removed: gone.length > 0 };
}

/**
 * Move one item up or down one place. Ids not in the user's list are ignored.
 */
export async function moveWatchlistItem(userId: string, itemId: number, direction: 'up' | 'down', conn: Db = db): Promise<void> {
  const items = await listWatchlistItems(userId, conn);
  const i = items.findIndex((it) => it.itemId === itemId);
  if (i < 0) return;
  const j = direction === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= items.length) return;

  // Re-number the whole list densely after the swap — cheap for a personal list,
  // and it heals any gaps left by removals.
  const order = items.map((it) => it.itemId);
  [order[i], order[j]] = [order[j]!, order[i]!];
  await conn.transaction(async (tx) => {
    for (let k = 0; k < order.length; k++) {
      await tx.update(watchlistItems).set({ sortOrder: k }).where(eq(watchlistItems.id, order[k]!));
    }
  });
}

/** Instruments already on the list, for the search UI to grey out. */
export async function watchedInstrumentIds(userId: string, conn: Db = db): Promise<Set<number>> {
  const list = await getDefaultWatchlist(userId, conn);
  const rows = await conn
    .select({ id: watchlistItems.instrumentId })
    .from(watchlistItems)
    .where(eq(watchlistItems.watchlistId, list.id));
  return new Set(rows.map((r) => r.id));
}
