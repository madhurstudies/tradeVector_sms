/**
 * Session access — the single place the app asks "who is this?".
 *
 * Seam 3 (Appendix D §D.4): in development, a dev user short-circuits to a
 * seed account so you are not logging in on every reload, and — more
 * importantly — so you are not putting test trades into the real dataset that
 * is the entire point of the project.
 *
 * Precedence: dev-tools state (which starts out as `TV_DEV_USER`) → the real
 * Auth.js session. `lib/env.ts` refuses to boot if `TV_DEV_USER` is ever set in
 * production, and `lib/dev/state.ts` is inert there, so neither path exists
 * outside `next dev`.
 */

import { redirect } from 'next/navigation';

import { findUserByEmail, findUserById } from '@/lib/db/queries/users';
import type { User } from '@/lib/db/schema';
import { getDevState } from '@/lib/dev/state';
import { env } from '@/lib/env';
import { auth } from './index';

export async function getCurrentUser(): Promise<User | null> {
  if (!env.isProduction) {
    const { user: devUser } = getDevState();
    if (devUser) {
      const found = await findUserByEmail(devUser);
      if (!found) {
        throw new Error(
          `Dev user ${devUser} does not exist in this database. ` +
            `Run \`npm run db:seed\`, or reset from http://localhost:3000/dev.`,
        );
      }
      return found;
    }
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
