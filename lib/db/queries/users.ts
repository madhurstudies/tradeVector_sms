/**
 * User reads and the registration write.
 */

import { eq, sql as raw } from 'drizzle-orm';

import { db, type Db } from '@/lib/db';
import { chargeProfiles, users, watchlists, type User } from '@/lib/db/schema';
import { clock } from '@/lib/time';

export async function findUserByEmail(email: string): Promise<User | undefined> {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(raw`lower(${users.email})`, email.toLowerCase()))
    .limit(1);
  return user;
}

export async function findUserById(id: string): Promise<User | undefined> {
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return user;
}

export async function emailExists(email: string): Promise<boolean> {
  return Boolean(await findUserByEmail(email));
}

export interface CreateUserInput {
  email: string;
  displayName: string;
  passwordHash: string;
  isSeedData?: boolean;
}

/**
 * Create a user together with the two rows an account is unusable without:
 * an active charge profile (v1, Zerodha defaults) and a default watchlist.
 *
 * One transaction — a user with no charge profile would fail on their first
 * charge preview, and that failure would surface far from its cause.
 */
export async function createUser(input: CreateUserInput, conn: Db = db): Promise<User> {
  return conn.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email: input.email.toLowerCase(),
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        isSeedData: input.isSeedData ?? false,
        createdAt: clock.now(),
      })
      .returning();

    if (!user) throw new Error('User insert returned no row');

    await tx.insert(chargeProfiles).values({
      userId: user.id,
      version: 1,
      isActive: true,
      name: 'Zerodha defaults',
      isSeedData: input.isSeedData ?? false,
      createdAt: clock.now(),
    });

    await tx.insert(watchlists).values({
      userId: user.id,
      name: 'Watchlist 1',
      sortOrder: 0,
      isSeedData: input.isSeedData ?? false,
      createdAt: clock.now(),
    });

    return user;
  });
}
