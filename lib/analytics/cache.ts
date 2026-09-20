/**
 * `analytics_cache`: one JSON payload per trader, rewritten whenever a
 * position closes (the trade action, the automation) and on demand from the
 * Analytics page. The page reads the row; it never aggregates on request
 * (CLAUDE.md). A missing row — a trader who has never had a close since
 * this shipped — is computed once and stored.
 */

import { eq } from 'drizzle-orm';

import { db, type Db } from '@/lib/db';
import { analyticsCache } from '@/lib/db/schema';
import { computeAnalytics, type AnalyticsPayload } from './compute';
import { loadClosedTrades } from './load';

export interface CachedAnalytics {
  payload: AnalyticsPayload;
  computedAt: Date;
}

export async function refreshAnalytics(userId: string, now: Date, conn: Db = db): Promise<CachedAnalytics> {
  const payload = computeAnalytics(await loadClosedTrades(userId, conn));
  await conn
    .insert(analyticsCache)
    .values({ userId, computedAt: now, payload: JSON.stringify(payload) })
    .onConflictDoUpdate({ target: analyticsCache.userId, set: { computedAt: now, payload: JSON.stringify(payload) } });
  return { payload, computedAt: now };
}

export async function readAnalytics(userId: string, now: Date, conn: Db = db): Promise<CachedAnalytics> {
  const [row] = await conn.select().from(analyticsCache).where(eq(analyticsCache.userId, userId)).limit(1);
  if (!row) return refreshAnalytics(userId, now, conn);
  try {
    const payload = JSON.parse(row.payload) as AnalyticsPayload;
    if (payload.version !== 1) return refreshAnalytics(userId, now, conn);
    return { payload, computedAt: row.computedAt };
  } catch {
    return refreshAnalytics(userId, now, conn);
  }
}
