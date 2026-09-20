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
import { getActiveRates } from '@/lib/charges/profile';
import { getInstrumentById } from '@/lib/db/queries/instruments';
import { DEFAULT_FIXTURE_PRICES, SEED_INSTRUMENTS, SEED_PASSWORD, SEED_TRADE_TIME, SEED_USERS, type SeedPosition, type SeedUser } from '@/lib/db/seed-data';
import { invalidateMarketClock } from '@/lib/market';
import { syncHolidays } from '@/lib/market/holidays';
import { MarketClock } from '@/lib/market/market-clock';
import { paise, rupeesToPaise } from '@/lib/money';
import { placeMarketOrder } from '@/lib/trading/place-order';
import { clock } from '@/lib/time';
import { FixedClock } from '@/lib/time/clock';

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

  // Users are independent of one another; their steps are not. Seeding them
  // concurrently turns ~120 sequential Neon round trips into ~25.
  return Promise.all((SEED_USERS as readonly SeedUser[]).map((spec) => seedUser(spec, passwordHash, firstInstrument?.id ?? null)));
}

async function seedUser(spec: SeedUser, passwordHash: string, firstInstrumentId: number | null): Promise<SeedReport['users'][number]> {
  {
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
    if (firstInstrumentId !== null) {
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
            instrumentId: firstInstrumentId,
            sortOrder: 0,
            isSeedData: true,
            addedAt: clock.now(),
          })
          .onConflictDoNothing();
      }
    }

    if (spec.positions) await seedPositions(user.id, spec.positions);

    return { email: spec.email, note: spec.note };
  }
}

/**
 * Positions come from the real order path, not INSERTs: a fixed mid-session
 * clock, the fixture price as the quote, the user's own charge profile. What
 * the Positions screen then shows is exactly what a live trade would leave.
 */
async function seedPositions(userId: string, specs: readonly SeedPosition[]): Promise<void> {
  const at = new Date(SEED_TRADE_TIME);
  const marketClock = new MarketClock(new FixedClock(at), new Set());
  const rates = await getActiveRates(userId);

  for (const spec of specs) {
    const [row] = await db.select({ id: instruments.id }).from(instruments).where(eq(instruments.symbol, spec.symbol)).limit(1);
    const instrument = row ? await getInstrumentById(row.id) : null;
    if (!instrument) throw new Error(`Seed position needs instrument ${spec.symbol}`);
    const ltp = paise(DEFAULT_FIXTURE_PRICES[spec.symbol]);

    const result = await placeMarketOrder({
      userId,
      instrument,
      rates,
      marketClock,
      isSeedData: true,
      quote: {
        symbol: spec.symbol,
        exchange: 'NSE',
        ltpPaise: ltp,
        prevClosePaise: ltp,
        dayOpenPaise: null,
        dayHighPaise: null,
        dayLowPaise: null,
        volume: null,
        quoteTime: new Date(at.getTime() - 15 * 60 * 1000),
        source: 'seed',
      },
      input: {
        instrumentId: instrument.id,
        side: 'BUY',
        product: spec.product,
        orderType: 'MARKET',
        limitPrice: null,
        quantity: spec.quantity,
        thesis: spec.thesis,
        setupTag: null,
        conviction: 3,
        emotionPre: 'calm',
        plannedSl: spec.plannedSl === undefined ? null : rupeesToPaise(spec.plannedSl),
        plannedTarget: spec.plannedTarget === undefined ? null : rupeesToPaise(spec.plannedTarget),
        mistakes: [],
        lesson: null,
      },
    });
    if (result.status !== 'FILLED') throw new Error(`Seed position ${spec.symbol} for ${userId} was rejected: ${result.reason}`);
  }
}

/** Wipe and re-seed. Idempotent: running twice gives the same world. */
export async function seedDatabase(): Promise<SeedReport> {
  await wipeSeedData();
  const instrumentCount = await seedInstruments();
  const [holidays, seededUsers] = await Promise.all([seedHolidays(), seedUsers()]);
  return { holidays, instruments: instrumentCount, users: seededUsers };
}
