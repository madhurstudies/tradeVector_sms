/**
 * Integration-test harness.
 *
 * These tests need a real Postgres. Set TEST_DATABASE_URL to your Neon `test`
 * branch — the URL must contain "test", which `lib/db/index.ts` enforces so a
 * suite can never truncate the real trading record.
 *
 * Without TEST_DATABASE_URL the whole file skips, which keeps `npm run verify`
 * offline and under ten seconds (CLAUDE.md) and keeps CI free of secrets.
 */

import { sql } from 'drizzle-orm';

export const HAS_TEST_DB = Boolean(process.env.TEST_DATABASE_URL);

/** Tables wiped between tests, in dependency order (children first). */
const TABLES = [
  'analytics_cache',
  'daily_snapshots',
  'journal_entries',
  'watchlist_items',
  'watchlists',
  'charge_breakdowns',
  'order_modifications',
  'trades',
  'positions',
  'orders',
  'ledger_entries',
  'fund_transactions',
  'charge_profiles',
  'users',
] as const;

export async function resetTestDb(): Promise<void> {
  const { db } = await import('@/lib/db');
  await db.execute(sql.raw(`TRUNCATE TABLE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`));
}
