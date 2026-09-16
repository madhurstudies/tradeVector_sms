/**
 * Seed the development database (Appendix D §D.6).
 *
 * One implementation shared by `npm run db:seed` and the dev tools' "reset"
 * action, so the two can never drift. Every row it writes sets
 * `is_seed_data = true`, so a single query finds and removes anything that
 * ever leaks into production. Deterministic: same input, same output.
 *
 * Callers are responsible for `assertNotProductionDb()` — it is a separate
 * step so the CLI can print a clear message before touching anything.
 */

import { eq, inArray } from 'drizzle-orm';

import { hashPassword } from '@/lib/auth/password';
import { db } from '@/lib/db';
import { deposit } from '@/lib/db/queries/funds';
import { createUser } from '@/lib/db/queries/users';
import {
  chargeBreakdowns,
  chargeProfiles,
  instruments,
  trades,
  users,
  watchlistItems,
  watchlists,
} from '@/lib/db/schema';
import { SEED_INSTRUMENTS, SEED_PASSWORD, SEED_USERS } from '@/lib/db/seed-data';
import { invalidateMarketClock } from '@/lib/market';
import { syncHolidays } from '@/lib/market/holidays';
import { rupeesToPaise } from '@/lib/money';
import { clock } from '@/lib/time';

export interface SeedReport {
  holidays: number;
  instruments: number;
  users: Array<{ email: string; note: string }>;
}

/**
 * Delete every seeded row. Cascades handle the children, except the one
 * table that deliberately has none: `charge_breakdowns` → `trades`, so a
 * seed user who has traded is cleared snapshot-first.
 */
export async function wipeSeedData(): Promise<void> {
  const seedUsers = db.select({ id: users.id }).from(users).where(eq(users.isSeedData, true));
  const seedTrades = db.select({ id: trades.id }).from(trades).where(inArray(trades.userId, seedUsers));
  await db.delete(chargeBreakdowns).where(inArray(chargeBreakdowns.tradeId, seedTrades));
  await db.delete(users).where(eq(users.isSeedData, true));
  await db.delete(instruments).where(eq(instruments.isSeedData, true));
  await db.delete(chargeProfiles).where(eq(chargeProfiles.isSeedData, true));
}

async function seedHolidays(): Promise<number> {
  const report = await syncHolidays();
  invalidateMarketClock();
  return report.upserted;
}

async function seedInstruments(): Promise<number> {
  await db
    .insert(instruments)
    .values(
      SEED_INSTRUMENTS.map((i) => ({
        symbol: i.symbol,
        exchange: 'NSE',
        yahooSymbol: `${i.symbol}.NS`,
        isin: i.isin,
        companyName: i.companyName,
        series: 'EQ',
        isSeedData: true,
        updatedAt: clock.now(),
      })),
    )
    .onConflictDoNothing();
  return SEED_INSTRUMENTS.length;
}

async function seedUsers(): Promise<SeedReport['users']> {
  const passwordHash = await hashPassword(SEED_PASSWORD);

  const [firstInstrument] = await db
    .select({ id: instruments.id })
    .from(instruments)
    .where(eq(instruments.symbol, 'RELIANCE'))
    .limit(1);

  const report: SeedReport['users'] = [];

  for (const spec of SEED_USERS) {
    const user = await createUser({
      email: spec.email,
      displayName: spec.displayName,
      passwordHash,
      isSeedData: true,
    });

    if (spec.depositRupees > 0) {
      await deposit({
        userId: user.id,
        amountPaise: rupeesToPaise(spec.depositRupees),
        note: 'Opening virtual balance (seed)',
        isSeedData: true,
      });
    }

    // Give the default watchlist one instrument so it is not an empty shell.
    if (firstInstrument) {
      const [list] = await db
        .select({ id: watchlists.id })
        .from(watchlists)
        .where(eq(watchlists.userId, user.id))
        .limit(1);

      if (list) {
        await db
          .insert(watchlistItems)
          .values({
            watchlistId: list.id,
            instrumentId: firstInstrument.id,
            sortOrder: 0,
            isSeedData: true,
            addedAt: clock.now(),
          })
          .onConflictDoNothing();
      }
    }

    report.push({ email: spec.email, note: spec.note });
  }

  return report;
}

/** Wipe and re-seed. Idempotent: running twice gives the same world. */
export async function seedDatabase(): Promise<SeedReport> {
  await wipeSeedData();
  const holidays = await seedHolidays();
  const instrumentCount = await seedInstruments();
  const seededUsers = await seedUsers();
  return { holidays, instruments: instrumentCount, users: seededUsers };
}
