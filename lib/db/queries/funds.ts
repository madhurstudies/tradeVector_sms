/**
 * Fund movements — the one write path for virtual cash.
 *
 * A deposit or withdrawal is two rows in one transaction: a
 * `fund_transactions` record and a `ledger_entries` row carrying the running
 * balance. The seed script, the dev tools and the Funds page all go through
 * here, so a seeded account is indistinguishable from one funded through the
 * UI — which is the only way seeded data can be trusted to test anything.
 *
 * `ledger_entries` is append-only (CLAUDE.md). A mistaken deposit is undone
 * by a withdrawal, never by editing the row.
 */

import { desc, eq, sql } from 'drizzle-orm';

import { db, type Db, type Tx } from '@/lib/db';
import { fundTransactions, ledgerEntries } from '@/lib/db/schema';
import { ZERO, add, fromDb, neg, sub, type Paise } from '@/lib/money';
import { clock } from '@/lib/time';

export interface DepositInput {
  userId: string;
  amountPaise: Paise;
  note?: string;
  isSeedData?: boolean;
}

/**
 * Serialise every cash movement for one user for the rest of the transaction.
 *
 * Locking the latest ledger row FOR UPDATE is not enough: a transaction that
 * waits on that row wakes to the SAME row after the holder commits — the
 * holder inserted new rows, it did not change the locked one — and computes
 * from a stale balance. Two racing orders both filled from ₹5 lakh that
 * covered one (tests/integration/orders-edge.test.ts). An advisory lock keyed
 * on the user is released at commit and makes the next reader see the rows
 * the previous writer left.
 */
export async function lockUserCash(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
}

/** The latest running balance. Call after `lockUserCash` inside a transaction. */
export async function readBalance(tx: Tx, userId: string): Promise<Paise> {
  const [latest] = await tx
    .select({ balanceAfter: ledgerEntries.balanceAfter })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.userId, userId))
    .orderBy(desc(ledgerEntries.id))
    .limit(1);
  return latest ? fromDb(latest.balanceAfter) : ZERO;
}

export interface DepositResult {
  fundTransactionId: number;
  ledgerEntryId: number;
  balanceAfter: Paise;
}

/**
 * Credit virtual funds. Serialised per user by `lockUserCash`, so two
 * concurrent deposits cannot both compute from the same starting balance.
 */
export async function deposit(input: DepositInput, conn: Db = db): Promise<DepositResult> {
  if (input.amountPaise <= 0) {
    throw new RangeError(`Deposit must be positive, received ${input.amountPaise}`);
  }

  return conn.transaction(async (tx) => {
    await lockUserCash(tx, input.userId);
    const before = await readBalance(tx, input.userId);
    const after = add(before, input.amountPaise);
    const now = clock.now();

    const [txn] = await tx
      .insert(fundTransactions)
      .values({
        userId: input.userId,
        txnType: 'DEPOSIT',
        amountPaise: input.amountPaise,
        note: input.note ?? null,
        isSeedData: input.isSeedData ?? false,
        createdAt: now,
      })
      .returning({ id: fundTransactions.id });

    if (!txn) throw new Error('Fund transaction insert returned no row');

    const [entry] = await tx
      .insert(ledgerEntries)
      .values({
        userId: input.userId,
        entryType: 'DEPOSIT',
        amountPaise: input.amountPaise,
        balanceAfter: after,
        referenceType: 'fund_txn',
        referenceId: txn.id,
        description: input.note ?? 'Deposit',
        isSeedData: input.isSeedData ?? false,
        createdAt: now,
      })
      .returning({ id: ledgerEntries.id });

    if (!entry) throw new Error('Ledger insert returned no row');

    return { fundTransactionId: txn.id, ledgerEntryId: entry.id, balanceAfter: after };
  });
}

export class InsufficientFundsError extends Error {
  constructor(
    readonly availablePaise: Paise,
    readonly requestedPaise: Paise,
  ) {
    super('Insufficient funds');
    this.name = 'InsufficientFundsError';
  }
}

export interface WithdrawInput {
  userId: string;
  amountPaise: Paise;
  note?: string;
}

/**
 * Debit virtual funds. Same lock as `deposit`, so a withdrawal racing a
 * deposit sees the balance the other one wrote. Refuses to go below zero —
 * a paper account has no overdraft, and neither does the real one.
 */
export async function withdraw(input: WithdrawInput, conn: Db = db): Promise<DepositResult> {
  if (input.amountPaise <= 0) {
    throw new RangeError(`Withdrawal must be positive, received ${input.amountPaise}`);
  }

  return conn.transaction(async (tx) => {
    await lockUserCash(tx, input.userId);
    const before = await readBalance(tx, input.userId);
    if (before < input.amountPaise) throw new InsufficientFundsError(before, input.amountPaise);
    const after = sub(before, input.amountPaise);
    const now = clock.now();

    const [txn] = await tx
      .insert(fundTransactions)
      .values({
        userId: input.userId,
        txnType: 'WITHDRAWAL',
        amountPaise: input.amountPaise,
        note: input.note ?? null,
        createdAt: now,
      })
      .returning({ id: fundTransactions.id });

    if (!txn) throw new Error('Fund transaction insert returned no row');

    const [entry] = await tx
      .insert(ledgerEntries)
      .values({
        userId: input.userId,
        entryType: 'WITHDRAWAL',
        amountPaise: neg(input.amountPaise), // signed: a debit
        balanceAfter: after,
        referenceType: 'fund_txn',
        referenceId: txn.id,
        description: input.note ?? 'Withdrawal',
        createdAt: now,
      })
      .returning({ id: ledgerEntries.id });

    if (!entry) throw new Error('Ledger insert returned no row');

    return { fundTransactionId: txn.id, ledgerEntryId: entry.id, balanceAfter: after };
  });
}

/** The full ledger, newest first, for the Funds page. */
export async function getLedger(userId: string, limit = 100, conn: Db = db) {
  return conn
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.userId, userId))
    .orderBy(desc(ledgerEntries.id))
    .limit(limit);
}
