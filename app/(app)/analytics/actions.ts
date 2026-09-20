'use server';

import { revalidatePath } from 'next/cache';

import { refreshAnalytics } from '@/lib/analytics/cache';
import { requireUser } from '@/lib/auth/session';
import { getMarketClock } from '@/lib/market';

/** "Recompute" on the Analytics page. The cache also refreshes itself after every close. */
export async function recomputeAnalyticsAction(): Promise<void> {
  const user = await requireUser();
  const marketClock = await getMarketClock();
  await refreshAnalytics(user.id, marketClock.now());
  revalidatePath('/analytics');
}
