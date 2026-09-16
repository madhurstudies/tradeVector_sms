'use server';

/**
 * Watchlist server functions. Every mutation revalidates the page; the
 * search is a read the client calls as the user types.
 */

import { revalidatePath } from 'next/cache';

import { requireUser } from '@/lib/auth/session';
import { searchInstruments } from '@/lib/db/queries/instruments';
import { addToWatchlist, moveWatchlistItem, removeFromWatchlist } from '@/lib/db/queries/watchlist';

export interface SearchHit {
  id: number;
  symbol: string;
  exchange: string;
  companyName: string;
  series: string | null;
  cnc: boolean;
  mis: boolean;
  reason: string | null;
}

export async function searchAction(query: string): Promise<SearchHit[]> {
  await requireUser();
  const q = String(query ?? '').slice(0, 40);
  if (q.trim().length < 1) return [];
  const hits = await searchInstruments(q, 12);
  return hits.map((h) => ({
    id: h.id,
    symbol: h.symbol,
    exchange: h.exchange,
    companyName: h.companyName,
    series: h.series,
    cnc: h.tradeable.cnc,
    mis: h.tradeable.mis,
    reason: h.tradeable.reason,
  }));
}

export async function addToWatchlistAction(instrumentId: number): Promise<{ ok: boolean; message?: string }> {
  const user = await requireUser();
  try {
    const r = await addToWatchlist(user.id, Number(instrumentId));
    revalidatePath('/watchlist');
    return { ok: true, message: r.added ? undefined : 'Already on your watchlist' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Could not add' };
  }
}

export async function removeFromWatchlistAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await removeFromWatchlist(user.id, Number(formData.get('itemId')));
  revalidatePath('/watchlist');
}

export async function moveWatchlistItemAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const direction = formData.get('direction') === 'up' ? 'up' : 'down';
  await moveWatchlistItem(user.id, Number(formData.get('itemId')), direction);
  revalidatePath('/watchlist');
}
