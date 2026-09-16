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

  it('concurrent deposits and a withdrawal serialise on the per-user lock; every running balance is consistent', async () => {
    const { deposit, withdraw, getLedger } = await import('@/lib/db/queries/funds');
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { rupeesToPaise } = await import('@/lib/money');

    const user = await makeUser('race@example.com');
    await deposit({ userId: user.id, amountPaise: rupeesToPaise(1000) });
    await Promise.all([
      deposit({ userId: user.id, amountPaise: rupeesToPaise(100) }),
      deposit({ userId: user.id, amountPaise: rupeesToPaise(200) }),
      withdraw({ userId: user.id, amountPaise: rupeesToPaise(300) }),
      deposit({ userId: user.id, amountPaise: rupeesToPaise(400) }),
    ]);

    expect(await getCashBalance(user.id)).toBe(rupeesToPaise(1400));
    const ledger = (await getLedger(user.id)).reverse();
    expect(ledger).toHaveLength(5);
    for (let i = 1; i < ledger.length; i++) {
      expect(ledger[i]!.balanceAfter).toBe(ledger[i - 1]!.balanceAfter + ledger[i]!.amountPaise);
    }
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

describe.skipIf(!HAS_TEST_DB)('withdraw', () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  it('debits with a signed ledger row, refuses to overdraw, and never edits history', async () => {
    const { db } = await import('@/lib/db');
    const { ledgerEntries, fundTransactions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const { createUser } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    const { deposit, withdraw, getLedger, InsufficientFundsError } = await import('@/lib/db/queries/funds');
    const { getCashBalance } = await import('@/lib/db/queries/account');
    const { rupeesToPaise, paise } = await import('@/lib/money');

    const user = await createUser({ email: 'w@example.com', displayName: 'W', passwordHash: await hashPassword('correct-horse-battery') });
    await deposit({ userId: user.id, amountPaise: rupeesToPaise(10_000) });

    const w = await withdraw({ userId: user.id, amountPaise: rupeesToPaise(2_500.5), note: 'test' });
    expect(w.balanceAfter).toBe(749_950);
    expect(await getCashBalance(user.id)).toBe(749_950);

    const [txn] = await db.select().from(fundTransactions).where(eq(fundTransactions.id, w.fundTransactionId));
    expect(txn).toMatchObject({ txnType: 'WITHDRAWAL', amountPaise: 250_050 });
    const [entry] = await db.select().from(ledgerEntries).where(eq(ledgerEntries.id, w.ledgerEntryId));
    expect(entry).toMatchObject({ entryType: 'WITHDRAWAL', amountPaise: -250_050, balanceAfter: 749_950, referenceType: 'fund_txn', referenceId: w.fundTransactionId });

    // Overdraft refused, with the numbers the UI needs; nothing written.
    const before = await getLedger(user.id);
    await expect(withdraw({ userId: user.id, amountPaise: rupeesToPaise(7_500) })).rejects.toBeInstanceOf(InsufficientFundsError);
    try {
      await withdraw({ userId: user.id, amountPaise: rupeesToPaise(7_500) });
    } catch (e) {
      expect(e).toMatchObject({ availablePaise: 749_950, requestedPaise: 750_000 });
    }
    expect((await getLedger(user.id)).length).toBe(before.length);

    // Exactly the balance is allowed; then zero.
    await withdraw({ userId: user.id, amountPaise: paise(749_950) });
    expect(await getCashBalance(user.id)).toBe(0);
    await expect(withdraw({ userId: user.id, amountPaise: paise(1) })).rejects.toBeInstanceOf(InsufficientFundsError);
    await expect(withdraw({ userId: user.id, amountPaise: paise(0) })).rejects.toThrow(RangeError);

    // The ledger is a straight history, newest first, balances chaining.
    const ledger = await getLedger(user.id);
    expect(ledger.map((l) => Number(l.balanceAfter))).toEqual([0, 749_950, 1_000_000]);
  });
});
