import { beforeEach, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * Registration writes across three tables in one transaction. That atomicity is
 * the thing worth an integration test — a user without a charge profile would
 * fail at their first charge preview, far from the cause.
 */
describe.skipIf(!HAS_TEST_DB)('registration', () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  it('creates the user, an active charge profile, and a default watchlist', async () => {
    const { createUser, findUserByEmail } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    const { db } = await import('@/lib/db');
    const { chargeProfiles, watchlists } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const user = await createUser({
      email: 'Madhur@Example.com',
      displayName: 'Madhur',
      passwordHash: await hashPassword('correct-horse-battery'),
    });

    expect(user.email).toBe('madhur@example.com');

    const profiles = await db
      .select()
      .from(chargeProfiles)
      .where(eq(chargeProfiles.userId, user.id));
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.isActive).toBe(true);
    expect(profiles[0]?.version).toBe(1);
    // Zerodha defaults, per the indian-charges skill.
    expect(profiles[0]?.dpChargePaise).toBe(1300);
    expect(profiles[0]?.brokerageIntraCapPaise).toBe(2000);

    const lists = await db.select().from(watchlists).where(eq(watchlists.userId, user.id));
    expect(lists).toHaveLength(1);

    expect(await findUserByEmail('MADHUR@EXAMPLE.COM')).toBeDefined();
  });

  it('rejects a duplicate email regardless of case', async () => {
    const { createUser } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    const passwordHash = await hashPassword('correct-horse-battery');

    await createUser({ email: 'madhur@example.com', displayName: 'A', passwordHash });

    await expect(
      createUser({ email: 'MADHUR@example.com', displayName: 'B', passwordHash }),
    ).rejects.toThrow();
  });

  it('leaves no partial rows behind when the transaction fails', async () => {
    const { createUser } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    const { db } = await import('@/lib/db');
    const { chargeProfiles, users } = await import('@/lib/db/schema');
    const { count } = await import('drizzle-orm');

    const passwordHash = await hashPassword('correct-horse-battery');
    await createUser({ email: 'first@example.com', displayName: 'First', passwordHash });

    await expect(
      createUser({ email: 'FIRST@example.com', displayName: 'Dup', passwordHash }),
    ).rejects.toThrow();

    const [userCount] = await db.select({ n: count() }).from(users);
    const [profileCount] = await db.select({ n: count() }).from(chargeProfiles);

    // One user, one profile — the failed attempt rolled back completely.
    expect(userCount?.n).toBe(1);
    expect(profileCount?.n).toBe(1);
  });
});

describe.skipIf(!HAS_TEST_DB)('cash balance', () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  it('reads the latest running balance rather than summing the ledger', async () => {
    const { createUser } = await import('@/lib/db/queries/users');
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { hashPassword } = await import('@/lib/auth/password');
    const { db } = await import('@/lib/db');
    const { ledgerEntries } = await import('@/lib/db/schema');
    const { clock } = await import('@/lib/time');

    const user = await createUser({
      email: 'ledger@example.com',
      displayName: 'Ledger',
      passwordHash: await hashPassword('correct-horse-battery'),
    });

    expect(await getCashBalance(user.id)).toBe(0);

    await db.insert(ledgerEntries).values([
      {
        userId: user.id,
        entryType: 'DEPOSIT',
        amountPaise: 50_000_000,
        balanceAfter: 50_000_000,
        createdAt: clock.now(),
      },
      {
        userId: user.id,
        entryType: 'TRADE_DEBIT',
        amountPaise: -6_292_631,
        balanceAfter: 43_707_369,
        createdAt: clock.now(),
      },
    ]);

    expect(await getCashBalance(user.id)).toBe(43_707_369);
  });
});
