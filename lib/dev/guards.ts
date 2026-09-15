/**
 * The two guard rails every dev-tools entry point passes through.
 *
 * `assertDevTools()` is the gate on the UI and the JSON API. Vercel runs
 * `NODE_ENV=production` for BOTH production and preview deployments, so the
 * tools are hard-off everywhere except `next dev` on a laptop.
 *
 * `assertNotProductionDb()` is the gate on anything that writes to the
 * database. It is the same check the seed script has always had, extracted so
 * the dev UI's "reset" button and `npm run db:seed` cannot drift apart.
 */

import { eq, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { env } from '@/lib/env';

export class DevToolsDisabledError extends Error {
  constructor() {
    super('Dev tools are disabled outside development.');
    this.name = 'DevToolsDisabledError';
  }
}

export function devToolsEnabled(): boolean {
  return !env.isProduction;
}

/** Throws unless running under `next dev` (or the test runner). */
export function assertDevTools(): void {
  if (!devToolsEnabled()) throw new DevToolsDisabledError();
}

/**
 * Refuse to write seed data anywhere that might be a real record.
 *
 * Neon connection strings never contain the branch name, so the URL check is
 * weak on its own. The reliable signal is the data: a database holding any
 * user that was NOT created by the seed is somebody's real record. That does
 * mean registering a real account on your local dev branch blocks reseeding —
 * the error says how to proceed.
 */
export async function assertNotProductionDb(): Promise<void> {
  const url = env.DATABASE_URL;
  if (/\bprod(uction)?\b/i.test(url)) {
    throw new Error('Refusing: DATABASE_URL looks like production.');
  }
  if (env.isProduction) {
    throw new Error('Refusing: NODE_ENV=production.');
  }

  const [real] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.isSeedData, false));

  const n = real?.n ?? 0;
  if (n > 0) {
    throw new Error(
      `Refusing: this database holds ${n} non-seed user(s), which makes it look like a real ` +
        `record. If this is your dev branch and you registered an account by hand to test the ` +
        `form, delete that row (or point DATABASE_URL at a fresh Neon branch) and try again.`,
    );
  }
}
