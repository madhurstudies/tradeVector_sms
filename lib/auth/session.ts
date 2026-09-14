/**
 * Session access — the single place the app asks "who is this?".
 *
 * Seam 3 (Appendix D §D.4): in development, TV_DEV_USER short-circuits to a
 * seed user so you are not logging in on every reload, and — more importantly —
 * so you are not putting test trades into the real dataset that is the entire
 * point of the project. `lib/env.ts` refuses to boot if it is ever set in
 * production.
 */

import { redirect } from 'next/navigation';

import { findUserByEmail, findUserById } from '@/lib/db/queries/users';
import { env } from '@/lib/env';
import type { User } from '@/lib/db/schema';
import { auth } from './index';

export async function getCurrentUser(): Promise<User | null> {
  if (!env.isProduction && env.TV_DEV_USER) {
    const devUser = await findUserByEmail(env.TV_DEV_USER);
    if (!devUser) {
      throw new Error(
        `TV_DEV_USER is set to ${env.TV_DEV_USER} but no such user exists. ` +
          `Run \`npm run db:seed\` first.`,
      );
    }
    return devUser;
  }

  const session = await auth();
  if (!session?.user?.id) return null;

  return (await findUserById(session.user.id)) ?? null;
}

/** For pages and server actions that cannot proceed without a user. */
export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}
