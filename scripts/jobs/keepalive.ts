/**
 * Wake the Neon compute shortly before the market opens.
 *
 * This is NOT an attempt to keep the database permanently warm — that is both
 * impossible and self-defeating on Neon's Free plan:
 *
 *   • Scale-to-zero after 5 minutes idle cannot be disabled on Free.
 *   • The plan allows 100 CU-hours/month. Running the smallest compute (0.25 CU)
 *     around the clock costs 0.25 × 730 ≈ 182 CU-hours, which exhausts the
 *     month's budget in about 16 days and then suspends the compute entirely.
 *
 * So the goal is narrower and achievable: make sure the compute is already awake
 * at the moment you actually start trading, so your first page load of the day
 * does not pay the cold-start.
 *
 * Runs weekdays at 09:05 IST via GitHub Actions.
 */

// .env files are loaded by lib/env.ts, which every import path here reaches.

import { sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { clock } from '@/lib/time';
import { getMarketClock } from '@/lib/market';
import { runJob } from './_runner';

await runJob('keepalive', async ({ log }) => {
  const marketClock = await getMarketClock();

  if (!marketClock.isTradingDay()) {
    // Nothing opens today; waking the compute would just spend CU-hours.
    return { detail: 'not a trading day — skipped', transient: true };
  }

  const startedAt = performance.now();
  await db.execute(sql`select 1`);
  const coldStartMs = Math.round(performance.now() - startedAt);

  log(`compute responded in ${coldStartMs} ms at ${clock.now().toISOString()}`);

  return {
    detail: `woke compute in ${coldStartMs} ms`,
    // Re-running should re-wake, so this never records as "already done".
    transient: true,
  };
});
