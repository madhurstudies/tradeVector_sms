/**
 * Seed the development database (Appendix D §D.6).
 *
 * Every row it writes sets `is_seed_data = true`, so a single query finds and
 * removes anything that ever leaks into production.
 *
 * Deterministic: same input, same output. No randomness without a fixed seed.
 *
 * Refuses to run against a database whose URL looks like production.
 */

// .env files are loaded by lib/env.ts, which every import path here reaches.

import { eq, sql } from 'drizzle-orm';

import { closeDb, db } from '@/lib/db';
import {
  chargeProfiles,
  fundTransactions,
  instruments,
  ledgerEntries,
  marketHolidays,
  users,
  watchlistItems,
  watchlists,
} from '@/lib/db/schema';
import { hashPassword } from '@/lib/auth/password';
import { NSE_HOLIDAYS_2026 } from '@/lib/market/holidays-2026';
import { createUser } from '@/lib/db/queries/users';
import { rupeesToPaise, type Paise } from '@/lib/money';
import { clock } from '@/lib/time';

/** The one password every seed user shares. Development only. */
const SEED_PASSWORD = 'tradevector-dev-password';

interface SeedUser {
  email: string;
  displayName: string;
  /** Opening deposit, in rupees. 0 means no deposit at all. */
  depositRupees: number;
  note: string;
}

/**
 * The fixture catalogue. Each user represents a *state you need to test
 * against*, not a person.
 *
 * The states that need positions and trades (intraday@, holdings@, bracket@,
 * analytics@, split@) arrive with the trading engine in week 3 — seeding
 * positions before the order path exists would mean writing rows by hand that
 * the real code would never produce.
 */
const SEED_USERS: readonly SeedUser[] = [
  {
    email: 'dev-trader@local',
    displayName: 'Dev Trader',
    depositRupees: 500_000,
    note: 'Default TV_DEV_USER target',
  },
  {
    email: 'empty@local',
    displayName: 'Empty Account',
    depositRupees: 0,
    note: 'Onboarding, empty states, zero-division in analytics',
  },
  {
    email: 'funded@local',
    displayName: 'Funded Account',
    depositRupees: 500_000,
    note: 'Order placement, fund checks',
  },
  {
    email: 'broke@local',
    displayName: 'Broke Account',
    depositRupees: 500,
    note: 'Insufficient-funds rejection',
  },
] as const;

/** A handful of liquid names so search and watchlists have something to find. */
const SEED_INSTRUMENTS = [
  { symbol: 'RELIANCE', companyName: 'Reliance Industries Ltd', isin: 'INE002A01018' },
  { symbol: 'TCS', companyName: 'Tata Consultancy Services Ltd', isin: 'INE467B01029' },
  { symbol: 'HDFCBANK', companyName: 'HDFC Bank Ltd', isin: 'INE040A01034' },
  { symbol: 'INFY', companyName: 'Infosys Ltd', isin: 'INE009A01021' },
  { symbol: 'ICICIBANK', companyName: 'ICICI Bank Ltd', isin: 'INE090A01021' },
  { symbol: 'SBIN', companyName: 'State Bank of India', isin: 'INE062A01020' },
  { symbol: 'ITC', companyName: 'ITC Ltd', isin: 'INE154A01025' },
  { symbol: 'TATAMOTORS', companyName: 'Tata Motors Ltd', isin: 'INE155A01022' },
] as const;

async function assertNotProduction(): Promise<void> {
  const url = process.env.DATABASE_URL ?? '';
  if (/\bprod(uction)?\b/i.test(url)) {
    throw new Error('Refusing to seed: DATABASE_URL looks like production.');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed with NODE_ENV=production.');
  }

  // A database already holding non-seed users is somebody's real record.
  const [real] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.isSeedData, false));

  if ((real?.n ?? 0) > 0) {
    throw new Error(
      `Refusing to seed: this database holds ${real?.n} non-seed user(s). ` +
        `Point DATABASE_URL at your dev branch.`,
    );
  }
}

async function seedHolidays(): Promise<number> {
  await db
    .insert(marketHolidays)
    .values(
      NSE_HOLIDAYS_2026.map((h) => ({
        holidayDate: h.date,
        exchange: 'NSE',
        description: h.description,
      })),
    )
    .onConflictDoNothing();
  return NSE_HOLIDAYS_2026.length;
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

/**
 * Deposit funds the same way the app will: a fund_transactions row plus a
 * ledger entry carrying the running balance. Seeds must produce rows the real
 * code path would also produce, or they test nothing.
 */
async function deposit(userId: string, amount: Paise, note: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [txn] = await tx
      .insert(fundTransactions)
      .values({
        userId,
        txnType: 'DEPOSIT',
        amountPaise: amount,
        note,
        isSeedData: true,
        createdAt: clock.now(),
      })
      .returning();

    if (!txn) throw new Error('Fund transaction insert returned no row');

    await tx.insert(ledgerEntries).values({
      userId,
      entryType: 'DEPOSIT',
      amountPaise: amount,
      balanceAfter: amount, // seeded accounts start at zero
      referenceType: 'fund_txn',
      referenceId: txn.id,
      description: note,
      isSeedData: true,
      createdAt: clock.now(),
    });
  });
}

async function seedUsers(): Promise<void> {
  const passwordHash = await hashPassword(SEED_PASSWORD);

  const [firstInstrument] = await db
    .select({ id: instruments.id })
    .from(instruments)
    .where(eq(instruments.symbol, 'RELIANCE'))
    .limit(1);

  for (const spec of SEED_USERS) {
    const user = await createUser({
      email: spec.email,
      displayName: spec.displayName,
      passwordHash,
      isSeedData: true,
    });

    if (spec.depositRupees > 0) {
      await deposit(user.id, rupeesToPaise(spec.depositRupees), 'Opening virtual balance (seed)');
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

    console.log(`  ✓ ${spec.email.padEnd(20)} ${spec.note}`);
  }
}

/** Delete every seeded row. Cascades handle the children. */
async function wipeSeedData(): Promise<void> {
  await db.delete(users).where(eq(users.isSeedData, true));
  await db.delete(instruments).where(eq(instruments.isSeedData, true));
  await db.delete(chargeProfiles).where(eq(chargeProfiles.isSeedData, true));
}

async function main(): Promise<void> {
  await assertNotProduction();

  console.log('Wiping existing seed data…');
  await wipeSeedData();

  const holidays = await seedHolidays();
  console.log(`Seeded ${holidays} NSE holidays for 2026`);

  const instrumentCount = await seedInstruments();
  console.log(`Seeded ${instrumentCount} instruments`);

  console.log('Seeding users:');
  await seedUsers();

  console.log(`\nAll seed users share the password: ${SEED_PASSWORD}`);
  console.log('Auto-login with:  TV_DEV_USER=dev-trader@local npm run dev');
}

main()
  .then(() => closeDb())
  .then(() => process.exit(0))
  .catch(async (error) => {
    console.error('\nSeed failed:', error);
    await closeDb().catch(() => {});
    process.exit(1);
  });
