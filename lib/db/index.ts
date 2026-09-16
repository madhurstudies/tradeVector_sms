/**
 * The database connection.
 *
 * One driver (postgres.js) for every environment — local dev, Vercel serverless,
 * GitHub Actions job scripts, and the test suite. Transactions work everywhere,
 * which matters because order placement (Charter §5) has to be atomic:
 * debit funds → create order → create trade → create position → write ledger.
 */

import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { env } from '@/lib/env';
import * as schema from './schema';

// ── Guard rail 3: a test run must never touch a non-test database ──
// Cheap insurance against the worst possible accident: a suite calling
// TRUNCATE on the real trade history (Appendix D §D.5).
if (env.isTest && !/test/i.test(env.DATABASE_URL)) {
  throw new Error(
    'FATAL: test run pointed at a database whose URL does not contain "test". Aborting.',
  );
}

declare global {
  // `var` is required for a global augmentation; `let`/`const` do not apply.
  var __tvSql: ReturnType<typeof postgres> | undefined;
}

function createClient() {
  return postgres(env.DATABASE_URL, {
    // Serverless: one connection per invocation, closed promptly. The Neon
    // pooler (the `-pooler` host) multiplexes these, so this does not starve.
    max: env.isProduction ? 1 : 5,
    idle_timeout: 20,
    connect_timeout: 15,
    prepare: false, // required when connecting through PgBouncer
    onnotice: () => {}, // Neon emits notices on every cold start; they are noise
  });
}

/**
 * Reuse the client across hot reloads in dev. Without this, every edit opens a
 * new pool and you exhaust Neon's connection limit in an afternoon.
 */
const sql = globalThis.__tvSql ?? createClient();
if (!env.isProduction) globalThis.__tvSql = sql;

export const db = drizzle(sql, { schema, casing: 'snake_case' });
export { sql };
export type Db = typeof db;
/** A transaction handle; what `db.transaction` gives its callback. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** For query functions that run either standalone or inside a caller's transaction. */
export type DbOrTx = Db | Tx;

/** Close the pool. For job scripts and test teardown only. */
export async function closeDb(): Promise<void> {
  await sql.end({ timeout: 5 });
}
