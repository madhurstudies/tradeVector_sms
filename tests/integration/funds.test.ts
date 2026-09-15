import { beforeEach, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * `deposit()` is the only write path for virtual cash, and the seed, the dev
 * tools and the Funds page all use it. The running balance it writes is what
 * `getCashBalance()` reads back, so the two must agree to the paisa.
 */
describe.skipIf(!HAS_TEST_DB)('deposit', () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  async function makeUser(email = 'funds@example.com') {
    const { createUser } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    return createUser({ email, displayName: 'F', passwordHash: await hashPassword('correct-horse-battery') });
  }

  it('writes a fund transaction and a ledger row with the running balance', async () => {
    const { deposit } = await import('@/lib/db/queries/funds');
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { rupeesToPaise } = await import('@/lib/money');

    const user = await makeUser();
    const first = await deposit({ userId: user.id, amountPaise: rupeesToPaise(5_00_000), note: 'opening' });

    expect(first.balanceAfter).toBe(50_000_000);
    expect(await getCashBalance(user.id)).toBe(50_000_000);
  });

  it('carries the running balance across deposits', async () => {
    const { deposit } = await import('@/lib/db/queries/funds');
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { rupeesToPaise } = await import('@/lib/money');

    const user = await makeUser();
    await deposit({ userId: user.id, amountPaise: rupeesToPaise(500) });
    const second = await deposit({ userId: user.id, amountPaise: rupeesToPaise(1_00_000) });

    expect(second.balanceAfter).toBe(10_050_000); // ₹1,00,500.00
    expect(await getCashBalance(user.id)).toBe(10_050_000);
  });

  it('rejects a zero or negative amount before touching the database', async () => {
    const { deposit } = await import('@/lib/db/queries/funds');
    const { paise } = await import('@/lib/money');
    const { db } = await import('@/lib/db');
    const { ledgerEntries } = await import('@/lib/db/schema');
    const { count } = await import('drizzle-orm');

    const user = await makeUser();
    await expect(deposit({ userId: user.id, amountPaise: paise(0) })).rejects.toThrow(RangeError);
    await expect(deposit({ userId: user.id, amountPaise: paise(-100) })).rejects.toThrow(RangeError);

    const [n] = await db.select({ n: count() }).from(ledgerEntries);
    expect(n?.n).toBe(0);
  });

  it('links the ledger row to its fund transaction', async () => {
    const { deposit } = await import('@/lib/db/queries/funds');
    const { paise } = await import('@/lib/money');
    const { db } = await import('@/lib/db');
    const { ledgerEntries } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const user = await makeUser();
    const r = await deposit({ userId: user.id, amountPaise: paise(12_345) });

    const [row] = await db.select().from(ledgerEntries).where(eq(ledgerEntries.id, r.ledgerEntryId));
    expect(row?.referenceType).toBe('fund_txn');
    expect(row?.referenceId).toBe(r.fundTransactionId);
    expect(row?.entryType).toBe('DEPOSIT');
  });
});
