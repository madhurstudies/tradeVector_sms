/**
 * Weekly storage housekeeping for the 0.5 GB Neon Free cap.
 *
 * Exceeding the cap makes WRITES FAIL — so this reports the real numbers before
 * that becomes a surprise, and prunes the only table that grows without bound
 * for reasons unrelated to your trading.
 *
 * What actually consumes space, in order:
 *   1. `instruments` — the full NSE + BSE master, ~7,000 rows. Bounded.
 *   2. `price_cache` — one row per instrument you have ever quoted. Bounded,
 *      but it accumulates rows for instruments you looked at once and forgot.
 *   3. `trades` / `orders` / `ledger_entries` — a few hundred bytes per row.
 *      Twenty trades a month is well under a megabyte a year.
 *
 * Runs Sundays via GitHub Actions.
 */

// .env files are loaded by lib/env.ts, which every import path here reaches.

import { lt, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { priceCache } from '@/lib/db/schema';
import { syncHolidays } from '@/lib/market/holidays';
import { clock } from '@/lib/time';
import { runJob } from './_runner';

/** Quotes older than this are stale beyond any use and are re-fetched on demand. */
const PRICE_CACHE_TTL_DAYS = 30;

/** Warn loudly above this fraction of the 0.5 GB Free-plan cap. */
const STORAGE_WARN_FRACTION = 0.7;
const FREE_PLAN_BYTES = 0.5 * 1024 ** 3;

await runJob('housekeeping', async ({ log }) => {
  // Reference data first: the holiday table must equal the version-controlled
  // list, or MarketClock lies about trading days. Idempotent.
  const holidays = await syncHolidays();
  log(`holidays ${holidays.year}: ${holidays.upserted} synced, ${holidays.removed} stale removed`);

  const cutoff = new Date(clock.now().getTime() - PRICE_CACHE_TTL_DAYS * 86_400_000);

  const pruned = await db.delete(priceCache).where(lt(priceCache.fetchedAt, cutoff)).returning({
    instrumentId: priceCache.instrumentId,
  });

  log(`pruned ${pruned.length} price_cache rows older than ${PRICE_CACHE_TTL_DAYS} days`);

  // Per-table sizes, largest first. Raw SQL is permitted here — it is an
  // analytics/introspection query, not application logic.
  const tableSizes = await db.execute<{ table_name: string; bytes: string; pretty: string }>(sql`
    SELECT
      c.relname                            AS table_name,
      pg_total_relation_size(c.oid)::text  AS bytes,
      pg_size_pretty(pg_total_relation_size(c.oid)) AS pretty
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY pg_total_relation_size(c.oid) DESC
    LIMIT 12
  `);

  const [dbSize] = await db.execute<{ bytes: string; pretty: string }>(sql`
    SELECT pg_database_size(current_database())::text AS bytes,
           pg_size_pretty(pg_database_size(current_database())) AS pretty
  `);

  log('table sizes:');
  for (const row of tableSizes) {
    log(`  ${row.table_name.padEnd(22)} ${row.pretty}`);
  }

  const usedBytes = Number(dbSize?.bytes ?? 0);
  const fraction = usedBytes / FREE_PLAN_BYTES;
  const pct = (fraction * 100).toFixed(1);

  log(`database total: ${dbSize?.pretty ?? 'unknown'} — ${pct}% of the 0.5 GB Free cap`);

  if (fraction > STORAGE_WARN_FRACTION) {
    // Writes start failing at the cap, so this needs to be impossible to miss
    // in the Actions log.
    log(`⚠ OVER ${STORAGE_WARN_FRACTION * 100}% OF THE STORAGE CAP.`);
    log('⚠ Writes fail once the cap is reached. See docs/deployment.md §5.');
  }

  return { detail: `pruned ${pruned.length} cached quotes; database at ${pct}% of cap` };
});
